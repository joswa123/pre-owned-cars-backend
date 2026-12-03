const https = require('https');
const { Brand, Model, Variant } = require('../models');
const { Op, fn, col } = require('sequelize');
const sequelize = require('../config/database');
const { AppError } = require('./errorHandler');
const { FUEL_TYPE_MAP, TRANSMISSION_MAP } = require('../validations/carValidation');

const EXTERNAL_CATALOG_API = 'https://vehicle-intelligence-client-api.pages.dev/api';

const isUuid = (val) =>
  typeof val === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim());

const fetchExternalJson = (url) => {
  return new Promise((resolve) => {
    const req = https
      .get(url, { headers: { 'User-Agent': 'NodeJS/CarService' } }, (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          try {
            if (res.statusCode >= 200 && res.statusCode < 300) {
              resolve(JSON.parse(data));
            } else {
              resolve(null);
            }
          } catch (e) {
            resolve(null);
          }
        });
      })
      .on('error', () => resolve(null));

    req.setTimeout(10000, () => {
      req.destroy();
      resolve(null);
    });
  });
};

const TRANSMISSION_CANONICAL = {
  'mt': 'Manual',
  'manual': 'Manual',
  'at': 'Automatic',
  'auto': 'Automatic',
  'automatic': 'Automatic',
  'amt': 'AMT',
  'imt': 'IMT',
  'cvt': 'CVT',
  'dct': 'DCT',
  'dsg': 'DSG',
  'tc': 'Torque Converter',
  'torque converter': 'Torque Converter',
  'dual-clutch': 'Dual-Clutch',
  'dual clutch': 'Dual-Clutch',
  'clutchless manual': 'Clutchless Manual',
  'clutchless-manual': 'Clutchless Manual',
  'ivt': 'IVT',
  'ecvt': 'e-CVT',
};

function normalizeTransmission(raw) {
  if (!raw) return null;
  const key = String(raw).trim().toLowerCase();
  if (TRANSMISSION_CANONICAL[key]) return TRANSMISSION_CANONICAL[key];
  if (TRANSMISSION_MAP && TRANSMISSION_MAP[key]) return TRANSMISSION_MAP[key];
  // Fallback: preserve string
  return String(raw).trim();
}

const normalizeFuelType = (f) => {
  if (!f) return null;
  const lower = f.toLowerCase().trim();
  if (FUEL_TYPE_MAP[lower]) return FUEL_TYPE_MAP[lower];
  if (lower.includes('mild hybrid') && lower.includes('diesel')) return 'Mild Hybrid (Electric + Diesel)';
  if (lower.includes('mild hybrid')) return 'Mild Hybrid(Electric + Petrol)';
  if (lower.includes('plug-in') || lower.includes('plugin')) return 'Plug-in Hybrid (Electric + Petrol)';
  if (lower.includes('hybrid')) return 'Hybrid (Electric + Petrol)';
  if (lower.includes('electric') || lower.includes('ev')) return 'Electric';
  if (lower.includes('cng')) return 'CNG';
  if (lower.includes('lpg')) return 'LPG';
  if (lower.includes('petrol')) return 'Petrol';
  if (lower.includes('diesel')) return 'Diesel';
  return String(f).trim();
};

/**
 * Resolve brand_id from UUID, external integer ID, or name string
 */
const resolveBrandId = async (input, transaction = null) => {
  if (!input && input !== 0) return null;

  const inputStr = typeof input === 'string' ? input.trim() : String(input);

  // 1. If it's a UUID, verify and return
  if (isUuid(inputStr)) {
    const brand = await Brand.findByPk(inputStr, { transaction });
    if (brand) return brand.id;
    throw new AppError(`Brand with ID ${inputStr} not found.`, 404);
  }

  // 2. If it's an integer / numeric string, lookup by external_id
  const numericId = parseInt(inputStr, 10);
  if (!isNaN(numericId) && /^\d+$/.test(inputStr)) {
    let brand = await Brand.findOne({
      where: { external_id: numericId },
      transaction,
    });
    if (brand) return brand.id;

    // Fallback: On-demand JIT sync from external API
    try {
      const makesRes = await fetchExternalJson(`${EXTERNAL_CATALOG_API}/makes`);
      const makes = makesRes && makesRes.data ? makesRes.data : [];
      const extMake = makes.find(m => m && parseInt(m.make_id, 10) === numericId);
      if (extMake) {
        brand = await Brand.findOne({
          where: sequelize.where(fn('LOWER', col('name')), extMake.make_name.trim().toLowerCase()),
          transaction,
        });
        if (brand) {
          const updates = {};
          if (!brand.external_id) updates.external_id = numericId;
          if (extMake.logo_url && !brand.logo) updates.logo = extMake.logo_url;
          if (Object.keys(updates).length > 0) {
            await brand.update(updates, { transaction });
          }
        } else {
          brand = await Brand.create({
            name: extMake.make_name.trim(),
            external_id: numericId,
            logo: extMake.logo_url || '',
            is_active: true,
          }, { transaction });
        }
        if (brand) return brand.id;
      }
    } catch (e) {
      console.warn(`JIT fetch for make ${numericId} failed:`, e.message);
    }

    throw new AppError(`Brand with external ID ${numericId} not found.`, 404);
  }

  // 3. Lookup by brand name or create if not existing
  let brand = await Brand.findOne({
    where: sequelize.where(fn('LOWER', col('name')), inputStr.toLowerCase()),
    transaction,
  });
  if (!brand) {
    brand = await Brand.create({ name: inputStr, logo: '' }, { transaction });
  }
  return brand.id;
};

/**
 * Extract generation bracket tag like "[2023-2024]" from a model name if present.
 */
const extractGenTag = (modelName) => {
  if (!modelName || typeof modelName !== 'string') return null;
  const match = modelName.match(/\[[^\]]+\]/);
  return match ? match[0].trim() : null;
};

/**
 * Find or safely upsert a Variant under targetModelId without clobbering
 * an existing variant's distinct external_id across model generations.
 */
const upsertVariantFromExternal = async (extVar, targetModelId, modelNameForSuffix = null, transaction = null) => {
  if (!extVar || !extVar.version_id || !targetModelId) return null;

  const versionId = parseInt(extVar.version_id, 10);
  if (isNaN(versionId)) return null;

  // 1. Direct match by external_id (prefer current model, then any model)
  let existingByExt = await Variant.findOne({
    where: { external_id: versionId, model_id: targetModelId },
    transaction,
  });
  if (!existingByExt) {
    existingByExt = await Variant.findOne({
      where: { external_id: versionId },
      transaction,
    });
  }
  if (existingByExt) return existingByExt;

  const rawName = (extVar.version_name || `Variant ${versionId}`).trim();
  const versionName = rawName.slice(0, 100);
  const fuelTypeRaw = normalizeFuelType(extVar.fuel_type);
  const fuelType = fuelTypeRaw ? fuelTypeRaw.slice(0, 100) : null;
  const transmissionRaw = normalizeTransmission(extVar.transmission);
  const transmission = transmissionRaw ? transmissionRaw.slice(0, 100) : null;

  // 2. Check by (model_id, lowercase name)
  const existingByName = await Variant.findOne({
    where: {
      model_id: targetModelId,
      [Op.and]: [sequelize.where(fn('LOWER', col('name')), versionName.toLowerCase())],
    },
    transaction,
  });

  if (existingByName) {
    // Only claim this row if it doesn't already belong to a different external_id
    if (!existingByName.external_id || existingByName.external_id === versionId) {
      const updates = {};
      if (existingByName.external_id !== versionId) updates.external_id = versionId;
      if (fuelType && !existingByName.fuel_type) updates.fuel_type = fuelType;
      if (transmission && !existingByName.transmission) updates.transmission = transmission;
      if (Object.keys(updates).length > 0) {
        await existingByName.update(updates, { transaction });
      }
      return existingByName;
    }

    // Name collides with another generation's variant (e.g. Creta [2020-2023] 10109 vs [2023-2024] 11723)
    const genTag = extractGenTag(modelNameForSuffix || extVar.model_name);
    const suffix = genTag ? ` ${genTag}` : ` (${versionId})`;
    let candidateName = `${rawName.slice(0, 100 - suffix.length)}${suffix}`.trim();

    const existingDisambiguated = await Variant.findOne({
      where: {
        model_id: targetModelId,
        [Op.and]: [sequelize.where(fn('LOWER', col('name')), candidateName.toLowerCase())],
      },
      transaction,
    });

    if (existingDisambiguated) {
      if (!existingDisambiguated.external_id || existingDisambiguated.external_id === versionId) {
        if (existingDisambiguated.external_id !== versionId) {
          await existingDisambiguated.update({ external_id: versionId }, { transaction });
        }
        return existingDisambiguated;
      }
      const idSuffix = ` (${versionId})`;
      candidateName = `${rawName.slice(0, 100 - idSuffix.length)}${idSuffix}`.trim();
      const existingWithId = await Variant.findOne({
        where: {
          model_id: targetModelId,
          [Op.and]: [sequelize.where(fn('LOWER', col('name')), candidateName.toLowerCase())],
        },
        transaction,
      });
      if (existingWithId) return existingWithId;
    }

    return await Variant.create({
      model_id: targetModelId,
      name: candidateName,
      external_id: versionId,
      fuel_type: fuelType,
      transmission: transmission,
      is_active: true,
    }, { transaction });
  }

  return await Variant.create({
    model_id: targetModelId,
    name: versionName,
    external_id: versionId,
    fuel_type: fuelType,
    transmission: transmission,
    is_active: true,
  }, { transaction });
};

/**
 * Resolve model_id from UUID, external integer ID, or name string
 */
const resolveModelId = async (input, brandId = null, bodyType = 'SUV', transaction = null) => {
  if (!input && input !== 0) return null;

  const inputStr = typeof input === 'string' ? input.trim() : String(input);

  // 1. If it's a UUID, verify and return
  if (isUuid(inputStr)) {
    const model = await Model.findByPk(inputStr, { transaction });
    if (model) return model.id;
    throw new AppError(`Model with ID ${inputStr} not found.`, 404);
  }

  // 2. If it's an integer / numeric string, lookup by external_id
  const numericId = parseInt(inputStr, 10);
  if (!isNaN(numericId) && /^\d+$/.test(inputStr)) {
    const where = { external_id: numericId };
    if (brandId) where.brandId = brandId;

    let model = await Model.findOne({ where, transaction });
    if (!model && brandId) {
      // Fallback: check without brandId constraint
      model = await Model.findOne({ where: { external_id: numericId }, transaction });
    }
    if (model) return model.id;

    // Fallback: On-demand JIT sync from external API for this model
    try {
      const detailRes = await fetchExternalJson(`${EXTERNAL_CATALOG_API}/models/${numericId}`);
      if (detailRes && detailRes.data && detailRes.data.model_id) {
        const extModel = detailRes.data;
        const makeId = parseInt(extModel.make_id, 10);
        const rawModelName = (extModel.model_name || extModel.root_name || `Model ${numericId}`).trim();
        const rootModelName = (extModel.root_name || extModel.model_name || `Model ${numericId}`).trim();

        // Ensure brand exists
        let targetBrandId = brandId;
        if (!targetBrandId && makeId) {
          targetBrandId = await resolveBrandId(makeId, transaction);
        }
        if (!targetBrandId && extModel.make_name) {
          targetBrandId = await resolveBrandId(extModel.make_name, transaction);
        }

        if (targetBrandId) {
          // Strict priority lookup (never unordered Op.or that can pick root row over exact generation row):
          // 1) Existing row already mapped to numericId
          model = await Model.findOne({
            where: { external_id: numericId },
            transaction,
          });

          // 2) Exact generation name match (e.g. "Ciaz [2014-2017]")
          if (!model) {
            const exactMatch = await Model.findOne({
              where: {
                brandId: targetBrandId,
                [Op.and]: [sequelize.where(fn('LOWER', col('name')), rawModelName.slice(0, 100).toLowerCase())],
              },
              transaction,
            });
            if (exactMatch) {
              if (!exactMatch.external_id || exactMatch.external_id === numericId) {
                const updates = {};
                if (!exactMatch.external_id) updates.external_id = numericId;
                if (extModel.image_url && !exactMatch.image_url) updates.image_url = extModel.image_url;
                if (Object.keys(updates).length > 0) {
                  await exactMatch.update(updates, { transaction });
                }
                model = exactMatch;
              }
            }
          }

          // 3) Root name match (e.g. "Ciaz") if distinct from rawModelName and unclaimed
          if (!model && rawModelName.toLowerCase() !== rootModelName.toLowerCase()) {
            const rootMatch = await Model.findOne({
              where: {
                brandId: targetBrandId,
                [Op.and]: [sequelize.where(fn('LOWER', col('name')), rootModelName.slice(0, 100).toLowerCase())],
              },
              transaction,
            });
            if (rootMatch && (!rootMatch.external_id || rootMatch.external_id === numericId)) {
              const updates = {};
              if (!rootMatch.external_id) updates.external_id = numericId;
              if (extModel.image_url && !rootMatch.image_url) updates.image_url = extModel.image_url;
              if (Object.keys(updates).length > 0) {
                await rootMatch.update(updates, { transaction });
              }
              model = rootMatch;
            }
          }

          // 4) Create new generation-specific model without colliding on (brand_id, name)
          if (!model) {
            let createName = rawModelName.slice(0, 100);
            const nameTaken = await Model.findOne({
              where: {
                brandId: targetBrandId,
                [Op.and]: [sequelize.where(fn('LOWER', col('name')), createName.toLowerCase())],
              },
              transaction,
            });
            if (nameTaken) {
              const suffix = ` (${numericId})`;
              createName = `${rawModelName.slice(0, 100 - suffix.length)}${suffix}`.trim();
            }

            model = await Model.create({
              brandId: targetBrandId,
              name: createName,
              external_id: numericId,
              image_url: extModel.image_url || null,
              body_type: bodyType || 'SUV',
              is_active: true,
            }, { transaction });
          }

          // Also populate/update its variants if returned
          const variants = extModel.variants || [];
          for (const extVar of variants) {
            await upsertVariantFromExternal(extVar, model.id, extModel.model_name, transaction);
          }

          if (model) return model.id;
        }
      }
    } catch (e) {
      console.warn(`JIT fetch for model ${numericId} failed:`, e.message);
    }

    throw new AppError(`Model with external ID ${numericId} not found.`, 404);
  }

  // 3. Lookup by name under brandId or create if not existing
  const where = {
    [Op.and]: [sequelize.where(fn('LOWER', col('name')), inputStr.toLowerCase())],
  };
  if (brandId) where.brandId = brandId;

  let model = await Model.findOne({ where, transaction });
  if (!model) {
    if (!brandId) throw new AppError('Brand is required to create a new model.', 400);
    model = await Model.create(
      { name: inputStr, brandId, body_type: bodyType },
      { transaction }
    );
  }
  return model.id;
};

/**
 * Resolve variant_id from UUID, external integer ID, or name string
 */
const resolveVariantId = async (input, modelId = null, variantDefaults = {}, transaction = null) => {
  if (!input && input !== 0) {
    if (modelId) {
      let defaultVariant = await Variant.findOne({ where: { model_id: modelId }, transaction });
      if (!defaultVariant) {
        defaultVariant = await Variant.create(
          {
            name: 'Standard',
            model_id: modelId,
            fuel_type: variantDefaults.fuel_type || null,
            transmission: variantDefaults.transmission || null,
            price: variantDefaults.price || null,
          },
          { transaction }
        );
      }
      return defaultVariant ? defaultVariant.id : null;
    }
    return null;
  }

  const inputStr = typeof input === 'string' ? input.trim() : String(input);

  // 1. If it's a UUID, verify and return
  if (isUuid(inputStr)) {
    const where = { id: inputStr };
    if (modelId) where.model_id = modelId;

    let variant = await Variant.findOne({ where, transaction });
    if (!variant && modelId) {
      variant = await Variant.findByPk(inputStr, { transaction });
    }
    if (variant) return variant.id;
    throw new AppError(`Variant with ID ${inputStr} not found for this model.`, 404);
  }

  // 2. If it's an integer / numeric string, lookup by external_id
  const numericId = parseInt(inputStr, 10);
  if (!isNaN(numericId) && /^\d+$/.test(inputStr)) {
    const where = { external_id: numericId };
    if (modelId) where.model_id = modelId;

    let variant = await Variant.findOne({ where, transaction });
    if (!variant && modelId) {
      // Fallback: check without modelId constraint
      variant = await Variant.findOne({ where: { external_id: numericId }, transaction });
    }
    if (variant) return variant.id;

    // Fallback A: On-demand JIT sync from parentModel.external_id if available
    if (modelId) {
      try {
        const parentModel = await Model.findByPk(modelId, { transaction });
        if (parentModel && parentModel.external_id) {
          const detailRes = await fetchExternalJson(`${EXTERNAL_CATALOG_API}/models/${parentModel.external_id}`);
          const variants = detailRes && detailRes.data && detailRes.data.variants ? detailRes.data.variants : [];
          for (const extVar of variants) {
            const upserted = await upsertVariantFromExternal(
              extVar,
              parentModel.id,
              detailRes.data.model_name,
              transaction
            );
            if (upserted && parseInt(extVar.version_id, 10) === numericId) {
              variant = upserted;
            }
          }
          if (variant) return variant.id;
        }
      } catch (e) {
        console.warn(`JIT fetch via model for variant ${numericId} failed:`, e.message);
      }
    }

    // Fallback B: Direct lookup via /versions/{numericId} (handles cross-generation IDs or models without external_id)
    try {
      const versionRes = await fetchExternalJson(`${EXTERNAL_CATALOG_API}/versions/${numericId}`);
      if (versionRes && versionRes.data && parseInt(versionRes.data.version_id, 10) === numericId) {
        const extVersion = versionRes.data;
        let targetModelId = modelId;
        if (!targetModelId && extVersion.model_id) {
          targetModelId = await resolveModelId(extVersion.model_id, null, 'SUV', transaction);
        }
        if (targetModelId) {
          variant = await upsertVariantFromExternal(
            extVersion,
            targetModelId,
            extVersion.model_name,
            transaction
          );
          if (variant) return variant.id;
        }
      }
    } catch (e) {
      console.warn(`JIT fetch via /versions/${numericId} failed:`, e.message);
    }

    throw new AppError(`Variant with external ID ${numericId} not found for this model.`, 404);
  }

  // 3. Lookup by name under modelId or create if not existing
  const where = {
    [Op.and]: [sequelize.where(fn('LOWER', col('name')), inputStr.toLowerCase())],
  };
  if (modelId) where.model_id = modelId;

  let variant = await Variant.findOne({ where, transaction });
  if (!variant) {
    if (!modelId) throw new AppError('Model is required to create a new variant.', 400);
    variant = await Variant.create(
      {
        name: inputStr,
        model_id: modelId,
        fuel_type: variantDefaults.fuel_type || null,
        transmission: variantDefaults.transmission || null,
        price: variantDefaults.price || null,
      },
      { transaction }
    );
  }
  return variant.id;
};

module.exports = {
  isUuid,
  fetchExternalJson,
  EXTERNAL_CATALOG_API,
  normalizeTransmission,
  normalizeFuelType,
  resolveBrandId,
  resolveModelId,
  resolveVariantId,
};

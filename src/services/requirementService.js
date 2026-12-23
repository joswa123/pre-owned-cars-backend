const { Requirement, Brand, Model, CarType, VehicleType, User } = require('../models');
const { Op } = require('sequelize');
const sequelize = require('../config/database');
const { AppError } = require('../utils/errorHandler');
const { resolveBrandId, resolveModelId } = require('../utils/idResolver');

const ALLOWED_TRANSMISSIONS = ['Manual', 'Automatic', 'Clutchless Manual', 'CVT', 'DCT'];
const TRANSMISSION_CANONICAL_MAP = {
  'manual': 'Manual',
  'automatic': 'Automatic',
  'clutchless manual': 'Clutchless Manual',
  'clutchless-manual': 'Clutchless Manual',
  'cvt': 'CVT',
  'dct': 'DCT',
};

const isUuid = (val) =>
  typeof val === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim());

/**
 * Parses raw transmission input into a normalized array of Title-Case transmissions.
 *
 * @param {string|string[]|null|undefined} raw
 * @returns {string[]} Normalized Title Case transmission list
 */
function parseTransmissionList(raw) {
  if (!raw) return [];
  const items = Array.isArray(raw) ? raw : String(raw).split(',');
  const result = [];

  for (const entry of items) {
    if (!entry) continue;
    const trimmed = String(entry).trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    if (lower === 'any') continue;

    const canonical = TRANSMISSION_CANONICAL_MAP[lower];
    if (canonical && ALLOWED_TRANSMISSIONS.includes(canonical)) {
      if (!result.includes(canonical)) {
        result.push(canonical);
      }
    } else {
      console.warn(`[RequirementService] Unknown transmission dropped: "${trimmed}"`);
    }
  }
  return result;
}

/**
 * Resolves purchase_plan / purchase_plan_days into an integer number of days.
 * Handles inputs like: 30, "30", "30 Days", "1 Month", "Immediate"
 *
 * @param {string|number|null|undefined} raw
 * @returns {number} Days between 1 and 365 (default: 30)
 */
function resolvePurchasePlanDays(raw) {
  if (raw === undefined || raw === null || raw === '') return 30;
  if (typeof raw === 'number' && !isNaN(raw)) {
    return Math.min(Math.max(parseInt(raw, 10), 1), 365);
  }
  const str = String(raw).trim().toLowerCase();
  const numMatch = str.match(/\d+/);
  if (numMatch) {
    const num = parseInt(numMatch[0], 10);
    if (str.includes('month')) return Math.min(num * 30, 365);
    if (str.includes('week')) return Math.min(num * 7, 365);
    if (str.includes('year')) return 365;
    return Math.min(Math.max(num, 1), 365);
  }
  if (str.includes('immediate') || str.includes('urgent')) return 7;
  return 30;
}

const requirementIncludes = [
  { model: Brand, as: 'brand', attributes: ['id', 'name'] },
  { model: Model, as: 'carModel', attributes: ['id', 'name'] },
  { model: CarType, as: 'vehicleType', attributes: ['id', 'name'] },
];

/**
 * Normalizes requirement JSON response with helper fields.
 */
function formatRequirement(reqInstance) {
  if (!reqInstance) return null;
  const json = typeof reqInstance.toJSON === 'function' ? reqInstance.toJSON() : { ...reqInstance };
  const targetType = json.target_type || (json.vehicle_type_id ? 'commercial' : 'car');
  const { PART_TYPE_LABELS } = require('../validations/sparePartValidation');
  const partTypeName = json.part_type ? (PART_TYPE_LABELS[json.part_type] || json.part_type) : null;

  return {
    ...json,
    target_type: targetType,
    brand_name: json.brand?.name || json.brand_name || null,
    model_name: json.carModel?.name || null,
    vehicle_type_name: json.vehicleType?.name || null,
    part_type_name: partTypeName,
    vehicle_name: targetType === 'commercial'
      ? [json.brand?.name, json.vehicleType?.name, json.year].filter(Boolean).join(' ') || 'Commercial Requirement'
      : (targetType === 'bike'
          ? [json.brand?.name, json.carModel?.name || json.vehicleType?.name, json.year].filter(Boolean).join(' ') || 'Bike Requirement'
          : (targetType === 'spare_part'
              ? [json.brand?.name || json.brand_name, partTypeName, json.vehicleType?.name, json.vehicle_category && json.vehicle_category !== 'all' ? `(${json.vehicle_category})` : null, json.description].filter(Boolean).join(' ') || 'Spare Part Requirement'
              : (targetType === 'bicycle'
                  ? [json.brand?.name || json.brand_name, 'Bicycle', json.description].filter(Boolean).join(' ') || 'Bicycle Requirement'
                  : [json.brand?.name, json.carModel?.name, json.year].filter(Boolean).join(' ') || 'Car Requirement'))),
  };
}

exports.parseTransmissionList = parseTransmissionList;
exports.ALLOWED_TRANSMISSIONS = ALLOWED_TRANSMISSIONS;
exports.resolvePurchasePlanDays = resolvePurchasePlanDays;
exports.formatRequirement = formatRequirement;

const normalizeTargetTypeFilter = (raw) => {
  if (!raw) return null;
  const lower = String(raw).trim().toLowerCase();
  if (lower === 'all') return 'all';
  if (lower === 'cars') return 'car';
  if (lower === 'commercials') return 'commercial';
  if (lower === 'bikes') return 'bike';
  if (['spare_part', 'spare_parts', 'spare-part', 'spare-parts', 'sparepart', 'spareparts'].includes(lower)) return 'spare_part';
  if (['bicycle', 'bicycles', 'cycle', 'cycles'].includes(lower)) return 'bicycle';
  return lower;
};

/**
 * Resolves a CarType / VehicleType UUID, slug, or name to its UUID.
 */
const resolveVehicleTypeId = async (typeInput, transaction = null) => {
  if (!typeInput) return null;
  if (isUuid(typeInput)) {
    const vt = await CarType.findByPk(typeInput, { transaction });
    return vt ? vt.id : null;
  }
  const trimmedType = String(typeInput).trim();
  const vt = await CarType.findOne({
    where: {
      [Op.or]: [
        { slug: trimmedType.toLowerCase() },
        { name: trimmedType },
      ],
    },
    transaction,
  });
  return vt ? vt.id : null;
};

/**
 * Create a new Buying Requirement (Polymorphic: Car, Commercial Vehicle, or Bike)
 */
exports.createRequirement = async (userId, data) => {
  const rawTarget = data.target_type
    ? normalizeTargetTypeFilter(data.target_type)
    : (data.vehicle_type_id || data.vehicleTypeName ? 'commercial' : 'car');
  const targetType = rawTarget;
  const purchaseDays = resolvePurchasePlanDays(data.purchase_plan_days !== undefined ? data.purchase_plan_days : data.purchase_plan);

  const expiryDate = new Date();
  expiryDate.setDate(expiryDate.getDate() + purchaseDays);

  const minPrice = (data.min_price !== undefined && data.min_price !== '')
    ? data.min_price
    : (data.price && typeof data.price === 'object' && data.price.min !== undefined && data.price.min !== '' ? data.price.min : null);
  const maxPrice = (data.max_price !== undefined && data.max_price !== '')
    ? data.max_price
    : (data.price && typeof data.price === 'object' && data.price.max !== undefined && data.price.max !== '' ? data.price.max : null);
  const minKm = (data.min_km !== undefined && data.min_km !== '')
    ? data.min_km
    : (data.km_driven && typeof data.km_driven === 'object' && data.km_driven.min !== undefined && data.km_driven.min !== ''
      ? data.km_driven.min
      : (data.km && typeof data.km === 'object' && data.km.min !== undefined && data.km.min !== '' ? data.km.min : null));
  const maxKm = (data.max_km !== undefined && data.max_km !== '')
    ? data.max_km
    : (data.km_driven && typeof data.km_driven === 'object' && data.km_driven.max !== undefined && data.km_driven.max !== ''
      ? data.km_driven.max
      : (data.km && typeof data.km === 'object' && data.km.max !== undefined && data.km.max !== '' ? data.km.max : null));

  if (targetType === 'commercial') {
    // ── 1. Commercial Vehicle Requirement ──────────────────────────────
    const brandInput = data.brand_id || data.brandName || data.brand;
    if (!brandInput) throw new AppError('brand_id or brandName is required for commercial requirements', 400);

    let brandId = null;
    if (isUuid(brandInput) || !isNaN(brandInput)) {
      brandId = await resolveBrandId(brandInput);
    }
    if (!brandId) {
      const br = await Brand.findOne({ where: { name: String(brandInput).trim() } });
      brandId = br ? br.id : null;
    }
    if (!brandId) throw new AppError('Brand not found', 404);

    const typeInput = data.vehicle_type_id || data.vehicleTypeName || data.vehicle_type;
    if (!typeInput) throw new AppError('vehicle_type_id or vehicleTypeName is required for commercial requirements', 400);

    const vehicleTypeId = await resolveVehicleTypeId(typeInput);
    if (!vehicleTypeId) throw new AppError('Vehicle type not found', 404);

    const requirement = await Requirement.create({
      target_type: 'commercial',
      user_id: userId,
      brand_id: brandId,
      vehicle_type_id: vehicleTypeId,
      model_id: null,
      year: data.year || null,
      min_price: minPrice,
      max_price: maxPrice,
      min_km: minKm,
      max_km: maxKm,
      body_type: data.body_type || null,
      transmission: null,
      board_type: data.board_type || null,
      color: data.color || null,
      purchase_plan_days: purchaseDays,
      expiry_date: expiryDate,
      status: 'active',
      description: data.description || null,
    });

    const dashboardService = require('./dashboardService');
    await dashboardService.invalidateDashboardCache(userId);

    const saved = await Requirement.findByPk(requirement.id, {
      include: requirementIncludes,
    });
    return formatRequirement(saved);
  }

  // ── 1b. Bike Requirement ───────────────────────────────────────────
  if (targetType === 'bike') {
    const brandId = await resolveBrandId(data.brand_id || data.brandName || data.brand);
    if (!brandId) throw new AppError('Brand not found', 404);

    let modelId = null;
    const rawModelInput = data.model_id || data.modelName || data.model;
    if (rawModelInput) {
      modelId = await resolveModelId(rawModelInput, brandId, data.body_type || 'Motorcycle');
      if (!modelId) throw new AppError('Model not found', 404);
      const model = await Model.findByPk(modelId);
      const modelBrandId = model ? (model.brandId || model.brand_id) : null;
      if (model && modelBrandId && modelBrandId !== brandId) {
        throw new AppError('Model does not belong to the selected brand', 400);
      }
    }

    let vehicleTypeId = null;
    const rawVtInput = data.vehicle_type_id || data.vehicleTypeName || data.vehicle_type;
    if (rawVtInput) {
      vehicleTypeId = await resolveVehicleTypeId(rawVtInput);
      if (!vehicleTypeId) throw new AppError('Vehicle type not found', 404);
    }

    let normalizedTransmission = null;
    if (data.transmission !== undefined && data.transmission !== null) {
      const parsed = parseTransmissionList(data.transmission);
      normalizedTransmission = parsed.length > 0 ? parsed.join(', ') : null;
    }

    const requirement = await Requirement.create({
      target_type: 'bike',
      user_id: userId,
      brand_id: brandId,
      model_id: modelId,
      vehicle_type_id: vehicleTypeId,
      year: data.year || null,
      min_price: minPrice,
      max_price: maxPrice,
      min_km: minKm,
      max_km: maxKm,
      body_type: data.body_type || null,
      transmission: normalizedTransmission,
      color: data.color || null,
      purchase_plan_days: purchaseDays,
      expiry_date: expiryDate,
      status: 'active',
      description: data.description || null,
    });

    const dashboardService = require('./dashboardService');
    await dashboardService.invalidateDashboardCache(userId);

    const saved = await Requirement.findByPk(requirement.id, {
      include: requirementIncludes,
    });
    return formatRequirement(saved);
  }

  // ── 1c. Spare Part Requirement ─────────────────────────────────────
  if (targetType === 'spare_part') {
    const { normalizeVehicleCategory, normalizePartType } = require('../validations/sparePartValidation');

    let resolvedPartType = null;
    const rawPartType = data.part_type ?? data.partType ?? (data.type && normalizePartType(data.type) ? data.type : null);
    if (rawPartType !== undefined && rawPartType !== null && rawPartType !== '') {
      resolvedPartType = normalizePartType(rawPartType);
      if (!resolvedPartType) {
        throw new AppError('Invalid part_type. Allowed: wheels-and-tyres, audio-and-other-accessories, other-spare-parts', 400);
      }
    }

    const typeInput =
      data.vehicle_type_id ||
      data.type_id ||
      data.vehicleTypeName ||
      data.vehicle_type ||
      (data.type && !normalizePartType(data.type) ? data.type : null);

    let vehicleTypeId = null;
    let derivedVcat = null;
    if (typeInput) {
      vehicleTypeId = await resolveVehicleTypeId(typeInput);
      if (!vehicleTypeId) throw new AppError('Spare part vehicle category type not found', 404);
      const vt = await CarType.findByPk(vehicleTypeId);
      if (vt) derivedVcat = normalizeVehicleCategory(vt.slug || vt.name);
    }

    const rawVcat = data.vehicle_category || data.vehicleCategory;
    const normalizedVcat = rawVcat ? normalizeVehicleCategory(rawVcat) : derivedVcat;

    const rawBrandName = data.brand_name ?? data.brandName ?? data.brand;
    const normalizedBrandName = rawBrandName && String(rawBrandName).trim() !== '' ? String(rawBrandName).trim() : null;

    const requirement = await Requirement.create({
      target_type: 'spare_part',
      user_id: userId,
      brand_id: null,
      brand_name: normalizedBrandName,
      model_id: null,
      vehicle_type_id: vehicleTypeId,
      part_type: resolvedPartType,
      vehicle_category: normalizedVcat,
      min_price: minPrice,
      max_price: maxPrice,
      body_type: data.condition ? String(data.condition).trim().toLowerCase() : (data.body_type || null),
      purchase_plan_days: purchaseDays,
      expiry_date: expiryDate,
      status: 'active',
      description: data.description || null,
    });

    const dashboardService = require('./dashboardService');
    await dashboardService.invalidateDashboardCache(userId);

    const saved = await Requirement.findByPk(requirement.id, {
      include: requirementIncludes,
    });
    return formatRequirement(saved);
  }

  // ── 1d. Bicycle Requirement (ignores model_id, year, vehicle_type_id) ─
  if (targetType === 'bicycle') {
    const brandInput = data.brand_id || data.brandName || data.brand || data.brand_name;
    let resolvedBrandId = null;
    let resolvedBrandName = null;

    if (brandInput) {
      resolvedBrandId = await resolveBrandId(brandInput);
      if (resolvedBrandId) {
        const b = await Brand.findByPk(resolvedBrandId);
        resolvedBrandName = b ? b.name : null;
      } else if (data.brand_id && isUuid(data.brand_id)) {
        throw new AppError('Bicycle brand not found', 404);
      } else {
        resolvedBrandName = String(brandInput).trim() || null;
      }
    }

    const requirement = await Requirement.create({
      target_type: 'bicycle',
      user_id: userId,
      brand_id: resolvedBrandId,
      brand_name: resolvedBrandName,
      model_id: null,
      vehicle_type_id: null,
      year: null,
      min_price: minPrice,
      max_price: maxPrice,
      body_type: data.condition ? String(data.condition).trim().toLowerCase() : null,
      purchase_plan_days: purchaseDays,
      expiry_date: expiryDate,
      status: 'active',
      description: data.description || null,
    });

    const dashboardService = require('./dashboardService');
    await dashboardService.invalidateDashboardCache(userId);

    const saved = await Requirement.findByPk(requirement.id, {
      include: requirementIncludes,
    });
    return formatRequirement(saved);
  }

  // ── 2. Car Requirement ─────────────────────────────────────────────
  const brandId = await resolveBrandId(data.brand_id || data.brandName || data.brand);
  if (!brandId) {
    throw new AppError('Brand not found', 404);
  }

  const modelId = await resolveModelId(data.model_id || data.modelName || data.model, brandId, data.body_type || 'SUV');
  if (!modelId) {
    throw new AppError('Model not found', 404);
  }
  const model = await Model.findByPk(modelId);
  const modelBrandId = model ? (model.brandId || model.brand_id) : null;
  if (model && modelBrandId && modelBrandId !== brandId) {
    throw new AppError('Model does not belong to the selected brand', 400);
  }

  let normalizedTransmission = null;
  if (data.transmission !== undefined && data.transmission !== null) {
    const parsed = parseTransmissionList(data.transmission);
    normalizedTransmission = parsed.length > 0 ? parsed.join(', ') : null;
  }

  const requirement = await Requirement.create({
    target_type: 'car',
    user_id: userId,
    brand_id: brandId,
    model_id: modelId,
    vehicle_type_id: null,
    year: data.year || null,
    min_price: minPrice,
    max_price: maxPrice,
    min_km: minKm,
    max_km: maxKm,
    body_type: data.body_type || 'SUV',
    transmission: normalizedTransmission,
    board_type: data.board_type || 'Own Board',
    color: data.color || null,
    purchase_plan_days: purchaseDays,
    expiry_date: expiryDate,
    status: 'active',
    description: data.description || null,
  });

  const dashboardService = require('./dashboardService');
  await dashboardService.invalidateDashboardCache(userId);

  const saved = await Requirement.findByPk(requirement.id, {
    include: requirementIncludes,
  });
  return formatRequirement(saved);
};

/**
 * Get all requirements belonging to the authenticated user.
 * Supports filters: status ('active', 'inactive', 'expired', 'bought', 'sold', 'deleted', 'all'), target_type ('car', 'commercial', 'all')
 */
exports.getMyRequirements = async (userId, filters = {}) => {
  // 1. Run dynamic expiry logic: auto-expire requirements whose time has passed
  await Requirement.update(
    { status: 'expired' },
    {
      where: {
        user_id: userId,
        status: 'active',
        expiry_date: { [Op.lt]: new Date() },
      },
    }
  );

  const limit = parseInt(filters.limit) || 20;
  const page = parseInt(filters.page) || 1;
  const offset = (page - 1) * limit;

  const where = { user_id: userId };
  const andConditions = [];

  // Status filtering with alias normalization
  if (filters.status && filters.status !== 'all') {
    const s = String(filters.status).toLowerCase();
    if (s === 'active') {
      where.status = 'active';
      where.expiry_date = { [Op.gt]: new Date() };
    } else if (s === 'inactive' || s === 'expired') {
      andConditions.push({
        [Op.or]: [
          { status: 'expired' },
          { status: 'active', expiry_date: { [Op.lte]: new Date() } },
        ],
      });
    } else if (s === 'bought' || s === 'sold') {
      where.status = 'bought';
    } else if (s === 'deleted') {
      where.status = 'deleted';
    } else {
      where.status = s;
    }
  }

  // Target type filtering
  const countWhere = { user_id: userId };
  const rawTargetType = filters.target_type || filters.type || filters.targetType || null;
  const normTargetType = normalizeTargetTypeFilter(rawTargetType);
  if (normTargetType && normTargetType !== 'all') {
    if (normTargetType === 'commercial') {
      where.target_type = 'commercial';
      countWhere.target_type = 'commercial';
    } else if (normTargetType === 'car') {
      const carCond = { [Op.or]: [{ target_type: 'car' }, { target_type: null }] };
      andConditions.push(carCond);
      countWhere[Op.or] = carCond[Op.or];
    } else {
      where.target_type = normTargetType;
      countWhere.target_type = normTargetType;
    }
  }

  if (andConditions.length > 0) {
    where[Op.and] = andConditions;
  }

  const [statusCounts, { count, rows }] = await Promise.all([
    Requirement.findAll({
      where: countWhere,
      attributes: ['status', [sequelize.fn('COUNT', sequelize.col('id')), 'count']],
      group: ['status'],
      raw: true,
    }),
    Requirement.findAndCountAll({
      where,
      include: requirementIncludes,
      limit,
      offset,
      order: [['created_at', 'DESC']],
    }),
  ]);

  const summary = {
    total: 0,
    active: 0,
    expired: 0,
    bought: 0,
    deleted: 0,
  };
  statusCounts.forEach((r) => {
    const s = (r.status || '').toLowerCase();
    const c = parseInt(r.count, 10) || 0;
    summary.total += c;
    if (summary[s] !== undefined) {
      summary[s] = c;
    }
  });

  return {
    summary,
    total: count,
    requirements: rows.map(formatRequirement),
    page,
    limit,
    totalPages: Math.ceil(count / limit),
  };
};

/**
 * Get a single requirement by ID (ownership protected)
 */
exports.getRequirementById = async (requirementId, userId) => {
  const requirement = await Requirement.findOne({
    where: { id: requirementId },
    include: requirementIncludes,
  });

  if (!requirement) {
    throw new AppError('Requirement not found', 404);
  }

  if (requirement.user_id !== userId) {
    throw new AppError('Unauthorized to view this requirement', 403);
  }

  // Dynamic expiry: auto-expire if active and past expiry date
  if (requirement.status === 'active' && requirement.expiry_date && new Date(requirement.expiry_date) < new Date()) {
    await requirement.update({ status: 'expired' });
  }

  return formatRequirement(requirement);
};

/**
 * Update a requirement (all fields except status)
 */
exports.updateRequirement = async (requirementId, userId, data) => {
  const transaction = await sequelize.transaction();

  try {
    const requirement = await Requirement.findOne({
      where: { id: requirementId },
      transaction,
    });

    if (!requirement) {
      throw new AppError('Requirement not found', 404);
    }

    if (requirement.user_id !== userId) {
      throw new AppError('Unauthorized to update this requirement', 403);
    }

    const targetType = (data.target_type || requirement.target_type || 'car').toLowerCase();
    const updateData = {};

    // 1. Resolve Brand (car/bike/commercial use Brand UUID FK; spare_part uses free-text brand_name; bicycle resolves optional Brand UUID + brand_name)
    let resolvedBrandId = requirement.brand_id;
    const brandInput = data.brand_id || data.brandName || data.brand;
    if (!['spare_part', 'bicycle'].includes(targetType) && brandInput) {
      if (isUuid(brandInput) || !isNaN(brandInput)) {
        resolvedBrandId = await resolveBrandId(brandInput, transaction);
      }
      if (!resolvedBrandId) {
        const br = await Brand.findOne({ where: { name: String(brandInput).trim() }, transaction });
        resolvedBrandId = br ? br.id : null;
      }
      if (!resolvedBrandId) throw new AppError('Brand not found', 404);
      updateData.brand_id = resolvedBrandId;
    }

    // 2. Resolve Model or Vehicle Type
    if (targetType === 'commercial') {
      const typeInput = data.vehicle_type_id || data.vehicleTypeName || data.vehicle_type;
      if (typeInput) {
        let vehicleTypeId = null;
        if (isUuid(typeInput)) {
          const vt = await CarType.findByPk(typeInput, { transaction });
          vehicleTypeId = vt ? vt.id : null;
        } else {
          const trimmedType = String(typeInput).trim();
          const vt = await CarType.findOne({
            where: {
              [Op.or]: [
                { slug: trimmedType.toLowerCase() },
                { name: trimmedType },
              ],
            },
            transaction,
          });
          vehicleTypeId = vt ? vt.id : null;
        }
        if (!vehicleTypeId) throw new AppError('Vehicle type not found', 404);
        updateData.vehicle_type_id = vehicleTypeId;
      }
      updateData.target_type = 'commercial';
    } else if (targetType === 'bike') {
      const modelInput = data.model_id || data.modelName || data.model;
      if (modelInput) {
        const resolvedModelId = await resolveModelId(modelInput, resolvedBrandId, data.body_type || 'Motorcycle', transaction);
        if (!resolvedModelId) throw new AppError('Model not found', 404);
        updateData.model_id = resolvedModelId;
      }
      const typeInput = data.vehicle_type_id || data.vehicleTypeName || data.vehicle_type;
      if (typeInput !== undefined) {
        if (typeInput === '' || typeInput === null) {
          updateData.vehicle_type_id = null;
        } else {
          let vehicleTypeId = null;
          if (isUuid(typeInput)) {
            const vt = await CarType.findByPk(typeInput, { transaction });
            vehicleTypeId = vt ? vt.id : null;
          } else {
            const trimmedType = String(typeInput).trim();
            const vt = await CarType.findOne({
              where: {
                [Op.or]: [
                  { slug: trimmedType.toLowerCase() },
                  { name: trimmedType },
                ],
              },
              transaction,
            });
            vehicleTypeId = vt ? vt.id : null;
          }
          if (!vehicleTypeId) throw new AppError('Vehicle type not found', 404);
          updateData.vehicle_type_id = vehicleTypeId;
        }
      }
      updateData.target_type = 'bike';
    } else if (targetType === 'spare_part') {
      const { normalizeVehicleCategory, normalizePartType } = require('../validations/sparePartValidation');

      const rawPartType = data.part_type !== undefined ? data.part_type : data.partType;
      if (rawPartType !== undefined) {
        if (rawPartType === '' || rawPartType === null) {
          updateData.part_type = null;
        } else {
          const parsedPartType = normalizePartType(rawPartType);
          if (!parsedPartType) {
            throw new AppError('Invalid part_type. Allowed: wheels-and-tyres, audio-and-other-accessories, other-spare-parts', 400);
          }
          updateData.part_type = parsedPartType;
        }
      } else if (data.type && normalizePartType(data.type)) {
        updateData.part_type = normalizePartType(data.type);
      }

      const typeInput =
        data.vehicle_type_id !== undefined
          ? data.vehicle_type_id
          : (data.type_id !== undefined
              ? data.type_id
              : (data.vehicleTypeName !== undefined
                  ? data.vehicleTypeName
                  : (data.vehicle_type !== undefined
                      ? data.vehicle_type
                      : (data.type !== undefined && !normalizePartType(data.type) ? data.type : undefined))));
      if (typeInput !== undefined) {
        if (typeInput === '' || typeInput === null) {
          updateData.vehicle_type_id = null;
        } else {
          const vehicleTypeId = await resolveVehicleTypeId(typeInput, transaction);
          if (!vehicleTypeId) throw new AppError('Spare part vehicle category type not found', 404);
          updateData.vehicle_type_id = vehicleTypeId;
          if (data.vehicle_category === undefined && data.vehicleCategory === undefined) {
            const vt = await CarType.findByPk(vehicleTypeId, { transaction });
            if (vt) updateData.vehicle_category = normalizeVehicleCategory(vt.slug || vt.name);
          }
        }
      }
      if (data.vehicle_category !== undefined || data.vehicleCategory !== undefined) {
        const rawVc = data.vehicle_category ?? data.vehicleCategory;
        updateData.vehicle_category = rawVc ? normalizeVehicleCategory(rawVc) : null;
      }
      if (data.brand_name !== undefined || data.brandName !== undefined || data.brand !== undefined) {
        const rawBn = data.brand_name ?? data.brandName ?? data.brand;
        updateData.brand_name = rawBn && String(rawBn).trim() !== '' ? String(rawBn).trim() : null;
      }
      if (data.condition !== undefined) {
        updateData.body_type = data.condition ? String(data.condition).trim().toLowerCase() : null;
      }
      updateData.target_type = 'spare_part';
    } else if (targetType === 'bicycle') {
      const bInput = data.brand_id !== undefined ? data.brand_id : (data.brandName ?? data.brand ?? data.brand_name);
      if (bInput !== undefined) {
        if (bInput === '' || bInput === null) {
          updateData.brand_id = null;
          updateData.brand_name = null;
        } else {
          const foundBrandId = await resolveBrandId(bInput, transaction);
          if (foundBrandId) {
            updateData.brand_id = foundBrandId;
            const br = await Brand.findByPk(foundBrandId, { transaction });
            updateData.brand_name = br ? br.name : null;
          } else if (data.brand_id && isUuid(data.brand_id)) {
            throw new AppError('Bicycle brand not found', 404);
          } else {
            updateData.brand_id = null;
            updateData.brand_name = String(bInput).trim() || null;
          }
        }
      }
      if (data.condition !== undefined) {
        updateData.body_type = data.condition ? String(data.condition).trim().toLowerCase() : null;
      }
      updateData.model_id = null;
      updateData.vehicle_type_id = null;
      updateData.year = null;
      updateData.target_type = 'bicycle';
    } else {
      // Car target
      let resolvedModelId = requirement.model_id;
      const modelInput = data.model_id || data.modelName || data.model;
      if (modelInput) {
        resolvedModelId = await resolveModelId(modelInput, resolvedBrandId, data.body_type || requirement.body_type || 'SUV', transaction);
        if (!resolvedModelId) throw new AppError('Model not found', 404);
        const model = await Model.findByPk(resolvedModelId, { transaction });
        const modelBrandId = model ? (model.brandId || model.brand_id) : null;
        if (model && modelBrandId && modelBrandId !== resolvedBrandId) {
          throw new AppError('Model does not belong to the selected brand', 400);
        }
        updateData.model_id = resolvedModelId;
      }
      updateData.target_type = 'car';
    }

    // 3. Prepare common fields
    const allowedFields = [
      'year',
      'min_price',
      'max_price',
      'min_km',
      'max_km',
      'body_type',
      'transmission',
      'board_type',
      'color',
      'description',
    ];

    for (const field of allowedFields) {
      if (targetType === 'bicycle' && field === 'year') continue;
      if (data[field] !== undefined) {
        if (field === 'transmission') {
          const parsed = parseTransmissionList(data.transmission);
          updateData.transmission = parsed.length > 0 ? parsed.join(', ') : null;
        } else {
          updateData[field] = data[field] === '' ? null : data[field];
        }
      }
    }

    if (data.price && typeof data.price === 'object') {
      if (data.price.min !== undefined) updateData.min_price = data.price.min === '' ? null : data.price.min;
      if (data.price.max !== undefined) updateData.max_price = data.price.max === '' ? null : data.price.max;
    }
    const kmObj = (data.km_driven && typeof data.km_driven === 'object')
      ? data.km_driven
      : (data.km && typeof data.km === 'object' ? data.km : null);
    if (kmObj) {
      if (kmObj.min !== undefined) updateData.min_km = kmObj.min === '' ? null : kmObj.min;
      if (kmObj.max !== undefined) updateData.max_km = kmObj.max === '' ? null : kmObj.max;
    }

    // Range consistency validation
    const targetMinPrice = updateData.min_price !== undefined ? updateData.min_price : requirement.min_price;
    const targetMaxPrice = updateData.max_price !== undefined ? updateData.max_price : requirement.max_price;
    if (targetMinPrice !== null && targetMinPrice !== undefined && targetMaxPrice !== null && targetMaxPrice !== undefined) {
      if (Number(targetMinPrice) > Number(targetMaxPrice)) {
        throw new AppError('min_price cannot be greater than max_price', 400);
      }
    }

    const targetMinKm = updateData.min_km !== undefined ? updateData.min_km : requirement.min_km;
    const targetMaxKm = updateData.max_km !== undefined ? updateData.max_km : requirement.max_km;
    if (targetMinKm !== null && targetMinKm !== undefined && targetMaxKm !== null && targetMaxKm !== undefined) {
      if (Number(targetMinKm) > Number(targetMaxKm)) {
        throw new AppError('min_km cannot be greater than max_km', 400);
      }
    }

    // Purchase plan update
    if (data.purchase_plan !== undefined || data.purchase_plan_days !== undefined) {
      const days = resolvePurchasePlanDays(data.purchase_plan_days !== undefined ? data.purchase_plan_days : data.purchase_plan);
      const createdDate = new Date(requirement.created_at || requirement.createdAt);
      updateData.expiry_date = new Date(createdDate.getTime() + days * 24 * 60 * 60 * 1000);
      updateData.purchase_plan_days = days;
    }

    await requirement.update(updateData, { transaction });
    await transaction.commit();

    const dashboardService = require('./dashboardService');
    await dashboardService.invalidateDashboardCache(userId);

    return await exports.getRequirementById(requirementId, userId);
  } catch (error) {
    await transaction.rollback();
    throw error;
  }
};

/**
 * Update the status of a requirement ('active', 'expired', 'inactive', 'bought', 'sold', 'deleted')
 */
exports.updateRequirementStatus = async (requirementId, userId, data) => {
  const requirement = await Requirement.findOne({
    where: { id: requirementId, user_id: userId },
  });

  if (!requirement) {
    throw new AppError('Requirement not found or unauthorized', 404);
  }

  let newStatus = String(data.status).toLowerCase();
  if (newStatus === 'sold') newStatus = 'bought';
  if (newStatus === 'inactive') newStatus = 'expired';

  const updateFields = { status: newStatus };

  if (newStatus === 'bought') {
    updateFields.bought_from = data.bought_from;
  } else {
    updateFields.bought_from = null;
  }

  await requirement.update(updateFields);

  const dashboardService = require('./dashboardService');
  await dashboardService.invalidateDashboardCache(userId);

  const saved = await Requirement.findByPk(requirement.id, {
    include: requirementIncludes,
  });
  return formatRequirement(saved);
};

/**
 * Soft delete a requirement
 */
exports.deleteRequirement = async (requirementId, userId) => {
  const requirement = await Requirement.findOne({
    where: { id: requirementId, user_id: userId },
  });

  if (!requirement) {
    throw new AppError('Requirement not found or unauthorized', 404);
  }

  await requirement.update({
    status: 'deleted',
    bought_from: null,
  });

  const dashboardService = require('./dashboardService');
  await dashboardService.invalidateDashboardCache(userId);

  return { success: true };
};

/**
 * Admin view: Fetch all requirements with status, user, and date range filters
 */
exports.getAllRequirementsForAdmin = async (filters = {}) => {
  const { normalizeAdminCategory, getScooterTypeIds, buildBikeCategoryScopeCondition } = require('../utils/adminCategoryHelper');
  const limit = parseInt(filters.limit, 10) || 20;
  const page = parseInt(filters.page, 10) || 1;
  const offset = (page - 1) * limit;

  const where = {};
  const andConditions = [];

  if (filters.status && filters.status !== 'all') {
    const s = String(filters.status).toLowerCase();
    if (s === 'active') {
      where.status = 'active';
      where.expiry_date = { [Op.gt]: new Date() };
    } else if (s === 'inactive' || s === 'expired') {
      andConditions.push({
        [Op.or]: [
          { status: 'expired' },
          { status: 'active', expiry_date: { [Op.lte]: new Date() } },
        ],
      });
    } else if (s === 'bought' || s === 'sold') {
      where.status = 'bought';
    } else if (s === 'deleted') {
      where.status = 'deleted';
    } else {
      where.status = s;
    }
  }

  const rawCategory = filters.category || filters.target_type || filters.type || filters.targetType || null;
  const category = normalizeAdminCategory(rawCategory);
  if (category && category !== 'all') {
    if (category === 'commercial' || category === 'spare_part' || category === 'bicycle') {
      where.target_type = category;
    } else if (category === 'car') {
      andConditions.push({ [Op.or]: [{ target_type: 'car' }, { target_type: null }] });
    } else if (category === 'scooter' || category === 'bike') {
      where.target_type = 'bike';
      const scootyTypeIds = await getScooterTypeIds();
      const bikeScope = buildBikeCategoryScopeCondition(category, scootyTypeIds);
      if (bikeScope) {
        andConditions.push(bikeScope);
      }
    }
  }

  if (filters.user_id) where.user_id = filters.user_id;
  if (filters.brand_id) where.brand_id = filters.brand_id;
  if (filters.vehicle_type_id) where.vehicle_type_id = filters.vehicle_type_id;
  if (filters.model_id) where.model_id = filters.model_id;

  if (filters.start_date || filters.end_date) {
    where.created_at = {};
    if (filters.start_date) where.created_at[Op.gte] = new Date(filters.start_date);
    if (filters.end_date) where.created_at[Op.lte] = new Date(filters.end_date);
  }

  if (andConditions.length > 0) {
    where[Op.and] = andConditions;
  }

  const { count, rows } = await Requirement.findAndCountAll({
    where,
    include: [
      { model: User, as: 'user', attributes: ['id', 'full_name', 'phone', 'email'] },
      ...requirementIncludes,
    ],
    limit,
    offset,
    order: [['created_at', 'DESC']],
  });

  return {
    total: count,
    requirements: rows.map(formatRequirement),
    page,
    limit,
    totalPages: Math.ceil(count / limit) || 1,
    ...(category && category !== 'all' ? { category } : {}),
  };
};

/**
 * Match active vehicles to a requirement (polymorphic: matches cars or commercial vehicles)
 */
exports.matchCarsToRequirement = async (requirementId, userId, queryParams = {}) => {
  const requirement = await Requirement.findOne({
    where: { id: requirementId },
    include: requirementIncludes,
  });

  if (!requirement) {
    throw new AppError('Requirement not found', 404);
  }

  if (requirement.user_id !== userId) {
    throw new AppError('Unauthorized to search vehicles for this requirement', 403);
  }

  if (requirement.status === 'deleted') {
    throw new AppError('Cannot search vehicles for a deleted requirement', 400);
  }

  // Dynamic expiry: update if past expiry
  if (requirement.status === 'active' && requirement.expiry_date && new Date(requirement.expiry_date) < new Date()) {
    await requirement.update({ status: 'expired' });
  }

  if (requirement.status === 'expired') {
    throw new AppError('Cannot search vehicles for an expired requirement', 400);
  }

  const page = parseInt(queryParams.page) || 1;
  const limit = parseInt(queryParams.limit) || 20;
  const sortBy = queryParams.sortBy || 'created_at';
  const sortOrder = queryParams.sortOrder || 'DESC';

  const targetType = requirement.target_type || (requirement.vehicle_type_id ? 'commercial' : 'car');

  // ── Commercial Vehicle Match ──────────────────────────────────────────
  if (targetType === 'commercial') {
    const { CommercialVehicle, CommercialVehicleImage, User: UserModel, State, District, City, Wishlist, DealerProfile } = require('../models');
    const { transformCommercialVehicleImages, getCommercialWishlistCountMap } = require('./commercialVehicleService');
    const baseUrl = process.env.BASE_URL || 'https://pre-owned-cars-backend.onrender.com';

    const where = {
      status: 'active',
    };

    if (requirement.brand_id) {
      where.brand_id = requirement.brand_id;
    }
    if (requirement.vehicle_type_id) {
      where.vehicle_type_id = requirement.vehicle_type_id;
    }
    if (requirement.year) {
      where.year = requirement.year;
    }

    if (requirement.min_price || requirement.max_price) {
      where.price = {};
      if (requirement.min_price) where.price[Op.gte] = parseFloat(requirement.min_price);
      if (requirement.max_price) where.price[Op.lte] = parseFloat(requirement.max_price);
    }

    if (requirement.min_km || requirement.max_km) {
      where.km_driven = {};
      if (requirement.min_km) where.km_driven[Op.gte] = parseInt(requirement.min_km, 10);
      if (requirement.max_km) where.km_driven[Op.lte] = parseInt(requirement.max_km, 10);
    }

    const offset = (page - 1) * limit;

    const { count, rows } = await CommercialVehicle.findAndCountAll({
      where,
      include: [
        { model: Brand, as: 'brand', attributes: ['id', 'name'] },
        { model: CarType, as: 'vehicleType', attributes: ['id', 'name'] },
        { model: CommercialVehicleImage, as: 'images', attributes: ['id', 'image_url', 'is_primary'] },
        {
          model: UserModel,
          as: 'seller',
          attributes: ['id', 'full_name', 'phone', 'role', 'city'],
          include: [
            { model: District, as: 'district', attributes: ['id', 'name'] },
            { model: DealerProfile, as: 'dealerProfile', attributes: ['company_name'] },
          ],
        },
        { model: State, as: 'state', attributes: ['id', 'name'] },
        { model: District, as: 'district', attributes: ['id', 'name'] },
        { model: City, as: 'city', attributes: ['id', 'name'] },
      ],
      order: [[sortBy, sortOrder]],
      limit,
      offset,
    });

    const vehicleIds = rows.map((v) => v.id);

    let wishlistSet = new Set();
    const [userWishlists, wishlistCountMap] = await Promise.all([
      userId && vehicleIds.length > 0
        ? Wishlist.findAll({
            where: { user_id: userId, target_type: 'commercial', target_id: vehicleIds },
            attributes: ['target_id'],
            raw: true,
          })
        : Promise.resolve([]),
      getCommercialWishlistCountMap(vehicleIds),
    ]);

    if (userId) {
      wishlistSet = new Set(userWishlists.map((w) => w.target_id));
    }

    const transformedVehicles = rows.map((v) => {
      const transformed = transformCommercialVehicleImages(v, baseUrl, { id: userId });
      transformed.target_type = 'commercial';
      const isW = wishlistSet.has(v.id);
      return {
        ...transformed,
        isWishlist: isW,
        is_wishlist: isW,
        wishlist_count: wishlistCountMap[v.id] || 0,
        cityDetail: transformed.cityDetail || transformed.city || null,
        districtDetail: transformed.districtDetail || transformed.district || null,
        stateDetail: transformed.stateDetail || transformed.state || null,
        dealerProfile: transformed.dealerProfile || transformed.seller?.dealerProfile || null,
      };
    });

    return {
      total: count,
      page,
      limit,
      totalPages: Math.ceil(count / limit),
      target_type: 'commercial',
      requirement: formatRequirement(requirement),
      vehicles: transformedVehicles,
      cars: transformedVehicles, // backward compatibility
      listings: transformedVehicles, // backward compatibility
      data: transformedVehicles, // backward compatibility
    };
  }

  // ── Bike Match ─────────────────────────────────────────────────────────
  if (targetType === 'bike') {
    const bikeService = require('./bikeService');
    const bikeFilters = {};
    if (requirement.brand_id) bikeFilters.brand_id = requirement.brand_id;
    if (requirement.model_id) bikeFilters.model_id = requirement.model_id;
    if (requirement.vehicle_type_id) bikeFilters.vehicle_type_id = requirement.vehicle_type_id;
    if (requirement.year) bikeFilters.min_year = requirement.year;
    if (requirement.min_price) bikeFilters.min_price = requirement.min_price;
    if (requirement.max_price) bikeFilters.max_price = requirement.max_price;
    if (requirement.min_km) bikeFilters.min_km = requirement.min_km;
    if (requirement.max_km) bikeFilters.max_km = requirement.max_km;

    const result = await bikeService.getBikes(bikeFilters, page, limit, sortBy, sortOrder, userId, null);
    return {
      total: result.pagination.total,
      page: result.pagination.page,
      limit: result.pagination.limit,
      totalPages: result.pagination.totalPages,
      target_type: 'bike',
      requirement: formatRequirement(requirement),
      vehicles: result.bikes,
      bikes: result.bikes,
      cars: result.bikes,
      listings: result.bikes,
      data: result.bikes,
    };
  }

  // ── Spare Part Match ───────────────────────────────────────────────────
  if (targetType === 'spare_part') {
    const sparePartService = require('./sparePartService');
    const spFilters = {};
    if (requirement.part_type) spFilters.part_type = requirement.part_type;
    if (requirement.vehicle_type_id) spFilters.vehicle_type_id = requirement.vehicle_type_id;
    if (requirement.brand_name) spFilters.brand_name = requirement.brand_name;
    if (requirement.vehicle_category && requirement.vehicle_category !== 'all') {
      spFilters.vehicle_category = requirement.vehicle_category;
      spFilters.include_universal = true;
    }
    if (requirement.body_type && ['new', 'used'].includes(requirement.body_type.toLowerCase())) {
      spFilters.condition = requirement.body_type.toLowerCase();
    }
    if (requirement.min_price) spFilters.min_price = requirement.min_price;
    if (requirement.max_price) spFilters.max_price = requirement.max_price;
    if (requirement.description && !queryParams.q) {
      const cleanedWords = String(requirement.description)
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 2 && !['need', 'want', 'looking', 'for', 'the', 'and', 'with', 'used', 'new', 'any', 'buy'].includes(w));
      if (cleanedWords.length > 0) {
        spFilters.search = cleanedWords.slice(0, 4).join(' ');
      }
    }

    const result = await sparePartService.getSpareParts(spFilters, page, limit, sortBy, sortOrder, userId, null);
    return {
      total: result.pagination.total,
      page: result.pagination.page,
      limit: result.pagination.limit,
      totalPages: result.pagination.totalPages,
      target_type: 'spare_part',
      requirement: formatRequirement(requirement),
      vehicles: result.spare_parts,
      spare_parts: result.spare_parts,
      listings: result.spare_parts,
      data: result.spare_parts,
    };
  }

  // ── Bicycle Match ──────────────────────────────────────────────────────
  if (targetType === 'bicycle') {
    const bicycleService = require('./bicycleService');
    const bcFilters = {};
    if (requirement.brand_id) {
      bcFilters.brand_id = requirement.brand_id;
    } else if (requirement.brand_name) {
      bcFilters.brand = requirement.brand_name;
    }
    if (requirement.body_type && ['new', 'used'].includes(requirement.body_type.toLowerCase())) {
      bcFilters.condition = requirement.body_type.toLowerCase();
    }
    if (requirement.min_price) bcFilters.min_price = requirement.min_price;
    if (requirement.max_price) bcFilters.max_price = requirement.max_price;
    if (requirement.description && !queryParams.q) {
      const cleanedWords = String(requirement.description)
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 2 && !['need', 'want', 'looking', 'for', 'the', 'and', 'with', 'used', 'new', 'any', 'buy', 'bicycle', 'cycle'].includes(w));
      if (cleanedWords.length > 0) {
        bcFilters.search = cleanedWords.slice(0, 4).join(' ');
      }
    }

    const result = await bicycleService.getBicycles(bcFilters, page, limit, sortBy, sortOrder, userId, null);
    return {
      total: result.pagination.total,
      page: result.pagination.page,
      limit: result.pagination.limit,
      totalPages: result.pagination.totalPages,
      target_type: 'bicycle',
      requirement: formatRequirement(requirement),
      vehicles: result.bicycles,
      bicycles: result.bicycles,
      listings: result.bicycles,
      data: result.bicycles,
    };
  }

  // ── Car Match ──────────────────────────────────────────────────────────
  const carFilters = {};

  if (requirement.brand_id) carFilters.brands = [requirement.brand_id];
  if (requirement.model_id) carFilters.models = [requirement.model_id];
  if (requirement.year) carFilters.min_year = requirement.year;
  if (requirement.min_price) carFilters.min_price = requirement.min_price;
  if (requirement.max_price) carFilters.max_price = requirement.max_price;
  if (requirement.min_km) carFilters.min_km = requirement.min_km;
  if (requirement.max_km) carFilters.max_km = requirement.max_km;
  if (requirement.body_type) carFilters.body_types = [requirement.body_type];

  if (requirement.transmission) {
    const parsed = parseTransmissionList(requirement.transmission);
    if (parsed.length > 0) {
      carFilters.transmissions = parsed.join(',');
    }
  }

  if (requirement.board_type) carFilters.board_types = [requirement.board_type];

  const carService = require('./carService');
  const result = await carService.getCars(carFilters, page, limit, sortBy, sortOrder, userId);

  const matchedCars = (result.cars || []).map((car) => ({
    ...car,
    cityDetail: car.cityDetail || car.city || null,
    districtDetail: car.districtDetail || car.district || null,
    stateDetail: car.stateDetail || car.state || null,
    dealerProfile: car.dealerProfile || car.seller?.dealerProfile || null,
  }));

  return {
    ...result,
    target_type: 'car',
    requirement: formatRequirement(requirement),
    vehicles: matchedCars,
    cars: matchedCars,
    listings: matchedCars,
    data: matchedCars,
  };
};

/**
 * Checks if a newly posted Bike matches any active Buyer Requirements and creates notifications.
 */
exports.checkBikeRequirementMatches = async (bike) => {
  if (!bike || (bike.status && bike.status !== 'active')) return [];
  const activeReqs = await Requirement.findAll({
    where: {
      target_type: 'bike',
      status: 'active',
      brand_id: bike.brand_id,
      user_id: { [Op.ne]: bike.user_id },
      expiry_date: { [Op.gte]: new Date() },
    },
  });

  if (!activeReqs.length) return [];

  const matchedUsers = [];
  const { Notification } = require('../models');
  const pushNotificationService = require('./pushNotificationService');

  for (const req of activeReqs) {
    if (req.model_id && req.model_id !== bike.model_id) continue;
    if (req.vehicle_type_id && bike.vehicle_type_id && req.vehicle_type_id !== bike.vehicle_type_id) continue;
    if (req.vehicle_type_id && !bike.vehicle_type_id) continue;
    if (req.min_price && Number(bike.price) < Number(req.min_price)) continue;
    if (req.max_price && Number(bike.price) > Number(req.max_price)) continue;
    if (req.year && bike.year < req.year) continue;
    if (req.min_km && bike.km_driven < req.min_km) continue;
    if (req.max_km && bike.km_driven > req.max_km) continue;

    // Deduplicate notification per buyer and bike
    const existingNotification = await Notification.findOne({
      where: {
        user_id: req.user_id,
        target_type: 'bike',
        target_id: bike.id,
        type: 'requirement_match',
      },
    });

    if (!existingNotification) {
      const message = `A new bike matching your requirement (${bike.title || 'Bike'}) was listed at ₹${bike.price}.`;
      await Notification.create({
        user_id: req.user_id,
        requirement_id: req.id,
        target_type: 'bike',
        target_id: bike.id,
        car_id: null,
        type: 'requirement_match',
        message,
      });

      await pushNotificationService.sendPushToUser(
        req.user_id,
        'New Bike Match! 🏍️',
        message,
        {
          bikeId: bike.id,
          target_id: bike.id,
          target_type: 'bike',
          requirementId: req.id,
          type: 'requirement_match',
        }
      ).catch(() => {});

      matchedUsers.push(req.user_id);
    }
  }
  return matchedUsers;
};

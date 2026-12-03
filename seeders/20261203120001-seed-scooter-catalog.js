'use strict';

const { randomUUID } = require('crypto');

const slugify = (str) =>
  String(str)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');

const SCOOTER_VEHICLE_TYPES = [
  { name: 'Petrol Scooters', slug: 'petrol-scooters', order: 1 },
  { name: 'Electric Scooters', slug: 'electric-scooters', order: 2 },
  { name: 'Maxi Scooters', slug: 'maxi-scooters', order: 3 },
];

/**
 * Normalized scooter/two-wheeler brands (46 canonical brands):
 * - Merged 'Odysee' -> 'Odysse'
 * - Merged 'Other' -> 'Other Brands'
 */
const SCOOTER_BRANDS = [
  '22Kymco',
  'Ampere',
  'Aprilia',
  'Avan Motors',
  'Bajaj',
  'Benling',
  'BGauss',
  'BMW',
  'Bounce',
  'Chetak',
  'EeVe',
  'Eider',
  'Evolet',
  'Gemopai',
  'Hero',
  'Hero Electric',
  'Hero Honda',
  'Honda',
  'Hop Electric',
  'Husqvarna',
  'Hyosung',
  'iVOOMi',
  'Joy e-bike',
  'Kinetic',
  'Lambretta',
  'LML',
  'Mahindra',
  'Numeros',
  'Odysse',
  'Okaya',
  'OLA',
  'Okinawa',
  'Other Brands',
  'Piaggio',
  'PURE EV',
  'River',
  'Simple Energy',
  'Suzuki',
  'Techo Electra',
  'TVS',
  'Twenty Two Motors',
  'UM',
  'Vespa',
  'Vida',
  'Yamaha',
  'Yo',
];

/**
 * Normalized Yamaha scooter models (15 models):
 * - Dropped 'yamaha-neo' (kept 'Neo')
 * - Normalized 'Ray ZR 125' -> 'RayZR 125'
 */
const YAMAHA_SCOOTER_MODELS = [
  { name: 'Fascino 125', body_type: 'Scooter' },
  { name: 'RayZR 125 Fi Hybrid', body_type: 'Scooter' },
  { name: 'Ray [2016]', body_type: 'Scooter' },
  { name: 'Ray Z', body_type: 'Scooter' },
  { name: 'Alpha', body_type: 'Scooter' },
  { name: 'Fascino 110', body_type: 'Scooter' },
  { name: 'Cygnus Ray ZR', body_type: 'Scooter' },
  { name: 'RayZR 125', body_type: 'Scooter' },
  { name: '150cc Scooter', body_type: 'Scooter' },
  { name: "D'eLight", body_type: 'Scooter' },
  { name: 'Neo', body_type: 'Electric Scooter' },
  { name: 'Ray 125', body_type: 'Scooter' },
  { name: 'Fascino', body_type: 'Scooter' },
  { name: 'Nmax 155', body_type: 'Maxi Scooter' },
  { name: 'Aerox 155', body_type: 'Maxi Scooter' },
];

async function runScooterCatalogSeed(seq) {
  // 1. Ensure 'Scooty' category exists
  let scootyCategoryId;
  const [catRows] = await seq.query("SELECT id FROM categories WHERE slug = 'scooty' LIMIT 1");
  if (catRows.length > 0) {
    scootyCategoryId = catRows[0].id;
  } else {
    scootyCategoryId = randomUUID();
    await seq.query(
      "INSERT INTO categories (id, name, slug, `order`, is_active, created_at, updated_at) VALUES (:id, 'Scooty', 'scooty', 3, 1, NOW(), NOW())",
      { replacements: { id: scootyCategoryId } }
    );
  }

  // 2. Upsert the 3 Scooter Vehicle Types under 'Scooty' category
  const scootyTypeIds = [];
  for (const vt of SCOOTER_VEHICLE_TYPES) {
    const [existing] = await seq.query(
      'SELECT id FROM car_types WHERE slug = :slug OR LOWER(name) = LOWER(:name) LIMIT 1',
      { replacements: { slug: vt.slug, name: vt.name } }
    );
    let typeId;
    if (existing.length > 0) {
      typeId = existing[0].id;
      await seq.query(
        'UPDATE car_types SET category_id = :catId, `order` = :order, is_active = 1, updated_at = NOW() WHERE id = :id',
        { replacements: { catId: scootyCategoryId, order: vt.order, id: typeId } }
      );
    } else {
      typeId = randomUUID();
      await seq.query(
        'INSERT INTO car_types (id, name, slug, category_id, `order`, is_active, created_at, updated_at) VALUES (:id, :name, :slug, :catId, :order, 1, NOW(), NOW())',
        { replacements: { id: typeId, name: vt.name, slug: vt.slug, catId: scootyCategoryId, order: vt.order } }
      );
    }
    scootyTypeIds.push({ id: typeId, slug: vt.slug });
  }

  const defaultScooterTypeId = scootyTypeIds[0].id; // Petrol Scooters

  // 3. Upsert all 46 normalized Scooter Brands
  const brandMap = {};
  for (const brandName of SCOOTER_BRANDS) {
    const slug = slugify(brandName);
    const [existingBrand] = await seq.query(
      'SELECT id FROM brands WHERE LOWER(name) = LOWER(:name) OR slug = :slug LIMIT 1',
      { replacements: { name: brandName, slug } }
    );
    let brandId;
    if (existingBrand.length > 0) {
      brandId = existingBrand[0].id;
    } else {
      brandId = randomUUID();
      await seq.query(
        'INSERT INTO brands (id, name, slug, type_id, is_active, created_at, updated_at) VALUES (:id, :name, :slug, :typeId, 1, NOW(), NOW())',
        { replacements: { id: brandId, name: brandName, slug, typeId: defaultScooterTypeId } }
      );
    }
    brandMap[brandName] = brandId;

    for (const t of scootyTypeIds) {
      const [pivot] = await seq.query(
        'SELECT id FROM brand_types WHERE brand_id = :brandId AND type_id = :typeId LIMIT 1',
        { replacements: { brandId, typeId: t.id } }
      );
      if (pivot.length === 0) {
        await seq.query(
          'INSERT INTO brand_types (id, brand_id, type_id, created_at, updated_at) VALUES (:id, :brandId, :typeId, NOW(), NOW())',
          { replacements: { id: randomUUID(), brandId, typeId: t.id } }
        );
      }
    }
  }

  // 4. Clean up brand_types pollution: remove non-scooter brands from Scooty types and legacy Bike 'scooters' type
  const scootyBrandIds = Object.values(brandMap);
  const [legacyScooterTypes] = await seq.query("SELECT id FROM car_types WHERE slug = 'scooters'");
  const allScooterTypeIdsToClean = [
    ...scootyTypeIds.map((t) => t.id),
    ...legacyScooterTypes.map((t) => t.id),
  ];

  if (allScooterTypeIdsToClean.length > 0 && scootyBrandIds.length > 0) {
    await seq.query(
      'DELETE FROM brand_types WHERE type_id IN (:typeIds) AND brand_id NOT IN (:brandIds)',
      { replacements: { typeIds: allScooterTypeIdsToClean, brandIds: scootyBrandIds } }
    );
  }

  // 5. Clean up & upsert Yamaha scooter models under Scooty category
  const yamahaId = brandMap.Yamaha;
  if (yamahaId) {
    // Drop junk 'yamaha-neo' if present
    await seq.query(
      "DELETE FROM models WHERE brand_id = :brandId AND LOWER(name) = 'yamaha-neo'",
      { replacements: { brandId: yamahaId } }
    );

    // Normalize 'Ray ZR 125' -> 'RayZR 125' if no bikes reference the duplicate
    const [rayZrRows] = await seq.query(
      "SELECT id, name FROM models WHERE brand_id = :brandId AND LOWER(name) IN ('ray zr 125', 'rayzr 125')",
      { replacements: { brandId: yamahaId } }
    );
    const canonicalRay = rayZrRows.find((r) => r.name.toLowerCase() === 'rayzr 125');
    const spacedRay = rayZrRows.find((r) => r.name.toLowerCase() === 'ray zr 125');
    if (canonicalRay && spacedRay) {
      await seq.query('UPDATE bikes SET model_id = :target WHERE model_id = :dup', {
        replacements: { target: canonicalRay.id, dup: spacedRay.id },
      });
      await seq.query('DELETE FROM models WHERE id = :dup', { replacements: { dup: spacedRay.id } });
    } else if (spacedRay && !canonicalRay) {
      await seq.query("UPDATE models SET name = 'RayZR 125' WHERE id = :id", {
        replacements: { id: spacedRay.id },
      });
    }

    for (const m of YAMAHA_SCOOTER_MODELS) {
      const [existingModel] = await seq.query(
        'SELECT id FROM models WHERE brand_id = :brandId AND LOWER(name) = LOWER(:name) LIMIT 1',
        { replacements: { brandId: yamahaId, name: m.name } }
      );
      if (existingModel.length > 0) {
        await seq.query(
          'UPDATE models SET category_id = :catId, body_type = :bodyType, is_active = 1, updated_at = NOW() WHERE id = :id',
          { replacements: { catId: scootyCategoryId, bodyType: m.body_type, id: existingModel[0].id } }
        );
      } else {
        await seq.query(
          'INSERT INTO models (id, name, brand_id, category_id, body_type, is_active, created_at, updated_at) VALUES (:id, :name, :brandId, :catId, :bodyType, 1, NOW(), NOW())',
          {
            replacements: {
              id: randomUUID(),
              name: m.name,
              brandId: yamahaId,
              catId: scootyCategoryId,
              bodyType: m.body_type,
            },
          }
        );
      }
    }
  }

  // 6. Reassign seeded Scooter models & existing Scooter listings into Scooty taxonomy
  if (scootyBrandIds.length > 0) {
    await seq.query(
      "UPDATE models SET category_id = :catId WHERE brand_id IN (:brandIds) AND body_type IN ('Scooter', 'Petrol Scooter', 'Electric Scooter', 'Maxi Scooter')",
      { replacements: { catId: scootyCategoryId, brandIds: scootyBrandIds } }
    );
  }

  if (legacyScooterTypes.length > 0) {
    await seq.query(
      'UPDATE bikes SET vehicle_type_id = :defaultScooterTypeId WHERE vehicle_type_id IN (:legacyIds)',
      {
        replacements: {
          defaultScooterTypeId,
          legacyIds: legacyScooterTypes.map((t) => t.id),
        },
      }
    );
  }

  return {
    scootyCategoryId,
    scootyTypeIds,
    brandCount: SCOOTER_BRANDS.length,
    yamahaModelCount: YAMAHA_SCOOTER_MODELS.length,
  };
}

module.exports = {
  up: async (queryInterface) => {
    await runScooterCatalogSeed(queryInterface.sequelize);
  },

  down: async (queryInterface) => {
    const seq = queryInterface.sequelize;
    const [catRows] = await seq.query("SELECT id FROM categories WHERE slug = 'scooty' LIMIT 1");
    if (catRows.length > 0) {
      const scootyCategoryId = catRows[0].id;
      await seq.query(
        'DELETE bt FROM brand_types bt JOIN car_types ct ON bt.type_id = ct.id WHERE ct.category_id = :catId',
        { replacements: { catId: scootyCategoryId } }
      );
      await seq.query(
        'DELETE FROM car_types WHERE category_id = :catId AND slug IN (:slugs)',
        { replacements: { catId: scootyCategoryId, slugs: SCOOTER_VEHICLE_TYPES.map((t) => t.slug) } }
      );
    }
  },

  runScooterCatalogSeed,
  SCOOTER_VEHICLE_TYPES,
  SCOOTER_BRANDS,
  YAMAHA_SCOOTER_MODELS,
};

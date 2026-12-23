'use strict';

require('dotenv').config();
const crypto = require('crypto');
const sequelize = require('../src/config/database');
const { Category, CarType, Brand, BrandType } = require('../src/models');
const { Op } = require('sequelize');

const BICYCLE_BRANDS = [
  'Hercules',
  'Hero',
  'Adrenix',
  'Atlas',
  'BSA',
  'BTwin',
  'Firefox',
  'G Sports',
  'Giant',
  'HRX',
  'Keysto',
  'Leader',
  'Montra',
  'Ninety one',
  'Scott',
  'Trek',
  'Triban',
  'Vector 91',
  'Other Brands',
];

const POLYMORPHIC_TABLES = [
  'wishlists',
  'leads',
  'requirements',
  'views',
  'car_reports',
  'notifications',
];

const toSlug = (str) =>
  String(str)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

async function runMigration() {
  console.log(`[Bicycles Migration] Connecting to DB: ${process.env.DB_HOST}/${process.env.DB_NAME}`);
  await sequelize.authenticate();

  // 1. Create bicycles table idempotently (never drop/recreate)
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS bicycles (
      id CHAR(36) CHARACTER SET utf8mb3 COLLATE utf8mb3_bin NOT NULL,
      user_id CHAR(36) CHARACTER SET utf8mb3 COLLATE utf8mb3_bin NOT NULL,
      brand_id CHAR(36) CHARACTER SET utf8mb3 COLLATE utf8mb3_bin NOT NULL,
      brand_name VARCHAR(100) DEFAULT NULL,
      vehicle_type_id CHAR(36) CHARACTER SET utf8mb3 COLLATE utf8mb3_bin DEFAULT NULL,
      \`condition\` ENUM('new','used') DEFAULT NULL,
      title VARCHAR(200) NOT NULL,
      description TEXT DEFAULT NULL,
      video_url VARCHAR(500) DEFAULT NULL,
      audio_url VARCHAR(500) DEFAULT NULL,
      price DECIMAL(10,2) NOT NULL,
      price_negotiable TINYINT(1) NOT NULL DEFAULT 0,
      state_id CHAR(36) CHARACTER SET utf8mb3 COLLATE utf8mb3_bin DEFAULT NULL,
      district_id CHAR(36) CHARACTER SET utf8mb3 COLLATE utf8mb3_bin DEFAULT NULL,
      city_id CHAR(36) CHARACTER SET utf8mb3 COLLATE utf8mb3_bin DEFAULT NULL,
      posted_by_type ENUM('customer','dealer') NOT NULL DEFAULT 'customer',
      b2b_listing TINYINT(1) NOT NULL DEFAULT 0,
      status ENUM('sold','active','deleted','expired') NOT NULL DEFAULT 'active',
      slug VARCHAR(255) NOT NULL,
      views_count INT(11) NOT NULL DEFAULT 0,
      is_featured TINYINT(1) NOT NULL DEFAULT 0,
      featured_until DATETIME DEFAULT NULL,
      approved_at DATETIME DEFAULT NULL,
      approved_by CHAR(36) CHARACTER SET utf8mb3 COLLATE utf8mb3_bin DEFAULT NULL,
      rejection_reason TEXT DEFAULT NULL,
      deleted_at DATETIME DEFAULT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uniq_bicycles_slug (slug),
      KEY idx_bicycles_user_status (user_id, status),
      KEY idx_bicycles_brand_status (brand_id, status),
      KEY idx_bicycles_type_status (vehicle_type_id, status),
      KEY idx_bicycles_condition_status (\`condition\`, status),
      KEY idx_bicycles_city_status (city_id, status),
      KEY idx_bicycles_state_id (state_id),
      KEY idx_bicycles_district_id (district_id),
      KEY idx_bicycles_status_created (status, created_at),
      KEY idx_bicycles_status_price (status, price),
      CONSTRAINT bicycles_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE ON UPDATE CASCADE,
      CONSTRAINT bicycles_brand_fk FOREIGN KEY (brand_id) REFERENCES brands (id) ON DELETE RESTRICT ON UPDATE CASCADE,
      CONSTRAINT bicycles_type_fk FOREIGN KEY (vehicle_type_id) REFERENCES car_types (id) ON DELETE SET NULL ON UPDATE CASCADE,
      CONSTRAINT bicycles_state_fk FOREIGN KEY (state_id) REFERENCES states (id) ON DELETE SET NULL ON UPDATE CASCADE,
      CONSTRAINT bicycles_district_fk FOREIGN KEY (district_id) REFERENCES districts (id) ON DELETE SET NULL ON UPDATE CASCADE,
      CONSTRAINT bicycles_city_fk FOREIGN KEY (city_id) REFERENCES cities (id) ON DELETE SET NULL ON UPDATE CASCADE,
      CONSTRAINT bicycles_approver_fk FOREIGN KEY (approved_by) REFERENCES users (id) ON DELETE SET NULL ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
  `);
  console.log('✅ Verified bicycles table.');

  // 2. Create bicycle_images table idempotently
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS bicycle_images (
      id CHAR(36) CHARACTER SET utf8mb3 COLLATE utf8mb3_bin NOT NULL,
      bicycle_id CHAR(36) CHARACTER SET utf8mb3 COLLATE utf8mb3_bin NOT NULL,
      image_url VARCHAR(500) NOT NULL,
      public_id VARCHAR(255) DEFAULT NULL,
      is_primary TINYINT(1) NOT NULL DEFAULT 0,
      sort_order INT(11) NOT NULL DEFAULT 0,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_bicycle_images_bicycle (bicycle_id),
      KEY idx_bicycle_images_sort (bicycle_id, sort_order),
      CONSTRAINT bicycle_images_bicycle_fk FOREIGN KEY (bicycle_id) REFERENCES bicycles (id) ON DELETE CASCADE ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
  `);
  console.log('✅ Verified bicycle_images table.');

  // 3. Safely extend target_type ENUM across polymorphic tables (checks existing definition first, never drops data)
  const enumTx = await sequelize.transaction();
  try {
    for (const table of POLYMORPHIC_TABLES) {
      const [cols] = await sequelize.query(`SHOW COLUMNS FROM \`${table}\` LIKE 'target_type'`, { transaction: enumTx });
      const currentType = cols[0]?.Type || '';
      if (!currentType.includes("'bicycle'")) {
        await sequelize.query(
          `ALTER TABLE \`${table}\` MODIFY COLUMN target_type ENUM('car','commercial','bike','spare_part','bicycle') NOT NULL DEFAULT 'car';`,
          { transaction: enumTx }
        );
        console.log(`✅ Updated ${table}.target_type ENUM to include 'bicycle'.`);
      } else {
        console.log(`ℹ️ ${table}.target_type ENUM already includes 'bicycle'.`);
      }
    }
    await enumTx.commit();
  } catch (enumErr) {
    await enumTx.rollback();
    throw enumErr;
  }

  // 4. Seed Category ('Bicycles'), CarType ('Bicycles'), and all 19 OLX Brands mapped strictly via brand_types
  const tx = await sequelize.transaction();
  try {
    let bicycleCat = await Category.findOne({ where: { slug: 'bicycles' }, transaction: tx });
    if (!bicycleCat) {
      bicycleCat = await Category.create({
        id: crypto.randomUUID(),
        name: 'Bicycles',
        slug: 'bicycles',
        order: 5,
        is_active: true,
      }, { transaction: tx });
      console.log(`✅ Created Bicycles category (${bicycleCat.id}).`);
    } else {
      await bicycleCat.update({ name: 'Bicycles', order: 5, is_active: true }, { transaction: tx });
      console.log(`ℹ️ Bicycles category verified (${bicycleCat.id}).`);
    }

    let bicycleType = await CarType.findOne({
      where: {
        [Op.or]: [
          { slug: 'bicycles' },
          { category_id: bicycleCat.id },
        ],
      },
      transaction: tx,
    });

    if (!bicycleType) {
      bicycleType = await CarType.create({
        id: crypto.randomUUID(),
        name: 'Bicycles',
        slug: 'bicycles',
        category_id: bicycleCat.id,
        order: 1,
        is_active: true,
      }, { transaction: tx });
      console.log(`✅ Created Bicycles vehicle type (${bicycleType.id}).`);
    } else {
      await bicycleType.update({
        name: 'Bicycles',
        slug: 'bicycles',
        category_id: bicycleCat.id,
        is_active: true,
      }, { transaction: tx });
      console.log(`ℹ️ Bicycles vehicle type verified (${bicycleType.id}).`);
    }

    for (const rawName of BICYCLE_BRANDS) {
      const brandSlug = toSlug(rawName);
      let brand = await Brand.findOne({
        where: {
          [Op.or]: [
            sequelize.where(sequelize.fn('LOWER', sequelize.col('name')), rawName.toLowerCase()),
            { slug: brandSlug },
          ],
        },
        transaction: tx,
      });

      if (!brand) {
        brand = await Brand.create({
          id: crypto.randomUUID(),
          name: rawName,
          slug: brandSlug,
          type_id: bicycleType.id,
          is_active: true,
        }, { transaction: tx });
        console.log(`✅ Seeded bicycle brand: ${rawName} (${brand.id})`);
      } else {
        await brand.update({
          slug: brand.slug || brandSlug,
          is_active: true,
        }, { transaction: tx });
        console.log(`ℹ️ Reused existing brand for Bicycles: ${brand.name} (${brand.id})`);
      }

      const [existingLink] = await sequelize.query(
        'SELECT id FROM brand_types WHERE brand_id = :brandId AND type_id = :typeId LIMIT 1',
        { replacements: { brandId: brand.id, typeId: bicycleType.id }, transaction: tx }
      );
      if (!existingLink || existingLink.length === 0) {
        await BrandType.create({
          id: crypto.randomUUID(),
          brand_id: brand.id,
          type_id: bicycleType.id,
        }, { transaction: tx });
      }
    }

    await tx.commit();
    console.log('🎉 Bicycles Phase 1 migration & 19-brand seeding complete.');
  } catch (err) {
    await tx.rollback();
    throw err;
  }
}

runMigration()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ Bicycles migration failed:', err);
    process.exit(1);
  });

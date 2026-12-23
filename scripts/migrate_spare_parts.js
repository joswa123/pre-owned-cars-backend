'use strict';

require('dotenv').config();
const crypto = require('crypto');
const sequelize = require('../src/config/database');
const { Category, CarType } = require('../src/models');

// Categories exposed in GET /api/v1/types?category=spare-parts (1st step selector)
const SPARE_PART_CATEGORY_TYPES = [
  { name: 'Cars', slug: 'cars', order: 1 },
  { name: 'Bikes', slug: 'bikes', order: 2 },
  { name: 'Scooty', slug: 'scooty', order: 3 },
  { name: 'Commercial', slug: 'commercial', order: 4 },
];

// Spare part item types exposed in GET /api/v1/spare-parts/types (2nd step selector: Type *)
const LEGACY_PART_TYPE_SLUGS = [
  'wheels-and-tyres',
  'audio-and-other-accessories',
  'other-spare-parts',
];

const POLYMORPHIC_TABLES = [
  'wishlists',
  'leads',
  'requirements',
  'views',
  'car_reports',
  'notifications',
];

async function runMigration() {
  console.log(`[SpareParts Migration] Connecting to DB: ${process.env.DB_HOST}/${process.env.DB_NAME}`);
  await sequelize.authenticate();

  // 1. Create spare_parts table if not exists
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS spare_parts (
      id CHAR(36) CHARACTER SET utf8mb3 COLLATE utf8mb3_bin NOT NULL,
      user_id CHAR(36) CHARACTER SET utf8mb3 COLLATE utf8mb3_bin NOT NULL,
      vehicle_type_id CHAR(36) CHARACTER SET utf8mb3 COLLATE utf8mb3_bin DEFAULT NULL,
      part_type ENUM('wheels-and-tyres','audio-and-other-accessories','other-spare-parts') DEFAULT NULL,
      vehicle_category ENUM('all','car','bike','scooty','commercial') NOT NULL DEFAULT 'all',
      brand_name VARCHAR(100) DEFAULT NULL,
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
      UNIQUE KEY uniq_spare_parts_slug (slug),
      KEY idx_spare_parts_user_status (user_id, status),
      KEY idx_spare_parts_type_status (vehicle_type_id, status),
      KEY idx_spare_parts_part_type_status (part_type, status),
      KEY idx_spare_parts_vcat_status (vehicle_category, status),
      KEY idx_spare_parts_condition_status (\`condition\`, status),
      KEY idx_spare_parts_city_status (city_id, status),
      KEY idx_spare_parts_state_id (state_id),
      KEY idx_spare_parts_district_id (district_id),
      KEY idx_spare_parts_status_created (status, created_at),
      KEY idx_spare_parts_status_price (status, price),
      CONSTRAINT spare_parts_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE ON UPDATE CASCADE,
      CONSTRAINT spare_parts_type_fk FOREIGN KEY (vehicle_type_id) REFERENCES car_types (id) ON DELETE SET NULL ON UPDATE CASCADE,
      CONSTRAINT spare_parts_state_fk FOREIGN KEY (state_id) REFERENCES states (id) ON DELETE SET NULL ON UPDATE CASCADE,
      CONSTRAINT spare_parts_district_fk FOREIGN KEY (district_id) REFERENCES districts (id) ON DELETE SET NULL ON UPDATE CASCADE,
      CONSTRAINT spare_parts_city_fk FOREIGN KEY (city_id) REFERENCES cities (id) ON DELETE SET NULL ON UPDATE CASCADE,
      CONSTRAINT spare_parts_approver_fk FOREIGN KEY (approved_by) REFERENCES users (id) ON DELETE SET NULL ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
  `);
  console.log('✅ Verified spare_parts table.');

  // Ensure part_type column & nullable vehicle_type_id exist on pre-existing spare_parts tables
  const [spPtCols] = await sequelize.query("SHOW COLUMNS FROM spare_parts LIKE 'part_type'");
  if (!spPtCols || spPtCols.length === 0) {
    await sequelize.query(`
      ALTER TABLE spare_parts
      ADD COLUMN part_type ENUM('wheels-and-tyres','audio-and-other-accessories','other-spare-parts') NULL DEFAULT NULL AFTER vehicle_type_id,
      ADD KEY idx_spare_parts_part_type_status (part_type, status);
    `);
    console.log('✅ Added spare_parts.part_type column.');
  }

  const [spVtCols] = await sequelize.query("SHOW COLUMNS FROM spare_parts LIKE 'vehicle_type_id'");
  if (spVtCols[0] && spVtCols[0].Null === 'NO') {
    await sequelize.query(`ALTER TABLE spare_parts DROP FOREIGN KEY spare_parts_type_fk;`).catch(() => {});
    await sequelize.query(`
      ALTER TABLE spare_parts
      MODIFY COLUMN vehicle_type_id CHAR(36) CHARACTER SET utf8mb3 COLLATE utf8mb3_bin NULL DEFAULT NULL;
    `);
    await sequelize.query(`
      ALTER TABLE spare_parts
      ADD CONSTRAINT spare_parts_type_fk FOREIGN KEY (vehicle_type_id) REFERENCES car_types (id) ON DELETE SET NULL ON UPDATE CASCADE;
    `).catch(() => {});
    console.log('✅ Updated spare_parts.vehicle_type_id to allow NULL.');
  }

  // Ensure video_url and audio_url columns exist on spare_parts
  const [spVidCols] = await sequelize.query("SHOW COLUMNS FROM spare_parts LIKE 'video_url'");
  if (!spVidCols || spVidCols.length === 0) {
    await sequelize.query(`
      ALTER TABLE spare_parts
      ADD COLUMN video_url VARCHAR(500) NULL DEFAULT NULL AFTER description;
    `);
    console.log('✅ Added spare_parts.video_url column.');
  }

  const [spAudCols] = await sequelize.query("SHOW COLUMNS FROM spare_parts LIKE 'audio_url'");
  if (!spAudCols || spAudCols.length === 0) {
    await sequelize.query(`
      ALTER TABLE spare_parts
      ADD COLUMN audio_url VARCHAR(500) NULL DEFAULT NULL AFTER video_url;
    `);
    console.log('✅ Added spare_parts.audio_url column.');
  }

  // 2. Create spare_part_images table if not exists
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS spare_part_images (
      id CHAR(36) CHARACTER SET utf8mb3 COLLATE utf8mb3_bin NOT NULL,
      spare_part_id CHAR(36) CHARACTER SET utf8mb3 COLLATE utf8mb3_bin NOT NULL,
      image_url VARCHAR(500) NOT NULL,
      public_id VARCHAR(255) DEFAULT NULL,
      is_primary TINYINT(1) NOT NULL DEFAULT 0,
      sort_order INT(11) NOT NULL DEFAULT 0,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      KEY idx_spare_part_images_part (spare_part_id),
      KEY idx_spare_part_images_sort (spare_part_id, sort_order),
      CONSTRAINT spare_part_images_part_fk FOREIGN KEY (spare_part_id) REFERENCES spare_parts (id) ON DELETE CASCADE ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
  `);
  console.log('✅ Verified spare_part_images table.');

  // 3. Extend target_type ENUM across polymorphic tables safely
  for (const table of POLYMORPHIC_TABLES) {
    const [cols] = await sequelize.query(`SHOW COLUMNS FROM \`${table}\` LIKE 'target_type'`);
    const currentType = cols[0]?.Type || '';
    if (!currentType.includes("'spare_part'")) {
      await sequelize.query(`
        ALTER TABLE \`${table}\`
        MODIFY COLUMN target_type ENUM('car','commercial','bike','spare_part') NOT NULL DEFAULT 'car';
      `);
      console.log(`✅ Updated ${table}.target_type ENUM to include 'spare_part'.`);
    } else {
      console.log(`ℹ️ ${table}.target_type ENUM already includes 'spare_part'.`);
    }
  }

  // 4. Update requirements table (brand_id nullable, add vehicle_category & part_type)
  const [reqBrandCols] = await sequelize.query("SHOW COLUMNS FROM requirements LIKE 'brand_id'");
  if (reqBrandCols[0] && reqBrandCols[0].Null === 'NO') {
    await sequelize.query(`
      ALTER TABLE requirements
      MODIFY COLUMN brand_id CHAR(36) CHARACTER SET utf8mb3 COLLATE utf8mb3_bin NULL DEFAULT NULL;
    `);
    console.log('✅ Updated requirements.brand_id to allow NULL.');
  }

  const [reqVcatCols] = await sequelize.query("SHOW COLUMNS FROM requirements LIKE 'vehicle_category'");
  if (!reqVcatCols || reqVcatCols.length === 0) {
    await sequelize.query(`
      ALTER TABLE requirements
      ADD COLUMN vehicle_category ENUM('all','car','bike','scooty','commercial') NULL DEFAULT NULL AFTER vehicle_type_id;
    `);
    console.log('✅ Added requirements.vehicle_category column.');
  }

  const [reqPtCols] = await sequelize.query("SHOW COLUMNS FROM requirements LIKE 'part_type'");
  if (!reqPtCols || reqPtCols.length === 0) {
    await sequelize.query(`
      ALTER TABLE requirements
      ADD COLUMN part_type ENUM('wheels-and-tyres','audio-and-other-accessories','other-spare-parts') NULL DEFAULT NULL AFTER vehicle_type_id;
    `);
    console.log('✅ Added requirements.part_type column.');
  }

  const [reqBnCols] = await sequelize.query("SHOW COLUMNS FROM requirements LIKE 'brand_name'");
  if (!reqBnCols || reqBnCols.length === 0) {
    await sequelize.query(`
      ALTER TABLE requirements
      ADD COLUMN brand_name VARCHAR(100) NULL DEFAULT NULL AFTER brand_id;
    `);
    console.log('✅ Added requirements.brand_name column.');
  }

  // 5. Replace old spare-parts CarType rows with Cars, Bikes, Scooty, Commercial under Spare parts category
  const tx = await sequelize.transaction();
  try {
    let spareCat = await Category.findOne({ where: { slug: 'spare-parts' }, transaction: tx });
    if (!spareCat) {
      spareCat = await Category.create({
        id: crypto.randomUUID(),
        name: 'Spare parts',
        slug: 'spare-parts',
        order: 5,
        is_active: true,
      }, { transaction: tx });
      console.log('✅ Created Spare parts category.');
    }

    // Backfill part_type on any existing spare_parts/requirements before removing legacy rows from car_types
    const legacyTypes = await CarType.findAll({
      where: { category_id: spareCat.id, slug: LEGACY_PART_TYPE_SLUGS },
      transaction: tx,
    });

    for (const lt of legacyTypes) {
      await sequelize.query(
        'UPDATE spare_parts SET part_type = COALESCE(part_type, :slug), vehicle_type_id = NULL WHERE vehicle_type_id = :id',
        { replacements: { slug: lt.slug, id: lt.id }, transaction: tx }
      );
      await sequelize.query(
        'UPDATE requirements SET part_type = COALESCE(part_type, :slug), vehicle_type_id = NULL WHERE vehicle_type_id = :id',
        { replacements: { slug: lt.slug, id: lt.id }, transaction: tx }
      );
    }

    const removedCount = await CarType.destroy({
      where: { category_id: spareCat.id, slug: LEGACY_PART_TYPE_SLUGS },
      transaction: tx,
    });
    if (removedCount > 0) {
      console.log(`✅ Removed ${removedCount} old spare-part rows from car_types.`);
    }

    for (const item of SPARE_PART_CATEGORY_TYPES) {
      let existing = await CarType.findOne({
        where: { slug: item.slug },
        transaction: tx,
      });
      if (!existing) {
        existing = await CarType.create({
          id: crypto.randomUUID(),
          name: item.name,
          slug: item.slug,
          category_id: spareCat.id,
          order: item.order,
          is_active: true,
        }, { transaction: tx });
        console.log(`✅ Seeded spare-parts category type: ${item.name} (${existing.id})`);
      } else {
        await existing.update({
          name: item.name,
          category_id: spareCat.id,
          order: item.order,
          is_active: true,
        }, { transaction: tx });
        console.log(`✅ Updated spare-parts category type: ${item.name} (${existing.id})`);
      }
    }

    await tx.commit();
  } catch (err) {
    await tx.rollback();
    throw err;
  }

  console.log('🎉 Spare Parts migration & seeding complete.');
}

if (require.main === module) {
  runMigration()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('❌ Migration failed:', err);
      process.exit(1);
    });
}

module.exports = { runMigration, SPARE_PART_CATEGORY_TYPES, LEGACY_PART_TYPE_SLUGS };

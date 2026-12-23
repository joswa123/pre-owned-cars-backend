'use strict';

const { Op } = require('sequelize');
const sequelize = require('../config/database');
const {
  Car,
  CommercialVehicle,
  Bike,
  SparePart,
  Bicycle,
} = require('../models');
const { AppError } = require('./errorHandler');
const { normalizeAdminCategory, getScooterTypeIds } = require('./adminCategoryHelper');

const DEALER_CATEGORY_DEFINITIONS = [
  { key: 'car', slug: 'cars', countField: 'cars', label: 'Cars' },
  { key: 'commercial', slug: 'commercial', countField: 'commercial', label: 'Commercial Vehicles' },
  { key: 'bike', slug: 'bikes', countField: 'bikes', label: 'Bikes' },
  { key: 'scooter', slug: 'scooters', countField: 'scooters', label: 'Scooters' },
  { key: 'spare_part', slug: 'spare-parts', countField: 'spare_parts', label: 'Spare Parts' },
  { key: 'bicycle', slug: 'bicycles', countField: 'bicycles', label: 'Bicycles' },
];

const KEY_TO_DEFINITION = DEALER_CATEGORY_DEFINITIONS.reduce((acc, item) => {
  acc[item.key] = item;
  return acc;
}, {});

/**
 * Parses a single or comma-separated category string into canonical category keys.
 * Returns { isAll: true, categories: [] } when omitted or 'all'.
 */
const parseDealerCategories = (rawCategory) => {
  if (rawCategory === undefined || rawCategory === null) {
    return { isAll: true, categories: [] };
  }

  const rawTokens = Array.isArray(rawCategory)
    ? rawCategory
    : String(rawCategory).split(',');

  const cleanedTokens = rawTokens
    .map((t) => String(t || '').trim())
    .filter(Boolean);

  if (cleanedTokens.length === 0) {
    return { isAll: true, categories: [] };
  }

  const categories = [];
  for (const token of cleanedTokens) {
    const canonical = normalizeAdminCategory(token);
    if (!canonical) {
      throw new AppError(
        `Invalid dealer category '${token}'. Valid categories: all, ${DEALER_CATEGORY_DEFINITIONS.map((d) => d.slug).join(', ')}.`,
        400
      );
    }
    if (canonical === 'all') {
      return { isAll: true, categories: [] };
    }
    if (!categories.includes(canonical)) {
      categories.push(canonical);
    }
  }

  return { isAll: false, categories };
};

/**
 * Builds SQL EXISTS clause for one canonical public vehicle category.
 */
const buildSingleCategoryExistsSql = (categoryKey, scootyTypeIds = [], userAlias = 'User') => {
  const escapedIds = scootyTypeIds.map((id) => sequelize.escape(id)).join(',');
  const ownerRef = `\`${userAlias}\`.\`id\``;

  if (categoryKey === 'car') {
    return `EXISTS (SELECT 1 FROM cars c WHERE c.user_id = ${ownerRef} AND c.status = 'active' AND c.deleted_at IS NULL)`;
  }
  if (categoryKey === 'commercial') {
    return `EXISTS (SELECT 1 FROM commercial_vehicles cv WHERE cv.user_id = ${ownerRef} AND cv.status = 'active' AND cv.deleted_at IS NULL)`;
  }
  if (categoryKey === 'spare_part') {
    return `EXISTS (SELECT 1 FROM spare_parts sp WHERE sp.user_id = ${ownerRef} AND sp.status = 'active' AND sp.deleted_at IS NULL)`;
  }
  if (categoryKey === 'bicycle') {
    return `EXISTS (SELECT 1 FROM bicycles bc WHERE bc.user_id = ${ownerRef} AND bc.status = 'active' AND bc.deleted_at IS NULL)`;
  }
  if (categoryKey === 'scooter') {
    if (scootyTypeIds.length === 0) return '1 = 0';
    return `EXISTS (SELECT 1 FROM bikes b WHERE b.user_id = ${ownerRef} AND b.status = 'active' AND b.deleted_at IS NULL AND b.vehicle_type_id IN (${escapedIds}))`;
  }
  if (categoryKey === 'bike') {
    const typeClause = scootyTypeIds.length > 0
      ? `(b.vehicle_type_id IS NULL OR b.vehicle_type_id NOT IN (${escapedIds}))`
      : '1 = 1';
    return `EXISTS (SELECT 1 FROM bikes b WHERE b.user_id = ${ownerRef} AND b.status = 'active' AND b.deleted_at IS NULL AND ${typeClause})`;
  }
  return '1 = 0';
};

/**
 * Builds a combined Sequelize literal matching dealers with active listings in any
 * of the provided canonical categories.
 */
const buildDealerCategoryLiteral = async (categories = [], scootyTypeIds = null, userAlias = 'User') => {
  if (!categories || categories.length === 0) return null;

  const needsScootyTypes = categories.includes('bike') || categories.includes('scooter');
  const resolvedScootyIds = needsScootyTypes
    ? (Array.isArray(scootyTypeIds) ? scootyTypeIds : await getScooterTypeIds())
    : [];

  const clauses = categories.map((cat) => buildSingleCategoryExistsSql(cat, resolvedScootyIds, userAlias));
  return sequelize.literal(clauses.length === 1 ? clauses[0] : `(${clauses.join(' OR ')})`);
};

/**
 * Batch computes active listing counts across all 6 categories for the given dealer IDs.
 */
const getPublicDealerInventoryMap = async (dealerIds = [], scootyTypeIds = null) => {
  const result = {};
  if (!dealerIds || dealerIds.length === 0) return result;

  const resolvedScootyIds = Array.isArray(scootyTypeIds) ? scootyTypeIds : await getScooterTypeIds();
  const scootySet = new Set(resolvedScootyIds);

  const [carRows, commRows, bikeRows, sparePartRows, bicycleRows] = await Promise.all([
    Car.findAll({
      attributes: ['user_id', [sequelize.fn('COUNT', sequelize.col('id')), 'count']],
      where: { user_id: dealerIds, status: 'active' },
      group: ['user_id'],
      raw: true,
    }),
    CommercialVehicle.findAll({
      attributes: ['user_id', [sequelize.fn('COUNT', sequelize.col('id')), 'count']],
      where: { user_id: dealerIds, status: 'active' },
      group: ['user_id'],
      raw: true,
    }),
    Bike.findAll({
      attributes: ['user_id', 'vehicle_type_id'],
      where: { user_id: dealerIds, status: 'active' },
      raw: true,
    }),
    SparePart.findAll({
      attributes: ['user_id', [sequelize.fn('COUNT', sequelize.col('id')), 'count']],
      where: { user_id: dealerIds, status: 'active' },
      group: ['user_id'],
      raw: true,
    }),
    Bicycle.findAll({
      attributes: ['user_id', [sequelize.fn('COUNT', sequelize.col('id')), 'count']],
      where: { user_id: dealerIds, status: 'active' },
      group: ['user_id'],
      raw: true,
    }),
  ]);

  dealerIds.forEach((id) => {
    result[id] = {
      cars: 0,
      commercial: 0,
      bikes: 0,
      scooters: 0,
      spare_parts: 0,
      bicycles: 0,
    };
  });

  carRows.forEach((r) => {
    if (result[r.user_id]) result[r.user_id].cars = parseInt(r.count, 10) || 0;
  });
  commRows.forEach((r) => {
    if (result[r.user_id]) result[r.user_id].commercial = parseInt(r.count, 10) || 0;
  });
  bikeRows.forEach((r) => {
    if (!result[r.user_id]) return;
    if (scootySet.has(r.vehicle_type_id)) {
      result[r.user_id].scooters += 1;
    } else {
      result[r.user_id].bikes += 1;
    }
  });
  sparePartRows.forEach((r) => {
    if (result[r.user_id]) result[r.user_id].spare_parts = parseInt(r.count, 10) || 0;
  });
  bicycleRows.forEach((r) => {
    if (result[r.user_id]) result[r.user_id].bicycles = parseInt(r.count, 10) || 0;
  });

  Object.keys(result).forEach((id) => {
    const counts = result[id];
    const total =
      counts.cars +
      counts.commercial +
      counts.bikes +
      counts.scooters +
      counts.spare_parts +
      counts.bicycles;
    const activeCategories = DEALER_CATEGORY_DEFINITIONS
      .filter((def) => (counts[def.countField] || 0) > 0)
      .map((def) => def.slug);

    result[id] = {
      counts: { ...counts, total },
      activeCategories,
    };
  });

  return result;
};

module.exports = {
  DEALER_CATEGORY_DEFINITIONS,
  KEY_TO_DEFINITION,
  parseDealerCategories,
  buildSingleCategoryExistsSql,
  buildDealerCategoryLiteral,
  getPublicDealerInventoryMap,
};

'use strict';

const { Category, CarType } = require('../models');
const { Op } = require('sequelize');
const { findCategoryBySlug } = require('./categoryResolver');

/**
 * Normalizes category / target_type query or path param into canonical keys:
 * 'car' | 'commercial' | 'bike' | 'scooter' | 'all' | null
 */
const normalizeAdminCategory = (raw) => {
  if (raw === undefined || raw === null) return null;
  const lower = String(raw).trim().toLowerCase();
  if (!lower) return null;
  if (lower === 'all') return 'all';
  if (['car', 'cars'].includes(lower)) return 'car';
  if (['commercial', 'commercials', 'commercial_vehicle', 'commercial_vehicles', 'commercialvehicle', 'commercialvehicles'].includes(lower)) {
    return 'commercial';
  }
  if (['bike', 'bikes', 'two-wheeler', 'two_wheeler', 'twowheeler'].includes(lower)) return 'bike';
  if (['scooter', 'scooters', 'scooty'].includes(lower)) return 'scooter';
  if (['spare_part', 'spare_parts', 'spare-part', 'spare-parts', 'sparepart', 'spareparts'].includes(lower)) {
    return 'spare_part';
  }
  if (['bicycle', 'bicycles', 'cycle', 'cycles'].includes(lower)) {
    return 'bicycle';
  }
  return null;
};

/**
 * Resolves all active VehicleType (car_types) IDs belonging to the 'scooty' category.
 */
const getScooterTypeIds = async () => {
  const scootyCat = await findCategoryBySlug('scooty', { attributes: ['id'] });
  if (!scootyCat) return [];
  const types = await CarType.findAll({
    where: { category_id: scootyCat.id, is_active: true },
    attributes: ['id'],
    raw: true,
  });
  return types.map((t) => t.id);
};

/**
 * Builds a Sequelize condition separating Scooty-category bikes from Motorcycle bikes
 * inside the shared `bikes` table.
 */
const buildBikeCategoryScopeCondition = (category, scootyTypeIds = [], fieldName = 'vehicle_type_id') => {
  if (category === 'scooter') {
    return scootyTypeIds.length > 0
      ? { [fieldName]: scootyTypeIds.length === 1 ? scootyTypeIds[0] : { [Op.in]: scootyTypeIds } }
      : { [fieldName]: null };
  }
  if (category === 'bike' && scootyTypeIds.length > 0) {
    return {
      [Op.or]: [
        { [fieldName]: { [Op.notIn]: scootyTypeIds } },
        { [fieldName]: { [Op.is]: null } },
      ],
    };
  }
  return null;
};

module.exports = {
  normalizeAdminCategory,
  getScooterTypeIds,
  buildBikeCategoryScopeCondition,
};

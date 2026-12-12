const { Car, CommercialVehicle, Bike, SparePart, Bicycle } = require('../models');

/**
 * Resolves an entity by targetType and targetId.
 * - targetType === 'car' -> returns Car.findByPk(targetId, options)
 * - targetType === 'commercial' -> returns CommercialVehicle.findByPk(targetId, options)
 * - targetType === 'bike' -> returns Bike.findByPk(targetId, options)
 * - targetType === 'spare_part' -> returns SparePart.findByPk(targetId, options)
 * - targetType === 'bicycle' -> returns Bicycle.findByPk(targetId, options)
 * - unknown targetType -> returns null
 *
 * @param {'car'|'commercial'|'bike'|'spare_part'|'bicycle'|string} targetType
 * @param {string} targetId
 * @param {object} [options] - optional Sequelize find options (attributes, include, etc.)
 * @returns {Promise<object|null>}
 */
async function resolveTarget(targetType, targetId, options = {}) {
  if (!targetType || !targetId) {
    return null;
  }

  const type = String(targetType).toLowerCase();
  if (type === 'car') {
    return await Car.findByPk(targetId, options);
  }

  if (type === 'commercial') {
    return await CommercialVehicle.findByPk(targetId, options);
  }

  if (type === 'bike') {
    return await Bike.findByPk(targetId, options);
  }

  if (type === 'spare_part' || type === 'spare-parts' || type === 'spare_parts') {
    return await SparePart.findByPk(targetId, options);
  }

  if (type === 'bicycle' || type === 'bicycles') {
    return await Bicycle.findByPk(targetId, options);
  }

  return null;
}

module.exports = {
  resolveTarget,
};

'use strict';

const { Op } = require('sequelize');
const { Category } = require('../models');

const SLUG_ALIAS_GROUPS = [
  ['car', 'cars'],
  ['bike', 'bikes', 'two-wheeler', 'two-wheelers', 'motorcycle', 'motorcycles'],
  ['scooty', 'scooter', 'scooters'],
  ['commercial', 'commercials', 'commercial-vehicle', 'commercial-vehicles'],
  ['spare-parts', 'spare-part', 'spare_parts', 'spare_part', 'spareparts', 'sparepart'],
  ['bicycles', 'bicycle', 'cycles', 'cycle'],
];

const SLUG_TO_CANDIDATES = SLUG_ALIAS_GROUPS.reduce((acc, group) => {
  group.forEach((slug) => {
    acc[slug] = group;
  });
  return acc;
}, {});

/**
 * Returns all candidate DB category slugs for an input slug or alias.
 */
const getCategorySlugCandidates = (rawSlug) => {
  if (!rawSlug) return [];
  const lower = String(rawSlug).trim().toLowerCase();
  if (!lower) return [];
  return SLUG_TO_CANDIDATES[lower] || [lower];
};

/**
 * Builds a Sequelize WHERE condition matching any alias slug for rawSlug.
 */
const buildCategorySlugWhere = (rawSlug) => {
  const candidates = getCategorySlugCandidates(rawSlug);
  if (candidates.length === 0) return {};
  return {
    slug: candidates.length === 1 ? candidates[0] : { [Op.in]: candidates },
  };
};

/**
 * Resolves a Category row by slug or plural/singular alias (e.g., 'bike' <-> 'bikes',
 * 'scooty' <-> 'scooter' <-> 'scooters', 'car' <-> 'cars').
 */
const findCategoryBySlug = async (rawSlug, queryOptions = {}) => {
  const candidates = getCategorySlugCandidates(rawSlug);
  if (candidates.length === 0) return null;

  const { where: extraWhere, ...restOptions } = queryOptions || {};
  const slugWhere = buildCategorySlugWhere(rawSlug);
  const combinedWhere = extraWhere ? { ...extraWhere, ...slugWhere } : slugWhere;

  return Category.findOne({
    where: combinedWhere,
    ...restOptions,
  });
};

module.exports = {
  SLUG_ALIAS_GROUPS,
  getCategorySlugCandidates,
  buildCategorySlugWhere,
  findCategoryBySlug,
};

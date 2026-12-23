const { Car, Lead, Requirement, CommercialVehicle, Bike, SparePart, Bicycle, Category, CarType } = require('../models');
const { Op } = require('sequelize');
const sequelize = require('../config/database');
const redisClient = require('../config/redis');
const { AppError } = require('../utils/errorHandler');
const { findCategoryBySlug } = require('../utils/categoryResolver');

const CACHE_TTL = 60; // seconds
const CACHE_KEY_PREFIX = 'dashboard:v2:user:';

/**
 * Extensible category registry.
 * Adding a new vehicle vertical requires only one entry here; both DB queries
 * and split category responses adapt automatically.
 */
const CATEGORY_REGISTRY = {
  car: {
    key: 'car',
    inventoryKey: 'cars',
    getModel: () => (Car.unscoped ? Car.unscoped() : Car),
    leadIncludeAs: 'car',
    aliases: ['car', 'cars'],
  },
  commercial: {
    key: 'commercial',
    inventoryKey: 'commercial',
    getModel: () => (CommercialVehicle.unscoped ? CommercialVehicle.unscoped() : CommercialVehicle),
    leadIncludeAs: 'commercialVehicle',
    aliases: ['commercial', 'commercials', 'commercial_vehicle', 'commercial_vehicles', 'commercialvehicle', 'commercialvehicles'],
  },
  bike: {
    key: 'bike',
    inventoryKey: 'bikes',
    getModel: () => (Bike.unscoped ? Bike.unscoped() : Bike),
    leadIncludeAs: 'bike',
    aliases: ['bike', 'bikes', 'two-wheeler', 'two_wheeler', 'twowheeler'],
  },
  spare_part: {
    key: 'spare_part',
    inventoryKey: 'spare_parts',
    getModel: () => (SparePart.unscoped ? SparePart.unscoped() : SparePart),
    leadIncludeAs: 'sparePart',
    aliases: ['spare_part', 'spare_parts', 'spare-part', 'spare-parts', 'sparepart', 'spareparts'],
  },
  bicycle: {
    key: 'bicycle',
    inventoryKey: 'bicycles',
    getModel: () => (Bicycle.unscoped ? Bicycle.unscoped() : Bicycle),
    leadIncludeAs: 'bicycle',
    aliases: ['bicycle', 'bicycles', 'cycle', 'cycles'],
  },
};

const SCOOTER_ALIASES = ['scooter', 'scooters', 'scooty'];

const ALIAS_TO_CATEGORY = Object.values(CATEGORY_REGISTRY).reduce((acc, cfg) => {
  cfg.aliases.forEach((alias) => {
    acc[alias] = cfg.key;
  });
  return acc;
}, SCOOTER_ALIASES.reduce((acc, alias) => {
  acc[alias] = 'scooter';
  return acc;
}, {}));

const isTruthyQueryFlag = (val) => {
  if (val === '' || val === true || val === 1) return true;
  if (typeof val === 'string') {
    const lower = val.trim().toLowerCase();
    return lower === '' || lower === 'true' || lower === '1';
  }
  return false;
};

/**
 * Resolve category filter from query params:
 * - ?category=bikes | ?category=bike | ?target_type=bike | ?type=cars
 * - Shorthand flags: ?bikes | ?cars | ?commercial (or =true / =1)
 */
const resolveRequestedCategory = (options = {}) => {
  const explicitRaw = options.category ?? options.target_type ?? options.type;
  if (explicitRaw !== undefined && explicitRaw !== null && String(explicitRaw).trim() !== '') {
    const normalized = String(explicitRaw).trim().toLowerCase();
    if (normalized === 'all') return '';
    if (ALIAS_TO_CATEGORY[normalized]) return ALIAS_TO_CATEGORY[normalized];
    throw new AppError(
      `Invalid category '${explicitRaw}'. Valid categories: ${Object.keys(CATEGORY_REGISTRY).join(', ')}, all.`,
      400
    );
  }

  for (const [alias, canonicalKey] of Object.entries(ALIAS_TO_CATEGORY)) {
    if (Object.prototype.hasOwnProperty.call(options, alias) && isTruthyQueryFlag(options[alias])) {
      return canonicalKey;
    }
  }

  return '';
};

const createEmptyInventoryCounts = () => ({
  total: 0,
  active: 0,
  sold: 0,
  deleted: 0,
  expired: 0,
});

const createEmptyLeadCounts = (categoryKeys = null) => {
  const base = {
    total: 0,
    active_inventory: 0,
    deleted_inventory: 0,
    by_source: {
      whatsapp: 0,
      call: 0,
      message: 0,
    },
  };
  if (Array.isArray(categoryKeys)) {
    base.by_target = categoryKeys.reduce((acc, key) => {
      acc[key] = 0;
      return acc;
    }, {});
  }
  return base;
};

const createEmptyRequirementCounts = (categoryKeys = null) => {
  const base = {
    total: 0,
    active: 0,
    expired: 0,
    bought: 0,
    deleted: 0,
  };
  if (Array.isArray(categoryKeys)) {
    base.by_target = categoryKeys.reduce((acc, key) => {
      acc[key] = 0;
      return acc;
    }, {});
  }
  return base;
};

const createEmptyCategoryBlock = (inventoryRef) => ({
  seller: {
    inventory: inventoryRef,
    leads_received: createEmptyLeadCounts(),
  },
  buyer: {
    requirements: createEmptyRequirementCounts(),
    enquiries_sent: createEmptyLeadCounts(),
  },
});

const populateInventoryCounts = (rows, target) => {
  if (!Array.isArray(rows)) return;
  rows.forEach((row) => {
    const status = (row.status || '').trim().toLowerCase();
    const count = parseInt(row.count, 10) || 0;
    if (status === 'active') {
      target.active = count;
      target.total += count;
    } else if (status === 'sold') {
      target.sold = count;
      target.total += count;
    } else if (status === 'expired') {
      target.expired = count;
      target.total += count;
    } else if (status === 'deleted') {
      target.deleted = count;
    } else {
      target.total += count;
    }
  });
};

const buildLeadWhere = (baseWhere, requestedCategory) => {
  if (!requestedCategory) return baseWhere;
  if (requestedCategory === 'car') {
    return {
      ...baseWhere,
      [Op.or]: [{ target_type: 'car' }, { target_type: null }],
    };
  }
  return {
    ...baseWhere,
    target_type: requestedCategory,
  };
};

const buildLeadIncludes = (activeCategories) =>
  activeCategories.map((cfg) => ({
    model: cfg.getModel(),
    as: cfg.leadIncludeAs,
    attributes: ['id', 'status', 'deleted_at'],
    required: false,
  }));

const extractVehicleFromLead = (leadRow, targetType, activeCategories) => {
  const cfg = CATEGORY_REGISTRY[targetType];
  if (cfg && leadRow[cfg.leadIncludeAs]) {
    return leadRow[cfg.leadIncludeAs];
  }
  for (const activeCfg of activeCategories) {
    if (leadRow[activeCfg.leadIncludeAs]) {
      return leadRow[activeCfg.leadIncludeAs];
    }
  }
  return null;
};

const formatSingleCategoryResponse = (categoryKey, categoryBlock, requestedRole) => {
  if (requestedRole === 'seller') {
    return {
      category: categoryKey,
      role: 'seller',
      inventory: categoryBlock.seller.inventory,
      leads_received: categoryBlock.seller.leads_received,
    };
  }
  if (requestedRole === 'buyer') {
    return {
      category: categoryKey,
      role: 'buyer',
      requirements: categoryBlock.buyer.requirements,
      enquiries_sent: categoryBlock.buyer.enquiries_sent,
    };
  }
  return {
    category: categoryKey,
    seller: categoryBlock.seller,
    buyer: categoryBlock.buyer,
    inventory: categoryBlock.seller.inventory,
    leads_received: categoryBlock.seller.leads_received,
    requirements: categoryBlock.buyer.requirements,
    enquiries_sent: categoryBlock.buyer.enquiries_sent,
  };
};

const resolveScooterTypeIds = async () => {
  const scootyCat = await findCategoryBySlug('scooty', { attributes: ['id'] });
  if (!scootyCat) return [];
  const types = await CarType.findAll({
    where: { is_active: true, category_id: scootyCat.id },
    attributes: ['id'],
    raw: true,
  });
  return types.map((t) => t.id);
};

const getScooterDashboardSummary = async (userId, requestedRole) => {
  const typeIds = await resolveScooterTypeIds();
  const inv = createEmptyInventoryCounts();
  const scooterBlock = createEmptyCategoryBlock(inv);

  if (typeIds.length > 0) {
    const typeFilter = typeIds.length === 1 ? typeIds[0] : { [Op.in]: typeIds };

    try {
      await Requirement.update(
        { status: 'expired' },
        {
          where: {
            user_id: userId,
            status: 'active',
            target_type: 'bike',
            vehicle_type_id: typeFilter,
            expiry_date: { [Op.lt]: new Date() },
          },
        }
      );
    } catch (expErr) {
      console.error('Scooter requirement auto-expiry error in getDashboardSummary:', expErr);
    }

    const bikeModel = CATEGORY_REGISTRY.bike.getModel();
    const scooterLeadInclude = [{
      model: bikeModel,
      as: 'bike',
      attributes: ['id', 'status', 'deleted_at', 'vehicle_type_id'],
      where: { vehicle_type_id: typeFilter },
      required: true,
    }];

    const [inventoryRows, sellerLeads, buyerLeads, requirementCounts] = await Promise.all([
      bikeModel.findAll({
        where: { user_id: userId, vehicle_type_id: typeFilter },
        attributes: ['status', [sequelize.fn('COUNT', sequelize.col('status')), 'count']],
        group: ['status'],
        raw: true,
      }),
      Lead.findAll({
        where: { seller_id: userId, target_type: 'bike' },
        attributes: ['id', 'source', 'target_type', 'target_id'],
        include: scooterLeadInclude,
        raw: false,
      }),
      Lead.findAll({
        where: { buyer_id: userId, target_type: 'bike' },
        attributes: ['id', 'source', 'target_type', 'target_id'],
        include: scooterLeadInclude,
        raw: false,
      }),
      Requirement.findAll({
        where: { user_id: userId, target_type: 'bike', vehicle_type_id: typeFilter },
        attributes: ['status', [sequelize.fn('COUNT', sequelize.col('id')), 'count']],
        group: ['status'],
        raw: true,
      }),
    ]);

    populateInventoryCounts(inventoryRows, inv);

    const accumulateLeads = (rows, target) => {
      rows.forEach((l) => {
        const source = (l.source || 'message').trim().toLowerCase();
        target.total += 1;
        target.by_source[source] = (target.by_source[source] || 0) + 1;
        const veh = l.bike;
        if (!veh || veh.status === 'deleted' || veh.deleted_at !== null) {
          target.deleted_inventory += 1;
        } else {
          target.active_inventory += 1;
        }
      });
    };

    accumulateLeads(sellerLeads, scooterBlock.seller.leads_received);
    accumulateLeads(buyerLeads, scooterBlock.buyer.enquiries_sent);

    requirementCounts.forEach((row) => {
      const status = (row.status || 'active').trim().toLowerCase();
      const count = parseInt(row.count, 10) || 0;
      const reqTarget = scooterBlock.buyer.requirements;
      if (status === 'active') {
        reqTarget.active += count;
        reqTarget.total += count;
      } else if (status === 'expired') {
        reqTarget.expired += count;
        reqTarget.total += count;
      } else if (status === 'bought') {
        reqTarget.bought += count;
        reqTarget.total += count;
      } else if (status === 'deleted') {
        reqTarget.deleted += count;
      }
    });
  }

  return formatSingleCategoryResponse('scooter', scooterBlock, requestedRole);
};

/**
 * Get dashboard summary metrics for an authenticated user (customer or dealer).
 * Supports category filtering (?category=bikes|cars|commercial|scooters or ?bikes|?cars|?commercial|?scooters)
 * so only the requested vertical is queried and returned.
 *
 * @param {string} userId
 * @param {string} role ('customer' | 'dealer' | 'admin')
 * @param {Object} options
 * @returns {Promise<Object>}
 */
exports.getDashboardSummary = async (userId, role, options = {}) => {
  const requestedCategory = resolveRequestedCategory(options);
  const requestedRole = (options.role || '').trim().toLowerCase();
  const cacheKey = `${CACHE_KEY_PREFIX}${userId}:${requestedCategory || 'all'}:${requestedRole || 'all'}`;

  // 1. Read from Redis Cache if available
  if (redisClient.isOpen) {
    try {
      const cached = await redisClient.get(cacheKey);
      if (cached) {
        return JSON.parse(cached);
      }
    } catch (err) {
      console.error('Redis cache get error in getDashboardSummary:', err);
    }
  }

  if (requestedCategory === 'scooter') {
    const scooterPayload = await getScooterDashboardSummary(userId, requestedRole);
    if (redisClient.isOpen) {
      try {
        await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(scooterPayload));
      } catch (err) {
        console.error('Redis cache set error in getDashboardSummary:', err);
      }
    }
    return scooterPayload;
  }

  const allCategoryKeys = Object.keys(CATEGORY_REGISTRY);
  const activeCategories = requestedCategory
    ? [CATEGORY_REGISTRY[requestedCategory]]
    : Object.values(CATEGORY_REGISTRY);

  // 2. Dynamic Expiry: Auto-expire active requirements past expiry date before counting
  try {
    const expiryWhere = buildLeadWhere(
      {
        user_id: userId,
        status: 'active',
        expiry_date: { [Op.lt]: new Date() },
      },
      requestedCategory
    );
    await Requirement.update({ status: 'expired' }, { where: expiryWhere });
  } catch (expErr) {
    console.error('Requirement auto-expiry error in getDashboardSummary:', expErr);
  }

  // 3. Query only the active category/categories in parallel
  const sellerLeadWhere = buildLeadWhere({ seller_id: userId }, requestedCategory);
  const buyerLeadWhere = buildLeadWhere({ buyer_id: userId }, requestedCategory);
  const requirementWhere = buildLeadWhere({ user_id: userId }, requestedCategory);
  const leadIncludes = buildLeadIncludes(activeCategories);

  const [
    inventoryRowsByCategory,
    sellerLeadCounts,
    buyerEnquiryCounts,
    requirementCounts,
    sellerLeadsWithVehicleStatus,
    buyerEnquiriesWithVehicleStatus,
  ] = await Promise.all([
    Promise.all(
      activeCategories.map((cfg) =>
        cfg.getModel().findAll({
          where: { user_id: userId },
          attributes: ['status', [sequelize.fn('COUNT', sequelize.col('status')), 'count']],
          group: ['status'],
          raw: true,
        })
      )
    ),
    Lead.findAll({
      where: sellerLeadWhere,
      attributes: ['source', 'target_type', [sequelize.fn('COUNT', sequelize.col('id')), 'count']],
      group: ['source', 'target_type'],
      raw: true,
    }),
    Lead.findAll({
      where: buyerLeadWhere,
      attributes: ['source', 'target_type', [sequelize.fn('COUNT', sequelize.col('id')), 'count']],
      group: ['source', 'target_type'],
      raw: true,
    }),
    Requirement.findAll({
      where: requirementWhere,
      attributes: ['status', 'target_type', [sequelize.fn('COUNT', sequelize.col('id')), 'count']],
      group: ['status', 'target_type'],
      raw: true,
    }),
    Lead.findAll({
      where: sellerLeadWhere,
      attributes: ['id', 'source', 'target_type', 'target_id', 'car_id'],
      include: leadIncludes,
      raw: false,
    }),
    Lead.findAll({
      where: buyerLeadWhere,
      attributes: ['id', 'source', 'target_type', 'target_id', 'car_id'],
      include: leadIncludes,
      raw: false,
    }),
  ]);

  // 4. Build per-category containers
  const categoryBlocks = {};
  const sellerInventory = {};

  activeCategories.forEach((cfg, index) => {
    const inv = createEmptyInventoryCounts();
    populateInventoryCounts(inventoryRowsByCategory[index], inv);
    sellerInventory[cfg.inventoryKey] = inv;
    categoryBlocks[cfg.key] = createEmptyCategoryBlock(inv);
  });

  // 5. Aggregate leads, enquiries, and requirements into category blocks (and master totals if needed)
  const sellerLeadsReceived = createEmptyLeadCounts(allCategoryKeys);
  const buyerEnquiriesSent = createEmptyLeadCounts(allCategoryKeys);
  const buyerRequirements = createEmptyRequirementCounts(allCategoryKeys);

  sellerLeadCounts.forEach((row) => {
    const source = (row.source || 'message').trim().toLowerCase();
    const targetType = CATEGORY_REGISTRY[(row.target_type || 'car').trim().toLowerCase()]
      ? (row.target_type || 'car').trim().toLowerCase()
      : 'car';
    const count = parseInt(row.count, 10) || 0;

    sellerLeadsReceived.total += count;
    sellerLeadsReceived.by_source[source] = (sellerLeadsReceived.by_source[source] || 0) + count;
    if (sellerLeadsReceived.by_target[targetType] !== undefined) {
      sellerLeadsReceived.by_target[targetType] += count;
    }

    const catLeads = categoryBlocks[targetType]?.seller.leads_received;
    if (catLeads) {
      catLeads.total += count;
      catLeads.by_source[source] = (catLeads.by_source[source] || 0) + count;
    }
  });

  if (Array.isArray(sellerLeadsWithVehicleStatus)) {
    sellerLeadsWithVehicleStatus.forEach((l) => {
      const tType = (l.target_type || 'car').toLowerCase();
      const veh = extractVehicleFromLead(l, tType, activeCategories);
      const isDeleted = !veh || veh.status === 'deleted' || veh.deleted_at !== null;
      const catLeads = categoryBlocks[tType]?.seller.leads_received;

      if (isDeleted) {
        sellerLeadsReceived.deleted_inventory++;
        if (catLeads) catLeads.deleted_inventory++;
      } else {
        sellerLeadsReceived.active_inventory++;
        if (catLeads) catLeads.active_inventory++;
      }
    });
  }

  buyerEnquiryCounts.forEach((row) => {
    const source = (row.source || 'message').trim().toLowerCase();
    const targetType = CATEGORY_REGISTRY[(row.target_type || 'car').trim().toLowerCase()]
      ? (row.target_type || 'car').trim().toLowerCase()
      : 'car';
    const count = parseInt(row.count, 10) || 0;

    buyerEnquiriesSent.total += count;
    buyerEnquiriesSent.by_source[source] = (buyerEnquiriesSent.by_source[source] || 0) + count;
    if (buyerEnquiriesSent.by_target[targetType] !== undefined) {
      buyerEnquiriesSent.by_target[targetType] += count;
    }

    const catEnq = categoryBlocks[targetType]?.buyer.enquiries_sent;
    if (catEnq) {
      catEnq.total += count;
      catEnq.by_source[source] = (catEnq.by_source[source] || 0) + count;
    }
  });

  if (Array.isArray(buyerEnquiriesWithVehicleStatus)) {
    buyerEnquiriesWithVehicleStatus.forEach((l) => {
      const tType = (l.target_type || 'car').toLowerCase();
      const veh = extractVehicleFromLead(l, tType, activeCategories);
      const isDeleted = !veh || veh.status === 'deleted' || veh.deleted_at !== null;
      const catEnq = categoryBlocks[tType]?.buyer.enquiries_sent;

      if (isDeleted) {
        buyerEnquiriesSent.deleted_inventory++;
        if (catEnq) catEnq.deleted_inventory++;
      } else {
        buyerEnquiriesSent.active_inventory++;
        if (catEnq) catEnq.active_inventory++;
      }
    });
  }

  requirementCounts.forEach((row) => {
    const status = (row.status || 'active').trim().toLowerCase();
    const targetType = CATEGORY_REGISTRY[(row.target_type || 'car').trim().toLowerCase()]
      ? (row.target_type || 'car').trim().toLowerCase()
      : 'car';
    const count = parseInt(row.count, 10) || 0;
    const catReq = categoryBlocks[targetType]?.buyer.requirements;

    if (status === 'active') {
      buyerRequirements.active += count;
      buyerRequirements.total += count;
      if (catReq) {
        catReq.active += count;
        catReq.total += count;
      }
    } else if (status === 'expired') {
      buyerRequirements.expired += count;
      buyerRequirements.total += count;
      if (catReq) {
        catReq.expired += count;
        catReq.total += count;
      }
    } else if (status === 'bought') {
      buyerRequirements.bought += count;
      buyerRequirements.total += count;
      if (catReq) {
        catReq.bought += count;
        catReq.total += count;
      }
    } else if (status === 'deleted') {
      buyerRequirements.deleted += count;
      if (catReq) catReq.deleted += count;
    }

    if (buyerRequirements.by_target[targetType] !== undefined) {
      buyerRequirements.by_target[targetType] += count;
    }
  });

  // 6. Build response payload: strict split when a specific category is requested
  let responsePayload;

  if (requestedCategory) {
    responsePayload = formatSingleCategoryResponse(
      requestedCategory,
      categoryBlocks[requestedCategory],
      requestedRole
    );
  } else {
    const vehiclesAggregate = createEmptyInventoryCounts();
    Object.values(sellerInventory).forEach((inv) => {
      vehiclesAggregate.active += inv.active;
      vehiclesAggregate.sold += inv.sold;
      vehiclesAggregate.deleted += inv.deleted;
      vehiclesAggregate.expired += inv.expired;
      vehiclesAggregate.total += inv.total;
    });
    sellerInventory.vehicles = vehiclesAggregate;

    const masterResult = {
      categories: categoryBlocks,
      seller: {
        inventory: sellerInventory,
        leads_received: sellerLeadsReceived,
      },
      buyer: {
        requirements: buyerRequirements,
        enquiries_sent: buyerEnquiriesSent,
      },
      // Backward compatibility fields
      cars: sellerInventory.cars,
      commercial: sellerInventory.commercial,
      bikes: sellerInventory.bikes,
      spare_parts: sellerInventory.spare_parts,
      bicycles: sellerInventory.bicycles,
      vehicles: sellerInventory.vehicles,
      leads: sellerLeadsReceived,
      requirements: buyerRequirements,
    };

    if (requestedRole === 'seller') {
      const byCategory = {};
      allCategoryKeys.forEach((key) => {
        byCategory[key] = categoryBlocks[key].seller;
      });
      responsePayload = {
        role: 'seller',
        ...masterResult.seller,
        by_category: byCategory,
      };
    } else if (requestedRole === 'buyer') {
      const byCategory = {};
      allCategoryKeys.forEach((key) => {
        byCategory[key] = categoryBlocks[key].buyer;
      });
      responsePayload = {
        role: 'buyer',
        ...masterResult.buyer,
        by_category: byCategory,
      };
    } else {
      responsePayload = masterResult;
    }
  }

  // 7. Cache in Redis
  if (redisClient.isOpen) {
    try {
      await redisClient.setEx(cacheKey, CACHE_TTL, JSON.stringify(responsePayload));
    } catch (err) {
      console.error('Redis cache set error in getDashboardSummary:', err);
    }
  }

  return responsePayload;
};

/**
 * Invalidate dashboard cache for a user
 * @param {string} userId
 */
exports.invalidateDashboardCache = async (userId) => {
  if (!userId) return;
  try {
    if (redisClient.isOpen) {
      const keys = await redisClient.keys(`dashboard:*:user:${userId}*`);
      const legacyKeys = await redisClient.keys(`dashboard:user:${userId}*`);
      const allKeys = [...(keys || []), ...(legacyKeys || [])];
      if (allKeys.length > 0) {
        await redisClient.del(allKeys);
      }
    }
  } catch (err) {
    console.error('Redis invalidate error in invalidateDashboardCache:', err);
  }
};

exports.CATEGORY_REGISTRY = CATEGORY_REGISTRY;
exports.resolveRequestedCategory = resolveRequestedCategory;

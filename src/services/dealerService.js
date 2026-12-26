const {
  User,
  DealerProfile,
  Car,
  CarImage,
  Brand,
  Model,
  Variant,
  State,
  District,
  City,
  Wishlist,
  CommercialVehicle,
  CommercialVehicleImage,
  CarType,
} = require('../models');
const { Op, Sequelize, fn, col } = require('sequelize');
const crypto = require('crypto');
const redisClient = require('../config/redis');
const { AppError } = require('../utils/errorHandler');
const sequelize = require('../config/database');
const {
  DEALER_CATEGORY_DEFINITIONS,
  KEY_TO_DEFINITION,
  parseDealerCategories,
  buildDealerCategoryLiteral,
  getPublicDealerInventoryMap,
} = require('../utils/dealerCategoryHelper');
const { getScooterTypeIds } = require('../utils/adminCategoryHelper');

/**
 * Shared location + company/name WHERE builder for dealer discovery endpoints.
 */
const buildDealerLocationWhere = async (filters = {}) => {
  const where = { role: 'dealer' };

  const searchTerm = filters.name || filters.company_name || filters.search;
  if (searchTerm && String(searchTerm).trim() !== '') {
    const search = `%${String(searchTerm).trim()}%`;
    where[Op.and] = where[Op.and] || [];
    where[Op.and].push({
      [Op.or]: [
        { full_name: { [Op.like]: search } },
        { '$dealerProfile.company_name$': { [Op.like]: search } },
      ],
    });
  }

  if (filters.city_id && String(filters.city_id).trim() !== '') {
    const trimmedCityId = String(filters.city_id).trim();
    const selectedCity = await City.findByPk(trimmedCityId, {
      include: [{ model: District, as: 'district' }],
    });

    if (selectedCity) {
      const districtName = selectedCity.district?.name?.toLowerCase();
      const cityName = selectedCity.name?.toLowerCase();
      const isMajorCityDistrict = districtName && cityName && (
        districtName === cityName ||
        districtName.includes(cityName) ||
        cityName.includes(districtName)
      );

      if (isMajorCityDistrict && selectedCity.district_id) {
        const districtCities = await City.findAll({
          where: { district_id: selectedCity.district_id },
          attributes: ['id'],
          raw: true,
        });
        const cityIdsInDistrict = districtCities.map((c) => c.id);

        where[Op.and] = where[Op.and] || [];
        where[Op.and].push({
          [Op.or]: [
            { city_id: selectedCity.id },
            { district_id: selectedCity.district_id },
            ...(cityIdsInDistrict.length > 0 ? [{ city_id: cityIdsInDistrict }] : []),
            { city: { [Op.like]: `%${selectedCity.name}%` } },
          ],
        });
      } else {
        where[Op.and] = where[Op.and] || [];
        where[Op.and].push({
          [Op.or]: [
            { city_id: selectedCity.id },
            { city: { [Op.like]: `%${selectedCity.name}%` } },
          ],
        });
      }
    } else {
      where[Op.and] = where[Op.and] || [];
      where[Op.and].push({
        [Op.or]: [
          { city_id: trimmedCityId },
          { city: { [Op.like]: `%${trimmedCityId}%` } },
        ],
      });
    }
  } else if (filters.district_id && String(filters.district_id).trim() !== '') {
    const trimmedDistrictId = String(filters.district_id).trim();
    const districtCities = await City.findAll({
      where: { district_id: trimmedDistrictId },
      attributes: ['id'],
      raw: true,
    });
    const cityIdsInDistrict = districtCities.map((c) => c.id);

    where[Op.and] = where[Op.and] || [];
    where[Op.and].push({
      [Op.or]: [
        { district_id: trimmedDistrictId },
        ...(cityIdsInDistrict.length > 0 ? [{ city_id: cityIdsInDistrict }] : []),
      ],
    });
  }

  if (filters.state_id && String(filters.state_id).trim() !== '') {
    const trimmedStateId = String(filters.state_id).trim();
    const stateCities = await City.findAll({
      where: { state_id: trimmedStateId },
      attributes: ['id'],
      raw: true,
    });
    const cityIdsInState = stateCities.map((c) => c.id);

    where[Op.and] = where[Op.and] || [];
    where[Op.and].push({
      [Op.or]: [
        { state_id: trimmedStateId },
        ...(cityIdsInState.length > 0 ? [{ city_id: cityIdsInState }] : []),
      ],
    });
  }

  return where;
};

/**
 * Get active dealers with location, name, and optional vehicle category filters.
 */
exports.getActiveDealers = async (filters = {}, page = 1, limit = 20) => {
  const parsedPage = Math.max(parseInt(page, 10) || 1, 1);
  const parsedLimit = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 100);
  const offset = (parsedPage - 1) * parsedLimit;

  const rawCategory = filters.category ?? filters.categories ?? filters.target_type ?? filters.type;
  const { isAll, categories } = parseDealerCategories(rawCategory);
  const withCounts = filters.with_counts === undefined
    ? true
    : String(filters.with_counts).toLowerCase() !== 'false';

  const where = await buildDealerLocationWhere(filters);
  let scootyTypeIds = null;

  if (!isAll && categories.length > 0) {
    if (categories.includes('bike') || categories.includes('scooter')) {
      scootyTypeIds = await getScooterTypeIds();
    }
    const categoryClause = await buildDealerCategoryLiteral(categories, scootyTypeIds, 'User');
    if (categoryClause) {
      where[Op.and] = where[Op.and] || [];
      where[Op.and].push(categoryClause);
    }
  }

  const { count, rows } = await User.findAndCountAll({
    where,
    subQuery: false,
    distinct: true,
    attributes: [
      'id',
      'full_name',
      'phone',
      'email',
      'profile_picture',
      'state_id',
      'district_id',
      'city_id',
      'city',
      'state',
      'whatsapp_number',
      'use_registered_for_whatsapp',
      'role',
      'status',
    ],
    include: [
      {
        model: DealerProfile,
        as: 'dealerProfile',
        attributes: ['id', 'company_name', 'door_no', 'building_name', 'street_name', 'pincode', 'alt_phone', 'verified'],
        required: false,
      },
      { model: State, as: 'stateDetail', attributes: ['id', 'name'] },
      { model: District, as: 'districtDetail', attributes: ['id', 'name'] },
      {
        model: City,
        as: 'cityDetail',
        attributes: ['id', 'name'],
        include: [
          {
            model: District,
            as: 'district',
            attributes: ['id', 'name'],
            include: [{ model: State, as: 'state', attributes: ['id', 'name', 'code'] }],
          },
        ],
      },
    ],
    limit: parsedLimit,
    offset,
    order: [['full_name', 'ASC']],
  });

  const dealerIds = rows.map((d) => d.id);
  const inventoryMap = withCounts && dealerIds.length > 0
    ? await getPublicDealerInventoryMap(dealerIds, scootyTypeIds)
    : {};

  // Transform to include location_text, safe default objects, showroom_location, and category inventory counts
  const dealers = rows.map((dealer) => {
    const d = dealer.toJSON ? dealer.toJSON() : { ...dealer };
    const fallbackDistrict = d.districtDetail || d.cityDetail?.district || null;
    const fallbackState = d.stateDetail || d.cityDetail?.district?.state || null;

    const cityDetail = d.cityDetail ? {
      id: d.cityDetail.id,
      name: d.cityDetail.name,
    } : {
      id: d.city_id || null,
      name: d.city || '',
    };
    const districtDetail = fallbackDistrict ? {
      id: fallbackDistrict.id,
      name: fallbackDistrict.name,
    } : {
      id: d.district_id || null,
      name: d.district || '',
    };
    const stateDetail = fallbackState ? {
      id: fallbackState.id,
      name: fallbackState.name,
    } : {
      id: d.state_id || null,
      name: d.state || '',
    };
    const dealerProfile = d.dealerProfile || {
      id: null,
      user_id: d.id,
      company_name: d.full_name || 'Dealer',
      door_no: '',
      building_name: '',
      street_name: '',
      pincode: '',
      alt_phone: null,
      verified: false,
    };

    const showroomLocation = {
      showroom_name: dealerProfile.company_name || d.full_name || 'Dealer',
      door_no: dealerProfile.door_no || '',
      building_name: dealerProfile.building_name || '',
      street_name: dealerProfile.street_name || '',
      pincode: dealerProfile.pincode || '',
      city: cityDetail.name || '',
      city_id: cityDetail.id || null,
      district: districtDetail.name || '',
      district_id: districtDetail.id || null,
      state: stateDetail.name || '',
      state_id: stateDetail.id || null,
      address_text: [dealerProfile.door_no, dealerProfile.building_name, dealerProfile.street_name, cityDetail.name, districtDetail.name, stateDetail.name, dealerProfile.pincode].filter(Boolean).join(', '),
    };

    d.cityDetail = cityDetail;
    d.districtDetail = districtDetail;
    d.stateDetail = stateDetail;
    d.dealerProfile = dealerProfile;
    d.location_text = [cityDetail.name, districtDetail.name, stateDetail.name].filter(Boolean).join(', ');
    d.showroom_location = showroomLocation;

    if (withCounts) {
      const inv = inventoryMap[d.id] || {
        counts: { cars: 0, commercial: 0, bikes: 0, scooters: 0, spare_parts: 0, bicycles: 0, total: 0 },
        activeCategories: [],
      };
      const filteredCategoryCount = !isAll
        ? categories.reduce((sum, catKey) => {
            const field = KEY_TO_DEFINITION[catKey]?.countField;
            return sum + (field ? (inv.counts[field] || 0) : 0);
          }, 0)
        : inv.counts.total;

      d.inventory_counts = {
        ...inv.counts,
        category_count: filteredCategoryCount,
      };
      d.active_categories = inv.activeCategories;
    }

    return d;
  });

  const activeCategoryLabel = isAll
    ? 'all'
    : (categories.length === 1 ? categories[0] : categories.join(','));

  return {
    category: activeCategoryLabel,
    categories: isAll ? ['all'] : categories,
    dealers,
    pagination: {
      page: parsedPage,
      limit: parsedLimit,
      total: count,
      totalPages: Math.ceil(count / parsedLimit) || 1,
    },
  };
};

/**
 * Returns supported dealer categories with live active dealer counts (location/search aware).
 */
exports.getDealerCategoriesSummary = async (filters = {}) => {
  const baseWhere = await buildDealerLocationWhere(filters);
  const scootyTypeIds = await getScooterTypeIds();

  const countWithWhere = async (extraLiteral = null) => {
    const whereClause = { ...baseWhere };
    if (baseWhere[Op.and]) {
      whereClause[Op.and] = [...baseWhere[Op.and]];
    }
    if (extraLiteral) {
      whereClause[Op.and] = whereClause[Op.and] || [];
      whereClause[Op.and].push(extraLiteral);
    }

    return User.count({
      where: whereClause,
      include: [
        {
          model: DealerProfile,
          as: 'dealerProfile',
          attributes: [],
          required: false,
        },
      ],
      distinct: true,
      col: 'id',
    });
  };

  const [totalDealers, ...perCategoryCounts] = await Promise.all([
    countWithWhere(null),
    ...DEALER_CATEGORY_DEFINITIONS.map(async (def) => {
      const clause = await buildDealerCategoryLiteral([def.key], scootyTypeIds, 'User');
      return countWithWhere(clause);
    }),
  ]);

  const categories = DEALER_CATEGORY_DEFINITIONS.map((def, idx) => ({
    key: def.key,
    slug: def.slug,
    label: def.label,
    dealer_count: perCategoryCounts[idx] || 0,
  }));

  return {
    total_dealers: totalDealers || 0,
    categories,
  };
};

/**
 * Get a single dealer by ID
 */
exports.getDealerById = async (dealerId, type = 'all') => {
  const typeParam = (type || 'all').toLowerCase();
  const cacheKey = typeParam === 'all' ? `dealer:${dealerId}` : `dealer:${dealerId}:${typeParam}`;

  if (redisClient.isOpen) {
    try {
      const cached = await redisClient.get(cacheKey);
      if (cached) return JSON.parse(cached);
    } catch (err) {
      console.error('[DealerService] Redis cache read error for dealer:', err);
    }
  }

  const dealer = await User.findOne({
    where: { id: dealerId },
    attributes: [
      'id',
      'full_name',
      'phone',
      'email',
      'profile_picture',
      'state_id',
      'district_id',
      'city_id',
      'city',
      'state',
      'role',
      'whatsapp_number',
      'use_registered_for_whatsapp',
    ],
    include: [
      {
        model: DealerProfile,
        as: 'dealerProfile',
        attributes: ['company_name', 'door_no', 'building_name', 'street_name', 'pincode', 'alt_phone', 'verified'],
      },
      { model: State, as: 'stateDetail', attributes: ['id', 'name'] },
      { model: District, as: 'districtDetail', attributes: ['id', 'name'] },
      {
        model: City,
        as: 'cityDetail',
        attributes: ['id', 'name'],
        include: [
          {
            model: District,
            as: 'district',
            attributes: ['id', 'name'],
            include: [{ model: State, as: 'state', attributes: ['id', 'name', 'code'] }],
          },
        ],
      },
    ],
  });

  if (!dealer) throw new AppError('Dealer not found', 404);

  // Performance constraint: If type === 'car' or type === 'commercial', bypass the other query entirely!
  const carLimit = typeParam === 'commercial' ? 0 : (typeParam === 'car' ? 20 : 10);
  const commercialLimit = typeParam === 'car' ? 0 : (typeParam === 'commercial' ? 20 : 10);

  const [rawCars, rawCommercial, carCount, commercialCount] = await Promise.all([
    carLimit > 0
      ? Car.findAll({
        where: { user_id: dealerId, status: 'active', deleted_at: null },
        limit: carLimit,
        order: [['created_at', 'DESC']],
        include: [
          { model: CarImage, as: 'images', attributes: ['image_url', 'is_primary'] },
          { model: Brand, as: 'brand', attributes: ['id', 'name'] },
          { model: Model, as: 'carModel', attributes: ['id', 'name'] },
          { model: Variant, as: 'carVariant', attributes: ['id', 'name'] },
          { model: State, as: 'state', attributes: ['id', 'name', 'code'] },
          { model: District, as: 'district', attributes: ['id', 'name'] },
          { model: City, as: 'city', attributes: ['id', 'name'] },
        ],
      })
      : Promise.resolve([]),
    commercialLimit > 0
      ? CommercialVehicle.findAll({
        where: { user_id: dealerId, status: 'active' },
        limit: commercialLimit,
        order: [['created_at', 'DESC']],
        include: [
          { model: CommercialVehicleImage, as: 'images', attributes: ['id', 'image_url', 'is_primary', 'sort_order'] },
          { model: Brand, as: 'brand', attributes: ['id', 'name'] },
          { model: CarType, as: 'vehicleType', attributes: ['id', 'name'] },
          { model: State, as: 'state', attributes: ['id', 'name', 'code'] },
          { model: District, as: 'district', attributes: ['id', 'name'] },
          { model: City, as: 'city', attributes: ['id', 'name'] },
        ],
      })
      : Promise.resolve([]),
    Car.count({ where: { user_id: dealerId, status: 'active', deleted_at: null } }),
    CommercialVehicle.count({ where: { user_id: dealerId, status: 'active' } }),
  ]);

  const { transformCarImages } = require('./carService');
  const { transformCommercialVehicleImages } = require('./commercialVehicleService');
  const baseUrl = process.env.BASE_URL || 'https://pre-owned-cars-backend.onrender.com';

  const postedCars = rawCars.map((c) => {
    const json = c.toJSON ? c.toJSON() : c;
    const transformed = transformCarImages(json, baseUrl);
    transformed.target_type = 'car';
    transformed.listing_location = {
      city: json.city?.name || json.city || null,
      city_id: json.city_id || null,
      district: json.district?.name || json.district || null,
      district_id: json.district_id || null,
      state: json.state?.name || json.state || null,
      state_id: json.state_id || null,
      location_text: [json.city?.name || json.city, json.district?.name || json.district, json.state?.name || json.state].filter(Boolean).join(', '),
    };
    return transformed;
  });

  const postedCommercial = rawCommercial.map((cv) => {
    const json = cv.toJSON ? cv.toJSON() : cv;
    const transformed = transformCommercialVehicleImages(json, baseUrl);
    transformed.target_type = 'commercial';
    transformed.listing_location = {
      city: json.city?.name || null,
      city_id: json.city_id || null,
      district: json.district?.name || null,
      district_id: json.district_id || null,
      state: json.state?.name || null,
      state_id: json.state_id || null,
      location_text: [json.city?.name, json.district?.name, json.state?.name].filter(Boolean).join(', '),
    };
    return transformed;
  });

  // Merge, sort by created_at DESC, and slice top 20
  const mergedVehicles = [...postedCars, ...postedCommercial]
    .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0))
    .slice(0, 20);

  const dealerJson = dealer.toJSON();
  const fallbackDistrict = dealerJson.districtDetail || dealerJson.cityDetail?.district || null;
  const fallbackState = dealerJson.stateDetail || dealerJson.cityDetail?.district?.state || null;

  const cityDetail = dealerJson.cityDetail ? {
    id: dealerJson.cityDetail.id,
    name: dealerJson.cityDetail.name,
  } : {
    id: dealerJson.city_id || null,
    name: dealerJson.city || '',
  };
  const districtDetail = fallbackDistrict ? {
    id: fallbackDistrict.id,
    name: fallbackDistrict.name,
  } : {
    id: dealerJson.district_id || null,
    name: dealerJson.district || '',
  };
  const stateDetail = fallbackState ? {
    id: fallbackState.id,
    name: fallbackState.name,
  } : {
    id: dealerJson.state_id || null,
    name: dealerJson.state || '',
  };
  const dealerProfile = dealerJson.dealerProfile || {
    id: null,
    user_id: dealerJson.id,
    company_name: dealerJson.full_name || 'Seller',
    door_no: '',
    building_name: '',
    street_name: '',
    pincode: '',
    alt_phone: null,
    verified: false,
  };

  const showroomLocation = {
    showroom_name: dealerProfile.company_name || dealerJson.full_name || 'Dealer',
    door_no: dealerProfile.door_no || '',
    building_name: dealerProfile.building_name || '',
    street_name: dealerProfile.street_name || '',
    pincode: dealerProfile.pincode || '',
    city: cityDetail.name || '',
    city_id: cityDetail.id || null,
    district: districtDetail.name || '',
    district_id: districtDetail.id || null,
    state: stateDetail.name || '',
    state_id: stateDetail.id || null,
    address_text: [dealerProfile.door_no, dealerProfile.building_name, dealerProfile.street_name, cityDetail.name, districtDetail.name, stateDetail.name, dealerProfile.pincode].filter(Boolean).join(', '),
  };

  dealerJson.cityDetail = cityDetail;
  dealerJson.districtDetail = districtDetail;
  dealerJson.stateDetail = stateDetail;
  dealerJson.dealerProfile = dealerProfile;
  dealerJson.location_text = [cityDetail.name, districtDetail.name, stateDetail.name]
    .filter(Boolean)
    .join(', ');
  dealerJson.showroom_location = showroomLocation;

  dealerJson.inventory_counts = {
    cars: carCount,
    commercial: commercialCount,
    total: carCount + commercialCount,
  };
  dealerJson.postedCars = postedCars;
  dealerJson.postedCommercialVehicles = postedCommercial;
  dealerJson.commercialVehicles = postedCommercial; // alias
  dealerJson.postedVehicles = mergedVehicles;

  if (redisClient.isOpen) {
    try {
      await redisClient.setEx(cacheKey, 300, JSON.stringify(dealerJson));
    } catch (err) {
      console.error('[DealerService] Redis cache set error for dealer:', err);
    }
  }

  return dealerJson;
};

/**
 * Verify dealer existence according to view perspective
 */
const verifyDealerExists = async (dealerId, view) => {
  const where = { id: dealerId, role: 'dealer' };
  if (view === 'public') {
    where.status = 'approved';
  }
  const dealer = await User.findOne({
    where,
    attributes: ['id', 'status', 'role'],
  });
  if (!dealer) {
    throw new AppError('Dealer not found or not active', 404);
  }
  return dealer;
};

const LOWERCASE_FIELDS = new Set([
  'fuel_type',
  'transmission',
  'body_type',
  'ownership',
  'board_type',
  'status',
]);

/**
 * Normalizes filter query parameters and produces a SHA-256 hash.
 * Drops empty/null values, trims strings, lowercases enum fields, sorts keys alphabetically.
 */
const buildNormalizedHash = (filters = {}, page = 1, limit = 20, sortBy = 'created_at', sortOrder = 'DESC') => {
  const combined = {
    ...filters,
    page: parseInt(page, 10) || 1,
    limit: parseInt(limit, 10) || 20,
    sort_by: sortBy,
    sort_order: sortOrder,
  };

  const normalized = {};
  for (const [key, val] of Object.entries(combined)) {
    if (val === undefined || val === null) continue;
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (trimmed === '') continue;
      if (LOWERCASE_FIELDS.has(key)) {
        normalized[key] = trimmed.toLowerCase();
      } else {
        normalized[key] = trimmed;
      }
    } else if (typeof val === 'number') {
      normalized[key] = val;
    } else if (typeof val === 'boolean') {
      normalized[key] = val;
    }
  }

  // Sort keys alphabetically for deterministic hashing
  const sortedKeys = Object.keys(normalized).sort();
  const sortedObj = {};
  for (const k of sortedKeys) {
    sortedObj[k] = normalized[k];
  }

  return crypto.createHash('sha256').update(JSON.stringify(sortedObj)).digest('hex');
};

/**
 * Computes dealer facet aggregations directly from DB with 3s hard timeout & stale fallback.
 * Facets reflect full visible inventory (unfiltered, status-scoped).
 */
const computeDealerFiltersFromDb = async (dealerId, view, cacheResult = true) => {
  const baseWhere = {
    user_id: dealerId,
    deleted_at: null,
  };

  if (view === 'public') {
    baseWhere.status = 'active';
  } else {
    // Owner sees all visible inventory (draft, active, sold, expired)
    baseWhere.status = { [Op.ne]: 'deleted' };
  }

  const cacheKey = `dealer:${dealerId}:filters:${view}`;
  const staleKey = `${cacheKey}:stale`;

  const queryExecution = async () => {
    // Step 1: Overall summary stats (min/max price, km, year, and total cars)
    const stats = await Car.findOne({
      where: baseWhere,
      attributes: [
        [fn('COUNT', col('Car.id')), 'total_cars'],
        [fn('MIN', col('price')), 'min_price'],
        [fn('MAX', col('price')), 'max_price'],
        [fn('MIN', col('km_driven')), 'min_km'],
        [fn('MAX', col('km_driven')), 'max_km'],
        [fn('MIN', col('year')), 'min_year'],
        [fn('MAX', col('year')), 'max_year'],
      ],
      raw: true,
    });

    const totalCars = parseInt(stats?.total_cars, 10) || 0;

    if (totalCars === 0) {
      return {
        view,
        generated_at: new Date().toISOString(),
        semantics: 'Facets reflect dealer full visible inventory, computed from unfiltered status-scoped listings.',
        facets: {
          total_cars: 0,
          price_range: { min: null, max: null },
          km_range: { min: null, max: null },
          year_range: { min: null, max: null },
          brands: [],
          models: [],
          fuel_types: [],
          transmissions: [],
          body_types: [],
          ownerships: [],
          board_types: [],
        },
      };
    }

    // Step 2: Parallel grouped facet queries
    const [brands, models, fuelTypes, transmissions, bodyTypes, ownerships, boardTypes] = await Promise.all([
      Car.findAll({
        where: baseWhere,
        attributes: [
          ['brand_id', 'id'],
          [col('brand.name'), 'name'],
          [fn('COUNT', col('Car.id')), 'count'],
        ],
        include: [{ model: Brand, as: 'brand', attributes: [] }],
        group: ['Car.brand_id', 'brand.name'],
        raw: true,
      }),
      Car.findAll({
        where: baseWhere,
        attributes: [
          ['model_id', 'id'],
          'brand_id',
          [col('carModel.name'), 'name'],
          [fn('COUNT', col('Car.id')), 'count'],
        ],
        include: [{ model: Model, as: 'carModel', attributes: [] }],
        group: ['Car.model_id', 'Car.brand_id', 'carModel.name'],
        raw: true,
      }),
      Car.findAll({
        where: baseWhere,
        attributes: [
          ['fuel_type', 'name'],
          [fn('COUNT', col('id')), 'count'],
        ],
        group: ['fuel_type'],
        raw: true,
      }),
      Car.findAll({
        where: baseWhere,
        attributes: [
          ['transmission', 'name'],
          [fn('COUNT', col('id')), 'count'],
        ],
        group: ['transmission'],
        raw: true,
      }),
      Car.findAll({
        where: baseWhere,
        attributes: [
          ['body_type', 'name'],
          [fn('COUNT', col('id')), 'count'],
        ],
        group: ['body_type'],
        raw: true,
      }),
      Car.findAll({
        where: baseWhere,
        attributes: [
          ['ownership', 'name'],
          [fn('COUNT', col('id')), 'count'],
        ],
        group: ['ownership'],
        raw: true,
      }),
      Car.findAll({
        where: baseWhere,
        attributes: [
          ['board_type', 'name'],
          [fn('COUNT', col('id')), 'count'],
        ],
        group: ['board_type'],
        raw: true,
      }),
    ]);

    const formatBuckets = (list) =>
      (list || [])
        .filter((item) => item.name !== null && item.name !== undefined && String(item.name).trim() !== '')
        .map((item) => ({
          ...(item.id ? { id: item.id } : {}),
          ...(item.brand_id ? { brand_id: item.brand_id } : {}),
          name: item.name,
          count: parseInt(item.count, 10) || 0,
        }));

    return {
      view,
      generated_at: new Date().toISOString(),
      semantics: 'Facets reflect dealer full visible inventory, computed from unfiltered status-scoped listings.',
      facets: {
        total_cars: totalCars,
        price_range: {
          min: stats.min_price !== null ? Number(stats.min_price) : null,
          max: stats.max_price !== null ? Number(stats.max_price) : null,
        },
        km_range: {
          min: stats.min_km !== null ? Number(stats.min_km) : null,
          max: stats.max_km !== null ? Number(stats.max_km) : null,
        },
        year_range: {
          min: stats.min_year !== null ? Number(stats.min_year) : null,
          max: stats.max_year !== null ? Number(stats.max_year) : null,
        },
        brands: formatBuckets(brands),
        models: formatBuckets(models),
        fuel_types: formatBuckets(fuelTypes),
        transmissions: formatBuckets(transmissions),
        body_types: formatBuckets(bodyTypes),
        ownerships: formatBuckets(ownerships),
        board_types: formatBuckets(boardTypes),
      },
    };
  };

  // Enforce a hard query timeout of 3s on facet aggregation
  const TIMEOUT_MS = 3000;
  let timerId;
  const timeoutPromise = new Promise((_, reject) => {
    timerId = setTimeout(() => {
      const err = new Error('Facet query timed out');
      err.code = 'ETIMEDOUT';
      reject(err);
    }, TIMEOUT_MS);
  });

  try {
    const result = await Promise.race([queryExecution(), timeoutPromise]);
    clearTimeout(timerId);

    if (cacheResult && redisClient.isOpen) {
      await redisClient.setEx(cacheKey, 600, JSON.stringify(result)).catch(() => { });
      await redisClient.setEx(staleKey, 86400, JSON.stringify(result)).catch(() => { });
    }

    return result;
  } catch (err) {
    clearTimeout(timerId);
    if (err.code === 'ETIMEDOUT') {
      console.warn(`[DealerService] Facet query timed out (3s) for dealer ${dealerId}`);
      // Return cached stale facets if available
      if (redisClient.isOpen) {
        try {
          const stale = await redisClient.get(staleKey);
          if (stale) {
            const staleData = JSON.parse(stale);
            staleData.is_stale = true;
            return staleData;
          }
        } catch (staleErr) {
          console.error('[DealerService] Redis stale get error:', staleErr);
        }
      }
      const unavailableError = new AppError('Facet aggregation service temporarily unavailable. Please retry shortly.', 503);
      unavailableError.retryAfter = 3;
      throw unavailableError;
    }
    throw err;
  }
};

/**
 * Get dynamic filter facets for a dealer's inventory.
 * Uses single-flight lock to prevent cache stampedes.
 */
exports.getDealerCarFilters = async (dealerId, view = 'public') => {
  await verifyDealerExists(dealerId, view);

  const cacheKey = `dealer:${dealerId}:filters:${view}`;
  const lockKey = `dealer:${dealerId}:filters:lock`;

  // 1. Try reading from cache
  if (redisClient.isOpen) {
    try {
      const cached = await redisClient.get(cacheKey);
      if (cached) {
        return JSON.parse(cached);
      }
    } catch (err) {
      console.error('[DealerService] Redis cache read error for filters:', err);
    }
  }

  // 2. Cache miss: Single-flight lock (SET dealer:{uuid}:filters:lock 1 NX EX 5)
  let lockAcquired = false;
  if (redisClient.isOpen) {
    try {
      const lockRes = await redisClient.set(lockKey, '1', { NX: true, EX: 5 });
      lockAcquired = Boolean(lockRes);
    } catch (err) {
      console.error('[DealerService] Redis lock acquisition error:', err);
    }

    if (!lockAcquired) {
      // Lock failed: wait 50ms and re-read cache
      await new Promise((resolve) => setTimeout(resolve, 50));
      try {
        const retryCached = await redisClient.get(cacheKey);
        if (retryCached) {
          return JSON.parse(retryCached);
        }
      } catch (err) {
        console.error('[DealerService] Redis retry cache read error:', err);
      }
      // If still missing, query DB directly without caching (avoid cache stampede)
      return await computeDealerFiltersFromDb(dealerId, view, false);
    }
  }

  // 3. Lock acquired: compute from DB, write to cache, release lock
  try {
    return await computeDealerFiltersFromDb(dealerId, view, true);
  } finally {
    if (lockAcquired && redisClient.isOpen) {
      await redisClient.del(lockKey).catch(() => { });
    }
  }
};

/**
 * Compute commercial facet counts directly from the database for a dealer
 */
const computeDealerCommercialFiltersFromDb = async (dealerId, view, cacheResult = true) => {
  const cacheKey = `dealer:${dealerId}:commercial:filters:${view}`;
  const staleKey = `dealer:${dealerId}:commercial:filters:stale:${view}`;

  const baseWhere = { user_id: dealerId };
  if (view === 'public') {
    baseWhere.status = 'active';
  } else {
    baseWhere.status = { [Op.ne]: 'deleted' };
  }

  const queryExecution = async () => {
    const stats = await CommercialVehicle.findOne({
      where: baseWhere,
      attributes: [
        [fn('COUNT', col('CommercialVehicle.id')), 'total_commercial_vehicles'],
        [fn('MIN', col('price')), 'min_price'],
        [fn('MAX', col('price')), 'max_price'],
        [fn('MIN', col('km_driven')), 'min_km'],
        [fn('MAX', col('km_driven')), 'max_km'],
        [fn('MIN', col('year')), 'min_year'],
        [fn('MAX', col('year')), 'max_year'],
      ],
      raw: true,
    });

    const totalCommercial = parseInt(stats?.total_commercial_vehicles, 10) || 0;

    if (totalCommercial === 0) {
      return {
        view,
        generated_at: new Date().toISOString(),
        semantics: 'Facets reflect dealer full visible commercial inventory, computed from unfiltered status-scoped listings.',
        facets: {
          total_commercial_vehicles: 0,
          total_vehicles: 0,
          price_range: { min: null, max: null },
          km_range: { min: null, max: null },
          year_range: { min: null, max: null },
          brands: [],
          vehicle_types: [],
          fuel_types: [],
          ownerships: [],
        },
      };
    }

    const [brands, vehicleTypes, fuelTypes, ownerships] = await Promise.all([
      CommercialVehicle.findAll({
        where: baseWhere,
        attributes: [
          ['brand_id', 'id'],
          [col('brand.name'), 'name'],
          [fn('COUNT', col('CommercialVehicle.id')), 'count'],
        ],
        include: [{ model: Brand, as: 'brand', attributes: [] }],
        group: ['CommercialVehicle.brand_id', 'brand.name'],
        raw: true,
      }),
      CommercialVehicle.findAll({
        where: baseWhere,
        attributes: [
          ['vehicle_type_id', 'id'],
          [col('vehicleType.name'), 'name'],
          [fn('COUNT', col('CommercialVehicle.id')), 'count'],
        ],
        include: [{ model: CarType, as: 'vehicleType', attributes: [] }],
        group: ['CommercialVehicle.vehicle_type_id', 'vehicleType.name'],
        raw: true,
      }),
      CommercialVehicle.findAll({
        where: baseWhere,
        attributes: [
          ['fuel_type', 'name'],
          [fn('COUNT', col('id')), 'count'],
        ],
        group: ['fuel_type'],
        raw: true,
      }),
      CommercialVehicle.findAll({
        where: baseWhere,
        attributes: [
          ['ownership', 'name'],
          [fn('COUNT', col('id')), 'count'],
        ],
        group: ['ownership'],
        raw: true,
      }),
    ]);

    const formatBuckets = (list) =>
      (list || [])
        .filter((item) => item.name !== null && item.name !== undefined && String(item.name).trim() !== '')
        .map((item) => ({
          ...(item.id ? { id: item.id } : {}),
          name: item.name,
          count: parseInt(item.count, 10) || 0,
        }));

    return {
      view,
      generated_at: new Date().toISOString(),
      semantics: 'Facets reflect dealer full visible commercial inventory, computed from unfiltered status-scoped listings.',
      facets: {
        total_commercial_vehicles: totalCommercial,
        total_vehicles: totalCommercial,
        price_range: {
          min: stats.min_price !== null ? Number(stats.min_price) : null,
          max: stats.max_price !== null ? Number(stats.max_price) : null,
        },
        km_range: {
          min: stats.min_km !== null ? Number(stats.min_km) : null,
          max: stats.max_km !== null ? Number(stats.max_km) : null,
        },
        year_range: {
          min: stats.min_year !== null ? Number(stats.min_year) : null,
          max: stats.max_year !== null ? Number(stats.max_year) : null,
        },
        brands: formatBuckets(brands),
        vehicle_types: formatBuckets(vehicleTypes),
        fuel_types: formatBuckets(fuelTypes),
        ownerships: formatBuckets(ownerships),
      },
    };
  };

  const TIMEOUT_MS = 3000;
  let timerId;
  const timeoutPromise = new Promise((_, reject) => {
    timerId = setTimeout(() => {
      const err = new Error('Facet query timed out');
      err.code = 'ETIMEDOUT';
      reject(err);
    }, TIMEOUT_MS);
  });

  try {
    const result = await Promise.race([queryExecution(), timeoutPromise]);
    clearTimeout(timerId);

    if (cacheResult && redisClient.isOpen) {
      await redisClient.setEx(cacheKey, 600, JSON.stringify(result)).catch(() => { });
      await redisClient.setEx(staleKey, 86400, JSON.stringify(result)).catch(() => { });
    }

    return result;
  } catch (err) {
    clearTimeout(timerId);
    if (err.code === 'ETIMEDOUT') {
      console.warn(`[DealerService] Commercial facet query timed out (3s) for dealer ${dealerId}`);
      if (redisClient.isOpen) {
        try {
          const stale = await redisClient.get(staleKey);
          if (stale) {
            const staleData = JSON.parse(stale);
            staleData.is_stale = true;
            return staleData;
          }
        } catch (staleErr) {
          console.error('[DealerService] Redis stale get error:', staleErr);
        }
      }
    }
    throw err;
  }
};

/**
 * Get dynamic filter facets for a dealer's commercial inventory.
 * Uses single-flight lock to prevent cache stampedes.
 */
exports.getDealerCommercialFilters = async (dealerId, view = 'public') => {
  await verifyDealerExists(dealerId, view);

  const cacheKey = `dealer:${dealerId}:commercial:filters:${view}`;
  const lockKey = `dealer:${dealerId}:commercial:filters:lock`;

  if (redisClient.isOpen) {
    try {
      const cached = await redisClient.get(cacheKey);
      if (cached) return JSON.parse(cached);
    } catch (err) {
      console.error('[DealerService] Redis cache read error for commercial filters:', err);
    }
  }

  let lockAcquired = false;
  if (redisClient.isOpen) {
    try {
      const lockRes = await redisClient.set(lockKey, '1', { NX: true, EX: 5 });
      lockAcquired = Boolean(lockRes);
    } catch (err) {
      console.error('[DealerService] Redis lock acquisition error:', err);
    }

    if (!lockAcquired) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      try {
        const retryCached = await redisClient.get(cacheKey);
        if (retryCached) return JSON.parse(retryCached);
      } catch (err) {
        console.error('[DealerService] Redis retry cache read error:', err);
      }
      return await computeDealerCommercialFiltersFromDb(dealerId, view, false);
    }
  }

  try {
    return await computeDealerCommercialFiltersFromDb(dealerId, view, true);
  } finally {
    if (lockAcquired && redisClient.isOpen) {
      await redisClient.del(lockKey).catch(() => { });
    }
  }
};

/**
 * Get active cars of a dealer with comprehensive filters, whitelisted sorting, and tiered caching
 */
exports.getDealerCars = async (
  dealerId,
  filters = {},
  page = 1,
  limit = 20,
  sortBy = 'created_at',
  sortOrder = 'DESC',
  view = 'public',
  viewingUserId = null
) => {
  await verifyDealerExists(dealerId, view);

  // 1. Construct base WHERE clause with deleted_at IS NULL
  const where = {
    user_id: dealerId,
    deleted_at: null,
  };

  if (view === 'public') {
    where.status = 'active';
  } else {
    // Owner view: default to all non-deleted (draft, active, sold, expired)
    // Add ?status= override for the owner to filter by status
    if (filters.status && typeof filters.status === 'string' && filters.status.trim() !== '') {
      where.status = filters.status.trim().toLowerCase();
    } else {
      where.status = { [Op.ne]: 'deleted' };
    }
  }

  // 2. Apply field filters
  if (filters.brand_id) {
    where.brand_id = filters.brand_id.trim();
  }
  if (filters.model_id) {
    where.model_id = filters.model_id.trim();
  }
  if (filters.fuel_type) {
    where.fuel_type = filters.fuel_type.trim();
  }
  if (filters.transmission) {
    where.transmission = filters.transmission.trim();
  }
  if (filters.body_type) {
    where.body_type = filters.body_type.trim();
  }
  if (filters.ownership) {
    where.ownership = filters.ownership.trim();
  }
  if (filters.board_type) {
    where.board_type = filters.board_type.trim();
  }

  // Price range
  if (filters.min_price !== undefined || filters.max_price !== undefined) {
    where.price = {};
    if (filters.min_price !== undefined && filters.min_price !== '') {
      where.price[Op.gte] = parseFloat(filters.min_price);
    }
    if (filters.max_price !== undefined && filters.max_price !== '') {
      where.price[Op.lte] = parseFloat(filters.max_price);
    }
  }

  // KM range
  if (filters.min_km !== undefined || filters.max_km !== undefined) {
    where.km_driven = {};
    if (filters.min_km !== undefined && filters.min_km !== '') {
      where.km_driven[Op.gte] = parseInt(filters.min_km, 10);
    }
    if (filters.max_km !== undefined && filters.max_km !== '') {
      where.km_driven[Op.lte] = parseInt(filters.max_km, 10);
    }
  }

  // Year range
  if (filters.min_year !== undefined || filters.max_year !== undefined) {
    where.year = {};
    if (filters.min_year !== undefined && filters.min_year !== '') {
      where.year[Op.gte] = parseInt(filters.min_year, 10);
    }
    if (filters.max_year !== undefined && filters.max_year !== '') {
      where.year[Op.lte] = parseInt(filters.max_year, 10);
    }
  }

  // Search filter across number_plate, color, description, brand name, and model name.
  // Uses parameterized LIKE / EXISTS clauses because `cars` has no FULLTEXT index.
  if (filters.search && typeof filters.search === 'string') {
    const cleanSearch = filters.search.trim();
    if (cleanSearch.length > 0) {
      const likePattern = `%${cleanSearch}%`;
      const escapedLike = sequelize.escape(likePattern);
      const searchCond = {
        [Op.or]: [
          { number_plate: { [Op.like]: likePattern } },
          { color: { [Op.like]: likePattern } },
          { description: { [Op.like]: likePattern } },
          Sequelize.literal(`EXISTS (SELECT 1 FROM brands WHERE brands.id = Car.brand_id AND brands.name LIKE ${escapedLike})`),
          Sequelize.literal(`EXISTS (SELECT 1 FROM models WHERE models.id = Car.model_id AND models.name LIKE ${escapedLike})`),
        ],
      };
      if (!where[Op.and]) {
        where[Op.and] = [];
      } else if (!Array.isArray(where[Op.and])) {
        where[Op.and] = [where[Op.and]];
      }
      where[Op.and].push(searchCond);
    }
  }

  // 3. Normalization and SHA-256 Hash
  const sortedHash = buildNormalizedHash(filters, page, limit, sortBy, sortOrder);
  const countCacheKey = `dealer:${dealerId}:count:${view}:${sortedHash}`;
  const carsCacheKey = `dealer:${dealerId}:cars:${view}:${sortedHash}`;

  // 4. Cache total_count for filtered queries separately with a 60s TTL
  let totalCount = null;
  if (redisClient.isOpen) {
    try {
      const cachedCount = await redisClient.get(countCacheKey);
      if (cachedCount !== null) {
        totalCount = parseInt(cachedCount, 10);
      }
    } catch (err) {
      console.error('[DealerService] Redis get count error:', err);
    }
  }

  if (totalCount === null) {
    totalCount = await Car.count({ where });
    if (redisClient.isOpen) {
      await redisClient.setEx(countCacheKey, 60, String(totalCount)).catch(() => { });
    }
  }

  // 5. Cache eligibility: Only cache pages 1–5 and filtered result sets under 200 rows.
  // Pages 6+ and result sets over 200 bypass cache and query DB directly.
  const isCacheEligible = page >= 1 && page <= 5 && totalCount <= 200;

  let transformedCars = null;

  if (isCacheEligible && redisClient.isOpen) {
    try {
      const cachedCars = await redisClient.get(carsCacheKey);
      if (cachedCars) {
        transformedCars = JSON.parse(cachedCars);
      }
    } catch (err) {
      console.error('[DealerService] Redis get cars error:', err);
    }
  }

  if (!transformedCars) {
    // 6. DB Query
    const offset = (page - 1) * limit;
    const cars = await Car.findAll({
      where,
      include: [
        { model: CarImage, as: 'images', attributes: ['id', 'image_url', 'is_primary'] },
        { model: Brand, as: 'brand', attributes: ['id', 'name', 'logo'] },
        { model: Model, as: 'carModel', attributes: ['id', 'name'] },
        { model: Variant, as: 'carVariant', attributes: ['id', 'name'] },
        { model: State, as: 'state', attributes: ['id', 'name', 'code'] },
        { model: District, as: 'district', attributes: ['id', 'name'] },
        { model: City, as: 'city', attributes: ['id', 'name'] },
      ],
      order: [[sortBy, sortOrder]],
      limit: parseInt(limit, 10),
      offset,
    });

    const carIds = cars.map(c => c.id);
    const countMap = {};
    if (carIds.length > 0) {
      const counts = await Wishlist.findAll({
        attributes: [
          [sequelize.literal("COALESCE(car_id, target_id)"), 'car_id'],
          [sequelize.fn('COUNT', sequelize.col('id')), 'wishlist_count'],
        ],
        where: {
          [Op.or]: [
            { car_id: carIds },
            { target_id: carIds, target_type: 'car' },
          ],
        },
        group: [sequelize.literal("COALESCE(car_id, target_id)")],
        raw: true,
      });
      counts.forEach((row) => {
        countMap[row.car_id] = parseInt(row.wishlist_count, 10) || 0;
      });
    }

    const { transformCarImages } = require('./carService');
    const baseUrl = process.env.BASE_URL || 'https://pre-owned-cars-backend.onrender.com';
    transformedCars = cars.map(c => {
      const transformed = transformCarImages(c, baseUrl);
      return {
        ...transformed,
        wishlist_count: countMap[c.id] || 0,
      };
    });

    if (isCacheEligible && redisClient.isOpen) {
      try {
        await redisClient.setEx(carsCacheKey, 120, JSON.stringify(transformedCars)).catch(() => { }); // 2 min TTL
      } catch (err) {
        console.error('[DealerService] Redis set cars error:', err);
      }
    }
  }

  // Attach dynamic user-specific isWishlist without polluting cache
  let wishlistSet = new Set();
  if (viewingUserId && transformedCars.length > 0) {
    const cIds = transformedCars.map(c => c.id);
    const userWishlists = await Wishlist.findAll({
      where: {
        user_id: viewingUserId,
        [Op.or]: [
          { car_id: cIds },
          { target_id: cIds, target_type: 'car' },
        ],
      },
      attributes: ['car_id', 'target_id'],
      raw: true,
    });
    userWishlists.forEach(w => {
      if (w.car_id) wishlistSet.add(w.car_id);
      if (w.target_id) wishlistSet.add(w.target_id);
    });
  }

  const finalCars = transformedCars.map(c => {
    const listingLocation = {
      city: c.city?.name || c.city || null,
      city_id: c.city_id || null,
      district: c.district?.name || c.district || null,
      district_id: c.district_id || null,
      state: c.state?.name || c.state || null,
      state_id: c.state_id || null,
      location_text: [c.city?.name || c.city, c.district?.name || c.district, c.state?.name || c.state].filter(Boolean).join(', '),
    };
    return {
      ...c,
      wishlist_count: parseInt(c.wishlist_count || 0, 10) || 0,
      isWishlist: wishlistSet.has(c.id),
      is_wishlist: wishlistSet.has(c.id),
      listing_location: listingLocation,
    };
  });

  const totalPages = Math.ceil(totalCount / limit) || 1;

  return {
    total: totalCount,
    page: parseInt(page, 10),
    limit: parseInt(limit, 10),
    totalPages,
    vehicles: finalCars,
    cars: finalCars,
    pagination: {
      page: parseInt(page, 10),
      limit: parseInt(limit, 10),
      total: totalCount,
      totalPages,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1,
    },
  };
};

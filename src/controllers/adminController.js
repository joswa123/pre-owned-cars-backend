// controllers/adminController.js
const { Op } = require('sequelize');
const sequelize = require('../config/database');
const { User, Lead, Car, CommercialVehicle, Bike, SparePart, Bicycle, Subscription, DealerProfile, CustomerProfile } = require('../models');
const { catchAsync, AppError } = require('../utils/errorHandler');
const carService = require('../services/carService');
const commercialVehicleService = require('../services/commercialVehicleService');
const bikeService = require('../services/bikeService');
const sparePartService = require('../services/sparePartService');
const bicycleService = require('../services/bicycleService');
const leadService = require('../services/leadService');
const {
  normalizeAdminCategory,
  getScooterTypeIds,
  buildBikeCategoryScopeCondition,
} = require('../utils/adminCategoryHelper');

const buildEnquirySummary = async (baseWhere = {}, bikeIncludeWhere = null) => {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfWeek = new Date(now);
  startOfWeek.setDate(now.getDate() - now.getDay());
  startOfWeek.setHours(0, 0, 0, 0);

  const countOpts = (extraWhere = {}) => {
    const opts = { where: { ...baseWhere, ...extraWhere } };
    if (bikeIncludeWhere) {
      opts.include = [{ model: Bike, as: 'bike', where: bikeIncludeWhere, required: true, attributes: [] }];
    }
    return opts;
  };

  const [total, guests, today, thisWeek] = await Promise.all([
    Lead.count(countOpts()),
    Lead.count(countOpts({ buyer_id: null })),
    Lead.count(countOpts({ created_at: { [Op.gte]: startOfToday } })),
    Lead.count(countOpts({ created_at: { [Op.gte]: startOfWeek } })),
  ]);

  return {
    total,
    from_registered_users: total - guests,
    from_guests: guests,
    today,
    this_week: thisWeek,
  };
};

// ── Traffic Stats ─────────────────────────────────────────────────────────────
// GET /api/v1/admin/traffic (?category=all|cars|commercial|bikes|scooters)
exports.getTrafficStats = catchAsync(async (req, res) => {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfWeek = new Date(now);
  startOfWeek.setDate(now.getDate() - now.getDay());
  startOfWeek.setHours(0, 0, 0, 0);
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

  const category = normalizeAdminCategory(req.adminCategory || req.query.category || req.query.target_type) || 'all';
  const scootyTypeIds = await getScooterTypeIds();
  const bikeOnlyScope = buildBikeCategoryScopeCondition('bike', scootyTypeIds);
  const scooterOnlyScope = buildBikeCategoryScopeCondition('scooter', scootyTypeIds);

  const [
    totalUsers,
    usersToday,
    usersThisWeek,
    usersThisMonth,
    totalDealers,
    totalCustomers,
  ] = await Promise.all([
    User.count(),
    User.count({ where: { created_at: { [Op.gte]: startOfToday } } }),
    User.count({ where: { created_at: { [Op.gte]: startOfWeek } } }),
    User.count({ where: { created_at: { [Op.gte]: startOfMonth } } }),
    User.count({ where: { role: 'dealer' } }),
    User.count({ where: { role: 'customer' } }),
  ]);

  const users = {
    total: totalUsers,
    dealers: totalDealers,
    customers: totalCustomers,
    registered_today: usersToday,
    registered_this_week: usersThisWeek,
    registered_this_month: usersThisMonth,
  };

  if (category !== 'all') {
    let totalListings = 0;
    let activeListings = 0;
    let enquiries;

    if (category === 'car') {
      [totalListings, activeListings, enquiries] = await Promise.all([
        Car.count(),
        Car.count({ where: { status: 'active' } }),
        buildEnquirySummary({ [Op.or]: [{ target_type: 'car' }, { target_type: null }] }),
      ]);
    } else if (category === 'commercial') {
      [totalListings, activeListings, enquiries] = await Promise.all([
        CommercialVehicle.count(),
        CommercialVehicle.count({ where: { status: 'active' } }),
        buildEnquirySummary({ target_type: 'commercial' }),
      ]);
    } else if (category === 'bike') {
      const bikeWhere = bikeOnlyScope || {};
      [totalListings, activeListings, enquiries] = await Promise.all([
        Bike.count({ where: bikeWhere }),
        Bike.count({ where: { status: 'active', ...bikeWhere } }),
        buildEnquirySummary({ target_type: 'bike' }, bikeOnlyScope),
      ]);
    } else if (category === 'scooter') {
      const scooterWhere = scooterOnlyScope || {};
      [totalListings, activeListings, enquiries] = await Promise.all([
        Bike.count({ where: scooterWhere }),
        Bike.count({ where: { status: 'active', ...scooterWhere } }),
        buildEnquirySummary({ target_type: 'bike' }, scooterOnlyScope),
      ]);
    } else if (category === 'spare_part') {
      [totalListings, activeListings, enquiries] = await Promise.all([
        SparePart.count(),
        SparePart.count({ where: { status: 'active' } }),
        buildEnquirySummary({ target_type: 'spare_part' }),
      ]);
    } else if (category === 'bicycle') {
      [totalListings, activeListings, enquiries] = await Promise.all([
        Bicycle.count(),
        Bicycle.count({ where: { status: 'active' } }),
        buildEnquirySummary({ target_type: 'bicycle' }),
      ]);
    }

    const listings = {
      total: totalListings,
      active: activeListings,
      inactive: Math.max(0, totalListings - activeListings),
    };

    return res.json({
      success: true,
      data: {
        category,
        users,
        enquiries,
        listings,
        ...(category === 'car' ? { cars: listings } : {}),
      },
    });
  }

  const [
    overallEnquiries,
    carEnquiries,
    commEnquiries,
    bikeEnquiries,
    scooterEnquiries,
    sparePartEnquiries,
    bicycleEnquiries,
    totalCars,
    activeCars,
    totalComm,
    activeComm,
    totalBikes,
    activeBikes,
    totalScooters,
    activeScooters,
    totalSpareParts,
    activeSpareParts,
    totalBicycles,
    activeBicycles,
  ] = await Promise.all([
    buildEnquirySummary(),
    buildEnquirySummary({ [Op.or]: [{ target_type: 'car' }, { target_type: null }] }),
    buildEnquirySummary({ target_type: 'commercial' }),
    buildEnquirySummary({ target_type: 'bike' }, bikeOnlyScope),
    buildEnquirySummary({ target_type: 'bike' }, scooterOnlyScope),
    buildEnquirySummary({ target_type: 'spare_part' }),
    buildEnquirySummary({ target_type: 'bicycle' }),
    Car.count(),
    Car.count({ where: { status: 'active' } }),
    CommercialVehicle.count(),
    CommercialVehicle.count({ where: { status: 'active' } }),
    Bike.count({ where: bikeOnlyScope || {} }),
    Bike.count({ where: { status: 'active', ...(bikeOnlyScope || {}) } }),
    Bike.count({ where: scooterOnlyScope || {} }),
    Bike.count({ where: { status: 'active', ...(scooterOnlyScope || {}) } }),
    SparePart.count(),
    SparePart.count({ where: { status: 'active' } }),
    Bicycle.count(),
    Bicycle.count({ where: { status: 'active' } }),
  ]);

  const toStats = (total, active) => ({
    total,
    active,
    inactive: Math.max(0, total - active),
  });

  const carsStats = toStats(totalCars, activeCars);
  const commercialStats = toStats(totalComm, activeComm);
  const bikesStats = toStats(totalBikes, activeBikes);
  const scootersStats = toStats(totalScooters, activeScooters);
  const sparePartsStats = toStats(totalSpareParts, activeSpareParts);
  const bicyclesStats = toStats(totalBicycles, activeBicycles);

  res.json({
    success: true,
    data: {
      users,
      enquiries: overallEnquiries,
      cars: carsStats,
      commercial: commercialStats,
      bikes: bikesStats,
      scooters: scootersStats,
      spare_parts: sparePartsStats,
      bicycles: bicyclesStats,
      by_category: {
        cars: { listings: carsStats, enquiries: carEnquiries },
        commercial: { listings: commercialStats, enquiries: commEnquiries },
        bikes: { listings: bikesStats, enquiries: bikeEnquiries },
        scooters: { listings: scootersStats, enquiries: scooterEnquiries },
        spare_parts: { listings: sparePartsStats, enquiries: sparePartEnquiries },
        bicycles: { listings: bicyclesStats, enquiries: bicycleEnquiries },
      },
    },
  });
});

// ── All Enquiries ─────────────────────────────────────────────────────────────
// GET /api/v1/admin/enquiries
// Returns every lead with buyer + car + seller info
exports.getAllEnquiries = catchAsync(async (req, res) => {
  const query = req.adminCategory ? { ...req.query, category: req.adminCategory } : req.query;
  const result = await leadService.getAllLeadsForAdmin(query);
  res.json({
    status: 'success',
    data: result,
  });
});

// ── Dealers ──────────────────────────────────────────────────────────────────
// GET /api/v1/admin/dealers (?category=all|cars|commercial|bikes|scooters, ?with_counts=true)
exports.getDealers = catchAsync(async (req, res) => {
  const { page = 1, limit = 20, status, search } = req.query;
  const category = normalizeAdminCategory(req.adminCategory || req.query.category || req.query.target_type) || 'all';
  const withCounts = req.query.with_counts === 'true' || req.query.with_counts === true || category !== 'all';

  const where = { role: 'dealer' };
  const andConditions = [];

  if (status) where.status = status;

  if (search) {
    andConditions.push({
      [Op.or]: [
        { full_name: { [Op.like]: `%${search}%` } },
        { phone: { [Op.like]: `%${search}%` } },
        { email: { [Op.like]: `%${search}%` } },
      ],
    });
  }

  let scootyTypeIds = [];
  if (category !== 'all') {
    if (category === 'car') {
      andConditions.push(sequelize.literal("EXISTS (SELECT 1 FROM cars c WHERE c.user_id = `User`.`id` AND c.status != 'deleted' AND c.deleted_at IS NULL)"));
    } else if (category === 'commercial') {
      andConditions.push(sequelize.literal("EXISTS (SELECT 1 FROM commercial_vehicles cv WHERE cv.user_id = `User`.`id` AND cv.status != 'deleted' AND cv.deleted_at IS NULL)"));
    } else if (category === 'spare_part') {
      andConditions.push(sequelize.literal("EXISTS (SELECT 1 FROM spare_parts sp WHERE sp.user_id = `User`.`id` AND sp.status != 'deleted' AND sp.deleted_at IS NULL)"));
    } else if (category === 'bicycle') {
      andConditions.push(sequelize.literal("EXISTS (SELECT 1 FROM bicycles bc WHERE bc.user_id = `User`.`id` AND bc.status != 'deleted' AND bc.deleted_at IS NULL)"));
    } else if (category === 'scooter' || category === 'bike') {
      scootyTypeIds = await getScooterTypeIds();
      const escapedIds = scootyTypeIds.map((id) => sequelize.escape(id)).join(',');
      if (category === 'scooter') {
        if (scootyTypeIds.length === 0) {
          andConditions.push(sequelize.literal('1 = 0'));
        } else {
          andConditions.push(sequelize.literal(`EXISTS (SELECT 1 FROM bikes b WHERE b.user_id = \`User\`.\`id\` AND b.status != 'deleted' AND b.deleted_at IS NULL AND b.vehicle_type_id IN (${escapedIds}))`));
        }
      } else {
        const typeClause = scootyTypeIds.length > 0
          ? `(b.vehicle_type_id IS NULL OR b.vehicle_type_id NOT IN (${escapedIds}))`
          : '1 = 1';
        andConditions.push(sequelize.literal(`EXISTS (SELECT 1 FROM bikes b WHERE b.user_id = \`User\`.\`id\` AND b.status != 'deleted' AND b.deleted_at IS NULL AND ${typeClause})`));
      }
    }
  }

  if (andConditions.length > 0) {
    where[Op.and] = andConditions;
  }

  const parsedPage = parseInt(page, 10) || 1;
  const parsedLimit = parseInt(limit, 10) || 20;

  const { count, rows } = await User.findAndCountAll({
    where,
    include: [
      {
        model: DealerProfile,
        as: 'dealerProfile',
        required: false,
      },
    ],
    attributes: { exclude: ['password_hash'] },
    order: [['created_at', 'DESC']],
    limit: parsedLimit,
    offset: (parsedPage - 1) * parsedLimit,
    distinct: true,
  });

  let dealersData = rows.map((r) => r.toJSON());

  if (withCounts && dealersData.length > 0) {
    const dealerIds = dealersData.map((d) => d.id);
    if (category === 'all' && scootyTypeIds.length === 0) {
      scootyTypeIds = await getScooterTypeIds();
    }
    const scootySet = new Set(scootyTypeIds);

    const [carRows, commRows, bikeRows, sparePartRows, bicycleRows] = await Promise.all([
      (category === 'all' || category === 'car')
        ? Car.findAll({
            attributes: ['user_id', [sequelize.fn('COUNT', sequelize.col('id')), 'count']],
            where: { user_id: dealerIds, status: { [Op.ne]: 'deleted' } },
            group: ['user_id'],
            raw: true,
          })
        : Promise.resolve([]),
      (category === 'all' || category === 'commercial')
        ? CommercialVehicle.findAll({
            attributes: ['user_id', [sequelize.fn('COUNT', sequelize.col('id')), 'count']],
            where: { user_id: dealerIds, status: { [Op.ne]: 'deleted' } },
            group: ['user_id'],
            raw: true,
          })
        : Promise.resolve([]),
      (category === 'all' || category === 'bike' || category === 'scooter')
        ? Bike.findAll({
            attributes: ['user_id', 'vehicle_type_id'],
            where: { user_id: dealerIds, status: { [Op.ne]: 'deleted' } },
            raw: true,
          })
        : Promise.resolve([]),
      (category === 'all' || category === 'spare_part')
        ? SparePart.findAll({
            attributes: ['user_id', [sequelize.fn('COUNT', sequelize.col('id')), 'count']],
            where: { user_id: dealerIds, status: { [Op.ne]: 'deleted' } },
            group: ['user_id'],
            raw: true,
          })
        : Promise.resolve([]),
      (category === 'all' || category === 'bicycle')
        ? Bicycle.findAll({
            attributes: ['user_id', [sequelize.fn('COUNT', sequelize.col('id')), 'count']],
            where: { user_id: dealerIds, status: { [Op.ne]: 'deleted' } },
            group: ['user_id'],
            raw: true,
          })
        : Promise.resolve([]),
    ]);

    const countMap = {};
    dealerIds.forEach((id) => {
      countMap[id] = { cars: 0, commercial: 0, bikes: 0, scooters: 0, spare_parts: 0, bicycles: 0 };
    });
    carRows.forEach((r) => {
      if (countMap[r.user_id]) countMap[r.user_id].cars = parseInt(r.count, 10) || 0;
    });
    commRows.forEach((r) => {
      if (countMap[r.user_id]) countMap[r.user_id].commercial = parseInt(r.count, 10) || 0;
    });
    bikeRows.forEach((r) => {
      if (!countMap[r.user_id]) return;
      if (scootySet.has(r.vehicle_type_id)) {
        countMap[r.user_id].scooters += 1;
      } else {
        countMap[r.user_id].bikes += 1;
      }
    });
    sparePartRows.forEach((r) => {
      if (countMap[r.user_id]) countMap[r.user_id].spare_parts = parseInt(r.count, 10) || 0;
    });
    bicycleRows.forEach((r) => {
      if (countMap[r.user_id]) countMap[r.user_id].bicycles = parseInt(r.count, 10) || 0;
    });

    dealersData = dealersData.map((d) => ({
      ...d,
      inventory_counts: category === 'all'
        ? countMap[d.id]
        : {
            category,
            count: countMap[d.id][
              category === 'car'
                ? 'cars'
                : category === 'bike'
                  ? 'bikes'
                  : category === 'scooter'
                    ? 'scooters'
                    : category === 'spare_part'
                      ? 'spare_parts'
                      : category === 'bicycle'
                        ? 'bicycles'
                        : 'commercial'
            ],
          },
    }));
  }

  res.json({
    status: 'success',
    data: {
      ...(category !== 'all' ? { category } : {}),
      dealers: dealersData,
      pagination: {
        page: parsedPage,
        limit: parsedLimit,
        total: count,
        totalPages: Math.ceil(count / parsedLimit) || 1,
      },
    },
  });
});

// GET /api/v1/admin/dealers/:id
// Returns a single dealer's full profile for admin detail view.
exports.getDealerById = catchAsync(async (req, res) => {
  const dealer = await User.findOne({
    where: { id: req.params.id, role: 'dealer' },
    include: [
      {
        model: DealerProfile,
        as: 'dealerProfile',
        required: false,
      },
    ],
    attributes: { exclude: ['password_hash'] },
  });

  if (!dealer) {
    throw new AppError('Dealer not found', 404);
  }

  res.json({ status: 'success', data: { dealer } });
});

const assertDealerExists = async (dealerId) => {
  const dealer = await User.findOne({ where: { id: dealerId, role: 'dealer' }, attributes: ['id'] });
  if (!dealer) {
    throw new AppError('Dealer not found', 404);
  }
  return dealer;
};

// GET /api/v1/admin/dealers/:dealerId/cars
exports.getDealerCars = catchAsync(async (req, res) => {
  const { dealerId } = req.params;
  await assertDealerExists(dealerId);
  const result = await carService.getUserCars(dealerId, req.query);
  res.json({
    status: 'success',
    data: {
      category: 'car',
      cars: result.cars || [],
      total: result.total,
      totalPages: result.totalPages,
      pagination: result.pagination,
    },
  });
});

// GET /api/v1/admin/dealers/:dealerId/commercial
exports.getDealerCommercial = catchAsync(async (req, res) => {
  const { dealerId } = req.params;
  await assertDealerExists(dealerId);
  const result = await commercialVehicleService.getSellerCommercialVehicles(dealerId, req.query);
  res.json({ status: 'success', data: { category: 'commercial', ...result } });
});

// GET /api/v1/admin/dealers/:dealerId/bikes
exports.getDealerBikes = catchAsync(async (req, res) => {
  const { dealerId } = req.params;
  await assertDealerExists(dealerId);
  const result = await bikeService.getSellerBikes(dealerId, req.query, req.user, { categorySlug: 'bike' });
  res.json({ status: 'success', data: { category: 'bike', ...result } });
});

// GET /api/v1/admin/dealers/:dealerId/scooters
exports.getDealerScooters = catchAsync(async (req, res) => {
  const { dealerId } = req.params;
  await assertDealerExists(dealerId);
  const result = await bikeService.getSellerBikes(dealerId, req.query, req.user, { categorySlug: 'scooty' });
  res.json({
    status: 'success',
    data: {
      category: 'scooter',
      scooters: result.bikes,
      bikes: result.bikes,
      pagination: result.pagination,
    },
  });
});

// GET /api/v1/admin/dealers/:dealerId/spare-parts
exports.getDealerSpareParts = catchAsync(async (req, res) => {
  const { dealerId } = req.params;
  await assertDealerExists(dealerId);
  const result = await sparePartService.getSellerSpareParts(dealerId, req.query, req.user);
  res.json({
    status: 'success',
    data: {
      category: 'spare_part',
      ...result,
    },
  });
});

// GET /api/v1/admin/dealers/:dealerId/bicycles
exports.getDealerBicycles = catchAsync(async (req, res) => {
  const { dealerId } = req.params;
  await assertDealerExists(dealerId);
  const result = await bicycleService.getSellerBicycles(dealerId, req.query, req.user);
  res.json({
    status: 'success',
    data: {
      category: 'bicycle',
      ...result,
    },
  });
});

// GET /api/v1/admin/dealers/:dealerId/listings (?category=cars|commercial|bikes|scooters|spare-parts|bicycles|all)
exports.getDealerListings = catchAsync(async (req, res) => {
  const { dealerId } = req.params;
  await assertDealerExists(dealerId);
  const category = normalizeAdminCategory(req.adminCategory || req.query.category || req.query.target_type) || 'all';

  if (category === 'car') {
    const result = await carService.getUserCars(dealerId, req.query);
    return res.json({
      status: 'success',
      data: {
        category: 'car',
        cars: result.cars || [],
        total: result.total,
        totalPages: result.totalPages,
        pagination: result.pagination,
      },
    });
  }
  if (category === 'commercial') {
    const result = await commercialVehicleService.getSellerCommercialVehicles(dealerId, req.query);
    return res.json({ status: 'success', data: { category: 'commercial', ...result } });
  }
  if (category === 'bike') {
    const result = await bikeService.getSellerBikes(dealerId, req.query, req.user, { categorySlug: 'bike' });
    return res.json({ status: 'success', data: { category: 'bike', ...result } });
  }
  if (category === 'scooter') {
    const result = await bikeService.getSellerBikes(dealerId, req.query, req.user, { categorySlug: 'scooty' });
    return res.json({
      status: 'success',
      data: { category: 'scooter', scooters: result.bikes, pagination: result.pagination },
    });
  }
  if (category === 'spare_part') {
    const result = await sparePartService.getSellerSpareParts(dealerId, req.query, req.user);
    return res.json({ status: 'success', data: { category: 'spare_part', ...result } });
  }
  if (category === 'bicycle') {
    const result = await bicycleService.getSellerBicycles(dealerId, req.query, req.user);
    return res.json({ status: 'success', data: { category: 'bicycle', ...result } });
  }

  const [carRes, commercialRes, bikeRes, scooterRes, sparePartRes, bicycleRes] = await Promise.all([
    carService.getUserCars(dealerId, req.query),
    commercialVehicleService.getSellerCommercialVehicles(dealerId, req.query),
    bikeService.getSellerBikes(dealerId, req.query, req.user, { categorySlug: 'bike' }),
    bikeService.getSellerBikes(dealerId, req.query, req.user, { categorySlug: 'scooty' }),
    sparePartService.getSellerSpareParts(dealerId, req.query, req.user),
    bicycleService.getSellerBicycles(dealerId, req.query, req.user),
  ]);

  res.json({
    status: 'success',
    data: {
      category: 'all',
      cars: carRes.cars || [],
      commercial: commercialRes.vehicles || [],
      bikes: bikeRes.bikes || [],
      scooters: scooterRes.bikes || [],
      spare_parts: sparePartRes.spare_parts || [],
      bicycles: bicycleRes.bicycles || [],
    },
  });
});

// ── Subscriptions (future) ────────────────────────────────────────────────────
exports.getSubscriptions = catchAsync(async (req, res) => {
  const subs = await Subscription.findAll({
    include: [{ model: User, attributes: ['id', 'full_name', 'phone'] }],
    order: [['created_at', 'DESC']],
  });
  res.json({ success: true, data: subs });
});

// ── Payments (future) ─────────────────────────────────────────────────────────
exports.getPayments = catchAsync(async (req, res) => {
  const payments = await Subscription.findAll({
    where: { payment_status: 'success' },
    attributes: ['payment_id', 'amount_paid', 'created_at', 'seller_id'],
  });
  res.json({ success: true, data: payments });
});

// ── Pending Users Approval Flow ───────────────────────────────────────────────
// GET /api/v1/admin/users/pending/count
// Returns total count of users with status = 'pending'
exports.getPendingUsersCount = catchAsync(async (req, res) => {
  const count = await User.count({
    where: { status: 'pending' },
  });
  res.json({
    status: 'success',
    data: { count },
  });
});

// GET /api/v1/admin/users/pending
// Returns paginated list of pending users with optional search filter
exports.getPendingUsers = catchAsync(async (req, res) => {
  const { page = 1, limit = 20, search } = req.query;
  const where = { status: 'pending' };

  if (search) {
    where[Op.or] = [
      { full_name: { [Op.like]: `%${search}%` } },
      { phone:     { [Op.like]: `%${search}%` } },
      { email:     { [Op.like]: `%${search}%` } },
    ];
  }

  const { count, rows } = await User.findAndCountAll({
    where,
    include: [
      {
        model: CustomerProfile,
        as: 'customerProfile',
        required: false,
      },
      {
        model: DealerProfile,
        as: 'dealerProfile',
        required: false,
      },
    ],
    attributes: { exclude: ['password_hash'] },
    order: [['created_at', 'DESC']],
    limit: parseInt(limit),
    offset: (parseInt(page) - 1) * parseInt(limit),
    distinct: true,
  });

  res.json({
    status: 'success',
    data: {
      users: rows,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total: count,
        totalPages: Math.ceil(count / parseInt(limit)),
      },
    },
  });
});

// PATCH /api/v1/admin/users/:id/approve (also supports :userId)
// Approves a user account
exports.approveUser = catchAsync(async (req, res) => {
  const userId = req.params.id || req.params.userId;
  const user = await User.findByPk(userId, {
    include: [
      { model: CustomerProfile, as: 'customerProfile', required: false },
      { model: DealerProfile, as: 'dealerProfile', required: false },
    ],
  });

  if (!user) {
    throw new AppError('User not found', 404);
  }

  await user.update({ status: 'approved' });

  const userData = user.toJSON();
  delete userData.password_hash;

  res.json({
    status: 'success',
    message: 'User approved successfully',
    data: { user: userData },
  });
});

// PATCH /api/v1/admin/users/:id/reject (also supports :userId)
// Rejects a user account with optional reason
exports.rejectUser = catchAsync(async (req, res) => {
  const userId = req.params.id || req.params.userId;
  const { reason } = req.body || {};

  const user = await User.findByPk(userId, {
    include: [
      { model: CustomerProfile, as: 'customerProfile', required: false },
      { model: DealerProfile, as: 'dealerProfile', required: false },
    ],
  });

  if (!user) {
    throw new AppError('User not found', 404);
  }

  await user.update({ status: 'rejected' });

  const userData = user.toJSON();
  delete userData.password_hash;

  res.json({
    status: 'success',
    message: 'User rejected successfully',
    data: {
      user: userData,
      ...(reason && { rejection_reason: reason }),
    },
  });
});

const adminModerationService = require('../services/adminModerationService');

/**
 * Moderation: List pending vehicle listings
 */
exports.getPendingListings = catchAsync(async (req, res) => {
  const { target_type, targetType, category, page = 1, limit = 20 } = req.query;
  const effectiveCategory = req.adminCategory || category || null;
  const result = await adminModerationService.listPending({
    targetType: effectiveCategory || target_type || targetType || 'all',
    category: effectiveCategory,
    page: Number(page),
    limit: Number(limit),
  });

  res.status(200).json({
    status: 'success',
    data: result,
  });
});

/**
 * Moderation: Approve a vehicle listing
 */
exports.approveListing = catchAsync(async (req, res) => {
  const { id } = req.params;
  const { target_type, targetType } = req.body || {};
  const result = await adminModerationService.approveListing({
    targetType: target_type || targetType || null,
    targetId: id,
    adminId: req.user.id,
  });

  res.status(200).json(result);
});

/**
 * Moderation: Reject a vehicle listing
 */
exports.rejectListing = catchAsync(async (req, res) => {
  const { id } = req.params;
  const { target_type, targetType, reason, rejection_reason } = req.body || {};
  const finalReason = reason || rejection_reason;

  const result = await adminModerationService.rejectListing({
    targetType: target_type || targetType || null,
    targetId: id,
    adminId: req.user.id,
    reason: finalReason,
  });

  res.status(200).json(result);
});

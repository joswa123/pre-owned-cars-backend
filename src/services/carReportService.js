// services/carReportService.js
const {
  CarReport,
  Car,
  CommercialVehicle,
  CommercialVehicleImage,
  Bike,
  BikeImage,
  SparePart,
  SparePartImage,
  Bicycle,
  BicycleImage,
  CarType,
  User,
  Brand,
  Model,
  CarImage,
  ReportReason,
} = require('../models');
const { Op } = require('sequelize');
const { AppError } = require('../utils/errorHandler');
const { resolveTarget } = require('../utils/targetResolver');
const { normalizeAdminCategory, getScooterTypeIds, buildBikeCategoryScopeCondition } = require('../utils/adminCategoryHelper');

const carInclude = {
  model: Car,
  as: 'car',
  attributes: ['id', 'year', 'price', 'previous_price', 'has_price_drop', 'status', 'brand_id', 'model_id', 'body_type'],
  required: false,
  include: [
    { model: Brand, as: 'brand', attributes: ['id', 'name'] },
    { model: Model, as: 'carModel', attributes: ['id', 'name'] },
    { model: CarImage, as: 'images', attributes: ['id', 'image_url', 'is_primary'] },
  ],
};

const commercialInclude = {
  model: CommercialVehicle,
  as: 'commercialVehicle',
  attributes: ['id', 'year', 'price', 'status', 'brand_id', 'vehicle_type_id', 'views_count'],
  required: false,
  include: [
    { model: Brand, as: 'brand', attributes: ['id', 'name'] },
    { model: CarType, as: 'vehicleType', attributes: ['id', 'name'] },
    { model: CommercialVehicleImage, as: 'images', attributes: ['id', 'image_url', 'is_primary'] },
  ],
};

const bikeInclude = {
  model: Bike,
  as: 'bike',
  attributes: ['id', 'title', 'year', 'price', 'status', 'brand_id', 'model_id', 'vehicle_type_id', 'views_count'],
  required: false,
  include: [
    { model: Brand, as: 'brand', attributes: ['id', 'name'] },
    { model: Model, as: 'bikeModel', attributes: ['id', 'name'] },
    { model: BikeImage, as: 'images', attributes: ['id', 'image_url', 'is_primary'] },
  ],
};

const sparePartInclude = {
  model: SparePart,
  as: 'sparePart',
  attributes: ['id', 'title', 'price', 'status', 'vehicle_type_id', 'vehicle_category', 'brand_name', 'condition', 'views_count'],
  required: false,
  include: [
    { model: CarType, as: 'vehicleType', attributes: ['id', 'name', 'slug'] },
    { model: SparePartImage, as: 'images', attributes: ['id', 'image_url', 'is_primary'] },
  ],
};

const bicycleInclude = {
  model: Bicycle,
  as: 'bicycle',
  attributes: ['id', 'title', 'price', 'status', 'brand_id', 'brand_name', 'vehicle_type_id', 'condition', 'views_count'],
  required: false,
  include: [
    { model: Brand, as: 'brand', attributes: ['id', 'name', 'slug'] },
    { model: CarType, as: 'vehicleType', attributes: ['id', 'name', 'slug'] },
    { model: BicycleImage, as: 'images', attributes: ['id', 'image_url', 'is_primary'] },
  ],
};

/**
 * Submit a report for a car listing (authenticated / registered users only)
 */
exports.createReport = async (reporterUser, data) => {
  if (!reporterUser || !reporterUser.id) {
    throw new AppError('Authentication required. Only registered users can report a listing.', 401);
  }

  // Validate that the submitted reason matches an ACTIVE ReportReason
  const cleanReason = (data.reason || '').trim().toLowerCase();
  const reasonRecord = await ReportReason.findOne({
    where: { value: cleanReason, is_active: true },
  });
  if (!reasonRecord) {
    throw new AppError('Invalid report reason. Please select a valid active reason.', 400);
  }

  const targetType = (data.target_type || (data.car_id ? 'car' : 'commercial')).toLowerCase();
  const targetId = data.target_id || data.car_id;

  let car = null;
  let dealerId = null;
  if (targetType === 'commercial') {
    const commercial = await resolveTarget('commercial', targetId);
    if (!commercial) {
      throw new AppError('Commercial vehicle listing not found.', 404);
    }
    dealerId = commercial.user_id;
  } else if (targetType === 'bike') {
    const bike = await resolveTarget('bike', targetId);
    if (!bike) {
      throw new AppError('Bike listing not found.', 404);
    }
    dealerId = bike.user_id;
  } else if (targetType === 'spare_part') {
    const sparePart = await resolveTarget('spare_part', targetId);
    if (!sparePart) {
      throw new AppError('Spare part listing not found.', 404);
    }
    dealerId = sparePart.user_id;
  } else if (targetType === 'bicycle') {
    const bicycle = await resolveTarget('bicycle', targetId);
    if (!bicycle) {
      throw new AppError('Bicycle listing not found.', 404);
    }
    dealerId = bicycle.user_id;
  } else {
    car = await Car.findByPk(targetId);
    if (!car) {
      throw new AppError('Car listing not found.', 404);
    }
    dealerId = car.user_id;
  }

  // Resolve reporter identity from registered user
  const reporterId = reporterUser.id;
  const reporterName = (data.reporter_name || reporterUser.full_name || reporterUser.name || '').trim();
  const reporterPhone = (data.reporter_phone || reporterUser.phone || reporterUser.mobile_number || '').trim();

  if (!reporterName) {
    throw new AppError('Reporter name is required.', 400);
  }

  if (!reporterPhone) {
    throw new AppError('Reporter phone number is required.', 400);
  }

  const report = await CarReport.create({
    car_id: targetType === 'car' ? targetId : null,
    target_type: targetType,
    target_id: targetId,
    dealer_id: dealerId,
    reporter_id: reporterId,
    reporter_name: reporterName,
    reporter_phone: reporterPhone,
    reason: data.reason,
    description: data.description ? data.description.trim() : null,
    status: 'pending',
  });

  return CarReport.findByPk(report.id, {
    include: [
      carInclude,
      commercialInclude,
      bikeInclude,
      sparePartInclude,
      bicycleInclude,
      {
        model: User,
        as: 'dealer',
        attributes: ['id', 'full_name', 'phone', 'email', 'role'],
      },
    ],
  });
};

/**
 * Get paginated list of car reports (Admin only)
 */
exports.getReports = async (query = {}) => {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 20));
  const offset = (page - 1) * limit;

  const where = {};
  const andConditions = [];
  if (query.status) where.status = query.status;

  const category = normalizeAdminCategory(query.category || query.target_type);
  let activeBikeInclude = bikeInclude;

  if (category && category !== 'all') {
    if (category === 'car') {
      andConditions.push({ [Op.or]: [{ target_type: 'car' }, { target_type: null }] });
    } else if (category === 'commercial' || category === 'spare_part' || category === 'bicycle') {
      where.target_type = category;
    } else if (category === 'bike' || category === 'scooter') {
      where.target_type = 'bike';
      const scootyTypeIds = await getScooterTypeIds();
      const bikeScope = buildBikeCategoryScopeCondition(category, scootyTypeIds);
      if (bikeScope) {
        activeBikeInclude = { ...bikeInclude, where: bikeScope, required: true };
      }
    }
  } else if (query.target_type && query.target_type !== 'all') {
    where.target_type = String(query.target_type).toLowerCase();
  }

  if (query.car_id || query.target_id) {
    const searchIds = [query.car_id, query.target_id].filter(Boolean);
    if (searchIds.length === 1) {
      andConditions.push({
        [Op.or]: [
          { car_id: searchIds[0] },
          { target_id: searchIds[0] },
        ],
      });
    } else {
      andConditions.push({
        [Op.or]: [
          { car_id: { [Op.in]: searchIds } },
          { target_id: { [Op.in]: searchIds } },
        ],
      });
    }
  }
  if (query.dealer_id) where.dealer_id = query.dealer_id;
  if (query.reason) where.reason = query.reason;
  if (andConditions.length > 0) where[Op.and] = andConditions;

  const sortOrder = (query.sortOrder || 'DESC').toUpperCase() === 'ASC' ? 'ASC' : 'DESC';
  const sortBy = ['created_at', 'updated_at', 'status'].includes(query.sortBy) ? query.sortBy : 'created_at';

  const includes = [
    ...(category === 'car' || !category || category === 'all' ? [carInclude] : []),
    ...(category === 'commercial' || !category || category === 'all' ? [commercialInclude] : []),
    ...(category === 'bike' || category === 'scooter' || !category || category === 'all' ? [activeBikeInclude] : []),
    ...(category === 'spare_part' || !category || category === 'all' ? [sparePartInclude] : []),
    ...(category === 'bicycle' || !category || category === 'all' ? [bicycleInclude] : []),
    {
      model: User,
      as: 'dealer',
      attributes: ['id', 'full_name', 'phone', 'email', 'role', 'city'],
    },
    {
      model: User,
      as: 'reporter',
      attributes: ['id', 'full_name', 'phone', 'email'],
    },
  ];

  const { count, rows } = await CarReport.findAndCountAll({
    where,
    include: includes,
    distinct: true,
    order: [[sortBy, sortOrder]],
    limit,
    offset,
  });

  return {
    reports: rows,
    ...(category && category !== 'all' ? { category } : {}),
    pagination: {
      total: count,
      page,
      limit,
      totalPages: Math.ceil(count / limit) || 1,
    },
  };
};

/**
 * Get count of unread (pending) reports (optionally scoped by category)
 */
exports.getUnreadCount = async (query = {}) => {
  const category = normalizeAdminCategory(query.category || query.target_type);
  const where = { status: 'pending' };

  if (category && category !== 'all') {
    if (category === 'car') {
      where[Op.or] = [{ target_type: 'car' }, { target_type: null }];
    } else if (category === 'commercial' || category === 'spare_part' || category === 'bicycle') {
      where.target_type = category;
    } else if (category === 'bike' || category === 'scooter') {
      where.target_type = 'bike';
      const scootyTypeIds = await getScooterTypeIds();
      const bikeScope = buildBikeCategoryScopeCondition(category, scootyTypeIds);
      if (bikeScope) {
        return await CarReport.count({
          where,
          include: [{ model: Bike, as: 'bike', where: bikeScope, required: true, attributes: [] }],
        });
      }
    }
  }

  return await CarReport.count({ where });
};

/**
 * Get single car report by ID (Admin only)
 */
exports.getReportById = async (reportId) => {
  const report = await CarReport.findByPk(reportId, {
    include: [
      carInclude,
      commercialInclude,
      bikeInclude,
      sparePartInclude,
      bicycleInclude,
      {
        model: User,
        as: 'dealer',
        attributes: ['id', 'full_name', 'phone', 'email', 'role', 'city'],
      },
      {
        model: User,
        as: 'reporter',
        attributes: ['id', 'full_name', 'phone', 'email'],
      },
    ],
  });

  if (!report) {
    throw new AppError('Car report not found.', 404);
  }

  return report;
};

/**
 * Update report status / admin notes (Admin only)
 */
exports.updateReportStatus = async (reportId, updateData) => {
  const report = await CarReport.findByPk(reportId);
  if (!report) {
    throw new AppError('Car report not found.', 404);
  }

  const updates = {};
  if (updateData.status) {
    updates.status = updateData.status;
    if (updateData.status === 'resolved' && !report.resolved_at) {
      updates.resolved_at = new Date();
    }
  }

  if (updateData.admin_notes !== undefined) {
    updates.admin_notes = updateData.admin_notes ? updateData.admin_notes.trim() : null;
  }

  await report.update(updates);

  return exports.getReportById(reportId);
};

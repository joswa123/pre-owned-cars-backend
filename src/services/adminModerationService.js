const {
  CommercialVehicle,
  CommercialVehicleImage,
  Car,
  CarImage,
  Bike,
  BikeImage,
  SparePart,
  SparePartImage,
  Bicycle,
  BicycleImage,
  User,
  Brand,
  CarType,
  Model,
  Variant,
  Notification,
} = require('../models');
const { Op } = require('sequelize');
const { AppError } = require('../utils/errorHandler');
const { transformCommercialVehicleImages } = require('./commercialVehicleService');
const { transformCarImages } = require('./carService');
const { transformBike } = require('./bikeService');
const { transformSparePart } = require('./sparePartService');
const { transformBicycle } = require('./bicycleService');
const { normalizeAdminCategory, getScooterTypeIds, buildBikeCategoryScopeCondition } = require('../utils/adminCategoryHelper');

/**
 * List pending moderation listings across vehicle types
 * Supports targetType / category: 'car' | 'commercial' | 'bike' | 'scooter' | 'all'
 */
exports.listPending = async ({ targetType = 'all', category = null, page = 1, limit = 20 } = {}) => {
  const parsedPage = Math.max(parseInt(page, 10) || 1, 1);
  const parsedLimit = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 100);
  const offset = (parsedPage - 1) * parsedLimit;

  const normalizedScope = normalizeAdminCategory(category || targetType) || 'all';
  let listings = [];
  let total = 0;

  if (normalizedScope === 'commercial') {
    const { count, rows } = await CommercialVehicle.findAndCountAll({
      where: {
        approved_at: null,
        status: { [Op.ne]: 'deleted' },
      },
      include: [
        { model: CommercialVehicleImage, as: 'images' },
        { model: User, as: 'seller', attributes: ['id', 'full_name', 'phone', 'email', 'role'] },
        { model: Brand, as: 'brand', attributes: ['id', 'name'] },
        { model: CarType, as: 'vehicleType', attributes: ['id', 'name'] },
      ],
      limit: parsedLimit,
      offset,
      order: [['created_at', 'DESC']],
    });

    total = count;
    listings = rows.map((v) => ({
      ...transformCommercialVehicleImages(v, null, { role: 'admin' }),
      category: 'commercial',
      target_type: 'commercial',
      target_id: v.id,
    }));
  } else if (normalizedScope === 'car') {
    const { count, rows } = await Car.findAndCountAll({
      where: {
        status: 'active',
      },
      include: [
        { model: CarImage, as: 'images' },
        { model: User, as: 'seller', attributes: ['id', 'full_name', 'phone', 'email', 'role'] },
        { model: Brand, as: 'brand', attributes: ['id', 'name'] },
        { model: Model, as: 'carModel', attributes: ['id', 'name'] },
      ],
      limit: parsedLimit,
      offset,
      order: [['created_at', 'DESC']],
    });

    total = count;
    listings = rows.map((c) => ({
      ...transformCarImages(c),
      category: 'car',
      target_type: 'car',
      target_id: c.id,
    }));
  } else if (normalizedScope === 'bike' || normalizedScope === 'scooter') {
    const scootyTypeIds = await getScooterTypeIds();
    const bikeScopeCond = buildBikeCategoryScopeCondition(normalizedScope, scootyTypeIds);
    const { count, rows } = await Bike.findAndCountAll({
      where: {
        approved_at: null,
        status: { [Op.ne]: 'deleted' },
        ...(bikeScopeCond || {}),
      },
      include: [
        { model: BikeImage, as: 'images' },
        { model: User, as: 'seller', attributes: ['id', 'full_name', 'phone', 'email', 'role'] },
        { model: Brand, as: 'brand', attributes: ['id', 'name'] },
        { model: Model, as: 'bikeModel', attributes: ['id', 'name'] },
      ],
      limit: parsedLimit,
      offset,
      order: [['created_at', 'DESC']],
    });

    total = count;
    listings = rows.map((b) => ({
      ...transformBike(b, { role: 'admin' }),
      category: normalizedScope,
      target_type: 'bike',
      target_id: b.id,
    }));
  } else if (normalizedScope === 'spare_part') {
    const { count, rows } = await SparePart.findAndCountAll({
      where: {
        approved_at: null,
        status: { [Op.ne]: 'deleted' },
      },
      include: [
        { model: SparePartImage, as: 'images' },
        { model: User, as: 'seller', attributes: ['id', 'full_name', 'phone', 'email', 'role'] },
        { model: CarType, as: 'vehicleType', attributes: ['id', 'name', 'slug'] },
      ],
      limit: parsedLimit,
      offset,
      order: [['created_at', 'DESC']],
    });

    total = count;
    listings = rows.map((sp) => ({
      ...transformSparePart(sp, { role: 'admin' }),
      category: 'spare_part',
      target_type: 'spare_part',
      target_id: sp.id,
    }));
  } else if (normalizedScope === 'bicycle') {
    const { count, rows } = await Bicycle.findAndCountAll({
      where: {
        approved_at: null,
        status: { [Op.ne]: 'deleted' },
      },
      include: [
        { model: BicycleImage, as: 'images' },
        { model: User, as: 'seller', attributes: ['id', 'full_name', 'phone', 'email', 'role'] },
        { model: Brand, as: 'brand', attributes: ['id', 'name', 'slug'] },
        { model: CarType, as: 'vehicleType', attributes: ['id', 'name', 'slug'] },
      ],
      limit: parsedLimit,
      offset,
      order: [['created_at', 'DESC']],
    });

    total = count;
    listings = rows.map((bc) => ({
      ...transformBicycle(bc, { role: 'admin' }),
      category: 'bicycle',
      target_type: 'bicycle',
      target_id: bc.id,
    }));
  } else {
    // Union / All: Query pending commercial vehicles, bikes, scooters, spare parts, and bicycles
    const scootyTypeIds = await getScooterTypeIds();
    const scootySet = new Set(scootyTypeIds);
    const [commercialResult, bikeResult, sparePartResult, bicycleResult] = await Promise.all([
      CommercialVehicle.findAndCountAll({
        where: {
          approved_at: null,
          status: { [Op.ne]: 'deleted' },
        },
        include: [
          { model: CommercialVehicleImage, as: 'images' },
          { model: User, as: 'seller', attributes: ['id', 'full_name', 'phone', 'email', 'role'] },
          { model: Brand, as: 'brand', attributes: ['id', 'name'] },
          { model: CarType, as: 'vehicleType', attributes: ['id', 'name'] },
        ],
        limit: parsedLimit,
        offset,
        order: [['created_at', 'DESC']],
      }),
      Bike.findAndCountAll({
        where: {
          approved_at: null,
          status: { [Op.ne]: 'deleted' },
        },
        include: [
          { model: BikeImage, as: 'images' },
          { model: User, as: 'seller', attributes: ['id', 'full_name', 'phone', 'email', 'role'] },
          { model: Brand, as: 'brand', attributes: ['id', 'name'] },
          { model: Model, as: 'bikeModel', attributes: ['id', 'name'] },
        ],
        limit: parsedLimit,
        offset,
        order: [['created_at', 'DESC']],
      }),
      SparePart.findAndCountAll({
        where: {
          approved_at: null,
          status: { [Op.ne]: 'deleted' },
        },
        include: [
          { model: SparePartImage, as: 'images' },
          { model: User, as: 'seller', attributes: ['id', 'full_name', 'phone', 'email', 'role'] },
          { model: CarType, as: 'vehicleType', attributes: ['id', 'name', 'slug'] },
        ],
        limit: parsedLimit,
        offset,
        order: [['created_at', 'DESC']],
      }),
      Bicycle.findAndCountAll({
        where: {
          approved_at: null,
          status: { [Op.ne]: 'deleted' },
        },
        include: [
          { model: BicycleImage, as: 'images' },
          { model: User, as: 'seller', attributes: ['id', 'full_name', 'phone', 'email', 'role'] },
          { model: Brand, as: 'brand', attributes: ['id', 'name', 'slug'] },
          { model: CarType, as: 'vehicleType', attributes: ['id', 'name', 'slug'] },
        ],
        limit: parsedLimit,
        offset,
        order: [['created_at', 'DESC']],
      }),
    ]);

    total = commercialResult.count + bikeResult.count + sparePartResult.count + bicycleResult.count;
    listings = [
      ...commercialResult.rows.map((v) => ({
        ...transformCommercialVehicleImages(v, null, { role: 'admin' }),
        category: 'commercial',
        target_type: 'commercial',
        target_id: v.id,
      })),
      ...bikeResult.rows.map((b) => ({
        ...transformBike(b, { role: 'admin' }),
        category: scootySet.has(b.vehicle_type_id) ? 'scooter' : 'bike',
        target_type: 'bike',
        target_id: b.id,
      })),
      ...sparePartResult.rows.map((sp) => ({
        ...transformSparePart(sp, { role: 'admin' }),
        category: 'spare_part',
        target_type: 'spare_part',
        target_id: sp.id,
      })),
      ...bicycleResult.rows.map((bc) => ({
        ...transformBicycle(bc, { role: 'admin' }),
        category: 'bicycle',
        target_type: 'bicycle',
        target_id: bc.id,
      })),
    ].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, parsedLimit);
  }

  return {
    total,
    page: parsedPage,
    limit: parsedLimit,
    totalPages: Math.ceil(total / parsedLimit) || 1,
    listings,
  };
};

/**
 * Approve a listing by ID
 */
exports.approveListing = async ({ targetType = null, targetId, adminId }) => {
  if (!targetId) throw new AppError('Listing targetId is required', 400);

  let detectedType = targetType;
  let vehicle = null;

  if (!detectedType || detectedType === 'commercial') {
    vehicle = await CommercialVehicle.findByPk(targetId);
    if (vehicle) detectedType = 'commercial';
  }

  if (!vehicle && (!detectedType || detectedType === 'bike')) {
    vehicle = await Bike.findByPk(targetId);
    if (vehicle) detectedType = 'bike';
  }

  if (!vehicle && (!detectedType || detectedType === 'spare_part')) {
    vehicle = await SparePart.findByPk(targetId);
    if (vehicle) detectedType = 'spare_part';
  }

  if (!vehicle && (!detectedType || detectedType === 'bicycle')) {
    vehicle = await Bicycle.findByPk(targetId);
    if (vehicle) detectedType = 'bicycle';
  }

  if (!vehicle && (!detectedType || detectedType === 'car')) {
    vehicle = await Car.findByPk(targetId);
    if (vehicle) detectedType = 'car';
  }

  if (!vehicle) {
    throw new AppError('Listing not found', 404);
  }

  if (detectedType === 'commercial' || detectedType === 'bike' || detectedType === 'spare_part' || detectedType === 'bicycle') {
    await vehicle.update({
      approved_at: new Date(),
      approved_by: adminId || null,
      rejection_reason: null,
      status: 'active',
    });

    const label = detectedType === 'bike'
      ? 'bike'
      : (detectedType === 'spare_part'
          ? 'spare part'
          : (detectedType === 'bicycle' ? 'bicycle' : 'commercial vehicle'));
    try {
      await Notification.create({
        user_id: vehicle.user_id,
        type: 'listing_approved',
        message: `Your ${label} listing has been approved by admin.`,
        target_type: detectedType,
        target_id: vehicle.id,
        car_id: null,
      });
    } catch (notifErr) {
      console.warn('Failed to send approval notification:', notifErr.message);
    }

    return {
      success: true,
      message: `${detectedType === 'bike' ? 'Bike' : (detectedType === 'spare_part' ? 'Spare part' : (detectedType === 'bicycle' ? 'Bicycle' : 'Commercial'))} listing approved successfully.`,
      listing: vehicle,
    };
  } else {
    await vehicle.update({ status: 'active' });

    try {
      await Notification.create({
        user_id: vehicle.user_id,
        type: 'listing_approved',
        message: 'Your car listing has been approved by admin.',
        target_type: 'car',
        target_id: vehicle.id,
        car_id: vehicle.id,
      });
    } catch (notifErr) {
      console.warn('Failed to send car approval notification:', notifErr.message);
    }

    return {
      success: true,
      message: 'Car listing approved successfully.',
      listing: vehicle,
    };
  }
};

/**
 * Reject a listing with reason
 */
exports.rejectListing = async ({ targetType = null, targetId, adminId, reason }) => {
  if (!targetId) throw new AppError('Listing targetId is required', 400);
  if (!reason || !String(reason).trim()) {
    throw new AppError('Rejection reason is required', 400);
  }

  let detectedType = targetType;
  let vehicle = null;

  if (!detectedType || detectedType === 'commercial') {
    vehicle = await CommercialVehicle.findByPk(targetId);
    if (vehicle) detectedType = 'commercial';
  }

  if (!vehicle && (!detectedType || detectedType === 'bike')) {
    vehicle = await Bike.findByPk(targetId);
    if (vehicle) detectedType = 'bike';
  }

  if (!vehicle && (!detectedType || detectedType === 'spare_part')) {
    vehicle = await SparePart.findByPk(targetId);
    if (vehicle) detectedType = 'spare_part';
  }

  if (!vehicle && (!detectedType || detectedType === 'bicycle')) {
    vehicle = await Bicycle.findByPk(targetId);
    if (vehicle) detectedType = 'bicycle';
  }

  if (!vehicle && (!detectedType || detectedType === 'car')) {
    vehicle = await Car.findByPk(targetId);
    if (vehicle) detectedType = 'car';
  }

  if (!vehicle) {
    throw new AppError('Listing not found', 404);
  }

  if (detectedType === 'commercial' || detectedType === 'bike' || detectedType === 'spare_part' || detectedType === 'bicycle') {
    await vehicle.update({
      status: 'deleted',
      deleted_at: new Date(),
      rejection_reason: String(reason).trim(),
      approved_at: null,
      approved_by: adminId || null,
    });

    const label = detectedType === 'bike'
      ? 'bike'
      : (detectedType === 'spare_part'
          ? 'spare part'
          : (detectedType === 'bicycle' ? 'bicycle' : 'commercial vehicle'));
    try {
      await Notification.create({
        user_id: vehicle.user_id,
        type: 'listing_rejected',
        message: `Your ${label} listing was rejected: ${String(reason).trim()}`,
        target_type: detectedType,
        target_id: vehicle.id,
        car_id: null,
      });
    } catch (notifErr) {
      console.warn('Failed to send rejection notification:', notifErr.message);
    }

    return {
      success: true,
      message: `${detectedType === 'bike' ? 'Bike' : (detectedType === 'spare_part' ? 'Spare part' : (detectedType === 'bicycle' ? 'Bicycle' : 'Commercial'))} listing rejected.`,
      listing: vehicle,
    };
  } else {
    await vehicle.update({
      status: 'deleted',
      deleted_at: new Date(),
    });

    try {
      await Notification.create({
        user_id: vehicle.user_id,
        type: 'listing_rejected',
        message: `Your car listing was rejected: ${String(reason).trim()}`,
        target_type: 'car',
        target_id: vehicle.id,
        car_id: vehicle.id,
      });
    } catch (notifErr) {
      console.warn('Failed to send car rejection notification:', notifErr.message);
    }

    return {
      success: true,
      message: 'Car listing rejected.',
      listing: vehicle,
    };
  }
};


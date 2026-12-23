const carService = require("../services/carService");
const { catchAsync } = require("../utils/errorHandler");
const { carQuerySchema } = require("../validations/carValidation");

/**
 * Create Car Listing
 */
exports.createCar = catchAsync(async (req, res) => {
  const userId = req.user.id;
  const carData = req.body;
  const files = req.files;

  const car = await carService.createCar(userId, carData, files);

  // Clear cache
  const { clearCache } = require('../middlewares/cacheMiddleware');
  clearCache('/api/v1/cars');

  res.status(200).json({
    status: "success",
    success: true,
    message: "Car listed successfully.",
    data: {
      car,
      ...car,
    },
  });
});

/**
 * Get Public Cars List with Filters
 */
exports.getCars = catchAsync(async (req, res) => {
  const cleanedQuery = {};
  for (const [key, value] of Object.entries(req.query)) {
    if (value === undefined || value === null) continue;
    if (typeof value === 'string' && value.trim() === '') continue;
    cleanedQuery[key] = value;
  }

  const { error } = carQuerySchema.validate(req.query, { allowUnknown: true });
  if (error) {
    return res.status(400).json({
      status: "error",
      success: false,
      message: error.details[0].message,
    });
  }

  const { page = 1, limit = 20, sortBy = "created_at", sortOrder = "DESC", ...rawFilters } = cleanedQuery;
  const userId = req.user?.id;
  const userRole = req.user?.role;

  const filters = { ...rawFilters };

  // Security check: Only admins can query public car feed by arbitrary user_id / seller_id
  if (userRole !== 'admin') {
    if (filters.user_id && filters.user_id !== 'me') {
      delete filters.user_id;
    }
    if (filters.userId && filters.userId !== 'me') {
      delete filters.userId;
    }
    if (filters.seller_id && filters.seller_id !== 'me') {
      delete filters.seller_id;
    }
    if (filters.sellerId && filters.sellerId !== 'me') {
      delete filters.sellerId;
    }
  }

  // Parse arrays
  const arrayFields = ['brands', 'brand_ids', 'brandIds', 'models', 'model_ids', 'modelIds', 'fuel_types', 'body_types', 'ownerships', 'transmissions', 'colors', 'variants', 'states', 'districts', 'cities'];
  arrayFields.forEach(field => {
    if (filters[field] && typeof filters[field] === 'string') {
      filters[field] = filters[field].split(',').map(item => item.trim()).filter(Boolean);
    }
  });

  // Parse booleans
  if (filters.include_expired !== undefined) {
    filters.include_expired = filters.include_expired === 'true' || filters.include_expired === true;
  }
  if (filters.has_wishlist !== undefined) {
    filters.has_wishlist = filters.has_wishlist === 'true' || filters.has_wishlist === true;
  }

  const result = await carService.getCars(filters, Number(page), Number(limit), sortBy, sortOrder, userId, userRole);
  res.status(200).json({ status: "success", data: result });
});

/**
 * Get Car By ID
 */
exports.getCarById = catchAsync(async (req, res) => {
  const { id } = req.params;
  const userId = req.user?.id;
  const car = await carService.getCarById(id, userId);

  res.status(200).json({
    status: "success",
    data: {
      ...car,
      car,
    },
  });
});

/**
 * Get Featured Cars
 */
exports.getFeaturedCars = catchAsync(async (req, res) => {
  const { limit = 10 } = req.query;
  const userId = req.user?.id;
  const cars = await carService.getFeaturedCars(Number(limit), userId);
  res.status(200).json({ status: "success", data: { cars } });
});

/**
 * Get Cars Posted by Current Logged-in User (with real-time metrics & cursor pagination)
 */
exports.getUserCars = catchAsync(async (req, res) => {
  const userId = req.user.id;
  const cleanedQuery = {};
  for (const [key, value] of Object.entries(req.query)) {
    if (value === undefined || value === null) continue;
    if (typeof value === 'string' && value.trim() === '') continue;
    cleanedQuery[key] = value;
  }

  const { error } = carQuerySchema.validate(cleanedQuery, { allowUnknown: true });
  if (error) {
    return res.status(400).json({
      status: "error",
      success: false,
      message: error.details[0].message,
    });
  }

  // Parse arrays
  const arrayFields = ['brands', 'brand_ids', 'brandIds', 'models', 'model_ids', 'modelIds', 'fuel_types', 'body_types', 'ownerships', 'transmissions', 'colors', 'variants', 'states', 'districts', 'cities'];
  arrayFields.forEach(field => {
    if (cleanedQuery[field] && typeof cleanedQuery[field] === 'string') {
      cleanedQuery[field] = cleanedQuery[field].split(',').map(item => item.trim()).filter(Boolean);
    }
  });

  // Parse booleans
  if (cleanedQuery.include_expired !== undefined) {
    cleanedQuery.include_expired = cleanedQuery.include_expired === 'true' || cleanedQuery.include_expired === true;
  }
  if (cleanedQuery.has_wishlist !== undefined) {
    cleanedQuery.has_wishlist = cleanedQuery.has_wishlist === 'true' || cleanedQuery.has_wishlist === true;
  }

  const result = await carService.getUserCars(userId, cleanedQuery);
  const cars = result.cars || result;
  const total = result.total ?? result.pagination?.total ?? (Array.isArray(cars) ? cars.length : 0);
  const totalPages = result.totalPages ?? result.pagination?.totalPages ?? 1;

  res.status(200).json({
    status: "success",
    data: { 
      cars,
      total,
      totalPages,
      page: result.pagination?.page || 1,
      limit: result.pagination?.limit || 50,
      pagination: result.pagination,
    },
  });
});

/**
 * Update Car Listing
 */
exports.updateCar = catchAsync(async (req, res) => {
  const { id } = req.params;
  const userId = req.user.id;
  const updateData = req.body;
  const files = req.files;

  const car = await carService.updateCar(id, userId, updateData, files, req.user.role);

  const { clearCache } = require('../middlewares/cacheMiddleware');
  clearCache('/api/v1/cars');

  res.status(200).json({
    status: "success",
    success: true,
    message: "Car updated successfully.",
    data: { car },
  });
});

/**
 * Delete Car Image
 */
exports.deleteCarImage = catchAsync(async (req, res) => {
  const { id, imageId } = req.params;
  const userId = req.user.id;
  const userRole = req.user.role;

  await carService.deleteCarImage(userId, id, imageId, userRole);

  const { clearCache } = require('../middlewares/cacheMiddleware');
  clearCache('/api/v1/cars');

  res.status(200).json({
    status: "success",
    message: "Image deleted successfully",
  });
});

/**
 * Upload Car Video
 */
exports.uploadCarVideo = catchAsync(async (req, res) => {
  const { id } = req.params;
  const userId = req.user.id;
  const file = req.file;

  const video_url = await carService.uploadCarVideo(id, userId, file);

  const { clearCache } = require('../middlewares/cacheMiddleware');
  clearCache('/api/v1/cars');

  res.status(200).json({
    status: "success",
    message: "Video uploaded successfully.",
    video_url
  });
});

/**
 * Mark Car as Sold
 */
exports.markCarAsSold = catchAsync(async (req, res) => {
  const { id } = req.params;
  const updatedCar = await carService.markCarAsSold(id, req.user.id, req.user.role);

  res.status(200).json({
    status: 'success',
    message: 'Car marked as sold successfully.',
    data: { car: updatedCar },
  });
});

/**
 * Delete Car Listing
 */
exports.deleteCar = catchAsync(async (req, res) => {
  const { id } = req.params;
  const userId = req.user.id;

  await carService.deleteCar(id, userId, req.user.role);

  const { clearCache } = require('../middlewares/cacheMiddleware');
  clearCache('/api/v1/cars');

  res.status(200).json({
    status: "success",
    message: "Car deleted successfully.",
  });
});

/**
 * Admin: Get All Cars
 */
exports.getAdminCars = catchAsync(async (req, res) => {
  const { page = 1, limit = 20, sortBy = "created_at", sortOrder = "DESC", ...filters } = req.query;
  const result = await carService.getAdminCars(filters, Number(page), Number(limit), sortBy, sortOrder);
  res.status(200).json({ status: "success", data: result });
});

/**
 * Admin Dashboard Stats
 */
exports.getAdminStats = catchAsync(async (req, res) => {
  const stats = await carService.getAdminStats();
  res.status(200).json({
    success: true,
    data: stats,
  });
});

/**
 * Admin: Update Car Status
 */
exports.updateCarStatus = catchAsync(async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  if (!status) {
    return res.status(400).json({ success: false, message: 'Status is required' });
  }

  const car = await carService.updateCarStatus(id, status, req.user.id);
  res.status(200).json({ success: true, message: `Car status updated successfully.`, data: { car } });
});

/**
 * Admin: Toggle Featured
 */
exports.toggleFeatured = catchAsync(async (req, res) => {
  const { id } = req.params;
  const { is_featured } = req.body;
  const car = await carService.toggleFeatured(id, is_featured);
  res.status(200).json({
    success: true,
    message: `Car featured status updated successfully.`,
    data: { car },
  });
});

/**
 * Get Board Type Stats
 */
exports.getBoardTypeStats = catchAsync(async (req, res) => {
  const stats = await carService.getBoardTypeStats();
  res.status(200).json({ status: 'success', data: stats });
});

/**
 * Record Car View (Legacy & Direct)
 */
exports.recordView = catchAsync(async (req, res) => {
  const { id } = req.params;
  const userId = req.user ? req.user.id : null;
  const ipAddress = req.ip || req.headers['x-forwarded-for'] || req.socket?.remoteAddress;
  
  await carService.recordView(id, userId, ipAddress);

  res.status(200).json({
    status: 'success',
    message: 'View recorded successfully.',
  });
});

/**
 * Direct Enquiry on Car (Call, WhatsApp, Message button click by registered user)
 * POST /api/v1/cars/:id/enquire
 */
exports.enquire = catchAsync(async (req, res) => {
  const { id: carId } = req.params;
  const userId = req.user.id;
  const leadService = require('../services/leadService');
  const source = req.body.source || (['call', 'whatsapp', 'message'].includes(req.body.type) ? req.body.type : 'message');

  const lead = await leadService.createLead(userId, {
    ...req.body,
    car_id: carId,
    target_id: carId,
    target_type: 'car',
    source,
  });

  res.status(201).json({
    status: 'success',
    message: `${source} enquiry recorded successfully.`,
    data: lead,
  });
});

/**
 * Record Customer Interaction (Deprecated alias for enquire)
 */
exports.recordInteraction = exports.enquire;

/**
 * Get Similar and Recommended Cars
 */
exports.getSimilarRecommended = catchAsync(async (req, res) => {
  const { carId, userId, limit = 4, page = 1 } = req.query;
  const currentUserId = userId || (req.user ? req.user.id : null);
  
  if (!carId) {
    return res.status(400).json({ status: 'fail', message: 'carId is required' });
  }

  const result = await carService.getSimilarRecommended(carId, currentUserId, Number(limit), Number(page));

  res.status(200).json({
    status: 'success',
    data: result
  });
});

/**
 * Get Car Brands with Active Car Counts (mirrors /bicycles/brands)
 */
exports.getCarBrands = catchAsync(async (req, res) => {
  const brands = await carService.getCarBrandsWithCounts(req.query || {});
  res.status(200).json({
    status: 'success',
    count: brands.length,
    data: brands,
  });
});

/**
 * Get Car Models for a Brand with Active Car Counts
 */
exports.getCarModelsByBrand = catchAsync(async (req, res) => {
  const result = await carService.getCarModelsByBrand(req.params.brandId, req.query || {});
  res.status(200).json({
    status: 'success',
    data: result.models,
    models: result.models,
    brand: result.brand,
  });
});

/**
 * Get Active Cars for a Specific Brand (mirrors /bicycles/brands/:brandId)
 */
exports.getCarsByBrand = catchAsync(async (req, res) => {
  const {
    page = 1,
    limit = 20,
    sortBy = 'created_at',
    sort_by,
    sortOrder = 'DESC',
    sort_order,
    ...filters
  } = req.query || {};

  const result = await carService.getCarsByBrand(
    req.params.brandId,
    filters,
    Number(page),
    Number(limit),
    sort_by || sortBy || 'created_at',
    sort_order || sortOrder || 'DESC',
    req.user?.id || null,
    req.user?.role || null
  );

  res.status(200).json({
    status: 'success',
    data: result,
  });
});
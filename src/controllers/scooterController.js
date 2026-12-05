const bikeService = require('../services/bikeService');
const { catchAsync, AppError } = require('../utils/errorHandler');
const { queryBikeSchema } = require('../validations/bikeValidation');

const SCOOTER_SCOPE = { categorySlug: 'scooty' };

exports.createScooter = catchAsync(async (req, res) => {
  const scooter = await bikeService.createBike(
    req.user.id,
    req.user.role,
    req.body,
    req.files,
    SCOOTER_SCOPE
  );
  res.status(201).json({
    status: 'success',
    success: true,
    message: 'Scooter listed successfully.',
    data: {
      scooter,
      bike: scooter,
      ...scooter,
    },
  });
});

exports.getScooters = catchAsync(async (req, res) => {
  const cleanedQuery = {};
  for (const [key, value] of Object.entries(req.query)) {
    if (value === undefined || value === null) continue;
    if (typeof value === 'string' && value.trim() === '') continue;
    cleanedQuery[key] = value;
  }

  const { error } = queryBikeSchema.validate(cleanedQuery, { allowUnknown: false });
  if (error) {
    return res.status(400).json({
      status: 'error',
      success: false,
      message: error.details[0].message,
    });
  }

  const {
    page = 1,
    limit = 20,
    sort_by,
    sortBy = 'created_at',
    sort_order,
    sortOrder = 'DESC',
    ...rawFilters
  } = cleanedQuery;

  const result = await bikeService.getBikes(
    { ...rawFilters, ...SCOOTER_SCOPE },
    Number(page),
    Number(limit),
    sort_by || sortBy,
    sort_order || sortOrder,
    req.user?.id || null,
    req.user?.role || null
  );

  res.status(200).json({
    status: 'success',
    data: {
      scooters: result.bikes,
      bikes: result.bikes,
      pagination: result.pagination,
    },
  });
});

exports.getScooterById = catchAsync(async (req, res) => {
  const scooter = await bikeService.getBikeById(req.params.id, req.user || null, SCOOTER_SCOPE);
  res.status(200).json({
    status: 'success',
    data: {
      ...scooter,
      scooter,
      bike: scooter,
    },
  });
});

exports.getUserScooters = catchAsync(async (req, res) => {
  const result = await bikeService.getSellerBikes(req.user.id, req.query, req.user, SCOOTER_SCOPE);
  res.status(200).json({
    status: 'success',
    data: {
      scooters: result.bikes,
      bikes: result.bikes,
      pagination: result.pagination,
    },
  });
});

exports.getSellerListings = catchAsync(async (req, res) => {
  let sellerId = req.params.sellerId || req.params.userId || req.query.sellerId || req.query.userId;
  if (sellerId === 'me') {
    if (!req.user?.id) throw new AppError('You are not logged in. Please log in.', 401);
    sellerId = req.user.id;
  }
  const result = await bikeService.getSellerBikes(sellerId, req.query, req.user || null, SCOOTER_SCOPE);
  res.status(200).json({
    status: 'success',
    data: {
      scooters: result.bikes,
      bikes: result.bikes,
      pagination: result.pagination,
    },
  });
});

exports.updateScooter = catchAsync(async (req, res) => {
  const scooter = await bikeService.updateBike(
    req.params.id,
    req.user.id,
    req.user.role,
    req.body,
    req.files,
    SCOOTER_SCOPE
  );
  res.status(200).json({
    status: 'success',
    message: 'Scooter updated successfully.',
    data: {
      scooter,
      bike: scooter,
      ...scooter,
    },
  });
});

exports.markAsSold = catchAsync(async (req, res) => {
  const scooter = await bikeService.markAsSold(req.params.id, req.user.id, req.user.role, SCOOTER_SCOPE);
  res.status(200).json({
    status: 'success',
    message: 'Scooter marked as sold.',
    data: { scooter, bike: scooter },
  });
});

exports.deleteScooter = catchAsync(async (req, res) => {
  const result = await bikeService.deleteBike(req.params.id, req.user.id, req.user.role, SCOOTER_SCOPE);
  res.status(200).json({
    status: 'success',
    ...result,
  });
});

exports.addImages = catchAsync(async (req, res) => {
  const images = await bikeService.addImages(
    req.params.id,
    req.user.id,
    req.user.role,
    req.files,
    req.body,
    SCOOTER_SCOPE
  );
  res.status(201).json({
    status: 'success',
    message: 'Images added successfully.',
    data: { images },
  });
});

exports.deleteImage = catchAsync(async (req, res) => {
  const result = await bikeService.deleteImage(
    req.params.id,
    req.params.imageId,
    req.user.id,
    req.user.role,
    SCOOTER_SCOPE
  );
  res.status(200).json({
    status: 'success',
    ...result,
  });
});

exports.setPrimaryImage = catchAsync(async (req, res) => {
  const result = await bikeService.setPrimaryImage(
    req.params.id,
    req.params.imageId,
    req.user.id,
    req.user.role,
    SCOOTER_SCOPE
  );
  res.status(200).json({
    status: 'success',
    ...result,
  });
});

exports.uploadVideo = catchAsync(async (req, res) => {
  const result = await bikeService.uploadVideo(
    req.params.id,
    req.user.id,
    req.user.role,
    req.file,
    SCOOTER_SCOPE
  );
  res.status(200).json({ status: 'success', data: result });
});

exports.uploadAudio = catchAsync(async (req, res) => {
  const result = await bikeService.uploadAudio(
    req.params.id,
    req.user.id,
    req.user.role,
    req.file,
    SCOOTER_SCOPE
  );
  res.status(200).json({ status: 'success', data: result });
});

exports.getSimilarRecommended = catchAsync(async (req, res) => {
  const bikeId = req.query.scooterId || req.query.bikeId || req.query.vehicleId || req.query.id || req.params.id || null;
  const limit = req.query.limit || 4;
  const result = await bikeService.getSimilarRecommended(bikeId, limit, req.user?.id || null, SCOOTER_SCOPE);
  res.status(200).json({ status: 'success', data: result });
});

exports.getSimilarScooters = catchAsync(async (req, res) => {
  const bikeId = req.params.id || req.query.scooterId || req.query.bikeId || req.query.id;
  const limit = req.query.limit || 4;
  const result = await bikeService.getSimilarBikes(bikeId, limit, req.user?.id || null, SCOOTER_SCOPE);
  res.status(200).json({ status: 'success', data: { scooters: result, bikes: result } });
});

exports.getRecommended = catchAsync(async (req, res) => {
  const bikeId = req.params.id || req.query.scooterId || req.query.bikeId || req.query.id || null;
  const limit = req.query.limit || 4;
  const result = await bikeService.getRecommendedBikes(bikeId, limit, req.user?.id || null, SCOOTER_SCOPE);
  res.status(200).json({ status: 'success', data: { scooters: result, bikes: result } });
});

exports.recordView = catchAsync(async (req, res) => {
  const result = await bikeService.recordView(req.params.id, req.user ? req.user.id : null, SCOOTER_SCOPE);
  res.status(200).json({ status: 'success', message: 'View recorded successfully.', data: result });
});

exports.enquire = catchAsync(async (req, res) => {
  // Verify the listing exists in Scooty scope before recording lead under target_type: 'bike'
  const scooter = await bikeService.getBikeById(req.params.id, req.user || null, SCOOTER_SCOPE);
  const leadService = require('../services/leadService');
  const source = req.body.source || (['call', 'whatsapp', 'message'].includes(req.body.type) ? req.body.type : 'message');
  const lead = await leadService.createLead(req.user.id, {
    ...req.body,
    target_id: scooter.id,
    target_type: 'bike',
    source,
  });
  res.status(201).json({
    status: 'success',
    message: `${source} enquiry recorded successfully.`,
    data: lead,
  });
});

exports.getScooterTypes = catchAsync(async (req, res) => {
  const types = await bikeService.getBikeVehicleTypesWithCounts({
    ...req.query,
    ...SCOOTER_SCOPE,
  });
  res.status(200).json({ status: 'success', data: types });
});

exports.getScooterBrands = catchAsync(async (req, res) => {
  const brands = await bikeService.getBikeBrandsWithCounts({
    ...req.query,
    ...SCOOTER_SCOPE,
    vehicle_type_id:
      req.params.vehicleTypeId ||
      req.params.typeId ||
      req.query.vehicle_type_id ||
      req.query.vehicleTypeId ||
      req.query.vehicle_type ||
      req.query.type_id ||
      req.query.type,
  });
  res.status(200).json({ status: 'success', data: brands });
});

exports.getScooterModels = catchAsync(async (req, res) => {
  const result = await bikeService.getBikeModelsByBrand(req.params.brandId, {
    ...req.query,
    ...SCOOTER_SCOPE,
  });
  res.status(200).json({
    status: 'success',
    data: result.models,
    brand: result.brand,
  });
});

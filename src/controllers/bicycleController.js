const bicycleService = require('../services/bicycleService');
const { catchAsync } = require('../utils/errorHandler');
const { queryBicycleSchema } = require('../validations/bicycleValidation');

exports.createBicycle = catchAsync(async (req, res) => {
  const bicycle = await bicycleService.createBicycle(req.user.id, req.user.role, req.body, req.files);
  res.status(201).json({
    status: 'success',
    success: true,
    message: 'Bicycle listed successfully.',
    data: {
      bicycle,
      ...bicycle,
    },
  });
});

exports.getBicycles = catchAsync(async (req, res) => {
  const cleanedQuery = {};
  for (const [key, value] of Object.entries(req.query)) {
    if (value === undefined || value === null) continue;
    if (typeof value === 'string' && value.trim() === '') continue;
    cleanedQuery[key] = value;
  }

  const { error } = queryBicycleSchema.validate(cleanedQuery, { allowUnknown: true });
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
    sortBy,
    sort_order,
    sortOrder,
    ...filters
  } = cleanedQuery;

  const userId = req.user?.id || null;
  const userRole = req.user?.role || null;

  if (userRole !== 'admin') {
    if (filters.user_id && filters.user_id !== 'me') delete filters.user_id;
    if (filters.seller_id && filters.seller_id !== 'me') delete filters.seller_id;
  }

  const result = await bicycleService.getBicycles(
    filters,
    Number(page),
    Number(limit),
    sort_by || sortBy || 'created_at',
    sort_order || sortOrder || 'DESC',
    userId,
    userRole
  );

  res.status(200).json({
    status: 'success',
    data: result,
  });
});

exports.getUserBicycles = catchAsync(async (req, res) => {
  const result = await bicycleService.getSellerBicycles(req.user.id, req.query, req.user);
  res.status(200).json({
    status: 'success',
    data: result,
  });
});

exports.getSellerListings = catchAsync(async (req, res) => {
  const sellerId = req.params.sellerId || req.params.userId;
  const result = await bicycleService.getSellerBicycles(sellerId, req.query, req.user || null);
  res.status(200).json({
    status: 'success',
    data: result,
  });
});

exports.getBicycleById = catchAsync(async (req, res) => {
  const bicycle = await bicycleService.getBicycleById(req.params.id, req.user || null);
  res.status(200).json({
    status: 'success',
    data: {
      bicycle,
      ...bicycle,
    },
  });
});

exports.updateBicycle = catchAsync(async (req, res) => {
  const updated = await bicycleService.updateBicycle(
    req.params.id,
    req.user.id,
    req.user.role,
    req.body,
    req.files
  );
  res.status(200).json({
    status: 'success',
    success: true,
    message: 'Bicycle listing updated successfully.',
    data: {
      bicycle: updated,
      ...updated,
    },
  });
});

exports.markAsSold = catchAsync(async (req, res) => {
  const updated = await bicycleService.markAsSold(req.params.id, req.user.id, req.user.role);
  res.status(200).json({
    status: 'success',
    message: 'Bicycle marked as sold.',
    data: {
      bicycle: updated,
      ...updated,
    },
  });
});

exports.deleteBicycle = catchAsync(async (req, res) => {
  const result = await bicycleService.deleteBicycle(req.params.id, req.user.id, req.user.role);
  res.status(200).json({
    status: 'success',
    ...result,
  });
});

exports.addImages = catchAsync(async (req, res) => {
  const created = await bicycleService.addImages(req.params.id, req.user.id, req.user.role, req.files, req.body);
  res.status(200).json({
    status: 'success',
    message: `${created.length} image(s) added successfully.`,
    data: { images: created },
  });
});

exports.deleteImage = catchAsync(async (req, res) => {
  const result = await bicycleService.deleteImage(req.params.id, req.params.imageId, req.user.id, req.user.role);
  res.status(200).json({ status: 'success', ...result });
});

exports.setPrimaryImage = catchAsync(async (req, res) => {
  const result = await bicycleService.setPrimaryImage(req.params.id, req.params.imageId, req.user.id, req.user.role);
  res.status(200).json({ status: 'success', ...result });
});

exports.uploadVideo = catchAsync(async (req, res) => {
  const result = await bicycleService.uploadVideo(req.params.id, req.user.id, req.user.role, req.file);
  res.status(200).json({ status: 'success', data: result });
});

exports.uploadAudio = catchAsync(async (req, res) => {
  const result = await bicycleService.uploadAudio(req.params.id, req.user.id, req.user.role, req.file);
  res.status(200).json({ status: 'success', data: result });
});

exports.deleteVideo = catchAsync(async (req, res) => {
  const result = await bicycleService.deleteVideo(req.params.id, req.user.id, req.user.role);
  res.status(200).json({ status: 'success', data: result });
});

exports.deleteAudio = catchAsync(async (req, res) => {
  const result = await bicycleService.deleteAudio(req.params.id, req.user.id, req.user.role);
  res.status(200).json({ status: 'success', data: result });
});

exports.getSimilarRecommended = catchAsync(async (req, res) => {
  const id = req.query.bicycleId || req.query.id || req.params.id || null;
  const limit = req.query.limit || 4;
  const result = await bicycleService.getSimilarRecommended(id, limit, req.user?.id || null);
  res.status(200).json({ status: 'success', data: result });
});

exports.getSimilarBicycles = catchAsync(async (req, res) => {
  const id = req.params.id || req.query.bicycleId || req.query.id;
  const limit = req.query.limit || 4;
  const result = await bicycleService.getSimilarBicycles(id, limit, req.user?.id || null);
  res.status(200).json({ status: 'success', data: { bicycles: result, vehicles: result } });
});

exports.getRecommended = catchAsync(async (req, res) => {
  const id = req.params.id || req.query.bicycleId || req.query.id || null;
  const limit = req.query.limit || 4;
  const result = await bicycleService.getRecommendedBicycles(id, limit, req.user?.id || null);
  res.status(200).json({ status: 'success', data: { bicycles: result, vehicles: result } });
});

exports.recordView = catchAsync(async (req, res) => {
  const result = await bicycleService.recordView(req.params.id, req.user ? req.user.id : null);
  res.status(200).json({ status: 'success', message: 'View recorded successfully.', data: result });
});

exports.enquire = catchAsync(async (req, res) => {
  const bicycle = await bicycleService.getBicycleById(req.params.id, req.user || null);
  const leadService = require('../services/leadService');
  const source = req.body.source || (['call', 'whatsapp', 'message'].includes(req.body.type) ? req.body.type : 'message');
  const lead = await leadService.createLead(req.user.id, {
    ...req.body,
    target_id: bicycle.id,
    target_type: 'bicycle',
    source,
  });
  res.status(201).json({
    status: 'success',
    message: `${source} enquiry recorded successfully.`,
    data: lead,
  });
});

exports.getBicycleBrands = catchAsync(async (req, res) => {
  const brands = await bicycleService.getBicycleBrandsWithCounts({
    ...req.query,
    vehicle_type_id: req.params.vehicleTypeId || req.params.typeId || req.query.vehicle_type_id || req.query.vehicleTypeId || req.query.type_id,
  });
  res.status(200).json({ status: 'success', count: brands.length, data: brands });
});

exports.getBicyclesByBrand = catchAsync(async (req, res) => {
  const {
    page = 1,
    limit = 20,
    sort_by,
    sortBy,
    sort_order,
    sortOrder,
    ...filters
  } = req.query || {};

  const result = await bicycleService.getBicyclesByBrand(
    req.params.brandId,
    filters,
    Number(page),
    Number(limit),
    sort_by || sortBy || 'created_at',
    sort_order || sortOrder || 'DESC',
    req.user?.id || null,
    req.user?.role || null
  );

  res.status(200).json({ status: 'success', data: result });
});

exports.getBicycleTypes = catchAsync(async (req, res) => {
  const types = await bicycleService.getBicycleTypesWithCounts(req.query);
  res.status(200).json({ status: 'success', data: types });
});

exports.getBicycleFilters = catchAsync(async (req, res) => {
  const filters = await bicycleService.getBicycleFiltersMetadata(req.query);
  res.status(200).json({ status: 'success', data: filters });
});

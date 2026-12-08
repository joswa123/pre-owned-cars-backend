const sparePartService = require('../services/sparePartService');
const { catchAsync, AppError } = require('../utils/errorHandler');
const { querySparePartSchema } = require('../validations/sparePartValidation');

exports.createSparePart = catchAsync(async (req, res) => {
  const sparePart = await sparePartService.createSparePart(req.user.id, req.user.role, req.body, req.files);
  res.status(201).json({
    status: 'success',
    success: true,
    message: 'Spare part listed successfully.',
    data: {
      spare_part: sparePart,
      sparePart,
      ...sparePart,
    },
  });
});

exports.getSpareParts = catchAsync(async (req, res) => {
  const cleanedQuery = {};
  for (const [key, value] of Object.entries(req.query)) {
    if (value === undefined || value === null) continue;
    if (typeof value === 'string' && value.trim() === '') continue;
    cleanedQuery[key] = value;
  }

  const { error } = querySparePartSchema.validate(cleanedQuery, { allowUnknown: false });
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

  const result = await sparePartService.getSpareParts(
    rawFilters,
    Number(page),
    Number(limit),
    sort_by || sortBy,
    sort_order || sortOrder,
    req.user?.id || null,
    req.user?.role || null
  );

  res.status(200).json({
    status: 'success',
    data: result,
  });
});

exports.getSparePartById = catchAsync(async (req, res) => {
  const sparePart = await sparePartService.getSparePartById(req.params.id, req.user || null);
  res.status(200).json({
    status: 'success',
    data: {
      ...sparePart,
      spare_part: sparePart,
      sparePart,
    },
  });
});

exports.getUserSpareParts = catchAsync(async (req, res) => {
  const result = await sparePartService.getSellerSpareParts(req.user.id, req.query, req.user);
  res.status(200).json({
    status: 'success',
    data: result,
  });
});

exports.getSellerListings = catchAsync(async (req, res) => {
  let sellerId = req.params.sellerId || req.params.userId || req.query.sellerId || req.query.userId;
  if (sellerId === 'me') {
    if (!req.user?.id) throw new AppError('You are not logged in. Please log in.', 401);
    sellerId = req.user.id;
  }
  const result = await sparePartService.getSellerSpareParts(sellerId, req.query, req.user || null);
  res.status(200).json({
    status: 'success',
    data: result,
  });
});

exports.updateSparePart = catchAsync(async (req, res) => {
  const sparePart = await sparePartService.updateSparePart(
    req.params.id,
    req.user.id,
    req.user.role,
    req.body,
    req.files
  );
  res.status(200).json({
    status: 'success',
    message: 'Spare part updated successfully.',
    data: {
      spare_part: sparePart,
      sparePart,
      ...sparePart,
    },
  });
});

exports.markAsSold = catchAsync(async (req, res) => {
  const sparePart = await sparePartService.markAsSold(req.params.id, req.user.id, req.user.role);
  res.status(200).json({
    status: 'success',
    message: 'Spare part marked as sold.',
    data: { spare_part: sparePart, sparePart },
  });
});

exports.deleteSparePart = catchAsync(async (req, res) => {
  const result = await sparePartService.deleteSparePart(req.params.id, req.user.id, req.user.role);
  res.status(200).json({
    status: 'success',
    ...result,
  });
});

exports.addImages = catchAsync(async (req, res) => {
  const images = await sparePartService.addImages(req.params.id, req.user.id, req.user.role, req.files, req.body);
  res.status(201).json({
    status: 'success',
    message: 'Images added successfully.',
    data: { images },
  });
});

exports.deleteImage = catchAsync(async (req, res) => {
  const result = await sparePartService.deleteImage(req.params.id, req.params.imageId, req.user.id, req.user.role);
  res.status(200).json({ status: 'success', ...result });
});

exports.setPrimaryImage = catchAsync(async (req, res) => {
  const result = await sparePartService.setPrimaryImage(req.params.id, req.params.imageId, req.user.id, req.user.role);
  res.status(200).json({ status: 'success', ...result });
});

exports.uploadVideo = catchAsync(async (req, res) => {
  const result = await sparePartService.uploadVideo(req.params.id, req.user.id, req.user.role, req.file);
  res.status(200).json({ status: 'success', data: result });
});

exports.uploadAudio = catchAsync(async (req, res) => {
  const result = await sparePartService.uploadAudio(req.params.id, req.user.id, req.user.role, req.file);
  res.status(200).json({ status: 'success', data: result });
});

exports.deleteVideo = catchAsync(async (req, res) => {
  const result = await sparePartService.deleteVideo(req.params.id, req.user.id, req.user.role);
  res.status(200).json({ status: 'success', data: result });
});

exports.deleteAudio = catchAsync(async (req, res) => {
  const result = await sparePartService.deleteAudio(req.params.id, req.user.id, req.user.role);
  res.status(200).json({ status: 'success', data: result });
});

exports.getSimilarRecommended = catchAsync(async (req, res) => {
  const id = req.query.sparePartId || req.query.id || req.params.id || null;
  const limit = req.query.limit || 4;
  const result = await sparePartService.getSimilarRecommended(id, limit, req.user?.id || null);
  res.status(200).json({ status: 'success', data: result });
});

exports.getSimilarSpareParts = catchAsync(async (req, res) => {
  const id = req.params.id || req.query.sparePartId || req.query.id;
  const limit = req.query.limit || 4;
  const result = await sparePartService.getSimilarSpareParts(id, limit, req.user?.id || null);
  res.status(200).json({ status: 'success', data: { spare_parts: result, spareParts: result } });
});

exports.getRecommended = catchAsync(async (req, res) => {
  const id = req.params.id || req.query.sparePartId || req.query.id || null;
  const limit = req.query.limit || 4;
  const result = await sparePartService.getRecommendedSpareParts(id, limit, req.user?.id || null);
  res.status(200).json({ status: 'success', data: { spare_parts: result, spareParts: result } });
});

exports.recordView = catchAsync(async (req, res) => {
  const result = await sparePartService.recordView(req.params.id, req.user ? req.user.id : null);
  res.status(200).json({ status: 'success', message: 'View recorded successfully.', data: result });
});

exports.enquire = catchAsync(async (req, res) => {
  const part = await sparePartService.getSparePartById(req.params.id, req.user || null);
  const leadService = require('../services/leadService');
  const source = req.body.source || (['call', 'whatsapp', 'message'].includes(req.body.type) ? req.body.type : 'message');
  const lead = await leadService.createLead(req.user.id, {
    ...req.body,
    target_id: part.id,
    target_type: 'spare_part',
    source,
  });
  res.status(201).json({
    status: 'success',
    message: `${source} enquiry recorded successfully.`,
    data: lead,
  });
});

exports.getSparePartTypes = catchAsync(async (req, res) => {
  const types = await sparePartService.getSparePartTypesWithCounts(req.query);
  res.status(200).json({ status: 'success', data: types });
});

exports.getSparePartCategories = catchAsync(async (req, res) => {
  const categories = await sparePartService.getSparePartCategoriesWithCounts(req.query);
  res.status(200).json({ status: 'success', data: categories });
});

exports.getSparePartFilters = catchAsync(async (req, res) => {
  const filters = await sparePartService.getSparePartFiltersMetadata(req.query);
  res.status(200).json({ status: 'success', data: filters });
});

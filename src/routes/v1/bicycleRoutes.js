const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const bicycleController = require('../../controllers/bicycleController');
const { protect, optionalAuth } = require('../../middlewares/auth');
const { bicycleMediaUpload, uploadVideo, uploadAudio } = require('../../middlewares/upload');
const validate = require('../../middlewares/validate');
const {
  createBicycleSchema,
  updateBicycleSchema,
} = require('../../validations/bicycleValidation');

const validateBicycleImages = (req, res, next) => {
  const hasPrimaryFile = req.files && req.files.primary_image && req.files.primary_image.length > 0;
  const hasSecondaryFiles =
    (req.files && req.files.secondary_images && req.files.secondary_images.length > 0) ||
    (req.files && req.files.images && req.files.images.length > 0);
  const hasBodyImage =
    req.body &&
    (req.body.primary_image ||
      (Array.isArray(req.body.secondary_images) && req.body.secondary_images.length > 0) ||
      (Array.isArray(req.body.images) && req.body.images.length > 0));

  if (!hasPrimaryFile && !hasSecondaryFiles && !hasBodyImage) {
    return res.status(400).json({ success: false, message: 'At least one image is required.' });
  }

  const isInvalidUrl = (url) =>
    typeof url === 'string' && url.trim() !== '' && !url.startsWith('https://res.cloudinary.com/');

  if (isInvalidUrl(req.body?.primary_image)) {
    return res.status(400).json({
      success: false,
      message: 'Invalid primary image URL. All image URLs must start with https://res.cloudinary.com/',
    });
  }

  next();
};

// ─── Create Bicycle Listing ─────────────────────────────────────
router.post(
  '/',
  protect,
  (req, res, next) => {
    req.bicycleId = req.body?.bicycle_id || crypto.randomUUID();
    next();
  },
  bicycleMediaUpload,
  validateBicycleImages,
  validate(createBicycleSchema),
  bicycleController.createBicycle
);

// ─── Public Bicycles List ───────────────────────────────────────
router.get('/', optionalAuth, bicycleController.getBicycles);

// ─── Bicycle Catalog: Brands, Types & Filters (BEFORE /:id) ──────
router.get('/brands', bicycleController.getBicycleBrands);
router.get('/brands/:brandId/list', optionalAuth, bicycleController.getBicyclesByBrand);
router.get('/brands/:brandId/bicycles', optionalAuth, bicycleController.getBicyclesByBrand);
router.get('/brands/:brandId/cycles', optionalAuth, bicycleController.getBicyclesByBrand);
router.get('/brands/:brandId', optionalAuth, bicycleController.getBicyclesByBrand);
router.get('/vehicle-types/:vehicleTypeId/brands', bicycleController.getBicycleBrands);
router.get('/types/:typeId/brands', bicycleController.getBicycleBrands);
router.get('/types', bicycleController.getBicycleTypes);
router.get('/vehicle-types', bicycleController.getBicycleTypes);
router.get('/filters', bicycleController.getBicycleFilters);

// ─── Current Seller's Bicycles (BEFORE /:id) ─────────────────────
router.get('/me', protect, bicycleController.getUserBicycles);

// ─── Similar & Recommended (BEFORE /:id) ────────────────────────
router.get('/similar-recommended', optionalAuth, bicycleController.getSimilarRecommended);
router.get('/recommended', optionalAuth, bicycleController.getRecommended);

// ─── Public Seller Bicycle Listings (BEFORE /:id) ───────────────
router.get('/seller/:sellerId', optionalAuth, bicycleController.getSellerListings);
router.get('/user/:userId', optionalAuth, bicycleController.getSellerListings);

// ─── Single Bicycle Sub-resources & Detail ──────────────────────
router.get('/:id/similar-recommended', optionalAuth, bicycleController.getSimilarRecommended);
router.get('/:id/similar', optionalAuth, bicycleController.getSimilarBicycles);
router.get('/:id/recommended', optionalAuth, bicycleController.getRecommended);

router.get('/:id', optionalAuth, bicycleController.getBicycleById);

// ─── Record View & Direct Enquiries ────────────────────────────
router.get('/:id/view', optionalAuth, bicycleController.recordView);
router.post('/:id/view', optionalAuth, bicycleController.recordView);
router.post('/:id/enquire', protect, bicycleController.enquire);
router.post('/:id/interact', protect, bicycleController.enquire);

// ─── Update Bicycle Listing ─────────────────────────────────────
router.patch(
  '/:id',
  protect,
  (req, res, next) => {
    req.bicycleId = req.params.id;
    next();
  },
  bicycleMediaUpload,
  validate(updateBicycleSchema),
  bicycleController.updateBicycle
);

router.put(
  '/:id',
  protect,
  (req, res, next) => {
    req.bicycleId = req.params.id;
    next();
  },
  bicycleMediaUpload,
  validate(updateBicycleSchema),
  bicycleController.updateBicycle
);

// ─── Mark Sold / Delete ─────────────────────────────────────────
router.patch('/:id/sell', protect, bicycleController.markAsSold);
router.delete('/:id', protect, bicycleController.deleteBicycle);

// ─── Image Sub-resources ────────────────────────────────────────
router.post(
  '/:id/images',
  protect,
  (req, res, next) => {
    req.bicycleId = req.params.id;
    next();
  },
  bicycleMediaUpload,
  bicycleController.addImages
);

router.delete('/:id/images/:imageId', protect, bicycleController.deleteImage);
router.patch('/:id/images/:imageId/primary', protect, bicycleController.setPrimaryImage);

// ─── Video & Audio Sub-resources ────────────────────────────────
router.post(
  '/:id/video',
  protect,
  (req, res, next) => {
    req.bicycleId = req.params.id;
    next();
  },
  uploadVideo,
  bicycleController.uploadVideo
);

router.delete('/:id/video', protect, bicycleController.deleteVideo);

router.post(
  '/:id/audio',
  protect,
  (req, res, next) => {
    req.bicycleId = req.params.id;
    next();
  },
  uploadAudio,
  bicycleController.uploadAudio
);

router.delete('/:id/audio', protect, bicycleController.deleteAudio);

module.exports = router;

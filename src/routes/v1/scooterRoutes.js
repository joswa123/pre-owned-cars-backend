const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const scooterController = require('../../controllers/scooterController');
const { protect, optionalAuth } = require('../../middlewares/auth');
const { bikeMediaUpload, uploadVideo, uploadAudio } = require('../../middlewares/upload');
const validate = require('../../middlewares/validate');
const {
  createBikeSchema,
  updateBikeSchema,
} = require('../../validations/bikeValidation');

/**
 * Pre-validation middleware for scooter images:
 * Ensures at least one valid image is provided via file or body URL.
 */
const validateScooterImages = (req, res, next) => {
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
    return res.status(400).json({ success: false, message: 'Primary image is required.' });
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

// ─── Create Scooter Listing ─────────────────────────────────────
router.post(
  '/',
  protect,
  (req, res, next) => {
    req.bikeId = req.body?.scooter_id || req.body?.bike_id || crypto.randomUUID();
    next();
  },
  bikeMediaUpload,
  validateScooterImages,
  validate(createBikeSchema),
  scooterController.createScooter
);

// ─── Public Scooter Listings List ───────────────────────────────
router.get('/', optionalAuth, scooterController.getScooters);

// ─── Scooter Catalog: Types, Brands, & Models (BEFORE /:id) ─────
router.get('/vehicle-types', scooterController.getScooterTypes);
router.get('/types', scooterController.getScooterTypes);
router.get('/brands', scooterController.getScooterBrands);
router.get('/vehicle-types/:vehicleTypeId/brands', scooterController.getScooterBrands);
router.get('/types/:typeId/brands', scooterController.getScooterBrands);
router.get('/brands/:brandId/models', scooterController.getScooterModels);

// ─── Current Seller's Scooters (BEFORE /:id) ─────────────────────
router.get('/me', protect, scooterController.getUserScooters);

// ─── Similar & Recommended Scooters (BEFORE /:id) ────────────────
router.get('/similar-recommended', optionalAuth, scooterController.getSimilarRecommended);
router.get('/recommended', optionalAuth, scooterController.getRecommended);

// ─── Public Seller Scooter Listings (BEFORE /:id) ────────────────
router.get('/seller/:sellerId', optionalAuth, scooterController.getSellerListings);
router.get('/user/:userId', optionalAuth, scooterController.getSellerListings);

// ─── Single Scooter Sub-resources & Detail ──────────────────────
router.get('/:id/similar-recommended', optionalAuth, scooterController.getSimilarRecommended);
router.get('/:id/similar', optionalAuth, scooterController.getSimilarScooters);
router.get('/:id/recommended', optionalAuth, scooterController.getRecommended);

router.get('/:id', optionalAuth, scooterController.getScooterById);

// ─── Views & Direct Enquiries ───────────────────────────────────
router.get('/:id/view', optionalAuth, scooterController.recordView);
router.post('/:id/view', optionalAuth, scooterController.recordView);
router.post('/:id/enquire', protect, scooterController.enquire);
router.post('/:id/interact', protect, scooterController.enquire);

// ─── Update Scooter Listing ─────────────────────────────────────
router.patch(
  '/:id',
  protect,
  (req, res, next) => {
    req.bikeId = req.params.id;
    next();
  },
  bikeMediaUpload,
  validate(updateBikeSchema),
  scooterController.updateScooter
);

router.put(
  '/:id',
  protect,
  (req, res, next) => {
    req.bikeId = req.params.id;
    next();
  },
  bikeMediaUpload,
  validate(updateBikeSchema),
  scooterController.updateScooter
);

// ─── Mark Scooter as Sold / Delete ──────────────────────────────
router.patch('/:id/sell', protect, scooterController.markAsSold);
router.delete('/:id', protect, scooterController.deleteScooter);

// ─── Image Sub-resources (up to 12 photos) ──────────────────────
router.post(
  '/:id/images',
  protect,
  (req, res, next) => {
    req.bikeId = req.params.id;
    next();
  },
  bikeMediaUpload,
  scooterController.addImages
);

router.delete('/:id/images/:imageId', protect, scooterController.deleteImage);
router.patch('/:id/images/:imageId/primary', protect, scooterController.setPrimaryImage);

// ─── Video & Audio Sub-resources ────────────────────────────────
router.post(
  '/:id/video',
  protect,
  (req, res, next) => {
    req.bikeId = req.params.id;
    next();
  },
  uploadVideo,
  scooterController.uploadVideo
);

router.post(
  '/:id/audio',
  protect,
  (req, res, next) => {
    req.bikeId = req.params.id;
    next();
  },
  uploadAudio,
  scooterController.uploadAudio
);

module.exports = router;

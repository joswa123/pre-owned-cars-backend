const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const sparePartController = require('../../controllers/sparePartController');
const { protect, optionalAuth } = require('../../middlewares/auth');
const { sparePartMediaUpload, uploadVideo, uploadAudio } = require('../../middlewares/upload');
const validate = require('../../middlewares/validate');
const {
  createSparePartSchema,
  updateSparePartSchema,
} = require('../../validations/sparePartValidation');

const validateSparePartImages = (req, res, next) => {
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

// ─── Create Spare Part Listing ──────────────────────────────────
router.post(
  '/',
  protect,
  (req, res, next) => {
    req.sparePartId = req.body?.spare_part_id || crypto.randomUUID();
    next();
  },
  sparePartMediaUpload,
  validateSparePartImages,
  validate(createSparePartSchema),
  sparePartController.createSparePart
);

// ─── Public Spare Parts Listings List ───────────────────────────
router.get('/', optionalAuth, sparePartController.getSpareParts);

// ─── Spare Part Catalog: Types, Categories & Filters (BEFORE /:id)
router.get('/types', sparePartController.getSparePartTypes);
router.get('/part-types', sparePartController.getSparePartTypes);
router.get('/vehicle-types', sparePartController.getSparePartTypes);
router.get('/categories', sparePartController.getSparePartCategories);
router.get('/filters', sparePartController.getSparePartFilters);

// ─── Current Seller's Spare Parts (BEFORE /:id) ─────────────────
router.get('/me', protect, sparePartController.getUserSpareParts);

// ─── Similar & Recommended (BEFORE /:id) ────────────────────────
router.get('/similar-recommended', optionalAuth, sparePartController.getSimilarRecommended);
router.get('/recommended', optionalAuth, sparePartController.getRecommended);

// ─── Public Seller Spare Part Listings (BEFORE /:id) ────────────
router.get('/seller/:sellerId', optionalAuth, sparePartController.getSellerListings);
router.get('/user/:userId', optionalAuth, sparePartController.getSellerListings);

// ─── Single Spare Part Sub-resources & Detail ───────────────────
router.get('/:id/similar-recommended', optionalAuth, sparePartController.getSimilarRecommended);
router.get('/:id/similar', optionalAuth, sparePartController.getSimilarSpareParts);
router.get('/:id/recommended', optionalAuth, sparePartController.getRecommended);

router.get('/:id', optionalAuth, sparePartController.getSparePartById);

// ─── Views & Direct Enquiries ───────────────────────────────────
router.get('/:id/view', optionalAuth, sparePartController.recordView);
router.post('/:id/view', optionalAuth, sparePartController.recordView);
router.post('/:id/enquire', protect, sparePartController.enquire);
router.post('/:id/interact', protect, sparePartController.enquire);

// ─── Update Spare Part Listing ──────────────────────────────────
router.patch(
  '/:id',
  protect,
  (req, res, next) => {
    req.sparePartId = req.params.id;
    next();
  },
  sparePartMediaUpload,
  validate(updateSparePartSchema),
  sparePartController.updateSparePart
);

router.put(
  '/:id',
  protect,
  (req, res, next) => {
    req.sparePartId = req.params.id;
    next();
  },
  sparePartMediaUpload,
  validate(updateSparePartSchema),
  sparePartController.updateSparePart
);

// ─── Mark Sold / Delete ─────────────────────────────────────────
router.patch('/:id/sell', protect, sparePartController.markAsSold);
router.delete('/:id', protect, sparePartController.deleteSparePart);

// ─── Image Sub-resources ────────────────────────────────────────
router.post(
  '/:id/images',
  protect,
  (req, res, next) => {
    req.sparePartId = req.params.id;
    next();
  },
  sparePartMediaUpload,
  sparePartController.addImages
);

router.delete('/:id/images/:imageId', protect, sparePartController.deleteImage);
router.patch('/:id/images/:imageId/primary', protect, sparePartController.setPrimaryImage);

// ─── Video & Audio Sub-resources ────────────────────────────────
router.post(
  '/:id/video',
  protect,
  (req, res, next) => {
    req.sparePartId = req.params.id;
    next();
  },
  uploadVideo,
  sparePartController.uploadVideo
);

router.delete('/:id/video', protect, sparePartController.deleteVideo);

router.post(
  '/:id/audio',
  protect,
  (req, res, next) => {
    req.sparePartId = req.params.id;
    next();
  },
  uploadAudio,
  sparePartController.uploadAudio
);

router.delete('/:id/audio', protect, sparePartController.deleteAudio);

module.exports = router;

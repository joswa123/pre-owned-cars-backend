const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const { protect, adminOnly } = require('../../middlewares/auth');
const adminController = require('../../controllers/adminController');
const requirementController = require('../../controllers/requirementController');
const carController = require('../../controllers/carController');
const commercialVehicleController = require('../../controllers/commercialVehicleController');
const bikeController = require('../../controllers/bikeController');
const scooterController = require('../../controllers/scooterController');
const sparePartController = require('../../controllers/sparePartController');
const bicycleController = require('../../controllers/bicycleController');
const carReportController = require('../../controllers/carReportController');
const reportReasonController = require('../../controllers/reportReasonController');
const validate = require('../../middlewares/validate');
const {
  carMediaUpload,
  commercialMediaUpload,
  bikeMediaUpload,
  sparePartMediaUpload,
  bicycleMediaUpload,
} = require('../../middlewares/upload');
const { createCarSchema, updateCarSchema } = require('../../validations/carValidation');
const {
  createCommercialVehicleSchema,
  updateCommercialVehicleSchema,
} = require('../../validations/commercialValidation');
const { createBikeSchema, updateBikeSchema } = require('../../validations/bikeValidation');
const { createSparePartSchema, updateSparePartSchema } = require('../../validations/sparePartValidation');
const { createBicycleSchema, updateBicycleSchema } = require('../../validations/bicycleValidation');
const { updateCarReportStatusSchema } = require('../../validations/carReportValidation');
const {
  createReportReasonSchema,
  updateReportReasonSchema,
  queryReportReasonSchema,
} = require('../../validations/reportReasonValidation');

// All routes require authentication and admin role
router.use(protect, adminOnly);

// Helper to inject forced category filter cleanly onto category-specific routes
// Note: Express 5 exposes req.query as a read-only getter, so store on req.adminCategory
const withCategoryParam = (category) => (req, res, next) => {
  req.adminCategory = category;
  next();
};

const withBikeScope = (req, res, next) => {
  req.bikeScope = { categorySlug: 'bike' };
  next();
};

const CATEGORY_SEGMENTS = [
  { segment: 'cars', category: 'car' },
  { segment: 'car', category: 'car' },
  { segment: 'commercial', category: 'commercial' },
  { segment: 'commercials', category: 'commercial' },
  { segment: 'bikes', category: 'bike' },
  { segment: 'bike', category: 'bike' },
  { segment: 'scooters', category: 'scooter' },
  { segment: 'scooter', category: 'scooter' },
  { segment: 'scooty', category: 'scooter' },
  { segment: 'spare-parts', category: 'spare_part' },
  { segment: 'spare-part', category: 'spare_part' },
  { segment: 'spare_parts', category: 'spare_part' },
  { segment: 'spare_part', category: 'spare_part' },
  { segment: 'bicycles', category: 'bicycle' },
  { segment: 'bicycle', category: 'bicycle' },
];

// ── Traffic & Stats (Overall & Category-Specific) ─────────────────────────────
router.get('/stats', adminController.getTrafficStats);
router.get('/traffic', adminController.getTrafficStats);
CATEGORY_SEGMENTS.forEach(({ segment, category }) => {
  router.get(`/traffic/${segment}`, withCategoryParam(category), adminController.getTrafficStats);
});

// ── Requirements (Overall & Category-Specific) ────────────────────────────────
router.get('/requirements', requirementController.getAllRequirementsForAdmin);
CATEGORY_SEGMENTS.forEach(({ segment, category }) => {
  router.get(`/requirements/${segment}`, withCategoryParam(category), requirementController.getAllRequirementsForAdmin);
});

// ── Enquiries / Leads (Overall & Category-Specific) ───────────────────────────
router.get('/enquiries', adminController.getAllEnquiries);
CATEGORY_SEGMENTS.forEach(({ segment, category }) => {
  router.get(`/enquiries/${segment}`, withCategoryParam(category), adminController.getAllEnquiries);
});

// ── Dealers (Overall & Category-Specific Inventory) ───────────────────────────
router.get('/dealers', adminController.getDealers);
router.get('/dealers/:id', adminController.getDealerById);
router.get('/dealers/:dealerId/cars', adminController.getDealerCars);
router.get('/dealers/:dealerId/commercial', adminController.getDealerCommercial);
router.get('/dealers/:dealerId/bikes', adminController.getDealerBikes);
router.get('/dealers/:dealerId/scooters', adminController.getDealerScooters);
router.get('/dealers/:dealerId/scooty', adminController.getDealerScooters);
router.get('/dealers/:dealerId/spare-parts', adminController.getDealerSpareParts);
router.get('/dealers/:dealerId/bicycles', adminController.getDealerBicycles);
router.get('/dealers/:dealerId/listings', adminController.getDealerListings);

// ── Users Approval Flow ───────────────────────────────────────────────────────
router.get('/users/pending/count', adminController.getPendingUsersCount);
router.get('/users/pending', adminController.getPendingUsers);
router.patch('/users/:id/approve', adminController.approveUser);
router.patch('/users/:id/reject', adminController.rejectUser);

// ── Vehicle Listings Moderation Flow ──────────────────────────────────────────
router.get('/listings/pending', adminController.getPendingListings);
CATEGORY_SEGMENTS.forEach(({ segment, category }) => {
  router.get(`/listings/pending/${segment}`, withCategoryParam(category), adminController.getPendingListings);
});
router.patch('/listings/:id/approve', adminController.approveListing);
router.patch('/listings/:id/reject', adminController.rejectListing);

// ── Admin Car Listings CRUD (Cars Only) ───────────────────────────────────────
router.get('/cars', carController.getAdminCars);
router.get('/cars/stats', carController.getAdminStats);
router.get('/cars/:id', carController.getCarById);
router.post(
  '/cars',
  (req, res, next) => {
    req.carId = req.body?.car_id || crypto.randomUUID();
    next();
  },
  carMediaUpload,
  validate(createCarSchema),
  carController.createCar
);
router.put(
  '/cars/:id',
  (req, res, next) => {
    req.carId = req.params.id;
    next();
  },
  carMediaUpload,
  validate(updateCarSchema),
  carController.updateCar
);
router.patch(
  '/cars/:id',
  (req, res, next) => {
    req.carId = req.params.id;
    next();
  },
  carMediaUpload,
  validate(updateCarSchema),
  carController.updateCar
);
router.patch('/cars/:id/status', carController.updateCarStatus);
router.put('/cars/:id/status', carController.updateCarStatus);
router.patch('/cars/:id/featured', carController.toggleFeatured);
router.delete('/cars/:id', carController.deleteCar);

// ── Admin Commercial Vehicles CRUD (Commercial Only) ──────────────────────────
router.get('/commercial', commercialVehicleController.getCommercialVehicles);
router.get('/commercial/:id', commercialVehicleController.getCommercialVehicleById);
router.post(
  '/commercial',
  (req, res, next) => {
    req.commercialVehicleId = req.body?.commercial_vehicle_id || crypto.randomUUID();
    next();
  },
  commercialMediaUpload,
  validate(createCommercialVehicleSchema),
  commercialVehicleController.createCommercialVehicle
);
router.put(
  '/commercial/:id',
  (req, res, next) => {
    req.commercialVehicleId = req.params.id;
    next();
  },
  commercialMediaUpload,
  validate(updateCommercialVehicleSchema),
  commercialVehicleController.updateCommercialVehicle
);
router.patch(
  '/commercial/:id',
  (req, res, next) => {
    req.commercialVehicleId = req.params.id;
    next();
  },
  commercialMediaUpload,
  validate(updateCommercialVehicleSchema),
  commercialVehicleController.updateCommercialVehicle
);
router.patch('/commercial/:id/sell', commercialVehicleController.markAsSold);
router.delete('/commercial/:id', commercialVehicleController.deleteCommercialVehicle);

// ── Admin Bike Listings CRUD (Bikes / Motorcycles Only) ───────────────────────
router.get('/bikes', withBikeScope, bikeController.getBikes);
router.get('/bikes/:id', withBikeScope, bikeController.getBikeById);
router.post(
  '/bikes',
  withBikeScope,
  (req, res, next) => {
    req.bikeId = req.body?.bike_id || crypto.randomUUID();
    next();
  },
  bikeMediaUpload,
  validate(createBikeSchema),
  bikeController.createBike
);
router.put(
  '/bikes/:id',
  withBikeScope,
  (req, res, next) => {
    req.bikeId = req.params.id;
    next();
  },
  bikeMediaUpload,
  validate(updateBikeSchema),
  bikeController.updateBike
);
router.patch(
  '/bikes/:id',
  withBikeScope,
  (req, res, next) => {
    req.bikeId = req.params.id;
    next();
  },
  bikeMediaUpload,
  validate(updateBikeSchema),
  bikeController.updateBike
);
router.patch('/bikes/:id/sell', withBikeScope, bikeController.markAsSold);
router.delete('/bikes/:id', withBikeScope, bikeController.deleteBike);

// ── Admin Scooter Listings CRUD (Scooty Only) ─────────────────────────────────
for (const prefix of ['/scooters', '/scooty']) {
  router.get(prefix, scooterController.getScooters);
  router.get(`${prefix}/:id`, scooterController.getScooterById);
  router.post(
    prefix,
    (req, res, next) => {
      req.bikeId = req.body?.scooter_id || req.body?.bike_id || crypto.randomUUID();
      next();
    },
    bikeMediaUpload,
    validate(createBikeSchema),
    scooterController.createScooter
  );
  router.put(
    `${prefix}/:id`,
    (req, res, next) => {
      req.bikeId = req.params.id;
      next();
    },
    bikeMediaUpload,
    validate(updateBikeSchema),
    scooterController.updateScooter
  );
  router.patch(
    `${prefix}/:id`,
    (req, res, next) => {
      req.bikeId = req.params.id;
      next();
    },
    bikeMediaUpload,
    validate(updateBikeSchema),
    scooterController.updateScooter
  );
  router.patch(`${prefix}/:id/sell`, scooterController.markAsSold);
  router.delete(`${prefix}/:id`, scooterController.deleteScooter);
}

// ── Admin Spare Parts CRUD (Spare Parts Only) ─────────────────────────────────
router.get('/spare-parts', sparePartController.getSpareParts);
router.get('/spare-parts/:id', sparePartController.getSparePartById);
router.post(
  '/spare-parts',
  (req, res, next) => {
    req.sparePartId = req.body?.spare_part_id || crypto.randomUUID();
    next();
  },
  sparePartMediaUpload,
  validate(createSparePartSchema),
  sparePartController.createSparePart
);
router.put(
  '/spare-parts/:id',
  (req, res, next) => {
    req.sparePartId = req.params.id;
    next();
  },
  sparePartMediaUpload,
  validate(updateSparePartSchema),
  sparePartController.updateSparePart
);
router.patch(
  '/spare-parts/:id',
  (req, res, next) => {
    req.sparePartId = req.params.id;
    next();
  },
  sparePartMediaUpload,
  validate(updateSparePartSchema),
  sparePartController.updateSparePart
);
router.patch('/spare-parts/:id/sell', sparePartController.markAsSold);
router.delete('/spare-parts/:id', sparePartController.deleteSparePart);

// ── Admin Bicycles CRUD (Bicycles Only) ───────────────────────────────────────
router.get('/bicycles', bicycleController.getBicycles);
router.get('/bicycles/:id', bicycleController.getBicycleById);
router.post(
  '/bicycles',
  (req, res, next) => {
    req.bicycleId = req.body?.bicycle_id || crypto.randomUUID();
    next();
  },
  bicycleMediaUpload,
  validate(createBicycleSchema),
  bicycleController.createBicycle
);
router.put(
  '/bicycles/:id',
  (req, res, next) => {
    req.bicycleId = req.params.id;
    next();
  },
  bicycleMediaUpload,
  validate(updateBicycleSchema),
  bicycleController.updateBicycle
);
router.patch(
  '/bicycles/:id',
  (req, res, next) => {
    req.bicycleId = req.params.id;
    next();
  },
  bicycleMediaUpload,
  validate(updateBicycleSchema),
  bicycleController.updateBicycle
);
router.patch('/bicycles/:id/sell', bicycleController.markAsSold);
router.delete('/bicycles/:id', bicycleController.deleteBicycle);

// ── Subscriptions & Payments (future) ─────────────────────────────────────────
router.get('/subscriptions', adminController.getSubscriptions);
router.get('/payments', adminController.getPayments);

// ── Reports (Overall & Category-Specific) ─────────────────────────────────────
for (const repPrefix of ['/car-reports', '/reports']) {
  router.get(`${repPrefix}/unread-count`, carReportController.getUnreadCount);
  CATEGORY_SEGMENTS.forEach(({ segment, category }) => {
    router.get(`${repPrefix}/${segment}/unread-count`, withCategoryParam(category), carReportController.getUnreadCount);
    router.get(`${repPrefix}/${segment}`, withCategoryParam(category), carReportController.getReports);
  });
  router.get(repPrefix, carReportController.getReports);
  router.get(`${repPrefix}/:id`, carReportController.getReportById);
  router.patch(`${repPrefix}/:id`, validate(updateCarReportStatusSchema, { allowUnknown: false }), carReportController.updateReportStatus);
}

// ── Report Reasons (Admin CRUD) ───────────────────────────────────────────────
router.get('/report-reasons', validate(queryReportReasonSchema, { allowUnknown: true }), reportReasonController.getAllReasons);
router.get('/report-reasons/:id', reportReasonController.getReasonById);
router.post('/report-reasons', validate(createReportReasonSchema, { allowUnknown: false }), reportReasonController.createReason);
router.patch('/report-reasons/:id', validate(updateReportReasonSchema, { allowUnknown: false }), reportReasonController.updateReason);
router.delete('/report-reasons/:id', reportReasonController.deleteReason);

module.exports = router;

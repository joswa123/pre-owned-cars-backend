const express = require('express');
const router = express.Router();
const locationController = require('../../controllers/locationController');
const dealerController = require('../../controllers/dealerController');
const { limiter, dealerFilterLimiter } = require('../../middlewares/rateLimiter');
const { optionalAuth } = require('../../middlewares/auth');

const { cacheMiddleware } = require('../../middlewares/cacheMiddleware');

const withDealerCategory = (category) => (req, res, next) => {
  req.dealerCategory = category;
  next();
};

const DEALER_CATEGORY_ROUTES = [
  { segment: 'cars', category: 'car' },
  { segment: 'commercial', category: 'commercial' },
  { segment: 'bikes', category: 'bike' },
  { segment: 'scooters', category: 'scooter' },
  { segment: 'scooty', category: 'scooter' },
  { segment: 'spare-parts', category: 'spare_part' },
  { segment: 'spare_parts', category: 'spare_part' },
  { segment: 'bicycles', category: 'bicycle' },
];

// Public endpoints – no authentication needed
router.get('/', locationController.getFullHierarchy);
router.get('/states', cacheMiddleware(86400, { ignoreAuth: true }), locationController.getStates);
router.get('/cities', locationController.getAllCities);
router.get('/states/:stateId/districts', locationController.getDistrictsByState);
router.get('/districts/:districtId/cities', locationController.getCitiesByDistrict);
router.get('/states/:stateId/cities', locationController.getCitiesByState);
router.post('/seed', locationController.seedLocations);
router.get('/dealers', limiter, locationController.getDealersByLocation);
router.get('/dealers/categories', limiter, locationController.getDealerCategories);
router.get('/dealers/category/:category', limiter, locationController.getDealersByLocation);
DEALER_CATEGORY_ROUTES.forEach(({ segment, category }) => {
  router.get(`/dealers/${segment}`, limiter, withDealerCategory(category), locationController.getDealersByLocation);
});
router.get('/dealers/:dealerId', limiter, optionalAuth, locationController.getDealerProfile);
router.get('/dealers/:dealerId/cars/filters', optionalAuth, dealerFilterLimiter, dealerController.getDealerCarFilters);
router.get('/dealers/:dealerId/cars', limiter, optionalAuth, locationController.getDealerCars);
router.get('/dealers/:dealerId/commercial/filters', optionalAuth, dealerFilterLimiter, dealerController.getDealerCommercialFilters);
router.get('/dealers/:dealerId/commercial', limiter, optionalAuth, locationController.getDealerCommercialVehicles);
router.get('/dealers/:dealerId/bikes', limiter, optionalAuth, dealerController.getDealerBikes);
router.get('/dealers/:dealerId/scooters', limiter, optionalAuth, dealerController.getDealerScooters);
router.get('/dealers/:dealerId/scooty', limiter, optionalAuth, dealerController.getDealerScooters);
router.get('/dealers/:dealerId/spare-parts', limiter, optionalAuth, dealerController.getDealerSpareParts);
router.get('/dealers/:dealerId/bicycles', limiter, optionalAuth, dealerController.getDealerBicycles);

module.exports = router;
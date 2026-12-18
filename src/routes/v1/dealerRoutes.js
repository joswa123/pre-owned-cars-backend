const express = require('express');
const router = express.Router();
const dealerController = require('../../controllers/dealerController');
const { optionalAuth } = require('../../middlewares/auth');
const { dealerFilterLimiter } = require('../../middlewares/rateLimiter');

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

// All routes support optional auth for 'me' resolution
router.get('/', dealerController.getDealers);
router.get('/categories', dealerController.getDealerCategories);
router.get('/category/:category', dealerController.getDealers);
DEALER_CATEGORY_ROUTES.forEach(({ segment, category }) => {
  router.get(`/${segment}`, withDealerCategory(category), dealerController.getDealers);
});
router.get('/:id/cars/filters', optionalAuth, dealerFilterLimiter, dealerController.getDealerCarFilters);
router.get('/:id/cars', optionalAuth, dealerController.getDealerCars);
router.get('/:id/commercial/filters', optionalAuth, dealerFilterLimiter, dealerController.getDealerCommercialFilters);
router.get('/:id/commercial', optionalAuth, dealerController.getDealerCommercialVehicles);
router.get('/:id/bikes', optionalAuth, dealerController.getDealerBikes);
router.get('/:id/scooters', optionalAuth, dealerController.getDealerScooters);
router.get('/:id/scooty', optionalAuth, dealerController.getDealerScooters);
router.get('/:id/spare-parts', optionalAuth, dealerController.getDealerSpareParts);
router.get('/:id/bicycles', optionalAuth, dealerController.getDealerBicycles);
router.get('/:id', optionalAuth, dealerController.getDealer);

module.exports = router;

const express = require('express');
const router = express.Router();
const dealerController = require('../../controllers/dealerController');
const { optionalAuth } = require('../../middlewares/auth');
const { dealerFilterLimiter } = require('../../middlewares/rateLimiter');

// All routes support optional auth for 'me' resolution
router.get('/', dealerController.getDealers);
router.get('/:id/cars/filters', optionalAuth, dealerFilterLimiter, dealerController.getDealerCarFilters);
router.get('/:id/cars', optionalAuth, dealerController.getDealerCars);
router.get('/:id/commercial/filters', optionalAuth, dealerFilterLimiter, dealerController.getDealerCommercialFilters);
router.get('/:id/commercial', optionalAuth, dealerController.getDealerCommercialVehicles);
router.get('/:id/bikes', optionalAuth, dealerController.getDealerBikes);
router.get('/:id/spare-parts', optionalAuth, dealerController.getDealerSpareParts);
router.get('/:id/bicycles', optionalAuth, dealerController.getDealerBicycles);
router.get('/:id', optionalAuth, dealerController.getDealer);

module.exports = router;

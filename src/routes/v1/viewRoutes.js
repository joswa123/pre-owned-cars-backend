const express = require('express');
const router = express.Router();
const { protect } = require('../../middlewares/auth');
const viewController = require('../../controllers/viewController');

// All routes require authentication
router.get('/car/:carId', protect, viewController.getCarViews);
router.get('/commercial/:id', protect, viewController.getCommercialViews);
router.get('/commercial/:carId', protect, viewController.getCommercialViews);
router.get('/bike/:id', protect, viewController.getBikeViews);
router.get('/bike/:bikeId', protect, viewController.getBikeViews);
router.get('/scooter/:id', protect, viewController.getBikeViews);
router.get('/scooter/:scooterId', protect, viewController.getBikeViews);
router.get('/scooty/:id', protect, viewController.getBikeViews);
router.get('/scooty/:scooterId', protect, viewController.getBikeViews);
router.get('/spare-part/:id', protect, viewController.getSparePartViews);
router.get('/spare-part/:sparePartId', protect, viewController.getSparePartViews);
router.get('/bicycle/:id', protect, viewController.getBicycleViews);
router.get('/bicycle/:bicycleId', protect, viewController.getBicycleViews);
router.get('/vehicle/:id', protect, viewController.getCarViews);
router.get('/vehicle/:carId', protect, viewController.getCarViews);

module.exports = router;

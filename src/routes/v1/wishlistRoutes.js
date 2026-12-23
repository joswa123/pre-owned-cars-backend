const express = require('express');
const router = express.Router();
const { protect } = require('../../middlewares/auth');
const validate = require('../../middlewares/validate');
const wishlistController = require('../../controllers/wishlistController');
const { wishlistWriteSchema } = require('../../validations/wishlistValidation');

// All routes require authentication
router.use(protect);

router.get('/', wishlistController.getWishlist);
router.get('/car/:carId', wishlistController.getCarWishlists);
router.get('/car/:id', wishlistController.getCarWishlists);
router.get('/commercial/:commercialId', wishlistController.getCommercialWishlists);
router.get('/commercial/:id', wishlistController.getCommercialWishlists);
router.get('/bike/:bikeId', wishlistController.getBikeWishlists);
router.get('/bike/:id', wishlistController.getBikeWishlists);
router.get('/spare-part/:sparePartId', wishlistController.getSparePartWishlists);
router.get('/spare-part/:id', wishlistController.getSparePartWishlists);
router.get('/bicycle/:bicycleId', wishlistController.getBicycleWishlists);
router.get('/bicycle/:id', wishlistController.getBicycleWishlists);
router.get('/vehicle/:id', wishlistController.getCarWishlists);
router.post('/', validate(wishlistWriteSchema), wishlistController.addToWishlist);
router.post('/toggle', validate(wishlistWriteSchema), wishlistController.toggleWishlist);
router.delete('/commercial/:commercialId', wishlistController.removeFromWishlist);
router.delete('/commercial/:id', wishlistController.removeFromWishlist);
router.delete('/bike/:bikeId', wishlistController.removeFromWishlist);
router.delete('/bike/:id', wishlistController.removeFromWishlist);
router.delete('/spare-part/:sparePartId', wishlistController.removeFromWishlist);
router.delete('/spare-part/:id', wishlistController.removeFromWishlist);
router.delete('/bicycle/:bicycleId', wishlistController.removeFromWishlist);
router.delete('/bicycle/:id', wishlistController.removeFromWishlist);
router.delete('/car/:carId', wishlistController.removeFromWishlist);
router.delete('/car/:id', wishlistController.removeFromWishlist);
router.delete('/:id', wishlistController.removeFromWishlist);
router.delete('/', wishlistController.removeFromWishlist);

module.exports = router;
// Import Core Models
const User = require('./User');
const CustomerProfile = require('./CustomerProfile');
const DealerProfile = require('./DealerProfile');
const Otp = require('./Otp');
const State = require('./State');
const District = require('./District');
const City = require('./City');
const Car = require('./Car');
const CarImage = require('./CarImage');
const Brand = require('./Brand');
const Model = require('./Model');
const Variant = require('./Variant');
const FuelType = require('./FuelType');
const Transmission = require('./Transmission');
const CarType = require('./CarType');
const VehicleType = require('./VehicleType');
const Category = require('./Category');
const BrandType = require('./BrandType');
const RefreshToken = require('./RefreshToken');
const Wishlist = require('./Wishlist');
const Lead = require('./Lead');
const Subscription = require('./Subscription');
const View = require('./View');
const Banner = require('./Banner');
const Requirement = require('./Requirement');
const CarStat = require('./CarStat');
const CarInteraction = require('./CarInteraction');
const Highlight = require('./Highlight');
const CarHighlight = require('./CarHighlight');
const Notification = require('./Notification');
const CarReport = require('./CarReport');
const ReportReason = require('./ReportReason');
const CommercialVehicle = require('./CommercialVehicle');
const CommercialVehicleImage = require('./CommercialVehicleImage');
const Bike = require('./Bike');
const BikeImage = require('./BikeImage');
const SparePart = require('./SparePart');
const SparePartImage = require('./SparePartImage');
const Bicycle = require('./Bicycle');
const BicycleImage = require('./BicycleImage');

// ==========================================
// USER & PROFILE RELATIONSHIPS (1-to-1)
// ==========================================
User.hasOne(CustomerProfile, {
  foreignKey: 'user_id',
  as: 'customerProfile',
  onDelete: 'CASCADE',
});
CustomerProfile.belongsTo(User, {
  foreignKey: 'user_id',
  as: 'user',
});

User.hasOne(DealerProfile, {
  foreignKey: 'user_id',
  as: 'dealerProfile',
  onDelete: 'CASCADE',
});
DealerProfile.belongsTo(User, {
  foreignKey: 'user_id',
  as: 'user',
});

// ==========================================
// OTP RELATIONSHIPS
// ==========================================
User.hasOne(Otp, {
  foreignKey: 'user_id',
  as: 'otpRecord',
});
Otp.belongsTo(User, {
  foreignKey: 'user_id',
  as: 'user',
});

// ==========================================
// CAR & USER / BUYER RELATIONSHIPS
// ==========================================
User.hasMany(Car, { foreignKey: 'user_id', as: 'postedCars' });
Car.belongsTo(User, { foreignKey: 'user_id', as: 'seller' });

// ==========================================
// REQUIREMENT RELATIONSHIPS
// ==========================================
User.hasMany(Requirement, { foreignKey: 'user_id', as: 'requirements' });
Requirement.belongsTo(User, { foreignKey: 'user_id', as: 'user' });
Requirement.belongsTo(Brand, { foreignKey: 'brand_id', as: 'brand' });
Requirement.belongsTo(Model, { foreignKey: 'model_id', as: 'carModel' });
Requirement.belongsTo(CarType, { foreignKey: 'vehicle_type_id', as: 'vehicleType' });
CarType.hasMany(Requirement, { foreignKey: 'vehicle_type_id', as: 'requirements' });
Requirement.belongsTo(VehicleType, { foreignKey: 'vehicle_type_id', as: 'vehicleTypeDetail' });

// ==========================================
// NOTIFICATION RELATIONSHIPS
// ==========================================
User.hasMany(Notification, { foreignKey: 'user_id', as: 'notifications' });
Notification.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

Requirement.hasMany(Notification, { foreignKey: 'requirement_id', as: 'notifications' });
Notification.belongsTo(Requirement, { foreignKey: 'requirement_id', as: 'requirement' });

Car.hasMany(Notification, { foreignKey: 'car_id', as: 'notifications' });
Notification.belongsTo(Car, { foreignKey: 'car_id', as: 'car' });
CommercialVehicle.hasMany(Notification, {
  foreignKey: 'target_id',
  constraints: false,
  scope: { target_type: 'commercial' },
  as: 'notifications',
});
Notification.belongsTo(CommercialVehicle, {
  foreignKey: 'target_id',
  constraints: false,
  as: 'commercialVehicle',
});


Car.belongsTo(Brand, { foreignKey: 'brand_id', as: 'brand' });
Brand.hasMany(Car, { foreignKey: 'brand_id', as: 'cars' });

Car.belongsTo(Model, { foreignKey: 'model_id', as: 'carModel' });
Model.hasMany(Car, { foreignKey: 'model_id', as: 'cars' });

Car.belongsTo(Variant, { foreignKey: 'variant_id', as: 'carVariant' });
Variant.hasMany(Car, { foreignKey: 'variant_id', as: 'cars' });
Car.hasMany(CarImage, { foreignKey: 'car_id', as: 'images' });
CarImage.belongsTo(Car, { foreignKey: 'car_id' });

Car.belongsTo(State, { foreignKey: 'state_id', as: 'state' });
State.hasMany(Car, { foreignKey: 'state_id' });

Car.belongsTo(District, { foreignKey: 'district_id', as: 'district' });
District.hasMany(Car, { foreignKey: 'district_id' });

Car.belongsTo(City, { foreignKey: 'city_id', as: 'city' });
Car.belongsTo(City, { foreignKey: 'city_id', as: 'cities' });
City.hasMany(Car, { foreignKey: 'city_id' });

// ==========================================
// LOCATION HIERARCHY (State → District → City)
// ==========================================
State.hasMany(District, { foreignKey: 'state_id', as: 'districts' });
District.belongsTo(State, { foreignKey: 'state_id', as: 'state' });

District.hasMany(City, { foreignKey: 'district_id', as: 'cities' });
City.belongsTo(District, { foreignKey: 'district_id', as: 'district' });

State.hasMany(City, { foreignKey: 'state_id', as: 'cities' });
City.belongsTo(State, { foreignKey: 'state_id', as: 'state' });

// User location linkages
User.belongsTo(State, { foreignKey: 'state_id', as: 'stateDetail' });
User.belongsTo(District, { foreignKey: 'district_id', as: 'districtDetail' });
User.belongsTo(District, { foreignKey: 'district_id', as: 'district' });
City.hasMany(User, { foreignKey: 'city_id', as: 'users' });
User.belongsTo(City, { foreignKey: 'city_id', as: 'cityDetail' });

// ==========================================
// CATALOG & OTHER RELATIONSHIPS
// ==========================================
// ==========================================
// VEHICLE TYPE, CATEGORY & BRAND RELATIONSHIPS
// ==========================================
Category.hasMany(VehicleType, { foreignKey: 'category_id', as: 'vehicleTypes' });
VehicleType.belongsTo(Category, { foreignKey: 'category_id', as: 'category' });
Category.hasMany(CarType, { foreignKey: 'category_id', as: 'carTypes' });
CarType.belongsTo(Category, { foreignKey: 'category_id', as: 'category' });

// Direct 1-to-Many link (optional/fallback)
VehicleType.hasMany(Brand, { foreignKey: 'type_id', as: 'directBrands' });
Brand.belongsTo(VehicleType, { foreignKey: 'type_id', as: 'primaryType' });

// Many-to-Many through BrandType junction table
VehicleType.belongsToMany(Brand, {
  through: BrandType,
  foreignKey: 'type_id',
  otherKey: 'brand_id',
  as: 'brands',
});
Brand.belongsToMany(VehicleType, {
  through: BrandType,
  foreignKey: 'brand_id',
  otherKey: 'type_id',
  as: 'brandTypes',
});
Brand.belongsToMany(VehicleType, {
  through: BrandType,
  foreignKey: 'brand_id',
  otherKey: 'type_id',
  as: 'vehicleTypes',
});

// Direct junction access
Brand.hasMany(BrandType, { foreignKey: 'brand_id', as: 'brandTypeMappings', onDelete: 'CASCADE' });
BrandType.belongsTo(Brand, { foreignKey: 'brand_id', as: 'brand' });
VehicleType.hasMany(BrandType, { foreignKey: 'type_id', as: 'typeBrandMappings', onDelete: 'CASCADE' });
BrandType.belongsTo(VehicleType, { foreignKey: 'type_id', as: 'vehicleType' });

Brand.hasMany(Model, { foreignKey: 'brandId', onDelete: 'CASCADE' });
Model.belongsTo(Brand, { foreignKey: 'brandId', as: 'brand' });

Model.hasMany(Variant, { foreignKey: 'model_id', onDelete: 'CASCADE' });
Variant.belongsTo(Model, { foreignKey: 'model_id', as: 'model' });

FuelType.belongsTo(User, { foreignKey: 'user_id', as: 'creator' });
User.hasMany(FuelType, { foreignKey: 'user_id' });

Transmission.belongsTo(User, { foreignKey: 'user_id', as: 'creator' });
User.hasMany(Transmission, { foreignKey: 'user_id' });

RefreshToken.belongsTo(User, { foreignKey: 'user_id', as: 'user' });
User.hasMany(RefreshToken, { foreignKey: 'user_id' });

Wishlist.belongsTo(User, { foreignKey: 'user_id', as: 'user' });
Wishlist.belongsTo(Car, { foreignKey: 'car_id', as: 'car' });
User.hasMany(Wishlist, { foreignKey: 'user_id', as: 'wishlists' });
Car.hasMany(Wishlist, { foreignKey: 'car_id', as: 'wishlists' });

// Leads Associations
Car.hasMany(Lead, { foreignKey: 'car_id', as: 'leads' });
Lead.belongsTo(Car, { foreignKey: 'car_id', as: 'car' });
User.hasMany(Lead, { foreignKey: 'buyer_id', as: 'buyerLeads' });
Lead.belongsTo(User, { foreignKey: 'buyer_id', as: 'buyer' });
User.hasMany(Lead, { foreignKey: 'seller_id', as: 'sellerLeads' });
Lead.belongsTo(User, { foreignKey: 'seller_id', as: 'seller' });

// Subscriptions Associations
User.hasMany(Subscription, { foreignKey: 'seller_id' });
Subscription.belongsTo(User, { foreignKey: 'seller_id' });

// Views Associations
Car.hasMany(View, { foreignKey: 'car_id', as: 'views' });
View.belongsTo(Car, { foreignKey: 'car_id', as: 'car' });
User.hasMany(View, { foreignKey: 'user_id', as: 'views' });
View.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

// Car Analytics & Metrics Associations (High-Scale O(1) Pre-aggregations)
Car.hasOne(CarStat, { foreignKey: 'car_id', as: 'stats', onDelete: 'CASCADE' });
CarStat.belongsTo(Car, { foreignKey: 'car_id', as: 'car' });

Car.hasMany(CarInteraction, { foreignKey: 'car_id', as: 'interactions', onDelete: 'CASCADE' });
CarInteraction.belongsTo(Car, { foreignKey: 'car_id', as: 'car' });
User.hasMany(CarInteraction, { foreignKey: 'user_id', as: 'interactions' });
CarInteraction.belongsTo(User, { foreignKey: 'user_id', as: 'user' });

// ==========================================
// HIGHLIGHTS (Many-to-Many)
// ==========================================
Car.belongsToMany(Highlight, {
  through: CarHighlight,
  as: 'highlights',
  foreignKey: 'car_id',
  otherKey: 'highlight_id',
});
Highlight.belongsToMany(Car, {
  through: CarHighlight,
  as: 'cars',
  foreignKey: 'highlight_id',
  otherKey: 'car_id',
});

// CarReport Associations
CarReport.belongsTo(Car, { foreignKey: 'car_id', as: 'car' });
CarReport.belongsTo(User, { foreignKey: 'dealer_id', as: 'dealer' });
CarReport.belongsTo(User, { foreignKey: 'reporter_id', as: 'reporter' });
Car.hasMany(CarReport, { foreignKey: 'car_id', as: 'reports' });
User.hasMany(CarReport, { foreignKey: 'dealer_id', as: 'dealerReports' });
User.hasMany(CarReport, { foreignKey: 'reporter_id', as: 'filedReports' });

// Commercial Vehicle Associations
User.hasMany(CommercialVehicle, { foreignKey: 'user_id', as: 'commercialVehicles' });
User.hasMany(CommercialVehicle, { foreignKey: 'user_id', as: 'postedCommercialVehicles' });
CommercialVehicle.belongsTo(User, { foreignKey: 'user_id', as: 'seller' });

CommercialVehicle.belongsTo(VehicleType, { foreignKey: 'vehicle_type_id', as: 'vehicleType' });
VehicleType.hasMany(CommercialVehicle, { foreignKey: 'vehicle_type_id', as: 'commercialVehicles' });
CommercialVehicle.belongsTo(CarType, { foreignKey: 'vehicle_type_id', as: 'vehicleType' });
CarType.hasMany(CommercialVehicle, { foreignKey: 'vehicle_type_id', as: 'commercialVehicles' });

CommercialVehicle.belongsTo(Brand, { foreignKey: 'brand_id', as: 'brand' });
Brand.hasMany(CommercialVehicle, { foreignKey: 'brand_id', as: 'commercialVehicles' });

CommercialVehicle.belongsTo(State, { foreignKey: 'state_id', as: 'state' });
CommercialVehicle.belongsTo(District, { foreignKey: 'district_id', as: 'district' });
CommercialVehicle.belongsTo(City, { foreignKey: 'city_id', as: 'city' });
CommercialVehicle.belongsTo(City, { foreignKey: 'city_id', as: 'cities' });

CommercialVehicle.belongsTo(User, { foreignKey: 'approved_by', as: 'approver' });

CommercialVehicle.hasMany(CommercialVehicleImage, {
  foreignKey: 'commercial_vehicle_id',
  as: 'images',
  onDelete: 'CASCADE',
});
CommercialVehicleImage.belongsTo(CommercialVehicle, {
  foreignKey: 'commercial_vehicle_id',
  as: 'vehicle',
});

CommercialVehicle.hasMany(Wishlist, {
  foreignKey: 'target_id',
  constraints: false,
  scope: { target_type: 'commercial' },
  as: 'wishlists',
});

CommercialVehicle.hasMany(Lead, {
  foreignKey: 'target_id',
  constraints: false,
  scope: { target_type: 'commercial' },
  as: 'leads',
});
Lead.belongsTo(CommercialVehicle, {
  foreignKey: 'target_id',
  constraints: false,
  as: 'commercialVehicle',
});

CommercialVehicle.hasMany(CarReport, {
  foreignKey: 'target_id',
  constraints: false,
  scope: { target_type: 'commercial' },
  as: 'reports',
});
CarReport.belongsTo(CommercialVehicle, {
  foreignKey: 'target_id',
  constraints: false,
  as: 'commercialVehicle',
});

CommercialVehicle.hasMany(View, {
  foreignKey: 'target_id',
  constraints: false,
  scope: { target_type: 'commercial' },
  as: 'views',
});
View.belongsTo(CommercialVehicle, {
  foreignKey: 'target_id',
  constraints: false,
  as: 'commercialVehicle',
});

// ==========================================
// BIKE & TWO-WHEELER ASSOCIATIONS
// ==========================================
User.hasMany(Bike, { foreignKey: 'user_id', as: 'bikes' });
User.hasMany(Bike, { foreignKey: 'user_id', as: 'postedBikes' });
Bike.belongsTo(User, { foreignKey: 'user_id', as: 'seller' });

Bike.belongsTo(CarType, { foreignKey: 'vehicle_type_id', as: 'vehicleType' });
CarType.hasMany(Bike, { foreignKey: 'vehicle_type_id', as: 'bikes' });

Bike.belongsTo(Brand, { foreignKey: 'brand_id', as: 'brand' });
Brand.hasMany(Bike, { foreignKey: 'brand_id', as: 'bikes' });

Bike.belongsTo(Model, { foreignKey: 'model_id', as: 'bikeModel' });
Model.hasMany(Bike, { foreignKey: 'model_id', as: 'bikes' });

Bike.belongsTo(State, { foreignKey: 'state_id', as: 'state' });
Bike.belongsTo(District, { foreignKey: 'district_id', as: 'district' });
Bike.belongsTo(City, { foreignKey: 'city_id', as: 'city' });

Bike.belongsTo(User, { foreignKey: 'approved_by', as: 'approver' });

Bike.hasMany(BikeImage, {
  foreignKey: 'bike_id',
  as: 'images',
  onDelete: 'CASCADE',
});
BikeImage.belongsTo(Bike, {
  foreignKey: 'bike_id',
  as: 'bike',
});

Bike.hasMany(Wishlist, {
  foreignKey: 'target_id',
  constraints: false,
  scope: { target_type: 'bike' },
  as: 'wishlists',
});

Bike.hasMany(Lead, {
  foreignKey: 'target_id',
  constraints: false,
  scope: { target_type: 'bike' },
  as: 'leads',
});
Lead.belongsTo(Bike, {
  foreignKey: 'target_id',
  constraints: false,
  as: 'bike',
});

Bike.hasMany(CarReport, {
  foreignKey: 'target_id',
  constraints: false,
  scope: { target_type: 'bike' },
  as: 'reports',
});
CarReport.belongsTo(Bike, {
  foreignKey: 'target_id',
  constraints: false,
  as: 'bike',
});

Bike.hasMany(View, {
  foreignKey: 'target_id',
  constraints: false,
  scope: { target_type: 'bike' },
  as: 'views',
});
View.belongsTo(Bike, {
  foreignKey: 'target_id',
  constraints: false,
  as: 'bike',
});

Bike.hasMany(Notification, {
  foreignKey: 'target_id',
  constraints: false,
  scope: { target_type: 'bike' },
  as: 'notifications',
});
Notification.belongsTo(Bike, {
  foreignKey: 'target_id',
  constraints: false,
  as: 'bike',
});

// ==========================================
// SPARE PARTS ASSOCIATIONS
// ==========================================
User.hasMany(SparePart, { foreignKey: 'user_id', as: 'spareParts' });
User.hasMany(SparePart, { foreignKey: 'user_id', as: 'postedSpareParts' });
SparePart.belongsTo(User, { foreignKey: 'user_id', as: 'seller' });

SparePart.belongsTo(CarType, { foreignKey: 'vehicle_type_id', as: 'vehicleType' });
CarType.hasMany(SparePart, { foreignKey: 'vehicle_type_id', as: 'spareParts' });

SparePart.belongsTo(State, { foreignKey: 'state_id', as: 'state' });
SparePart.belongsTo(District, { foreignKey: 'district_id', as: 'district' });
SparePart.belongsTo(City, { foreignKey: 'city_id', as: 'city' });

SparePart.belongsTo(User, { foreignKey: 'approved_by', as: 'approver' });

SparePart.hasMany(SparePartImage, {
  foreignKey: 'spare_part_id',
  as: 'images',
  onDelete: 'CASCADE',
});
SparePartImage.belongsTo(SparePart, {
  foreignKey: 'spare_part_id',
  as: 'sparePart',
});

SparePart.hasMany(Wishlist, {
  foreignKey: 'target_id',
  constraints: false,
  scope: { target_type: 'spare_part' },
  as: 'wishlists',
});

SparePart.hasMany(Lead, {
  foreignKey: 'target_id',
  constraints: false,
  scope: { target_type: 'spare_part' },
  as: 'leads',
});
Lead.belongsTo(SparePart, {
  foreignKey: 'target_id',
  constraints: false,
  as: 'sparePart',
});

SparePart.hasMany(CarReport, {
  foreignKey: 'target_id',
  constraints: false,
  scope: { target_type: 'spare_part' },
  as: 'reports',
});
CarReport.belongsTo(SparePart, {
  foreignKey: 'target_id',
  constraints: false,
  as: 'sparePart',
});

SparePart.hasMany(View, {
  foreignKey: 'target_id',
  constraints: false,
  scope: { target_type: 'spare_part' },
  as: 'views',
});
View.belongsTo(SparePart, {
  foreignKey: 'target_id',
  constraints: false,
  as: 'sparePart',
});

SparePart.hasMany(Notification, {
  foreignKey: 'target_id',
  constraints: false,
  scope: { target_type: 'spare_part' },
  as: 'notifications',
});
Notification.belongsTo(SparePart, {
  foreignKey: 'target_id',
  constraints: false,
  as: 'sparePart',
});

// ==========================================
// BICYCLES ASSOCIATIONS
// ==========================================
User.hasMany(Bicycle, { foreignKey: 'user_id', as: 'bicycles' });
User.hasMany(Bicycle, { foreignKey: 'user_id', as: 'postedBicycles' });
Bicycle.belongsTo(User, { foreignKey: 'user_id', as: 'seller' });

Bicycle.belongsTo(Brand, { foreignKey: 'brand_id', as: 'brand' });
Brand.hasMany(Bicycle, { foreignKey: 'brand_id', as: 'bicycles' });

Bicycle.belongsTo(CarType, { foreignKey: 'vehicle_type_id', as: 'vehicleType' });
CarType.hasMany(Bicycle, { foreignKey: 'vehicle_type_id', as: 'bicycles' });

Bicycle.belongsTo(State, { foreignKey: 'state_id', as: 'state' });
Bicycle.belongsTo(District, { foreignKey: 'district_id', as: 'district' });
Bicycle.belongsTo(City, { foreignKey: 'city_id', as: 'city' });

Bicycle.belongsTo(User, { foreignKey: 'approved_by', as: 'approver' });

Bicycle.hasMany(BicycleImage, {
  foreignKey: 'bicycle_id',
  as: 'images',
  onDelete: 'CASCADE',
});
BicycleImage.belongsTo(Bicycle, {
  foreignKey: 'bicycle_id',
  as: 'bicycle',
});

Bicycle.hasMany(Wishlist, {
  foreignKey: 'target_id',
  constraints: false,
  scope: { target_type: 'bicycle' },
  as: 'wishlists',
});

Bicycle.hasMany(Lead, {
  foreignKey: 'target_id',
  constraints: false,
  scope: { target_type: 'bicycle' },
  as: 'leads',
});
Lead.belongsTo(Bicycle, {
  foreignKey: 'target_id',
  constraints: false,
  as: 'bicycle',
});

Bicycle.hasMany(CarReport, {
  foreignKey: 'target_id',
  constraints: false,
  scope: { target_type: 'bicycle' },
  as: 'reports',
});
CarReport.belongsTo(Bicycle, {
  foreignKey: 'target_id',
  constraints: false,
  as: 'bicycle',
});

Bicycle.hasMany(View, {
  foreignKey: 'target_id',
  constraints: false,
  scope: { target_type: 'bicycle' },
  as: 'views',
});
View.belongsTo(Bicycle, {
  foreignKey: 'target_id',
  constraints: false,
  as: 'bicycle',
});

Bicycle.hasMany(Notification, {
  foreignKey: 'target_id',
  constraints: false,
  scope: { target_type: 'bicycle' },
  as: 'notifications',
});
Notification.belongsTo(Bicycle, {
  foreignKey: 'target_id',
  constraints: false,
  as: 'bicycle',
});

const models = {
  User,
  CustomerProfile,
  DealerProfile,
  Otp,
  Car,
  CarImage,
  State,
  District,
  City,
  Brand,
  Model,
  Variant,
  FuelType,
  Transmission,
  CarType,
  VehicleType,
  Category,
  BrandType,
  RefreshToken,
  Wishlist,
  Lead,
  Subscription,
  View,
  Banner,
  Requirement,
  CarStat,
  CarInteraction,
  Highlight,
  CarHighlight,
  CarHighlightMapping: CarHighlight,
  Notification,
  CarReport,
  ReportReason,
  CommercialVehicle,
  CommercialVehicleImage,
  Bike,
  BikeImage,
  SparePart,
  SparePartImage,
  Bicycle,
  BicycleImage,
};

// Polyfill for Sequelize v3 compatibility where modern code expects findByPk
Object.values(models).forEach(model => {
  if (model && typeof model.findById === 'function') {
    model.findByPk = model.findById;
  }
});

module.exports = models;
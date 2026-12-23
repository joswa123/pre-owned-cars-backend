const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const Bike = sequelize.define('Bike', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  user_id: {
    type: DataTypes.UUID,
    allowNull: false,
    references: { model: 'users', key: 'id' },
    onDelete: 'CASCADE',
  },
  vehicle_type_id: {
    type: DataTypes.UUID,
    allowNull: true,
    references: { model: 'car_types', key: 'id' },
    onDelete: 'SET NULL',
  },
  brand_id: {
    type: DataTypes.UUID,
    allowNull: false,
    references: { model: 'brands', key: 'id' },
    onDelete: 'RESTRICT',
  },
  model_id: {
    type: DataTypes.UUID,
    allowNull: false,
    references: { model: 'models', key: 'id' },
    onDelete: 'RESTRICT',
  },
  title: {
    type: DataTypes.STRING(200),
    allowNull: true,
  },
  year: {
    type: DataTypes.INTEGER,
    allowNull: false,
    validate: {
      min: 1900,
      max: new Date().getFullYear() + 1,
    },
  },
  fuel_type: {
    type: DataTypes.ENUM('Petrol', 'Electric', 'CNG', 'Hybrid', 'Others'),
    allowNull: false,
    defaultValue: 'Petrol',
  },
  ownership: {
    type: DataTypes.ENUM('1st Owner', '2nd Owner', '3rd Owner', '4th+ Owner'),
    allowNull: false,
    defaultValue: '1st Owner',
  },
  km_driven: {
    type: DataTypes.INTEGER,
    allowNull: false,
    validate: {
      min: 0,
      max: 1000000,
    },
  },
  price: {
    type: DataTypes.DECIMAL(10, 2),
    allowNull: false,
    get() {
      const val = this.getDataValue('price');
      return val !== null && val !== undefined ? Number(val) : val;
    },
  },
  price_negotiable: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  },
  engine_capacity_cc: {
    type: DataTypes.INTEGER,
    allowNull: true,
    defaultValue: null,
  },
  mileage_kmpl: {
    type: DataTypes.DECIMAL(5, 2),
    allowNull: true,
    defaultValue: null,
    get() {
      const val = this.getDataValue('mileage_kmpl');
      return val !== null && val !== undefined ? Number(val) : val;
    },
  },
  body_type: {
    type: DataTypes.STRING(60),
    allowNull: true,
    defaultValue: null,
  },
  description: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  video_url: {
    type: DataTypes.STRING(500),
    allowNull: true,
    validate: {
      isCloudinary(value) {
        if (value && typeof value === 'string' && !value.startsWith('https://res.cloudinary.com/')) {
          throw new Error('Video URL must start with https://res.cloudinary.com/');
        }
      },
    },
  },
  audio_url: {
    type: DataTypes.STRING(500),
    allowNull: true,
    validate: {
      isCloudinary(value) {
        if (value && typeof value === 'string' && !value.startsWith('https://res.cloudinary.com/')) {
          throw new Error('Audio URL must start with https://res.cloudinary.com/');
        }
      },
    },
  },
  state_id: {
    type: DataTypes.UUID,
    allowNull: true,
    references: { model: 'states', key: 'id' },
    onDelete: 'SET NULL',
  },
  district_id: {
    type: DataTypes.UUID,
    allowNull: true,
    references: { model: 'districts', key: 'id' },
    onDelete: 'SET NULL',
  },
  city_id: {
    type: DataTypes.UUID,
    allowNull: true,
    references: { model: 'cities', key: 'id' },
    onDelete: 'SET NULL',
  },
  posted_by_type: {
    type: DataTypes.ENUM('customer', 'dealer'),
    allowNull: false,
    defaultValue: 'customer',
  },
  b2b_listing: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
    comment: 'True if listing is dealer-to-dealer (B2B)',
  },
  prior_appointments: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
    comment: 'Flag indicating whether prior appointment is required',
  },
  insurance_type: {
    type: DataTypes.STRING(50),
    allowNull: true,
    defaultValue: 'Not Insured',
  },
  insurance_expiry_date: {
    type: DataTypes.DATEONLY,
    allowNull: true,
  },
  status: {
    type: DataTypes.ENUM('sold', 'active', 'deleted', 'expired'),
    allowNull: false,
    defaultValue: 'active',
  },
  slug: {
    type: DataTypes.STRING(255),
    allowNull: false,
    unique: true,
  },
  views_count: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0,
  },
  is_featured: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  },
  featured_until: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  approved_at: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  approved_by: {
    type: DataTypes.UUID,
    allowNull: true,
    references: { model: 'users', key: 'id' },
    onDelete: 'SET NULL',
  },
  rejection_reason: {
    type: DataTypes.TEXT,
    allowNull: true,
  },
  deleted_at: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  // Virtual helper getters
  stateName: {
    type: DataTypes.VIRTUAL,
    get() {
      return this.state?.name || null;
    },
  },
  districtName: {
    type: DataTypes.VIRTUAL,
    get() {
      return this.district?.name || null;
    },
  },
  cityName: {
    type: DataTypes.VIRTUAL,
    get() {
      return this.city?.name || null;
    },
  },
  brandName: {
    type: DataTypes.VIRTUAL,
    get() {
      return this.brand?.name || null;
    },
  },
  modelName: {
    type: DataTypes.VIRTUAL,
    get() {
      return this.bikeModel?.name || null;
    },
  },
  vehicleTypeName: {
    type: DataTypes.VIRTUAL,
    get() {
      return this.vehicleType?.name || null;
    },
  },
  seller_id: {
    type: DataTypes.VIRTUAL,
    get() {
      return this.getDataValue('user_id');
    },
    set(value) {
      this.setDataValue('user_id', value);
    },
  },
  b2b: {
    type: DataTypes.VIRTUAL,
    get() {
      return this.getDataValue('b2b_listing');
    },
    set(value) {
      this.setDataValue('b2b_listing', value);
    },
  },
}, {
  tableName: 'bikes',
  timestamps: true,
  paranoid: true,
  deletedAt: 'deleted_at',
  createdAt: 'created_at',
  updatedAt: 'updated_at',
  indexes: [
    { fields: ['brand_id', 'model_id', 'status'] },
    { fields: ['brand_id', 'status', 'price'] },
    { fields: ['city_id', 'status'] },
    { fields: ['user_id', 'status'] },
    { fields: ['status', 'created_at'] },
    { fields: ['fuel_type', 'status'] },
    { fields: ['status', 'b2b_listing'] },
    { unique: true, fields: ['slug'] },
  ],
});

module.exports = Bike;

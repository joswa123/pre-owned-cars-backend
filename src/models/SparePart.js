const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const SparePart = sequelize.define('SparePart', {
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
    comment: 'Target vehicle category type under Spare parts category (Cars, Bikes, Scooty, Commercial)',
  },
  part_type: {
    type: DataTypes.ENUM('wheels-and-tyres', 'audio-and-other-accessories', 'other-spare-parts'),
    allowNull: true,
    defaultValue: null,
    comment: 'Spare part sub-type (Wheels & Tyres, Audio & Other Accessories, Other Spare Parts)',
  },
  vehicle_category: {
    type: DataTypes.ENUM('all', 'car', 'bike', 'scooty', 'commercial'),
    allowNull: false,
    defaultValue: 'all',
    comment: 'Target vehicle category this spare part applies to',
  },
  brand_name: {
    type: DataTypes.STRING(100),
    allowNull: true,
    defaultValue: null,
  },
  condition: {
    type: DataTypes.ENUM('new', 'used'),
    allowNull: true,
    defaultValue: null,
  },
  title: {
    type: DataTypes.STRING(200),
    allowNull: false,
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
}, {
  tableName: 'spare_parts',
  timestamps: true,
  createdAt: 'created_at',
  updatedAt: 'updated_at',
  paranoid: true,
  deletedAt: 'deleted_at',
  defaultScope: {
    where: { deleted_at: null },
  },
  indexes: [
    { fields: ['user_id', 'status'], name: 'idx_spare_parts_user_status' },
    { fields: ['vehicle_type_id', 'status'], name: 'idx_spare_parts_type_status' },
    { fields: ['vehicle_category', 'status'], name: 'idx_spare_parts_vcat_status' },
    { fields: ['condition', 'status'], name: 'idx_spare_parts_condition_status' },
    { fields: ['city_id', 'status'], name: 'idx_spare_parts_city_status' },
    { fields: ['state_id'], name: 'idx_spare_parts_state_id' },
    { fields: ['district_id'], name: 'idx_spare_parts_district_id' },
    { fields: ['status', 'created_at'], name: 'idx_spare_parts_status_created' },
    { fields: ['status', 'price'], name: 'idx_spare_parts_status_price' },
  ],
});

module.exports = SparePart;

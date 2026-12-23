const Joi = require('joi');

const CONDITIONS_IN = ['new', 'used'];
const STATUS_TYPES_IN = ['active', 'sold', 'deleted', 'expired'];
const SORT_BY_WHITELIST = ['created_at', 'price', 'views_count'];

const optionalHybridId = Joi.alternatives()
  .try(Joi.string().uuid(), Joi.string().trim().min(1).max(100))
  .allow('', null)
  .optional();

const cloudinaryMediaUrl = Joi.alternatives().try(
  Joi.string().trim().pattern(/^https:\/\/res\.cloudinary\.com\//).message('Media URL must start with https://res.cloudinary.com/'),
  Joi.string().valid('', null)
).optional().allow('', null);

const normalizeCondition = (val) => {
  if (!val) return null;
  const lower = String(val).trim().toLowerCase();
  return CONDITIONS_IN.includes(lower) ? lower : null;
};

const conditionValidator = Joi.string().trim().custom((value, helpers) => {
  if (!CONDITIONS_IN.includes(value.toLowerCase())) {
    return helpers.error('any.only', { valids: CONDITIONS_IN });
  }
  return value;
});

const createBicycleSchema = Joi.object({
  brand_id: optionalHybridId,
  brand: optionalHybridId,
  brandName: optionalHybridId,
  brand_name: Joi.string().trim().max(100).allow('', null).optional(),

  vehicle_type_id: optionalHybridId,
  vehicle_type: optionalHybridId,
  vehicleType: optionalHybridId,
  vehicleTypeId: optionalHybridId,
  type_id: optionalHybridId,
  type: optionalHybridId,

  condition: conditionValidator.optional().allow('', null),

  title: Joi.string().trim().min(2).max(200).required().messages({
    'string.empty': 'Title is required',
    'any.required': 'Title is required',
  }),
  description: Joi.string().trim().max(2000).allow('', null).optional(),

  price: Joi.number().positive().max(100000000).required().messages({
    'number.positive': 'Price must be greater than 0',
    'any.required': 'Price is required',
  }),
  price_negotiable: Joi.alternatives().try(Joi.boolean(), Joi.string().valid('true', 'false')).optional().default(false),

  state_id: Joi.string().uuid().optional().allow('', null),
  district_id: Joi.string().uuid().optional().allow('', null),
  city_id: Joi.string().uuid().optional().allow('', null),
  b2b_listing: Joi.alternatives().try(Joi.boolean(), Joi.string().valid('true', 'false')).optional().default(false),

  bicycle_id: Joi.string().uuid().optional(),
  primary_image: Joi.string().uri().optional().allow('', null),
  secondary_images: Joi.array().items(Joi.string().uri()).optional(),
  images: Joi.array().items(Joi.string().uri()).optional(),
  video: Joi.any().optional(),
  audio: Joi.any().optional(),
  video_url: cloudinaryMediaUrl,
  audio_url: cloudinaryMediaUrl,
})
  .or('brand_id', 'brand', 'brandName')
  .messages({
    'object.missing': 'Brand (brand_id, brand, or brandName) is required for bicycle listing.',
  })
  .unknown(true);

const updateBicycleSchema = Joi.object({
  brand_id: optionalHybridId,
  brand: optionalHybridId,
  brandName: optionalHybridId,
  brand_name: Joi.string().trim().max(100).allow('', null).optional(),

  vehicle_type_id: optionalHybridId,
  vehicle_type: optionalHybridId,
  vehicleType: optionalHybridId,
  vehicleTypeId: optionalHybridId,
  type_id: optionalHybridId,
  type: optionalHybridId,

  condition: conditionValidator.optional().allow('', null),

  title: Joi.string().trim().min(2).max(200).optional(),
  description: Joi.string().trim().max(2000).allow('', null).optional(),
  price: Joi.number().positive().max(100000000).optional(),
  price_negotiable: Joi.alternatives().try(Joi.boolean(), Joi.string().valid('true', 'false')).optional(),

  state_id: Joi.string().uuid().optional().allow('', null),
  district_id: Joi.string().uuid().optional().allow('', null),
  city_id: Joi.string().uuid().optional().allow('', null),
  b2b_listing: Joi.alternatives().try(Joi.boolean(), Joi.string().valid('true', 'false')).optional(),

  status: Joi.string().trim().custom((value, helpers) => {
    if (!STATUS_TYPES_IN.includes(value.toLowerCase())) {
      return helpers.error('any.only', { valids: STATUS_TYPES_IN });
    }
    return value;
  }).optional(),

  primary_image: Joi.string().uri().optional().allow('', null),
  secondary_images: Joi.array().items(Joi.string().uri()).optional(),
  images: Joi.array().items(Joi.string().uri()).optional(),
  remove_image_ids: Joi.alternatives().try(
    Joi.array().items(Joi.string().uuid()),
    Joi.string()
  ).optional(),
  existing_images: Joi.alternatives().try(Joi.array().items(Joi.string()), Joi.string()).optional(),
  primary_image_id: Joi.string().uuid().optional(),

  video: Joi.any().optional(),
  audio: Joi.any().optional(),
  video_url: cloudinaryMediaUrl,
  audio_url: cloudinaryMediaUrl,
  remove_video: Joi.alternatives().try(Joi.boolean(), Joi.string().valid('true', 'false')).optional(),
  remove_audio: Joi.alternatives().try(Joi.boolean(), Joi.string().valid('true', 'false')).optional(),
}).unknown(true);

const queryBicycleSchema = Joi.object({
  page: Joi.number().integer().min(1).optional(),
  limit: Joi.number().integer().min(1).max(100).optional(),
  sort_by: Joi.string().valid(...SORT_BY_WHITELIST).optional(),
  sortBy: Joi.string().valid(...SORT_BY_WHITELIST).optional(),
  sort_order: Joi.string().valid('ASC', 'DESC', 'asc', 'desc').optional(),
  sortOrder: Joi.string().valid('ASC', 'DESC', 'asc', 'desc').optional(),

  brand_id: Joi.string().optional(),
  brandId: Joi.string().optional(),
  brand: Joi.string().optional(),
  brands: Joi.string().optional(),
  brand_name: Joi.string().optional(),

  type: Joi.string().optional(),
  type_id: Joi.string().optional(),
  vehicle_type_id: Joi.string().optional(),
  vehicle_type: Joi.string().optional(),
  vehicleType: Joi.string().optional(),

  condition: Joi.string().optional(),

  min_price: Joi.number().min(0).optional(),
  max_price: Joi.number().min(0).optional(),

  state_id: Joi.string().optional(),
  state: Joi.string().optional(),
  district_id: Joi.string().optional(),
  district: Joi.string().optional(),
  city_id: Joi.string().optional(),
  city: Joi.string().optional(),
  location: Joi.string().optional(),

  dealer_id: Joi.string().uuid().optional(),
  user_id: Joi.string().uuid().optional(),
  posted_by: Joi.string().valid('customer', 'dealer', 'all').optional(),
  posted_by_type: Joi.string().valid('customer', 'dealer').optional(),
  b2b_listing: Joi.alternatives().try(Joi.boolean(), Joi.string().valid('true', 'false')).optional(),
  status: Joi.string().valid('active', 'sold', 'expired', 'deleted', 'all').optional(),

  search: Joi.string().max(200).optional(),
  q: Joi.string().max(200).optional(),
}).unknown(false);

const mapToBicycleDbValues = (raw = {}) => {
  const mapped = {};

  const rawBrand = raw.brand_id ?? raw.brand ?? raw.brandName;
  if (rawBrand !== undefined && rawBrand !== '') {
    mapped.brand_input = rawBrand;
  }

  if (raw.brand_name !== undefined) {
    mapped.brand_name = raw.brand_name && String(raw.brand_name).trim() !== '' ? String(raw.brand_name).trim() : null;
  }

  const rawType = raw.vehicle_type_id ?? raw.vehicle_type ?? raw.vehicleType ?? raw.vehicleTypeId ?? raw.type_id ?? raw.type;
  if (rawType !== undefined && rawType !== '') {
    mapped.vehicle_type_id = rawType;
  }

  if (raw.condition !== undefined) {
    mapped.condition = normalizeCondition(raw.condition);
  }

  if (raw.title !== undefined) mapped.title = String(raw.title).trim();
  if (raw.description !== undefined) mapped.description = raw.description ? String(raw.description).trim() : null;
  if (raw.price !== undefined) mapped.price = Number(raw.price);
  if (raw.price_negotiable !== undefined) {
    mapped.price_negotiable = raw.price_negotiable === true || raw.price_negotiable === 'true';
  }
  if (raw.b2b_listing !== undefined) {
    mapped.b2b_listing = raw.b2b_listing === true || raw.b2b_listing === 'true';
  }
  if (raw.state_id !== undefined) mapped.state_id = raw.state_id || null;
  if (raw.district_id !== undefined) mapped.district_id = raw.district_id || null;
  if (raw.city_id !== undefined) mapped.city_id = raw.city_id || null;
  if (raw.status !== undefined) mapped.status = String(raw.status).toLowerCase();
  if (raw.remove_video !== undefined) mapped.remove_video = raw.remove_video;
  if (raw.remove_audio !== undefined) mapped.remove_audio = raw.remove_audio;

  return mapped;
};

module.exports = {
  createBicycleSchema,
  updateBicycleSchema,
  queryBicycleSchema,
  mapToBicycleDbValues,
  normalizeCondition,
  SORT_BY_WHITELIST,
};

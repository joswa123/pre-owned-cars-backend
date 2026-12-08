const Joi = require('joi');

const VEHICLE_CATEGORIES_IN = ['all', 'car', 'cars', 'bike', 'bikes', 'scooty', 'scooter', 'scooters', 'commercial', 'commercials'];
const VEHICLE_CATEGORY_MAP = {
  all: 'all',
  car: 'car',
  cars: 'car',
  bike: 'bike',
  bikes: 'bike',
  scooty: 'scooty',
  scooter: 'scooty',
  scooters: 'scooty',
  commercial: 'commercial',
  commercials: 'commercial',
};

const PART_TYPE_OPTIONS = [
  { slug: 'wheels-and-tyres', name: 'Wheels & Tyres', order: 1 },
  { slug: 'audio-and-other-accessories', name: 'Audio & Other Accessories', order: 2 },
  { slug: 'other-spare-parts', name: 'Other Spare Parts', order: 3 },
];

const PART_TYPE_MAP = {
  'wheels-and-tyres': 'wheels-and-tyres',
  'wheels_and_tyres': 'wheels-and-tyres',
  'wheels & tyres': 'wheels-and-tyres',
  'wheels and tyres': 'wheels-and-tyres',
  'audio-and-other-accessories': 'audio-and-other-accessories',
  'audio_and_other_accessories': 'audio-and-other-accessories',
  'audio & other accessories': 'audio-and-other-accessories',
  'audio and other accessories': 'audio-and-other-accessories',
  'other-spare-parts': 'other-spare-parts',
  'other_spare_parts': 'other-spare-parts',
  'other spare parts': 'other-spare-parts',
  'others': 'other-spare-parts',
  'other': 'other-spare-parts',
};

const PART_TYPE_LABELS = {
  'wheels-and-tyres': 'Wheels & Tyres',
  'audio-and-other-accessories': 'Audio & Other Accessories',
  'other-spare-parts': 'Other Spare Parts',
};

const CONDITIONS_IN = ['new', 'used'];
const STATUS_TYPES_IN = ['active', 'sold', 'deleted', 'expired'];
const SORT_BY_WHITELIST = ['created_at', 'price', 'views_count'];

const optionalHybridId = Joi.alternatives()
  .try(Joi.string().uuid(), Joi.string().trim().min(1).max(100))
  .allow('', null)
  .optional();

const normalizeVehicleCategory = (val) => {
  if (!val) return 'all';
  const lower = String(val).trim().toLowerCase();
  return VEHICLE_CATEGORY_MAP[lower] || null;
};

const normalizePartType = (val) => {
  if (val === undefined || val === null || String(val).trim() === '') return null;
  const lower = String(val).trim().toLowerCase();
  return PART_TYPE_MAP[lower] || null;
};

const normalizeCondition = (val) => {
  if (val === undefined || val === null || String(val).trim() === '') return null;
  const lower = String(val).trim().toLowerCase();
  return CONDITIONS_IN.includes(lower) ? lower : null;
};

const vehicleCategoryValidator = Joi.string()
  .trim()
  .custom((value, helpers) => {
    const lower = value.toLowerCase();
    if (!VEHICLE_CATEGORIES_IN.includes(lower)) {
      return helpers.error('any.only', { valids: ['all', 'car', 'bike', 'scooty', 'commercial'] });
    }
    return value;
  });

const partTypeValidator = Joi.string()
  .trim()
  .custom((value, helpers) => {
    if (!normalizePartType(value)) {
      return helpers.error('any.only', { valids: PART_TYPE_OPTIONS.map((p) => p.slug) });
    }
    return value;
  });

const conditionValidator = Joi.string()
  .trim()
  .custom((value, helpers) => {
    const lower = value.toLowerCase();
    if (!CONDITIONS_IN.includes(lower)) {
      return helpers.error('any.only', { valids: CONDITIONS_IN });
    }
    return value;
  });

const createSparePartSchema = Joi.object({
  part_type: partTypeValidator.optional().allow('', null),
  partType: partTypeValidator.optional().allow('', null),
  type: optionalHybridId,
  type_id: optionalHybridId,

  vehicle_type_id: optionalHybridId,
  vehicle_type: optionalHybridId,
  vehicleType: optionalHybridId,
  vehicleTypeId: optionalHybridId,

  vehicle_category: vehicleCategoryValidator.optional().allow('', null),
  vehicleCategory: vehicleCategoryValidator.optional().allow('', null),
  compatible_category: vehicleCategoryValidator.optional().allow('', null),
  category: vehicleCategoryValidator.optional().allow('', null),

  brand_name: Joi.string().trim().max(100).allow('', null).optional(),
  brandName: Joi.string().trim().max(100).allow('', null).optional(),
  brand: Joi.string().trim().max(100).allow('', null).optional(),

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

  spare_part_id: Joi.string().uuid().optional(),
  primary_image: Joi.string().uri().optional().allow('', null),
  secondary_images: Joi.array().items(Joi.string().uri()).optional(),
  images: Joi.array().items(Joi.string().uri()).optional(),
  video: Joi.any().optional(),
  audio: Joi.any().optional(),
  video_url: Joi.alternatives().try(
    Joi.string().trim().pattern(/^https:\/\/res\.cloudinary\.com\//).message('Video URL must start with https://res.cloudinary.com/'),
    Joi.string().valid('', null)
  ).optional().allow('', null),
  audio_url: Joi.alternatives().try(
    Joi.string().trim().pattern(/^https:\/\/res\.cloudinary\.com\//).message('Audio URL must start with https://res.cloudinary.com/'),
    Joi.string().valid('', null)
  ).optional().allow('', null),
})
  .or('part_type', 'partType', 'type', 'type_id', 'vehicle_type_id', 'vehicle_type', 'vehicleType', 'vehicleTypeId')
  .messages({
    'object.missing': 'Spare part type (part_type or type) is required.',
  })
  .unknown(true);

const updateSparePartSchema = Joi.object({
  part_type: partTypeValidator.optional().allow('', null),
  partType: partTypeValidator.optional().allow('', null),
  type: optionalHybridId,
  type_id: optionalHybridId,

  vehicle_type_id: optionalHybridId,
  vehicle_type: optionalHybridId,
  vehicleType: optionalHybridId,
  vehicleTypeId: optionalHybridId,

  vehicle_category: vehicleCategoryValidator.optional().allow('', null),
  vehicleCategory: vehicleCategoryValidator.optional().allow('', null),
  compatible_category: vehicleCategoryValidator.optional().allow('', null),
  category: vehicleCategoryValidator.optional().allow('', null),

  brand_name: Joi.string().trim().max(100).allow('', null).optional(),
  brandName: Joi.string().trim().max(100).allow('', null).optional(),
  brand: Joi.string().trim().max(100).allow('', null).optional(),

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
  video_url: Joi.alternatives().try(
    Joi.string().trim().pattern(/^https:\/\/res\.cloudinary\.com\//).message('Video URL must start with https://res.cloudinary.com/'),
    Joi.string().valid('', null)
  ).optional().allow('', null),
  audio_url: Joi.alternatives().try(
    Joi.string().trim().pattern(/^https:\/\/res\.cloudinary\.com\//).message('Audio URL must start with https://res.cloudinary.com/'),
    Joi.string().valid('', null)
  ).optional().allow('', null),
  remove_video: Joi.alternatives().try(Joi.boolean(), Joi.string().valid('true', 'false')).optional(),
  remove_audio: Joi.alternatives().try(Joi.boolean(), Joi.string().valid('true', 'false')).optional(),
}).unknown(true);

const querySparePartSchema = Joi.object({
  page: Joi.number().integer().min(1).optional(),
  limit: Joi.number().integer().min(1).max(100).optional(),
  sort_by: Joi.string().valid(...SORT_BY_WHITELIST).optional(),
  sortBy: Joi.string().valid(...SORT_BY_WHITELIST).optional(),
  sort_order: Joi.string().valid('ASC', 'DESC', 'asc', 'desc').optional(),
  sortOrder: Joi.string().valid('ASC', 'DESC', 'asc', 'desc').optional(),

  part_type: Joi.string().optional(),
  partType: Joi.string().optional(),
  type: Joi.string().optional(),
  type_id: Joi.string().optional(),
  vehicle_type_id: Joi.string().optional(),
  vehicle_type: Joi.string().optional(),
  vehicleType: Joi.string().optional(),
  types: Joi.string().optional(),

  vehicle_category: Joi.string().optional(),
  vehicleCategory: Joi.string().optional(),
  compatible_category: Joi.string().optional(),
  category: Joi.string().optional(),
  include_universal: Joi.alternatives().try(Joi.boolean(), Joi.string().valid('true', 'false')).optional(),

  condition: Joi.string().optional(),
  brand_name: Joi.string().optional(),
  brand: Joi.string().optional(),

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

const mapToSparePartDbValues = (raw = {}) => {
  const mapped = {};

  const explicitPartType = raw.part_type ?? raw.partType;
  const fallbackTypeAsPart = raw.type ?? raw.type_id;
  if (explicitPartType !== undefined) {
    mapped.part_type = normalizePartType(explicitPartType);
  } else if (fallbackTypeAsPart !== undefined && normalizePartType(fallbackTypeAsPart)) {
    mapped.part_type = normalizePartType(fallbackTypeAsPart);
  }

  const rawVehicleType = raw.vehicle_type_id ?? raw.vehicle_type ?? raw.vehicleType ?? raw.vehicleTypeId;
  if (rawVehicleType !== undefined) {
    if (normalizePartType(rawVehicleType) && !mapped.part_type) {
      mapped.part_type = normalizePartType(rawVehicleType);
    } else {
      mapped.vehicle_type_id = rawVehicleType;
    }
  } else if (fallbackTypeAsPart !== undefined && !normalizePartType(fallbackTypeAsPart)) {
    mapped.vehicle_type_id = fallbackTypeAsPart;
  }

  const rawVcat = raw.vehicle_category ?? raw.vehicleCategory ?? raw.compatible_category ?? raw.category;
  if (rawVcat !== undefined) {
    mapped.vehicle_category = rawVcat === '' || rawVcat === null ? 'all' : normalizeVehicleCategory(rawVcat);
  }

  const rawBrandName = raw.brand_name ?? raw.brandName ?? raw.brand;
  if (rawBrandName !== undefined) {
    mapped.brand_name = rawBrandName && String(rawBrandName).trim() !== '' ? String(rawBrandName).trim() : null;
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
  createSparePartSchema,
  updateSparePartSchema,
  querySparePartSchema,
  mapToSparePartDbValues,
  normalizeVehicleCategory,
  normalizePartType,
  normalizeCondition,
  PART_TYPE_OPTIONS,
  PART_TYPE_LABELS,
  SORT_BY_WHITELIST,
};

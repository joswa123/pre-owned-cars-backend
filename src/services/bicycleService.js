const {
  Bicycle,
  BicycleImage,
  User,
  DealerProfile,
  Brand,
  BrandType,
  CarType,
  Category,
  State,
  District,
  City,
  Wishlist,
  Lead,
  View,
} = require('../models');
const { Op, Sequelize } = require('sequelize');
const { AppError } = require('../utils/errorHandler');
const sequelize = require('../config/database');
const redisClient = require('../config/redis');
const notificationQueue = require('../queues/notificationQueue');
const { generateUniqueSlug } = require('../utils/slugify');
const {
  extractPublicIdFromUrl,
  getOptimizedCloudinaryUrl,
  deleteCloudinaryMedia,
} = require('../utils/cloudinaryHelper');
const {
  mapToBicycleDbValues,
  normalizeCondition,
  SORT_BY_WHITELIST,
} = require('../validations/bicycleValidation');
const { MAX_BICYCLE_IMAGES } = require('../middlewares/upload');
const { findCategoryBySlug } = require('../utils/categoryResolver');

const BICYCLE_TYPE_CACHE = { ts: 0, value: null };
const BICYCLE_TYPE_TTL_MS = 60 * 1000;

const isUuid = (val) =>
  typeof val === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(val.trim());

const clearCache = async (key) => {
  try {
    if (redisClient.isOpen) await redisClient.del(key);
  } catch (err) {
    console.error('Redis clear cache error in bicycleService:', err);
  }
};

const clearCachePattern = async (pattern) => {
  try {
    if (redisClient.isOpen) {
      for await (const chunk of redisClient.scanIterator({ MATCH: pattern, COUNT: 100 })) {
        const batch = Array.isArray(chunk) ? chunk.filter(Boolean) : (chunk ? [chunk] : []);
        if (batch.length > 0) await redisClient.del(batch);
      }
    }
  } catch (err) {
    console.error(`Redis clear pattern error for ${pattern}:`, err);
  }
};

const invalidateBicycleCaches = async (bicycleId = null, userId = null) => {
  BICYCLE_TYPE_CACHE.value = null;
  BICYCLE_TYPE_CACHE.ts = 0;
  try {
    if (bicycleId) await clearCache(`bicycle:${bicycleId}`);
    await clearCachePattern('bicycle:*');
    await clearCachePattern('bicycles:*');
    await clearCachePattern('dealer:*');
    await clearCachePattern('global_search:*');

    const { clearCache: clearHttpCache } = require('../middlewares/cacheMiddleware');
    await clearHttpCache('/api/v1/bicycles');
    await clearHttpCache('/api/bicycles');
    await clearHttpCache('/api/v1/search');

    if (userId) {
      const dashboardService = require('./dashboardService');
      await dashboardService.invalidateDashboardCache(userId);
    }
  } catch (err) {
    console.error('Bicycle cache invalidation error:', err);
  }
};

const getBicycleCategoryAndTypes = async (transaction = null) => {
  if (!transaction && BICYCLE_TYPE_CACHE.value && Date.now() - BICYCLE_TYPE_CACHE.ts < BICYCLE_TYPE_TTL_MS) {
    return BICYCLE_TYPE_CACHE.value;
  }

  const category = await findCategoryBySlug('bicycles', {
    attributes: ['id', 'name', 'slug'],
    ...(transaction ? { transaction } : {}),
  });

  if (!category) {
    const empty = { category: null, types: [], typeIds: [] };
    if (!transaction) {
      BICYCLE_TYPE_CACHE.value = empty;
      BICYCLE_TYPE_CACHE.ts = Date.now();
    }
    return empty;
  }

  const types = await CarType.findAll({
    where: { is_active: true, category_id: category.id },
    attributes: ['id', 'name', 'slug', 'icon_url', 'order'],
    order: [['order', 'ASC'], ['name', 'ASC']],
    ...(transaction ? { transaction } : {}),
  });

  const result = {
    category,
    types,
    typeIds: types.map((t) => t.id),
  };

  if (!transaction) {
    BICYCLE_TYPE_CACHE.value = result;
    BICYCLE_TYPE_CACHE.ts = Date.now();
  }
  return result;
};

/**
 * Strictly resolves allowed bicycle brand IDs via brand_types junction table (+ direct type_id fallback).
 */
const getAllowedBicycleBrandIds = async (targetTypeIds = [], transaction = null) => {
  if (!targetTypeIds || targetTypeIds.length === 0) return [];
  const [mappedBrandTypes, directTypedBrands] = await Promise.all([
    BrandType.findAll({
      attributes: ['brand_id'],
      where: { type_id: targetTypeIds },
      raw: true,
      ...(transaction ? { transaction } : {}),
    }),
    Brand.findAll({
      attributes: ['id'],
      where: { type_id: targetTypeIds, is_active: true },
      raw: true,
      ...(transaction ? { transaction } : {}),
    }),
  ]);
  return Array.from(new Set([
    ...mappedBrandTypes.map((b) => b.brand_id),
    ...directTypedBrands.map((b) => b.id),
  ]));
};

const resolveBicycleVehicleType = async (rawType, transaction = null) => {
  const { category, types } = await getBicycleCategoryAndTypes(transaction);
  if (!category || types.length === 0) {
    throw new AppError('Bicycles category/type not configured in database', 500);
  }
  if (!rawType) return types[0];

  const trimmed = String(rawType).trim();
  const match = types.find((t) =>
    isUuid(trimmed)
      ? t.id === trimmed
      : (t.slug.toLowerCase() === trimmed.toLowerCase() || t.name.toLowerCase() === trimmed.toLowerCase())
  );
  if (!match) {
    throw new AppError(`Invalid bicycle vehicle type: ${trimmed}`, 400);
  }
  return match;
};

const resolveBicycleBrand = async (rawBrand, typeIds = [], transaction = null) => {
  if (!rawBrand) return null;
  const trimmed = String(rawBrand).trim();
  const allowedBrandIds = await getAllowedBicycleBrandIds(typeIds, transaction);
  if (allowedBrandIds.length === 0) {
    throw new AppError('No bicycle brands configured in database', 500);
  }

  let brandWhere;
  if (isUuid(trimmed)) {
    brandWhere = { id: trimmed, is_active: true };
  } else if (/^\d+$/.test(trimmed)) {
    brandWhere = { external_id: parseInt(trimmed, 10), is_active: true };
  } else {
    const cleanName = trimmed.replace(/-/g, ' ').toLowerCase();
    brandWhere = {
      is_active: true,
      [Op.or]: [
        sequelize.where(sequelize.fn('LOWER', sequelize.col('name')), trimmed.toLowerCase()),
        sequelize.where(sequelize.fn('LOWER', sequelize.col('name')), cleanName),
        { slug: trimmed.toLowerCase() },
      ],
    };
  }

  const brand = await Brand.findOne({
    where: brandWhere,
    ...(transaction ? { transaction } : {}),
  });

  if (!brand || !allowedBrandIds.includes(brand.id)) {
    throw new AppError(`Invalid bicycle brand: ${trimmed}`, 400);
  }
  return brand;
};

const resolveLocationIdsByNames = async (filters = {}) => {
  const locationFilters = {};

  if (filters.state_id && isUuid(filters.state_id)) {
    locationFilters.state_id = filters.state_id;
  } else if (filters.state || (filters.state_id && !isUuid(filters.state_id))) {
    const stName = String(filters.state || filters.state_id).trim();
    const st = await State.findOne({ where: { name: { [Op.like]: `%${stName}%` } } });
    if (st) locationFilters.state_id = st.id;
  }

  if (filters.district_id && isUuid(filters.district_id)) {
    locationFilters.district_id = filters.district_id;
  } else if (filters.district || (filters.district_id && !isUuid(filters.district_id))) {
    const distName = String(filters.district || filters.district_id).trim();
    const dist = await District.findOne({ where: { name: { [Op.like]: `%${distName}%` } } });
    if (dist) locationFilters.district_id = dist.id;
  }

  if (filters.city_id && isUuid(filters.city_id)) {
    locationFilters.city_id = filters.city_id;
  } else if (filters.city || filters.location || (filters.city_id && !isUuid(filters.city_id))) {
    const cName = String(filters.city || filters.location || filters.city_id).trim();
    const ct = await City.findOne({ where: { name: { [Op.like]: `%${cName}%` } } });
    if (ct) {
      locationFilters.city_id = ct.id;
    } else if (filters.location) {
      const dist = await District.findOne({ where: { name: { [Op.like]: `%${cName}%` } } });
      if (dist) locationFilters.district_id = dist.id;
      else {
        const st = await State.findOne({ where: { name: { [Op.like]: `%${cName}%` } } });
        if (st) locationFilters.state_id = st.id;
      }
    }
  }

  return locationFilters;
};

const sellerInclude = {
  model: User,
  as: 'seller',
  attributes: ['id', 'full_name', 'phone', 'email', 'role', 'city', 'state', 'profile_picture'],
  include: [
    { model: District, as: 'district', attributes: ['name'] },
    { model: DealerProfile, as: 'dealerProfile', attributes: ['company_name'] },
  ],
};

const bicycleIncludeList = [
  { model: Brand, as: 'brand', attributes: ['id', 'name', 'slug', 'logo'] },
  { model: CarType, as: 'vehicleType', attributes: ['id', 'name', 'slug'] },
  { model: State, as: 'state', attributes: ['id', 'name'] },
  { model: District, as: 'district', attributes: ['id', 'name'] },
  { model: City, as: 'city', attributes: ['id', 'name'] },
  {
    model: BicycleImage,
    as: 'images',
    attributes: ['id', 'image_url', 'public_id', 'is_primary', 'sort_order'],
    required: false,
  },
  sellerInclude,
];

const maskPhone = (phone) => {
  if (!phone) return null;
  const str = String(phone).trim();
  if (str.length <= 4) return '******';
  return '*'.repeat(str.length - 4) + str.slice(-4);
};

const maskEmail = (email) => {
  if (!email) return null;
  const str = String(email).trim();
  const parts = str.split('@');
  if (parts.length < 2) return '******';
  const name = parts[0];
  const domain = parts[1];
  const maskedName = name.length <= 2 ? '*'.repeat(name.length) : name[0] + '*'.repeat(Math.max(name.length - 2, 1)) + name[name.length - 1];
  return `${maskedName}@${domain}`;
};

const getFileUrl = (f) => {
  if (!f) return null;
  const url = typeof f === 'string' ? f : (f.path || f.secure_url || f.url);
  if (typeof url === 'string') {
    const clean = url.trim();
    if (clean.startsWith('https://res.cloudinary.com/') || clean.startsWith('http://res.cloudinary.com/')) {
      return clean.replace('http://', 'https://');
    }
  }
  return null;
};

const getFilePublicId = (f, url) => {
  if (f && typeof f === 'object') {
    if (f.filename && typeof f.filename === 'string' && !f.filename.includes('\\') && !f.filename.includes('/uploads/')) {
      return f.filename;
    }
    if (f.public_id && typeof f.public_id === 'string') {
      return f.public_id;
    }
  }
  return extractPublicIdFromUrl(url);
};

const transformBicycle = (item, viewerUser = null) => {
  if (!item) return null;
  const raw = typeof item.toJSON === 'function' ? item.toJSON() : { ...item };
  const rawImages = raw.images || [];

  const validImages = [];
  for (const img of rawImages) {
    const rawUrl = img.image_url;
    if (!rawUrl || typeof rawUrl !== 'string') continue;
    let url = rawUrl.trim();
    if (url.startsWith('http://res.cloudinary.com/')) {
      url = url.replace('http://', 'https://');
    }
    if (url.startsWith('https://res.cloudinary.com/')) {
      validImages.push({
        id: img.id,
        image_url: getOptimizedCloudinaryUrl(url, 'detail'),
        thumbnail_url: getOptimizedCloudinaryUrl(url, 'thumbnail'),
        original_url: url,
        public_id: img.public_id || extractPublicIdFromUrl(url),
        is_primary: Boolean(img.is_primary),
        sort_order: img.sort_order || 0,
      });
    }
  }

  validImages.sort((a, b) => {
    if (a.is_primary && !b.is_primary) return -1;
    if (!a.is_primary && b.is_primary) return 1;
    return (a.sort_order || 0) - (b.sort_order || 0);
  });

  const primaryObj = validImages.find((img) => img.is_primary) || validImages[0] || null;
  const primaryUrl = primaryObj ? primaryObj.original_url : null;
  const secondaryUrls = validImages.filter((i) => i !== primaryObj).map((i) => i.original_url);

  const isOwner = viewerUser && viewerUser.id === raw.user_id;
  const isAdmin = viewerUser && viewerUser.role === 'admin';
  const showPrivateContact = Boolean(viewerUser);

  const rawSeller = raw.seller ? { ...raw.seller } : null;
  if (rawSeller) {
    if (!showPrivateContact && !isOwner && !isAdmin) {
      rawSeller.phone = maskPhone(rawSeller.phone);
      rawSeller.email = maskEmail(rawSeller.email);
    }
    rawSeller.city = rawSeller.district?.name || rawSeller.city || null;
    rawSeller.company_name = rawSeller.dealerProfile?.company_name || null;
  }

  const locationParts = [];
  if (raw.city?.name) locationParts.push(raw.city.name);
  if (raw.district?.name) locationParts.push(raw.district.name);
  if (raw.state?.name) locationParts.push(raw.state.name);

  const isExpired = raw.created_at && (Date.now() - new Date(raw.created_at).getTime()) > 90 * 24 * 60 * 60 * 1000;
  const displayBrandName = raw.brand?.name || raw.brand_name || null;

  return {
    id: raw.id,
    target_type: 'bicycle',
    category: 'bicycles',
    user_id: raw.user_id,
    brand_id: raw.brand_id,
    brandName: displayBrandName,
    brand_name: raw.brand_name || raw.brand?.name || null,
    brandSlug: raw.brand?.slug || null,
    brand: raw.brand ? {
      id: raw.brand.id,
      name: raw.brand.name,
      slug: raw.brand.slug,
      logo: raw.brand.logo || null,
      logo_url: raw.brand.logo || null,
    } : null,
    vehicle_type_id: raw.vehicle_type_id || null,
    vehicleTypeName: raw.vehicleType?.name || 'Bicycles',
    vehicleType: raw.vehicleType || null,
    condition: raw.condition || null,
    title: raw.title,
    description: raw.description || null,
    price: raw.price !== null && raw.price !== undefined ? Number(raw.price) : raw.price,
    price_negotiable: Boolean(raw.price_negotiable),
    state_id: raw.state_id,
    stateName: raw.state?.name || null,
    state: raw.state || null,
    district_id: raw.district_id,
    districtName: raw.district?.name || null,
    district: raw.district || null,
    city_id: raw.city_id,
    cityName: raw.city?.name || null,
    city: raw.city || null,
    location_text: locationParts.length > 0 ? locationParts.join(', ') : null,
    posted_by_type: raw.posted_by_type,
    b2b_listing: Boolean(raw.b2b_listing),
    status: raw.status,
    slug: raw.slug,
    views_count: raw.views_count || 0,
    is_featured: Boolean(raw.is_featured),
    featured_until: raw.featured_until || null,
    approved_at: raw.approved_at || null,
    approved_by: raw.approved_by || null,
    rejection_reason: raw.rejection_reason || null,
    primary_image: primaryUrl,
    primary_image_url: primaryObj ? primaryObj.image_url : null,
    primary_thumbnail_url: primaryObj ? primaryObj.thumbnail_url : null,
    secondary_images: secondaryUrls,
    images: validImages,
    video_url: raw.video_url ? getFileUrl(raw.video_url) : null,
    audio_url: raw.audio_url ? getFileUrl(raw.audio_url) : null,
    seller: rawSeller,
    created_at: raw.created_at,
    updated_at: raw.updated_at,
    is_expired: Boolean(isExpired),
  };
};

exports.transformBicycle = transformBicycle;

const enrichBicyclesMetadata = async (bicycles, viewerUserId = null) => {
  if (!Array.isArray(bicycles) || bicycles.length === 0) return bicycles;
  const ids = bicycles.map((b) => b.id).filter(Boolean);
  if (ids.length === 0) return bicycles;

  const [wishlistCounts, userWishlists, leadCounts] = await Promise.all([
    Wishlist.findAll({
      attributes: ['target_id', [Sequelize.fn('COUNT', Sequelize.col('id')), 'count']],
      where: { target_type: 'bicycle', target_id: ids },
      group: ['target_id'],
      raw: true,
    }),
    viewerUserId
      ? Wishlist.findAll({
          attributes: ['target_id'],
          where: { user_id: viewerUserId, target_type: 'bicycle', target_id: ids },
          raw: true,
        })
      : Promise.resolve([]),
    Lead.findAll({
      attributes: ['target_id', [Sequelize.fn('COUNT', Sequelize.col('id')), 'count']],
      where: { target_type: 'bicycle', target_id: ids },
      group: ['target_id'],
      raw: true,
    }),
  ]);

  const wishlistCountMap = {};
  wishlistCounts.forEach((r) => { wishlistCountMap[r.target_id] = parseInt(r.count, 10) || 0; });
  const userWishlistSet = new Set(userWishlists.map((w) => w.target_id));
  const leadCountMap = {};
  leadCounts.forEach((r) => { leadCountMap[r.target_id] = parseInt(r.count, 10) || 0; });

  return bicycles.map((b) => {
    const isWishlisted = viewerUserId ? userWishlistSet.has(b.id) : false;
    return {
      ...b,
      is_wishlisted: isWishlisted,
      isWishlist: isWishlisted,
      wishlist_count: wishlistCountMap[b.id] || 0,
      leads_count: leadCountMap[b.id] || 0,
    };
  });
};

exports.createBicycle = async (userId, userRole, rawData, files) => {
  const transaction = await sequelize.transaction();
  const createdUploads = [];

  try {
    const user = await User.findByPk(userId, { transaction });
    if (!user) throw new AppError('User not found', 404);

    const mapped = mapToBicycleDbValues(rawData);
    const { typeIds } = await getBicycleCategoryAndTypes(transaction);

    const resolvedVehicleType = await resolveBicycleVehicleType(mapped.vehicle_type_id, transaction);
    const resolvedBrand = await resolveBicycleBrand(mapped.brand_input, typeIds, transaction);
    if (!resolvedBrand) {
      throw new AppError('Brand is required for bicycle listing.', 400);
    }

    let stateId = mapped.state_id || user.state_id || null;
    let districtId = mapped.district_id || user.district_id || null;
    let cityId = mapped.city_id || user.city_id || null;

    if (cityId) {
      const city = await City.findByPk(cityId, { transaction });
      if (city) {
        if (!districtId && city.district_id) districtId = city.district_id;
        if (!stateId && city.state_id) stateId = city.state_id;
      } else {
        cityId = null;
      }
    }

    if (districtId && !stateId) {
      const dist = await District.findByPk(districtId, { transaction });
      if (dist && dist.state_id) stateId = dist.state_id;
    }

    const bicycleId = rawData.bicycle_id || undefined;
    const slug = await generateUniqueSlug(Bicycle, mapped.title, null, transaction);

    let videoUrl = null;
    let audioUrl = null;
    if (files?.video?.[0]) {
      videoUrl = getFileUrl(files.video[0]);
      if (videoUrl) createdUploads.push({ pid: getFilePublicId(files.video[0], videoUrl), resourceType: 'video' });
    } else if (rawData.video_url) {
      videoUrl = getFileUrl(rawData.video_url);
    }

    if (files?.audio?.[0]) {
      audioUrl = getFileUrl(files.audio[0]);
      if (audioUrl) createdUploads.push({ pid: getFilePublicId(files.audio[0], audioUrl), resourceType: 'video' });
    } else if (rawData.audio_url) {
      audioUrl = getFileUrl(rawData.audio_url);
    }

    const customBrandName = mapped.brand_name || (resolvedBrand.name === 'Other Brands' ? null : resolvedBrand.name);

    const bicycle = await Bicycle.create({
      ...(bicycleId ? { id: bicycleId } : {}),
      user_id: userId,
      brand_id: resolvedBrand.id,
      brand_name: customBrandName,
      vehicle_type_id: resolvedVehicleType.id,
      condition: mapped.condition || null,
      title: mapped.title,
      description: mapped.description || null,
      video_url: videoUrl,
      audio_url: audioUrl,
      price: mapped.price,
      price_negotiable: Boolean(mapped.price_negotiable),
      state_id: stateId,
      district_id: districtId,
      city_id: cityId,
      posted_by_type: userRole === 'dealer' ? 'dealer' : 'customer',
      b2b_listing: userRole === 'dealer' ? Boolean(mapped.b2b_listing) : false,
      status: 'active',
      slug,
    }, { transaction });

    const incomingImages = [];
    const primaryFile = files?.primary_image?.[0];
    if (primaryFile) {
      const url = getFileUrl(primaryFile);
      if (url) {
        const pid = getFilePublicId(primaryFile, url);
        incomingImages.push({ url, pid, is_primary: true, sort_order: 0 });
        createdUploads.push({ pid, resourceType: 'image' });
      }
    } else if (rawData.primary_image) {
      const url = getFileUrl(rawData.primary_image);
      if (url) incomingImages.push({ url, pid: extractPublicIdFromUrl(url), is_primary: true, sort_order: 0 });
    }

    const secFiles = [].concat(files?.secondary_images || [], files?.images || []);
    secFiles.forEach((f) => {
      const url = getFileUrl(f);
      if (url) {
        const pid = getFilePublicId(f, url);
        incomingImages.push({ url, pid, is_primary: incomingImages.length === 0, sort_order: incomingImages.length });
        createdUploads.push({ pid, resourceType: 'image' });
      }
    });

    const bodyImages = [].concat(rawData.secondary_images || [], rawData.images || []);
    bodyImages.forEach((u) => {
      if (typeof u === 'string' && u.trim() !== '') {
        const url = getFileUrl(u);
        if (url) {
          incomingImages.push({ url, pid: extractPublicIdFromUrl(url), is_primary: incomingImages.length === 0, sort_order: incomingImages.length });
        }
      }
    });

    if (incomingImages.length === 0) {
      throw new AppError('At least one image is required to post a bicycle listing.', 400);
    }

    if (incomingImages.length > MAX_BICYCLE_IMAGES) {
      throw new AppError(`Maximum ${MAX_BICYCLE_IMAGES} images allowed per bicycle.`, 400);
    }

    await BicycleImage.bulkCreate(
      incomingImages.map((img, idx) => ({
        bicycle_id: bicycle.id,
        image_url: img.url,
        public_id: img.pid,
        is_primary: idx === 0 ? true : img.is_primary,
        sort_order: idx,
      })),
      { transaction }
    );

    await transaction.commit();

    notificationQueue.add({ bicycleId: bicycle.id }).catch((err) => {
      console.error('Requirement matching queue error on createBicycle:', err);
    });

    await invalidateBicycleCaches(bicycle.id, userId);
    return await exports.getBicycleById(bicycle.id, { id: userId, role: userRole });
  } catch (err) {
    await transaction.rollback();
    for (const item of createdUploads) {
      if (item?.pid) {
        try { await deleteCloudinaryMedia(item.pid, item.resourceType || 'image'); } catch (e) {}
      }
    }
    throw err;
  }
};

exports.getBicycles = async (filters = {}, page = 1, limit = 20, sortBy = 'created_at', sortOrder = 'DESC', viewerUserId = null, viewerRole = null) => {
  const pageNum = Math.max(parseInt(page, 10) || 1, 1);
  const limitNum = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 100);
  const offset = (pageNum - 1) * limitNum;

  const where = {};
  const statusFilter = filters.status ? String(filters.status).toLowerCase() : 'active';
  if (statusFilter !== 'all') {
    where.status = statusFilter;
  } else {
    where.status = { [Op.ne]: 'deleted' };
  }

  // Strictly scoped Brands Filter (only bicycle brands mapped via brand_types)
  const rawBrands = filters.brands || filters.brand_id || filters.brandId || filters.brand;
  if (rawBrands) {
    const items = (Array.isArray(rawBrands) ? rawBrands : String(rawBrands).split(','))
      .map((s) => String(s).trim())
      .filter(Boolean);

    if (items.length > 0) {
      const { typeIds } = await getBicycleCategoryAndTypes();
      const allowedBrandIds = await getAllowedBicycleBrandIds(typeIds);
      const matchedBrandIds = [];

      for (const item of items) {
        if (isUuid(item)) {
          if (allowedBrandIds.includes(item)) matchedBrandIds.push(item);
        } else {
          const clean = item.replace(/-/g, ' ').toLowerCase();
          const b = await Brand.findOne({
            where: {
              id: { [Op.in]: allowedBrandIds.length > 0 ? allowedBrandIds : ['__none__'] },
              [Op.or]: [
                sequelize.where(sequelize.fn('LOWER', sequelize.col('name')), item.toLowerCase()),
                sequelize.where(sequelize.fn('LOWER', sequelize.col('name')), clean),
                { slug: item.toLowerCase() },
                ...(/^\d+$/.test(item) ? [{ external_id: parseInt(item, 10) }] : []),
              ],
            },
            attributes: ['id'],
          });
          if (b) matchedBrandIds.push(b.id);
        }
      }

      where.brand_id = matchedBrandIds.length === 0
        ? '__invalid__'
        : (matchedBrandIds.length === 1 ? matchedBrandIds[0] : { [Op.in]: matchedBrandIds });
    }
  }

  // Vehicle Type Filter (strictly scoped to Bicycles category types)
  const rawType = filters.vehicle_type_id || filters.vehicle_type || filters.vehicleType || filters.type_id || filters.type;
  if (rawType) {
    const { types } = await getBicycleCategoryAndTypes();
    const trimmed = String(rawType).trim();
    const matched = types.find((t) =>
      isUuid(trimmed)
        ? t.id === trimmed
        : (t.slug.toLowerCase() === trimmed.toLowerCase() || t.name.toLowerCase() === trimmed.toLowerCase())
    );
    where.vehicle_type_id = matched ? matched.id : '__invalid__';
  }

  // Condition filter (new | used)
  if (filters.condition) {
    const conds = (Array.isArray(filters.condition) ? filters.condition : String(filters.condition).split(','))
      .map((s) => normalizeCondition(s))
      .filter(Boolean);
    where.condition = conds.length > 0 ? (conds.length === 1 ? conds[0] : { [Op.in]: conds }) : '__invalid__';
  }

  if (filters.brand_name) {
    where.brand_name = { [Op.like]: `%${String(filters.brand_name).trim()}%` };
  }

  // Price filter
  if (filters.min_price !== undefined || filters.max_price !== undefined) {
    where.price = {};
    if (filters.min_price !== undefined && filters.min_price !== '') where.price[Op.gte] = Number(filters.min_price);
    if (filters.max_price !== undefined && filters.max_price !== '') where.price[Op.lte] = Number(filters.max_price);
  }

  // Location filters (by UUID or name/search)
  const resolvedLoc = await resolveLocationIdsByNames(filters);
  if (resolvedLoc.state_id) where.state_id = resolvedLoc.state_id;
  if (resolvedLoc.district_id) where.district_id = resolvedLoc.district_id;
  if (resolvedLoc.city_id) where.city_id = resolvedLoc.city_id;

  if (filters.dealer_id || filters.user_id) {
    where.user_id = filters.dealer_id || filters.user_id;
  }

  if (filters.posted_by && filters.posted_by !== 'all') {
    where.posted_by_type = filters.posted_by;
  } else if (filters.posted_by_type) {
    where.posted_by_type = filters.posted_by_type;
  }

  if (filters.b2b_listing !== undefined) {
    where.b2b_listing = filters.b2b_listing === true || filters.b2b_listing === 'true';
  }

  // Keyword Search across title, description, custom brand_name & Brand.name
  const searchTerm = (filters.search || filters.q || '').trim();
  if (searchTerm) {
    const tokens = searchTerm.split(/\s+/).map((s) => s.trim()).filter(Boolean).slice(0, 5);
    where[Op.and] = where[Op.and] || [];
    for (const tok of tokens) {
      where[Op.and].push({
        [Op.or]: [
          { title: { [Op.like]: `%${tok}%` } },
          { description: { [Op.like]: `%${tok}%` } },
          { brand_name: { [Op.like]: `%${tok}%` } },
          sequelize.literal(`EXISTS (SELECT 1 FROM brands b WHERE b.id = Bicycle.brand_id AND b.name LIKE ${sequelize.escape(`%${tok}%`)})`),
        ],
      });
    }
  }

  const cleanSortBy = SORT_BY_WHITELIST.includes(sortBy) ? sortBy : 'created_at';
  const cleanSortOrder = String(sortOrder).toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

  const { count, rows } = await Bicycle.findAndCountAll({
    where,
    include: bicycleIncludeList,
    distinct: true,
    col: 'id',
    order: [[cleanSortBy, cleanSortOrder], ['created_at', 'DESC']],
    limit: limitNum,
    offset,
  });

  const viewer = viewerUserId ? { id: viewerUserId, role: viewerRole } : null;
  const formatted = rows.map((r) => transformBicycle(r, viewer));
  const bicycles = await enrichBicyclesMetadata(formatted, viewerUserId);

  return {
    bicycles,
    vehicles: bicycles,
    pagination: {
      page: pageNum,
      limit: limitNum,
      total: count,
      totalPages: Math.ceil(count / limitNum) || 1,
    },
  };
};

exports.getBicycleById = async (idOrSlug, viewerUser = null) => {
  const where = isUuid(idOrSlug) ? { id: idOrSlug } : { slug: idOrSlug };
  const bicycle = await Bicycle.findOne({
    where,
    include: bicycleIncludeList,
  });
  if (!bicycle) throw new AppError('Bicycle listing not found', 404);

  const formatted = transformBicycle(bicycle, viewerUser);
  const enriched = await enrichBicyclesMetadata([formatted], viewerUser?.id || null);
  return enriched[0];
};

exports.getSellerBicycles = async (sellerId, query = {}, viewerUser = null) => {
  const pageNum = Math.max(parseInt(query.page, 10) || 1, 1);
  const limitNum = Math.min(Math.max(parseInt(query.limit, 10) || 20, 1), 100);
  const offset = (pageNum - 1) * limitNum;

  const where = { user_id: sellerId };
  if (query.status && query.status !== 'all') {
    where.status = String(query.status).toLowerCase();
  } else {
    where.status = { [Op.ne]: 'deleted' };
  }

  const rawBrand = query.brand_id || query.brandId || query.brand;
  if (rawBrand) {
    const { typeIds } = await getBicycleCategoryAndTypes();
    try {
      const b = await resolveBicycleBrand(rawBrand, typeIds);
      where.brand_id = b.id;
    } catch (e) {
      where.brand_id = '__invalid__';
    }
  }

  const rawCond = query.condition;
  if (rawCond) {
    const c = normalizeCondition(rawCond);
    where.condition = c || '__invalid__';
  }

  const { count, rows } = await Bicycle.unscoped().findAndCountAll({
    where,
    include: bicycleIncludeList,
    distinct: true,
    col: 'id',
    order: [['created_at', 'DESC']],
    limit: limitNum,
    offset,
  });

  const formatted = rows.map((r) => transformBicycle(r, viewerUser || { id: sellerId }));
  const bicycles = await enrichBicyclesMetadata(formatted, viewerUser?.id || sellerId);

  return {
    bicycles,
    vehicles: bicycles,
    pagination: {
      page: pageNum,
      limit: limitNum,
      total: count,
      totalPages: Math.ceil(count / limitNum) || 1,
    },
  };
};

exports.updateBicycle = async (id, userId, userRole, rawData, files) => {
  const bicycle = await Bicycle.findByPk(id);
  if (!bicycle) throw new AppError('Bicycle listing not found', 404);
  if (bicycle.user_id !== userId && userRole !== 'admin') {
    throw new AppError('You are not authorized to update this bicycle listing', 403);
  }

  const transaction = await sequelize.transaction();
  const createdUploads = [];

  try {
    const mapped = mapToBicycleDbValues(rawData);
    const updates = {};
    const { typeIds } = await getBicycleCategoryAndTypes(transaction);

    if (mapped.brand_input !== undefined) {
      const resolvedBrand = await resolveBicycleBrand(mapped.brand_input, typeIds, transaction);
      updates.brand_id = resolvedBrand.id;
      if (mapped.brand_name === undefined && resolvedBrand.name !== 'Other Brands') {
        updates.brand_name = resolvedBrand.name;
      }
    }
    if (mapped.vehicle_type_id) {
      const vt = await resolveBicycleVehicleType(mapped.vehicle_type_id, transaction);
      updates.vehicle_type_id = vt.id;
    }
    if (mapped.brand_name !== undefined) updates.brand_name = mapped.brand_name;
    if (mapped.condition !== undefined) updates.condition = mapped.condition;
    if (mapped.title !== undefined) updates.title = mapped.title;
    if (mapped.description !== undefined) updates.description = mapped.description;
    if (mapped.price !== undefined) updates.price = mapped.price;
    if (mapped.price_negotiable !== undefined) updates.price_negotiable = mapped.price_negotiable;
    if (mapped.b2b_listing !== undefined) updates.b2b_listing = mapped.b2b_listing;
    if (mapped.status !== undefined) updates.status = mapped.status;

    if (mapped.city_id !== undefined || mapped.district_id !== undefined || mapped.state_id !== undefined) {
      let sId = mapped.state_id !== undefined ? mapped.state_id : bicycle.state_id;
      let dId = mapped.district_id !== undefined ? mapped.district_id : bicycle.district_id;
      let cId = mapped.city_id !== undefined ? mapped.city_id : bicycle.city_id;
      if (cId) {
        const c = await City.findByPk(cId, { transaction });
        if (c) {
          dId = dId || c.district_id;
          sId = sId || c.state_id;
        }
      }
      updates.state_id = sId;
      updates.district_id = dId;
      updates.city_id = cId;
    }

    if (files?.video?.[0]) {
      const vidUrl = getFileUrl(files.video[0]);
      if (vidUrl) {
        updates.video_url = vidUrl;
        createdUploads.push({ pid: getFilePublicId(files.video[0], vidUrl), resourceType: 'video' });
      }
    } else if (mapped.remove_video === true || mapped.remove_video === 'true') {
      updates.video_url = null;
    } else if (rawData.video_url !== undefined) {
      updates.video_url = rawData.video_url ? getFileUrl(rawData.video_url) : null;
    }

    if (files?.audio?.[0]) {
      const audUrl = getFileUrl(files.audio[0]);
      if (audUrl) {
        updates.audio_url = audUrl;
        createdUploads.push({ pid: getFilePublicId(files.audio[0], audUrl), resourceType: 'video' });
      }
    } else if (mapped.remove_audio === true || mapped.remove_audio === 'true') {
      updates.audio_url = null;
    } else if (rawData.audio_url !== undefined) {
      updates.audio_url = rawData.audio_url ? getFileUrl(rawData.audio_url) : null;
    }

    if (Object.keys(updates).length > 0) {
      await bicycle.update(updates, { transaction });
    }

    let removeIds = [];
    if (rawData.remove_image_ids) {
      removeIds = Array.isArray(rawData.remove_image_ids)
        ? rawData.remove_image_ids
        : String(rawData.remove_image_ids).split(',').map((s) => s.trim()).filter(Boolean);
    }

    if (removeIds.length > 0) {
      const toRemove = await BicycleImage.findAll({
        where: { id: { [Op.in]: removeIds }, bicycle_id: bicycle.id },
        transaction,
      });
      for (const img of toRemove) {
        if (img.public_id) {
          try { await deleteCloudinaryMedia(img.public_id); } catch (e) {}
        }
      }
      await BicycleImage.destroy({
        where: { id: { [Op.in]: removeIds }, bicycle_id: bicycle.id },
        transaction,
      });
    }

    const newImages = [];
    const primaryFile = files?.primary_image?.[0];
    if (primaryFile) {
      const url = getFileUrl(primaryFile);
      if (url) {
        const pid = getFilePublicId(primaryFile, url);
        newImages.push({ url, pid, is_primary: true });
        createdUploads.push({ pid, resourceType: 'image' });
      }
    } else if (rawData.primary_image) {
      const url = getFileUrl(rawData.primary_image);
      if (url) newImages.push({ url, pid: extractPublicIdFromUrl(url), is_primary: true });
    }

    const secFiles = [].concat(files?.secondary_images || [], files?.images || []);
    secFiles.forEach((f) => {
      const url = getFileUrl(f);
      if (url) {
        const pid = getFilePublicId(f, url);
        newImages.push({ url, pid, is_primary: false });
        createdUploads.push({ pid, resourceType: 'image' });
      }
    });

    if (newImages.length > 0) {
      const currentCount = await BicycleImage.count({ where: { bicycle_id: bicycle.id }, transaction });
      if (currentCount + newImages.length > MAX_BICYCLE_IMAGES) {
        throw new AppError(`Maximum ${MAX_BICYCLE_IMAGES} images allowed per bicycle.`, 400);
      }
      if (newImages.some((i) => i.is_primary)) {
        await BicycleImage.update({ is_primary: false }, { where: { bicycle_id: bicycle.id }, transaction });
      }
      await BicycleImage.bulkCreate(
        newImages.map((img, i) => ({
          bicycle_id: bicycle.id,
          image_url: img.url,
          public_id: img.pid,
          is_primary: img.is_primary || (currentCount === 0 && i === 0),
          sort_order: currentCount + i,
        })),
        { transaction }
      );
    }

    if (rawData.primary_image_id) {
      await BicycleImage.update({ is_primary: false }, { where: { bicycle_id: bicycle.id }, transaction });
      await BicycleImage.update(
        { is_primary: true },
        { where: { id: rawData.primary_image_id, bicycle_id: bicycle.id }, transaction }
      );
    }

    await transaction.commit();

    if (bicycle.status === 'active') {
      notificationQueue.add({ bicycleId: bicycle.id }).catch(() => {});
    }

    await invalidateBicycleCaches(bicycle.id, bicycle.user_id);
    return await exports.getBicycleById(bicycle.id, { id: userId, role: userRole });
  } catch (err) {
    await transaction.rollback();
    for (const item of createdUploads) {
      if (item?.pid) {
        try { await deleteCloudinaryMedia(item.pid, item.resourceType || 'image'); } catch (e) {}
      }
    }
    throw err;
  }
};

exports.markAsSold = async (id, userId, userRole) => {
  const bicycle = await Bicycle.findByPk(id);
  if (!bicycle) throw new AppError('Bicycle listing not found', 404);
  if (bicycle.user_id !== userId && userRole !== 'admin') {
    throw new AppError('You are not authorized to modify this bicycle listing', 403);
  }
  await bicycle.update({ status: 'sold' });
  await invalidateBicycleCaches(bicycle.id, bicycle.user_id);
  return await exports.getBicycleById(bicycle.id, { id: userId, role: userRole });
};

exports.deleteBicycle = async (id, userId, userRole) => {
  const bicycle = await Bicycle.findByPk(id);
  if (!bicycle) throw new AppError('Bicycle listing not found', 404);
  if (bicycle.user_id !== userId && userRole !== 'admin') {
    throw new AppError('You are not authorized to delete this bicycle listing', 403);
  }
  await bicycle.update({ status: 'deleted', deleted_at: new Date() });
  await invalidateBicycleCaches(bicycle.id, bicycle.user_id);
  return { message: 'Bicycle listing deleted successfully.' };
};

exports.addImages = async (id, userId, userRole, files, body) => {
  const bicycle = await Bicycle.findByPk(id, { include: [{ model: BicycleImage, as: 'images' }] });
  if (!bicycle) throw new AppError('Bicycle listing not found', 404);
  if (bicycle.user_id !== userId && userRole !== 'admin') {
    throw new AppError('Unauthorized to modify bicycle images', 403);
  }

  const incoming = [];
  const fileList = [].concat(files?.primary_image || [], files?.secondary_images || [], files?.images || []);
  fileList.forEach((f) => {
    const u = getFileUrl(f);
    if (u) incoming.push({ url: u, pid: getFilePublicId(f, u) });
  });
  const bodyUrls = [].concat(body?.images || [], body?.secondary_images || []);
  bodyUrls.forEach((u) => {
    if (typeof u === 'string' && u.trim() !== '') {
      const cleanU = getFileUrl(u);
      if (cleanU) incoming.push({ url: cleanU, pid: extractPublicIdFromUrl(cleanU) });
    }
  });

  if (incoming.length === 0) throw new AppError('No valid images provided.', 400);

  const existingCount = bicycle.images?.length || 0;
  if (existingCount + incoming.length > MAX_BICYCLE_IMAGES) {
    throw new AppError(`Maximum ${MAX_BICYCLE_IMAGES} images allowed. Currently have ${existingCount}.`, 400);
  }

  const hasPrimary = bicycle.images?.some((img) => img.is_primary);
  const created = await BicycleImage.bulkCreate(
    incoming.map((item, idx) => ({
      bicycle_id: bicycle.id,
      image_url: item.url,
      public_id: item.pid,
      is_primary: !hasPrimary && idx === 0,
      sort_order: existingCount + idx,
    }))
  );

  await invalidateBicycleCaches(bicycle.id, bicycle.user_id);
  return created;
};

exports.deleteImage = async (id, imageId, userId, userRole) => {
  const bicycle = await Bicycle.findByPk(id, { include: [{ model: BicycleImage, as: 'images' }] });
  if (!bicycle) throw new AppError('Bicycle listing not found', 404);
  if (bicycle.user_id !== userId && userRole !== 'admin') {
    throw new AppError('Unauthorized to delete bicycle image', 403);
  }

  const target = bicycle.images?.find((img) => img.id === imageId);
  if (!target) throw new AppError('Image not found on this bicycle listing', 404);
  if ((bicycle.images?.length || 0) <= 1) {
    throw new AppError('Cannot delete the only remaining image on a listing.', 400);
  }

  const wasPrimary = target.is_primary;
  if (target.public_id) {
    try { await deleteCloudinaryMedia(target.public_id); } catch (e) {}
  }
  await target.destroy();

  if (wasPrimary) {
    const nextImg = await BicycleImage.findOne({ where: { bicycle_id: bicycle.id }, order: [['sort_order', 'ASC']] });
    if (nextImg) await nextImg.update({ is_primary: true });
  }

  await invalidateBicycleCaches(bicycle.id, bicycle.user_id);
  return { success: true, message: 'Image deleted.' };
};

exports.setPrimaryImage = async (id, imageId, userId, userRole) => {
  const bicycle = await Bicycle.findByPk(id, { include: [{ model: BicycleImage, as: 'images' }] });
  if (!bicycle) throw new AppError('Bicycle listing not found', 404);
  if (bicycle.user_id !== userId && userRole !== 'admin') {
    throw new AppError('Unauthorized to modify primary image', 403);
  }

  const target = bicycle.images?.find((img) => img.id === imageId);
  if (!target) throw new AppError('Image not found on this bicycle listing', 404);

  await BicycleImage.update({ is_primary: false }, { where: { bicycle_id: bicycle.id } });
  await target.update({ is_primary: true });
  await invalidateBicycleCaches(bicycle.id, bicycle.user_id);
  return { success: true, message: 'Primary image updated.' };
};

const updateBicycleMediaField = async (id, userId, userRole, field, file, isDelete = false) => {
  const bicycle = await Bicycle.findByPk(id);
  if (!bicycle) throw new AppError('Bicycle listing not found', 404);
  if (bicycle.user_id !== userId && userRole !== 'admin') {
    throw new AppError(`Unauthorized to modify bicycle ${field}`, 403);
  }

  const column = `${field}_url`;
  if (isDelete) {
    if (bicycle[column]) {
      const oldPid = extractPublicIdFromUrl(bicycle[column]);
      if (oldPid) {
        try { await deleteCloudinaryMedia(oldPid, 'video'); } catch (e) {}
      }
    }
    await bicycle.update({ [column]: null });
    await invalidateBicycleCaches(bicycle.id, bicycle.user_id);
    return { [column]: null, message: `${field === 'video' ? 'Video' : 'Audio'} removed successfully.` };
  }

  const url = getFileUrl(file);
  if (!url) throw new AppError(`Invalid ${field} upload`, 400);
  if (bicycle[column] && bicycle[column] !== url) {
    const oldPid = extractPublicIdFromUrl(bicycle[column]);
    if (oldPid) {
      try { await deleteCloudinaryMedia(oldPid, 'video'); } catch (e) {}
    }
  }
  await bicycle.update({ [column]: url });
  await invalidateBicycleCaches(bicycle.id, bicycle.user_id);
  return { [column]: url };
};

exports.uploadVideo = (id, userId, userRole, file) => updateBicycleMediaField(id, userId, userRole, 'video', file, false);
exports.uploadAudio = (id, userId, userRole, file) => updateBicycleMediaField(id, userId, userRole, 'audio', file, false);
exports.deleteVideo = (id, userId, userRole) => updateBicycleMediaField(id, userId, userRole, 'video', null, true);
exports.deleteAudio = (id, userId, userRole) => updateBicycleMediaField(id, userId, userRole, 'audio', null, true);

exports.getSimilarBicycles = async (idOrSlug, limit = 4, viewerUserId = null) => {
  const whereRef = isUuid(idOrSlug) ? { id: idOrSlug } : { slug: idOrSlug };
  const ref = await Bicycle.findOne({ where: whereRef });
  if (!ref) throw new AppError('Bicycle listing not found', 404);

  const minP = Number(ref.price) * 0.6;
  const maxP = Number(ref.price) * 1.4;

  const rows = await Bicycle.findAll({
    where: {
      id: { [Op.ne]: ref.id },
      status: 'active',
      [Op.or]: [
        { brand_id: ref.brand_id },
        { price: { [Op.between]: [minP, maxP] } },
      ],
    },
    include: bicycleIncludeList,
    order: [['created_at', 'DESC']],
    limit: parseInt(limit, 10) || 4,
  });

  const formatted = rows.map((r) => transformBicycle(r, viewerUserId ? { id: viewerUserId } : null));
  return await enrichBicyclesMetadata(formatted, viewerUserId);
};

exports.getRecommendedBicycles = async (excludeId = null, limit = 4, viewerUserId = null) => {
  const where = { status: 'active' };
  if (excludeId && isUuid(excludeId)) where.id = { [Op.ne]: excludeId };

  const rows = await Bicycle.findAll({
    where,
    include: bicycleIncludeList,
    order: [['views_count', 'DESC'], ['created_at', 'DESC']],
    limit: parseInt(limit, 10) || 4,
  });

  const formatted = rows.map((r) => transformBicycle(r, viewerUserId ? { id: viewerUserId } : null));
  return await enrichBicyclesMetadata(formatted, viewerUserId);
};

exports.getSimilarRecommended = async (id = null, limit = 4, viewerUserId = null) => {
  const [similar, recommended] = await Promise.all([
    id ? exports.getSimilarBicycles(id, limit, viewerUserId) : Promise.resolve([]),
    exports.getRecommendedBicycles(id, limit, viewerUserId),
  ]);
  return { similar, recommended };
};

/**
 * Strictly returns Bicycle brands (mapped via brand_types to Bicycles category car_types) with active bicycle listing counts.
 */
exports.getBicycleBrandsWithCounts = async (options = {}) => {
  const includeEmpty =
    options.include_empty !== false &&
    options.include_empty !== 'false' &&
    options.includeEmpty !== false &&
    options.includeEmpty !== 'false';
  const vehicleTypeId = options.vehicle_type_id || options.vehicleTypeId || options.type_id || options.type || null;
  const conditionFilter = normalizeCondition(options.condition);
  const { state_id, district_id, city_id, min_price, max_price, posted_by_type } = options;

  const cacheKey = `bicycles:brands:with_counts:type=${vehicleTypeId || 'all'}:cond=${conditionFilter || 'all'}:empty=${includeEmpty}:st=${state_id || ''}:dt=${district_id || ''}:ct=${city_id || ''}:min=${min_price || ''}:max=${max_price || ''}:pb=${posted_by_type || ''}`;
  try {
    if (redisClient?.isOpen) {
      const cached = await redisClient.get(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    }
  } catch (err) {}

  const { types, typeIds } = await getBicycleCategoryAndTypes();
  let scopedTypeIds = typeIds;
  if (vehicleTypeId) {
    const trimmed = String(vehicleTypeId).trim();
    const matched = types.find((t) =>
      isUuid(trimmed)
        ? t.id === trimmed
        : (t.slug.toLowerCase() === trimmed.toLowerCase() || t.name.toLowerCase() === trimmed.toLowerCase())
    );
    scopedTypeIds = matched ? [matched.id] : [];
  }

  if (scopedTypeIds.length === 0) return [];

  const allowedBrandIds = await getAllowedBicycleBrandIds(scopedTypeIds);
  if (allowedBrandIds.length === 0) return [];

  const countWhere = {
    status: 'active',
    deleted_at: null,
    brand_id: { [Op.in]: allowedBrandIds },
  };
  if (vehicleTypeId) {
    countWhere.vehicle_type_id = scopedTypeIds.length === 1 ? scopedTypeIds[0] : { [Op.in]: scopedTypeIds };
  }
  if (conditionFilter) countWhere.condition = conditionFilter;
  if (state_id) countWhere.state_id = state_id;
  if (district_id) countWhere.district_id = district_id;
  if (city_id) countWhere.city_id = city_id;
  if (posted_by_type) countWhere.posted_by_type = posted_by_type;
  if (min_price || max_price) {
    countWhere.price = {};
    if (min_price) countWhere.price[Op.gte] = Number(min_price);
    if (max_price) countWhere.price[Op.lte] = Number(max_price);
  }

  const [brands, activeCounts] = await Promise.all([
    Brand.findAll({
      where: { id: { [Op.in]: allowedBrandIds }, is_active: true },
      order: [['name', 'ASC']],
    }),
    Bicycle.findAll({
      attributes: ['brand_id', [Sequelize.fn('COUNT', Sequelize.col('id')), 'count']],
      where: countWhere,
      group: ['brand_id'],
      raw: true,
    }),
  ]);

  const countMap = {};
  activeCounts.forEach((c) => {
    countMap[c.brand_id] = parseInt(c.count, 10) || 0;
  });

  let result = brands.map((b) => {
    const cnt = countMap[b.id] || 0;
    return {
      id: b.id,
      name: b.name,
      slug: b.slug,
      logo: b.logo || null,
      logo_url: b.logo || b.logoUrl || null,
      bicycle_count: cnt,
      cycle_count: cnt,
      count: cnt,
      vehicles_count: cnt,
    };
  });

  if (!includeEmpty) {
    result = result.filter((b) => b.bicycle_count > 0);
  }

  result.sort((a, b) => (b.bicycle_count - a.bicycle_count) || a.name.localeCompare(b.name));

  try {
    if (result.length > 0 && redisClient?.isOpen) {
      await redisClient.setEx(cacheKey, 300, JSON.stringify(result));
    }
  } catch (err) {}

  return result;
};

/**
 * Returns a specific bicycle brand + all matching active bicycles under that brand.
 * Supports UUID, slug (e.g. 'trek'), or name.
 */
exports.getBicyclesByBrand = async (
  brandIdentifier,
  filters = {},
  page = 1,
  limit = 20,
  sortBy = 'created_at',
  sortOrder = 'DESC',
  viewerUserId = null,
  viewerRole = null
) => {
  const rawIdent = String(brandIdentifier || '').trim();
  if (!rawIdent) {
    throw new AppError('Brand identifier is required', 400);
  }

  const { typeIds } = await getBicycleCategoryAndTypes();
  const allowedBrandIds = await getAllowedBicycleBrandIds(typeIds);
  if (allowedBrandIds.length === 0) {
    throw new AppError('Bicycle brand catalog not initialized', 404);
  }

  const lower = rawIdent.toLowerCase();
  const brand = await Brand.findOne({
    where: {
      [Op.and]: [
        { id: { [Op.in]: allowedBrandIds }, is_active: true },
        isUuid(rawIdent)
          ? { id: rawIdent }
          : {
              [Op.or]: [
                { slug: lower },
                Sequelize.where(Sequelize.fn('LOWER', Sequelize.col('name')), lower),
              ],
            },
      ],
    },
  });

  if (!brand) {
    throw new AppError('Bicycle brand not found', 404);
  }

  const result = await exports.getBicycles(
    { ...filters, brand_id: brand.id },
    page,
    limit,
    sortBy,
    sortOrder,
    viewerUserId,
    viewerRole
  );

  const totalCount = result.pagination?.total || 0;
  return {
    brand: {
      id: brand.id,
      name: brand.name,
      slug: brand.slug,
      logo: brand.logo || null,
      logo_url: brand.logo || brand.logoUrl || null,
      bicycle_count: totalCount,
      cycle_count: totalCount,
      count: totalCount,
    },
    bicycles: result.bicycles,
    cycles: result.bicycles,
    vehicles: result.bicycles,
    pagination: result.pagination,
  };
};

exports.getBicycleTypesWithCounts = async (options = {}) => {
  const includeEmpty =
    options.include_empty !== false &&
    options.include_empty !== 'false' &&
    options.includeEmpty !== false &&
    options.includeEmpty !== 'false';

  const { types, typeIds } = await getBicycleCategoryAndTypes();
  const counts = typeIds.length > 0
    ? await Bicycle.findAll({
        attributes: ['vehicle_type_id', [Sequelize.fn('COUNT', Sequelize.col('id')), 'count']],
        where: { status: 'active', deleted_at: null, vehicle_type_id: { [Op.in]: typeIds } },
        group: ['vehicle_type_id'],
        raw: true,
      })
    : [];

  const countMap = {};
  counts.forEach((c) => { countMap[c.vehicle_type_id] = parseInt(c.count, 10) || 0; });

  let result = types.map((t) => {
    const cnt = countMap[t.id] || 0;
    return {
      id: t.id,
      name: t.name,
      slug: t.slug,
      icon_url: t.icon_url || null,
      order: t.order !== undefined ? t.order : 999,
      bicycle_count: cnt,
      vehicles_count: cnt,
    };
  });

  if (!includeEmpty) {
    result = result.filter((t) => t.bicycle_count > 0);
  }
  return result;
};

exports.getBicycleFiltersMetadata = async (options = {}) => {
  const [brands, types, priceBounds] = await Promise.all([
    exports.getBicycleBrandsWithCounts({ include_empty: true, ...options }),
    exports.getBicycleTypesWithCounts({ include_empty: true }),
    Bicycle.findOne({
      attributes: [
        [Sequelize.fn('MIN', Sequelize.col('price')), 'min_price'],
        [Sequelize.fn('MAX', Sequelize.col('price')), 'max_price'],
      ],
      where: { status: 'active' },
      raw: true,
    }),
  ]);

  return {
    brands,
    types,
    conditions: [
      { value: 'new', label: 'New' },
      { value: 'used', label: 'Used' },
    ],
    price_range: {
      min: priceBounds?.min_price ? Number(priceBounds.min_price) : 0,
      max: priceBounds?.max_price ? Number(priceBounds.max_price) : 0,
    },
  };
};

exports.recordView = async (idOrSlug, userId = null) => {
  const where = isUuid(idOrSlug) ? { id: idOrSlug } : { slug: idOrSlug };
  const bicycle = await Bicycle.findOne({ where });
  if (!bicycle) throw new AppError('Bicycle listing not found', 404);

  if (userId) {
    const existing = await View.findOne({
      where: { target_type: 'bicycle', target_id: bicycle.id, user_id: userId },
    });
    if (!existing) {
      await View.create({ target_type: 'bicycle', target_id: bicycle.id, user_id: userId, car_id: null });
      await bicycle.increment('views_count', { by: 1 });
    }
  } else {
    await View.create({ target_type: 'bicycle', target_id: bicycle.id, user_id: null, car_id: null });
    await bicycle.increment('views_count', { by: 1 });
  }

  await invalidateBicycleCaches(bicycle.id, bicycle.user_id);
  return { views_count: (bicycle.views_count || 0) + 1 };
};

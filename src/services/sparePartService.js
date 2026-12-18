const {
  SparePart,
  SparePartImage,
  User,
  DealerProfile,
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
  mapToSparePartDbValues,
  normalizeVehicleCategory,
  normalizePartType,
  normalizeCondition,
  PART_TYPE_OPTIONS,
  PART_TYPE_LABELS,
  SORT_BY_WHITELIST,
} = require('../validations/sparePartValidation');
const { MAX_SPARE_PART_IMAGES } = require('../middlewares/upload');
const { findCategoryBySlug } = require('../utils/categoryResolver');

const SPARE_TYPE_CACHE = { ts: 0, value: null };
const SPARE_TYPE_TTL_MS = 60 * 1000;

const isUuid = (val) =>
  typeof val === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(val.trim());

const clearCache = async (key) => {
  try {
    if (redisClient.isOpen) await redisClient.del(key);
  } catch (err) {
    console.error('Redis clear cache error in sparePartService:', err);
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

const invalidateSparePartCaches = async (sparePartId = null, userId = null) => {
  SPARE_TYPE_CACHE.value = null;
  SPARE_TYPE_CACHE.ts = 0;
  try {
    if (sparePartId) await clearCache(`spare_part:${sparePartId}`);
    await clearCachePattern('spare_part:*');
    await clearCachePattern('spare_parts:*');
    await clearCachePattern('dealer:*');
    await clearCachePattern('global_search:*');

    const { clearCache: clearHttpCache } = require('../middlewares/cacheMiddleware');
    await clearHttpCache('/api/v1/spare-parts');
    await clearHttpCache('/api/spare-parts');
    await clearHttpCache('/api/v1/search');

    if (userId) {
      const dashboardService = require('./dashboardService');
      await dashboardService.invalidateDashboardCache(userId);
    }
  } catch (err) {
    console.error('SparePart cache invalidation error:', err);
  }
};

const getSparePartCategoryAndTypes = async (transaction = null) => {
  if (!transaction && SPARE_TYPE_CACHE.value && Date.now() - SPARE_TYPE_CACHE.ts < SPARE_TYPE_TTL_MS) {
    return SPARE_TYPE_CACHE.value;
  }

  const category = await findCategoryBySlug('spare-parts', {
    attributes: ['id', 'name', 'slug'],
    ...(transaction ? { transaction } : {}),
  });

  if (!category) {
    const empty = { category: null, types: [], typeIds: [] };
    if (!transaction) {
      SPARE_TYPE_CACHE.value = empty;
      SPARE_TYPE_CACHE.ts = Date.now();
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
    SPARE_TYPE_CACHE.value = result;
    SPARE_TYPE_CACHE.ts = Date.now();
  }
  return result;
};

const resolveSparePartTypeId = async (rawType, transaction = null) => {
  if (!rawType) return null;
  const trimmed = String(rawType).trim();
  const { category, types } = await getSparePartCategoryAndTypes(transaction);
  if (!category) throw new AppError('Spare parts category not configured in database', 500);

  const normalizedSlug = normalizeVehicleCategory(trimmed);
  const match = types.find((t) =>
    isUuid(trimmed)
      ? t.id === trimmed
      : (t.slug.toLowerCase() === trimmed.toLowerCase() ||
         t.name.toLowerCase() === trimmed.toLowerCase() ||
         (normalizedSlug && normalizeVehicleCategory(t.slug) === normalizedSlug))
  );

  if (!match) {
    throw new AppError(`Invalid spare part vehicle category type: ${trimmed}`, 400);
  }
  return match;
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

const sparePartIncludeList = [
  { model: CarType, as: 'vehicleType', attributes: ['id', 'name', 'slug'] },
  { model: State, as: 'state', attributes: ['id', 'name'] },
  { model: District, as: 'district', attributes: ['id', 'name'] },
  { model: City, as: 'city', attributes: ['id', 'name'] },
  {
    model: SparePartImage,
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

const transformSparePart = (part, viewerUser = null) => {
  if (!part) return null;
  const raw = typeof part.toJSON === 'function' ? part.toJSON() : { ...part };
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

  return {
    id: raw.id,
    target_type: 'spare_part',
    category: 'spare-parts',
    user_id: raw.user_id,
    vehicle_type_id: raw.vehicle_type_id,
    type_id: raw.vehicle_type_id,
    part_type: raw.part_type || null,
    partTypeName: raw.part_type ? (PART_TYPE_LABELS[raw.part_type] || raw.part_type) : null,
    typeName: raw.part_type ? (PART_TYPE_LABELS[raw.part_type] || raw.part_type) : (raw.vehicleType?.name || null),
    typeSlug: raw.part_type || raw.vehicleType?.slug || null,
    vehicleTypeName: raw.vehicleType?.name || null,
    vehicleType: raw.vehicleType || null,
    vehicle_category: raw.vehicle_category || 'all',
    brand_name: raw.brand_name || null,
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

exports.transformSparePart = transformSparePart;

const enrichSparePartsMetadata = async (parts, viewerUserId = null) => {
  if (!Array.isArray(parts) || parts.length === 0) return parts;
  const partIds = parts.map((p) => p.id).filter(Boolean);
  if (partIds.length === 0) return parts;

  const [wishlistCounts, userWishlists, leadCounts] = await Promise.all([
    Wishlist.findAll({
      attributes: ['target_id', [Sequelize.fn('COUNT', Sequelize.col('id')), 'count']],
      where: { target_type: 'spare_part', target_id: partIds },
      group: ['target_id'],
      raw: true,
    }),
    viewerUserId
      ? Wishlist.findAll({
          attributes: ['target_id'],
          where: { user_id: viewerUserId, target_type: 'spare_part', target_id: partIds },
          raw: true,
        })
      : Promise.resolve([]),
    Lead.findAll({
      attributes: ['target_id', [Sequelize.fn('COUNT', Sequelize.col('id')), 'count']],
      where: { target_type: 'spare_part', target_id: partIds },
      group: ['target_id'],
      raw: true,
    }),
  ]);

  const wishlistCountMap = {};
  wishlistCounts.forEach((r) => { wishlistCountMap[r.target_id] = parseInt(r.count, 10) || 0; });
  const userWishlistSet = new Set(userWishlists.map((w) => w.target_id));
  const leadCountMap = {};
  leadCounts.forEach((r) => { leadCountMap[r.target_id] = parseInt(r.count, 10) || 0; });

  return parts.map((p) => {
    const isWishlisted = viewerUserId ? userWishlistSet.has(p.id) : false;
    return {
      ...p,
      is_wishlisted: isWishlisted,
      isWishlist: isWishlisted,
      wishlist_count: wishlistCountMap[p.id] || 0,
      leads_count: leadCountMap[p.id] || 0,
    };
  });
};

exports.createSparePart = async (userId, userRole, rawData, files) => {
  const transaction = await sequelize.transaction();
  const createdUploads = [];

  try {
    const user = await User.findByPk(userId, { transaction });
    if (!user) throw new AppError('User not found', 404);

    const mapped = mapToSparePartDbValues(rawData);
    let resolvedVehicleType = null;
    if (mapped.vehicle_type_id) {
      resolvedVehicleType = await resolveSparePartTypeId(mapped.vehicle_type_id, transaction);
    }

    if (rawData.vehicle_category || rawData.vehicleCategory || rawData.compatible_category || rawData.category) {
      if (!mapped.vehicle_category) {
        throw new AppError('Invalid vehicle_category. Must be one of: all, car, bike, scooty, commercial', 400);
      }
    }

    let finalVehicleCategory = mapped.vehicle_category || 'all';
    if (resolvedVehicleType && (!mapped.vehicle_category || finalVehicleCategory === 'all')) {
      finalVehicleCategory = normalizeVehicleCategory(resolvedVehicleType.slug) || 'all';
    } else if (!resolvedVehicleType && finalVehicleCategory !== 'all') {
      const { types } = await getSparePartCategoryAndTypes(transaction);
      resolvedVehicleType = types.find((t) => normalizeVehicleCategory(t.slug) === finalVehicleCategory) || null;
    }

    if (!mapped.part_type && !resolvedVehicleType) {
      throw new AppError('Spare part type (part_type) is required. Valid options: wheels-and-tyres, audio-and-other-accessories, other-spare-parts', 400);
    }
    const finalPartType = mapped.part_type || 'other-spare-parts';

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

    const sparePartId = rawData.spare_part_id || undefined;
    const slug = await generateUniqueSlug(SparePart, mapped.title, null, transaction);

    let videoUrl = null;
    let audioUrl = null;
    if (files?.video?.[0]) {
      videoUrl = getFileUrl(files.video[0]);
      if (videoUrl) createdUploads.push(getFilePublicId(files.video[0], videoUrl));
    } else if (rawData.video_url) {
      videoUrl = getFileUrl(rawData.video_url);
    }

    if (files?.audio?.[0]) {
      audioUrl = getFileUrl(files.audio[0]);
      if (audioUrl) createdUploads.push(getFilePublicId(files.audio[0], audioUrl));
    } else if (rawData.audio_url) {
      audioUrl = getFileUrl(rawData.audio_url);
    }

    const part = await SparePart.create({
      ...(sparePartId ? { id: sparePartId } : {}),
      user_id: userId,
      vehicle_type_id: resolvedVehicleType ? resolvedVehicleType.id : null,
      part_type: finalPartType,
      vehicle_category: finalVehicleCategory,
      brand_name: mapped.brand_name || null,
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
        createdUploads.push(pid);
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
        createdUploads.push(pid);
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
      throw new AppError('At least one image is required to post a spare part listing.', 400);
    }

    if (incomingImages.length > MAX_SPARE_PART_IMAGES) {
      throw new AppError(`Maximum ${MAX_SPARE_PART_IMAGES} images allowed per spare part.`, 400);
    }

    await SparePartImage.bulkCreate(
      incomingImages.map((img, idx) => ({
        spare_part_id: part.id,
        image_url: img.url,
        public_id: img.pid,
        is_primary: idx === 0 ? true : img.is_primary,
        sort_order: idx,
      })),
      { transaction }
    );

    await transaction.commit();

    notificationQueue.add({ sparePartId: part.id }).catch((err) => {
      console.error('Requirement matching queue error on createSparePart:', err);
    });

    await invalidateSparePartCaches(part.id, userId);
    return await exports.getSparePartById(part.id, { id: userId, role: userRole });
  } catch (err) {
    await transaction.rollback();
    for (const pid of createdUploads) {
      if (pid) {
        try { await deleteCloudinaryMedia(pid); } catch (e) {}
      }
    }
    throw err;
  }
};

exports.getSpareParts = async (filters = {}, page = 1, limit = 20, sortBy = 'created_at', sortOrder = 'DESC', viewerUserId = null, viewerRole = null) => {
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

  // Filter by Part Type (wheels-and-tyres | audio-and-other-accessories | other-spare-parts)
  const rawPartType = filters.part_type || filters.partType;
  if (rawPartType) {
    const vals = (Array.isArray(rawPartType) ? rawPartType : String(rawPartType).split(','))
      .map((s) => normalizePartType(s))
      .filter(Boolean);
    where.part_type = vals.length > 0 ? (vals.length === 1 ? vals[0] : { [Op.in]: vals }) : null;
  }

  // Filter by Type alias: could be part_type slug/label OR CarType UUID/slug/name (Cars, Bikes, Scooty, Commercial)
  const rawType = filters.vehicle_type_id || filters.type_id || filters.type || filters.types || filters.vehicle_type || filters.vehicleType;
  if (rawType) {
    const { types } = await getSparePartCategoryAndTypes();
    const vals = (Array.isArray(rawType) ? rawType : String(rawType).split(',')).map((s) => s.trim()).filter(Boolean);
    const matchedPartTypes = [];
    const matchedVtIds = [];
    for (const v of vals) {
      const pt = normalizePartType(v);
      if (pt) {
        matchedPartTypes.push(pt);
        continue;
      }
      const normalizedVcat = normalizeVehicleCategory(v);
      const found = types.find((t) =>
        isUuid(v)
          ? t.id === v
          : (t.slug.toLowerCase() === v.toLowerCase() ||
             t.name.toLowerCase() === v.toLowerCase() ||
             (normalizedVcat && normalizeVehicleCategory(t.slug) === normalizedVcat))
      );
      if (found) matchedVtIds.push(found.id);
    }
    if (matchedPartTypes.length > 0 && !where.part_type) {
      where.part_type = matchedPartTypes.length === 1 ? matchedPartTypes[0] : { [Op.in]: matchedPartTypes };
    }
    if (matchedVtIds.length > 0) {
      where.vehicle_type_id = matchedVtIds.length === 1 ? matchedVtIds[0] : { [Op.in]: matchedVtIds };
    } else if (matchedPartTypes.length === 0) {
      where.vehicle_type_id = null;
    }
  }

  // Filter by vehicle_category (car | bike | scooty | commercial | all)
  const rawVcat = filters.vehicle_category || filters.vehicleCategory || filters.compatible_category || filters.category;
  if (rawVcat && String(rawVcat).toLowerCase() !== 'all') {
    const normalizedVcat = normalizeVehicleCategory(rawVcat);
    if (!normalizedVcat) {
      where.vehicle_category = '__invalid__';
    } else if (filters.include_universal === true || filters.include_universal === 'true') {
      where.vehicle_category = { [Op.in]: [normalizedVcat, 'all'] };
    } else {
      where.vehicle_category = normalizedVcat;
    }
  }

  // Condition filter (new | used)
  if (filters.condition) {
    const conds = (Array.isArray(filters.condition) ? filters.condition : String(filters.condition).split(','))
      .map((s) => normalizeCondition(s))
      .filter(Boolean);
    if (conds.length > 0) {
      where.condition = conds.length === 1 ? conds[0] : { [Op.in]: conds };
    } else {
      where.condition = '__invalid__';
    }
  }

  // Brand name filter
  const rawBrand = filters.brand_name || filters.brand;
  if (rawBrand) {
    where.brand_name = { [Op.like]: `%${String(rawBrand).trim()}%` };
  }

  // Price filter
  if (filters.min_price !== undefined || filters.max_price !== undefined) {
    where.price = {};
    if (filters.min_price !== undefined && filters.min_price !== '') where.price[Op.gte] = Number(filters.min_price);
    if (filters.max_price !== undefined && filters.max_price !== '') where.price[Op.lte] = Number(filters.max_price);
  }

  // Location filters
  if (filters.state_id) where.state_id = filters.state_id;
  if (filters.district_id) where.district_id = filters.district_id;
  if (filters.city_id) where.city_id = filters.city_id;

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

  // Keyword Search (token-aware across title, description, brand_name)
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
        ],
      });
    }
  }

  const cleanSortBy = SORT_BY_WHITELIST.includes(sortBy) ? sortBy : 'created_at';
  const cleanSortOrder = String(sortOrder).toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

  const { count, rows } = await SparePart.findAndCountAll({
    where,
    include: sparePartIncludeList,
    distinct: true,
    col: 'id',
    order: [[cleanSortBy, cleanSortOrder], ['created_at', 'DESC']],
    limit: limitNum,
    offset,
  });

  const viewer = viewerUserId ? { id: viewerUserId, role: viewerRole } : null;
  const formatted = rows.map((r) => transformSparePart(r, viewer));
  const spareParts = await enrichSparePartsMetadata(formatted, viewerUserId);

  return {
    spare_parts: spareParts,
    spareParts,
    pagination: {
      page: pageNum,
      limit: limitNum,
      total: count,
      totalPages: Math.ceil(count / limitNum) || 1,
    },
  };
};

exports.getSparePartById = async (idOrSlug, viewerUser = null) => {
  const where = isUuid(idOrSlug) ? { id: idOrSlug } : { slug: idOrSlug };
  const part = await SparePart.findOne({
    where,
    include: sparePartIncludeList,
  });
  if (!part) throw new AppError('Spare part listing not found', 404);

  const formatted = transformSparePart(part, viewerUser);
  const enriched = await enrichSparePartsMetadata([formatted], viewerUser?.id || null);
  return enriched[0];
};

exports.getSellerSpareParts = async (sellerId, query = {}, viewerUser = null) => {
  const pageNum = Math.max(parseInt(query.page, 10) || 1, 1);
  const limitNum = Math.min(Math.max(parseInt(query.limit, 10) || 20, 1), 100);
  const offset = (pageNum - 1) * limitNum;

  const where = { user_id: sellerId };
  if (query.status && query.status !== 'all') {
    where.status = String(query.status).toLowerCase();
  } else {
    where.status = { [Op.ne]: 'deleted' };
  }

  const rawPartType = query.part_type || query.partType;
  if (rawPartType) {
    const pt = normalizePartType(rawPartType);
    where.part_type = pt || '__invalid__';
  }

  const rawType = query.vehicle_type_id || query.type_id || query.type || query.vehicle_type;
  if (rawType) {
    const pt = normalizePartType(rawType);
    if (pt) {
      where.part_type = pt;
    } else {
      const { types } = await getSparePartCategoryAndTypes();
      const trimmed = String(rawType).trim();
      const matched = types.find((t) =>
        isUuid(trimmed)
          ? t.id === trimmed
          : (t.slug.toLowerCase() === trimmed.toLowerCase() || t.name.toLowerCase() === trimmed.toLowerCase())
      );
      where.vehicle_type_id = matched ? matched.id : null;
    }
  }

  const rawVcat = query.vehicle_category || query.vehicleCategory;
  if (rawVcat && String(rawVcat).toLowerCase() !== 'all') {
    const normalized = normalizeVehicleCategory(rawVcat);
    where.vehicle_category = normalized || '__invalid__';
  }

  const { count, rows } = await SparePart.unscoped().findAndCountAll({
    where,
    include: sparePartIncludeList,
    distinct: true,
    col: 'id',
    order: [['created_at', 'DESC']],
    limit: limitNum,
    offset,
  });

  const formatted = rows.map((r) => transformSparePart(r, viewerUser || { id: sellerId }));
  const spareParts = await enrichSparePartsMetadata(formatted, viewerUser?.id || sellerId);

  return {
    spare_parts: spareParts,
    spareParts,
    pagination: {
      page: pageNum,
      limit: limitNum,
      total: count,
      totalPages: Math.ceil(count / limitNum) || 1,
    },
  };
};

exports.updateSparePart = async (id, userId, userRole, rawData, files) => {
  const part = await SparePart.findByPk(id, { include: [{ model: SparePartImage, as: 'images' }] });
  if (!part) throw new AppError('Spare part listing not found', 404);
  if (part.user_id !== userId && userRole !== 'admin') {
    throw new AppError('You are not authorized to update this spare part listing', 403);
  }

  const transaction = await sequelize.transaction();
  const createdUploads = [];

  try {
    const mapped = mapToSparePartDbValues(rawData);
    const updates = {};

    if (mapped.part_type !== undefined) {
      updates.part_type = mapped.part_type;
    }
    if (mapped.vehicle_type_id) {
      const vt = await resolveSparePartTypeId(mapped.vehicle_type_id, transaction);
      updates.vehicle_type_id = vt.id;
      if (mapped.vehicle_category === undefined) {
        updates.vehicle_category = normalizeVehicleCategory(vt.slug) || part.vehicle_category;
      }
    }
    if (mapped.vehicle_category !== undefined) {
      if (!mapped.vehicle_category) throw new AppError('Invalid vehicle_category', 400);
      updates.vehicle_category = mapped.vehicle_category;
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
      let sId = mapped.state_id !== undefined ? mapped.state_id : part.state_id;
      let dId = mapped.district_id !== undefined ? mapped.district_id : part.district_id;
      let cId = mapped.city_id !== undefined ? mapped.city_id : part.city_id;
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
        createdUploads.push(getFilePublicId(files.video[0], vidUrl));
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
        createdUploads.push(getFilePublicId(files.audio[0], audUrl));
      }
    } else if (mapped.remove_audio === true || mapped.remove_audio === 'true') {
      updates.audio_url = null;
    } else if (rawData.audio_url !== undefined) {
      updates.audio_url = rawData.audio_url ? getFileUrl(rawData.audio_url) : null;
    }

    if (Object.keys(updates).length > 0) {
      await part.update(updates, { transaction });
    }

    let removeIds = [];
    if (rawData.remove_image_ids) {
      removeIds = Array.isArray(rawData.remove_image_ids)
        ? rawData.remove_image_ids
        : String(rawData.remove_image_ids).split(',').map((s) => s.trim()).filter(Boolean);
    }

    if (removeIds.length > 0) {
      const toRemove = await SparePartImage.findAll({
        where: { id: { [Op.in]: removeIds }, spare_part_id: part.id },
        transaction,
      });
      for (const img of toRemove) {
        if (img.public_id) {
          try { await deleteCloudinaryMedia(img.public_id); } catch (e) {}
        }
      }
      await SparePartImage.destroy({
        where: { id: { [Op.in]: removeIds }, spare_part_id: part.id },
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
        createdUploads.push(pid);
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
        createdUploads.push(pid);
      }
    });

    if (newImages.length > 0) {
      const currentCount = await SparePartImage.count({ where: { spare_part_id: part.id }, transaction });
      if (currentCount + newImages.length > MAX_SPARE_PART_IMAGES) {
        throw new AppError(`Maximum ${MAX_SPARE_PART_IMAGES} images allowed per spare part.`, 400);
      }
      if (newImages.some((i) => i.is_primary)) {
        await SparePartImage.update({ is_primary: false }, { where: { spare_part_id: part.id }, transaction });
      }
      await SparePartImage.bulkCreate(
        newImages.map((img, i) => ({
          spare_part_id: part.id,
          image_url: img.url,
          public_id: img.pid,
          is_primary: img.is_primary || (currentCount === 0 && i === 0),
          sort_order: currentCount + i,
        })),
        { transaction }
      );
    }

    if (rawData.primary_image_id) {
      await SparePartImage.update({ is_primary: false }, { where: { spare_part_id: part.id }, transaction });
      await SparePartImage.update(
        { is_primary: true },
        { where: { id: rawData.primary_image_id, spare_part_id: part.id }, transaction }
      );
    }

    await transaction.commit();

    if (part.status === 'active') {
      notificationQueue.add({ sparePartId: part.id }).catch(() => {});
    }

    await invalidateSparePartCaches(part.id, part.user_id);
    return await exports.getSparePartById(part.id, { id: userId, role: userRole });
  } catch (err) {
    await transaction.rollback();
    for (const pid of createdUploads) {
      if (pid) {
        try { await deleteCloudinaryMedia(pid); } catch (e) {}
      }
    }
    throw err;
  }
};

exports.markAsSold = async (id, userId, userRole) => {
  const part = await SparePart.findByPk(id);
  if (!part) throw new AppError('Spare part listing not found', 404);
  if (part.user_id !== userId && userRole !== 'admin') {
    throw new AppError('You are not authorized to modify this spare part listing', 403);
  }
  await part.update({ status: 'sold' });
  await invalidateSparePartCaches(part.id, part.user_id);
  return await exports.getSparePartById(part.id, { id: userId, role: userRole });
};

exports.deleteSparePart = async (id, userId, userRole) => {
  const part = await SparePart.findByPk(id);
  if (!part) throw new AppError('Spare part listing not found', 404);
  if (part.user_id !== userId && userRole !== 'admin') {
    throw new AppError('You are not authorized to delete this spare part listing', 403);
  }
  await part.update({ status: 'deleted', deleted_at: new Date() });
  await invalidateSparePartCaches(part.id, part.user_id);
  return { message: 'Spare part listing deleted successfully.' };
};

exports.addImages = async (id, userId, userRole, files, body) => {
  const part = await SparePart.findByPk(id, { include: [{ model: SparePartImage, as: 'images' }] });
  if (!part) throw new AppError('Spare part listing not found', 404);
  if (part.user_id !== userId && userRole !== 'admin') {
    throw new AppError('Unauthorized to modify spare part images', 403);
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

  const existingCount = part.images?.length || 0;
  if (existingCount + incoming.length > MAX_SPARE_PART_IMAGES) {
    throw new AppError(`Maximum ${MAX_SPARE_PART_IMAGES} images allowed. Currently have ${existingCount}.`, 400);
  }

  const hasPrimary = part.images?.some((img) => img.is_primary);
  const created = await SparePartImage.bulkCreate(
    incoming.map((item, idx) => ({
      spare_part_id: part.id,
      image_url: item.url,
      public_id: item.pid,
      is_primary: !hasPrimary && idx === 0,
      sort_order: existingCount + idx,
    }))
  );

  await invalidateSparePartCaches(part.id, part.user_id);
  return created;
};

exports.deleteImage = async (id, imageId, userId, userRole) => {
  const part = await SparePart.findByPk(id, { include: [{ model: SparePartImage, as: 'images' }] });
  if (!part) throw new AppError('Spare part listing not found', 404);
  if (part.user_id !== userId && userRole !== 'admin') {
    throw new AppError('Unauthorized to delete spare part image', 403);
  }

  const target = part.images?.find((img) => img.id === imageId);
  if (!target) throw new AppError('Image not found on this spare part listing', 404);
  if ((part.images?.length || 0) <= 1) {
    throw new AppError('Cannot delete the only remaining image on a listing.', 400);
  }

  const wasPrimary = target.is_primary;
  if (target.public_id) {
    try { await deleteCloudinaryMedia(target.public_id); } catch (e) {}
  }
  await target.destroy();

  if (wasPrimary) {
    const nextImg = await SparePartImage.findOne({ where: { spare_part_id: part.id }, order: [['sort_order', 'ASC']] });
    if (nextImg) await nextImg.update({ is_primary: true });
  }

  await invalidateSparePartCaches(part.id, part.user_id);
  return { success: true, message: 'Image deleted.' };
};

exports.setPrimaryImage = async (id, imageId, userId, userRole) => {
  const part = await SparePart.findByPk(id, { include: [{ model: SparePartImage, as: 'images' }] });
  if (!part) throw new AppError('Spare part listing not found', 404);
  if (part.user_id !== userId && userRole !== 'admin') {
    throw new AppError('Unauthorized to modify primary image', 403);
  }

  const target = part.images?.find((img) => img.id === imageId);
  if (!target) throw new AppError('Image not found on this spare part listing', 404);

  await SparePartImage.update({ is_primary: false }, { where: { spare_part_id: part.id } });
  await target.update({ is_primary: true });
  await invalidateSparePartCaches(part.id, part.user_id);
  return { success: true, message: 'Primary image updated.' };
};

const updateSparePartMediaField = async (id, userId, userRole, field, file, isDelete = false) => {
  const part = await SparePart.findByPk(id);
  if (!part) throw new AppError('Spare part listing not found', 404);
  if (part.user_id !== userId && userRole !== 'admin') {
    throw new AppError(`Unauthorized to modify spare part ${field}`, 403);
  }

  const column = `${field}_url`;
  if (isDelete) {
    if (part[column]) {
      const oldPid = extractPublicIdFromUrl(part[column]);
      if (oldPid) {
        try { await deleteCloudinaryMedia(oldPid, 'video'); } catch (e) {}
      }
    }
    await part.update({ [column]: null });
    await invalidateSparePartCaches(part.id, part.user_id);
    return { [column]: null, message: `${field === 'video' ? 'Video' : 'Audio'} removed successfully.` };
  }

  const url = getFileUrl(file);
  if (!url) throw new AppError(`Invalid ${field} upload`, 400);
  if (part[column] && part[column] !== url) {
    const oldPid = extractPublicIdFromUrl(part[column]);
    if (oldPid) {
      try { await deleteCloudinaryMedia(oldPid, 'video'); } catch (e) {}
    }
  }
  await part.update({ [column]: url });
  await invalidateSparePartCaches(part.id, part.user_id);
  return { [column]: url };
};

exports.uploadVideo = (id, userId, userRole, file) => updateSparePartMediaField(id, userId, userRole, 'video', file, false);
exports.uploadAudio = (id, userId, userRole, file) => updateSparePartMediaField(id, userId, userRole, 'audio', file, false);
exports.deleteVideo = (id, userId, userRole) => updateSparePartMediaField(id, userId, userRole, 'video', null, true);
exports.deleteAudio = (id, userId, userRole) => updateSparePartMediaField(id, userId, userRole, 'audio', null, true);

exports.getSimilarSpareParts = async (idOrSlug, limit = 4, viewerUserId = null) => {
  const whereRef = isUuid(idOrSlug) ? { id: idOrSlug } : { slug: idOrSlug };
  const ref = await SparePart.findOne({ where: whereRef });
  if (!ref) throw new AppError('Spare part listing not found', 404);

  const minP = Number(ref.price) * 0.6;
  const maxP = Number(ref.price) * 1.4;

  const rows = await SparePart.findAll({
    where: {
      id: { [Op.ne]: ref.id },
      status: 'active',
      [Op.or]: [
        { vehicle_type_id: ref.vehicle_type_id },
        { price: { [Op.between]: [minP, maxP] } },
      ],
    },
    include: sparePartIncludeList,
    order: [['created_at', 'DESC']],
    limit: parseInt(limit, 10) || 4,
  });

  const formatted = rows.map((r) => transformSparePart(r, viewerUserId ? { id: viewerUserId } : null));
  return await enrichSparePartsMetadata(formatted, viewerUserId);
};

exports.getRecommendedSpareParts = async (excludeId = null, limit = 4, viewerUserId = null) => {
  const where = { status: 'active' };
  if (excludeId && isUuid(excludeId)) where.id = { [Op.ne]: excludeId };

  const rows = await SparePart.findAll({
    where,
    include: sparePartIncludeList,
    order: [['views_count', 'DESC'], ['created_at', 'DESC']],
    limit: parseInt(limit, 10) || 4,
  });

  const formatted = rows.map((r) => transformSparePart(r, viewerUserId ? { id: viewerUserId } : null));
  return await enrichSparePartsMetadata(formatted, viewerUserId);
};

exports.getSimilarRecommended = async (id = null, limit = 4, viewerUserId = null) => {
  const [similar, recommended] = await Promise.all([
    id ? exports.getSimilarSpareParts(id, limit, viewerUserId) : Promise.resolve([]),
    exports.getRecommendedSpareParts(id, limit, viewerUserId),
  ]);
  return { similar, recommended };
};

exports.getSparePartTypesWithCounts = async (options = {}) => {
  const includeEmpty =
    options.include_empty !== false &&
    options.include_empty !== 'false' &&
    options.includeEmpty !== false &&
    options.includeEmpty !== 'false';
  const vehicleCategory = options.vehicle_category ? normalizeVehicleCategory(options.vehicle_category) : null;

  const cacheKey = `spare_parts:part_types:with_counts:empty=${includeEmpty}:vcat=${vehicleCategory || 'all'}`;
  try {
    if (redisClient?.isOpen) {
      const cached = await redisClient.get(cacheKey);
      if (cached) return JSON.parse(cached);
    }
  } catch (err) {}

  const countWhere = { status: 'active', deleted_at: null };
  if (vehicleCategory && vehicleCategory !== 'all') {
    countWhere.vehicle_category = vehicleCategory;
  }

  const counts = await SparePart.findAll({
    attributes: ['part_type', [Sequelize.fn('COUNT', Sequelize.col('id')), 'count']],
    where: countWhere,
    group: ['part_type'],
    raw: true,
  });

  const countMap = {};
  counts.forEach((c) => {
    if (c.part_type) countMap[c.part_type] = parseInt(c.count, 10) || 0;
  });

  let result = PART_TYPE_OPTIONS.map((opt) => {
    const cnt = countMap[opt.slug] || 0;
    return {
      id: opt.slug,
      name: opt.name,
      slug: opt.slug,
      order: opt.order,
      spare_part_count: cnt,
      vehicles_count: cnt,
    };
  });

  if (!includeEmpty) {
    result = result.filter((t) => t.spare_part_count > 0);
  }

  try {
    if (result.length > 0 && redisClient?.isOpen) {
      await redisClient.setEx(cacheKey, 300, JSON.stringify(result));
    }
  } catch (err) {}

  return result;
};

exports.getSparePartCategoriesWithCounts = async (options = {}) => {
  const includeEmpty =
    options.include_empty !== false &&
    options.include_empty !== 'false' &&
    options.includeEmpty !== false &&
    options.includeEmpty !== 'false';

  const { types, typeIds } = await getSparePartCategoryAndTypes();
  const counts = typeIds.length > 0
    ? await SparePart.findAll({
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
      spare_part_count: cnt,
      vehicles_count: cnt,
    };
  });

  if (!includeEmpty) {
    result = result.filter((t) => t.spare_part_count > 0);
  }
  return result;
};

exports.getSparePartFiltersMetadata = async (options = {}) => {
  const [types, categories] = await Promise.all([
    exports.getSparePartTypesWithCounts({ include_empty: true, ...options }),
    exports.getSparePartCategoriesWithCounts({ include_empty: true }),
  ]);
  const priceBounds = await SparePart.findOne({
    attributes: [
      [Sequelize.fn('MIN', Sequelize.col('price')), 'min_price'],
      [Sequelize.fn('MAX', Sequelize.col('price')), 'max_price'],
    ],
    where: { status: 'active' },
    raw: true,
  });

  return {
    categories,
    types,
    vehicle_categories: [
      { value: 'all', label: 'All Vehicles' },
      { value: 'car', label: 'Cars' },
      { value: 'bike', label: 'Bikes' },
      { value: 'scooty', label: 'Scooty' },
      { value: 'commercial', label: 'Commercial' },
    ],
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
  const part = await SparePart.findOne({ where });
  if (!part) throw new AppError('Spare part listing not found', 404);

  if (userId) {
    const existing = await View.findOne({
      where: { target_type: 'spare_part', target_id: part.id, user_id: userId },
    });
    if (!existing) {
      await View.create({ target_type: 'spare_part', target_id: part.id, user_id: userId, car_id: null });
      await part.increment('views_count', { by: 1 });
    }
  } else {
    await View.create({ target_type: 'spare_part', target_id: part.id, user_id: null, car_id: null });
    await part.increment('views_count', { by: 1 });
  }

  await invalidateSparePartCaches(part.id, part.user_id);
  return { views_count: (part.views_count || 0) + 1 };
};

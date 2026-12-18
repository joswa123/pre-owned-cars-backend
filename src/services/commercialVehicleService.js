const {
  CommercialVehicle,
  CommercialVehicleImage,
  User,
  DealerProfile,
  CarType,
  Brand,
  State,
  District,
  City,
  Wishlist,
  Lead,
  View,
  Category,
  BrandType,
} = require('../models');
const { Op, Sequelize } = require('sequelize');
const { AppError } = require('../utils/errorHandler');
const sequelize = require('../config/database');
const redisClient = require('../config/redis');
const notificationQueue = require('../queues/notificationQueue');
const fs = require('fs');
const { cloudinary } = require('../config/cloudinary');
const { generateUniqueSlug } = require('../utils/slugify');
const {
  extractPublicIdFromUrl,
  getOptimizedCloudinaryUrl,
  deleteCloudinaryMedia,
} = require('../utils/cloudinaryHelper');
const {
  mapToCommercialDbValues,
  SORT_BY_WHITELIST,
  BOARD_TYPE_MAP,
  INSURANCE_TYPE_MAP,
} = require('../validations/commercialValidation');
const { findCategoryBySlug } = require('../utils/categoryResolver');

const clearCache = async (key) => {
  try {
    if (redisClient.isOpen) {
      await redisClient.del(key);
    }
  } catch (err) {
    console.error('Redis clear cache error in commercialVehicleService:', err);
  }
};

const clearCachePattern = async (pattern) => {
  try {
    if (redisClient.isOpen) {
      for await (const chunk of redisClient.scanIterator({ MATCH: pattern, COUNT: 100 })) {
        const batch = Array.isArray(chunk) ? chunk.filter(Boolean) : (chunk ? [chunk] : []);
        if (batch.length > 0) {
          await redisClient.del(batch);
        }
      }
    }
  } catch (err) {
    console.error(`Redis clear pattern error for ${pattern}:`, err);
  }
};

/**
 * Universal cache invalidator for commercial vehicle mutations
 */
const invalidateCommercialCaches = async (vehicleId = null, userId = null) => {
  try {
    if (vehicleId) {
      await clearCache(`commercial:${vehicleId}`);
    }
    await clearCachePattern('commercial:*');
    await clearCachePattern('seller:*');
    await clearCachePattern('similar:commercial:*');
    await clearCachePattern('recommended:commercial:*');
    await clearCachePattern('dealer:*');
    await clearCachePattern('global_search:*');

    const { clearCache: clearHttpCache } = require('../middlewares/cacheMiddleware');
    await clearHttpCache('/api/v1/commercial');
    await clearHttpCache('/api/commercial');
    await clearHttpCache('/api/v1/search');

    if (userId) {
      const dashboardService = require('./dashboardService');
      await dashboardService.invalidateDashboardCache(userId);
    }
  } catch (err) {
    console.error('Commercial cache invalidation error:', err);
  }
};

const isUuid = (val) => {
  return typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(val);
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

/**
 * Formats commercial vehicle entity into standard response contract
 */
const transformCommercialVehicleImages = (vehicle, baseUrl = null, viewerUser = null) => {
  if (!vehicle) return null;
  const rawImages = vehicle.images || [];

  const validImages = [];
  for (const img of rawImages) {
    const item = typeof img.toJSON === 'function' ? img.toJSON() : { ...img };
    const rawUrl = item.image_url;
    if (!rawUrl || typeof rawUrl !== 'string') continue;
    if (rawUrl.match(/^[a-zA-Z]:[/\\]/) || rawUrl.includes('/uploads/') || rawUrl.includes('uploads\\')) {
      continue;
    }
    const optimized = getOptimizedCloudinaryUrl(rawUrl, { width: 800 }) || rawUrl;
    validImages.push({
      id: item.id,
      image_url: optimized,
      is_primary: Boolean(item.is_primary),
      public_id: item.public_id || extractPublicIdFromUrl(optimized),
      sort_order: item.sort_order || 0,
    });
  }

  // Sort images: primary first, then by sort_order
  validImages.sort((a, b) => {
    if (a.is_primary && !b.is_primary) return -1;
    if (!a.is_primary && b.is_primary) return 1;
    return (a.sort_order || 0) - (b.sort_order || 0);
  });

  const primaryItem = validImages.find((img) => img.is_primary) || validImages[0] || null;
  const secondaryImages = validImages.filter((img) => img !== primaryItem).map((img) => img.image_url);

  const vJson = typeof vehicle.toJSON === 'function' ? vehicle.toJSON() : { ...vehicle };

  let sellerCompanyName = null;
  // Format seller
  if (vJson.seller) {
    const rawSeller = vehicle.seller;
    const sellerDistrictName =
      rawSeller?.district?.name ||
      vJson.seller.district?.name ||
      (typeof vJson.seller.district === 'string' ? vJson.seller.district : null);
    sellerCompanyName =
      rawSeller?.dealerProfile?.company_name ||
      vJson.seller.dealerProfile?.company_name ||
      vJson.seller.company_name ||
      null;

    const isAuthorized =
      viewerUser &&
      (viewerUser.id === vJson.user_id || viewerUser.role === 'admin');

    vJson.seller = {
      ...vJson.seller,
      phone: isAuthorized ? vJson.seller.phone : maskPhone(vJson.seller.phone),
      email: isAuthorized ? vJson.seller.email : maskEmail(vJson.seller.email),
      district: sellerDistrictName,
      company_name: sellerCompanyName,
    };
    delete vJson.seller.dealerProfile;
  }

  // Resolve Location
  let stateObj = vJson.state || (vehicle.state ? (typeof vehicle.state.toJSON === 'function' ? vehicle.state.toJSON() : vehicle.state) : null);
  let districtObj = vJson.district || (vehicle.district ? (typeof vehicle.district.toJSON === 'function' ? vehicle.district.toJSON() : vehicle.district) : null);
  let cityObj = vJson.city || (vehicle.city ? (typeof vehicle.city.toJSON === 'function' ? vehicle.city.toJSON() : vehicle.city) : null);

  if (typeof stateObj === 'string') stateObj = { name: stateObj };
  if (typeof districtObj === 'string') districtObj = { name: districtObj };
  if (typeof cityObj === 'string') cityObj = { name: cityObj };

  const districtName = districtObj?.name || null;
  const cityName = cityObj?.name || null;
  const stateName = stateObj?.name || null;
  const locationText = [cityName, districtName, stateName].filter(Boolean).join(', ') || null;

  vJson.state = stateObj;
  vJson.district = districtObj;
  vJson.city = cityObj;
  vJson.cities = cityObj;
  vJson.cityDetail = cityObj;
  vJson.districtDetail = districtObj;
  vJson.stateDetail = stateObj;
  vJson.districtName = districtName;
  vJson.cityName = cityName;
  vJson.stateName = stateName;
  vJson.district_name = districtName;
  vJson.city_name = cityName;
  vJson.state_name = stateName;
  vJson.location_text = locationText;
  vJson.dealerProfile = sellerCompanyName ? { company_name: sellerCompanyName } : null;

  // Type & Brand helpers
  const vehicleTypeName = vJson.vehicleType?.name || null;
  const brandName = vJson.brand?.name || null;

  const formatMediaUrl = (url) => {
    if (!url || typeof url !== 'string') return null;
    if (url.match(/^[a-zA-Z]:[/\\]/) || url.includes('/uploads/') || url.includes('uploads\\')) {
      return null;
    }
    if (url.startsWith('https://res.cloudinary.com/')) {
      return url;
    }
    if (url.startsWith('http://res.cloudinary.com/')) {
      return url.replace('http://', 'https://');
    }
    return null;
  };

  const formatExpiryDate = (d) => {
    if (!d) return null;
    if (typeof d === 'string') return d.slice(0, 10);
    if (d instanceof Date) return d.toISOString().slice(0, 10);
    return d;
  };

  const price = (vJson.price !== null && vJson.price !== undefined) ? Number(vJson.price) : null;
  const is_expired = vJson.created_at && (Date.now() - new Date(vJson.created_at).getTime()) > 90 * 24 * 60 * 60 * 1000;

  return {
    ...vJson,
    price,
    price_negotiable: Boolean(vJson.price_negotiable),
    b2b_listing: Boolean(vJson.b2b_listing),
    b2b: Boolean(vJson.b2b_listing),
    b2bListing: Boolean(vJson.b2b_listing),
    prior_appointments: Boolean(vJson.prior_appointments ?? vJson.prior_appointemnts),
    prior_appointemnts: Boolean(vJson.prior_appointments ?? vJson.prior_appointemnts),
    video_url: formatMediaUrl(vJson.video_url),
    audio_url: formatMediaUrl(vJson.audio_url),
    vehicle_type: vehicleTypeName,
    brand_name: brandName,
    board_type: vJson.board_type || 'Commercial',
    boardType: vJson.board_type || 'Commercial',
    insurance_type: vJson.insurance_type || 'Not Insured',
    insuranceType: vJson.insurance_type || 'Not Insured',
    insurance_expiry_date: formatExpiryDate(vJson.insurance_expiry_date),
    insuranceExpiryDate: formatExpiryDate(vJson.insurance_expiry_date),
    primary_image: primaryItem ? primaryItem.image_url : null,
    secondary_images: secondaryImages,
    images: validImages,
    is_expired,
  };
};

exports.transformCommercialVehicleImages = transformCommercialVehicleImages;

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

/**
 * Create a new Commercial Vehicle listing
 */
exports.createCommercialVehicle = async (userId, userRole, rawData, files) => {
  const transaction = await sequelize.transaction();
  const createdUploads = [];

  try {
    const user = await User.findByPk(userId, { transaction });
    if (!user) throw new AppError('User not found', 404);

    const mapped = mapToCommercialDbValues(rawData);

    // 1. Resolve vehicle_type_id
    const typeInput = mapped.vehicle_type_id || mapped.vehicle_type;
    if (!typeInput) throw new AppError('vehicle_type_id or vehicle_type is required', 400);

    let vehicleType = null;
    if (isUuid(typeInput)) {
      vehicleType = await CarType.findByPk(typeInput, { transaction });
    } else {
      vehicleType = await CarType.findOne({
        where: {
          [Op.or]: [
            { slug: typeInput.toLowerCase().trim() },
            { name: typeInput.trim() },
          ],
        },
        transaction,
      });
    }
    if (!vehicleType) throw new AppError(`Invalid vehicle type: ${typeInput}`, 400);

    // 2. Resolve brand_id
    const brandInput = mapped.brand_id || mapped.brand;
    if (!brandInput) throw new AppError('brand_id or brand is required', 400);

    let brand = null;
    if (isUuid(brandInput)) {
      brand = await Brand.findByPk(brandInput, { transaction });
    } else {
      brand = await Brand.findOne({
        where: { name: brandInput.trim() },
        transaction,
      });
    }
    if (!brand) throw new AppError(`Invalid brand: ${brandInput}`, 400);

    // 3. Location Hierarchy Validation & Resolution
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

    if (districtId) {
      const district = await District.findByPk(districtId, { transaction });
      if (district) {
        if (!stateId && district.state_id) stateId = district.state_id;
        if (!cityId) {
          const city = await City.findOne({ where: { district_id: districtId }, transaction });
          if (city) cityId = city.id;
        }
      } else {
        districtId = null;
      }
    }

    if (stateId) {
      const stateExists = await State.findByPk(stateId, { transaction });
      if (!stateExists) stateId = null;
    }

    // 4. Derive posted_by_type and b2b_listing
    const posted_by_type = userRole === 'dealer' ? 'dealer' : 'customer';
    const b2b_listing = Boolean(mapped.b2b_listing);
    const prior_appointments = Boolean(mapped.prior_appointments);

    // 5. Slug Generation
    const baseSlugName = `${brand.name}-${vehicleType.name}-${mapped.year}`;
    const slug = await generateUniqueSlug(CommercialVehicle, baseSlugName, null, { transaction });

    // 5.1 Video and Audio resolution
    let videoUrl = null;
    let audioUrl = null;

    if (files && files.video && files.video[0]) {
      videoUrl = getFileUrl(files.video[0]);
      const vidPid = getFilePublicId(files.video[0], videoUrl);
      if (vidPid) createdUploads.push(vidPid);
    } else if (rawData.video_url) {
      videoUrl = getFileUrl(rawData.video_url);
    }

    if (files && files.audio && files.audio[0]) {
      audioUrl = getFileUrl(files.audio[0]);
      const audPid = getFilePublicId(files.audio[0], audioUrl);
      if (audPid) createdUploads.push(audPid);
    } else if (rawData.audio_url) {
      audioUrl = getFileUrl(rawData.audio_url);
    }

    // 6. Create Vehicle Row
    const vehicle = await CommercialVehicle.create({
      user_id: userId,
      vehicle_type_id: vehicleType.id,
      brand_id: brand.id,
      year: mapped.year,
      fuel_type: mapped.fuel_type,
      ownership: mapped.ownership,
      km_driven: mapped.km_driven,
      price: mapped.price,
      price_negotiable: mapped.price_negotiable || false,
      b2b_listing,
      prior_appointments,
      board_type: mapped.board_type || 'Commercial',
      insurance_type: mapped.insurance_type || 'Not Insured',
      insurance_expiry_date: mapped.insurance_expiry_date || null,
      video_url: videoUrl,
      audio_url: audioUrl,
      description: mapped.description || null,
      state_id: stateId,
      district_id: districtId,
      city_id: cityId,
      posted_by_type,
      status: 'active',
      slug,
      views_count: 0,
      is_featured: false,
    }, { transaction });

    // 7. Process Images
    const imageRecords = [];

    // Primary Image resolution
    let primaryUrl = null;
    let primaryPublicId = null;

    if (files && files.primary_image && files.primary_image[0]) {
      primaryUrl = getFileUrl(files.primary_image[0]);
      primaryPublicId = getFilePublicId(files.primary_image[0], primaryUrl);
    } else if (rawData.primary_image && typeof rawData.primary_image === 'string') {
      primaryUrl = getFileUrl(rawData.primary_image);
      primaryPublicId = extractPublicIdFromUrl(primaryUrl);
    } else if (files && files.secondary_images && files.secondary_images[0]) {
      primaryUrl = getFileUrl(files.secondary_images[0]);
      primaryPublicId = getFilePublicId(files.secondary_images[0], primaryUrl);
    } else if (files && files.images && files.images[0]) {
      primaryUrl = getFileUrl(files.images[0]);
      primaryPublicId = getFilePublicId(files.images[0], primaryUrl);
    }

    if (!primaryUrl) {
      throw new AppError('Primary image is required. Provide at least one valid image.', 400);
    }

    imageRecords.push({
      commercial_vehicle_id: vehicle.id,
      image_url: primaryUrl,
      public_id: primaryPublicId,
      is_primary: true,
      sort_order: 0,
    });
    if (primaryPublicId) createdUploads.push(primaryPublicId);

    // Secondary Images resolution
    const secFiles = (files ? files.secondary_images || files.images || [] : []);
    const startIndex = (files && (!files.primary_image || !files.primary_image[0]) && secFiles.length > 0) ? 1 : 0;

    let order = 1;
    for (let i = startIndex; i < secFiles.length; i++) {
      const sUrl = getFileUrl(secFiles[i]);
      if (sUrl) {
        const sPid = getFilePublicId(secFiles[i], sUrl);
        imageRecords.push({
          commercial_vehicle_id: vehicle.id,
          image_url: sUrl,
          public_id: sPid,
          is_primary: false,
          sort_order: order++,
        });
        if (sPid) createdUploads.push(sPid);
      }
    }

    // Secondary images passed via JSON body URLs
    const bodyImages = rawData.secondary_images || rawData.images;
    if (Array.isArray(bodyImages)) {
      for (const bImg of bodyImages) {
        const bUrl = typeof bImg === 'string' ? bImg : bImg?.image_url;
        if (bUrl && bUrl !== primaryUrl) {
          const sPid = extractPublicIdFromUrl(bUrl);
          imageRecords.push({
            commercial_vehicle_id: vehicle.id,
            image_url: bUrl,
            public_id: sPid,
            is_primary: false,
            sort_order: order++,
          });
        }
      }
    }

    await CommercialVehicleImage.bulkCreate(imageRecords, { transaction });

    await transaction.commit();

    await invalidateCommercialCaches(vehicle.id, userId);

    notificationQueue.add({ commercialVehicleId: vehicle.id }).catch((err) => {
      console.error('[Commercial Service] Failed to enqueue commercial vehicle matching job:', err);
    });

    const fullVehicle = await CommercialVehicle.findByPk(vehicle.id, {
      include: [
        { model: CommercialVehicleImage, as: 'images' },
        sellerInclude,
        { model: Brand, as: 'brand', attributes: ['id', 'name'] },
        { model: CarType, as: 'vehicleType', attributes: ['id', 'name'] },
        { model: State, as: 'state', attributes: ['id', 'name', 'code'] },
        { model: District, as: 'district', attributes: ['id', 'name'] },
        { model: City, as: 'city', attributes: ['id', 'name'] },
      ],
    });

    return transformCommercialVehicleImages(fullVehicle, null, { id: userId, role: userRole });
  } catch (error) {
    if (transaction && !transaction.finished) {
      await transaction.rollback();
    }
    // Clean up uploaded Cloudinary images if transaction failed
    for (const pid of createdUploads) {
      deleteCloudinaryMedia(pid).catch(() => { });
    }
    if (error instanceof AppError) throw error;
    if (error.name === 'SequelizeValidationError') {
      throw new AppError(error.errors?.[0]?.message || 'Validation error', 400);
    }
    if (error.name === 'SequelizeUniqueConstraintError') {
      throw new AppError('A listing with this specification already exists', 400);
    }
    throw new AppError(error.message || 'Failed to create commercial vehicle listing', 500);
  }
};

/**
 * Build where clause for commercial vehicle queries
 */
const buildCommercialFiltersWhere = async (rawFilters = {}) => {
  const where = {};
  const queryModel = CommercialVehicle;

  // 1. Status: default to active unless specified
  if (rawFilters.status && rawFilters.status !== 'all') {
    where.status = rawFilters.status;
  } else if (!rawFilters.status) {
    where.status = 'active';
  }

  // 2. Vehicle Types
  const rawTypes = rawFilters.vehicle_types || rawFilters.vehicle_type || rawFilters.vehicle_type_id || rawFilters.vehicleType;
  if (rawTypes) {
    const typeItems = (Array.isArray(rawTypes) ? rawTypes : String(rawTypes).split(',')).map(t => String(t).trim()).filter(Boolean);
    const resolvedTypeIds = [];
    const nameTypeItems = [];

    for (const item of typeItems) {
      if (isUuid(item)) {
        resolvedTypeIds.push(item);
      } else {
        nameTypeItems.push(item);
      }
    }

    if (nameTypeItems.length) {
      const foundTypes = await CarType.findAll({
        where: {
          [Op.or]: [
            { name: { [Op.in]: nameTypeItems } },
            { slug: { [Op.in]: nameTypeItems.map(s => s.toLowerCase()) } },
          ],
        },
        attributes: ['id'],
      });
      resolvedTypeIds.push(...foundTypes.map(t => t.id));
    }

    const uniqueTypeIds = [...new Set(resolvedTypeIds)];
    where.vehicle_type_id = { [Op.in]: uniqueTypeIds.length ? uniqueTypeIds : ['00000000-0000-0000-0000-000000000000'] };
  }

  // 3. Brands
  const rawBrands = rawFilters.brands || rawFilters.brand || rawFilters.brand_id;
  if (rawBrands) {
    const brandItems = (Array.isArray(rawBrands) ? rawBrands : String(rawBrands).split(',')).map(b => String(b).trim()).filter(Boolean);
    const resolvedBrandIds = [];
    const nameBrandItems = [];

    for (const item of brandItems) {
      if (isUuid(item)) {
        resolvedBrandIds.push(item);
      } else {
        nameBrandItems.push(item);
      }
    }

    if (nameBrandItems.length) {
      const foundBrands = await Brand.findAll({
        where: {
          name: { [Op.in]: nameBrandItems },
        },
        attributes: ['id'],
      });
      resolvedBrandIds.push(...foundBrands.map(b => b.id));
    }

    const uniqueBrandIds = [...new Set(resolvedBrandIds)];
    where.brand_id = { [Op.in]: uniqueBrandIds.length ? uniqueBrandIds : ['00000000-0000-0000-0000-000000000000'] };
  }

  // 4. Price range
  const minPrice = rawFilters.min_price ?? rawFilters.minPrice;
  const maxPrice = rawFilters.max_price ?? rawFilters.maxPrice;
  if (minPrice !== undefined && minPrice !== null && minPrice !== '') {
    const parsedMin = parseFloat(minPrice);
    if (!isNaN(parsedMin)) where.price = { ...(where.price || {}), [Op.gte]: parsedMin };
  }
  if (maxPrice !== undefined && maxPrice !== null && maxPrice !== '') {
    const parsedMax = parseFloat(maxPrice);
    if (!isNaN(parsedMax)) where.price = { ...(where.price || {}), [Op.lte]: parsedMax };
  }

  // 5. KM Driven range
  const minKm = rawFilters.min_km ?? rawFilters.minKm;
  const maxKm = rawFilters.max_km ?? rawFilters.maxKm;
  if (minKm !== undefined && minKm !== null && minKm !== '') {
    const parsedMin = parseInt(minKm, 10);
    if (!isNaN(parsedMin)) where.km_driven = { ...(where.km_driven || {}), [Op.gte]: parsedMin };
  }
  if (maxKm !== undefined && maxKm !== null && maxKm !== '') {
    const parsedMax = parseInt(maxKm, 10);
    if (!isNaN(parsedMax)) where.km_driven = { ...(where.km_driven || {}), [Op.lte]: parsedMax };
  }

  // 6. Year range
  const minYear = rawFilters.min_year ?? rawFilters.minYear;
  const maxYear = rawFilters.max_year ?? rawFilters.maxYear;
  const exactYear = rawFilters.year;
  if (exactYear !== undefined && exactYear !== null && exactYear !== '') {
    const parsedYear = parseInt(exactYear, 10);
    if (!isNaN(parsedYear)) where.year = parsedYear;
  } else {
    if (minYear !== undefined && minYear !== null && minYear !== '') {
      const parsedMin = parseInt(minYear, 10);
      if (!isNaN(parsedMin)) where.year = { ...(where.year || {}), [Op.gte]: parsedMin };
    }
    if (maxYear !== undefined && maxYear !== null && maxYear !== '') {
      const parsedMax = parseInt(maxYear, 10);
      if (!isNaN(parsedMax)) where.year = { ...(where.year || {}), [Op.lte]: parsedMax };
    }
  }

  // 7. Fuel types
  const rawFuel = rawFilters.fuel_types || rawFilters.fuel_type || rawFilters.fueltype;
  if (rawFuel) {
    const fuelList = (Array.isArray(rawFuel) ? rawFuel : String(rawFuel).split(','))
      .map(f => String(f).trim().toLowerCase())
      .filter(Boolean);
    const mappedFuels = fuelList.map(f => {
      const map = { petrol: 'Petrol', diesel: 'Diesel', cng: 'CNG', electric: 'Electric', hybrid: 'Hybrid', lpg: 'LPG' };
      return map[f] || f;
    });
    if (mappedFuels.length === 1) {
      where.fuel_type = mappedFuels[0];
    } else if (mappedFuels.length > 1) {
      where.fuel_type = { [Op.in]: mappedFuels };
    }
  }

  // 8. Ownership
  const rawOwn = rawFilters.ownerships || rawFilters.ownership;
  if (rawOwn) {
    const ownList = (Array.isArray(rawOwn) ? rawOwn : String(rawOwn).split(','))
      .map(o => String(o).trim().toLowerCase())
      .filter(Boolean);
    const mappedOwns = ownList.map(o => {
      const map = { '1st owner': '1st Owner', '2nd owner': '2nd Owner', '3rd owner': '3rd Owner', '4th+ owner': '4th+ Owner' };
      return map[o] || o;
    });
    if (mappedOwns.length === 1) {
      where.ownership = mappedOwns[0];
    } else if (mappedOwns.length > 1) {
      where.ownership = { [Op.in]: mappedOwns };
    }
  }

  // 9. Locations
  if (rawFilters.state_id) where.state_id = rawFilters.state_id;
  if (rawFilters.district_id) where.district_id = rawFilters.district_id;
  if (rawFilters.city_id) where.city_id = rawFilters.city_id;

  // 10. Search query
  if (rawFilters.search || rawFilters.q) {
    const searchTerm = String(rawFilters.search || rawFilters.q).trim();
    if (searchTerm) {
      const sanitized = searchTerm.replace(/'/g, "''");
      const searchWhere = [
        { description: { [Op.like]: `%${searchTerm}%` } },
        sequelize.literal(`EXISTS (SELECT 1 FROM brands WHERE brands.id = CommercialVehicle.brand_id AND brands.name LIKE '%${sanitized}%')`),
        sequelize.literal(`EXISTS (SELECT 1 FROM car_types WHERE car_types.id = CommercialVehicle.vehicle_type_id AND car_types.name LIKE '%${sanitized}%')`),
      ];
      if (!where[Op.and]) where[Op.and] = [];
      where[Op.and].push({ [Op.or]: searchWhere });
    }
  }

  // 11. Posted by type
  if (rawFilters.posted_by_type && ['dealer', 'customer'].includes(String(rawFilters.posted_by_type).toLowerCase())) {
    where.posted_by_type = String(rawFilters.posted_by_type).toLowerCase();
  }

  // 11.1 B2B filter
  if (rawFilters.b2b_listing !== undefined && rawFilters.b2b_listing !== '') {
    where.b2b_listing = rawFilters.b2b_listing === true || rawFilters.b2b_listing === 'true';
  } else if (rawFilters.b2b !== undefined && rawFilters.b2b !== '') {
    where.b2b_listing = rawFilters.b2b === true || rawFilters.b2b === 'true';
  } else if (rawFilters.b2bListing !== undefined && rawFilters.b2bListing !== '') {
    where.b2b_listing = rawFilters.b2bListing === true || rawFilters.b2bListing === 'true';
  }

  // 11.2 Prior appointments filter
  if (rawFilters.prior_appointments !== undefined && rawFilters.prior_appointments !== '') {
    where.prior_appointments = rawFilters.prior_appointments === true || rawFilters.prior_appointments === 'true';
  } else if (rawFilters.prior_appointemnts !== undefined && rawFilters.prior_appointemnts !== '') {
    where.prior_appointments = rawFilters.prior_appointemnts === true || rawFilters.prior_appointemnts === 'true';
  } else if (rawFilters.priorAppointments !== undefined && rawFilters.priorAppointments !== '') {
    where.prior_appointments = rawFilters.priorAppointments === true || rawFilters.priorAppointments === 'true';
  }

  // 11.3 Board type filter
  const rawBoard = rawFilters.board_types || rawFilters.board_type || rawFilters.boardType;
  if (rawBoard) {
    const boardItems = (Array.isArray(rawBoard) ? rawBoard : String(rawBoard).split(','))
      .map((b) => String(b).trim().toLowerCase())
      .filter(Boolean)
      .map((b) => BOARD_TYPE_MAP[b] || b);
    if (boardItems.length === 1) {
      where.board_type = boardItems[0];
    } else if (boardItems.length > 1) {
      where.board_type = { [Op.in]: boardItems };
    }
  }

  // 11.4 Insurance type filter
  const rawInsurance = rawFilters.insurance_types || rawFilters.insurance_type || rawFilters.insuranceType;
  if (rawInsurance) {
    const insItems = (Array.isArray(rawInsurance) ? rawInsurance : String(rawInsurance).split(','))
      .map((i) => String(i).trim().toLowerCase())
      .filter(Boolean)
      .map((i) => INSURANCE_TYPE_MAP[i] || i);
    if (insItems.length === 1) {
      where.insurance_type = insItems[0];
    } else if (insItems.length > 1) {
      where.insurance_type = { [Op.in]: insItems };
    }
  }

  // 12. Posted within days & Expired cutoff (aligned with carService.js)
  let minCreatedAt = null;
  const rawPostedDays = rawFilters.posted_within_days ?? rawFilters.postedWithinDays;
  if (rawPostedDays !== undefined && rawPostedDays !== null && rawPostedDays !== '') {
    const days = parseInt(rawPostedDays, 10);
    if (!isNaN(days) && days >= 1) {
      const cutoffDate = new Date();
      cutoffDate.setDate(cutoffDate.getDate() - days);
      minCreatedAt = cutoffDate;
    }
  }

  // Only apply the 90-day created_at cutoff when the caller explicitly requests include_expired=false
  const explicitExcludeExpired = rawFilters.include_expired === false || rawFilters.include_expired === 'false';
  if (explicitExcludeExpired) {
    const ninetyDaysAgo = new Date();
    ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);
    if (!minCreatedAt || ninetyDaysAgo > minCreatedAt) {
      minCreatedAt = ninetyDaysAgo;
    }
  }

  if (minCreatedAt) {
    where.created_at = { ...(where.created_at || {}), [Op.gte]: minCreatedAt };
  }

  // 12. Dealer / User ID filter
  const targetDealerId = rawFilters.dealer_id || rawFilters.dealerId || rawFilters.user_id || rawFilters.userId || rawFilters.seller_id || rawFilters.sellerId;
  if (targetDealerId && targetDealerId !== 'me' && targetDealerId !== 'all') {
    where.user_id = targetDealerId;
  }

  return { where, queryModel };
};

/**
 * Get Public Commercial Vehicles List with Filters
 */
exports.getCommercialVehicles = async (
  rawFilters = {},
  page = 1,
  limit = 20,
  sortBy = 'created_at',
  sortOrder = 'DESC',
  viewerUserId = null,
  viewerUserRole = null
) => {
  // Validate sort_by strictly against whitelist
  const requestedSortBy = rawFilters.sort_by || rawFilters.sortBy || sortBy;
  if (requestedSortBy && !SORT_BY_WHITELIST.includes(requestedSortBy)) {
    throw new AppError(`Invalid sort field "${requestedSortBy}". Allowed sort fields: ${SORT_BY_WHITELIST.join(', ')}`, 400);
  }
  const validSort = requestedSortBy || 'created_at';
  const validOrder = (rawFilters.sort_order || rawFilters.sortOrder || sortOrder).toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

  const { where, queryModel } = await buildCommercialFiltersWhere(rawFilters);

  const parsedPage = Math.max(parseInt(rawFilters.page || page, 10) || 1, 1);
  const parsedLimit = Math.min(Math.max(parseInt(rawFilters.limit || limit, 10) || 20, 1), 100);
  const offset = (parsedPage - 1) * parsedLimit;

  const { count, rows } = await queryModel.findAndCountAll({
    where,
    distinct: true,
    col: 'id',
    include: [
      { model: CommercialVehicleImage, as: 'images', attributes: ['id', 'image_url', 'is_primary', 'sort_order'] },
      sellerInclude,
      { model: Brand, as: 'brand', attributes: ['id', 'name'] },
      { model: CarType, as: 'vehicleType', attributes: ['id', 'name'] },
      { model: State, as: 'state', attributes: ['id', 'name', 'code'] },
      { model: District, as: 'district', attributes: ['id', 'name'] },
      { model: City, as: 'city', attributes: ['id', 'name'] },
    ],
    limit: parsedLimit,
    offset,
    order: [[validSort, validOrder]],
  });

  const vehicleIds = rows.map((v) => v.id);

  // Get wishlists for viewer and grouped wishlist counts
  let wishlistSet = new Set();
  const [userWishlists, wishlistCountMap] = await Promise.all([
    viewerUserId && vehicleIds.length > 0
      ? Wishlist.findAll({
        where: { user_id: viewerUserId, target_type: 'commercial', target_id: vehicleIds },
        attributes: ['target_id'],
      })
      : Promise.resolve([]),
    getCommercialWishlistCountMap(vehicleIds),
  ]);

  if (viewerUserId) {
    wishlistSet = new Set(userWishlists.map(w => w.target_id));
  }

  const vehicles = rows.map((v) => {
    const transformed = transformCommercialVehicleImages(v, null, { id: viewerUserId, role: viewerUserRole });
    const isW = wishlistSet.has(v.id);
    const listingLocation = {
      city: v.city?.name || null,
      city_id: v.city_id || null,
      district: v.district?.name || null,
      district_id: v.district_id || null,
      state: v.state?.name || null,
      state_id: v.state_id || null,
      location_text: [v.city?.name, v.district?.name, v.state?.name].filter(Boolean).join(', '),
    };
    return {
      ...transformed,
      isWishlist: isW,
      is_wishlist: isW,
      wishlist_count: wishlistCountMap[v.id] || 0,
      listing_location: listingLocation,
    };
  });

  const totalPages = Math.ceil(count / parsedLimit) || 1;

  return {
    total: count,
    vehicles,
    commercial: vehicles, // alias
    cars: vehicles, // alias for frontend component compatibility
    page: parsedPage,
    limit: parsedLimit,
    totalPages,
    pagination: {
      page: parsedPage,
      limit: parsedLimit,
      total: count,
      totalPages,
      hasNextPage: parsedPage < totalPages,
      hasPrevPage: parsedPage > 1,
    },
  };
};

/**
 * Batch-fetch wishlist counts for a list of commercial vehicle IDs.
 */
const getCommercialWishlistCountMap = async (vehicleIds) => {
  if (!Array.isArray(vehicleIds) || vehicleIds.length === 0) {
    return {};
  }

  const rows = await Wishlist.findAll({
    where: {
      target_type: 'commercial',
      target_id: vehicleIds,
    },
    attributes: [
      'target_id',
      [sequelize.fn('COUNT', sequelize.col('id')), 'count'],
    ],
    group: ['target_id'],
    raw: true,
  });

  const countMap = {};
  rows.forEach((row) => {
    countMap[row.target_id] = parseInt(row.count, 10) || 0;
  });
  return countMap;
};
exports.getCommercialWishlistCountMap = getCommercialWishlistCountMap;

/**
 * Get Commercial Vehicle by ID or Slug
 */
exports.getCommercialVehicleById = async (identifier, viewerUser = null) => {
  const isId = isUuid(identifier);
  const where = isId ? { id: identifier } : { slug: identifier };

  const vehicle = await CommercialVehicle.findOne({
    where,
    include: [
      {
        model: CommercialVehicleImage,
        as: 'images',
        attributes: ['id', 'image_url', 'is_primary', 'sort_order', 'created_at'],
      },
      sellerInclude,
      { model: Brand, as: 'brand', attributes: ['id', 'name'] },
      { model: CarType, as: 'vehicleType', attributes: ['id', 'name'] },
      { model: State, as: 'state', attributes: ['id', 'name', 'code'] },
      { model: District, as: 'district', attributes: ['id', 'name'] },
      { model: City, as: 'city', attributes: ['id', 'name'] },
    ],
  });

  if (!vehicle) {
    throw new AppError('Commercial vehicle not found.', 404);
  }

  // Increment views count
  await vehicle.increment('views_count');

  // Record view in polymorphic views table
  try {
    const isOwner = viewerUser && viewerUser.id && viewerUser.id === vehicle.user_id;
    if (!isOwner) {
      if (viewerUser && viewerUser.id) {
        const existingView = await View.findOne({
          where: { target_type: 'commercial', target_id: vehicle.id, user_id: viewerUser.id },
        });
        if (existingView) {
          await existingView.update({ timestamp: new Date() });
        } else {
          await View.create({
            target_type: 'commercial',
            target_id: vehicle.id,
            user_id: viewerUser.id,
            timestamp: new Date(),
          });
        }
      } else {
        await View.create({
          target_type: 'commercial',
          target_id: vehicle.id,
          user_id: null,
          timestamp: new Date(),
        });
      }

      await clearCachePattern(`commercial:views:${vehicle.id}:*`);
    }
  } catch (err) {
    console.error('Failed to record commercial vehicle view:', err.message || err);
  }

  // Check wishlist status and total wishlist count
  const [viewerWishlistCount, wishlistCount] = await Promise.all([
    viewerUser && viewerUser.id
      ? Wishlist.count({
        where: { user_id: viewerUser.id, target_type: 'commercial', target_id: vehicle.id },
      })
      : Promise.resolve(0),
    Wishlist.count({
      where: { target_type: 'commercial', target_id: vehicle.id },
    }),
  ]);
  const isWishlist = viewerWishlistCount > 0;

  const transformed = transformCommercialVehicleImages(vehicle, null, viewerUser);
  return {
    ...transformed,
    isWishlist,
    is_wishlist: isWishlist,
    wishlist_count: parseInt(wishlistCount, 10) || 0,
  };
};

/**
 * Get Listings owned by current seller
 */
exports.getSellerCommercialVehicles = async (sellerId, filters = {}) => {
  const where = { user_id: sellerId };
  if (filters.status && filters.status !== 'all') {
    where.status = filters.status;
  } else {
    where.status = { [Op.ne]: 'deleted' };
  }

  const parsedPage = Math.max(parseInt(filters.page, 10) || 1, 1);
  const parsedLimit = Math.min(Math.max(parseInt(filters.limit, 10) || 20, 1), 100);
  const offset = (parsedPage - 1) * parsedLimit;

  const { count, rows } = await CommercialVehicle.findAndCountAll({
    where,
    distinct: true,
    col: 'id',
    include: [
      { model: CommercialVehicleImage, as: 'images' },
      sellerInclude,
      { model: Brand, as: 'brand', attributes: ['id', 'name'] },
      { model: CarType, as: 'vehicleType', attributes: ['id', 'name'] },
      { model: State, as: 'state', attributes: ['id', 'name', 'code'] },
      { model: District, as: 'district', attributes: ['id', 'name'] },
      { model: City, as: 'city', attributes: ['id', 'name'] },
      { model: Lead, as: 'leads', attributes: ['id'] },
    ],
    limit: parsedLimit,
    offset,
    order: [['created_at', 'DESC']],
  });

  const vehicleIds = rows.map((v) => v.id);
  const [userWishlists, wishlistCountMap] = await Promise.all([
    sellerId && vehicleIds.length > 0
      ? Wishlist.findAll({
        where: { user_id: sellerId, target_type: 'commercial', target_id: vehicleIds },
        attributes: ['target_id'],
        raw: true,
      })
      : Promise.resolve([]),
    getCommercialWishlistCountMap(vehicleIds),
  ]);
  const wishlistSet = new Set(userWishlists.map(w => w.target_id));

  const vehicles = rows.map((v) => {
    const transformed = transformCommercialVehicleImages(v, null, { id: sellerId, role: 'seller' });
    const isW = wishlistSet.has(v.id);
    return {
      ...transformed,
      enquiry_count: v.leads?.length || 0,
      isWishlist: isW,
      is_wishlist: isW,
      wishlist_count: wishlistCountMap[v.id] || 0,
    };
  });

  return {
    total: count,
    vehicles,
    cars: vehicles,
    page: parsedPage,
    limit: parsedLimit,
    totalPages: Math.ceil(count / parsedLimit) || 1,
  };
};

/**
 * Update Commercial Vehicle
 */
exports.updateCommercialVehicle = async (id, userId, userRole, rawData, files) => {
  const vehicle = await CommercialVehicle.findByPk(id);
  if (!vehicle) throw new AppError('Commercial vehicle not found', 404);

  // Ownership check
  if (vehicle.user_id !== userId && userRole !== 'admin') {
    throw new AppError('You are not authorized to edit this listing', 403);
  }

  const mapped = mapToCommercialDbValues(rawData);
  const filteredData = {};

  if (mapped.price !== undefined && mapped.price !== null && mapped.price !== '') {
    filteredData.price = Number(mapped.price);
  }
  if (mapped.price_negotiable !== undefined) {
    filteredData.price_negotiable = Boolean(mapped.price_negotiable);
  }
  if (mapped.b2b_listing !== undefined) {
    filteredData.b2b_listing = Boolean(mapped.b2b_listing);
  }
  if (mapped.prior_appointments !== undefined) {
    filteredData.prior_appointments = Boolean(mapped.prior_appointments);
  }
  if (mapped.board_type !== undefined) filteredData.board_type = mapped.board_type || 'Commercial';
  if (mapped.insurance_type !== undefined) filteredData.insurance_type = mapped.insurance_type || 'Not Insured';
  if (mapped.insurance_expiry_date !== undefined) filteredData.insurance_expiry_date = mapped.insurance_expiry_date || null;
  if (mapped.km_driven !== undefined) filteredData.km_driven = mapped.km_driven;
  if (mapped.fuel_type !== undefined) filteredData.fuel_type = mapped.fuel_type;
  if (mapped.ownership !== undefined) filteredData.ownership = mapped.ownership;
  if (mapped.year !== undefined) filteredData.year = mapped.year;
  if (mapped.description !== undefined) filteredData.description = mapped.description;
  if (mapped.status !== undefined) filteredData.status = mapped.status;

  if (mapped.vehicle_type_id || mapped.vehicle_type) {
    const typeInput = mapped.vehicle_type_id || mapped.vehicle_type;
    const vType = isUuid(typeInput)
      ? await CarType.findByPk(typeInput)
      : await CarType.findOne({ where: { [Op.or]: [{ slug: typeInput.toLowerCase() }, { name: typeInput }] } });
    if (vType) filteredData.vehicle_type_id = vType.id;
  }

  if (mapped.brand_id || mapped.brand) {
    const brandInput = mapped.brand_id || mapped.brand;
    const br = isUuid(brandInput)
      ? await Brand.findByPk(brandInput)
      : await Brand.findOne({ where: { name: brandInput } });
    if (br) filteredData.brand_id = br.id;
  }

  if (mapped.state_id !== undefined) filteredData.state_id = mapped.state_id || null;
  if (mapped.district_id !== undefined) filteredData.district_id = mapped.district_id || null;
  if (mapped.city_id !== undefined) filteredData.city_id = mapped.city_id || null;

  // Handle video update / removal
  if (files && files.video && files.video[0]) {
    filteredData.video_url = getFileUrl(files.video[0]);
    if (vehicle.video_url && vehicle.video_url !== filteredData.video_url) {
      const oldVidPid = extractPublicIdFromUrl(vehicle.video_url);
      if (oldVidPid) deleteCloudinaryMedia(oldVidPid).catch(() => { });
    }
  } else if (rawData.video_url !== undefined) {
    filteredData.video_url = getFileUrl(rawData.video_url) || null;
    if (vehicle.video_url && filteredData.video_url === null) {
      const oldVidPid = extractPublicIdFromUrl(vehicle.video_url);
      if (oldVidPid) deleteCloudinaryMedia(oldVidPid).catch(() => { });
    }
  } else if (rawData.remove_video === true || rawData.remove_video === 'true') {
    filteredData.video_url = null;
    if (vehicle.video_url) {
      const oldVidPid = extractPublicIdFromUrl(vehicle.video_url);
      if (oldVidPid) deleteCloudinaryMedia(oldVidPid).catch(() => { });
    }
  }

  // Handle audio update / removal
  if (files && files.audio && files.audio[0]) {
    filteredData.audio_url = getFileUrl(files.audio[0]);
    if (vehicle.audio_url && vehicle.audio_url !== filteredData.audio_url) {
      const oldAudPid = extractPublicIdFromUrl(vehicle.audio_url);
      if (oldAudPid) deleteCloudinaryMedia(oldAudPid).catch(() => { });
    }
  } else if (rawData.audio_url !== undefined) {
    filteredData.audio_url = getFileUrl(rawData.audio_url) || null;
    if (vehicle.audio_url && filteredData.audio_url === null) {
      const oldAudPid = extractPublicIdFromUrl(vehicle.audio_url);
      if (oldAudPid) deleteCloudinaryMedia(oldAudPid).catch(() => { });
    }
  } else if (rawData.remove_audio === true || rawData.remove_audio === 'true') {
    filteredData.audio_url = null;
    if (vehicle.audio_url) {
      const oldAudPid = extractPublicIdFromUrl(vehicle.audio_url);
      if (oldAudPid) deleteCloudinaryMedia(oldAudPid).catch(() => { });
    }
  }

  const transaction = await sequelize.transaction();
  try {
    await vehicle.update(filteredData, { transaction });

    // Handle replace images if requested
    if (rawData.replace_images === true || rawData.replace_images === 'true') {
      const oldImages = await CommercialVehicleImage.findAll({
        where: { commercial_vehicle_id: vehicle.id },
        transaction,
      });
      for (const img of oldImages) {
        if (img.public_id) deleteCloudinaryMedia(img.public_id).catch(() => { });
      }
      await CommercialVehicleImage.destroy({
        where: { commercial_vehicle_id: vehicle.id },
        transaction,
      });
    }

    // Handle new uploaded images
    const imageRecords = [];
    if (files && files.primary_image && files.primary_image[0]) {
      const pUrl = getFileUrl(files.primary_image[0]);
      if (pUrl) {
        // unset existing primary first
        await CommercialVehicleImage.update(
          { is_primary: false },
          { where: { commercial_vehicle_id: vehicle.id }, transaction }
        );
        imageRecords.push({
          commercial_vehicle_id: vehicle.id,
          image_url: pUrl,
          public_id: getFilePublicId(files.primary_image[0], pUrl),
          is_primary: true,
          sort_order: 0,
        });
      }
    }

    const secFiles = (files ? files.secondary_images || files.images || [] : []);
    let order = 10;
    for (const file of secFiles) {
      const sUrl = getFileUrl(file);
      if (sUrl) {
        imageRecords.push({
          commercial_vehicle_id: vehicle.id,
          image_url: sUrl,
          public_id: getFilePublicId(file, sUrl),
          is_primary: false,
          sort_order: order++,
        });
      }
    }

    if (imageRecords.length > 0) {
      await CommercialVehicleImage.bulkCreate(imageRecords, { transaction });
    }

    await transaction.commit();
  } catch (err) {
    await transaction.rollback();
    throw err;
  }

  await invalidateCommercialCaches(vehicle.id, userId);

  if (vehicle.status === 'active') {
    notificationQueue.add({ commercialVehicleId: vehicle.id }).catch((err) => {
      console.error('[Commercial Service] Failed to enqueue commercial vehicle matching job on update:', err);
    });
  }

  return exports.getCommercialVehicleById(vehicle.id, { id: userId, role: userRole });
};

/**
 * Delete Commercial Vehicle (Soft Delete)
 */
exports.deleteCommercialVehicle = async (id, userId, userRole) => {
  const vehicle = await CommercialVehicle.findByPk(id);
  if (!vehicle) throw new AppError('Commercial vehicle not found', 404);

  if (vehicle.user_id !== userId && userRole !== 'admin') {
    throw new AppError('You are not authorized to delete this listing', 403);
  }

  await vehicle.update({ status: 'deleted', deleted_at: new Date() });

  await invalidateCommercialCaches(vehicle.id, userId);

  return { success: true, message: 'Commercial vehicle deleted successfully.' };
};

/**
 * Mark Commercial Vehicle as Sold
 */
exports.markAsSold = async (id, userId, userRole) => {
  const vehicle = await CommercialVehicle.findByPk(id);
  if (!vehicle) throw new AppError('Commercial vehicle not found', 404);

  if (vehicle.user_id !== userId && userRole !== 'admin') {
    throw new AppError('You are not authorized to update this listing', 403);
  }

  if (vehicle.status === 'sold') {
    throw new AppError('Commercial vehicle is already marked as sold', 400);
  }

  await vehicle.update({ status: 'sold' });

  await invalidateCommercialCaches(vehicle.id, userId);

  return exports.getCommercialVehicleById(vehicle.id, { id: userId, role: userRole });
};

/**
 * Add Images to Commercial Vehicle
 */
exports.addImages = async (id, userId, userRole, files) => {
  const vehicle = await CommercialVehicle.findByPk(id);
  if (!vehicle) throw new AppError('Commercial vehicle not found', 404);

  if (vehicle.user_id !== userId && userRole !== 'admin') {
    throw new AppError('Unauthorized', 403);
  }

  const uploadedFiles = files?.images || files?.secondary_images || [];
  if (uploadedFiles.length === 0) {
    throw new AppError('No images uploaded', 400);
  }

  const existingCount = await CommercialVehicleImage.count({
    where: { commercial_vehicle_id: vehicle.id },
  });

  const records = [];
  let order = existingCount;
  for (const f of uploadedFiles) {
    const url = getFileUrl(f);
    if (url) {
      records.push({
        commercial_vehicle_id: vehicle.id,
        image_url: url,
        public_id: getFilePublicId(f, url),
        is_primary: false,
        sort_order: order++,
      });
    }
  }

  if (records.length > 0) {
    await CommercialVehicleImage.bulkCreate(records);
  }

  await invalidateCommercialCaches(vehicle.id, userId);

  return exports.getCommercialVehicleById(vehicle.id, { id: userId, role: userRole });
};

/**
 * Delete a specific Commercial Vehicle Image
 */
exports.deleteImage = async (id, imageId, userId, userRole) => {
  const vehicle = await CommercialVehicle.findByPk(id);
  if (!vehicle) throw new AppError('Commercial vehicle not found', 404);

  if (vehicle.user_id !== userId && userRole !== 'admin') {
    throw new AppError('Unauthorized', 403);
  }

  const image = await CommercialVehicleImage.findOne({
    where: { id: imageId, commercial_vehicle_id: vehicle.id },
  });
  if (!image) throw new AppError('Image not found', 404);

  const wasPrimary = image.is_primary;
  const publicId = image.public_id;

  const transaction = await sequelize.transaction();
  try {
    await image.destroy({ transaction });

    // If deleted image was primary, promote next image
    if (wasPrimary) {
      const nextImage = await CommercialVehicleImage.findOne({
        where: { commercial_vehicle_id: vehicle.id },
        order: [['sort_order', 'ASC'], ['created_at', 'ASC']],
        transaction,
      });
      if (nextImage) {
        await nextImage.update({ is_primary: true }, { transaction });
      }
    }

    await transaction.commit();
  } catch (err) {
    await transaction.rollback();
    throw err;
  }

  if (publicId) deleteCloudinaryMedia(publicId).catch(() => { });

  await invalidateCommercialCaches(vehicle.id, userId);

  return { success: true, message: 'Image deleted successfully' };
};

/**
 * Set Primary Image for Commercial Vehicle
 */
exports.setPrimaryImage = async (id, imageId, userId, userRole) => {
  const vehicle = await CommercialVehicle.findByPk(id);
  if (!vehicle) throw new AppError('Commercial vehicle not found', 404);

  if (vehicle.user_id !== userId && userRole !== 'admin') {
    throw new AppError('Unauthorized', 403);
  }

  const targetImage = await CommercialVehicleImage.findOne({
    where: { id: imageId, commercial_vehicle_id: vehicle.id },
  });
  if (!targetImage) throw new AppError('Image not found', 404);

  const transaction = await sequelize.transaction();
  try {
    // 1. Unset all existing primaries for this vehicle
    await CommercialVehicleImage.update(
      { is_primary: false },
      { where: { commercial_vehicle_id: vehicle.id, is_primary: true }, transaction }
    );

    // 2. Set target image as primary
    await targetImage.update({ is_primary: true }, { transaction });

    await transaction.commit();
  } catch (err) {
    await transaction.rollback();
    throw err;
  }

  await invalidateCommercialCaches(vehicle.id, userId);

  return { success: true, message: 'Primary image updated successfully' };
};

/**
 * Standalone Video Upload for Commercial Vehicle
 */
exports.uploadCommercialVideo = async (vehicleId, userId, userRole, file) => {
  if (!file) throw new AppError('No video file provided', 400);

  const vehicle = await CommercialVehicle.findByPk(vehicleId);
  if (!vehicle) throw new AppError('Commercial vehicle not found', 404);

  if (vehicle.user_id !== userId && userRole !== 'admin') {
    throw new AppError('You are not authorized to update this listing', 403);
  }

  let videoUrl = file.path || file.secure_url;
  if (videoUrl && (videoUrl.startsWith('https://res.cloudinary.com/') || videoUrl.startsWith('http://res.cloudinary.com/'))) {
    videoUrl = videoUrl.replace('http://', 'https://');
  } else if (file.path && fs.existsSync(file.path)) {
    try {
      const result = await cloudinary.uploader.upload(file.path, {
        resource_type: 'video',
        folder: `autodeal4u/commercial/${vehicleId}/videos`,
        public_id: `video-${Date.now()}`,
      });
      videoUrl = result.secure_url;
      try { fs.unlinkSync(file.path); } catch (e) { }
    } catch (uploadErr) {
      try { fs.unlinkSync(file.path); } catch (e) { }
      throw new AppError(uploadErr.message || 'Failed to upload video to Cloudinary', 500);
    }
  }

  if (!videoUrl || !videoUrl.startsWith('https://res.cloudinary.com/')) {
    throw new AppError('Video upload failed: No valid Cloudinary URL returned.', 500);
  }

  if (vehicle.video_url && vehicle.video_url !== videoUrl) {
    const oldPid = extractPublicIdFromUrl(vehicle.video_url);
    if (oldPid) deleteCloudinaryMedia(oldPid).catch(() => { });
  }

  vehicle.video_url = videoUrl;
  await vehicle.save();
  await invalidateCommercialCaches(vehicle.id, userId);

  return videoUrl;
};

/**
 * Standalone Audio Upload for Commercial Vehicle
 */
exports.uploadCommercialAudio = async (vehicleId, userId, userRole, file) => {
  if (!file) throw new AppError('No audio file provided', 400);

  const vehicle = await CommercialVehicle.findByPk(vehicleId);
  if (!vehicle) throw new AppError('Commercial vehicle not found', 404);

  if (vehicle.user_id !== userId && userRole !== 'admin') {
    throw new AppError('You are not authorized to update this listing', 403);
  }

  let audioUrl = file.path || file.secure_url;
  if (audioUrl && (audioUrl.startsWith('https://res.cloudinary.com/') || audioUrl.startsWith('http://res.cloudinary.com/'))) {
    audioUrl = audioUrl.replace('http://', 'https://');
  } else if (file.path && fs.existsSync(file.path)) {
    try {
      const result = await cloudinary.uploader.upload(file.path, {
        resource_type: 'video',
        folder: `autodeal4u/commercial/${vehicleId}/audio`,
        public_id: `audio-${Date.now()}`,
      });
      audioUrl = result.secure_url;
      try { fs.unlinkSync(file.path); } catch (e) { }
    } catch (uploadErr) {
      try { fs.unlinkSync(file.path); } catch (e) { }
      throw new AppError(uploadErr.message || 'Failed to upload audio to Cloudinary', 500);
    }
  }

  if (!audioUrl || !audioUrl.startsWith('https://res.cloudinary.com/')) {
    throw new AppError('Audio upload failed: No valid Cloudinary URL returned.', 500);
  }

  if (vehicle.audio_url && vehicle.audio_url !== audioUrl) {
    const oldPid = extractPublicIdFromUrl(vehicle.audio_url);
    if (oldPid) deleteCloudinaryMedia(oldPid).catch(() => { });
  }

  vehicle.audio_url = audioUrl;
  await vehicle.save();
  await invalidateCommercialCaches(vehicle.id, userId);

  return audioUrl;
};

/**
 * Public Seller Commercial Listings
 */
exports.getSellerCommercialListings = async (sellerId, excludeVehicleId = null, page = 1, limit = 10, viewerUser = null) => {
  if (!isUuid(sellerId)) {
    throw new AppError('Invalid seller ID format', 400);
  }

  const seller = await User.findByPk(sellerId);
  if (!seller) {
    throw new AppError('Seller not found', 404);
  }

  const cacheKey = `seller:commercial:${sellerId}:${page}:${limit}:${excludeVehicleId || 'none'}`;
  let responseData = null;
  try {
    if (redisClient.isOpen) {
      const cached = await redisClient.get(cacheKey);
      if (cached) responseData = JSON.parse(cached);
    }
  } catch (err) {
    console.error('Redis cache error in getSellerCommercialListings:', err);
  }

  const parsedPage = Math.max(parseInt(page, 10) || 1, 1);
  const parsedLimit = Math.min(Math.max(parseInt(limit, 10) || 10, 1), 100);
  const offset = (parsedPage - 1) * parsedLimit;

  if (!responseData) {
    const whereClause = {
      user_id: sellerId,
      status: 'active',
    };
    if (excludeVehicleId && isUuid(excludeVehicleId)) {
      whereClause.id = { [Op.ne]: excludeVehicleId };
    }

    const { count, rows } = await CommercialVehicle.findAndCountAll({
      distinct: true,
      col: 'id',
      where: whereClause,
      include: [
        { model: CommercialVehicleImage, as: 'images', attributes: ['id', 'image_url', 'is_primary', 'sort_order'] },
        sellerInclude,
        { model: Brand, as: 'brand', attributes: ['id', 'name'] },
        { model: CarType, as: 'vehicleType', attributes: ['id', 'name'] },
        { model: State, as: 'state', attributes: ['id', 'name', 'code'] },
        { model: District, as: 'district', attributes: ['id', 'name'] },
        { model: City, as: 'city', attributes: ['id', 'name'] },
      ],
      order: [['created_at', 'DESC']],
      limit: parsedLimit,
      offset,
    });

    const vehicleIds = rows.map((v) => v.id);
    const wishlistCountMap = await getCommercialWishlistCountMap(vehicleIds);

    const transformedVehicles = rows.map((v) => {
      const transformed = transformCommercialVehicleImages(v, null, viewerUser);
      return {
        ...transformed,
        wishlist_count: wishlistCountMap[v.id] || 0,
      };
    });

    responseData = {
      listings: transformedVehicles,
      vehicles: transformedVehicles,
      cars: transformedVehicles,
      pagination: {
        page: parsedPage,
        limit: parsedLimit,
        total: count,
        totalPages: Math.ceil(count / parsedLimit) || 1,
      },
    };

    try {
      if (redisClient.isOpen) {
        await redisClient.setEx(cacheKey, 300, JSON.stringify(responseData));
      }
    } catch (err) { }
  }

  // Attach dynamic user-specific isWishlist without polluting cache
  let wishlistSet = new Set();
  const vList = responseData.listings || [];
  if (viewerUser?.id && vList.length > 0) {
    const vIds = vList.map((v) => v.id);
    const userWishlists = await Wishlist.findAll({
      where: { user_id: viewerUser.id, target_type: 'commercial', target_id: vIds },
      attributes: ['target_id'],
      raw: true,
    });
    wishlistSet = new Set(userWishlists.map((w) => w.target_id));
  }

  const finalVehicles = vList.map((v) => {
    const isW = wishlistSet.has(v.id);
    return {
      ...v,
      wishlist_count: parseInt(v.wishlist_count || 0, 10) || 0,
      isWishlist: isW,
      is_wishlist: isW,
    };
  });

  return {
    ...responseData,
    listings: finalVehicles,
    vehicles: finalVehicles,
    cars: finalVehicles,
  };
};

/**
 * Get Similar Commercial Vehicles
 */
exports.getSimilarCommercialVehicles = async (vehicleId, limit = 4, page = 1, viewerUser = null) => {
  if (!isUuid(vehicleId)) {
    throw new AppError('Invalid commercial vehicle ID format', 400);
  }

  const targetVehicle = await CommercialVehicle.findByPk(vehicleId);
  if (!targetVehicle) {
    throw new AppError('Commercial vehicle not found.', 404);
  }

  const parsedPage = Math.max(parseInt(page, 10) || 1, 1);
  const parsedLimit = Math.min(Math.max(parseInt(limit, 10) || 4, 1), 50);
  const cacheKeySimilar = `similar:commercial:${vehicleId}:${parsedPage}:${parsedLimit}`;

  let similarData = null;
  try {
    if (redisClient.isOpen) {
      const cached = await redisClient.get(cacheKeySimilar);
      if (cached) similarData = JSON.parse(cached);
    }
  } catch (err) {
    console.error('Redis cache error in getSimilarCommercialVehicles:', err);
  }

  const offset = (parsedPage - 1) * parsedLimit;

  if (!similarData) {
    // Step 1: Gather candidates (same brand or same vehicle_type)
    const candidateWhere = {
      status: 'active',
      id: { [Op.ne]: vehicleId },
      [Op.or]: [
        { brand_id: targetVehicle.brand_id },
        targetVehicle.vehicle_type_id ? { vehicle_type_id: targetVehicle.vehicle_type_id } : null,
      ].filter(Boolean),
    };

    let candidates = await CommercialVehicle.findAll({
      where: candidateWhere,
      include: [
        { model: CommercialVehicleImage, as: 'images', attributes: ['id', 'image_url', 'is_primary', 'sort_order'] },
        sellerInclude,
        { model: Brand, as: 'brand', attributes: ['id', 'name'] },
        { model: CarType, as: 'vehicleType', attributes: ['id', 'name'] },
        { model: State, as: 'state', attributes: ['id', 'name', 'code'] },
        { model: District, as: 'district', attributes: ['id', 'name'] },
        { model: City, as: 'city', attributes: ['id', 'name'] },
      ],
    });

    // Step 2: Relevance scoring
    let scoredCandidates = candidates.map((v) => {
      let score = 0;
      if (v.brand_id === targetVehicle.brand_id) score += 50;
      if (v.vehicle_type_id && targetVehicle.vehicle_type_id && v.vehicle_type_id === targetVehicle.vehicle_type_id) score += 40;
      if (v.fuel_type && targetVehicle.fuel_type && v.fuel_type.toLowerCase() === targetVehicle.fuel_type.toLowerCase()) score += 10;
      if (v.ownership && targetVehicle.ownership && v.ownership === targetVehicle.ownership) score += 5;

      if (targetVehicle.price && v.price) {
        const diff = Math.abs(parseFloat(v.price) - parseFloat(targetVehicle.price)) / parseFloat(targetVehicle.price);
        if (diff <= 0.20) score += 20;
      }

      if (targetVehicle.year && v.year) {
        if (Math.abs(v.year - targetVehicle.year) <= 3) score += 10;
      }
      return { vehicle: v, score };
    });

    scoredCandidates.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return new Date(b.vehicle.created_at) - new Date(a.vehicle.created_at);
    });

    // Step 3: Fallback if no candidate matched
    if (scoredCandidates.length === 0) {
      const fallback = await CommercialVehicle.findAll({
        where: {
          status: 'active',
          id: { [Op.ne]: vehicleId },
        },
        include: [
          { model: CommercialVehicleImage, as: 'images', attributes: ['id', 'image_url', 'is_primary', 'sort_order'] },
          sellerInclude,
          { model: Brand, as: 'brand', attributes: ['id', 'name'] },
          { model: CarType, as: 'vehicleType', attributes: ['id', 'name'] },
          { model: State, as: 'state', attributes: ['id', 'name', 'code'] },
          { model: District, as: 'district', attributes: ['id', 'name'] },
          { model: City, as: 'city', attributes: ['id', 'name'] },
        ],
        order: [['created_at', 'DESC']],
        limit: parsedLimit,
      });
      scoredCandidates = fallback.map((vehicle) => ({ vehicle, score: 0 }));
    }

    const total = scoredCandidates.length;
    const paginatedSlice = scoredCandidates.slice(offset, offset + parsedLimit).map((sc) => sc.vehicle);
    const vehicleIds = paginatedSlice.map((v) => v.id);
    const wishlistCountMap = await getCommercialWishlistCountMap(vehicleIds);

    const transformedVehicles = paginatedSlice.map((v) => {
      const transformed = transformCommercialVehicleImages(v, null, viewerUser);
      return {
        ...transformed,
        wishlist_count: wishlistCountMap[v.id] || 0,
      };
    });

    similarData = {
      data: transformedVehicles,
      vehicles: transformedVehicles,
      cars: transformedVehicles,
      pagination: {
        page: parsedPage,
        limit: parsedLimit,
        total,
        totalPages: Math.ceil(total / parsedLimit) || 1,
      },
    };

    try {
      if (redisClient.isOpen) {
        await redisClient.setEx(cacheKeySimilar, 300, JSON.stringify(similarData));
      }
    } catch (err) { }
  }

  // Attach dynamic user-specific isWishlist without polluting cache
  let wishlistSet = new Set();
  const vList = similarData.data || [];
  if (viewerUser?.id && vList.length > 0) {
    const vIds = vList.map((v) => v.id);
    const userWishlists = await Wishlist.findAll({
      where: { user_id: viewerUser.id, target_type: 'commercial', target_id: vIds },
      attributes: ['target_id'],
      raw: true,
    });
    wishlistSet = new Set(userWishlists.map(w => w.target_id));
  }

  const finalVehicles = vList.map((v) => {
    const isW = wishlistSet.has(v.id);
    return {
      ...v,
      wishlist_count: parseInt(v.wishlist_count || 0, 10) || 0,
      isWishlist: isW,
      is_wishlist: isW,
    };
  });

  return {
    ...similarData,
    data: finalVehicles,
    vehicles: finalVehicles,
    cars: finalVehicles,
  };
};

/**
 * Get Recommended Commercial Vehicles
 */
exports.getRecommendedCommercialVehicles = async (targetVehicleId = null, currentUserId = null, limit = 4, viewerUser = null, excludeIds = []) => {
  const parsedLimit = Math.min(Math.max(parseInt(limit, 10) || 4, 1), 50);
  const cacheKey = `recommended:commercial:${targetVehicleId || 'general'}:${currentUserId || 'trending'}:${parsedLimit}`;

  let transformed = null;
  try {
    if (redisClient.isOpen) {
      const cached = await redisClient.get(cacheKey);
      if (cached) transformed = JSON.parse(cached);
    }
  } catch (err) {
    console.error('Redis cache error in getRecommendedCommercialVehicles:', err);
  }

  if (!transformed) {
    const allExcludeIds = [...(targetVehicleId ? [targetVehicleId] : []), ...(Array.isArray(excludeIds) ? excludeIds : [])];

    const whereClause = {
      status: 'active',
      ...(allExcludeIds.length > 0 ? { id: { [Op.notIn]: allExcludeIds } } : {}),
    };

    const recommendedRows = await CommercialVehicle.findAll({
      where: whereClause,
      include: [
        { model: CommercialVehicleImage, as: 'images', attributes: ['id', 'image_url', 'is_primary', 'sort_order'] },
        sellerInclude,
        { model: Brand, as: 'brand', attributes: ['id', 'name'] },
        { model: CarType, as: 'vehicleType', attributes: ['id', 'name'] },
        { model: State, as: 'state', attributes: ['id', 'name', 'code'] },
        { model: District, as: 'district', attributes: ['id', 'name'] },
        { model: City, as: 'city', attributes: ['id', 'name'] },
      ],
      order: [
        ['is_featured', 'DESC'],
        ['views_count', 'DESC'],
        ['created_at', 'DESC'],
      ],
      limit: parsedLimit,
    });

    const vehicleIds = recommendedRows.map((v) => v.id);
    const wishlistCountMap = await getCommercialWishlistCountMap(vehicleIds);

    transformed = recommendedRows.map((v) => {
      const item = transformCommercialVehicleImages(v, null, viewerUser);
      return {
        ...item,
        wishlist_count: wishlistCountMap[v.id] || 0,
      };
    });

    try {
      if (redisClient.isOpen) {
        await redisClient.setEx(cacheKey, 300, JSON.stringify(transformed));
      }
    } catch (err) { }
  }

  // Attach dynamic user-specific isWishlist without polluting cache
  let wishlistSet = new Set();
  const vList = transformed || [];
  if (viewerUser?.id && vList.length > 0) {
    const vIds = vList.map((v) => v.id);
    const userWishlists = await Wishlist.findAll({
      where: { user_id: viewerUser.id, target_type: 'commercial', target_id: vIds },
      attributes: ['target_id'],
      raw: true,
    });
    wishlistSet = new Set(userWishlists.map(w => w.target_id));
  }

  const finalVehicles = vList.map((v) => {
    const isW = wishlistSet.has(v.id);
    return {
      ...v,
      wishlist_count: parseInt(v.wishlist_count || 0, 10) || 0,
      isWishlist: isW,
      is_wishlist: isW,
    };
  });

  return finalVehicles;
};

/**
 * Combined Similar and Recommended Commercial Vehicles
 */
exports.getSimilarRecommended = async (vehicleId, currentUserId = null, limit = 4, page = 1, viewerUser = null) => {
  const similarData = await exports.getSimilarCommercialVehicles(vehicleId, limit, page, viewerUser);
  const similarIds = (similarData.data || []).map((v) => v.id);
  const recommendedData = await exports.getRecommendedCommercialVehicles(vehicleId, currentUserId, limit, viewerUser, similarIds);

  return {
    similarVehicles: similarData,
    recommendedVehicles: recommendedData,
    similarCars: similarData, // alias for car frontend compatibility
    recommendedCars: recommendedData, // alias for car frontend compatibility
    similar: similarData,
    recommended: recommendedData,
  };
};

/**
 * Record a commercial vehicle view (Unique per user tracking & live metrics)
 */
exports.recordView = async (vehicleId, userId = null) => {
  const vehicle = await CommercialVehicle.findByPk(vehicleId, { attributes: ['id', 'user_id'] });
  if (!vehicle) return;
  if (userId && vehicle.user_id === userId) return; // Don't count seller's own views

  await vehicle.increment('views_count');

  try {
    if (userId) {
      const existing = await View.findOne({
        where: { target_type: 'commercial', target_id: vehicleId, user_id: userId },
      });
      if (existing) {
        await existing.update({ timestamp: new Date() });
      } else {
        await View.create({
          target_type: 'commercial',
          target_id: vehicleId,
          user_id: userId,
          timestamp: new Date(),
        });
      }
    } else {
      await View.create({
        target_type: 'commercial',
        target_id: vehicleId,
        user_id: null,
        timestamp: new Date(),
      });
    }

    await clearCachePattern(`commercial:views:${vehicleId}:*`);
  } catch (err) {
    console.error('Failed to record commercial vehicle view:', err.message || err);
  }
};

/**
 * Record Customer Interaction on Commercial Vehicle (View, Call, WhatsApp, Message, Enquiry, Wishlist)
 */
exports.recordInteraction = async (vehicleId, userId = null, type = 'view', ipAddress = null, body = {}) => {
  const VALID_INTERACTION_TYPES = ['view', 'call', 'whatsapp', 'message', 'enquiry', 'wishlist'];
  if (!vehicleId || !VALID_INTERACTION_TYPES.includes(type)) return;

  const vehicle = await CommercialVehicle.findByPk(vehicleId, { attributes: ['id', 'user_id', 'status'], paranoid: false });
  if (!vehicle) return;
  if (userId && vehicle.user_id === userId) return; // Don't count seller's own interactions

  if (type === 'view') {
    return await exports.recordView(vehicleId, userId);
  }

  if (type === 'wishlist') {
    const wishlistService = require('./wishlistService');
    if (userId) {
      return await wishlistService.addToWishlist(userId, vehicleId, 'commercial');
    }
    return;
  }

  if (['call', 'whatsapp', 'message', 'enquiry'].includes(type)) {
    const leadService = require('./leadService');
    const source = type === 'enquiry' ? 'message' : type;

    try {
      if (userId || (body.name && body.phone)) {
        await leadService.createLead(userId, {
          target_id: vehicleId,
          target_type: 'commercial',
          source,
          name: body.name || null,
          phone: body.phone || body.contact_phone || null,
          contact_phone: body.contact_phone || body.phone || null,
          message: body.message || `Customer initiated ${source} enquiry`,
        });
      } else {
        // Fast click recording for guests (e.g. tapping WhatsApp button)
        const { Lead } = require('../models');
        await Lead.create({
          target_type: 'commercial',
          target_id: vehicleId,
          seller_id: vehicle.user_id,
          buyer_id: null,
          buyer_name: body.name || 'Guest User',
          buyer_phone: body.phone || body.contact_phone || 'N/A',
          contact_phone: body.contact_phone || body.phone || 'N/A',
          source,
          message: body.message || `Customer tapped ${source}`,
          status: 'new',
          is_viewed: false,
        });

        await clearCachePattern(`seller:leads:${vehicle.user_id}:*`);
        await clearCachePattern(`seller:lead_summary:${vehicle.user_id}:*`);
        await clearCachePattern(`car:leads:${vehicleId}:*`);

        const dashboardService = require('./dashboardService');
        await dashboardService.invalidateDashboardCache(vehicle.user_id);
      }
    } catch (leadErr) {
      console.warn(`Could not create lead on ${source} interaction for commercial vehicle ${vehicleId}: ${leadErr.message}`);
    }
  }
};

/**
 * Get Commercial Vehicle Types with Brand and Vehicle Counts
 * @param {Object} options
 * @param {boolean} options.includeEmpty - Include vehicle types with 0 active vehicles (default: true)
 * @param {boolean} options.includeBrands - Include brand list inside each vehicle type (default: false)
 * @returns {Promise<Array>}
 */
exports.getCommercialVehicleTypesWithCounts = async (options = {}) => {
  const includeEmpty = options.includeEmpty !== false && options.includeEmpty !== 'false';
  const includeBrands = options.includeBrands === true || options.includeBrands === 'true';

  const cacheKey = `commercial:vehicle_types:with_counts:empty=${includeEmpty}:brands=${includeBrands}`;
  try {
    if (redisClient && redisClient.isOpen) {
      const cached = await redisClient.get(cacheKey);
      if (cached) return JSON.parse(cached);
    }
  } catch (err) {
    console.error('Redis get error in getCommercialVehicleTypesWithCounts:', err);
  }

  // 1. Find Commercial Category
  const commCat = await findCategoryBySlug('commercial', { attributes: ['id'] });

  if (!commCat) {
    return [];
  }

  // 2. Fetch all active CarType records belonging to commercial category
  const types = await CarType.findAll({
    where: {
      is_active: true,
      category_id: commCat.id,
    },
    order: [
      ['order', 'ASC'],
      ['name', 'ASC'],
    ],
  });

  const typeIds = types.map((t) => t.id);
  if (typeIds.length === 0) {
    return [];
  }

  // 3. Parallel queries: active commercial vehicle counts and brand counts
  const [vehicleCounts, brandCounts, brandDetails] = await Promise.all([
    CommercialVehicle.findAll({
      attributes: [
        'vehicle_type_id',
        [Sequelize.fn('COUNT', Sequelize.col('id')), 'count'],
      ],
      where: {
        status: 'active',
        deleted_at: null,
        vehicle_type_id: typeIds,
      },
      group: ['vehicle_type_id'],
      raw: true,
    }),
    BrandType.findAll({
      attributes: [
        'type_id',
        [Sequelize.fn('COUNT', Sequelize.fn('DISTINCT', Sequelize.col('brand_id'))), 'count'],
      ],
      where: {
        type_id: typeIds,
      },
      group: ['type_id'],
      raw: true,
    }),
    includeBrands
      ? BrandType.findAll({
          where: { type_id: typeIds },
          include: [
            {
              model: Brand,
              as: 'brand',
              where: { is_active: true },
              attributes: ['id', 'name', 'slug', 'logo'],
            },
          ],
        })
      : Promise.resolve([]),
  ]);

  const vehicleCountMap = {};
  vehicleCounts.forEach((r) => {
    vehicleCountMap[r.vehicle_type_id] = parseInt(r.count, 10) || 0;
  });

  const brandCountMap = {};
  brandCounts.forEach((r) => {
    brandCountMap[r.type_id] = parseInt(r.count, 10) || 0;
  });

  const brandsPerTypeMap = {};
  if (includeBrands && Array.isArray(brandDetails)) {
    brandDetails.forEach((bt) => {
      if (bt.brand) {
        if (!brandsPerTypeMap[bt.type_id]) brandsPerTypeMap[bt.type_id] = [];
        brandsPerTypeMap[bt.type_id].push({
          id: bt.brand.id,
          name: bt.brand.name,
          slug: bt.brand.slug,
          logo_url: bt.brand.logo || null,
        });
      }
    });
  }

  let result = types.map((t) => {
    const vCount = vehicleCountMap[t.id] || 0;
    const bCount = brandCountMap[t.id] || (brandsPerTypeMap[t.id]?.length || 0);

    const item = {
      id: t.id,
      name: t.name,
      slug: t.slug,
      icon_url: t.icon_url || null,
      order: t.order,
      brands_count: bCount,
      vehicles_count: vCount,
      commercial_vehicles_count: vCount,
    };

    if (includeBrands) {
      item.brands = brandsPerTypeMap[t.id] || [];
    }

    return item;
  });

  if (!includeEmpty) {
    result = result.filter((item) => item.vehicles_count > 0);
  }

  // Sort: types with active vehicles first, then by display order, then alphabetical
  result.sort((a, b) => {
    if (b.vehicles_count !== a.vehicles_count) {
      return b.vehicles_count - a.vehicles_count;
    }
    if (a.order !== b.order) {
      return a.order - b.order;
    }
    return a.name.localeCompare(b.name);
  });

  try {
    if (redisClient && redisClient.isOpen) {
      await redisClient.setEx(cacheKey, 300, JSON.stringify(result));
    }
  } catch (err) {
    console.error('Redis set error in getCommercialVehicleTypesWithCounts:', err);
  }

  return result;
};

/**
 * Get Commercial Brands with Active Vehicle Counts
 * @param {Object} options
 * @param {string|null} options.vehicleTypeId - Optional vehicle type ID to filter brands and vehicle count
 * @param {boolean} options.includeEmpty - Include brands with 0 active vehicles (default: true)
 * @returns {Promise<Array>}
 */
exports.getCommercialBrandsWithCounts = async (options = {}) => {
  const vehicleTypeId = options.vehicleTypeId || options.vehicle_type_id || options.type_id || null;
  const includeEmpty = options.includeEmpty !== false && options.includeEmpty !== 'false';

  const cacheKey = `commercial:brands:with_counts:type=${vehicleTypeId || 'all'}:empty=${includeEmpty}`;
  try {
    if (redisClient && redisClient.isOpen) {
      const cached = await redisClient.get(cacheKey);
      if (cached) return JSON.parse(cached);
    }
  } catch (err) {
    console.error('Redis get error in getCommercialBrandsWithCounts:', err);
  }

  // 1. Find Commercial Category ID
  const commCat = await findCategoryBySlug('commercial', { attributes: ['id'] });

  if (!commCat) {
    return [];
  }

  // 2. Determine target commercial vehicle types
  let targetTypeIds = [];
  if (vehicleTypeId) {
    const isId = isUuid(vehicleTypeId);
    const typeObj = await CarType.findOne({
      where: isId ? { id: vehicleTypeId } : { slug: vehicleTypeId },
      attributes: ['id'],
    });
    if (typeObj) {
      targetTypeIds = [typeObj.id];
    } else {
      targetTypeIds = [vehicleTypeId];
    }
  } else {
    const commTypes = await CarType.findAll({
      where: { is_active: true, category_id: commCat.id },
      attributes: ['id'],
    });
    targetTypeIds = commTypes.map((t) => t.id);
  }

  // 3. Find brand IDs mapped to these vehicle types in brand_types junction table
  const mappedBrandTypes = targetTypeIds.length > 0
    ? await BrandType.findAll({
        attributes: ['brand_id'],
        where: { type_id: targetTypeIds },
        raw: true,
      })
    : [];
  const brandIdsSet = new Set(mappedBrandTypes.map((b) => b.brand_id));

  // 4. Query active commercial vehicle counts grouped by brand_id
  const vehicleWhere = {
    status: 'active',
    deleted_at: null,
  };
  if (targetTypeIds.length > 0) {
    vehicleWhere.vehicle_type_id = targetTypeIds.length === 1 ? targetTypeIds[0] : targetTypeIds;
  }

  const activeVehicles = await CommercialVehicle.findAll({
    attributes: [
      'brand_id',
      [Sequelize.fn('COUNT', Sequelize.col('id')), 'count'],
    ],
    where: vehicleWhere,
    group: ['brand_id'],
    raw: true,
  });

  const countMap = {};
  activeVehicles.forEach((v) => {
    countMap[v.brand_id] = parseInt(v.count, 10) || 0;
    brandIdsSet.add(v.brand_id);
  });

  const allBrandIds = Array.from(brandIdsSet);
  if (allBrandIds.length === 0) {
    return [];
  }

  // 5. Fetch brand details
  const brands = await Brand.findAll({
    where: {
      id: allBrandIds,
      is_active: true,
    },
    order: [['name', 'ASC']],
  });

  let result = brands.map((b) => {
    const count = countMap[b.id] || 0;
    return {
      id: b.id,
      name: b.name,
      slug: b.slug,
      logo: b.logo || null,
      logo_url: b.logo || b.logoUrl || null,
      is_active: Boolean(b.is_active),
      vehicles_count: count,
      commercial_vehicles_count: count,
    };
  });

  if (!includeEmpty) {
    result = result.filter((b) => b.vehicles_count > 0);
  }

  // Sort: brands with stock first, then alphabetical
  result.sort((a, b) => (b.vehicles_count - a.vehicles_count) || a.name.localeCompare(b.name));

  try {
    if (redisClient && redisClient.isOpen) {
      await redisClient.setEx(cacheKey, 300, JSON.stringify(result));
    }
  } catch (err) {
    console.error('Redis set error in getCommercialBrandsWithCounts:', err);
  }

  return result;
};

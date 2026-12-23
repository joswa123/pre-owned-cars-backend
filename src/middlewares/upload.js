const multer = require('multer');
const { CloudinaryStorage } = require('multer-storage-cloudinary');
const { cloudinary, isCloudinaryConfigured } = require('../config/cloudinary');
const path = require('path');
const crypto = require('crypto');
const { AppError } = require('../utils/errorHandler');

const isTestEnv = (process.env.NODE_ENV || '').trim() === 'test';

// Validate configuration for non-test environments
if (!isCloudinaryConfigured && !isTestEnv) {
  throw new Error('Cloudinary configuration missing. Uploads must be stored in Cloudinary for production.');
}

// ─── File Filter & MIME Definitions ────────────────────
const ALLOWED_IMAGE_MIMES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/heic',
  'image/bmp',
  'application/octet-stream',
];

const EXT_TO_IMAGE_MIME = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.heic': 'image/heic',
  '.bmp': 'image/bmp',
};

const ALLOWED_VIDEO_MIMES = [
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-matroska',
  'video/3gpp',
  'video/x-m4v',
  'video/mpeg',
  'video/avi',
  'video/x-msvideo',
  'application/octet-stream',
];

const ALLOWED_VIDEO_EXTS = ['.mp4', '.webm', '.mov', '.mkv', '.3gp', '.m4v', '.avi'];

const ALLOWED_AUDIO_MIMES = [
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/aac',
  'audio/x-aac',
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'audio/ogg',
  'audio/webm',
  'audio/3gpp',
  'audio/amr',
  'audio/flac',
  'application/ogg',
  'application/octet-stream',
];

const ALLOWED_AUDIO_EXTS = ['.mp3', '.wav', '.aac', '.m4a', '.ogg', '.webm', '.3gp', '.amr', '.flac'];

// Image-only filter
const imageFileFilter = (req, file, cb) => {
  const mimetype = (file.mimetype || '').toLowerCase();
  const ext = path.extname(file.originalname || '').toLowerCase();

  if (EXT_TO_IMAGE_MIME[ext] || ALLOWED_IMAGE_MIMES.includes(mimetype)) {
    if (EXT_TO_IMAGE_MIME[ext]) {
      file.mimetype = EXT_TO_IMAGE_MIME[ext];
    }
    return cb(null, true);
  }

  return cb(new AppError('Invalid image format. Allowed formats: JPG, JPEG, PNG, WEBP, GIF, HEIC.', 400), false);
};

// Video-only filter
const videoFileFilter = (req, file, cb) => {
  const mimetype = (file.mimetype || '').toLowerCase();
  const ext = path.extname(file.originalname || '').toLowerCase();

  if (ALLOWED_VIDEO_EXTS.includes(ext) || (ALLOWED_VIDEO_MIMES.includes(mimetype) && mimetype !== 'application/octet-stream')) {
    return cb(null, true);
  }
  return cb(new AppError('Invalid video format. Allowed formats: MP4, WebM, MOV, MKV, 3GP, M4V, AVI.', 400), false);
};

// Audio-only filter
const audioFileFilter = (req, file, cb) => {
  const mimetype = (file.mimetype || '').toLowerCase();
  const ext = path.extname(file.originalname || '').toLowerCase();

  if (ALLOWED_AUDIO_EXTS.includes(ext) || (ALLOWED_AUDIO_MIMES.includes(mimetype) && mimetype !== 'application/octet-stream')) {
    return cb(null, true);
  }
  return cb(new AppError('Invalid audio format. Allowed formats: MP3, WAV, AAC, M4A, OGG, FLAC.', 400), false);
};

// Combined Car Media filter
const carMediaFileFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname || '').toLowerCase();
  const mimetype = (file.mimetype || '').toLowerCase();

  if (file.fieldname === 'video') {
    if (ALLOWED_VIDEO_EXTS.includes(ext) || (ALLOWED_VIDEO_MIMES.includes(mimetype) && mimetype !== 'application/octet-stream')) {
      return cb(null, true);
    }
    return cb(new AppError('Invalid video format. Allowed formats: MP4, WebM, MOV, MKV, 3GP, M4V, AVI.', 400), false);
  }

  if (file.fieldname === 'audio') {
    if (ALLOWED_AUDIO_EXTS.includes(ext) || (ALLOWED_AUDIO_MIMES.includes(mimetype) && mimetype !== 'application/octet-stream')) {
      return cb(null, true);
    }
    return cb(new AppError('Invalid audio format. Allowed formats: MP3, WAV, AAC, M4A, OGG, FLAC.', 400), false);
  }

  if (file.fieldname === 'primary_image' || file.fieldname === 'secondary_images' || file.fieldname === 'images') {
    return imageFileFilter(req, file, cb);
  }

  return cb(new AppError(`Unexpected field "${file.fieldname}". Allowed file fields: primary_image, secondary_images, images, video, audio.`, 400), false);
};

// ─── Cloudinary Storages (Zero Local Disk Writes) ───────────────────

// Common image transformation at upload time:
// quality: "auto:good", fetch_format: "auto", max width 1600px, crop: "limit"
const IMAGE_UPLOAD_TRANSFORMATION = [
  { width: 1600, crop: 'limit', quality: 'auto:good', fetch_format: 'auto' },
];

/**
 * Creates an in-memory stream-consuming mock storage for automated test suites
 * that send dummy text strings for video/audio.
 */
function resolveMediaFolderContext(req) {
  const isBicycle = req.baseUrl?.includes('bicycles') || req.originalUrl?.includes('bicycles') || Boolean(req.bicycleId);
  const isSparePart = req.baseUrl?.includes('spare-parts') || req.originalUrl?.includes('spare-parts') || Boolean(req.sparePartId);
  const isBike = req.baseUrl?.includes('bikes') || req.originalUrl?.includes('bikes') || req.baseUrl?.includes('scooters') || req.originalUrl?.includes('scooters') || Boolean(req.bikeId);
  const isCommercial = req.baseUrl?.includes('commercial') || req.originalUrl?.includes('commercial') || Boolean(req.commercialVehicleId);

  if (isBicycle) {
    const entityId = req.bicycleId || req.params?.id || req.body?.bicycle_id || crypto.randomUUID();
    req.bicycleId = entityId;
    return { entityFolder: 'bicycles', entityId, imagePrefix: 'bicycle' };
  }
  if (isSparePart) {
    const entityId = req.sparePartId || req.params?.id || req.body?.spare_part_id || crypto.randomUUID();
    req.sparePartId = entityId;
    return { entityFolder: 'spare-parts', entityId, imagePrefix: 'spare-part' };
  }
  if (isBike) {
    const entityId = req.bikeId || req.params?.id || req.body?.bike_id || crypto.randomUUID();
    req.bikeId = entityId;
    return { entityFolder: 'bikes', entityId, imagePrefix: 'bike' };
  }
  if (isCommercial) {
    const entityId = req.commercialVehicleId || req.params?.id || req.body?.commercial_vehicle_id || crypto.randomUUID();
    req.commercialVehicleId = entityId;
    return { entityFolder: 'commercial', entityId, imagePrefix: 'commercial' };
  }
  const entityId = req.carId || req.params?.id || req.body?.car_id || crypto.randomUUID();
  req.carId = entityId;
  return { entityFolder: 'cars', entityId, imagePrefix: 'media' };
}

function createTestMediaStorage(resourceType) {
  return {
    _handleFile(req, file, cb) {
      file.stream.resume(); // Drain stream in memory
      const { entityFolder, entityId, imagePrefix } = resolveMediaFolderContext(req);
      const uuid = crypto.randomUUID();
      const prefix = file.fieldname === 'video' ? 'video' : (file.fieldname === 'audio' ? 'audio' : imagePrefix);
      const ext = file.fieldname === 'video' ? 'mp4' : (file.fieldname === 'audio' ? 'mp3' : 'png');
      const publicId = `autodeal4u/${entityFolder}/${entityId}/${prefix}-${uuid}`;
      const secureUrl = `https://res.cloudinary.com/${process.env.CLOUDINARY_CLOUD_NAME || 'fub1whjx'}/${resourceType}/upload/v${Date.now()}/${publicId}.${ext}`;

      cb(null, {
        path: secureUrl,
        size: file.size || 42,
        filename: publicId,
        secure_url: secureUrl,
        public_id: publicId,
      });
    },
    _removeFile(req, file, cb) {
      cb(null);
    },
  };
}

// Video storage
const videoStorage = isTestEnv
  ? createTestMediaStorage('video')
  : new CloudinaryStorage({
      cloudinary,
      params: async (req, file) => {
        const { entityFolder, entityId } = resolveMediaFolderContext(req);
        const uuid = crypto.randomUUID();
        return {
          folder: `autodeal4u/${entityFolder}/${entityId}/videos`,
          resource_type: 'video',
          public_id: `video-${uuid}`,
        };
      },
    });

// Audio storage
const audioStorage = isTestEnv
  ? createTestMediaStorage('video')
  : new CloudinaryStorage({
      cloudinary,
      params: async (req, file) => {
        const { entityFolder, entityId } = resolveMediaFolderContext(req);
        const uuid = crypto.randomUUID();
        return {
          folder: `autodeal4u/${entityFolder}/${entityId}/audio`,
          resource_type: 'video', // Cloudinary handles audio as video resource type
          public_id: `audio-${uuid}`,
        };
      },
    });

// Combined car media storage: handles primary_image, images, video, and audio
// Streams images directly to Cloudinary across ALL environments.
const carMediaCloudinaryStorage = new CloudinaryStorage({
  cloudinary,
  params: async (req, file) => {
    const carId = req.carId || req.params?.id || req.body?.car_id || crypto.randomUUID();
    req.carId = carId;
    const uuid = crypto.randomUUID();

    if (file.fieldname === 'video') {
      return {
        folder: `autodeal4u/cars/${carId}/videos`,
        resource_type: 'video',
        public_id: `video-${uuid}`,
      };
    }
    if (file.fieldname === 'audio') {
      return {
        folder: `autodeal4u/cars/${carId}/audio`,
        resource_type: 'video',
        public_id: `audio-${uuid}`,
      };
    }

    const prefix = file.fieldname === 'primary_image' ? 'primary' : 'car';
    return {
      folder: `autodeal4u/cars/${carId}`,
      resource_type: 'image',
      allowed_formats: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'bmp'],
      transformation: IMAGE_UPLOAD_TRANSFORMATION,
      public_id: `${prefix}-${uuid}`,
    };
  },
});

const carMediaStorage = isTestEnv
  ? {
      _handleFile(req, file, cb) {
        if (file.fieldname === 'video' || file.fieldname === 'audio') {
          return createTestMediaStorage('video')._handleFile(req, file, cb);
        }
        return createTestMediaStorage('image')._handleFile(req, file, cb);
      },
      _removeFile(req, file, cb) {
        cb(null);
      },
    }
  : carMediaCloudinaryStorage;

// ─── Factory: Create a Cloudinary-backed Multer instance for Other Entities ─
function createUpload(folderName, extraParams = {}, fieldName = 'image', maxFileSize = 5 * 1024 * 1024) {
  const prefix = folderName === 'banners' ? 'banner' : (folderName === 'brands' ? 'brand' : (folderName === 'categories' ? 'category' : folderName));
  const storage = isTestEnv
    ? {
        _handleFile(req, file, cb) {
          file.stream.resume();
          const uuid = crypto.randomUUID();
          const publicId = `autodeal4u/${folderName}/${prefix}-${uuid}`;
          const secureUrl = `https://res.cloudinary.com/${process.env.CLOUDINARY_CLOUD_NAME || 'demo'}/image/upload/v${Date.now()}/${publicId}.png`;
          cb(null, {
            path: secureUrl,
            filename: publicId,
            size: 1024,
            mimetype: file.mimetype || 'image/png',
          });
        },
        _removeFile(req, file, cb) {
          cb(null);
        },
      }
    : new CloudinaryStorage({
        cloudinary,
        params: async (req, file) => {
          const uuid = crypto.randomUUID();
          return {
            folder: `autodeal4u/${folderName}`,
            allowed_formats: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'bmp'],
            transformation: IMAGE_UPLOAD_TRANSFORMATION,
            public_id: `${prefix}-${uuid}`,
            ...extraParams,
          };
        },
      });

  const rawMulter = multer({
    storage,
    limits: { fileSize: maxFileSize },
    fileFilter: imageFileFilter,
  });

  const middleware = (req, res, next) => {
    // If request is application/json or no multipart boundary, skip multer execution
    const contentType = req.headers['content-type'] || '';
    if (!contentType.includes('multipart/form-data')) {
      return next();
    }
    rawMulter.fields([
      { name: fieldName, maxCount: 1 },
      { name: 'logo', maxCount: 1 },
      { name: 'image', maxCount: 1 },
      { name: 'icon', maxCount: 1 },
    ])(req, res, (err) => {
      if (err) return next(err);
      if (!req.file && req.files) {
        req.file = req.files[fieldName]?.[0] || req.files.logo?.[0] || req.files.image?.[0] || req.files.icon?.[0] || null;
      }
      next();
    });
  };

  const wrapped = wrapMulter(middleware);
  wrapped.single = (field) => wrapMulter((req, res, next) => {
    const contentType = req.headers['content-type'] || '';
    if (!contentType.includes('multipart/form-data')) {
      return next();
    }
    rawMulter.single(field)(req, res, next);
  });
  wrapped.fields = (fields) => wrapMulter(rawMulter.fields(fields));

  return wrapped;
}

const MAX_CAR_IMAGES = parseInt(process.env.MAX_CAR_IMAGES, 10) || 20;
const MAX_COMMERCIAL_IMAGES = 10;
const MAX_BIKE_IMAGES = 12;
const MAX_SPARE_PART_IMAGES = 12;
const MAX_BICYCLE_IMAGES = 12;

const FIELD_MAX_BYTES = {
  video: 100 * 1024 * 1024, // 100 MB
  audio: 20 * 1024 * 1024,  // 20 MB
  primary_image: 10 * 1024 * 1024,
  secondary_images: 10 * 1024 * 1024,
  images: 10 * 1024 * 1024,
};

const FIELD_MAX_COUNTS = {
  primary_image: 1,
  secondary_images: MAX_CAR_IMAGES,
  images: MAX_CAR_IMAGES,
  video: 1,
  audio: 1,
  profile_picture: 1,
  customerProfile: 1,
  dealerProfile: 1,
  image: 1,
  icon: 1,
  logo: 1,
};

function validateUploadedFieldSizes(req, next) {
  const collected = [];
  if (req.file) collected.push(req.file);
  if (req.files) {
    if (Array.isArray(req.files)) {
      collected.push(...req.files);
    } else {
      Object.values(req.files).forEach((arr) => {
        if (Array.isArray(arr)) collected.push(...arr);
      });
    }
  }

  for (const file of collected) {
    const field = file?.fieldname;
    const maxBytes = FIELD_MAX_BYTES[field];
    const actualSize = Number(file?.size || 0);
    if (maxBytes && actualSize > maxBytes) {
      const mbLimit = Math.round(maxBytes / (1024 * 1024));
      return next(new AppError(`File size exceeds allowable limit (${mbLimit}MB) for field "${field}".`, 413, 'FILE_TOO_LARGE'));
    }
  }
  return next();
}

// ─── Multer Error Handling Wrapper ───────────────────────
function wrapMulter(multerMiddleware) {
  return (req, res, next) => {
    const contentType = req.headers['content-type'] || '';
    if (!contentType.includes('multipart/form-data')) {
      return next();
    }
    multerMiddleware(req, res, (err) => {
      if (err) {
        if (err instanceof multer.MulterError) {
          if (err.code === 'LIMIT_FILE_SIZE') {
            const field = err.field;
            let limitDesc = '10MB for images, 20MB for audio, 100MB for video';
            if (field === 'video') limitDesc = '100MB';
            else if (field === 'audio') limitDesc = '20MB';
            else if (field === 'primary_image' || field === 'images' || field === 'image' || field === 'icon' || field === 'profile_picture' || field === 'customerProfile' || field === 'dealerProfile') limitDesc = '5MB';
            return next(new AppError(`File size exceeds allowable limit (${limitDesc}) for field "${field || 'file'}".`, 413, 'FILE_TOO_LARGE'));
          }
          if (err.code === 'LIMIT_UNEXPECTED_FILE') {
            if (err.field && FIELD_MAX_COUNTS[err.field] !== undefined) {
              return next(new AppError(`Too many files uploaded for field "${err.field}". Maximum allowed is ${FIELD_MAX_COUNTS[err.field]}.`, 400));
            }
            return next(new AppError(`Unexpected field "${err.field}". Allowed file fields: primary_image, images, secondary_images, video, audio, image, icon.`, 400));
          }
          if (err.code === 'LIMIT_FILE_COUNT') {
            return next(new AppError(`Too many files uploaded for field "${err.field || 'files'}".`, 400));
          }
          return next(new AppError(`Upload error (${err.code}): ${err.message}`, 400));
        }
        if (err instanceof AppError) {
          return next(err);
        }
        if (err.http_code || (err.message && /cloudinary|cloud_name|api_key/i.test(err.message))) {
          return next(new AppError(`Cloudinary upload failed: ${err.message}`, err.http_code || 400, 'UPLOAD_FAILED'));
        }
        return next(new AppError(err.message || 'File upload failed', 400));
      }
      return validateUploadedFieldSizes(req, next);
    });
  };
}

// ─── Raw Multer Instances ───────────────────────────────
const uploadVideoRaw = multer({
  storage: videoStorage,
  limits: {
    fileSize: 100 * 1024 * 1024, // 100 MB
  },
  fileFilter: videoFileFilter,
});

const uploadAudioRaw = multer({
  storage: audioStorage,
  limits: {
    fileSize: 20 * 1024 * 1024, // 20 MB
  },
  fileFilter: audioFileFilter,
});

const carMediaUploadRaw = multer({
  storage: carMediaStorage,
  limits: {
    fileSize: 100 * 1024 * 1024, // 100 MB max per file
  },
  fileFilter: carMediaFileFilter,
}).fields([
  { name: 'primary_image', maxCount: 1 },
  { name: 'images', maxCount: MAX_CAR_IMAGES },
  { name: 'video', maxCount: 1 },
  { name: 'audio', maxCount: 1 },
]);

const commercialMediaCloudinaryStorage = new CloudinaryStorage({
  cloudinary,
  params: async (req, file) => {
    const vehicleId = req.commercialVehicleId || req.params?.id || req.body?.commercial_vehicle_id || crypto.randomUUID();
    req.commercialVehicleId = vehicleId;
    const uuid = crypto.randomUUID();

    if (file.fieldname === 'video') {
      return {
        folder: `autodeal4u/commercial/${vehicleId}/videos`,
        resource_type: 'video',
        public_id: `video-${uuid}`,
      };
    }
    if (file.fieldname === 'audio') {
      return {
        folder: `autodeal4u/commercial/${vehicleId}/audio`,
        resource_type: 'video',
        public_id: `audio-${uuid}`,
      };
    }

    const prefix = file.fieldname === 'primary_image' ? 'primary' : 'commercial';
    return {
      folder: `autodeal4u/commercial/${vehicleId}`,
      resource_type: 'image',
      allowed_formats: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'bmp'],
      transformation: IMAGE_UPLOAD_TRANSFORMATION,
      public_id: `${prefix}-${uuid}`,
    };
  },
});

const commercialMediaStorage = isTestEnv
  ? {
      _handleFile(req, file, cb) {
        if (file.fieldname === 'video' || file.fieldname === 'audio') {
          return createTestMediaStorage('video')._handleFile(req, file, cb);
        }
        return createTestMediaStorage('image')._handleFile(req, file, cb);
      },
      _removeFile(req, file, cb) {
        cb(null);
      },
    }
  : commercialMediaCloudinaryStorage;

const commercialMediaUploadRaw = multer({
  storage: commercialMediaStorage,
  limits: {
    fileSize: 100 * 1024 * 1024,
  },
  fileFilter: carMediaFileFilter,
}).fields([
  { name: 'primary_image', maxCount: 1 },
  { name: 'secondary_images', maxCount: MAX_COMMERCIAL_IMAGES },
  { name: 'images', maxCount: MAX_COMMERCIAL_IMAGES },
  { name: 'video', maxCount: 1 },
  { name: 'audio', maxCount: 1 },
]);

const bikeMediaCloudinaryStorage = new CloudinaryStorage({
  cloudinary,
  params: async (req, file) => {
    const bikeId = req.bikeId || req.params?.id || req.body?.bike_id || crypto.randomUUID();
    req.bikeId = bikeId;
    const uuid = crypto.randomUUID();

    if (file.fieldname === 'video') {
      return {
        folder: `autodeal4u/bikes/${bikeId}/videos`,
        resource_type: 'video',
        public_id: `video-${uuid}`,
      };
    }
    if (file.fieldname === 'audio') {
      return {
        folder: `autodeal4u/bikes/${bikeId}/audio`,
        resource_type: 'video',
        public_id: `audio-${uuid}`,
      };
    }

    const prefix = file.fieldname === 'primary_image' ? 'primary' : 'bike';
    return {
      folder: `autodeal4u/bikes/${bikeId}`,
      resource_type: 'image',
      allowed_formats: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'bmp'],
      transformation: IMAGE_UPLOAD_TRANSFORMATION,
      public_id: `${prefix}-${uuid}`,
    };
  },
});

const bikeMediaStorage = isTestEnv
  ? {
      _handleFile(req, file, cb) {
        if (file.fieldname === 'video' || file.fieldname === 'audio') {
          return createTestMediaStorage('video')._handleFile(req, file, cb);
        }
        return createTestMediaStorage('image')._handleFile(req, file, cb);
      },
      _removeFile(req, file, cb) {
        cb(null);
      },
    }
  : bikeMediaCloudinaryStorage;

const bikeMediaUploadRaw = multer({
  storage: bikeMediaStorage,
  limits: {
    fileSize: 100 * 1024 * 1024,
  },
  fileFilter: carMediaFileFilter,
}).fields([
  { name: 'primary_image', maxCount: 1 },
  { name: 'secondary_images', maxCount: MAX_BIKE_IMAGES },
  { name: 'images', maxCount: MAX_BIKE_IMAGES },
  { name: 'video', maxCount: 1 },
  { name: 'audio', maxCount: 1 },
]);

const sparePartMediaCloudinaryStorage = new CloudinaryStorage({
  cloudinary,
  params: async (req, file) => {
    const sparePartId = req.sparePartId || req.params?.id || req.body?.spare_part_id || crypto.randomUUID();
    req.sparePartId = sparePartId;
    const uuid = crypto.randomUUID();

    if (file.fieldname === 'video') {
      return {
        folder: `autodeal4u/spare-parts/${sparePartId}/videos`,
        resource_type: 'video',
        public_id: `video-${uuid}`,
      };
    }
    if (file.fieldname === 'audio') {
      return {
        folder: `autodeal4u/spare-parts/${sparePartId}/audio`,
        resource_type: 'video',
        public_id: `audio-${uuid}`,
      };
    }

    const prefix = file.fieldname === 'primary_image' ? 'primary' : 'spare-part';
    return {
      folder: `autodeal4u/spare-parts/${sparePartId}`,
      resource_type: 'image',
      allowed_formats: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'bmp'],
      transformation: IMAGE_UPLOAD_TRANSFORMATION,
      public_id: `${prefix}-${uuid}`,
    };
  },
});

const sparePartMediaStorage = isTestEnv
  ? {
      _handleFile(req, file, cb) {
        if (file.fieldname === 'video' || file.fieldname === 'audio') {
          return createTestMediaStorage('video')._handleFile(req, file, cb);
        }
        return createTestMediaStorage('image')._handleFile(req, file, cb);
      },
      _removeFile(req, file, cb) {
        cb(null);
      },
    }
  : sparePartMediaCloudinaryStorage;

const sparePartMediaUploadRaw = multer({
  storage: sparePartMediaStorage,
  limits: {
    fileSize: 100 * 1024 * 1024,
  },
  fileFilter: carMediaFileFilter,
}).fields([
  { name: 'primary_image', maxCount: 1 },
  { name: 'secondary_images', maxCount: MAX_SPARE_PART_IMAGES },
  { name: 'images', maxCount: MAX_SPARE_PART_IMAGES },
  { name: 'video', maxCount: 1 },
  { name: 'audio', maxCount: 1 },
]);

const bicycleMediaCloudinaryStorage = new CloudinaryStorage({
  cloudinary,
  params: async (req, file) => {
    const bicycleId = req.bicycleId || req.params?.id || req.body?.bicycle_id || crypto.randomUUID();
    req.bicycleId = bicycleId;
    const uuid = crypto.randomUUID();

    if (file.fieldname === 'video') {
      return {
        folder: `autodeal4u/bicycles/${bicycleId}/videos`,
        resource_type: 'video',
        public_id: `video-${uuid}`,
      };
    }
    if (file.fieldname === 'audio') {
      return {
        folder: `autodeal4u/bicycles/${bicycleId}/audio`,
        resource_type: 'video',
        public_id: `audio-${uuid}`,
      };
    }

    const prefix = file.fieldname === 'primary_image' ? 'primary' : 'bicycle';
    return {
      folder: `autodeal4u/bicycles/${bicycleId}`,
      resource_type: 'image',
      allowed_formats: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'bmp'],
      transformation: IMAGE_UPLOAD_TRANSFORMATION,
      public_id: `${prefix}-${uuid}`,
    };
  },
});

const bicycleMediaStorage = isTestEnv
  ? {
      _handleFile(req, file, cb) {
        if (file.fieldname === 'video' || file.fieldname === 'audio') {
          return createTestMediaStorage('video')._handleFile(req, file, cb);
        }
        return createTestMediaStorage('image')._handleFile(req, file, cb);
      },
      _removeFile(req, file, cb) {
        cb(null);
      },
    }
  : bicycleMediaCloudinaryStorage;

const bicycleMediaUploadRaw = multer({
  storage: bicycleMediaStorage,
  limits: {
    fileSize: 100 * 1024 * 1024,
  },
  fileFilter: carMediaFileFilter,
}).fields([
  { name: 'primary_image', maxCount: 1 },
  { name: 'secondary_images', maxCount: MAX_BICYCLE_IMAGES },
  { name: 'images', maxCount: MAX_BICYCLE_IMAGES },
  { name: 'video', maxCount: 1 },
  { name: 'audio', maxCount: 1 },
]);

// ─── Named Exports ─────────────────────────────────────
module.exports = {
  uploadVideo: wrapMulter(uploadVideoRaw.single('video')),
  uploadAudio: wrapMulter(uploadAudioRaw.single('audio')),
  carMediaUpload: wrapMulter(carMediaUploadRaw),
  commercialMediaUpload: wrapMulter(commercialMediaUploadRaw),
  bikeMediaUpload: wrapMulter(bikeMediaUploadRaw),
  sparePartMediaUpload: wrapMulter(sparePartMediaUploadRaw),
  bicycleMediaUpload: wrapMulter(bicycleMediaUploadRaw),
  MAX_COMMERCIAL_IMAGES,
  MAX_BIKE_IMAGES,
  MAX_SPARE_PART_IMAGES,
  MAX_BICYCLE_IMAGES,
  wrapMulter,
  MAX_CAR_IMAGES,
  FIELD_MAX_COUNTS,
  brandUpload: createUpload('brands'),
  carUpload: createUpload('cars'),
  profileUpload: createUpload('profiles'),
  bannerUpload: createUpload('banners', {
    transformation: [{ width: 1920, height: 600, crop: 'fill', quality: 'auto:good', fetch_format: 'auto' }],
  }),
  categoryUpload: createUpload('categories', {
    transformation: [{ width: 800, height: 800, crop: 'limit', quality: 'auto:good', fetch_format: 'auto' }],
  }, 'image', 5 * 1024 * 1024),
  carTypeUpload: createUpload('categories', {
    transformation: [{ width: 800, height: 800, crop: 'limit', quality: 'auto:good', fetch_format: 'auto' }],
  }, 'image', 5 * 1024 * 1024),
};
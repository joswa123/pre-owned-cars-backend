const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
const os = require('os');
const { globalErrorHandler } = require('./utils/errorHandler');
const logger = require('./utils/logger');
const { cacheMiddleware } = require('./middlewares/cacheMiddleware');
const sequelize = require('./config/database');
const morgan = require('morgan');

const app = express();

// ─── Logging & Performance Tracking ───────────────────────────────────────────
app.use(morgan(':method :url :status :res[content-length] - :response-time ms', {
  stream: { write: message => logger.info(message.trim()) }
}));

// Slow Request Profiling (logs warnings for requests exceeding 1000ms)
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    if (duration > 1000) {
      logger.warn(`⚠️ Slow Request (${duration}ms): ${req.method} ${req.originalUrl} [Status ${res.statusCode}]`);
    }
  });
  next();
});

// ─── Trust Proxy (required for Render/Heroku) ────────────────────────────────
app.set('trust proxy', 1);

// ─── Security ────────────────────────────────────────────────────────────────
app.use(helmet());

// Parse allowed origins from env, fallback to a safe default
const allowedOrigins = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(',').map(o => o.trim()).filter(Boolean)
  : [
      'http://localhost:3000',
      'http://localhost:5173',
      'http://localhost:8080',
      'http://127.0.0.1:3000',
      'http://127.0.0.1:5173',
      'https://autodeal4u.com',
      'https://www.autodeal4u.com',
      'https://api.autodeal4u.com',
      'http://autodeal4u.com',
    ];

console.log('✅ CORS allowed origins:', allowedOrigins);

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (mobile apps, Flutter, curl, Postman, server-to-server)
      if (!origin) return callback(null, true);

      // Normalize origin (remove trailing slashes)
      const normalizedOrigin = origin.replace(/\/+$/, '');

      if (
        allowedOrigins.includes(origin) ||
        allowedOrigins.includes(normalizedOrigin) ||
        allowedOrigins.includes('*') ||
        normalizedOrigin.endsWith('autodeal4u.com') ||
        /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(normalizedOrigin)
      ) {
        return callback(null, true);
      }

      // Do NOT throw an error — return callback(null, false) so server does not crash
      console.warn(`⚠️ CORS: blocked origin ${origin}`);
      return callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'Accept',
      'Origin',
      'X-Requested-With',
      'ngrok-skip-browser-warning',
      'x-refresh-token',
    ],
    exposedHeaders: ['Content-Length', 'Content-Type'],
    maxAge: 86400,
  })
);

// ─── Rate Limiting ────────────────────────────────────────────────────────────
const PUBLIC_CATALOG_PREFIXES = [
  '/v1/catalog',
  '/v1/brands',
  '/brands',
  '/v1/models',
  '/v1/variants',
  '/v1/types',
  '/types',
  '/v1/car-types',
  '/car-types',
  '/v1/categories',
  '/categories',
  '/v1/fuel-types',
  '/v1/transmissions',
  '/v1/highlights',
  '/v1/car-highlights',
  '/highlights',
  '/car-highlights',
  '/v1/locations',
  '/v1/banners',
  '/v1/report-reasons',
  '/report-reasons',
];

const limiter = rateLimit({
  windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
  max: parseInt(process.env.RATE_LIMIT_MAX) || 1000,
  skip: (req) =>
    (req.method === 'GET' || req.method === 'HEAD') &&
    PUBLIC_CATALOG_PREFIXES.some((prefix) => req.path.startsWith(prefix)),
  standardHeaders: true,
  legacyHeaders: false,
});
app.use('/api', limiter);

// ─── Body Parsing ─────────────────────────────────────────────────────────────
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// ─── Compression (Gzip/Brotli for Flutter & Web) ──────────────────────────────
app.use(compression({
  threshold: 256, // Compress responses larger than 256 bytes
  level: 6,       // Optimal balance between CPU usage and compression size
  filter: (req, res) => {
    if (req.headers['x-no-compression']) {
      return false;
    }
    return compression.filter(req, res);
  },
}));

// All uploads are streamed directly to Cloudinary CDN (res.cloudinary.com).
// No static local file serving is enabled.

// ─── Diagnostic & Health Routes ──────────────────────────────────────────────
// GET /health & GET /health/live — Fast Liveness Probe (Used by Render/Nginx without hitting DB)
const livenessHandler = (req, res) => {
  res.status(200).json({
    status: 'ok',
    uptime: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
    pid: process.pid,
  });
};
app.get('/health', livenessHandler);
app.get('/health/live', livenessHandler);

// GET /health/ready — Deep Readiness Probe (Verifies DB & Redis connectivity)
app.get('/health/ready', async (req, res) => {
  const redisClient = require('./config/redis');
  let dbStatus = 'disconnected';
  let redisStatus = redisClient.isOpen ? 'connected' : 'disconnected';

  try {
    await sequelize.authenticate();
    dbStatus = 'connected';
  } catch (err) {
    dbStatus = `error: ${err.message}`;
  }

  const isHealthy = dbStatus === 'connected';

  res.status(isHealthy ? 200 : 503).json({
    status: isHealthy ? 'ready' : 'unhealthy',
    services: {
      database: dbStatus,
      redis: redisStatus,
    },
    uptime: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

// GET /server-id — Shows which instance handled this request.
// Hit this endpoint multiple times to verify load-balancing is working:
// each replica will return a different pid / hostname.
app.get('/server-id', (req, res) => {
  res.status(200).json({
    pid: process.pid,          // unique per Node.js process
    hostname: os.hostname(),        // unique per container / Render instance
    env: process.env.NODE_ENV || 'development',
    timestamp: new Date().toISOString(),
  });
});

// ─── API Routes ───────────────────────────────────────────────────────────────
app.use('/api/v1/auth', require('./routes/v1/authRoutes'));
app.use('/api/auth', require('./routes/v1/authRoutes'));
app.use('/api/v1/users', require('./routes/v1/userRoutes'));
app.use('/api/v1/dealers', require('./routes/v1/dealerRoutes'));
// Apply 60s cache for public car listings (GET only)
app.use('/api/v1/cars', require('./routes/v1/carRoutes'));
app.use('/api/v1/commercial', require('./routes/v1/commercialRoutes'));
app.use('/api/commercial', require('./routes/v1/commercialRoutes'));
app.use('/api/v1/bikes', require('./routes/v1/bikeRoutes'));
app.use('/api/bikes', require('./routes/v1/bikeRoutes'));
app.use('/api/v1/scooters', require('./routes/v1/scooterRoutes'));
app.use('/api/scooters', require('./routes/v1/scooterRoutes'));
app.use('/api/v1/scooty', require('./routes/v1/scooterRoutes'));
app.use('/api/scooty', require('./routes/v1/scooterRoutes'));
app.use('/api/v1/spare-parts', require('./routes/v1/sparePartRoutes'));
app.use('/api/spare-parts', require('./routes/v1/sparePartRoutes'));
app.use('/api/v1/bicycles', require('./routes/v1/bicycleRoutes'));
app.use('/api/bicycles', require('./routes/v1/bicycleRoutes'));
app.use('/api/v1/search', require('./routes/v1/searchRoutes'));
app.use('/api/search', require('./routes/v1/searchRoutes'));
// Apply 5m cache for location metadata
app.use('/api/v1/locations', cacheMiddleware(300, { ignoreAuth: true }), require('./routes/v1/locationRoutes'));
// Apply 5m cache for vehicle metadata
app.use('/api/v1/fuel-types', cacheMiddleware(300, { ignoreAuth: true }), require('./routes/v1/fuelTypeRoutes'));
app.use('/api/v1/transmissions', cacheMiddleware(300, { ignoreAuth: true }), require('./routes/v1/transmissionRoutes'));
app.use('/api/v1/models', cacheMiddleware(300, { ignoreAuth: true }), require('./routes/v1/modelRoutes'));
app.use('/api/v1/variants', cacheMiddleware(300, { ignoreAuth: true }), require('./routes/v1/variantRoutes'));
app.use('/api/v1/brands', cacheMiddleware(300, { ignoreAuth: true }), require('./routes/v1/brandRoutes'));
app.use('/api/brands', cacheMiddleware(300, { ignoreAuth: true }), require('./routes/v1/brandRoutes'));
app.use('/api/v1/car-types', cacheMiddleware(300, { ignoreAuth: true }), require('./routes/v1/carTypeRoutes'));
app.use('/api/car-types', cacheMiddleware(300, { ignoreAuth: true }), require('./routes/v1/carTypeRoutes'));
app.use('/api/v1/categories', cacheMiddleware(300, { ignoreAuth: true }), require('./routes/v1/categoryRoutes'));
app.use('/api/categories', cacheMiddleware(300, { ignoreAuth: true }), require('./routes/v1/categoryRoutes'));
app.use('/api/v1/categroeries', cacheMiddleware(300, { ignoreAuth: true }), require('./routes/v1/categoryRoutes'));
app.use('/api/v1/catalog', require('./routes/v1/catalogRoutes'));
app.use('/api/v1/wishlist', require('./routes/v1/wishlistRoutes'));
app.use('/api/v1/views', require('./routes/v1/viewRoutes'));
app.use('/api/v1/leads', require('./routes/v1/leadRoutes'));
app.use('/api/v1/enquiries', require('./routes/v1/leadRoutes'));
app.use('/api/v1/subscriptions', require('./routes/v1/subscriptionRoutes'));
app.use('/api/v1/banners', require('./routes/v1/bannerRoutes'));
app.use('/api/v1/requirements', require('./routes/v1/requirementRoutes'));
app.use('/api/v1/notifications', require('./routes/v1/notificationRoutes'));
app.use('/api/v1/highlights', cacheMiddleware(300, { ignoreAuth: true }), require('./routes/v1/highlightRoutes'));
app.use('/api/v1/car-highlights', cacheMiddleware(300, { ignoreAuth: true }), require('./routes/v1/highlightRoutes'));
app.use('/api/highlights', cacheMiddleware(300, { ignoreAuth: true }), require('./routes/v1/highlightRoutes'));
app.use('/api/car-highlights', cacheMiddleware(300, { ignoreAuth: true }), require('./routes/v1/highlightRoutes'));
app.use('/api/v1/car-reports', require('./routes/v1/carReportRoutes'));
app.use('/api/v1/reports', require('./routes/v1/carReportRoutes'));
app.use('/api/v1/report-reasons', require('./routes/v1/reportReasonRoutes'));
app.use('/api/report-reasons', require('./routes/v1/reportReasonRoutes'));
// ── Admin Routes (protected — admin role required) ───────────────────────────
app.use('/api/v1/admin', require('./routes/v1/adminRoutes'));
app.use('/api/admin', require('./routes/v1/adminRoutes'));
app.use('/api/v1/admin/banners', require('./routes/v1/admin/bannerRoutes'));
app.use('/api/admin/banners', require('./routes/v1/admin/bannerRoutes'));
app.use('/api/v1/admin/highlights', require('./routes/v1/admin/highlightRoutes'));
app.use('/api/admin/highlights', require('./routes/v1/admin/highlightRoutes'));
app.use('/api/v1/types', require('./routes/v1/typeRoutes'));
app.use('/api/types', require('./routes/v1/typeRoutes'));
app.use('/api/v1/admin/types', require('./routes/v1/admin/typeRoutes'));
app.use('/api/admin/types', require('./routes/v1/admin/typeRoutes'));
app.use('/api/v1/admin/brands', require('./routes/v1/admin/brandRoutes'));
app.use('/api/admin/brands', require('./routes/v1/admin/brandRoutes'));
app.use('/api/v1/admin/car-types', require('./routes/v1/admin/carTypeRoutes'));
app.use('/api/admin/car-types', require('./routes/v1/admin/carTypeRoutes'));
app.use('/api/v1/admin/categories', require('./routes/v1/admin/categoryRoutes'));
app.use('/api/admin/categories', require('./routes/v1/admin/categoryRoutes'));
app.use('/api/v1/admin/categroeries', require('./routes/v1/admin/categoryRoutes'));

// ─── 404 Handler ──────────────────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
});

// ─── Global Error Handler (must be LAST) ─────────────────────────────────────
app.use(globalErrorHandler);

module.exports = app;
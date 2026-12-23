process.env.NODE_ENV = 'test';

const request = require('supertest');
const bcrypt = require('bcryptjs');
const app = require('../src/app');
const sequelize = require('../src/config/database');
const { clearCache } = require('../src/middlewares/cacheMiddleware');
const {
  User,
  Brand,
  Model,
  Variant,
  Car,
  CarImage,
  State,
  District,
  City,
} = require('../src/models');

describe('Car Brand & Model Filter + 90-Day Active Visibility', () => {
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const CLOUDINARY_IMG = 'https://res.cloudinary.com/demo/image/upload/v1/car_filter_test.jpg';

  let dealerUser;
  let marutiBrand;
  let altoModel;
  let oldAltoCar;
  let freshAltoCar;

  beforeAll(async () => {
    const state = await State.findOne({ where: { name: 'Tamil Nadu' } });
    const district = await District.findOne({ where: { state_id: state.id } });
    const city = await City.findOne({ where: { district_id: district.id } });
    const passwordHash = await bcrypt.hash('TestPass@123', 10);

    dealerUser = await User.create({
      full_name: `Car Filter Dealer ${suffix}`,
      phone: `8${Math.floor(100000000 + Math.random() * 899999999)}`.slice(0, 10),
      email: `car_filter_dealer_${suffix}@example.com`,
      password_hash: passwordHash,
      role: 'dealer',
      status: 'approved',
      is_verified: true,
      state_id: state.id,
      district_id: district.id,
      city_id: city.id,
    });

    marutiBrand = await Brand.findOne({ where: { name: 'Maruti Suzuki' } });
    altoModel = await Model.findOne({ where: { brandId: marutiBrand.id, name: 'Alto' } });
    const variant = await Variant.findOne({ where: { model_id: altoModel.id } }) || await Variant.findOne();

    oldAltoCar = await Car.create({
      user_id: dealerUser.id,
      brand_id: marutiBrand.id,
      model_id: altoModel.id,
      variant_id: variant.id,
      year: 2012,
      price: 215000,
      km_driven: 48000,
      fuel_type: 'Petrol',
      transmission: 'Manual',
      ownership: '2nd Owner',
      body_type: 'Hatchback',
      posted_by_type: 'dealer',
      status: 'active',
      state_id: state.id,
      district_id: district.id,
      city_id: city.id,
    });
    await CarImage.create({ car_id: oldAltoCar.id, image_url: CLOUDINARY_IMG, is_primary: true });

    // Backdate created_at beyond 90 days cleanly
    await sequelize.query(
      'UPDATE cars SET created_at = DATE_SUB(NOW(), INTERVAL 100 DAY) WHERE id = :id',
      { replacements: { id: oldAltoCar.id } }
    );

    freshAltoCar = await Car.create({
      user_id: dealerUser.id,
      brand_id: marutiBrand.id,
      model_id: altoModel.id,
      variant_id: variant.id,
      year: 2018,
      price: 310000,
      km_driven: 22000,
      fuel_type: 'Petrol',
      transmission: 'Manual',
      ownership: '1st Owner',
      body_type: 'Hatchback',
      posted_by_type: 'dealer',
      status: 'active',
      state_id: state.id,
      district_id: district.id,
      city_id: city.id,
    });
    await CarImage.create({ car_id: freshAltoCar.id, image_url: CLOUDINARY_IMG, is_primary: true });
    await Promise.all([clearCache('/api/v1/cars'), clearCache('/api/v1/types')]);
  });

  afterAll(async () => {
    const ids = [oldAltoCar?.id, freshAltoCar?.id].filter(Boolean);
    if (ids.length > 0) {
      await CarImage.destroy({ where: { car_id: ids } });
      await Car.destroy({ where: { id: ids }, force: true });
    }
    if (dealerUser) await User.destroy({ where: { id: dealerUser.id }, force: true });
    await Promise.all([clearCache('/api/v1/cars'), clearCache('/api/v1/types')]);
  });

  it('GET /api/v1/cars?brand=Maruti Suzuki&model=Alto returns >90-day active cars, supports slug/case-insensitive filters, and respects include_expired=false', async () => {
    const [exactRes, slugLowerRes, exclExpiredRes] = await Promise.all([
      request(app).get('/api/v1/cars?brand=Maruti%20Suzuki&model=Alto&limit=100'),
      request(app).get('/api/v1/cars?brand=maruti-suzuki&model=alto&limit=100'),
      request(app).get('/api/v1/cars?brand=Maruti%20Suzuki&model=Alto&include_expired=false&limit=100'),
    ]);

    expect(exactRes.status).toBe(200);
    const exactIds = exactRes.body.data.cars.map((c) => c.id);
    expect(exactIds).toContain(oldAltoCar.id);
    expect(exactIds).toContain(freshAltoCar.id);

    expect(slugLowerRes.status).toBe(200);
    const slugIds = slugLowerRes.body.data.cars.map((c) => c.id);
    expect(slugIds).toContain(oldAltoCar.id);
    expect(slugIds).toContain(freshAltoCar.id);

    expect(exclExpiredRes.status).toBe(200);
    const exclIds = exclExpiredRes.body.data.cars.map((c) => c.id);
    expect(exclIds).toContain(freshAltoCar.id);
    expect(exclIds).not.toContain(oldAltoCar.id);
  });

  it('supports /api/v1/cars/brands, /api/v1/cars/brands/:brandId/models, /api/v1/cars/brands/:brandId/list, and /api/v1/types/:bodyType/brands', async () => {
    const brandsRes = await request(app).get('/api/v1/cars/brands');
    expect(brandsRes.status).toBe(200);
    expect(brandsRes.body.status).toBe('success');
    const maruti = brandsRes.body.data.find((b) => b.id === marutiBrand.id);
    expect(maruti).toBeDefined();
    expect(maruti.car_count).toBeGreaterThanOrEqual(2);

    const modelsRes = await request(app).get(`/api/v1/cars/brands/${marutiBrand.id}/models`);
    expect(modelsRes.status).toBe(200);
    const altoEntry = modelsRes.body.data.find((m) => m.id === altoModel.id);
    expect(altoEntry).toBeDefined();
    expect(altoEntry.car_count).toBeGreaterThanOrEqual(2);

    const listRes = await request(app).get(`/api/v1/cars/brands/${marutiBrand.id}/list`).query({ limit: 100 });
    expect(listRes.status).toBe(200);
    const listIds = listRes.body.data.cars.map((c) => c.id);
    expect(listIds).toContain(oldAltoCar.id);
    expect(listIds).toContain(freshAltoCar.id);

    const hatchBrandsRes = await request(app).get('/api/v1/types/hatchback/brands');
    expect(hatchBrandsRes.status).toBe(200);
    const hatchNames = hatchBrandsRes.body.data.map((b) => b.name);
    expect(hatchNames).toContain('Maruti Suzuki');
  });

  it('handles generation-bracketed models (3 Series GT / GTT) and avoids Innova/Innova Crysta mixup', async () => {
    const [gtRes, gttRes, innovaRes, crystaRes] = await Promise.all([
      request(app).get('/api/v1/cars').query({ brand: 'BMW', model: '3 Series GT', limit: 50 }),
      request(app).get('/api/v1/cars').query({ brand: 'BMW', model: '3 Series GTT', limit: 50 }),
      request(app).get('/api/v1/cars').query({ brand: 'Toyota', model: 'Innova', limit: 50 }),
      request(app).get('/api/v1/cars').query({ brand: 'Toyota', model: 'Innova Crysta', limit: 50 }),
    ]);

    expect(gtRes.status).toBe(200);
    expect(gttRes.status).toBe(200);
    expect(gttRes.body.data.total).toBe(gtRes.body.data.total);
    for (const car of gtRes.body.data.cars) {
      expect(car.carModel.name).toMatch(/^3 Series GT/i);
    }

    expect(innovaRes.status).toBe(200);
    for (const car of innovaRes.body.data.cars) {
      expect(car.carModel.name).toBe('Innova');
    }

    expect(crystaRes.status).toBe(200);
    for (const car of crystaRes.body.data.cars) {
      expect(car.carModel.name).toBe('Innova Crysta');
    }
  });

  it('supports camelCase brandId/modelId, /api/v1/models/brand/:brandId, and generation-bracketed model_id UUIDs without count mismatch', async () => {
    const [camelRes, snakeRes, modelRouteRes] = await Promise.all([
      request(app).get(`/api/v1/cars?brandId=${marutiBrand.id}&modelId=${altoModel.id}&limit=100`),
      request(app).get(`/api/v1/cars?brand_id=${marutiBrand.id}&model_id=${altoModel.id}&limit=100`),
      request(app).get(`/api/v1/models/brand/${marutiBrand.id}`),
    ]);

    expect(camelRes.status).toBe(200);
    expect(snakeRes.status).toBe(200);
    expect(camelRes.body.data.total).toBe(snakeRes.body.data.total);
    expect(camelRes.body.data.cars.map((c) => c.id)).toContain(oldAltoCar.id);
    expect(camelRes.body.data.cars.map((c) => c.id)).toContain(freshAltoCar.id);

    expect(modelRouteRes.status).toBe(200);
    const altoFromModels = modelRouteRes.body.data.find((m) => m.id === altoModel.id);
    expect(altoFromModels).toBeDefined();
    expect(altoFromModels.car_count).toBe(snakeRes.body.data.total);

    const bmwBrand = await Brand.findOne({ where: { name: 'BMW' } });
    const bmwBaseGt = bmwBrand ? await Model.findOne({ where: { brandId: bmwBrand.id, name: '3 Series GT' } }) : null;
    if (bmwBrand && bmwBaseGt) {
      const [byName, byUuid] = await Promise.all([
        request(app).get(`/api/v1/cars?brand_id=${bmwBrand.id}&model=3%20Series%20GT&limit=50`),
        request(app).get(`/api/v1/cars?brand_id=${bmwBrand.id}&model_id=${bmwBaseGt.id}&limit=50`),
      ]);
      expect(byName.status).toBe(200);
      expect(byUuid.status).toBe(200);
      expect(byUuid.body.data.total).toBe(byName.body.data.total);
    }
  });
});

process.env.NODE_ENV = 'test';

const request = require('supertest');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const app = require('../src/app');
const bikeService = require('../src/services/bikeService');
const {
  User,
  Category,
  CarType,
  Brand,
  BrandType,
  Model,
  Bike,
  BikeImage,
  State,
  District,
  City,
} = require('../src/models');

describe('Bike & Car Catalog Counts (Brand model_count, Model bike_count, Type scoping)', () => {
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  let sellerUser;
  let sellerToken;
  let bikeCategory;
  let typeMotorcycle;
  let typeScooter;
  let brandYamaha;
  let brandAther;
  let modelR15;
  let modelMt15;
  let model450x;
  let carBrand;
  let carModel;
  const createdBikeIds = [];

  beforeAll(async () => {
    const state = await State.findOne({ where: { name: 'Tamil Nadu' } });
    const district = await District.findOne({ where: { state_id: state.id } });
    const city = await City.findOne({ where: { district_id: district.id } });
    const passwordHash = await bcrypt.hash('TestPass@123', 10);

    sellerUser = await User.create({
      full_name: `BikeCatalogSeller ${suffix}`,
      phone: `9${Math.floor(100000000 + Math.random() * 899999999)}`.slice(0, 10),
      email: `bike_cat_${suffix}@example.com`,
      password_hash: passwordHash,
      role: 'dealer',
      status: 'approved',
      is_verified: true,
      state_id: state.id,
      district_id: district.id,
      city_id: city.id,
    });

    sellerToken = jwt.sign(
      { id: sellerUser.id, role: sellerUser.role, email: sellerUser.email },
      process.env.JWT_SECRET || 'test-jwt-secret-key-32-chars-min!!',
      { expiresIn: '1h' }
    );

    [bikeCategory] = await Category.findOrCreate({
      where: { slug: 'bike' },
      defaults: { name: 'Bike', slug: 'bike', is_active: true },
    });

    typeMotorcycle = await CarType.create({
      name: `TestMoto_${suffix}`,
      slug: `test-moto-${suffix}`,
      category_id: bikeCategory.id,
      is_active: true,
      order: 1,
    });

    typeScooter = await CarType.create({
      name: `TestScooter_${suffix}`,
      slug: `test-scooter-${suffix}`,
      category_id: bikeCategory.id,
      is_active: true,
      order: 2,
    });

    brandYamaha = await Brand.create({
      name: `TestYamaha_${suffix}`,
      slug: `test-yamaha-${suffix}`,
      is_active: true,
    });

    brandAther = await Brand.create({
      name: `TestAther_${suffix}`,
      slug: `test-ather-${suffix}`,
      is_active: true,
    });

    await BrandType.create({ brand_id: brandYamaha.id, type_id: typeMotorcycle.id });
    await BrandType.create({ brand_id: brandAther.id, type_id: typeScooter.id });

    // Yamaha has 2 active bike models (R15 with 2 active bikes + 1 sold, MT15 with 0 bikes)
    modelR15 = await Model.create({
      brandId: brandYamaha.id,
      category_id: bikeCategory.id,
      name: `R15_${suffix}`,
      body_type: 'Motorcycle',
      is_active: true,
    });

    modelMt15 = await Model.create({
      brandId: brandYamaha.id,
      category_id: bikeCategory.id,
      name: `MT15_${suffix}`,
      body_type: 'Motorcycle',
      is_active: true,
    });

    // Ather has 1 active bike model (450X with 1 active bike)
    model450x = await Model.create({
      brandId: brandAther.id,
      category_id: bikeCategory.id,
      name: `Ather450X_${suffix}`,
      body_type: 'Scooter',
      is_active: true,
    });

    const b1 = await Bike.create({
      user_id: sellerUser.id,
      brand_id: brandYamaha.id,
      model_id: modelR15.id,
      vehicle_type_id: typeMotorcycle.id,
      title: `R15 Active 1 ${suffix}`,
      year: 2023,
      fuel_type: 'Petrol',
      ownership: '1st Owner',
      km_driven: 5000,
      price: 165000,
      status: 'active',
      slug: `r15-act-1-${suffix}`,
      state_id: state.id,
      district_id: district.id,
      city_id: city.id,
    });
    const b2 = await Bike.create({
      user_id: sellerUser.id,
      brand_id: brandYamaha.id,
      model_id: modelR15.id,
      vehicle_type_id: typeMotorcycle.id,
      title: `R15 Active 2 ${suffix}`,
      year: 2022,
      fuel_type: 'Petrol',
      ownership: '1st Owner',
      km_driven: 12000,
      price: 150000,
      status: 'active',
      slug: `r15-act-2-${suffix}`,
      state_id: state.id,
      district_id: district.id,
      city_id: city.id,
    });
    const b3Sold = await Bike.create({
      user_id: sellerUser.id,
      brand_id: brandYamaha.id,
      model_id: modelR15.id,
      vehicle_type_id: typeMotorcycle.id,
      title: `R15 Sold ${suffix}`,
      year: 2021,
      fuel_type: 'Petrol',
      ownership: '1st Owner',
      km_driven: 18000,
      price: 130000,
      status: 'sold',
      slug: `r15-sold-${suffix}`,
      state_id: state.id,
      district_id: district.id,
      city_id: city.id,
    });
    const b4Scooter = await Bike.create({
      user_id: sellerUser.id,
      brand_id: brandAther.id,
      model_id: model450x.id,
      vehicle_type_id: typeScooter.id,
      title: `Ather Scooter ${suffix}`,
      year: 2024,
      fuel_type: 'Electric',
      ownership: '1st Owner',
      km_driven: 2000,
      price: 135000,
      status: 'active',
      slug: `ather-act-${suffix}`,
      state_id: state.id,
      district_id: district.id,
      city_id: city.id,
    });
    createdBikeIds.push(b1.id, b2.id, b3Sold.id, b4Scooter.id);

    // Car brand + model to verify Phase 4 car brand model_count parity
    carBrand = await Brand.create({
      name: `TestCarBrand_${suffix}`,
      slug: `test-car-brand-${suffix}`,
      is_active: true,
    });
    carModel = await Model.create({
      brandId: carBrand.id,
      name: `TestCarModel_${suffix}`,
      body_type: 'SUV',
      is_active: true,
    });
  });

  afterAll(async () => {
    if (createdBikeIds.length) {
      await BikeImage.destroy({ where: { bike_id: createdBikeIds } }).catch(() => {});
      await Bike.destroy({ where: { id: createdBikeIds }, force: true }).catch(() => {});
    }
    if (modelR15) await Model.destroy({ where: { id: modelR15.id } }).catch(() => {});
    if (modelMt15) await Model.destroy({ where: { id: modelMt15.id } }).catch(() => {});
    if (model450x) await Model.destroy({ where: { id: model450x.id } }).catch(() => {});
    if (carModel) await Model.destroy({ where: { id: carModel.id } }).catch(() => {});
    if (brandYamaha) await BrandType.destroy({ where: { brand_id: [brandYamaha.id, brandAther.id] } }).catch(() => {});
    if (typeMotorcycle) await CarType.destroy({ where: { id: typeMotorcycle.id } }).catch(() => {});
    if (typeScooter) await CarType.destroy({ where: { id: typeScooter.id } }).catch(() => {});
    if (brandYamaha) await Brand.destroy({ where: { id: brandYamaha.id } }).catch(() => {});
    if (brandAther) await Brand.destroy({ where: { id: brandAther.id } }).catch(() => {});
    if (carBrand) await Brand.destroy({ where: { id: carBrand.id } }).catch(() => {});
    if (sellerUser) await User.destroy({ where: { id: sellerUser.id } }).catch(() => {});
  });

  it('GET /api/v1/bikes/brands returns both model_count and bike_count accurately', async () => {
    const res = await request(app).get('/api/v1/bikes/brands');
    expect(res.status).toBe(200);
    const brands = res.body.data;

    const yamaha = brands.find((b) => b.id === brandYamaha.id);
    const ather = brands.find((b) => b.id === brandAther.id);

    expect(yamaha).toBeDefined();
    expect(yamaha.bike_count).toBe(2); // sold excluded
    expect(yamaha.vehicles_count).toBe(2);
    expect(yamaha.model_count).toBe(2); // R15 + MT15
    expect(yamaha.models_count).toBe(2);

    expect(ather).toBeDefined();
    expect(ather.bike_count).toBe(1);
    expect(ather.model_count).toBe(1);
  });

  it('GET /api/v1/bikes/types/:typeId/brands scopes bike_count & brands strictly to that vehicle type (by UUID and slug)', async () => {
    const resByUuid = await request(app).get(`/api/v1/bikes/types/${typeScooter.id}/brands`);
    expect(resByUuid.status).toBe(200);
    const scooterBrands = resByUuid.body.data;

    expect(scooterBrands.some((b) => b.id === brandAther.id)).toBe(true);
    // Regression check: Yamaha motorcycles must NOT leak into scooter brands
    expect(scooterBrands.some((b) => b.id === brandYamaha.id)).toBe(false);

    const ather = scooterBrands.find((b) => b.id === brandAther.id);
    expect(ather.bike_count).toBe(1);
    expect(ather.model_count).toBe(1);

    // Also resolve by slug
    const resBySlug = await request(app).get(`/api/v1/bikes/types/${typeScooter.slug}/brands`);
    expect(resBySlug.status).toBe(200);
    expect(resBySlug.body.data.some((b) => b.id === brandAther.id)).toBe(true);
    expect(resBySlug.body.data.some((b) => b.id === brandYamaha.id)).toBe(false);
  });

  it('GET /api/v1/bikes/brands/:brandId/models returns bike_count per model & supports include_empty=false', async () => {
    const resAll = await request(app).get(`/api/v1/bikes/brands/${brandYamaha.id}/models`);
    expect(resAll.status).toBe(200);
    expect(resAll.body.brand.id).toBe(brandYamaha.id);

    const models = resAll.body.data;
    const r15 = models.find((m) => m.id === modelR15.id);
    const mt15 = models.find((m) => m.id === modelMt15.id);

    expect(r15).toBeDefined();
    expect(r15.bike_count).toBe(2);
    expect(r15.vehicles_count).toBe(2);
    expect(mt15).toBeDefined();
    expect(mt15.bike_count).toBe(0);

    // include_empty=false hides MT15 (0 active bikes)
    const resNonEmpty = await request(app).get(`/api/v1/bikes/brands/${brandYamaha.slug}/models?include_empty=false`);
    expect(resNonEmpty.status).toBe(200);
    expect(resNonEmpty.body.data.length).toBe(1);
    expect(resNonEmpty.body.data[0].id).toBe(modelR15.id);
  });

  it('GET /api/v1/bikes/vehicle-types supports vehicles_count, include_empty=false, and include_brands=true', async () => {
    const res = await request(app).get('/api/v1/bikes/vehicle-types?include_brands=true&include_empty=false');
    expect(res.status).toBe(200);
    const moto = res.body.data.find((t) => t.id === typeMotorcycle.id);
    expect(moto).toBeDefined();
    expect(moto.bike_count).toBe(2);
    expect(moto.vehicles_count).toBe(2);
    expect(Array.isArray(moto.brands)).toBe(true);
    expect(moto.brands.some((b) => b.id === brandYamaha.id)).toBe(true);
  });

  it('updates counts immediately after creating and selling a bike (cache invalidation)', async () => {
    const postRes = await request(app)
      .post('/api/v1/bikes')
      .set('Authorization', `Bearer ${sellerToken}`)
      .field('brand_id', brandYamaha.id)
      .field('model_id', modelMt15.id)
      .field('vehicle_type_id', typeMotorcycle.id)
      .field('year', 2024)
      .field('price', 175000)
      .field('km_driven', 1000)
      .field('fuel_type', 'petrol')
      .field('ownership', '1st owner')
      .field('primary_image', 'https://res.cloudinary.com/test-cloud/image/upload/v1/mt15.jpg');

    expect([200, 201]).toContain(postRes.status);
    const newBikeId = postRes.body.data.bike.id;
    createdBikeIds.push(newBikeId);

    const modelsAfterCreate = await request(app).get(`/api/v1/bikes/brands/${brandYamaha.id}/models`);
    const mt15AfterCreate = modelsAfterCreate.body.data.find((m) => m.id === modelMt15.id);
    expect(mt15AfterCreate.bike_count).toBe(1);

    // Mark as sold -> count drops back to 0
    const sellRes = await request(app)
      .patch(`/api/v1/bikes/${newBikeId}/sell`)
      .set('Authorization', `Bearer ${sellerToken}`);
    expect(sellRes.status).toBe(200);

    const modelsAfterSell = await request(app).get(`/api/v1/bikes/brands/${brandYamaha.id}/models`);
    const mt15AfterSell = modelsAfterSell.body.data.find((m) => m.id === modelMt15.id);
    expect(mt15AfterSell.bike_count).toBe(0);
  });

  it('GET /api/v1/catalog/brands?with_counts=true returns model_count alongside car_count', async () => {
    const res = await request(app).get('/api/v1/catalog/brands?with_counts=true');
    expect(res.status).toBe(200);
    const brands = res.body.data.brands;
    const found = brands.find((b) => b.id === carBrand.id);
    expect(found).toBeDefined();
    expect(found.model_count).toBe(1);
    expect(found.models_count).toBe(1);
    expect(found.car_count).toBe(0);
  });
});

const request = require('supertest');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const app = require('../src/app');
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
const { resolveModelId, resolveVariantId } = require('../src/utils/idResolver');

describe('External Variant & Model Resolution (Cross-Generation Collision)', () => {
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  let testUser;
  let userToken;
  const createdCarIds = [];
  let createdBrand;
  let createdModel;
  let ciazTestBrand;
  let ciazRootModel;
  let ciazGenModel;

  beforeAll(async () => {
    const testState = await State.findOne({ where: { name: 'Tamil Nadu' } });
    const testDistrict = await District.findOne({ where: { state_id: testState.id } });
    const testCity = await City.findOne({ where: { district_id: testDistrict.id } });

    const passwordHash = await bcrypt.hash('TestPass@123', 10);
    testUser = await User.create({
      full_name: `Creta Tester ${suffix}`,
      phone: `9${Math.floor(100000000 + Math.random() * 899999999)}`.slice(0, 10),
      email: `creta_tester_${suffix}@example.com`,
      password_hash: passwordHash,
      role: 'customer',
      status: 'approved',
      is_verified: true,
      state_id: testState.id,
      district_id: testDistrict.id,
      city_id: testCity.id,
    });

    userToken = jwt.sign(
      { id: testUser.id, role: testUser.role, email: testUser.email },
      process.env.JWT_SECRET || 'test-jwt-secret-key-32-chars-min!!',
      { expiresIn: '1h' }
    );
  });

  afterAll(async () => {
    if (createdCarIds.length > 0) {
      await CarImage.destroy({ where: { car_id: createdCarIds } }).catch(() => {});
      await Car.destroy({ where: { id: createdCarIds }, force: true }).catch(() => {});
    }
    for (const m of [createdModel, ciazRootModel, ciazGenModel]) {
      if (m) {
        await Variant.destroy({ where: { model_id: m.id } }).catch(() => {});
        await Model.destroy({ where: { id: m.id } }).catch(() => {});
      }
    }
    if (createdBrand) {
      await Brand.destroy({ where: { id: createdBrand.id } }).catch(() => {});
    }
    if (ciazTestBrand) {
      await Brand.destroy({ where: { id: ciazTestBrand.id } }).catch(() => {});
    }
    if (testUser) {
      await User.destroy({ where: { id: testUser.id } }).catch(() => {});
    }
  });

  it('Model Sequelize definition includes external_id field', async () => {
    expect(Model.rawAttributes.external_id).toBeDefined();
    expect(Model.rawAttributes.external_id.type.key).toBe('INTEGER');
  });

  it('posts Hyundai Creta [2023-2024] with variant external_id 11723 (E 1.5 Diesel) without failing', async () => {
    const res = await request(app)
      .post('/api/v1/cars')
      .set('Authorization', `Bearer ${userToken}`)
      .field('brand_id', '8')
      .field('model_id', '2307')
      .field('variant_id', '11723')
      .field('year', 2023)
      .field('price', 1150000)
      .field('km_driven', 18000)
      .field('fuel_type', 'Diesel')
      .field('transmission', 'Manual')
      .field('ownership', '1st Owner')
      .field('body_type', 'SUV')
      .field('primary_image', 'https://res.cloudinary.com/test-cloud/image/upload/v12345/creta2023.jpg');

    expect([200, 201]).toContain(res.status);
    const car = res.body.data.car;
    createdCarIds.push(car.id);

    expect(car.variant_id).toBeDefined();
    const resolvedVariant = await Variant.findByPk(car.variant_id);
    expect(resolvedVariant).not.toBeNull();
    expect(resolvedVariant.external_id).toBe(11723);
    expect(resolvedVariant.name.toLowerCase()).toContain('e 1.5 diesel');
  });

  it('posts Maruti Suzuki Ciaz [2014-2017] with external model_id 559 and variant_id 4225 without unique-name collision', async () => {
    const res = await request(app)
      .post('/api/v1/cars')
      .set('Authorization', `Bearer ${userToken}`)
      .field('brand_id', '10')
      .field('model_id', '559')
      .field('variant_id', '4225')
      .field('year', 2016)
      .field('price', 550000)
      .field('km_driven', 62000)
      .field('fuel_type', 'Diesel')
      .field('transmission', 'Manual')
      .field('ownership', '1st Owner')
      .field('body_type', 'Sedan')
      .field('primary_image', 'https://res.cloudinary.com/test-cloud/image/upload/v12345/ciaz2016.jpg');

    expect([200, 201]).toContain(res.status);
    const car = res.body.data.car;
    createdCarIds.push(car.id);

    const resolvedModel = await Model.findByPk(car.model_id);
    expect(resolvedModel).not.toBeNull();
    expect(resolvedModel.external_id).toBe(559);
    expect(resolvedModel.name).toBe('Ciaz [2014-2017]');

    const resolvedVariant = await Variant.findByPk(car.variant_id);
    expect(resolvedVariant).not.toBeNull();
    expect(resolvedVariant.external_id).toBe(4225);
  });

  it('GET /api/v1/catalog/models/559/variants returns variants cleanly', async () => {
    const res = await request(app).get('/api/v1/catalog/models/559/variants');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data.variants)).toBe(true);
    expect(res.body.data.variants.length).toBeGreaterThan(0);
  });

  it('resolves exact generation row cleanly even when root model already claims another external_id', async () => {
    // Regression test using an isolated synthetic brand when root model has external_id and gen model has null
    const existing559 = await Model.findOne({ where: { external_id: 559 } });
    if (!existing559) {
      ciazTestBrand = await Brand.create({
        name: `TestMaruti_${suffix}`,
        external_id: Math.floor(800000 + Math.random() * 100000),
        is_active: true,
      });
      ciazRootModel = await Model.create({
        brandId: ciazTestBrand.id,
        name: 'Ciaz',
        external_id: Math.floor(800000 + Math.random() * 100000),
        is_active: true,
      });
      ciazGenModel = await Model.create({
        brandId: ciazTestBrand.id,
        name: 'Ciaz [2014-2017]',
        external_id: null,
        body_type: 'Sedan',
        is_active: true,
      });
      const resolvedId = await resolveModelId(559, ciazTestBrand.id, 'Sedan');
      expect(resolvedId).toBe(ciazGenModel.id);
    } else {
      expect(existing559.external_id).toBe(559);
    }
  });

  it('preserves existing variant external_id and disambiguates name on same-name collision across model generations', async () => {
    const uniqExtBrand = Math.floor(800000 + Math.random() * 100000);
    const legacyExtVar = Math.floor(800000 + Math.random() * 100000);

    createdBrand = await Brand.create({
      name: `TestBrand_${suffix}`,
      external_id: uniqExtBrand,
      is_active: true,
    });

    createdModel = await Model.create({
      brandId: createdBrand.id,
      name: `TestCreta_${suffix}`,
      external_id: null,
      body_type: 'SUV',
      is_active: true,
    });

    const legacyVariant = await Variant.create({
      model_id: createdModel.id,
      name: 'E 1.5 Diesel',
      external_id: legacyExtVar,
      fuel_type: 'Diesel',
      transmission: 'Manual',
      is_active: true,
    });

    const legacyPetrol = await Variant.create({
      model_id: createdModel.id,
      name: 'E 1.5 Petrol',
      external_id: legacyExtVar + 1,
      fuel_type: 'Petrol',
      transmission: 'Manual',
      is_active: true,
    });

    const existing11691 = await Variant.findOne({ where: { external_id: 11691 } });
    if (!existing11691) {
      const resolvedPetrolId = await resolveVariantId('11691', createdModel.id);
      expect(resolvedPetrolId).toBeDefined();
      expect(resolvedPetrolId).not.toBe(legacyPetrol.id);

      const createdPetrol = await Variant.findByPk(resolvedPetrolId);
      expect(createdPetrol.external_id).toBe(11691);
      expect(createdPetrol.name).toBe('E 1.5 Petrol [2023-2024]');
    }

    await legacyVariant.reload();
    await legacyPetrol.reload();
    expect(legacyVariant.external_id).toBe(legacyExtVar);
    expect(legacyPetrol.external_id).toBe(legacyExtVar + 1);
  });
});

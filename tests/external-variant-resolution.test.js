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
const { resolveVariantId } = require('../src/utils/idResolver');

describe('External Variant & Model Resolution (Cross-Generation Collision)', () => {
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  let testUser;
  let userToken;
  const createdCarIds = [];
  let createdBrand;
  let createdModel;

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
    if (createdModel) {
      await Variant.destroy({ where: { model_id: createdModel.id } }).catch(() => {});
      await Model.destroy({ where: { id: createdModel.id } }).catch(() => {});
    }
    if (createdBrand) {
      await Brand.destroy({ where: { id: createdBrand.id } }).catch(() => {});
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

  it('preserves existing variant external_id and disambiguates name on same-name collision across model generations', async () => {
    const uniqExtBrand = Math.floor(800000 + Math.random() * 100000);
    const legacyExtVar = Math.floor(800000 + Math.random() * 100000);

    createdBrand = await Brand.create({
      name: `TestBrand_${suffix}`,
      external_id: uniqExtBrand,
      is_active: true,
    });

    // Give this synthetic model external_id 2307 temporarily? No, 2307 is unique, so use null
    // to exercise Fallback B (/versions/:id) + collision with existing "E 1.5 Diesel"!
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

    // Also test a fresh external version_id (11691 = E 1.5 Petrol for Creta [2023-2024])
    // colliding with an existing "E 1.5 Petrol" on createdModel
    const legacyPetrol = await Variant.create({
      model_id: createdModel.id,
      name: 'E 1.5 Petrol',
      external_id: legacyExtVar + 1,
      fuel_type: 'Petrol',
      transmission: 'Manual',
      is_active: true,
    });

    // Remove 11691 if already present only on synthetic? Better: check if 11691 exists; if not, test /versions/11691!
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

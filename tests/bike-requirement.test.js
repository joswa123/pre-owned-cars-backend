process.env.NODE_ENV = 'test';

const request = require('supertest');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const app = require('../src/app');
const requirementService = require('../src/services/requirementService');
const pushNotificationService = require('../src/services/pushNotificationService');
const {
  createRequirementSchema,
  queryRequirementSchema,
} = require('../src/validations/requirementValidation');
const {
  User,
  Brand,
  Model,
  CarType,
  Bike,
  BikeImage,
  Requirement,
  Notification,
  State,
  District,
  City,
} = require('../src/models');

describe('Bike Requirements Feature Integration & Matching Tests', () => {
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  let buyerUser;
  let sellerUser;
  let buyerToken;
  let bikeBrand;
  let bikeModel;
  let bikeTypeSport;
  let bikeTypeScooter;
  let matchingBike;
  let nonMatchingBike;
  const createdRequirementIds = [];
  const createdNotificationBikeIds = [];

  beforeAll(async () => {
    const state = await State.findOne({ where: { name: 'Tamil Nadu' } });
    const district = await District.findOne({ where: { state_id: state.id } });
    const city = await City.findOne({ where: { district_id: district.id } });
    const passwordHash = await bcrypt.hash('TestPass@123', 10);

    buyerUser = await User.create({
      full_name: `Bike Buyer ${suffix}`,
      phone: `9${Math.floor(100000000 + Math.random() * 899999999)}`.slice(0, 10),
      email: `bike_buyer_${suffix}@example.com`,
      password_hash: passwordHash,
      role: 'customer',
      status: 'approved',
      is_verified: true,
      state_id: state.id,
      district_id: district.id,
      city_id: city.id,
    });

    sellerUser = await User.create({
      full_name: `Bike Seller ${suffix}`,
      phone: `8${Math.floor(100000000 + Math.random() * 899999999)}`.slice(0, 10),
      email: `bike_seller_${suffix}@example.com`,
      password_hash: passwordHash,
      role: 'customer',
      status: 'approved',
      is_verified: true,
      state_id: state.id,
      district_id: district.id,
      city_id: city.id,
    });

    buyerToken = jwt.sign(
      { id: buyerUser.id, role: buyerUser.role, email: buyerUser.email },
      process.env.JWT_SECRET || 'test-jwt-secret-key-32-chars-min!!',
      { expiresIn: '1h' }
    );

    bikeBrand = await Brand.create({
      name: `BikeReqBrand_${suffix}`,
      slug: `bike-req-brand-${suffix}`,
      is_active: true,
    });

    bikeModel = await Model.create({
      brandId: bikeBrand.id,
      name: `BikeReqModel_${suffix}`,
      body_type: 'Sports Bike',
      is_active: true,
    });

    bikeTypeSport = await CarType.create({
      name: `BikeSport_${suffix}`,
      slug: `bike-sport-${suffix}`,
      is_active: true,
    });

    bikeTypeScooter = await CarType.create({
      name: `BikeScooter_${suffix}`,
      slug: `bike-scooter-${suffix}`,
      is_active: true,
    });

    matchingBike = await Bike.create({
      user_id: sellerUser.id,
      brand_id: bikeBrand.id,
      model_id: bikeModel.id,
      vehicle_type_id: bikeTypeSport.id,
      title: `Yamaha R15 V4 ${suffix}`,
      year: 2023,
      fuel_type: 'Petrol',
      ownership: '1st Owner',
      km_driven: 8000,
      price: 165000,
      status: 'active',
      slug: `yamaha-r15-v4-${suffix}`,
      state_id: state.id,
      district_id: district.id,
      city_id: city.id,
    });
    createdNotificationBikeIds.push(matchingBike.id);

    await BikeImage.create({
      bike_id: matchingBike.id,
      image_url: 'https://res.cloudinary.com/test-cloud/image/upload/v1/bike1.jpg',
      is_primary: true,
      sort_order: 0,
    });

    nonMatchingBike = await Bike.create({
      user_id: sellerUser.id,
      brand_id: bikeBrand.id,
      model_id: bikeModel.id,
      vehicle_type_id: bikeTypeScooter.id,
      title: `Scooter OutOfBudget ${suffix}`,
      year: 2021,
      fuel_type: 'Petrol',
      ownership: '1st Owner',
      km_driven: 45000,
      price: 350000,
      status: 'active',
      slug: `scooter-outofbudget-${suffix}`,
      state_id: state.id,
      district_id: district.id,
      city_id: city.id,
    });
    createdNotificationBikeIds.push(nonMatchingBike.id);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    if (createdNotificationBikeIds.length) {
      await Notification.destroy({ where: { target_id: createdNotificationBikeIds } }).catch(() => {});
    }
    if (createdRequirementIds.length) {
      await Requirement.destroy({ where: { id: createdRequirementIds }, force: true }).catch(() => {});
    }
    if (matchingBike) {
      await BikeImage.destroy({ where: { bike_id: matchingBike.id } }).catch(() => {});
      await Bike.destroy({ where: { id: matchingBike.id }, force: true }).catch(() => {});
    }
    if (nonMatchingBike) {
      await Bike.destroy({ where: { id: nonMatchingBike.id }, force: true }).catch(() => {});
    }
    if (bikeModel) await Model.destroy({ where: { id: bikeModel.id } }).catch(() => {});
    if (bikeTypeSport) await CarType.destroy({ where: { id: bikeTypeSport.id } }).catch(() => {});
    if (bikeTypeScooter) await CarType.destroy({ where: { id: bikeTypeScooter.id } }).catch(() => {});
    if (bikeBrand) await Brand.destroy({ where: { id: bikeBrand.id } }).catch(() => {});
    if (buyerUser) await User.destroy({ where: { id: buyerUser.id } }).catch(() => {});
    if (sellerUser) await User.destroy({ where: { id: sellerUser.id } }).catch(() => {});
  });

  it('validates bike requirement schema without requiring car-only body_type/board_type/model', () => {
    const { error, value } = createRequirementSchema.validate({
      target_type: 'bike',
      brand_id: bikeBrand.id,
      min_price: 100000,
      max_price: 200000,
      purchase_plan_days: 30,
    });
    expect(error).toBeUndefined();
    expect(value.target_type).toBe('bike');

    const { error: qErr } = queryRequirementSchema.validate({ target_type: 'bikes' });
    expect(qErr).toBeUndefined();
  });

  it('POST /api/v1/requirements creates a bike requirement with model & vehicle_type_id', async () => {
    const res = await request(app)
      .post('/api/v1/requirements')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({
        target_type: 'bike',
        brand_id: bikeBrand.id,
        model_id: bikeModel.id,
        vehicle_type_id: bikeTypeSport.id,
        year: 2022,
        min_price: 120000,
        max_price: 200000,
        min_km: 1000,
        max_km: 15000,
        purchase_plan_days: 30,
        description: 'Looking for low-km R15 V4',
      });

    expect(res.status).toBe(201);
    expect(res.body.status).toBe('success');
    const reqData = res.body.data;
    createdRequirementIds.push(reqData.id);

    expect(reqData.target_type).toBe('bike');
    expect(reqData.brand_id).toBe(bikeBrand.id);
    expect(reqData.model_id).toBe(bikeModel.id);
    expect(reqData.vehicle_type_id).toBe(bikeTypeSport.id);
    expect(reqData.vehicle_name).toContain(bikeBrand.name);
  });

  it('GET /api/v1/requirements/me supports ?target_type=bike and ?target_type=bikes', async () => {
    const resSingular = await request(app)
      .get('/api/v1/requirements/me?target_type=bike')
      .set('Authorization', `Bearer ${buyerToken}`);
    expect(resSingular.status).toBe(200);
    expect(resSingular.body.data.requirements.length).toBeGreaterThanOrEqual(1);
    expect(resSingular.body.data.requirements.every((r) => r.target_type === 'bike')).toBe(true);

    const resPlural = await request(app)
      .get('/api/v1/requirements/me?target_type=bikes')
      .set('Authorization', `Bearer ${buyerToken}`);
    expect(resPlural.status).toBe(200);
    expect(resPlural.body.data.requirements.length).toBe(resSingular.body.data.requirements.length);
  });

  it('GET /api/v1/requirements/:id/match-bikes returns matching active bikes only', async () => {
    const reqId = createdRequirementIds[0];
    const res = await request(app)
      .get(`/api/v1/requirements/${reqId}/match-bikes`)
      .set('Authorization', `Bearer ${buyerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.target_type).toBe('bike');
    const matchedIds = res.body.data.bikes.map((b) => b.id);
    expect(matchedIds).toContain(matchingBike.id);
    expect(matchedIds).not.toContain(nonMatchingBike.id);
  });

  it('PUT /api/v1/requirements/:id updates a bike requirement cleanly', async () => {
    const reqId = createdRequirementIds[0];
    const res = await request(app)
      .put(`/api/v1/requirements/${reqId}`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({
        target_type: 'bike',
        max_price: 210000,
        description: 'Updated bike budget',
      });

    expect(res.status).toBe(200);
    expect(Number(res.body.data.max_price)).toBe(210000);
    expect(res.body.data.description).toBe('Updated bike budget');
  });

  it('checkBikeRequirementMatches creates deduplicated notifications & sends push alert respecting type/range', async () => {
    const pushSpy = jest.spyOn(pushNotificationService, 'sendPushToUser').mockResolvedValue({ success: true });

    // Create a second overlapping bike requirement for the same buyer to verify deduplication
    const secondRes = await request(app)
      .post('/api/v1/requirements')
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({
        target_type: 'bike',
        brand_id: bikeBrand.id,
        min_price: 100000,
        max_price: 220000,
        purchase_plan_days: 30,
      });
    expect(secondRes.status).toBe(201);
    createdRequirementIds.push(secondRes.body.data.id);

    // Non-matching bike (wrong type, over budget, over km) should trigger 0 matches
    const nonMatches = await requirementService.checkBikeRequirementMatches(nonMatchingBike);
    expect(nonMatches).toEqual([]);

    // Matching active bike should notify buyer ONCE (deduplicated across 2 overlapping requirements)
    const matchedUsers = await requirementService.checkBikeRequirementMatches(matchingBike);
    expect(matchedUsers).toEqual([buyerUser.id]);
    expect(pushSpy).toHaveBeenCalledTimes(1);

    const notifs = await Notification.findAll({
      where: { user_id: buyerUser.id, target_type: 'bike', target_id: matchingBike.id },
    });
    expect(notifs.length).toBe(1);
    expect(notifs[0].car_id).toBeNull();
  });

  it('PATCH /api/v1/requirements/:id/status marks bike requirement as bought', async () => {
    const reqId = createdRequirementIds[0];
    const res = await request(app)
      .patch(`/api/v1/requirements/${reqId}/status`)
      .set('Authorization', `Bearer ${buyerToken}`)
      .send({
        status: 'bought',
        bought_from: 'Purchased via AutoDeal4U bike seller',
      });

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('bought');
    expect(res.body.data.bought_from).toBe('Purchased via AutoDeal4U bike seller');
  });
});

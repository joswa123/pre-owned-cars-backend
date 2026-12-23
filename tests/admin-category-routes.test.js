process.env.NODE_ENV = 'test';

const request = require('supertest');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const app = require('../src/app');
const {
  User,
  Category,
  CarType,
  Brand,
  Model,
  Variant,
  Car,
  CarImage,
  CommercialVehicle,
  CommercialVehicleImage,
  Bike,
  BikeImage,
  Lead,
  Requirement,
  CarReport,
  State,
  District,
  City,
} = require('../src/models');

describe('Admin Category-Isolated & Overall Endpoints', () => {
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const CLOUDINARY_IMG = 'https://res.cloudinary.com/demo/image/upload/v1/admin_test.jpg';
  const jwtSecret = process.env.JWT_SECRET || 'test-jwt-secret-key-32-chars-min!!';

  let adminUser;
  let dealerUser;
  let buyerUser;
  let adminToken;
  let carRecord;
  let commercialRecord;
  let bikeRecord;
  let scooterRecord;

  const createdLeadIds = [];
  const createdReqIds = [];
  const createdReportIds = [];

  beforeAll(async () => {
    const state = await State.findOne({ where: { name: 'Tamil Nadu' } });
    const district = await District.findOne({ where: { state_id: state.id } });
    const city = await City.findOne({ where: { district_id: district.id } });
    const passwordHash = await bcrypt.hash('TestPass@123', 10);

    adminUser = await User.create({
      full_name: `Admin Cat ${suffix}`,
      phone: `9${Math.floor(100000000 + Math.random() * 899999999)}`.slice(0, 10),
      email: `admin_cat_${suffix}@example.com`,
      password_hash: passwordHash,
      role: 'admin',
      status: 'approved',
      is_verified: true,
      state_id: state.id,
      district_id: district.id,
      city_id: city.id,
    });

    dealerUser = await User.create({
      full_name: `Dealer Cat ${suffix}`,
      phone: `8${Math.floor(100000000 + Math.random() * 899999999)}`.slice(0, 10),
      email: `dealer_cat_${suffix}@example.com`,
      password_hash: passwordHash,
      role: 'dealer',
      status: 'approved',
      is_verified: true,
      state_id: state.id,
      district_id: district.id,
      city_id: city.id,
    });

    buyerUser = await User.create({
      full_name: `Buyer Cat ${suffix}`,
      phone: `7${Math.floor(100000000 + Math.random() * 899999999)}`.slice(0, 10),
      email: `buyer_cat_${suffix}@example.com`,
      password_hash: passwordHash,
      role: 'customer',
      status: 'approved',
      is_verified: true,
      state_id: state.id,
      district_id: district.id,
      city_id: city.id,
    });

    adminToken = jwt.sign({ id: adminUser.id, role: 'admin', email: adminUser.email }, jwtSecret, { expiresIn: '1h' });

    // Catalog refs
    const [carBrand, carModel, carVariant] = await Promise.all([
      Brand.findOne({ where: { name: 'Maruti Suzuki' } }),
      Model.findOne({ where: { name: 'Swift' } }),
      Variant.findOne(),
    ]);

    const commCat = await Category.findOne({ where: { slug: 'commercial' } });
    const commType = await CarType.findOne({ where: { category_id: commCat.id, is_active: true } });
    const bikeCat = await Category.findOne({ where: { slug: 'bike' } });
    const motoType = await CarType.findOne({ where: { slug: 'motorcycles', category_id: bikeCat.id } });
    const scootyCat = await Category.findOne({ where: { slug: 'scooty' } });
    const scooterType = await CarType.findOne({ where: { slug: 'petrol-scooters', category_id: scootyCat.id } });

    const yamahaBrand = await Brand.findOne({ where: { name: 'Yamaha' } });
    const r15Model = await Model.findOne({ where: { brandId: yamahaBrand.id, name: 'R15 V4' } });
    const fascinoModel = await Model.findOne({ where: { brandId: yamahaBrand.id, name: 'Fascino 125' } });

    carRecord = await Car.create({
      user_id: dealerUser.id,
      brand_id: carBrand.id,
      model_id: carModel.id,
      variant_id: carVariant.id,
      year: 2022,
      price: 625000,
      km_driven: 15000,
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
    await CarImage.create({ car_id: carRecord.id, image_url: CLOUDINARY_IMG, is_primary: true });

    commercialRecord = await CommercialVehicle.create({
      user_id: dealerUser.id,
      brand_id: carBrand.id,
      vehicle_type_id: commType.id,
      model_name: `CargoTest ${suffix}`,
      title: `CargoTest ${suffix}`,
      year: 2021,
      price: 980000,
      km_driven: 32000,
      fuel_type: 'Diesel',
      ownership: '1st Owner',
      posted_by_type: 'dealer',
      status: 'active',
      slug: `cargotest-${suffix}`,
      state_id: state.id,
      district_id: district.id,
      city_id: city.id,
      approved_at: null,
    });
    await CommercialVehicleImage.create({ commercial_vehicle_id: commercialRecord.id, image_url: CLOUDINARY_IMG, is_primary: true });

    bikeRecord = await Bike.create({
      user_id: dealerUser.id,
      brand_id: yamahaBrand.id,
      model_id: r15Model.id,
      vehicle_type_id: motoType.id,
      title: `Admin Bike R15 ${suffix}`,
      year: 2023,
      fuel_type: 'Petrol',
      ownership: '1st Owner',
      km_driven: 4000,
      price: 165000,
      body_type: 'Motorcycle',
      posted_by_type: 'dealer',
      status: 'active',
      slug: `admin-bike-r15-${suffix}`,
      state_id: state.id,
      district_id: district.id,
      city_id: city.id,
      approved_at: null,
    });
    await BikeImage.create({ bike_id: bikeRecord.id, image_url: CLOUDINARY_IMG, is_primary: true });

    scooterRecord = await Bike.create({
      user_id: dealerUser.id,
      brand_id: yamahaBrand.id,
      model_id: fascinoModel.id,
      vehicle_type_id: scooterType.id,
      title: `Admin Scooter Fascino ${suffix}`,
      year: 2024,
      fuel_type: 'Petrol',
      ownership: '1st Owner',
      km_driven: 1200,
      price: 89000,
      body_type: 'Scooter',
      posted_by_type: 'dealer',
      status: 'active',
      slug: `admin-scooter-fascino-${suffix}`,
      state_id: state.id,
      district_id: district.id,
      city_id: city.id,
      approved_at: null,
    });
    await BikeImage.create({ bike_id: scooterRecord.id, image_url: CLOUDINARY_IMG, is_primary: true });

    // Seed Leads, Requirements, Reports across all 4 categories
    const leads = await Lead.bulkCreate([
      { car_id: carRecord.id, target_type: 'car', target_id: carRecord.id, buyer_id: buyerUser.id, seller_id: dealerUser.id, source: 'whatsapp' },
      { target_type: 'commercial', target_id: commercialRecord.id, buyer_id: buyerUser.id, seller_id: dealerUser.id, source: 'call' },
      { target_type: 'bike', target_id: bikeRecord.id, buyer_id: buyerUser.id, seller_id: dealerUser.id, source: 'message' },
      { target_type: 'bike', target_id: scooterRecord.id, buyer_id: buyerUser.id, seller_id: dealerUser.id, source: 'whatsapp' },
    ]);
    leads.forEach((l) => createdLeadIds.push(l.id));

    const reqs = await Requirement.bulkCreate([
      { user_id: buyerUser.id, target_type: 'car', brand_id: carBrand.id, model_id: carModel.id, purchase_plan_days: 15, expiry_date: new Date(Date.now() + 86400000), status: 'active' },
      { user_id: buyerUser.id, target_type: 'commercial', brand_id: carBrand.id, vehicle_type_id: commType.id, purchase_plan_days: 15, expiry_date: new Date(Date.now() + 86400000), status: 'active' },
      { user_id: buyerUser.id, target_type: 'bike', brand_id: yamahaBrand.id, model_id: r15Model.id, vehicle_type_id: motoType.id, purchase_plan_days: 15, expiry_date: new Date(Date.now() + 86400000), status: 'active' },
      { user_id: buyerUser.id, target_type: 'bike', brand_id: yamahaBrand.id, model_id: fascinoModel.id, vehicle_type_id: scooterType.id, purchase_plan_days: 15, expiry_date: new Date(Date.now() + 86400000), status: 'active' },
    ]);
    reqs.forEach((r) => createdReqIds.push(r.id));

    const reports = await CarReport.bulkCreate([
      { car_id: carRecord.id, target_type: 'car', target_id: carRecord.id, dealer_id: dealerUser.id, reporter_id: buyerUser.id, reporter_name: 'Buyer', reporter_phone: '9876543210', reason: 'overpriced_car', status: 'pending' },
      { target_type: 'commercial', target_id: commercialRecord.id, dealer_id: dealerUser.id, reporter_id: buyerUser.id, reporter_name: 'Buyer', reporter_phone: '9876543210', reason: 'fraudulent_listing', status: 'pending' },
      { target_type: 'bike', target_id: bikeRecord.id, dealer_id: dealerUser.id, reporter_id: buyerUser.id, reporter_name: 'Buyer', reporter_phone: '9876543210', reason: 'incorrect_price', status: 'pending' },
      { target_type: 'bike', target_id: scooterRecord.id, dealer_id: dealerUser.id, reporter_id: buyerUser.id, reporter_name: 'Buyer', reporter_phone: '9876543210', reason: 'car_sold_out', status: 'pending' },
    ]);
    reports.forEach((r) => createdReportIds.push(r.id));
  });

  afterAll(async () => {
    if (createdReportIds.length) await CarReport.destroy({ where: { id: createdReportIds } });
    if (createdReqIds.length) await Requirement.destroy({ where: { id: createdReqIds }, force: true });
    if (createdLeadIds.length) await Lead.destroy({ where: { id: createdLeadIds } });

    const bikeIds = [bikeRecord?.id, scooterRecord?.id].filter(Boolean);
    if (bikeIds.length) {
      await BikeImage.destroy({ where: { bike_id: bikeIds } });
      await Bike.destroy({ where: { id: bikeIds }, force: true });
    }
    if (commercialRecord?.id) {
      await CommercialVehicleImage.destroy({ where: { commercial_vehicle_id: commercialRecord.id } });
      await CommercialVehicle.destroy({ where: { id: commercialRecord.id }, force: true });
    }
    if (carRecord?.id) {
      await CarImage.destroy({ where: { car_id: carRecord.id } });
      await Car.destroy({ where: { id: carRecord.id }, force: true });
    }
    for (const u of [adminUser, dealerUser, buyerUser]) {
      if (u?.id) await User.destroy({ where: { id: u.id }, force: true });
    }
  });

  test('Category-specific admin vehicle routes enforce strict isolation', async () => {
    const carsRes = await request(app).get('/api/v1/admin/cars').set('Authorization', `Bearer ${adminToken}`);
    expect(carsRes.status).toBe(200);
    expect(carsRes.body.data.cars.some((c) => c.id === carRecord.id)).toBe(true);

    // Admin can update dealer's car via /admin/cars/:id
    const patchCarRes = await request(app)
      .patch(`/api/v1/admin/cars/${carRecord.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ price: 615000 });
    expect(patchCarRes.status).toBe(200);

    const commRes = await request(app).get('/api/v1/admin/commercial').set('Authorization', `Bearer ${adminToken}`);
    expect(commRes.status).toBe(200);
    expect(commRes.body.data.vehicles.some((v) => v.id === commercialRecord.id)).toBe(true);

    // Bikes endpoint rejects scooter ID & vice versa
    const bikesRes = await request(app).get('/api/v1/admin/bikes?limit=100').set('Authorization', `Bearer ${adminToken}`);
    expect(bikesRes.status).toBe(200);
    expect(bikesRes.body.data.bikes.some((b) => b.id === bikeRecord.id)).toBe(true);
    expect(bikesRes.body.data.bikes.some((b) => b.id === scooterRecord.id)).toBe(false);

    const bikeWrongId = await request(app).get(`/api/v1/admin/bikes/${scooterRecord.id}`).set('Authorization', `Bearer ${adminToken}`);
    expect(bikeWrongId.status).toBe(404);

    const scootersRes = await request(app).get('/api/v1/admin/scooters?limit=100').set('Authorization', `Bearer ${adminToken}`);
    expect(scootersRes.status).toBe(200);
    expect(scootersRes.body.data.scooters.some((s) => s.id === scooterRecord.id)).toBe(true);
    expect(scootersRes.body.data.scooters.some((s) => s.id === bikeRecord.id)).toBe(false);

    const scooterWrongId = await request(app).get(`/api/v1/admin/scooters/${bikeRecord.id}`).set('Authorization', `Bearer ${adminToken}`);
    expect(scooterWrongId.status).toBe(404);
  });

  test('Traffic stats support overall breakdown and single-category isolation', async () => {
    const allRes = await request(app).get('/api/v1/admin/traffic').set('Authorization', `Bearer ${adminToken}`);
    expect(allRes.status).toBe(200);
    expect(allRes.body.data.cars).toBeDefined();
    expect(allRes.body.data.commercial).toBeDefined();
    expect(allRes.body.data.bikes).toBeDefined();
    expect(allRes.body.data.scooters).toBeDefined();
    expect(allRes.body.data.by_category.scooters.listings.active).toBeGreaterThanOrEqual(1);

    const scooterTraffic = await request(app).get('/api/v1/admin/traffic/scooters').set('Authorization', `Bearer ${adminToken}`);
    expect(scooterTraffic.status).toBe(200);
    expect(scooterTraffic.body.data.category).toBe('scooter');
    expect(scooterTraffic.body.data.listings.active).toBeGreaterThanOrEqual(1);
    expect(scooterTraffic.body.data.enquiries.total).toBeGreaterThanOrEqual(1);
    expect(scooterTraffic.body.data.commercial).toBeUndefined();
  });

  test('Dealer inventory endpoints and dealer list isolate categories cleanly', async () => {
    const dealersScooter = await request(app).get('/api/v1/admin/dealers?category=scooters').set('Authorization', `Bearer ${adminToken}`);
    expect(dealersScooter.status).toBe(200);
    const matchedDealer = dealersScooter.body.data.dealers.find((d) => d.id === dealerUser.id);
    expect(matchedDealer).toBeDefined();
    expect(matchedDealer.inventory_counts).toEqual({ category: 'scooter', count: 1 });

    const [dCars, dComm, dBikes, dScooters, dAll] = await Promise.all([
      request(app).get(`/api/v1/admin/dealers/${dealerUser.id}/cars`).set('Authorization', `Bearer ${adminToken}`),
      request(app).get(`/api/v1/admin/dealers/${dealerUser.id}/commercial`).set('Authorization', `Bearer ${adminToken}`),
      request(app).get(`/api/v1/admin/dealers/${dealerUser.id}/bikes`).set('Authorization', `Bearer ${adminToken}`),
      request(app).get(`/api/v1/admin/dealers/${dealerUser.id}/scooters`).set('Authorization', `Bearer ${adminToken}`),
      request(app).get(`/api/v1/admin/dealers/${dealerUser.id}/listings?category=all`).set('Authorization', `Bearer ${adminToken}`),
    ]);

    expect(dCars.body.data.cars.map((x) => x.id)).toEqual([carRecord.id]);
    expect(dComm.body.data.vehicles.map((x) => x.id)).toEqual([commercialRecord.id]);
    expect(dBikes.body.data.bikes.map((x) => x.id)).toEqual([bikeRecord.id]);
    expect(dScooters.body.data.scooters.map((x) => x.id)).toEqual([scooterRecord.id]);
    expect(dAll.body.data.bikes.map((x) => x.id)).toEqual([bikeRecord.id]);
    expect(dAll.body.data.scooters.map((x) => x.id)).toEqual([scooterRecord.id]);
  });

  test('Enquiries, requirements, pending listings, and reports isolate bikes vs scooters', async () => {
    const [enqBikes, enqScooters] = await Promise.all([
      request(app).get('/api/v1/admin/enquiries/bikes').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/v1/admin/enquiries/scooters').set('Authorization', `Bearer ${adminToken}`),
    ]);
    expect(enqBikes.status).toBe(200);
    expect(enqBikes.body.data.leads.some((l) => l.target_id === bikeRecord.id)).toBe(true);
    expect(enqBikes.body.data.leads.some((l) => l.target_id === scooterRecord.id)).toBe(false);

    expect(enqScooters.status).toBe(200);
    expect(enqScooters.body.data.leads.some((l) => l.target_id === scooterRecord.id)).toBe(true);
    expect(enqScooters.body.data.leads.some((l) => l.target_id === bikeRecord.id)).toBe(false);

    const [reqBikes, reqScooters] = await Promise.all([
      request(app).get('/api/v1/admin/requirements/bikes').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/v1/admin/requirements/scooters').set('Authorization', `Bearer ${adminToken}`),
    ]);
    expect(reqBikes.status).toBe(200);
    expect(reqBikes.body.data.requirements.some((r) => r.model_id === bikeRecord.model_id)).toBe(true);
    expect(reqBikes.body.data.requirements.some((r) => r.model_id === scooterRecord.model_id)).toBe(false);

    expect(reqScooters.status).toBe(200);
    expect(reqScooters.body.data.requirements.some((r) => r.model_id === scooterRecord.model_id)).toBe(true);
    expect(reqScooters.body.data.requirements.some((r) => r.model_id === bikeRecord.model_id)).toBe(false);

    const [pendBikes, pendScooters] = await Promise.all([
      request(app).get('/api/v1/admin/listings/pending/bikes').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/v1/admin/listings/pending/scooters').set('Authorization', `Bearer ${adminToken}`),
    ]);
    expect(pendBikes.body.data.listings.some((l) => l.id === bikeRecord.id)).toBe(true);
    expect(pendBikes.body.data.listings.some((l) => l.id === scooterRecord.id)).toBe(false);
    expect(pendScooters.body.data.listings.some((l) => l.id === scooterRecord.id)).toBe(true);
    expect(pendScooters.body.data.listings.some((l) => l.id === bikeRecord.id)).toBe(false);

    const [repBikes, repScooters, repScooterUnread] = await Promise.all([
      request(app).get('/api/v1/admin/reports/bikes').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/v1/admin/reports/scooters').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/v1/admin/reports/scooters/unread-count').set('Authorization', `Bearer ${adminToken}`),
    ]);
    expect(repBikes.status).toBe(200);
    expect(repBikes.body.data.reports.some((r) => r.target_id === bikeRecord.id)).toBe(true);
    expect(repBikes.body.data.reports.some((r) => r.target_id === scooterRecord.id)).toBe(false);

    expect(repScooters.status).toBe(200);
    expect(repScooters.body.data.reports.some((r) => r.target_id === scooterRecord.id)).toBe(true);
    expect(repScooters.body.data.reports.some((r) => r.target_id === bikeRecord.id)).toBe(false);
    expect(repScooterUnread.body.data.count).toBeGreaterThanOrEqual(1);
  });

  test('Admin /stats alias and PUT/PATCH /cars/:id/status + /scooters CRUD endpoints respond properly', async () => {
    const [statsRes, trafficRes, scootersRes, bikesRes, commRes, carsRes] = await Promise.all([
      request(app).get('/api/v1/admin/stats').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/v1/admin/traffic').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/v1/admin/scooters').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/v1/admin/bikes').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/v1/admin/commercial').set('Authorization', `Bearer ${adminToken}`),
      request(app).get('/api/v1/admin/cars').set('Authorization', `Bearer ${adminToken}`),
    ]);

    expect(statsRes.status).toBe(200);
    expect(trafficRes.status).toBe(200);
    expect(scootersRes.status).toBe(200);
    expect(bikesRes.status).toBe(200);
    expect(commRes.status).toBe(200);
    expect(carsRes.status).toBe(200);

    // Verify both PUT and PATCH work on /api/v1/admin/cars/:id/status
    const patchRes = await request(app)
      .patch(`/api/v1/admin/cars/${carRecord.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'active' });
    expect(patchRes.status).toBe(200);

    const putRes = await request(app)
      .put(`/api/v1/admin/cars/${carRecord.id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'active' });
    expect(putRes.status).toBe(200);
  });
});

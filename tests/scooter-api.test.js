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
  Bike,
  BikeImage,
  Lead,
  View,
  Requirement,
  State,
  District,
  City,
} = require('../src/models');

describe('Scooter APIs, Taxonomy Cleanup & Category Isolation', () => {
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const CLOUDINARY_IMG = 'https://res.cloudinary.com/demo/image/upload/v1/scooter_test.jpg';
  let sellerUser;
  let buyerUser;
  let sellerToken;
  let buyerToken;
  let scootyCategory;
  let bikeCategory;
  let petrolScooterType;
  let electricScooterType;
  let motorcycleType;
  let yamahaBrand;
  let fascinoModel;
  let r15Model;
  let createdScooterId;
  let createdMotorcycleId;
  let createdRequirementId;

  beforeAll(async () => {
    const state = await State.findOne({ where: { name: 'Tamil Nadu' } });
    const district = await District.findOne({ where: { state_id: state.id } });
    const city = await City.findOne({ where: { district_id: district.id } });
    const passwordHash = await bcrypt.hash('TestPass@123', 10);

    sellerUser = await User.create({
      full_name: `Scooter Seller ${suffix}`,
      phone: `9${Math.floor(100000000 + Math.random() * 899999999)}`.slice(0, 10),
      email: `scooter_seller_${suffix}@example.com`,
      password_hash: passwordHash,
      role: 'dealer',
      status: 'approved',
      is_verified: true,
      state_id: state.id,
      district_id: district.id,
      city_id: city.id,
    });

    buyerUser = await User.create({
      full_name: `Scooter Buyer ${suffix}`,
      phone: `8${Math.floor(100000000 + Math.random() * 899999999)}`.slice(0, 10),
      email: `scooter_buyer_${suffix}@example.com`,
      password_hash: passwordHash,
      role: 'customer',
      status: 'approved',
      is_verified: true,
      state_id: state.id,
      district_id: district.id,
      city_id: city.id,
    });

    const jwtSecret = process.env.JWT_SECRET || 'test-jwt-secret-key-32-chars-min!!';
    sellerToken = jwt.sign({ id: sellerUser.id, role: sellerUser.role, email: sellerUser.email }, jwtSecret, { expiresIn: '1h' });
    buyerToken = jwt.sign({ id: buyerUser.id, role: buyerUser.role, email: buyerUser.email }, jwtSecret, { expiresIn: '1h' });

    scootyCategory = await Category.findOne({ where: { slug: 'scooty' } });
    bikeCategory = await Category.findOne({ where: { slug: 'bike' } });

    petrolScooterType = await CarType.findOne({ where: { slug: 'petrol-scooters', category_id: scootyCategory.id } });
    electricScooterType = await CarType.findOne({ where: { slug: 'electric-scooters', category_id: scootyCategory.id } });
    motorcycleType = await CarType.findOne({ where: { slug: 'motorcycles', category_id: bikeCategory.id } });

    yamahaBrand = await Brand.findOne({ where: { name: 'Yamaha' } });
    fascinoModel = await Model.findOne({ where: { brandId: yamahaBrand.id, name: 'Fascino 125' } });
    r15Model = await Model.findOne({ where: { brandId: yamahaBrand.id, name: 'R15 V4' } });

    // Create a Motorcycle listing for cross-category isolation checks
    const moto = await Bike.create({
      user_id: sellerUser.id,
      brand_id: yamahaBrand.id,
      model_id: r15Model.id,
      vehicle_type_id: motorcycleType.id,
      title: `Yamaha R15 V4 Isolation Test ${suffix}`,
      year: 2023,
      fuel_type: 'Petrol',
      ownership: '1st Owner',
      km_driven: 4200,
      price: 168000,
      body_type: 'Motorcycle',
      status: 'active',
      slug: `yamaha-r15-isolation-${suffix}`,
      state_id: state.id,
      district_id: district.id,
      city_id: city.id,
    });
    createdMotorcycleId = moto.id;
    await BikeImage.create({
      bike_id: moto.id,
      image_url: CLOUDINARY_IMG,
      is_primary: true,
      sort_order: 0,
    });
  });

  afterAll(async () => {
    const idsToDelete = [createdScooterId, createdMotorcycleId].filter(Boolean);
    if (idsToDelete.length > 0) {
      await Lead.destroy({ where: { target_type: 'bike', target_id: idsToDelete } });
      await View.destroy({ where: { target_type: 'bike', target_id: idsToDelete } });
      await BikeImage.destroy({ where: { bike_id: idsToDelete } });
      await Bike.destroy({ where: { id: idsToDelete }, force: true });
    }
    if (createdRequirementId) {
      await Requirement.destroy({ where: { id: createdRequirementId }, force: true });
    }
    if (sellerUser) await User.destroy({ where: { id: sellerUser.id }, force: true });
    if (buyerUser) await User.destroy({ where: { id: buyerUser.id }, force: true });
  });

  describe('Catalog Taxonomy & Cleanup Verification', () => {
    it('GET /api/v1/scooters/vehicle-types returns only the 3 Scooty types', async () => {
      const res = await request(app).get('/api/v1/scooters/vehicle-types');
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.data)).toBe(true);
      const slugs = res.body.data.map((t) => t.slug);
      expect(slugs).toEqual(expect.arrayContaining(['petrol-scooters', 'electric-scooters', 'maxi-scooters']));
      expect(slugs).not.toContain('motorcycles');
      expect(slugs).not.toContain('superbikes');
      expect(res.body.data[0]).toHaveProperty('scooter_count');
    });

    it('GET /api/v1/scooters/brands returns cleaned 46 brands without Harley/Royal Enfield/Ducati', async () => {
      const res = await request(app).get('/api/v1/scooters/brands');
      expect(res.status).toBe(200);
      const names = res.body.data.map((b) => b.name);
      expect(names).toEqual(expect.arrayContaining(['Yamaha', 'Honda', 'TVS', 'OLA', 'Odysse', 'Other Brands', '22Kymco', 'Chetak', 'River']));
      expect(names).not.toContain('Harley-Davidson');
      expect(names).not.toContain('Royal Enfield');
      expect(names).not.toContain('Ducati');
      expect(names).not.toContain('Odysee');
      expect(names).not.toContain('Other');

      const yamaha = res.body.data.find((b) => b.name === 'Yamaha');
      expect(yamaha).toBeDefined();
      expect(yamaha.model_count).toBe(15);
      expect(yamaha).toHaveProperty('scooter_count');

      // Umbrella / type aliases return scooter brands without returning empty
      const aliasRes = await request(app).get('/api/v1/scooters/types/scooters/brands');
      expect(aliasRes.status).toBe(200);
      expect(aliasRes.body.data.length).toBeGreaterThanOrEqual(46);

      const queryAliasRes = await request(app).get('/api/v1/scooters/brands?type=petrol-scooters');
      expect(queryAliasRes.status).toBe(200);
      expect(queryAliasRes.body.data.length).toBeGreaterThanOrEqual(46);
    });

    it('GET /api/v1/scooters/brands/yamaha/models returns 15 Yamaha scooter models and excludes motorcycles & yamaha-neo', async () => {
      const res = await request(app).get('/api/v1/scooters/brands/yamaha/models');
      expect(res.status).toBe(200);
      const modelNames = res.body.data.map((m) => m.name);
      expect(modelNames).toEqual(expect.arrayContaining([
        'Fascino 125',
        'RayZR 125 Fi Hybrid',
        'Ray [2016]',
        'Ray Z',
        'Alpha',
        'Fascino 110',
        'Cygnus Ray ZR',
        'RayZR 125',
        '150cc Scooter',
        "D'eLight",
        'Neo',
        'Ray 125',
        'Fascino',
        'Nmax 155',
        'Aerox 155',
      ]));
      expect(modelNames).not.toContain('yamaha-neo');
      expect(modelNames).not.toContain('Ray ZR 125');
      expect(modelNames).not.toContain('R15 V4');
      expect(modelNames).not.toContain('MT-15 V2');
    });
  });

  describe('Scooter CRUD, Isolation & Polymorphic Sync', () => {
    it('POST /api/v1/scooters rejects non-scooter vehicle_type_id with 400', async () => {
      const res = await request(app)
        .post('/api/v1/scooters')
        .set('Authorization', `Bearer ${sellerToken}`)
        .send({
          brand_id: yamahaBrand.id,
          model_id: fascinoModel.id,
          vehicle_type_id: motorcycleType.id,
          year: 2023,
          price: 85000,
          km_driven: 3000,
          fuel_type: 'Petrol',
          primary_image: CLOUDINARY_IMG,
        });

      expect(res.status).toBe(400);
    });

    it('POST /api/v1/scooters creates a scooter listing and auto-resolves Scooty vehicle_type_id', async () => {
      const res = await request(app)
        .post('/api/v1/scooters')
        .set('Authorization', `Bearer ${sellerToken}`)
        .send({
          brand_id: yamahaBrand.id,
          model_id: fascinoModel.id,
          title: `Yamaha Fascino 125 Test ${suffix}`,
          year: 2024,
          price: 92000,
          km_driven: 1500,
          fuel_type: 'Petrol',
          primary_image: CLOUDINARY_IMG,
        });

      expect(res.status).toBe(201);
      expect(res.body.data.scooter).toBeDefined();
      expect(res.body.data.scooter.vehicle_type_id).toBe(petrolScooterType.id);
      createdScooterId = res.body.data.scooter.id;
    });

    it('GET /api/v1/scooters isolates scooters from motorcycles, and GET /api/v1/bikes excludes scooters', async () => {
      const scooterListRes = await request(app).get('/api/v1/scooters?limit=100');
      expect(scooterListRes.status).toBe(200);
      const scooterIds = scooterListRes.body.data.scooters.map((s) => s.id);
      expect(scooterIds).toContain(createdScooterId);
      expect(scooterIds).not.toContain(createdMotorcycleId);

      // /api/v1/scooty alias works identically
      const scootyAliasRes = await request(app).get('/api/v1/scooty?limit=100');
      expect(scootyAliasRes.status).toBe(200);
      expect(scootyAliasRes.body.data.scooters.map((s) => s.id)).toContain(createdScooterId);

      // /api/v1/bikes returns motorcycle and excludes Scooty scooter
      const bikeListRes = await request(app).get('/api/v1/bikes?limit=100');
      expect(bikeListRes.status).toBe(200);
      const bikeIds = bikeListRes.body.data.bikes.map((b) => b.id);
      expect(bikeIds).toContain(createdMotorcycleId);
      expect(bikeIds).not.toContain(createdScooterId);

      // /api/v1/bikes?vehicle_type_id=<scootyTypeId> must NOT leak scooters
      const bikeScooterTypeFilterRes = await request(app).get(`/api/v1/bikes?vehicle_type_id=${petrolScooterType.id}`);
      expect(bikeScooterTypeFilterRes.status).toBe(200);
      expect(bikeScooterTypeFilterRes.body.data.bikes).toHaveLength(0);

      // /api/v1/bikes/me returns ONLY motorcycles, /api/v1/scooters/me returns ONLY scooters
      const [bikesMeRes, scootersMeRes] = await Promise.all([
        request(app).get('/api/v1/bikes/me').set('Authorization', `Bearer ${sellerToken}`),
        request(app).get('/api/v1/scooters/me').set('Authorization', `Bearer ${sellerToken}`),
      ]);
      expect(bikesMeRes.status).toBe(200);
      expect(bikesMeRes.body.data.bikes.map((b) => b.id)).toContain(createdMotorcycleId);
      expect(bikesMeRes.body.data.bikes.map((b) => b.id)).not.toContain(createdScooterId);

      expect(scootersMeRes.status).toBe(200);
      expect(scootersMeRes.body.data.scooters.map((s) => s.id)).toContain(createdScooterId);
      expect(scootersMeRes.body.data.scooters.map((s) => s.id)).not.toContain(createdMotorcycleId);

      // /api/v1/bikes/seller/:id and /api/v1/scooters/seller/:id enforce same isolation
      const [bikesSellerRes, scootersSellerRes] = await Promise.all([
        request(app).get(`/api/v1/bikes/seller/${sellerUser.id}`),
        request(app).get(`/api/v1/scooters/seller/${sellerUser.id}`),
      ]);
      expect(bikesSellerRes.status).toBe(200);
      expect(bikesSellerRes.body.data.bikes.map((b) => b.id)).toContain(createdMotorcycleId);
      expect(bikesSellerRes.body.data.bikes.map((b) => b.id)).not.toContain(createdScooterId);

      expect(scootersSellerRes.status).toBe(200);
      expect(scootersSellerRes.body.data.scooters.map((s) => s.id)).toContain(createdScooterId);
      expect(scootersSellerRes.body.data.scooters.map((s) => s.id)).not.toContain(createdMotorcycleId);
    });

    it('GET /api/v1/scooters/:id rejects Motorcycle IDs and GET /api/v1/bikes/:id rejects Scooter IDs', async () => {
      const wrongScooterRes = await request(app).get(`/api/v1/scooters/${createdMotorcycleId}`);
      expect(wrongScooterRes.status).toBe(404);

      const wrongBikeRes = await request(app).get(`/api/v1/bikes/${createdScooterId}`);
      expect(wrongBikeRes.status).toBe(404);

      const okRes = await request(app).get(`/api/v1/scooters/${createdScooterId}`);
      expect(okRes.status).toBe(200);
      expect(okRes.body.data.scooter.id).toBe(createdScooterId);

      const okBikeRes = await request(app).get(`/api/v1/bikes/${createdMotorcycleId}`);
      expect(okBikeRes.status).toBe(200);
      expect(okBikeRes.body.data.bike.id).toBe(createdMotorcycleId);
    });

    it('Views, Enquiries (Leads), and Dashboard ?category=scooters sync without altering Bike/Car counts', async () => {
      const viewRes = await request(app)
        .post(`/api/v1/scooters/${createdScooterId}/view`)
        .set('Authorization', `Bearer ${buyerToken}`);
      expect(viewRes.status).toBe(200);
      expect(viewRes.body.data.views_count).toBeGreaterThanOrEqual(1);

      const enqRes = await request(app)
        .post(`/api/v1/scooters/${createdScooterId}/enquire`)
        .set('Authorization', `Bearer ${buyerToken}`)
        .send({ source: 'whatsapp', message: 'Interested in Fascino' });
      expect(enqRes.status).toBe(201);

      const reqRec = await Requirement.create({
        user_id: sellerUser.id,
        target_type: 'bike',
        brand_id: yamahaBrand.id,
        model_id: fascinoModel.id,
        vehicle_type_id: electricScooterType.id,
        purchase_plan_days: 15,
        expiry_date: new Date(Date.now() + 15 * 86400000),
        status: 'active',
      });
      createdRequirementId = reqRec.id;

      const dashRes = await request(app)
        .get('/api/v1/users/me/dashboard?category=scooters')
        .set('Authorization', `Bearer ${sellerToken}`);
      expect(dashRes.status).toBe(200);
      expect(dashRes.body.data.category).toBe('scooter');
      expect(dashRes.body.data.inventory.active).toBe(1);
      expect(dashRes.body.data.leads_received.total).toBe(1);
      expect(dashRes.body.data.leads_received.by_source.whatsapp).toBe(1);
      expect(dashRes.body.data.requirements.active).toBe(1);
      expect(dashRes.body.data.cars).toBeUndefined();
      expect(dashRes.body.data.bikes).toBeUndefined();
    });
  });
});

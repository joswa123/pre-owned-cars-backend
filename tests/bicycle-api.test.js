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
  Bicycle,
  BicycleImage,
  Wishlist,
  Lead,
  Requirement,
  Notification,
  CarReport,
  View,
  State,
  District,
  City,
} = require('../src/models');

const EXPECTED_BICYCLE_BRANDS = [
  'Hercules',
  'Hero',
  'Adrenix',
  'Atlas',
  'BSA',
  'BTwin',
  'Firefox',
  'G Sports',
  'Giant',
  'HRX',
  'Keysto',
  'Leader',
  'Montra',
  'Ninety one',
  'Scott',
  'Trek',
  'Triban',
  'Vector 91',
  'Other Brands',
];

describe('Bicycles Full API (Phase 1-4: Taxonomy, CRUD/Media, Polymorphic & Admin)', () => {
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const CLOUDINARY_IMG = 'https://res.cloudinary.com/demo/image/upload/v1/bicycle_test.jpg';
  const CLOUDINARY_IMG_2 = 'https://res.cloudinary.com/demo/image/upload/v1/bicycle_test_2.jpg';
  const jwtSecret = process.env.JWT_SECRET || 'test-jwt-secret-key-32-chars-min!!';

  let adminUser;
  let dealerUser;
  let buyerUser;
  let adminToken;
  let dealerToken;
  let buyerToken;

  let state;
  let district;
  let city;

  let bicycleType;
  let trekBrand;
  let heroBrand;
  let otherBrand;
  let nonBicycleBrand;

  let trekBicycleId;
  let trekBicycleSlug;
  let heroBicycleId;
  let heroSearchBicycleId;
  let adminCreatedBicycleId;
  let heroBikeId;
  const createdRequirementIds = [];
  const createdLeadIds = [];
  const createdReportIds = [];

  beforeAll(async () => {
    state = await State.findOne({ where: { name: 'Tamil Nadu' } });
    district = await District.findOne({ where: { state_id: state.id } });
    city = await City.findOne({ where: { district_id: district.id } });
    const passwordHash = await bcrypt.hash('TestPass@123', 10);

    adminUser = await User.create({
      full_name: `Admin Cycle ${suffix}`,
      phone: `9${Math.floor(100000000 + Math.random() * 899999999)}`.slice(0, 10),
      email: `admin_cycle_${suffix}@example.com`,
      password_hash: passwordHash,
      role: 'admin',
      status: 'approved',
      is_verified: true,
      state_id: state.id,
      district_id: district.id,
      city_id: city.id,
    });

    dealerUser = await User.create({
      full_name: `Dealer Cycle ${suffix}`,
      phone: `8${Math.floor(100000000 + Math.random() * 899999999)}`.slice(0, 10),
      email: `dealer_cycle_${suffix}@example.com`,
      password_hash: passwordHash,
      role: 'dealer',
      status: 'approved',
      is_verified: true,
      state_id: state.id,
      district_id: district.id,
      city_id: city.id,
    });

    buyerUser = await User.create({
      full_name: `Buyer Cycle ${suffix}`,
      phone: `7${Math.floor(100000000 + Math.random() * 899999999)}`.slice(0, 10),
      email: `buyer_cycle_${suffix}@example.com`,
      password_hash: passwordHash,
      role: 'customer',
      status: 'approved',
      is_verified: true,
      state_id: state.id,
      district_id: district.id,
      city_id: city.id,
    });

    adminToken = jwt.sign({ id: adminUser.id, role: 'admin', email: adminUser.email }, jwtSecret, { expiresIn: '1h' });
    dealerToken = jwt.sign({ id: dealerUser.id, role: 'dealer', email: dealerUser.email }, jwtSecret, { expiresIn: '1h' });
    buyerToken = jwt.sign({ id: buyerUser.id, role: 'customer', email: buyerUser.email }, jwtSecret, { expiresIn: '1h' });

    const bicycleCat = await Category.findOne({ where: { slug: 'bicycles' } });
    bicycleType = await CarType.findOne({ where: { category_id: bicycleCat.id, is_active: true } });

    trekBrand = await Brand.findOne({ where: { name: 'Trek' } });
    heroBrand = await Brand.findOne({ where: { name: 'Hero' } });
    otherBrand = await Brand.findOne({ where: { name: 'Other Brands' } });
    nonBicycleBrand = await Brand.findOne({ where: { name: 'Royal Enfield' } }) || await Brand.findOne({ where: { name: 'Maruti Suzuki' } });
  });

  afterAll(async () => {
    const ids = [trekBicycleId, heroBicycleId, heroSearchBicycleId, adminCreatedBicycleId].filter(Boolean);
    if (createdReportIds.length > 0) {
      await CarReport.destroy({ where: { id: createdReportIds } });
    }
    if (createdRequirementIds.length > 0) {
      await Requirement.destroy({ where: { id: createdRequirementIds } });
    }
    if (createdLeadIds.length > 0) {
      await Lead.destroy({ where: { id: createdLeadIds } });
    }
    if (ids.length > 0) {
      await Notification.destroy({ where: { target_type: 'bicycle', target_id: ids } });
      await Wishlist.destroy({ where: { target_type: 'bicycle', target_id: ids } });
      await View.destroy({ where: { target_type: 'bicycle', target_id: ids } });
      await BicycleImage.destroy({ where: { bicycle_id: ids } });
      await Bicycle.destroy({ where: { id: ids }, force: true });
    }
    if (heroBikeId) {
      await BikeImage.destroy({ where: { bike_id: heroBikeId } });
      await Bike.destroy({ where: { id: heroBikeId }, force: true });
    }
    if (adminUser) await User.destroy({ where: { id: adminUser.id }, force: true });
    if (dealerUser) await User.destroy({ where: { id: dealerUser.id }, force: true });
    if (buyerUser) await User.destroy({ where: { id: buyerUser.id }, force: true });
  });

  describe('1. Bicycle Taxonomy & Strict Brand Isolation', () => {
    it('GET /api/v1/bicycles/brands & /types return the 19 OLX bicycle brands without car/bike-only brands', async () => {
      const [brandsRes, typesRes, globalTypesRes, typeBrandsRes, filtersRes] = await Promise.all([
        request(app).get('/api/v1/bicycles/brands'),
        request(app).get('/api/v1/bicycles/types'),
        request(app).get('/api/v1/types?category=bicycles'),
        request(app).get(`/api/v1/types/${bicycleType.id}/brands`),
        request(app).get('/api/v1/bicycles/filters'),
      ]);

      expect(brandsRes.status).toBe(200);
      const brandNames = brandsRes.body.data.map((b) => b.name);
      expect(brandNames).toEqual(expect.arrayContaining(EXPECTED_BICYCLE_BRANDS));
      if (nonBicycleBrand) {
        expect(brandNames).not.toContain(nonBicycleBrand.name);
      }

      expect(typesRes.status).toBe(200);
      expect(typesRes.body.data.map((t) => t.slug)).toContain('bicycles');

      expect(globalTypesRes.status).toBe(200);
      expect(globalTypesRes.body.data.map((t) => t.slug)).toContain('bicycles');

      expect(typeBrandsRes.status).toBe(200);
      expect(typeBrandsRes.body.data.map((b) => b.name)).toEqual(expect.arrayContaining(EXPECTED_BICYCLE_BRANDS));

      expect(filtersRes.status).toBe(200);
      expect(filtersRes.body.data.brands.map((b) => b.name)).toEqual(expect.arrayContaining(EXPECTED_BICYCLE_BRANDS));
      expect(filtersRes.body.data.conditions.map((c) => c.value)).toEqual(['new', 'used']);
    });
  });

  describe('2. Bicycle CRUD, Photos/Video/Audio & Brand Filtering', () => {
    it('POST /api/v1/bicycles validates brand & images and creates valid bicycles with media', async () => {
      if (nonBicycleBrand) {
        const badBrandRes = await request(app)
          .post('/api/v1/bicycles')
          .set('Authorization', `Bearer ${dealerToken}`)
          .send({
            brand_id: nonBicycleBrand.id,
            title: 'Invalid Non-Bicycle Brand',
            price: 12000,
            primary_image: CLOUDINARY_IMG,
          });
        expect(badBrandRes.status).toBe(400);
      }

      const missingImgRes = await request(app)
        .post('/api/v1/bicycles')
        .set('Authorization', `Bearer ${dealerToken}`)
        .send({
          brand_id: trekBrand.id,
          title: 'Trek Marlin 7 No Image',
          price: 45000,
        });
      expect(missingImgRes.status).toBe(400);

      const resTrek = await request(app)
        .post('/api/v1/bicycles')
        .set('Authorization', `Bearer ${dealerToken}`)
        .field('brand_id', trekBrand.id)
        .field('condition', 'used')
        .field('title', `Trek Marlin 7 MTB 29er ${suffix}`)
        .field('description', '29-inch aluminum mountain bike in great condition')
        .field('price', '42000')
        .field('price_negotiable', 'true')
        .field('state_id', state.id)
        .field('district_id', district.id)
        .field('city_id', city.id)
        .attach('primary_image', Buffer.from('fake-png'), 'trek-front.png')
        .attach('video', Buffer.from('fake-mp4'), 'trek-walkaround.mp4')
        .attach('audio', Buffer.from('fake-mp3'), 'trek-freehub.mp3');

      expect(resTrek.status).toBe(201);
      expect(resTrek.body.data.bicycle.brand_id).toBe(trekBrand.id);
      expect(resTrek.body.data.bicycle.brandName).toBe('Trek');
      expect(resTrek.body.data.bicycle.condition).toBe('used');
      expect(resTrek.body.data.bicycle.primary_image).toMatch(/^https:\/\/res\.cloudinary\.com\/.*\/autodeal4u\/bicycles\//);
      expect(resTrek.body.data.bicycle.video_url).toMatch(/^https:\/\/res\.cloudinary\.com\/.*\/autodeal4u\/bicycles\//);
      expect(resTrek.body.data.bicycle.audio_url).toMatch(/^https:\/\/res\.cloudinary\.com\/.*\/autodeal4u\/bicycles\//);
      trekBicycleId = resTrek.body.data.bicycle.id;
      trekBicycleSlug = resTrek.body.data.bicycle.slug;

      const resHero = await request(app)
        .post('/api/v1/bicycles')
        .set('Authorization', `Bearer ${dealerToken}`)
        .send({
          brand: 'Hero',
          condition: 'new',
          title: `Hero Sprint Next 26T ${suffix}`,
          description: 'Brand new Hero city commuter cycle',
          price: 9500,
          primary_image: CLOUDINARY_IMG,
          secondary_images: [CLOUDINARY_IMG_2],
        });

      expect(resHero.status).toBe(201);
      expect(resHero.body.data.bicycle.brand_id).toBe(heroBrand.id);
      expect(resHero.body.data.bicycle.brandName).toBe('Hero');
      heroBicycleId = resHero.body.data.bicycle.id;
    });

    it('GET /api/v1/bicycles filters by brand + updates brand counts & isolates from bikes/cars', async () => {
      const [
        trekFilterRes,
        heroFilterRes,
        brandsCountRes,
        bikesHeroRes,
        carsRes,
        detailBySlugRes,
        meRes,
      ] = await Promise.all([
        request(app).get('/api/v1/bicycles?brand=trek'),
        request(app).get(`/api/v1/bicycles?brands=${heroBrand.id}&condition=new`),
        request(app).get('/api/v1/bicycles/brands?include_empty=false'),
        request(app).get('/api/v1/bikes?brand=Hero&limit=50'),
        request(app).get('/api/v1/cars?limit=50'),
        request(app).get(`/api/v1/bicycles/${trekBicycleSlug}`),
        request(app).get('/api/v1/bicycles/me').set('Authorization', `Bearer ${dealerToken}`),
      ]);

      expect(trekFilterRes.status).toBe(200);
      expect(trekFilterRes.body.data.bicycles.map((b) => b.id)).toContain(trekBicycleId);
      expect(trekFilterRes.body.data.bicycles.map((b) => b.id)).not.toContain(heroBicycleId);

      expect(heroFilterRes.status).toBe(200);
      expect(heroFilterRes.body.data.bicycles.map((b) => b.id)).toContain(heroBicycleId);
      expect(heroFilterRes.body.data.bicycles.map((b) => b.id)).not.toContain(trekBicycleId);

      expect(brandsCountRes.status).toBe(200);
      expect(brandsCountRes.body.count).toBeGreaterThanOrEqual(2);
      const trekCountEntry = brandsCountRes.body.data.find((b) => b.id === trekBrand.id);
      const heroCountEntry = brandsCountRes.body.data.find((b) => b.id === heroBrand.id);
      expect(trekCountEntry.bicycle_count).toBeGreaterThanOrEqual(1);
      expect(trekCountEntry.cycle_count).toBe(trekCountEntry.bicycle_count);
      expect(trekCountEntry.count).toBe(trekCountEntry.bicycle_count);
      expect(heroCountEntry.bicycle_count).toBeGreaterThanOrEqual(1);

      const [brandByUuidRes, brandBySlugListRes, brandByCyclesRes] = await Promise.all([
        request(app).get(`/api/v1/bicycles/brands/${trekBrand.id}`),
        request(app).get('/api/v1/bicycles/brands/hero/list'),
        request(app).get('/api/v1/bicycles/brands/trek/cycles?condition=used'),
      ]);
      expect(brandByUuidRes.status).toBe(200);
      expect(brandByUuidRes.body.data.brand.id).toBe(trekBrand.id);
      expect(brandByUuidRes.body.data.brand.cycle_count).toBeGreaterThanOrEqual(1);
      expect(brandByUuidRes.body.data.bicycles.map((b) => b.id)).toContain(trekBicycleId);
      expect(brandByUuidRes.body.data.cycles.map((b) => b.id)).toContain(trekBicycleId);
      expect(brandByUuidRes.body.data.bicycles.map((b) => b.id)).not.toContain(heroBicycleId);

      expect(brandBySlugListRes.status).toBe(200);
      expect(brandBySlugListRes.body.data.brand.id).toBe(heroBrand.id);
      expect(brandBySlugListRes.body.data.cycles.map((b) => b.id)).toContain(heroBicycleId);
      expect(brandBySlugListRes.body.data.cycles.map((b) => b.id)).not.toContain(trekBicycleId);

      expect(brandByCyclesRes.status).toBe(200);
      expect(brandByCyclesRes.body.data.bicycles.map((b) => b.id)).toContain(trekBicycleId);

      if (nonBicycleBrand) {
        const badBrandPathRes = await request(app).get(`/api/v1/bicycles/brands/${nonBicycleBrand.id}`);
        expect(badBrandPathRes.status).toBe(404);
      }

      expect(bikesHeroRes.body.data.bikes.map((b) => b.id)).not.toContain(heroBicycleId);
      expect(carsRes.body.data.cars.map((c) => c.id)).not.toContain(trekBicycleId);

      expect(detailBySlugRes.status).toBe(200);
      expect(detailBySlugRes.body.data.bicycle.id).toBe(trekBicycleId);

      expect(meRes.status).toBe(200);
      expect(meRes.body.data.bicycles.map((b) => b.id)).toEqual(
        expect.arrayContaining([trekBicycleId, heroBicycleId])
      );
    });

    it('Media sub-resources (images, video, audio), view count, similar/recommended, update, sell & delete work cleanly', async () => {
      const addImgRes = await request(app)
        .post(`/api/v1/bicycles/${trekBicycleId}/images`)
        .set('Authorization', `Bearer ${dealerToken}`)
        .send({ images: [CLOUDINARY_IMG_2] });
      expect(addImgRes.status).toBe(200);
      expect(addImgRes.body.data.images.length).toBe(1);
      const addedImageId = addImgRes.body.data.images[0].id;

      const primaryRes = await request(app)
        .patch(`/api/v1/bicycles/${trekBicycleId}/images/${addedImageId}/primary`)
        .set('Authorization', `Bearer ${dealerToken}`);
      expect(primaryRes.status).toBe(200);

      const vidRes = await request(app)
        .post(`/api/v1/bicycles/${heroBicycleId}/video`)
        .set('Authorization', `Bearer ${dealerToken}`)
        .attach('video', Buffer.from('hero-mp4'), 'hero.mp4');
      expect(vidRes.status).toBe(200);
      expect(vidRes.body.data.video_url).toMatch(/^https:\/\/res\.cloudinary\.com\/.*\/autodeal4u\/bicycles\//);

      const audRes = await request(app)
        .post(`/api/v1/bicycles/${heroBicycleId}/audio`)
        .set('Authorization', `Bearer ${dealerToken}`)
        .attach('audio', Buffer.from('hero-mp3'), 'hero.mp3');
      expect(audRes.status).toBe(200);
      expect(audRes.body.data.audio_url).toMatch(/^https:\/\/res\.cloudinary\.com\/.*\/autodeal4u\/bicycles\//);

      const delVidRes = await request(app)
        .delete(`/api/v1/bicycles/${heroBicycleId}/video`)
        .set('Authorization', `Bearer ${dealerToken}`);
      expect(delVidRes.status).toBe(200);
      expect(delVidRes.body.data.video_url).toBeNull();

      const viewRes = await request(app)
        .post(`/api/v1/bicycles/${trekBicycleId}/view`)
        .set('Authorization', `Bearer ${buyerToken}`);
      expect(viewRes.status).toBe(200);
      expect(viewRes.body.data.views_count).toBeGreaterThanOrEqual(1);

      const simRecRes = await request(app).get(`/api/v1/bicycles/${trekBicycleId}/similar-recommended`);
      expect(simRecRes.status).toBe(200);
      expect(simRecRes.body.data.recommended.length).toBeGreaterThanOrEqual(1);

      const patchOtherRes = await request(app)
        .patch(`/api/v1/bicycles/${heroBicycleId}`)
        .set('Authorization', `Bearer ${dealerToken}`)
        .send({ brand_id: otherBrand.id, brand_name: 'Decathlon Rockrider', remove_audio: true });
      expect(patchOtherRes.status).toBe(200);
      expect(patchOtherRes.body.data.bicycle.brand_id).toBe(otherBrand.id);
      expect(patchOtherRes.body.data.bicycle.brand_name).toBe('Decathlon Rockrider');
      expect(patchOtherRes.body.data.bicycle.audio_url).toBeNull();

      const sellRes = await request(app)
        .patch(`/api/v1/bicycles/${heroBicycleId}/sell`)
        .set('Authorization', `Bearer ${dealerToken}`);
      expect(sellRes.status).toBe(200);
      expect(sellRes.body.data.bicycle.status).toBe('sold');
    });
  });

  describe('3. Polymorphic Integrations (Dealer Showroom, Wishlist, Leads, Views, Requirements, Reports, Search, Dashboard)', () => {
    it('Dealer showroom endpoints expose active bicycles for dealer profile', async () => {
      const [dealerRes, locDealerRes] = await Promise.all([
        request(app).get(`/api/v1/dealers/${dealerUser.id}/bicycles`),
        request(app).get(`/api/v1/locations/dealers/${dealerUser.id}/bicycles`),
      ]);
      expect(dealerRes.status).toBe(200);
      expect(dealerRes.body.data.bicycles.map((b) => b.id)).toContain(trekBicycleId);
      expect(dealerRes.body.data.bicycles.map((b) => b.id)).not.toContain(heroBicycleId);

      expect(locDealerRes.status).toBe(200);
      expect(locDealerRes.body.data.bicycles.map((b) => b.id)).toContain(trekBicycleId);
    });

    it('Wishlist, Views, and Leads/Enquiries support target_type=bicycle end-to-end', async () => {
      const toggleOn = await request(app)
        .post('/api/v1/wishlist/toggle')
        .set('Authorization', `Bearer ${buyerToken}`)
        .send({ target_type: 'bicycle', target_id: trekBicycleId });
      expect(toggleOn.status).toBe(200);
      expect(toggleOn.body.is_wishlisted).toBe(true);

      const [wishlistList, wishlistSellerCheck] = await Promise.all([
        request(app)
          .get('/api/v1/wishlist?target_type=bicycle')
          .set('Authorization', `Bearer ${buyerToken}`),
        request(app)
          .get(`/api/v1/wishlist/bicycle/${trekBicycleId}`)
          .set('Authorization', `Bearer ${dealerToken}`),
      ]);
      expect(wishlistList.status).toBe(200);
      expect(wishlistList.body.data.some((item) => item.target_id === trekBicycleId)).toBe(true);
      expect(wishlistSellerCheck.status).toBe(200);
      expect(wishlistSellerCheck.body.data.total_wishlists).toBeGreaterThanOrEqual(1);
      expect(wishlistSellerCheck.body.data.wishlists.some((w) => w.user_name === buyerUser.full_name)).toBe(true);

      const delWish = await request(app)
        .delete(`/api/v1/wishlist/bicycle/${trekBicycleId}`)
        .set('Authorization', `Bearer ${buyerToken}`);
      expect(delWish.status).toBe(200);

      const viewsRes = await request(app)
        .get(`/api/v1/views/bicycle/${trekBicycleId}`)
        .set('Authorization', `Bearer ${dealerToken}`);
      expect(viewsRes.status).toBe(200);
      expect(viewsRes.body.data.meta.total_views).toBeGreaterThanOrEqual(1);

      const enqRes = await request(app)
        .post(`/api/v1/bicycles/${trekBicycleId}/enquire`)
        .set('Authorization', `Bearer ${buyerToken}`)
        .send({
          enquiry_type: 'call',
          message: 'Interested in this Trek Marlin 7 bicycle',
        });
      expect(enqRes.status).toBe(201);
      const createdLead = enqRes.body.data.lead || enqRes.body.data;
      expect(createdLead.target_type).toBe('bicycle');
      expect(createdLead.target_id).toBe(trekBicycleId);
      createdLeadIds.push(createdLead.id);

      const [sellerLeads, buyerLeads, targetLeads, summaryRes] = await Promise.all([
        request(app)
          .get('/api/v1/leads/seller?target_type=bicycle')
          .set('Authorization', `Bearer ${dealerToken}`),
        request(app)
          .get('/api/v1/leads/me?target_type=bicycle')
          .set('Authorization', `Bearer ${buyerToken}`),
        request(app)
          .get(`/api/v1/leads/bicycle/${trekBicycleId}`)
          .set('Authorization', `Bearer ${dealerToken}`),
        request(app)
          .get('/api/v1/leads/summary')
          .set('Authorization', `Bearer ${dealerToken}`),
      ]);

      expect(sellerLeads.status).toBe(200);
      expect(sellerLeads.body.data.leads.some((l) => l.id === createdLead.id)).toBe(true);
      expect(buyerLeads.status).toBe(200);
      expect(buyerLeads.body.data.leads.some((l) => l.id === createdLead.id)).toBe(true);
      expect(targetLeads.status).toBe(200);
      expect(targetLeads.body.data.leads.some((l) => l.id === createdLead.id)).toBe(true);
      expect(summaryRes.status).toBe(200);
      expect(summaryRes.body.data.summary.by_target.bicycle).toBeGreaterThanOrEqual(1);
    });

    it('Requirements strip model_id/year/vehicle_type_id for bicycles & trigger matching notifications', async () => {
      const reqRes = await request(app)
        .post('/api/v1/requirements')
        .set('Authorization', `Bearer ${buyerToken}`)
        .send({
          target_type: 'bicycle',
          brand_id: heroBrand.id,
          model_id: '00000000-0000-4000-8000-000000000001',
          vehicle_type_id: bicycleType.id,
          year: 2024,
          condition: 'used',
          min_price: 5000,
          max_price: 20000,
          purchase_plan_days: 30,
          description: 'Need used mountain bicycle',
        });

      expect(reqRes.status).toBe(201);
      const createdReq = reqRes.body.data;
      createdRequirementIds.push(createdReq.id);
      expect(createdReq.target_type).toBe('bicycle');
      expect(createdReq.brand_id).toBe(heroBrand.id);
      expect(createdReq.model_id).toBeNull();
      expect(createdReq.year).toBeNull();
      expect(createdReq.vehicle_type_id).toBeNull();

      const heroCreateRes = await request(app)
        .post('/api/v1/bicycles')
        .set('Authorization', `Bearer ${dealerToken}`)
        .send({
          brand_id: heroBrand.id,
          condition: 'used',
          title: `Hero Lectro Match ${suffix}`,
          description: 'Clean Hero used mountain bicycle with disc brakes',
          price: 12500,
          primary_image: CLOUDINARY_IMG,
          state_id: state.id,
          district_id: district.id,
          city_id: city.id,
        });
      expect(heroCreateRes.status).toBe(201);
      heroSearchBicycleId = heroCreateRes.body.data.bicycle.id;

      const matchRes = await request(app)
        .get(`/api/v1/requirements/${createdReq.id}/match-bicycles`)
        .set('Authorization', `Bearer ${buyerToken}`);
      expect(matchRes.status).toBe(200);
      expect(matchRes.body.data.bicycles.map((b) => b.id)).toContain(heroSearchBicycleId);

      const notif = await Notification.findOne({
        where: {
          user_id: buyerUser.id,
          target_type: 'bicycle',
          target_id: heroSearchBicycleId,
        },
      });
      expect(notif).not.toBeNull();
    });

    it('Global Search groups Hero motorcycles vs Hero bicycles cleanly & CarReport/Dashboard handle bicycles', async () => {
      const bikeCat = await Category.findOne({ where: { slug: 'bike' } });
      const motoType = await CarType.findOne({ where: { category_id: bikeCat.id, is_active: true } });
      const heroMotoModel =
        (await Model.findOne({ where: { brandId: heroBrand.id } })) ||
        (await Model.findOne());

      if (heroMotoModel && motoType) {
        const bikeRow = await Bike.create({
          user_id: dealerUser.id,
          brand_id: heroBrand.id,
          model_id: heroMotoModel.id,
          vehicle_type_id: motoType.id,
          title: `Hero Splendor Test ${suffix}`,
          year: 2023,
          fuel_type: 'Petrol',
          ownership: '1st Owner',
          km_driven: 4000,
          price: 78000,
          posted_by_type: 'dealer',
          status: 'active',
          slug: `hero-splendor-test-${suffix}`,
          state_id: state.id,
          district_id: district.id,
          city_id: city.id,
          approved_at: new Date(),
        });
        heroBikeId = bikeRow.id;
        await BikeImage.create({ bike_id: heroBikeId, image_url: CLOUDINARY_IMG, is_primary: true });
      }

      const [heroSearchRes, trekSearchRes, reportRes, dashRes] = await Promise.all([
        request(app).get('/api/v1/search?q=Hero&target_type=all&limit=50'),
        request(app).get('/api/v1/search?q=Trek&target_type=bicycle'),
        request(app)
          .post('/api/v1/car-reports')
          .set('Authorization', `Bearer ${buyerToken}`)
          .send({
            target_type: 'bicycle',
            target_id: trekBicycleId,
            reason: 'incorrect_info',
            description: 'Wheel size description mismatch',
          }),
        request(app)
          .get('/api/v1/users/me/dashboard?category=bicycles')
          .set('Authorization', `Bearer ${dealerToken}`),
      ]);

      expect(heroSearchRes.status).toBe(200);
      expect(heroSearchRes.body.data.by_category).toBeDefined();
      const groupedBicycles = heroSearchRes.body.data.by_category.bicycles.map((b) => b.id);
      const groupedBikes = heroSearchRes.body.data.by_category.bikes.map((b) => b.id);
      expect(groupedBicycles).toContain(heroSearchBicycleId);
      if (heroBikeId) {
        expect(groupedBikes).toContain(heroBikeId);
        expect(groupedBicycles).not.toContain(heroBikeId);
        expect(groupedBikes).not.toContain(heroSearchBicycleId);
      }

      expect(trekSearchRes.status).toBe(200);
      expect(trekSearchRes.body.data.bicycles.map((b) => b.id)).toContain(trekBicycleId);

      expect(reportRes.status).toBe(201);
      expect(reportRes.body.data.report.target_type).toBe('bicycle');
      expect(reportRes.body.data.report.target_id).toBe(trekBicycleId);
      createdReportIds.push(reportRes.body.data.report.id);

      expect(dashRes.status).toBe(200);
      expect(dashRes.body.data.category).toBe('bicycle');
      expect(dashRes.body.data.inventory).toBeDefined();
      expect(dashRes.body.data.inventory.active).toBeGreaterThanOrEqual(1);
      expect(dashRes.body.data.leads_received.total).toBeGreaterThanOrEqual(1);
    });
  });

  describe('4. Admin Category-Isolated & Overall Endpoints for Bicycles', () => {
    it('Admin bicycles CRUD, traffic, dealers, enquiries, requirements, moderation & reports isolate bicycles cleanly', async () => {
      // Admin CRUD on /admin/bicycles
      const [adminListRes, adminGetRes, adminPatchRes, adminPostRes] = await Promise.all([
        request(app)
          .get('/api/v1/admin/bicycles?limit=50')
          .set('Authorization', `Bearer ${adminToken}`),
        request(app)
          .get(`/api/v1/admin/bicycles/${trekBicycleId}`)
          .set('Authorization', `Bearer ${adminToken}`),
        request(app)
          .patch(`/api/v1/admin/bicycles/${trekBicycleId}`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ price: 41000 }),
        request(app)
          .post('/api/v1/admin/bicycles')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            brand_id: trekBrand.id,
            title: `Admin Trek Cycle ${suffix}`,
            description: 'Admin created bicycle listing',
            price: 39000,
            condition: 'new',
            primary_image: CLOUDINARY_IMG,
          }),
      ]);

      expect(adminListRes.status).toBe(200);
      expect(adminListRes.body.data.bicycles.some((b) => b.id === trekBicycleId)).toBe(true);
      expect(adminGetRes.status).toBe(200);
      expect(adminGetRes.body.data.bicycle.id).toBe(trekBicycleId);
      expect(adminPatchRes.status).toBe(200);
      expect(Number(adminPatchRes.body.data.bicycle.price)).toBe(41000);
      expect(adminPostRes.status).toBe(201);
      adminCreatedBicycleId = adminPostRes.body.data.bicycle.id;

      const adminDelRes = await request(app)
        .delete(`/api/v1/admin/bicycles/${adminCreatedBicycleId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(adminDelRes.status).toBe(200);

      // Put heroSearchBicycleId into pending moderation briefly to verify /listings/pending/bicycles + approve
      await Bicycle.update({ approved_at: null }, { where: { id: heroSearchBicycleId } });

      const [
        overallTrafficRes,
        bicycleTrafficRes,
        dealersFilterRes,
        dealerBicyclesRes,
        dealerAllListingsRes,
        enqBicyclesRes,
        reqBicyclesRes,
        pendingBicyclesRes,
        repBicyclesRes,
        repBicyclesUnreadRes,
      ] = await Promise.all([
        request(app).get('/api/v1/admin/traffic').set('Authorization', `Bearer ${adminToken}`),
        request(app).get('/api/v1/admin/traffic/bicycles').set('Authorization', `Bearer ${adminToken}`),
        request(app).get('/api/v1/admin/dealers?category=bicycles').set('Authorization', `Bearer ${adminToken}`),
        request(app).get(`/api/v1/admin/dealers/${dealerUser.id}/bicycles`).set('Authorization', `Bearer ${adminToken}`),
        request(app).get(`/api/v1/admin/dealers/${dealerUser.id}/listings?category=bicycles`).set('Authorization', `Bearer ${adminToken}`),
        request(app).get('/api/v1/admin/enquiries/bicycles').set('Authorization', `Bearer ${adminToken}`),
        request(app).get('/api/v1/admin/requirements/bicycles').set('Authorization', `Bearer ${adminToken}`),
        request(app).get('/api/v1/admin/listings/pending/bicycles').set('Authorization', `Bearer ${adminToken}`),
        request(app).get('/api/v1/admin/reports/bicycles').set('Authorization', `Bearer ${adminToken}`),
        request(app).get('/api/v1/admin/reports/bicycles/unread-count').set('Authorization', `Bearer ${adminToken}`),
      ]);

      expect(overallTrafficRes.status).toBe(200);
      expect(overallTrafficRes.body.data.bicycles).toBeDefined();
      expect(overallTrafficRes.body.data.by_category.bicycles).toBeDefined();

      expect(bicycleTrafficRes.status).toBe(200);
      expect(bicycleTrafficRes.body.data.category).toBe('bicycle');
      expect(bicycleTrafficRes.body.data.listings.active).toBeGreaterThanOrEqual(1);
      expect(bicycleTrafficRes.body.data.enquiries.total).toBeGreaterThanOrEqual(1);
      expect(bicycleTrafficRes.body.data.cars).toBeUndefined();

      expect(dealersFilterRes.status).toBe(200);
      const matchedDealer = dealersFilterRes.body.data.dealers.find((d) => d.id === dealerUser.id);
      expect(matchedDealer).toBeDefined();
      expect(matchedDealer.inventory_counts.category).toBe('bicycle');
      expect(matchedDealer.inventory_counts.count).toBeGreaterThanOrEqual(1);

      expect(dealerBicyclesRes.status).toBe(200);
      expect(dealerBicyclesRes.body.data.bicycles.some((b) => b.id === trekBicycleId)).toBe(true);
      expect(dealerAllListingsRes.status).toBe(200);
      expect(dealerAllListingsRes.body.data.bicycles.some((b) => b.id === trekBicycleId)).toBe(true);

      expect(enqBicyclesRes.status).toBe(200);
      expect(enqBicyclesRes.body.data.leads.some((l) => l.target_id === trekBicycleId)).toBe(true);

      expect(reqBicyclesRes.status).toBe(200);
      expect(reqBicyclesRes.body.data.requirements.some((r) => createdRequirementIds.includes(r.id))).toBe(true);

      expect(pendingBicyclesRes.status).toBe(200);
      expect(pendingBicyclesRes.body.data.listings.some((l) => l.id === heroSearchBicycleId)).toBe(true);

      const approveRes = await request(app)
        .patch(`/api/v1/admin/listings/${heroSearchBicycleId}/approve`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ target_type: 'bicycle' });
      expect(approveRes.status).toBe(200);

      expect(repBicyclesRes.status).toBe(200);
      expect(repBicyclesRes.body.data.reports.some((r) => r.target_id === trekBicycleId)).toBe(true);
      expect(repBicyclesUnreadRes.status).toBe(200);
      expect(repBicyclesUnreadRes.body.data.count).toBeGreaterThanOrEqual(1);
    });
  });
});

process.env.NODE_ENV = 'test';

const request = require('supertest');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const app = require('../src/app');
const {
  User,
  Category,
  CarType,
  SparePart,
  SparePartImage,
  Wishlist,
  Lead,
  View,
  Requirement,
  Notification,
  CarReport,
  ReportReason,
  State,
  District,
  City,
} = require('../src/models');

describe('Spare Parts End-to-End & Polymorphic Sync API', () => {
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const CLOUDINARY_IMG = 'https://res.cloudinary.com/demo/image/upload/v1/spare_part_test.jpg';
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

  let carsCategoryType;
  let bikesCategoryType;
  let scootyCategoryType;
  let commercialCategoryType;
  let motorcycleType;

  let carWheelPartId;
  let bikeAudioPartId;
  let createdReqId;
  let createdMatchPartId;
  let createdReportId;

  beforeAll(async () => {
    state = await State.findOne({ where: { name: 'Tamil Nadu' } });
    district = await District.findOne({ where: { state_id: state.id } });
    city = await City.findOne({ where: { district_id: district.id } });
    const passwordHash = await bcrypt.hash('TestPass@123', 10);

    adminUser = await User.create({
      full_name: `Admin SP ${suffix}`,
      phone: `9${Math.floor(100000000 + Math.random() * 899999999)}`.slice(0, 10),
      email: `admin_sp_${suffix}@example.com`,
      password_hash: passwordHash,
      role: 'admin',
      status: 'approved',
      is_verified: true,
      state_id: state.id,
      district_id: district.id,
      city_id: city.id,
    });

    dealerUser = await User.create({
      full_name: `Dealer SP ${suffix}`,
      phone: `8${Math.floor(100000000 + Math.random() * 899999999)}`.slice(0, 10),
      email: `dealer_sp_${suffix}@example.com`,
      password_hash: passwordHash,
      role: 'dealer',
      status: 'approved',
      is_verified: true,
      state_id: state.id,
      district_id: district.id,
      city_id: city.id,
    });

    buyerUser = await User.create({
      full_name: `Buyer SP ${suffix}`,
      phone: `7${Math.floor(100000000 + Math.random() * 899999999)}`.slice(0, 10),
      email: `buyer_sp_${suffix}@example.com`,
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

    const spareCat = await Category.findOne({ where: { slug: 'spare-parts' } });
    const bikeCat = await Category.findOne({ where: { slug: 'bike' } });

    carsCategoryType = await CarType.findOne({ where: { slug: 'cars', category_id: spareCat.id } });
    bikesCategoryType = await CarType.findOne({ where: { slug: 'bikes', category_id: spareCat.id } });
    scootyCategoryType = await CarType.findOne({ where: { slug: 'scooty', category_id: spareCat.id } });
    commercialCategoryType = await CarType.findOne({ where: { slug: 'commercial', category_id: spareCat.id } });
    motorcycleType = await CarType.findOne({ where: { slug: 'motorcycles', category_id: bikeCat.id } });

    const existingReason = await ReportReason.findOne({ where: { is_active: true } });
    if (!existingReason) {
      await ReportReason.create({ label: 'Incorrect Info', value: 'incorrect_info', is_active: true });
    }
  });

  afterAll(async () => {
    const partIds = [carWheelPartId, bikeAudioPartId, createdMatchPartId].filter(Boolean);
    if (partIds.length > 0) {
      await Notification.destroy({ where: { target_type: 'spare_part', target_id: partIds } });
      await Wishlist.destroy({ where: { target_type: 'spare_part', target_id: partIds } });
      await Lead.destroy({ where: { target_type: 'spare_part', target_id: partIds } });
      await View.destroy({ where: { target_type: 'spare_part', target_id: partIds } });
      if (createdReportId) {
        await CarReport.destroy({ where: { id: createdReportId } });
      }
      await SparePartImage.destroy({ where: { spare_part_id: partIds } });
      await SparePart.destroy({ where: { id: partIds }, force: true });
    }
    if (createdReqId) {
      await Notification.destroy({ where: { requirement_id: createdReqId } });
      await Requirement.destroy({ where: { id: createdReqId }, force: true });
    }
    if (adminUser) await User.destroy({ where: { id: adminUser.id }, force: true });
    if (dealerUser) await User.destroy({ where: { id: dealerUser.id }, force: true });
    if (buyerUser) await User.destroy({ where: { id: buyerUser.id }, force: true });
  });

  describe('1. Spare Parts Taxonomy & Filters', () => {
    it('GET /api/v1/types?category=spare-parts returns vehicle categories (Cars, Bikes, Scooty, Commercial) and /api/v1/spare-parts/types returns the 3 item part types', async () => {
      const [spCategoriesRes, spTypesRes, globalTypesRes, filtersRes] = await Promise.all([
        request(app).get('/api/v1/spare-parts/categories'),
        request(app).get('/api/v1/spare-parts/types'),
        request(app).get('/api/v1/types?category=spare-parts'),
        request(app).get('/api/v1/spare-parts/filters'),
      ]);

      expect(globalTypesRes.status).toBe(200);
      expect(globalTypesRes.body.data.map((t) => t.slug)).toEqual(
        expect.arrayContaining(['cars', 'bikes', 'scooty', 'commercial'])
      );

      expect(spCategoriesRes.status).toBe(200);
      expect(spCategoriesRes.body.data.map((t) => t.slug)).toEqual(
        expect.arrayContaining(['cars', 'bikes', 'scooty', 'commercial'])
      );

      expect(spTypesRes.status).toBe(200);
      const partSlugs = spTypesRes.body.data.map((t) => t.slug);
      expect(partSlugs).toEqual(['wheels-and-tyres', 'audio-and-other-accessories', 'other-spare-parts']);

      expect(filtersRes.status).toBe(200);
      expect(filtersRes.body.data.categories.map((c) => c.slug)).toEqual(
        expect.arrayContaining(['cars', 'bikes', 'scooty', 'commercial'])
      );
      expect(filtersRes.body.data.types.map((t) => t.slug)).toEqual([
        'wheels-and-tyres',
        'audio-and-other-accessories',
        'other-spare-parts',
      ]);
      expect(filtersRes.body.data.vehicle_categories.map((c) => c.value)).toEqual(
        expect.arrayContaining(['all', 'car', 'bike', 'scooty', 'commercial'])
      );
      expect(filtersRes.body.data.conditions.map((c) => c.value)).toEqual(['new', 'used']);
    });
  });

  describe('2. Spare Parts CRUD, Filtering & Route Isolation', () => {
    it('POST /api/v1/spare-parts rejects non-spare-part vehicle_type_id and creates valid spare parts', async () => {
      const badRes = await request(app)
        .post('/api/v1/spare-parts')
        .set('Authorization', `Bearer ${dealerToken}`)
        .send({
          part_type: 'wheels-and-tyres',
          vehicle_type_id: motorcycleType.id,
          title: 'Invalid Type Test',
          price: 4500,
          primary_image: CLOUDINARY_IMG,
        });
      expect(badRes.status).toBe(400);

      const resCarWheel = await request(app)
        .post('/api/v1/spare-parts')
        .set('Authorization', `Bearer ${dealerToken}`)
        .send({
          part_type: 'wheels-and-tyres',
          vehicle_type_id: carsCategoryType.id,
          brand_name: 'Michelin',
          condition: 'used',
          title: `Michelin 15-inch Car Alloy Tyres Set ${suffix}`,
          description: 'Used 15-inch car tyres in excellent tread condition, MRF/Michelin spec',
          price: 18500,
          price_negotiable: true,
          state_id: state.id,
          district_id: district.id,
          city_id: city.id,
          primary_image: CLOUDINARY_IMG,
        });

      expect(resCarWheel.status).toBe(201);
      expect(resCarWheel.body.data.spare_part.part_type).toBe('wheels-and-tyres');
      expect(resCarWheel.body.data.spare_part.vehicle_type_id).toBe(carsCategoryType.id);
      expect(resCarWheel.body.data.spare_part.vehicle_category).toBe('car');
      expect(resCarWheel.body.data.spare_part.condition).toBe('used');
      expect(resCarWheel.body.data.spare_part.brand_name).toBe('Michelin');
      carWheelPartId = resCarWheel.body.data.spare_part.id;

      const resBikeAudio = await request(app)
        .post('/api/v1/spare-parts')
        .set('Authorization', `Bearer ${dealerToken}`)
        .send({
          type: 'audio-and-other-accessories',
          vehicle_category: 'bike',
          brand_name: 'Sony',
          condition: 'new',
          title: `Sony Waterproof Bike Bluetooth Speaker ${suffix}`,
          description: 'New helmet and handlebar audio kit',
          price: 3200,
          primary_image: CLOUDINARY_IMG,
          video_url: 'https://res.cloudinary.com/demo/video/upload/v1/spare_part_demo.mp4',
          audio_url: 'https://res.cloudinary.com/demo/video/upload/v1/spare_part_sound.mp3',
        });

      expect(resBikeAudio.status).toBe(201);
      expect(resBikeAudio.body.data.spare_part.part_type).toBe('audio-and-other-accessories');
      expect(resBikeAudio.body.data.spare_part.vehicle_type_id).toBe(bikesCategoryType.id);
      expect(resBikeAudio.body.data.spare_part.vehicle_category).toBe('bike');
      expect(resBikeAudio.body.data.spare_part.condition).toBe('new');
      expect(resBikeAudio.body.data.spare_part.video_url).toBe('https://res.cloudinary.com/demo/video/upload/v1/spare_part_demo.mp4');
      expect(resBikeAudio.body.data.spare_part.audio_url).toBe('https://res.cloudinary.com/demo/video/upload/v1/spare_part_sound.mp3');
      bikeAudioPartId = resBikeAudio.body.data.spare_part.id;
    });

    it('POST/DELETE video & audio sub-resources and PATCH remove_video/remove_audio work on spare parts', async () => {
      const vidUploadRes = await request(app)
        .post(`/api/v1/spare-parts/${carWheelPartId}/video`)
        .set('Authorization', `Bearer ${dealerToken}`)
        .attach('video', Buffer.from('fake-mp4-stream'), 'tyre-walkaround.mp4');
      expect(vidUploadRes.status).toBe(200);
      expect(vidUploadRes.body.data.video_url).toMatch(/^https:\/\/res\.cloudinary\.com\/.*\/autodeal4u\/spare-parts\//);

      const audUploadRes = await request(app)
        .post(`/api/v1/spare-parts/${carWheelPartId}/audio`)
        .set('Authorization', `Bearer ${dealerToken}`)
        .attach('audio', Buffer.from('fake-mp3-stream'), 'exhaust-note.mp3');
      expect(audUploadRes.status).toBe(200);
      expect(audUploadRes.body.data.audio_url).toMatch(/^https:\/\/res\.cloudinary\.com\/.*\/autodeal4u\/spare-parts\//);

      const detailRes = await request(app).get(`/api/v1/spare-parts/${carWheelPartId}`);
      expect(detailRes.status).toBe(200);
      expect(detailRes.body.data.spare_part.video_url).toBe(vidUploadRes.body.data.video_url);
      expect(detailRes.body.data.spare_part.audio_url).toBe(audUploadRes.body.data.audio_url);

      const delVidRes = await request(app)
        .delete(`/api/v1/spare-parts/${carWheelPartId}/video`)
        .set('Authorization', `Bearer ${dealerToken}`);
      expect(delVidRes.status).toBe(200);
      expect(delVidRes.body.data.video_url).toBeNull();

      const removeAudioPatchRes = await request(app)
        .patch(`/api/v1/spare-parts/${carWheelPartId}`)
        .set('Authorization', `Bearer ${dealerToken}`)
        .send({ remove_audio: true });
      expect(removeAudioPatchRes.status).toBe(200);
      expect(removeAudioPatchRes.body.data.spare_part.audio_url).toBeNull();
    });

    it('GET /api/v1/spare-parts filters by part_type, vehicle_type_id, vehicle_category, condition, brand_name, price & search; cars/bikes/commercial exclude spare parts', async () => {
      const [
        typeRes,
        vtypeRes,
        vcatCarRes,
        condUsedRes,
        brandRes,
        carsRes,
        bikesRes,
        commRes,
        meRes,
        dealerSpRes,
      ] = await Promise.all([
        request(app).get('/api/v1/spare-parts?part_type=wheels-and-tyres'),
        request(app).get(`/api/v1/spare-parts?vehicle_type_id=${carsCategoryType.id}`),
        request(app).get('/api/v1/spare-parts?vehicle_category=car'),
        request(app).get('/api/v1/spare-parts?condition=used'),
        request(app).get('/api/v1/spare-parts?brand_name=Sony'),
        request(app).get('/api/v1/cars?limit=100'),
        request(app).get('/api/v1/bikes?limit=100'),
        request(app).get('/api/v1/commercial?limit=100'),
        request(app).get('/api/v1/spare-parts/me').set('Authorization', `Bearer ${dealerToken}`),
        request(app).get(`/api/v1/dealers/${dealerUser.id}/spare-parts`),
      ]);

      expect(typeRes.status).toBe(200);
      expect(typeRes.body.data.spare_parts.map((p) => p.id)).toContain(carWheelPartId);
      expect(typeRes.body.data.spare_parts.map((p) => p.id)).not.toContain(bikeAudioPartId);

      expect(vtypeRes.status).toBe(200);
      expect(vtypeRes.body.data.spare_parts.map((p) => p.id)).toContain(carWheelPartId);
      expect(vtypeRes.body.data.spare_parts.map((p) => p.id)).not.toContain(bikeAudioPartId);

      expect(vcatCarRes.status).toBe(200);
      expect(vcatCarRes.body.data.spare_parts.map((p) => p.id)).toContain(carWheelPartId);
      expect(vcatCarRes.body.data.spare_parts.map((p) => p.id)).not.toContain(bikeAudioPartId);

      expect(condUsedRes.status).toBe(200);
      expect(condUsedRes.body.data.spare_parts.map((p) => p.id)).toContain(carWheelPartId);
      expect(condUsedRes.body.data.spare_parts.map((p) => p.id)).not.toContain(bikeAudioPartId);

      expect(brandRes.status).toBe(200);
      expect(brandRes.body.data.spare_parts.map((p) => p.id)).toContain(bikeAudioPartId);
      expect(brandRes.body.data.spare_parts.map((p) => p.id)).not.toContain(carWheelPartId);

      expect(carsRes.body.data.cars.map((c) => c.id)).not.toContain(carWheelPartId);
      expect(bikesRes.body.data.bikes.map((b) => b.id)).not.toContain(carWheelPartId);
      expect(bikesRes.body.data.bikes.map((b) => b.id)).not.toContain(bikeAudioPartId);
      expect(commRes.body.data.vehicles.map((v) => v.id)).not.toContain(carWheelPartId);

      expect(meRes.status).toBe(200);
      expect(meRes.body.data.spare_parts.map((p) => p.id)).toEqual(
        expect.arrayContaining([carWheelPartId, bikeAudioPartId])
      );

      expect(dealerSpRes.status).toBe(200);
      expect(dealerSpRes.body.data.spare_parts.map((p) => p.id)).toEqual(
        expect.arrayContaining([carWheelPartId, bikeAudioPartId])
      );
    });
  });

  describe('3. Polymorphic Sync (Wishlist, Views, Leads, Requirements, Reports, Search, Dashboard, Admin)', () => {
    it('Wishlist, Views, and Leads work seamlessly for target_type = spare_part', async () => {
      const toggleRes = await request(app)
        .post('/api/v1/wishlist/toggle')
        .set('Authorization', `Bearer ${buyerToken}`)
        .send({ target_id: carWheelPartId, target_type: 'spare_part' });
      expect(toggleRes.status).toBe(200);
      expect(toggleRes.body.is_wishlisted).toBe(true);

      const getWishRes = await request(app)
        .get('/api/v1/wishlist?target_type=spare_part')
        .set('Authorization', `Bearer ${buyerToken}`);
      expect(getWishRes.status).toBe(200);
      expect(getWishRes.body.data.map((w) => w.target_id)).toContain(carWheelPartId);

      const viewRes = await request(app)
        .post(`/api/v1/spare-parts/${carWheelPartId}/view`)
        .set('Authorization', `Bearer ${buyerToken}`);
      expect(viewRes.status).toBe(200);
      expect(viewRes.body.data.views_count).toBeGreaterThanOrEqual(1);

      const sellerViewsRes = await request(app)
        .get(`/api/v1/views/spare-part/${carWheelPartId}`)
        .set('Authorization', `Bearer ${dealerToken}`);
      expect(sellerViewsRes.status).toBe(200);
      expect(sellerViewsRes.body.data.spare_part_info.id).toBe(carWheelPartId);

      const enqRes = await request(app)
        .post(`/api/v1/spare-parts/${carWheelPartId}/enquire`)
        .set('Authorization', `Bearer ${buyerToken}`)
        .send({ source: 'whatsapp', message: 'Are the 15-inch tyres still available?' });
      expect(enqRes.status).toBe(201);
      expect(enqRes.body.data.target_type).toBe('spare_part');

      const [sellerLeadsRes, buyerLeadsRes, leadSummaryRes, spLeadsDrillRes] = await Promise.all([
        request(app).get('/api/v1/leads/seller?target_type=spare_part').set('Authorization', `Bearer ${dealerToken}`),
        request(app).get('/api/v1/leads/me?target_type=spare_part').set('Authorization', `Bearer ${buyerToken}`),
        request(app).get('/api/v1/leads/summary?target_type=spare_part').set('Authorization', `Bearer ${dealerToken}`),
        request(app).get(`/api/v1/leads/spare-part/${carWheelPartId}`).set('Authorization', `Bearer ${dealerToken}`),
      ]);
      expect(sellerLeadsRes.status).toBe(200);
      expect(sellerLeadsRes.body.data.leads.some((l) => l.target_id === carWheelPartId)).toBe(true);
      expect(buyerLeadsRes.status).toBe(200);
      expect(buyerLeadsRes.body.data.leads.some((l) => l.target_id === carWheelPartId)).toBe(true);
      expect(leadSummaryRes.status).toBe(200);
      expect(leadSummaryRes.body.data.summary.by_target.spare_part).toBeGreaterThanOrEqual(1);
      expect(spLeadsDrillRes.status).toBe(200);
      expect(spLeadsDrillRes.body.data.target_type).toBe('spare_part');
    });

    it('Requirements without brand_id support brand_name, match existing spare parts, and trigger notifications for new matching listings', async () => {
      const reqCreateRes = await request(app)
        .post('/api/v1/requirements')
        .set('Authorization', `Bearer ${buyerToken}`)
        .send({
          target_type: 'spare_part',
          part_type: 'wheels-and-tyres',
          vehicle_type_id: carsCategoryType.id,
          vehicle_category: 'car',
          brand_name: 'Michelin',
          max_price: 25000,
          purchase_plan_days: 30,
          description: 'Need used 15-inch tyres',
        });

      expect(reqCreateRes.status).toBe(201);
      expect(reqCreateRes.body.data.target_type).toBe('spare_part');
      expect(reqCreateRes.body.data.brand_id).toBeNull();
      expect(reqCreateRes.body.data.brand_name).toBe('Michelin');
      expect(reqCreateRes.body.data.part_type).toBe('wheels-and-tyres');
      expect(reqCreateRes.body.data.vehicle_type_id).toBe(carsCategoryType.id);
      createdReqId = reqCreateRes.body.data.id;

      const matchRes = await request(app)
        .get(`/api/v1/requirements/${createdReqId}/match-spare-parts`)
        .set('Authorization', `Bearer ${buyerToken}`);
      expect(matchRes.status).toBe(200);
      expect(matchRes.body.data.spare_parts.map((p) => p.id)).toContain(carWheelPartId);

      // Update requirement brand_name to MRF and verify update + notification matching
      const reqUpdateRes = await request(app)
        .put(`/api/v1/requirements/${createdReqId}`)
        .set('Authorization', `Bearer ${buyerToken}`)
        .send({
          brand_name: 'MRF',
        });
      expect(reqUpdateRes.status).toBe(200);
      expect(reqUpdateRes.body.data.brand_name).toBe('MRF');

      // Post a new matching spare part to trigger synchronous notification matching
      const newMatchRes = await request(app)
        .post('/api/v1/spare-parts')
        .set('Authorization', `Bearer ${dealerToken}`)
        .send({
          part_type: 'wheels-and-tyres',
          vehicle_type_id: carsCategoryType.id,
          vehicle_category: 'car',
          brand_name: 'MRF',
          condition: 'used',
          title: `MRF Used 15-inch Tyres Pair ${suffix}`,
          description: 'Clean 15-inch tyres for hatchback/sedan',
          price: 9500,
          primary_image: CLOUDINARY_IMG,
        });
      expect(newMatchRes.status).toBe(201);
      createdMatchPartId = newMatchRes.body.data.spare_part.id;

      const notif = await Notification.findOne({
        where: { user_id: buyerUser.id, requirement_id: createdReqId, target_type: 'spare_part', target_id: createdMatchPartId },
      });
      expect(notif).not.toBeNull();
    });

    it('Global search, Dashboard, Reports, and Admin spare-parts endpoints all work and stay isolated', async () => {
      const reason = await ReportReason.findOne({ where: { is_active: true } });
      const repRes = await request(app)
        .post('/api/v1/car-reports')
        .set('Authorization', `Bearer ${buyerToken}`)
        .send({
          target_type: 'spare_part',
          target_id: carWheelPartId,
          reason: reason.value,
          description: 'Test spare part report',
        });
      expect(repRes.status).toBe(201);
      createdReportId = repRes.body.data.report.id;

      const [searchRes, dashRes, adminListRes, adminTrafficRes, adminDealersRes, adminPendingRes, adminReportsRes] = await Promise.all([
        request(app).get(`/api/v1/search?target_type=spare_part&q=Michelin`),
        request(app).get('/api/v1/users/me/dashboard?category=spare-parts').set('Authorization', `Bearer ${dealerToken}`),
        request(app).get('/api/v1/admin/spare-parts').set('Authorization', `Bearer ${adminToken}`),
        request(app).get('/api/v1/admin/traffic/spare-parts').set('Authorization', `Bearer ${adminToken}`),
        request(app).get('/api/v1/admin/dealers?category=spare-parts').set('Authorization', `Bearer ${adminToken}`),
        request(app).get('/api/v1/admin/listings/pending/spare-parts').set('Authorization', `Bearer ${adminToken}`),
        request(app).get('/api/v1/admin/reports/spare-parts').set('Authorization', `Bearer ${adminToken}`),
      ]);

      expect(searchRes.status).toBe(200);
      expect(searchRes.body.data.spare_parts.map((p) => p.id)).toContain(carWheelPartId);

      expect(dashRes.status).toBe(200);
      expect(dashRes.body.data.category).toBe('spare_part');
      expect(dashRes.body.data.inventory.active).toBeGreaterThanOrEqual(2);
      expect(dashRes.body.data.leads_received.total).toBeGreaterThanOrEqual(1);

      expect(adminListRes.status).toBe(200);
      expect(adminListRes.body.data.spare_parts.map((p) => p.id)).toContain(carWheelPartId);

      expect(adminTrafficRes.status).toBe(200);
      expect(adminTrafficRes.body.data.category).toBe('spare_part');
      expect(adminTrafficRes.body.data.listings.active).toBeGreaterThanOrEqual(2);

      expect(adminDealersRes.status).toBe(200);
      expect(adminDealersRes.body.data.dealers.some((d) => d.id === dealerUser.id)).toBe(true);

      expect(adminPendingRes.status).toBe(200);
      expect(adminPendingRes.body.data.listings.some((l) => l.target_id === carWheelPartId)).toBe(true);

      expect(adminReportsRes.status).toBe(200);
      expect(adminReportsRes.body.data.reports.some((r) => r.target_id === carWheelPartId)).toBe(true);
    });
  });
});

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
  Bicycle,
  BicycleImage,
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

describe('Bicycles Phase 1 & Phase 2 API (Taxonomy, Brands, CRUD & Media)', () => {
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const CLOUDINARY_IMG = 'https://res.cloudinary.com/demo/image/upload/v1/bicycle_test.jpg';
  const CLOUDINARY_IMG_2 = 'https://res.cloudinary.com/demo/image/upload/v1/bicycle_test_2.jpg';
  const jwtSecret = process.env.JWT_SECRET || 'test-jwt-secret-key-32-chars-min!!';

  let dealerUser;
  let buyerUser;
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

  beforeAll(async () => {
    state = await State.findOne({ where: { name: 'Tamil Nadu' } });
    district = await District.findOne({ where: { state_id: state.id } });
    city = await City.findOne({ where: { district_id: district.id } });
    const passwordHash = await bcrypt.hash('TestPass@123', 10);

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
    const ids = [trekBicycleId, heroBicycleId].filter(Boolean);
    if (ids.length > 0) {
      await View.destroy({ where: { target_type: 'bicycle', target_id: ids } });
      await BicycleImage.destroy({ where: { bicycle_id: ids } });
      await Bicycle.destroy({ where: { id: ids }, force: true });
    }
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
      const trekCountEntry = brandsCountRes.body.data.find((b) => b.id === trekBrand.id);
      const heroCountEntry = brandsCountRes.body.data.find((b) => b.id === heroBrand.id);
      expect(trekCountEntry.bicycle_count).toBeGreaterThanOrEqual(1);
      expect(heroCountEntry.bicycle_count).toBeGreaterThanOrEqual(1);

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
});

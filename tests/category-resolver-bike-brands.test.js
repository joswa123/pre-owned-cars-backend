process.env.NODE_ENV = 'test';

const request = require('supertest');
const app = require('../src/app');
const {
  getCategorySlugCandidates,
  findCategoryBySlug,
} = require('../src/utils/categoryResolver');
const { getScooterTypeIds } = require('../src/utils/adminCategoryHelper');

describe('Bike & Scooter Brands Resolution Across Category Slug Aliases', () => {
  it('categoryResolver maps singular/plural & alternate category slugs cleanly', () => {
    expect(getCategorySlugCandidates('bike')).toEqual(
      expect.arrayContaining(['bike', 'bikes', 'two-wheeler', 'two-wheelers'])
    );
    expect(getCategorySlugCandidates('scooty')).toEqual(
      expect.arrayContaining(['scooty', 'scooter', 'scooters'])
    );
    expect(getCategorySlugCandidates('car')).toEqual(
      expect.arrayContaining(['car', 'cars'])
    );
    expect(getCategorySlugCandidates('spare-parts')).toEqual(
      expect.arrayContaining(['spare-parts', 'spare-part', 'spare_parts'])
    );
    expect(getCategorySlugCandidates('bicycles')).toEqual(
      expect.arrayContaining(['bicycles', 'bicycle', 'cycles'])
    );
  });

  it('findCategoryBySlug & getScooterTypeIds resolve both canonical and plural/alternate aliases', async () => {
    const [bikeCatA, bikeCatB, scootyCatA, scootyCatB, carCatA, carCatB, scootyIds] = await Promise.all([
      findCategoryBySlug('bike', { attributes: ['id', 'slug'] }),
      findCategoryBySlug('bikes', { attributes: ['id', 'slug'] }),
      findCategoryBySlug('scooty', { attributes: ['id', 'slug'] }),
      findCategoryBySlug('scooter', { attributes: ['id', 'slug'] }),
      findCategoryBySlug('car', { attributes: ['id', 'slug'] }),
      findCategoryBySlug('cars', { attributes: ['id', 'slug'] }),
      getScooterTypeIds(),
    ]);

    expect(bikeCatA).not.toBeNull();
    expect(bikeCatB).not.toBeNull();
    expect(bikeCatA.id).toBe(bikeCatB.id);

    expect(scootyCatA).not.toBeNull();
    expect(scootyCatB).not.toBeNull();
    expect(scootyCatA.id).toBe(scootyCatB.id);

    expect(carCatA).not.toBeNull();
    expect(carCatB).not.toBeNull();
    expect(carCatA.id).toBe(carCatB.id);

    expect(Array.isArray(scootyIds)).toBe(true);
    expect(scootyIds.length).toBeGreaterThanOrEqual(3);
  });

  it('GET /api/v1/bikes/brands, /bikes/types, /scooters/brands & /types?category=... return populated arrays', async () => {
    const [bikeBrandsRes, bikeTypesRes, scooterBrandsRes, typesBikeAliasRes, typesScooterAliasRes] = await Promise.all([
      request(app).get('/api/v1/bikes/brands'),
      request(app).get('/api/v1/bikes/types'),
      request(app).get('/api/v1/scooters/brands'),
      request(app).get('/api/v1/types?category=bikes'),
      request(app).get('/api/v1/types?category=scooter'),
    ]);

    expect(bikeBrandsRes.status).toBe(200);
    expect(Array.isArray(bikeBrandsRes.body.data)).toBe(true);
    expect(bikeBrandsRes.body.data.length).toBeGreaterThan(20);
    expect(bikeBrandsRes.body.data.map((b) => b.name)).toEqual(
      expect.arrayContaining(['Royal Enfield', 'Bajaj', 'Yamaha', 'TVS', 'Honda'])
    );

    expect(bikeTypesRes.status).toBe(200);
    expect(bikeTypesRes.body.data.length).toBeGreaterThanOrEqual(3);

    expect(scooterBrandsRes.status).toBe(200);
    expect(scooterBrandsRes.body.data.length).toBeGreaterThanOrEqual(40);

    expect(typesBikeAliasRes.status).toBe(200);
    expect(typesBikeAliasRes.body.data.length).toBeGreaterThanOrEqual(3);

    expect(typesScooterAliasRes.status).toBe(200);
    expect(typesScooterAliasRes.body.data.length).toBeGreaterThanOrEqual(3);
  });
});

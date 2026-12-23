process.env.NODE_ENV = 'test';

const request = require('supertest');
const bcrypt = require('bcryptjs');
const app = require('../src/app');
const { clearCache } = require('../src/middlewares/cacheMiddleware');
const {
  User,
  DealerProfile,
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
  SparePart,
  SparePartImage,
  Bicycle,
  BicycleImage,
  State,
  District,
  City,
} = require('../src/models');

describe('Location & Category-Wise Dealers Discovery API', () => {
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  const CLOUDINARY_IMG = 'https://res.cloudinary.com/demo/image/upload/v1/loc_dealer_test.jpg';

  let state;
  let district;
  let city;

  let dealerA; // Car + Commercial + Bicycle
  let dealerB; // Bike + Scooter + SparePart
  let dealerC; // Sold Car only (must not appear for category=cars)

  let carRecord;
  let commRecord;
  let bicycleRecord;
  let bikeRecord;
  let scooterRecord;
  let sparePartRecord;
  let soldCarRecord;

  beforeAll(async () => {
    await clearCache('/api/v1/locations/dealers');

    state = await State.findOne({ where: { name: 'Tamil Nadu' } });
    district = await District.findOne({ where: { state_id: state.id } });
    city = await City.findOne({ where: { district_id: district.id } });
    const passwordHash = await bcrypt.hash('TestPass@123', 10);

    dealerA = await User.create({
      full_name: `Alpha Auto Hub ${suffix}`,
      phone: `8${Math.floor(100000000 + Math.random() * 899999999)}`.slice(0, 10),
      email: `dealer_a_${suffix}@example.com`,
      password_hash: passwordHash,
      role: 'dealer',
      status: 'approved',
      is_verified: true,
      state_id: state.id,
      district_id: district.id,
      city_id: city.id,
    });
    await DealerProfile.create({
      user_id: dealerA.id,
      company_name: `Alpha Motors ${suffix}`,
      door_no: '12A',
      building_name: 'Alpha Arcade',
      street_name: 'Anna Salai',
      pincode: '600002',
    });

    dealerB = await User.create({
      full_name: `Beta TwoWheelers ${suffix}`,
      phone: `7${Math.floor(100000000 + Math.random() * 899999999)}`.slice(0, 10),
      email: `dealer_b_${suffix}@example.com`,
      password_hash: passwordHash,
      role: 'dealer',
      status: 'approved',
      is_verified: true,
      state_id: state.id,
      district_id: district.id,
      city_id: city.id,
    });
    await DealerProfile.create({
      user_id: dealerB.id,
      company_name: `Beta Scoots ${suffix}`,
      door_no: '45B',
      building_name: 'Beta Plaza',
      street_name: 'Mount Road',
      pincode: '600002',
    });

    dealerC = await User.create({
      full_name: `Gamma Sold Motors ${suffix}`,
      phone: `6${Math.floor(100000000 + Math.random() * 899999999)}`.slice(0, 10),
      email: `dealer_c_${suffix}@example.com`,
      password_hash: passwordHash,
      role: 'dealer',
      status: 'approved',
      is_verified: true,
      state_id: state.id,
      district_id: district.id,
      city_id: city.id,
    });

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
    const spareCat = await Category.findOne({ where: { slug: 'spare-parts' } });
    const spareType = await CarType.findOne({ where: { category_id: spareCat.id, is_active: true } });
    const bicycleCat = await Category.findOne({ where: { slug: 'bicycles' } });
    const bicycleType = await CarType.findOne({ where: { category_id: bicycleCat.id, is_active: true } });
    const trekBrand = await Brand.findOne({ where: { name: 'Trek' } });
    const yamahaBrand = await Brand.findOne({ where: { name: 'Yamaha' } });
    const r15Model = await Model.findOne({ where: { brandId: yamahaBrand.id, name: 'R15 V4' } });
    const fascinoModel = await Model.findOne({ where: { brandId: yamahaBrand.id, name: 'Fascino 125' } });

    carRecord = await Car.create({
      user_id: dealerA.id,
      brand_id: carBrand.id,
      model_id: carModel.id,
      variant_id: carVariant.id,
      year: 2022,
      price: 550000,
      km_driven: 12000,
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

    commRecord = await CommercialVehicle.create({
      user_id: dealerA.id,
      brand_id: carBrand.id,
      vehicle_type_id: commType.id,
      model_name: `Pickup ${suffix}`,
      title: `Pickup ${suffix}`,
      year: 2021,
      price: 890000,
      km_driven: 25000,
      fuel_type: 'Diesel',
      ownership: '1st Owner',
      posted_by_type: 'dealer',
      status: 'active',
      slug: `pickup-${suffix}`,
      state_id: state.id,
      district_id: district.id,
      city_id: city.id,
    });
    await CommercialVehicleImage.create({ commercial_vehicle_id: commRecord.id, image_url: CLOUDINARY_IMG, is_primary: true });

    bicycleRecord = await Bicycle.create({
      user_id: dealerA.id,
      brand_id: trekBrand.id,
      vehicle_type_id: bicycleType.id,
      condition: 'used',
      title: `Trek FX Dealer ${suffix}`,
      description: 'Clean road hybrid bicycle',
      price: 35000,
      posted_by_type: 'dealer',
      status: 'active',
      slug: `trek-fx-dealer-${suffix}`,
      state_id: state.id,
      district_id: district.id,
      city_id: city.id,
    });
    await BicycleImage.create({ bicycle_id: bicycleRecord.id, image_url: CLOUDINARY_IMG, is_primary: true });

    bikeRecord = await Bike.create({
      user_id: dealerB.id,
      brand_id: yamahaBrand.id,
      model_id: r15Model.id,
      vehicle_type_id: motoType.id,
      title: `Dealer R15 ${suffix}`,
      year: 2023,
      fuel_type: 'Petrol',
      ownership: '1st Owner',
      km_driven: 4500,
      price: 165000,
      posted_by_type: 'dealer',
      status: 'active',
      slug: `dealer-r15-${suffix}`,
      state_id: state.id,
      district_id: district.id,
      city_id: city.id,
    });
    await BikeImage.create({ bike_id: bikeRecord.id, image_url: CLOUDINARY_IMG, is_primary: true });

    scooterRecord = await Bike.create({
      user_id: dealerB.id,
      brand_id: yamahaBrand.id,
      model_id: fascinoModel.id,
      vehicle_type_id: scooterType.id,
      title: `Dealer Fascino ${suffix}`,
      year: 2024,
      fuel_type: 'Petrol',
      ownership: '1st Owner',
      km_driven: 2200,
      price: 82000,
      posted_by_type: 'dealer',
      status: 'active',
      slug: `dealer-fascino-${suffix}`,
      state_id: state.id,
      district_id: district.id,
      city_id: city.id,
    });
    await BikeImage.create({ bike_id: scooterRecord.id, image_url: CLOUDINARY_IMG, is_primary: true });

    sparePartRecord = await SparePart.create({
      user_id: dealerB.id,
      vehicle_type_id: spareType.id,
      part_type: 'wheels-and-tyres',
      vehicle_category: 'bike',
      brand_name: 'MRF',
      condition: 'new',
      title: `MRF Tyre Dealer ${suffix}`,
      description: 'Tubeless bike rear tyre',
      price: 2800,
      posted_by_type: 'dealer',
      status: 'active',
      slug: `mrf-tyre-dealer-${suffix}`,
      state_id: state.id,
      district_id: district.id,
      city_id: city.id,
    });
    await SparePartImage.create({ spare_part_id: sparePartRecord.id, image_url: CLOUDINARY_IMG, is_primary: true });

    soldCarRecord = await Car.create({
      user_id: dealerC.id,
      brand_id: carBrand.id,
      model_id: carModel.id,
      variant_id: carVariant.id,
      year: 2019,
      price: 420000,
      km_driven: 40000,
      fuel_type: 'Petrol',
      transmission: 'Manual',
      ownership: '2nd Owner',
      body_type: 'Hatchback',
      posted_by_type: 'dealer',
      status: 'sold',
      state_id: state.id,
      district_id: district.id,
      city_id: city.id,
    });
  });

  afterAll(async () => {
    if (carRecord) await CarImage.destroy({ where: { car_id: carRecord.id } });
    if (carRecord) await Car.destroy({ where: { id: carRecord.id }, force: true });
    if (soldCarRecord) await Car.destroy({ where: { id: soldCarRecord.id }, force: true });
    if (commRecord) await CommercialVehicleImage.destroy({ where: { commercial_vehicle_id: commRecord.id } });
    if (commRecord) await CommercialVehicle.destroy({ where: { id: commRecord.id }, force: true });
    if (bicycleRecord) await BicycleImage.destroy({ where: { bicycle_id: bicycleRecord.id } });
    if (bicycleRecord) await Bicycle.destroy({ where: { id: bicycleRecord.id }, force: true });
    if (bikeRecord) await BikeImage.destroy({ where: { bike_id: bikeRecord.id } });
    if (scooterRecord) await BikeImage.destroy({ where: { bike_id: scooterRecord.id } });
    const bikeIds = [bikeRecord?.id, scooterRecord?.id].filter(Boolean);
    if (bikeIds.length > 0) await Bike.destroy({ where: { id: bikeIds }, force: true });
    if (sparePartRecord) await SparePartImage.destroy({ where: { spare_part_id: sparePartRecord.id } });
    if (sparePartRecord) await SparePart.destroy({ where: { id: sparePartRecord.id }, force: true });

    const dealerIds = [dealerA?.id, dealerB?.id, dealerC?.id].filter(Boolean);
    if (dealerIds.length > 0) {
      await DealerProfile.destroy({ where: { user_id: dealerIds } });
      await User.destroy({ where: { id: dealerIds }, force: true });
    }
    await clearCache('/api/v1/locations/dealers');
  });

  it('GET /api/v1/locations/dealers supports ?category= and multi-category comma filters cleanly', async () => {
    const baseQuery = `city_id=${city.id}&limit=100`;

    const [
      allRes,
      carsRes,
      commRes,
      bikesRes,
      scootersRes,
      spareRes,
      bicyclesRes,
      multiRes,
      invalidRes,
    ] = await Promise.all([
      request(app).get(`/api/v1/locations/dealers?${baseQuery}`),
      request(app).get(`/api/v1/locations/dealers?${baseQuery}&category=cars`),
      request(app).get(`/api/v1/locations/dealers?${baseQuery}&category=commercial`),
      request(app).get(`/api/v1/locations/dealers?${baseQuery}&category=bikes`),
      request(app).get(`/api/v1/locations/dealers?${baseQuery}&category=scooters`),
      request(app).get(`/api/v1/locations/dealers?${baseQuery}&category=spare-parts`),
      request(app).get(`/api/v1/locations/dealers?${baseQuery}&category=bicycles`),
      request(app).get(`/api/v1/locations/dealers?${baseQuery}&categories=cars,spare-parts`),
      request(app).get(`/api/v1/locations/dealers?${baseQuery}&category=spaceships`),
    ]);

    expect(allRes.status).toBe(200);
    expect(allRes.body.category).toBe('all');
    expect(allRes.body.data.map((d) => d.id)).toEqual(
      expect.arrayContaining([dealerA.id, dealerB.id, dealerC.id])
    );

    const alphaFromAll = allRes.body.data.find((d) => d.id === dealerA.id);
    expect(alphaFromAll.inventory_counts.cars).toBe(1);
    expect(alphaFromAll.inventory_counts.commercial).toBe(1);
    expect(alphaFromAll.inventory_counts.bicycles).toBe(1);
    expect(alphaFromAll.active_categories).toEqual(expect.arrayContaining(['cars', 'commercial', 'bicycles']));

    // Cars -> Dealer A only (C has only sold car)
    expect(carsRes.status).toBe(200);
    expect(carsRes.body.category).toBe('car');
    expect(carsRes.body.data.map((d) => d.id)).toContain(dealerA.id);
    expect(carsRes.body.data.map((d) => d.id)).not.toContain(dealerB.id);
    expect(carsRes.body.data.map((d) => d.id)).not.toContain(dealerC.id);

    // Commercial & Bicycles -> Dealer A only
    expect(commRes.body.data.map((d) => d.id)).toContain(dealerA.id);
    expect(commRes.body.data.map((d) => d.id)).not.toContain(dealerB.id);
    expect(bicyclesRes.body.data.map((d) => d.id)).toContain(dealerA.id);
    expect(bicyclesRes.body.data.map((d) => d.id)).not.toContain(dealerB.id);

    // Bikes, Scooters, Spare Parts -> Dealer B only
    expect(bikesRes.body.data.map((d) => d.id)).toContain(dealerB.id);
    expect(bikesRes.body.data.map((d) => d.id)).not.toContain(dealerA.id);
    expect(scootersRes.body.data.map((d) => d.id)).toContain(dealerB.id);
    expect(scootersRes.body.data.map((d) => d.id)).not.toContain(dealerA.id);
    expect(spareRes.body.data.map((d) => d.id)).toContain(dealerB.id);
    expect(spareRes.body.data.map((d) => d.id)).not.toContain(dealerA.id);

    // Multi-category comma filter
    expect(multiRes.status).toBe(200);
    expect(multiRes.body.data.map((d) => d.id)).toEqual(
      expect.arrayContaining([dealerA.id, dealerB.id])
    );
    expect(multiRes.body.data.map((d) => d.id)).not.toContain(dealerC.id);

    // Invalid category rejected cleanly
    expect(invalidRes.status).toBe(400);
  });

  it('Dedicated category path routes (/locations/dealers/categories, /cars, /bikes, /scooters, /bicycles, etc.) & /dealers aliases work cleanly', async () => {
    const locSuffixQuery = `city_id=${city.id}&company_name=${encodeURIComponent(suffix)}&limit=50`;

    const [
      catSummaryRes,
      locCarsRes,
      locBikesRes,
      locScootyRes,
      locBicyclesRes,
      locDynamicRes,
      dealersCatsRes,
      dealersSpareRes,
      dealerScootersShowroomRes,
    ] = await Promise.all([
      request(app).get(`/api/v1/locations/dealers/categories?${locSuffixQuery}`),
      request(app).get(`/api/v1/locations/dealers/cars?${locSuffixQuery}`),
      request(app).get(`/api/v1/locations/dealers/bikes?${locSuffixQuery}`),
      request(app).get(`/api/v1/locations/dealers/scooty?${locSuffixQuery}`),
      request(app).get(`/api/v1/locations/dealers/bicycles?${locSuffixQuery}`),
      request(app).get(`/api/v1/locations/dealers/category/spare-parts?${locSuffixQuery}`),
      request(app).get(`/api/v1/dealers/categories?${locSuffixQuery}`),
      request(app).get(`/api/v1/dealers/spare-parts?${locSuffixQuery}`),
      request(app).get(`/api/v1/locations/dealers/${dealerB.id}/scooters`),
    ]);

    expect(catSummaryRes.status).toBe(200);
    expect(catSummaryRes.body.data.total_dealers).toBe(3);
    const catsMap = Object.fromEntries(catSummaryRes.body.data.categories.map((c) => [c.slug, c.dealer_count]));
    expect(catsMap.cars).toBe(1);
    expect(catsMap.commercial).toBe(1);
    expect(catsMap.bikes).toBe(1);
    expect(catsMap.scooters).toBe(1);
    expect(catsMap['spare-parts']).toBe(1);
    expect(catsMap.bicycles).toBe(1);

    expect(locCarsRes.status).toBe(200);
    expect(locCarsRes.body.data.map((d) => d.id)).toEqual([dealerA.id]);
    expect(locBikesRes.body.data.map((d) => d.id)).toEqual([dealerB.id]);
    expect(locScootyRes.body.data.map((d) => d.id)).toEqual([dealerB.id]);
    expect(locBicyclesRes.body.data.map((d) => d.id)).toEqual([dealerA.id]);
    expect(locDynamicRes.body.data.map((d) => d.id)).toEqual([dealerB.id]);

    expect(dealersCatsRes.status).toBe(200);
    expect(dealersCatsRes.body.data.total_dealers).toBe(3);

    expect(dealersSpareRes.status).toBe(200);
    expect(dealersSpareRes.body.data.dealers.map((d) => d.id)).toEqual([dealerB.id]);

    expect(dealerScootersShowroomRes.status).toBe(200);
    expect(dealerScootersShowroomRes.body.data.scooters.map((s) => s.id)).toContain(scooterRecord.id);
    expect(dealerScootersShowroomRes.body.data.scooters.map((s) => s.id)).not.toContain(bikeRecord.id);
  });
});

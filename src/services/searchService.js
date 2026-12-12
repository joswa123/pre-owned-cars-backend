const carService = require('./carService');
const commercialVehicleService = require('./commercialVehicleService');
const bikeService = require('./bikeService');
const sparePartService = require('./sparePartService');
const bicycleService = require('./bicycleService');

/**
 * Unified Global Search across Cars, Commercial Vehicles, Bikes, Scooters, Spare Parts, and Bicycles.
 * Preserves per-category grouped results so shared brands (e.g., "Hero") never mix categories cleanly.
 */
exports.globalSearch = async (query = {}, userId = null, userRole = null) => {
  const {
    q = '',
    search = '',
    target_type = 'all',
    page = 1,
    limit = 20,
    sort_by = 'created_at',
    sort_order = 'DESC',
    ...filters
  } = query;

  const searchTerm = (q || search || '').trim();
  const parsedPage = Math.max(parseInt(page, 10) || 1, 1);
  const parsedLimit = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 100);
  const normalizedType = String(target_type).toLowerCase();

  const commonFilters = {
    ...filters,
    search: searchTerm,
    q: searchTerm,
  };

  if (normalizedType === 'commercial') {
    const commResult = await commercialVehicleService.getCommercialVehicles(
      commonFilters,
      parsedPage,
      parsedLimit,
      sort_by,
      sort_order,
      userId,
      userRole
    );
    const results = (commResult.vehicles || []).map((v) => ({
      ...v,
      target_type: 'commercial',
      target_id: v.id,
    }));

    return {
      total: commResult.total,
      page: parsedPage,
      limit: parsedLimit,
      totalPages: commResult.totalPages,
      target_type: 'commercial',
      results,
      vehicles: results,
      cars: results,
    };
  }

  if (normalizedType === 'car') {
    const carResult = await carService.getCars(
      commonFilters,
      parsedPage,
      parsedLimit,
      sort_by,
      sort_order,
      userId,
      userRole
    );
    const results = (carResult.cars || []).map((c) => ({
      ...c,
      target_type: 'car',
      target_id: c.id,
    }));

    return {
      total: carResult.total,
      page: parsedPage,
      limit: parsedLimit,
      totalPages: carResult.totalPages,
      target_type: 'car',
      results,
      cars: results,
      vehicles: results,
    };
  }

  if (normalizedType === 'bike' || normalizedType === 'bikes') {
    const bikeResult = await bikeService.getBikes(
      commonFilters,
      parsedPage,
      parsedLimit,
      sort_by,
      sort_order,
      userId,
      userRole,
      { categorySlug: 'bike' }
    );
    const results = (bikeResult.bikes || []).map((b) => ({
      ...b,
      target_type: 'bike',
      target_id: b.id,
    }));

    return {
      total: bikeResult.pagination?.total || results.length,
      page: parsedPage,
      limit: parsedLimit,
      totalPages: bikeResult.pagination?.totalPages || 1,
      target_type: 'bike',
      results,
      bikes: results,
      vehicles: results,
    };
  }

  if (['scooter', 'scooters', 'scooty'].includes(normalizedType)) {
    const scooterResult = await bikeService.getBikes(
      commonFilters,
      parsedPage,
      parsedLimit,
      sort_by,
      sort_order,
      userId,
      userRole,
      { categorySlug: 'scooty' }
    );
    const results = (scooterResult.bikes || []).map((s) => ({
      ...s,
      target_type: 'bike',
      target_id: s.id,
    }));

    return {
      total: scooterResult.pagination?.total || results.length,
      page: parsedPage,
      limit: parsedLimit,
      totalPages: scooterResult.pagination?.totalPages || 1,
      target_type: 'scooter',
      results,
      scooters: results,
      bikes: results,
      vehicles: results,
    };
  }

  if (normalizedType === 'spare_part' || normalizedType === 'spare-parts' || normalizedType === 'spare_parts') {
    const spResult = await sparePartService.getSpareParts(
      commonFilters,
      parsedPage,
      parsedLimit,
      sort_by,
      sort_order,
      userId,
      userRole
    );
    const results = (spResult.spare_parts || []).map((sp) => ({
      ...sp,
      target_type: 'spare_part',
      target_id: sp.id,
    }));

    return {
      total: spResult.pagination?.total || results.length,
      page: parsedPage,
      limit: parsedLimit,
      totalPages: spResult.pagination?.totalPages || 1,
      target_type: 'spare_part',
      results,
      spare_parts: results,
      vehicles: results,
    };
  }

  if (normalizedType === 'bicycle' || normalizedType === 'bicycles') {
    const bcResult = await bicycleService.getBicycles(
      commonFilters,
      parsedPage,
      parsedLimit,
      sort_by,
      sort_order,
      userId,
      userRole
    );
    const results = (bcResult.bicycles || []).map((bc) => ({
      ...bc,
      target_type: 'bicycle',
      target_id: bc.id,
    }));

    return {
      total: bcResult.pagination?.total || results.length,
      page: parsedPage,
      limit: parsedLimit,
      totalPages: bcResult.pagination?.totalPages || 1,
      target_type: 'bicycle',
      results,
      bicycles: results,
      vehicles: results,
    };
  }

  // target_type === 'all' — fetch all verticals in parallel and group cleanly by category (Safeguard #4)
  const [carResult, commResult, bikeResult, scooterResult, spResult, bcResult] = await Promise.all([
    carService.getCars(commonFilters, 1, 100, sort_by, sort_order, userId, userRole).catch(() => ({ total: 0, cars: [] })),
    commercialVehicleService.getCommercialVehicles(commonFilters, 1, 100, sort_by, sort_order, userId, userRole).catch(() => ({ total: 0, vehicles: [] })),
    bikeService.getBikes(commonFilters, 1, 100, sort_by, sort_order, userId, userRole, { categorySlug: 'bike' }).catch(() => ({ bikes: [] })),
    bikeService.getBikes(commonFilters, 1, 100, sort_by, sort_order, userId, userRole, { categorySlug: 'scooty' }).catch(() => ({ bikes: [] })),
    sparePartService.getSpareParts(commonFilters, 1, 100, sort_by, sort_order, userId, userRole).catch(() => ({ spare_parts: [] })),
    bicycleService.getBicycles(commonFilters, 1, 100, sort_by, sort_order, userId, userRole).catch(() => ({ bicycles: [] })),
  ]);

  const cars = (carResult.cars || []).map((c) => ({ ...c, target_type: 'car', target_id: c.id }));
  const comms = (commResult.vehicles || []).map((v) => ({ ...v, target_type: 'commercial', target_id: v.id }));
  const bikes = (bikeResult.bikes || []).map((b) => ({ ...b, target_type: 'bike', target_id: b.id }));
  const scooters = (scooterResult.bikes || []).map((s) => ({ ...s, target_type: 'bike', category: 'scooty', target_id: s.id }));
  const spareParts = (spResult.spare_parts || []).map((sp) => ({ ...sp, target_type: 'spare_part', target_id: sp.id }));
  const bicycles = (bcResult.bicycles || []).map((bc) => ({ ...bc, target_type: 'bicycle', target_id: bc.id }));

  const allCombined = [...cars, ...comms, ...bikes, ...scooters, ...spareParts, ...bicycles];

  const isAsc = String(sort_order).toUpperCase() === 'ASC';
  allCombined.sort((a, b) => {
    if (sort_by === 'price') {
      const priceA = Number(a.price) || 0;
      const priceB = Number(b.price) || 0;
      return isAsc ? priceA - priceB : priceB - priceA;
    }
    const dateA = new Date(a.created_at || 0).getTime();
    const dateB = new Date(b.created_at || 0).getTime();
    return isAsc ? dateA - dateB : dateB - dateA;
  });

  const total = allCombined.length;
  const startIndex = (parsedPage - 1) * parsedLimit;
  const pagedResults = allCombined.slice(startIndex, startIndex + parsedLimit);

  return {
    total,
    page: parsedPage,
    limit: parsedLimit,
    totalPages: Math.ceil(total / parsedLimit) || 1,
    target_type: 'all',
    by_category: {
      cars,
      commercial: comms,
      bikes,
      scooters,
      spare_parts: spareParts,
      bicycles,
    },
    counts_by_category: {
      cars: cars.length,
      commercial: comms.length,
      bikes: bikes.length,
      scooters: scooters.length,
      spare_parts: spareParts.length,
      bicycles: bicycles.length,
    },
    cars,
    commercial: comms,
    bikes,
    scooters,
    spare_parts: spareParts,
    bicycles,
    results: pagedResults,
    vehicles: pagedResults,
  };
};

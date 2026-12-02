process.env.NODE_ENV = 'test';

const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../src/app');
const dashboardService = require('../src/services/dashboardService');
const { User, Car, CommercialVehicle, Bike, Lead, Requirement } = require('../src/models');

describe('Dashboard Category Split (?category=bikes|cars|commercial & ?bikes|?cars|?commercial)', () => {
  const userId = '11111111-1111-4111-8111-111111111111';
  let authToken;

  beforeAll(() => {
    authToken = jwt.sign(
      { id: userId, role: 'dealer', email: 'dash-test@example.com' },
      process.env.JWT_SECRET || 'test-jwt-secret-key-32-chars-min!!',
      { expiresIn: '1h' }
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  function mockDbCounts() {
    const carSpy = jest.spyOn(Car, 'findAll').mockResolvedValue([
      { status: 'active', count: '4' },
      { status: 'sold', count: '1' },
    ]);
    const commSpy = jest.spyOn(CommercialVehicle, 'findAll').mockResolvedValue([
      { status: 'active', count: '2' },
    ]);
    const bikeSpy = jest.spyOn(Bike, 'findAll').mockResolvedValue([
      { status: 'active', count: '3' },
      { status: 'sold', count: '2' },
      { status: 'deleted', count: '1' },
    ]);

    jest.spyOn(Requirement, 'update').mockResolvedValue([0]);
    const reqSpy = jest.spyOn(Requirement, 'findAll').mockImplementation(async ({ where }) => {
      if (where?.target_type === 'bike') {
        return [
          { status: 'active', target_type: 'bike', count: '2' },
          { status: 'bought', target_type: 'bike', count: '1' },
        ];
      }
      if (where?.target_type === 'commercial') {
        return [{ status: 'expired', target_type: 'commercial', count: '1' }];
      }
      if (where?.target_type === 'car' || where?.[Symbol.for('or')] || !where?.target_type) {
        return [
          { status: 'active', target_type: 'car', count: '5' },
          { status: 'active', target_type: 'bike', count: '2' },
          { status: 'bought', target_type: 'bike', count: '1' },
          { status: 'expired', target_type: 'commercial', count: '1' },
        ];
      }
      return [];
    });

    const leadSpy = jest.spyOn(Lead, 'findAll').mockImplementation(async ({ where, attributes }) => {
      const isGrouped = Array.isArray(attributes) && attributes.some((a) => Array.isArray(a));
      const targetType = where?.target_type;

      if (isGrouped) {
        if (targetType === 'bike') {
          return where.seller_id
            ? [
                { source: 'whatsapp', target_type: 'bike', count: '4' },
                { source: 'call', target_type: 'bike', count: '2' },
              ]
            : [{ source: 'message', target_type: 'bike', count: '1' }];
        }
        if (targetType === 'commercial') {
          return [{ source: 'call', target_type: 'commercial', count: '3' }];
        }
        if (where?.seller_id) {
          return [
            { source: 'whatsapp', target_type: 'car', count: '6' },
            { source: 'whatsapp', target_type: 'bike', count: '4' },
            { source: 'call', target_type: 'bike', count: '2' },
          ];
        }
        return [{ source: 'message', target_type: 'bike', count: '1' }];
      }

      // Detail rows for active_inventory vs deleted_inventory
      if (targetType === 'bike') {
        return where.seller_id
          ? [
              { target_type: 'bike', bike: { status: 'active', deleted_at: null } },
              { target_type: 'bike', bike: { status: 'deleted', deleted_at: new Date() } },
            ]
          : [{ target_type: 'bike', bike: { status: 'active', deleted_at: null } }];
      }
      if (targetType === 'commercial') {
        return [{ target_type: 'commercial', commercialVehicle: { status: 'active', deleted_at: null } }];
      }
      return [
        { target_type: 'car', car: { status: 'active', deleted_at: null } },
        { target_type: 'bike', bike: { status: 'active', deleted_at: null } },
      ];
    });

    return { carSpy, commSpy, bikeSpy, reqSpy, leadSpy };
  }

  it('GET /api/v1/users/me/dashboard?category=bikes queries ONLY bikes and omits cars/commercial', async () => {
    jest.spyOn(User, 'findByPk').mockResolvedValue({ id: userId, role: 'dealer', status: 'approved' });
    const spies = mockDbCounts();

    const res = await request(app)
      .get('/api/v1/users/me/dashboard?category=bikes')
      .set('Authorization', `Bearer ${authToken}`);

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('success');

    const d = res.body.data;
    expect(d.category).toBe('bike');
    expect(d.inventory).toEqual({ total: 5, active: 3, sold: 2, deleted: 1, expired: 0 });
    expect(d.leads_received.total).toBe(6);
    expect(d.leads_received.by_source).toEqual({ whatsapp: 4, call: 2, message: 0 });
    expect(d.requirements).toEqual({ total: 3, active: 2, expired: 0, bought: 1, deleted: 0 });
    expect(d.enquiries_sent.total).toBe(1);

    // Strictly split: no other verticals or master envelope leaked
    expect(d.cars).toBeUndefined();
    expect(d.commercial).toBeUndefined();
    expect(d.vehicles).toBeUndefined();
    expect(d.categories).toBeUndefined();
    expect(d.leads).toBeUndefined();

    // Verify DB isolation: Car & CommercialVehicle were never queried
    expect(spies.bikeSpy).toHaveBeenCalledTimes(1);
    expect(spies.carSpy).not.toHaveBeenCalled();
    expect(spies.commSpy).not.toHaveBeenCalled();
  });

  it('supports shorthand flag query params (?bikes, ?cars, ?commercial) over HTTP', async () => {
    jest.spyOn(User, 'findByPk').mockResolvedValue({ id: userId, role: 'dealer', status: 'approved' });

    mockDbCounts();
    const bikeFlagRes = await request(app)
      .get('/api/v1/users/me/dashboard?bikes')
      .set('Authorization', `Bearer ${authToken}`);
    expect(bikeFlagRes.status).toBe(200);
    expect(bikeFlagRes.body.data.category).toBe('bike');
    expect(bikeFlagRes.body.data.cars).toBeUndefined();
    expect(bikeFlagRes.body.data.commercial).toBeUndefined();

    jest.restoreAllMocks();
    jest.spyOn(User, 'findByPk').mockResolvedValue({ id: userId, role: 'dealer', status: 'approved' });
    const carSpies = mockDbCounts();
    const carFlagRes = await request(app)
      .get('/api/v1/users/me/dashboard?cars')
      .set('Authorization', `Bearer ${authToken}`);
    expect(carFlagRes.status).toBe(200);
    expect(carFlagRes.body.data.category).toBe('car');
    expect(carSpies.carSpy).toHaveBeenCalledTimes(1);
    expect(carSpies.bikeSpy).not.toHaveBeenCalled();
    expect(carSpies.commSpy).not.toHaveBeenCalled();

    jest.restoreAllMocks();
    jest.spyOn(User, 'findByPk').mockResolvedValue({ id: userId, role: 'dealer', status: 'approved' });
    const commSpies = mockDbCounts();
    const commFlagRes = await request(app)
      .get('/api/v1/users/me/dashboard?commercial')
      .set('Authorization', `Bearer ${authToken}`);
    expect(commFlagRes.status).toBe(200);
    expect(commFlagRes.body.data.category).toBe('commercial');
    expect(commSpies.commSpy).toHaveBeenCalledTimes(1);
    expect(commSpies.carSpy).not.toHaveBeenCalled();
    expect(commSpies.bikeSpy).not.toHaveBeenCalled();
  });

  it('returns 400 on invalid category instead of falling back to full dashboard dump', async () => {
    jest.spyOn(User, 'findByPk').mockResolvedValue({ id: userId, role: 'dealer', status: 'approved' });

    const res = await request(app)
      .get('/api/v1/users/me/dashboard?category=spaceship')
      .set('Authorization', `Bearer ${authToken}`);

    expect(res.status).toBe(400);
  });

  it('returns full master dashboard when no category filter is provided', async () => {
    jest.spyOn(User, 'findByPk').mockResolvedValue({ id: userId, role: 'dealer', status: 'approved' });
    mockDbCounts();

    const res = await request(app)
      .get('/api/v1/users/me/dashboard')
      .set('Authorization', `Bearer ${authToken}`);

    expect(res.status).toBe(200);
    const d = res.body.data;
    expect(d.categories).toBeDefined();
    expect(d.categories.car).toBeDefined();
    expect(d.categories.commercial).toBeDefined();
    expect(d.categories.bike).toBeDefined();
    expect(d.cars).toBeDefined();
    expect(d.commercial).toBeDefined();
    expect(d.bikes).toBeDefined();
    expect(d.vehicles).toBeDefined();
  });
});

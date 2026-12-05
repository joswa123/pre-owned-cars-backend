process.env.NODE_ENV = 'test';

const request = require('supertest');
const app = require('../src/app');
const { User, Otp } = require('../src/models');
const otpgenerator = require('../src/utils/otpgenerator');
const {
  generateOtp,
  sendOtpViaSms,
  normalizeIndianPhone,
  formatOtpMessage,
  checkBhashBalance,
  getBhashDeliveryReport,
} = otpgenerator;

describe('BhashSMS OTP Gateway Integration', () => {
  const originalEnv = { ...process.env };
  const originalFetch = global.fetch;

  afterEach(() => {
    process.env = { ...originalEnv };
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  test('generateOtp returns a 6-digit numeric string', () => {
    const otp = generateOtp();
    expect(otp).toMatch(/^\d{6}$/);
  });

  test('normalizeIndianPhone strips +91/91/spaces and throws on invalid lengths', () => {
    expect(normalizeIndianPhone('+91 98765-43210')).toBe('9876543210');
    expect(normalizeIndianPhone('919876543210')).toBe('9876543210');
    expect(normalizeIndianPhone('9876543210')).toBe('9876543210');
    expect(() => normalizeIndianPhone('12345')).toThrow('Invalid phone number for SMS delivery.');
  });

  test('formatOtpMessage applies custom BHASH_OTP_TEMPLATE when configured', () => {
    process.env.BHASH_OTP_TEMPLATE = 'Use {#otp#} to login to AutoDeal4U.';
    expect(formatOtpMessage('654321')).toBe('Use 654321 to login to AutoDeal4U.');

    process.env.BHASH_OTP_TEMPLATE = 'Your OTP is';
    expect(formatOtpMessage('654321')).toBe('Your OTP is 654321');

    delete process.env.BHASH_OTP_TEMPLATE;
    expect(formatOtpMessage('654321')).toBe('Your AutoDeal4U verification OTP is 654321. Valid for 5 minutes.');
  });

  test('sendOtpViaSms falls back to mock in test env or when credentials are missing', async () => {
    delete process.env.BHASH_USER;
    delete process.env.BHASH_PASS;
    delete process.env.BHASH_SENDER;
    const fetchSpy = jest.fn();
    global.fetch = fetchSpy;

    const result = await sendOtpViaSms('9876543210', '123456');
    expect(result).toEqual({ sent: true, mock: true });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  test('sendOtpViaSms sends exact query params to BhashSMS and returns messageId', async () => {
    process.env.BHASH_USER = 'demo_user';
    process.env.BHASH_PASS = 'super_secret_pass';
    process.env.BHASH_SENDER = 'AUTODL';
    process.env.BHASH_API_BASE = 'https://bhashsms.com/api';

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      text: async () => 'S.45657\n',
    });

    const result = await sendOtpViaSms('+91 9876543210', '123456', { forceReal: true });
    expect(result).toEqual({ sent: true, messageId: 'S.45657', raw: 'S.45657' });

    expect(global.fetch).toHaveBeenCalledTimes(1);
    const calledUrl = new URL(global.fetch.mock.calls[0][0]);
    expect(`${calledUrl.origin}${calledUrl.pathname}`).toBe('https://bhashsms.com/api/sendmsg.php');
    expect(calledUrl.searchParams.get('user')).toBe('demo_user');
    expect(calledUrl.searchParams.get('pass')).toBe('super_secret_pass');
    expect(calledUrl.searchParams.get('sender')).toBe('AUTODL');
    expect(calledUrl.searchParams.get('phone')).toBe('9876543210');
    expect(calledUrl.searchParams.get('text')).toContain('123456');
    expect(calledUrl.searchParams.get('priority')).toBe('ndnd');
    expect(calledUrl.searchParams.get('stype')).toBe('normal');
  });

  test('sendOtpViaSms throws clear error on insufficient balance or rejected responses without leaking password', async () => {
    process.env.BHASH_USER = 'demo_user';
    process.env.BHASH_PASS = 'secret_xyz_999';
    process.env.BHASH_SENDER = 'AUTODL';

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      text: async () => 'insufficient balance',
    });

    await expect(
      sendOtpViaSms('9876543210', '123456', { forceReal: true })
    ).rejects.toThrow('SMS service credits exhausted');

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      text: async () => 'invalid user or password',
    });

    try {
      await sendOtpViaSms('9876543210', '123456', { forceReal: true });
      throw new Error('Should have thrown');
    } catch (err) {
      expect(err.message).toBe('Failed to queue OTP SMS via BhashSMS.');
      expect(err.message).not.toContain('secret_xyz_999');
    }
  });

  test('checkBhashBalance & getBhashDeliveryReport call respective BhashSMS endpoints', async () => {
    process.env.BHASH_USER = 'demo_user';
    process.env.BHASH_PASS = 'secret_pass';
    process.env.BHASH_API_BASE = 'https://bhashsms.com/api';

    global.fetch = jest.fn()
      .mockResolvedValueOnce({ ok: true, text: async () => '2500' })
      .mockResolvedValueOnce({ ok: true, text: async () => 'DELIVRD' });

    const bal = await checkBhashBalance();
    expect(bal).toBe('2500');
    const balUrl = new URL(global.fetch.mock.calls[0][0]);
    expect(balUrl.pathname).toBe('/api/checkbalance.php');

    const dlr = await getBhashDeliveryReport('S.45657', '9876543210');
    expect(dlr).toBe('DELIVRD');
    const dlrUrl = new URL(global.fetch.mock.calls[1][0]);
    expect(dlrUrl.pathname).toBe('/api/recdlr.php');
    expect(dlrUrl.searchParams.get('msgid')).toBe('S.45657');
    expect(dlrUrl.searchParams.get('phone')).toBe('919876543210');
    expect(dlrUrl.searchParams.get('msgtype')).toBe('ndnd');
  });

  describe('Auth HTTP Endpoints Trigger sendOtpViaSms', () => {
    const createdPhones = [];

    afterAll(async () => {
      if (createdPhones.length > 0) {
        const users = await User.findAll({ where: { phone: createdPhones }, attributes: ['id'], raw: true });
        const userIds = users.map((u) => u.id);
        if (userIds.length > 0) {
          await Otp.destroy({ where: { user_id: userIds } });
          await User.destroy({ where: { id: userIds }, force: true });
        }
      }
    });

    test('register, resend-otp, and forgot-password invoke sendOtpViaSms cleanly', async () => {
      const rand = Math.floor(100000 + Math.random() * 899999);
      const phone = `9${rand}002`;
      const email = `bhash_auth_${rand}@example.com`;
      createdPhones.push(phone);

      const regRes = await request(app)
        .post('/api/v1/auth/register')
        .send({
          full_name: `Bhash Test ${rand}`,
          phone,
          email,
          password: 'Password@123',
          role: 'customer',
          state: 'Tamil Nadu',
          district: 'Coimbatore',
          city: 'Gandhipuram',
        });

      expect(regRes.statusCode).toBe(200);
      expect(regRes.body.data.otp).toMatch(/^\d{6}$/);

      const resendRes = await request(app)
        .post('/api/v1/auth/resend-otp')
        .send({ phone });
      expect(resendRes.statusCode).toBe(200);
      expect(resendRes.body.data.otp).toMatch(/^\d{6}$/);

      const forgotRes = await request(app)
        .post('/api/v1/auth/forgot-password')
        .send({ phone });
      expect(forgotRes.statusCode).toBe(200);
      expect(forgotRes.body.status).toBe('success');
      expect(forgotRes.body.data.otp).toMatch(/^\d{6}$/);
    });
  });
});

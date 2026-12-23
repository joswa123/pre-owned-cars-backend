const crypto = require('crypto');
const logger = require('./logger');
const { AppError } = require('./errorHandler');

const DEFAULT_BHASH_BASE_URL = 'http://bhashsms.com/api';
const DEFAULT_TIMEOUT_MS = 10000;

const generateOtp = () => crypto.randomInt(100000, 999999).toString();

/**
 * Normalizes a phone number into the 10-digit format (without '91') required by BhashSMS.
 * @param {string} phone
 * @returns {string}
 */
const normalizeIndianPhone = (phone) => {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 10) {
    throw new AppError('Invalid phone number for SMS delivery.', 400);
  }
  return digits.slice(-10);
};

/**
 * Formats OTP message using BHASH_OTP_TEMPLATE if configured (must match approved DLT template).
 * @param {string} otp
 * @returns {string}
 */
const formatOtpMessage = (otp) => {
  const otpStr = String(otp);
  const customTemplate = process.env.BHASH_OTP_TEMPLATE;
  if (customTemplate && customTemplate.trim() !== '') {
    const rendered = customTemplate
      .replace(/\{#?otp#?\}/gi, otpStr)
      .replace(/\{#var#\}/gi, otpStr);
    return rendered.includes(otpStr) ? rendered : `${rendered.trim()} ${otpStr}`;
  }
  return `Your AutoDeal4U verification OTP is ${otpStr}. Valid for 5 minutes.`;
};

/**
 * Shared HTTP GET helper for BhashSMS endpoints.
 * Never logs query strings or credentials (password travels in query string per BhashSMS spec).
 */
const callBhashEndpoint = async (endpoint, queryParams) => {
  const baseUrl = (process.env.BHASH_API_BASE || DEFAULT_BHASH_BASE_URL).replace(/\/+$/, '');
  const qs = new URLSearchParams(queryParams);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

  try {
    const res = await fetch(`${baseUrl}/${endpoint}?${qs.toString()}`, {
      method: 'GET',
      signal: controller.signal,
    });
    const text = (await res.text()).trim();

    if (!res.ok) {
      throw new AppError(`BhashSMS HTTP error (${res.status}).`, 502);
    }

    return text;
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (err.name === 'AbortError') {
      throw new AppError('SMS gateway request timed out.', 504);
    }
    throw new AppError(`SMS gateway request failed: ${err.message}`, 502);
  } finally {
    clearTimeout(timeoutId);
  }
};

const getBhashCredentials = () => ({
  user: process.env.BHASH_USER,
  pass: process.env.BHASH_PASS,
  sender: process.env.BHASH_SENDER,
});

/**
 * Sends an OTP SMS via BhashSMS (or logs a mock message if credentials are unset or in test mode).
 * @param {string} phone
 * @param {string} otp
 * @param {object} [options]
 * @returns {Promise<{ sent: boolean, mock?: boolean, messageId?: string, raw?: string }>}
 */
const sendOtpViaSms = async (phone, otp, options = {}) => {
  const { user, pass, sender } = getBhashCredentials();
  const isTestEnv = process.env.NODE_ENV === 'test' && !options.forceReal;

  if (isTestEnv || !user || !pass || !sender) {
    console.log(`📱 [Mock OTP] Sending OTP ${otp} to ${phone}`);
    return { sent: true, mock: true };
  }

  const cleanPhone = normalizeIndianPhone(phone);
  const text = formatOtpMessage(otp);

  const params = {
    user,
    pass,
    sender: options.sender || sender,
    phone: cleanPhone,
    text,
    priority: options.priority || process.env.BHASH_PRIORITY || 'ndnd',
    stype: options.stype || process.env.BHASH_STYPE || 'normal',
  };

  let body;
  try {
    body = await callBhashEndpoint('sendmsg.php', params);
  } catch (err) {
    logger.error(`BhashSMS send failure for ****${cleanPhone.slice(-4)}: ${err.message}`);
    throw err;
  }

  if (body.toLowerCase().includes('insufficient balance')) {
    logger.error('BhashSMS send rejected: insufficient balance.');
    throw new AppError('SMS service credits exhausted. Please contact support.', 502);
  }

  if (!/^S\.\d+/i.test(body)) {
    logger.error(`BhashSMS unexpected response for ****${cleanPhone.slice(-4)}: ${body}`);
    throw new AppError('Failed to queue OTP SMS via BhashSMS.', 502);
  }

  logger.info(`BhashSMS OTP queued (${body}) for ****${cleanPhone.slice(-4)}`);
  return { sent: true, messageId: body, raw: body };
};

/**
 * Checks remaining SMS credits on the configured BhashSMS account.
 */
const checkBhashBalance = async () => {
  const { user, pass } = getBhashCredentials();
  if (!user || !pass) {
    throw new AppError('BHASH_USER and BHASH_PASS must be configured.', 400);
  }
  return await callBhashEndpoint('checkbalance.php', { user, pass });
};

/**
 * Fetches delivery report (DLR) from BhashSMS for a previously queued message ID (e.g. "S.45657").
 */
const getBhashDeliveryReport = async (msgId, phone, msgtype = 'ndnd') => {
  const { user } = getBhashCredentials();
  if (!user) {
    throw new AppError('BHASH_USER must be configured.', 400);
  }
  const cleanPhone10 = normalizeIndianPhone(phone);
  const phoneWith91 = `91${cleanPhone10}`;
  return await callBhashEndpoint('recdlr.php', {
    user,
    msgid: String(msgId || '').trim(),
    phone: phoneWith91,
    msgtype,
  });
};

module.exports = {
  generateOtp,
  sendOtpViaSms,
  normalizeIndianPhone,
  formatOtpMessage,
  checkBhashBalance,
  getBhashDeliveryReport,
};

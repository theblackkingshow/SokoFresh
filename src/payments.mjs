import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
const present = value => Boolean(value && !String(value).startsWith('replace-'));

async function jsonRequest(url, options, timeoutMs = 12_000) {
  const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal, headers: { accept: 'application/json', ...options.headers } });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(`Payment provider request failed (${response.status})`),{providerStatus:response.status});
    return body;
  } finally { clearTimeout(timeout); }
}

export class DarajaProvider {
  constructor(env = process.env) { this.env = env; this.token = null; this.tokenExpiresAt = 0; }
  get configured() { return [this.env.DARAJA_CONSUMER_KEY,this.env.DARAJA_CONSUMER_SECRET,this.env.DARAJA_SHORTCODE,this.env.DARAJA_PASSKEY,this.env.DARAJA_CALLBACK_BASE_URL].every(present)&&present(this.env.DARAJA_CALLBACK_TOKEN)&&String(this.env.DARAJA_CALLBACK_TOKEN).length>=32; }
  get base() { return this.env.DARAJA_ENV === 'production' ? 'https://api.safaricom.co.ke' : 'https://sandbox.safaricom.co.ke'; }
  async accessToken() {
    if (!this.configured) throw new Error('Daraja is not configured');
    if (this.token && Date.now() < this.tokenExpiresAt) return this.token;
    const auth = Buffer.from(`${this.env.DARAJA_CONSUMER_KEY}:${this.env.DARAJA_CONSUMER_SECRET}`).toString('base64');
    const data = await jsonRequest(`${this.base}/oauth/v1/generate?grant_type=client_credentials`, { headers: { authorization: `Basic ${auth}` } });
    this.token = data.access_token; this.tokenExpiresAt = Date.now() + Math.max(30, Number(data.expires_in || 3600) - 60) * 1000;
    if (!this.token) throw new Error('Daraja did not return an access token');
    return this.token;
  }
  async initiateStk({ orderId, amountCents, phone }) {
    const token = await this.accessToken();
    const timestamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14), shortcode = this.env.DARAJA_SHORTCODE;
    const password = Buffer.from(`${shortcode}${this.env.DARAJA_PASSKEY}${timestamp}`).toString('base64');
    const callback = `${this.env.DARAJA_CALLBACK_BASE_URL.replace(/\/$/, '')}/api/webhooks/daraja/${encodeURIComponent(this.env.DARAJA_CALLBACK_TOKEN)}/${encodeURIComponent(orderId)}`;
    const data = await jsonRequest(`${this.base}/mpesa/stkpush/v1/processrequest`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({
      BusinessShortCode: shortcode, Password: password, Timestamp: timestamp, TransactionType: 'CustomerPayBillOnline',
      Amount: Math.ceil(amountCents / 100), PartyA: phone, PartyB: shortcode, PhoneNumber: phone,
      CallBackURL: callback, AccountReference: `SF${orderId.replaceAll('-', '').slice(0, 8)}`, TransactionDesc: 'SokoFresh order'
    }) });
    if (!data.CheckoutRequestID) throw new Error('Daraja did not accept the payment request');
    return { providerReference: data.CheckoutRequestID, merchantRequestId: data.MerchantRequestID || null, responseDescription: data.ResponseDescription || 'Payment request sent' };
  }
  validateCallbackToken(candidate) {
    const expected = Buffer.from(String(this.env.DARAJA_CALLBACK_TOKEN || ''));
    const actual = Buffer.from(String(candidate || ''));
    return expected.length > 0 && expected.length === actual.length && timingSafeEqual(expected, actual);
  }
}

export class PesapalProvider {
  constructor(env = process.env) { this.env = env; this.token = null; this.tokenExpiresAt = 0; }
  get configured() { return [this.env.PESAPAL_CONSUMER_KEY,this.env.PESAPAL_CONSUMER_SECRET,this.env.PESAPAL_IPN_ID,this.env.PESAPAL_CALLBACK_URL].every(present); }
  get base() { return this.env.PESAPAL_ENV === 'production' ? 'https://pay.pesapal.com/v3' : 'https://cybqa.pesapal.com/pesapalv3'; }
  async accessToken() {
    if (!this.configured) throw new Error('Pesapal is not configured');
    if (this.token && Date.now() < this.tokenExpiresAt) return this.token;
    const auth = await jsonRequest(`${this.base}/api/Auth/RequestToken`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ consumer_key: this.env.PESAPAL_CONSUMER_KEY, consumer_secret: this.env.PESAPAL_CONSUMER_SECRET }) });
    this.token = auth.token; this.tokenExpiresAt = Date.now() + Math.max(30, Number(auth.expiresIn || 300) - 30) * 1000;
    if (!this.token) throw new Error('Pesapal did not return an access token');
    return this.token;
  }
  async initiateCard({ orderId, amountCents, customer }) {
    const token = await this.accessToken();
    const data = await jsonRequest(`${this.base}/api/Transactions/SubmitOrderRequest`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({
      id: orderId, currency: 'KES', amount: amountCents / 100, description: 'SokoFresh order', callback_url: this.env.PESAPAL_CALLBACK_URL,
      notification_id: this.env.PESAPAL_IPN_ID, billing_address: { email_address: customer.email, phone_number: customer.phone, country_code: 'KE', first_name: customer.name.split(' ')[0], last_name: customer.name.split(' ').slice(1).join(' ') || customer.name }
    }) });
    if (!data.order_tracking_id || !data.redirect_url) throw new Error('Pesapal did not accept the payment request');
    const redirect=new URL(data.redirect_url),allowed=this.env.PESAPAL_ENV==='production'?'pay.pesapal.com':'cybqa.pesapal.com';
    if(redirect.protocol!=='https:'||redirect.hostname!==allowed)throw new Error('Pesapal returned an unexpected checkout URL');
    return { providerReference: data.order_tracking_id, redirectUrl: redirect.href };
  }
  async verifyNotification(trackingId) {
    const token = await this.accessToken();
    return jsonRequest(`${this.base}/api/Transactions/GetTransactionStatus?orderTrackingId=${encodeURIComponent(trackingId)}`, { headers: { authorization: `Bearer ${token}` } });
  }
}

export function eventDigest(value) { return createHash('sha256').update(JSON.stringify(value)).digest('hex'); }
export function verifyHmac(rawBody, signature, secret) {
  if (!signature || !secret) return false;
  const actual = Buffer.from(String(signature).replace(/^sha256=/, ''), 'hex');
  const expected = createHmac('sha256', secret).update(rawBody).digest();
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

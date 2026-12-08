import test from 'node:test';
import assert from 'node:assert/strict';
import { DarajaProvider, PesapalProvider, verifyHmac } from '../src/payments.mjs';

test('Daraja refuses missing credentials and checks its opaque callback token',async()=>{
  const provider=new DarajaProvider({});assert.equal(provider.configured,false);await assert.rejects(provider.accessToken(),/not configured/);
  const configured=new DarajaProvider({DARAJA_CONSUMER_KEY:'key',DARAJA_CONSUMER_SECRET:'secret',DARAJA_SHORTCODE:'174379',DARAJA_PASSKEY:'pass',DARAJA_CALLBACK_BASE_URL:'https://shop.example.test',DARAJA_CALLBACK_TOKEN:'a'.repeat(40)});
  assert.equal(configured.configured,true);assert.equal(configured.validateCallbackToken('a'.repeat(40)),true);assert.equal(configured.validateCallbackToken('b'.repeat(40)),false);
});

test('Daraja adapter initiates STK server-side with amount and callback derived from the order',async t=>{
  const original=globalThis.fetch,calls=[];t.after(()=>{globalThis.fetch=original});
  globalThis.fetch=async(url,options)=>{calls.push({url:String(url),options});const body=String(url).includes('/oauth/')?{access_token:'sandbox-token',expires_in:'3600'}:{ResponseCode:'0',ResponseDescription:'Success',CheckoutRequestID:'ws_CO_test_1',MerchantRequestID:'merchant-1'};return new Response(JSON.stringify(body),{status:200,headers:{'content-type':'application/json'}})};
  const provider=new DarajaProvider({DARAJA_ENV:'sandbox',DARAJA_CONSUMER_KEY:'key',DARAJA_CONSUMER_SECRET:'secret',DARAJA_SHORTCODE:'174379',DARAJA_PASSKEY:'pass',DARAJA_CALLBACK_BASE_URL:'https://shop.example.test',DARAJA_CALLBACK_TOKEN:'a'.repeat(40)});
  const result=await provider.initiateStk({orderId:'12345678-aaaa-bbbb-cccc-123456789012',amountCents:60_900,phone:'254712345678'});
  assert.equal(result.providerReference,'ws_CO_test_1');assert.equal(calls.length,2);assert.match(calls[1].url,/sandbox\.safaricom\.co\.ke\/mpesa\/stkpush/);const body=JSON.parse(calls[1].options.body);assert.equal(body.Amount,609);assert.equal(body.PhoneNumber,'254712345678');assert.match(body.CallBackURL,/\/api\/webhooks\/daraja\//);
});

test('Pesapal card adapter uses hosted checkout and queries provider status',async t=>{
  const original=globalThis.fetch,calls=[];t.after(()=>{globalThis.fetch=original});
  globalThis.fetch=async(url,options)=>{calls.push({url:String(url),options});let body;if(String(url).endsWith('/api/Auth/RequestToken'))body={token:'pesapal-token',expiresIn:300};else if(String(url).includes('SubmitOrderRequest'))body={order_tracking_id:'pesapal-track-1',redirect_url:'https://cybqa.pesapal.com/pesapalv3/iframe/PesaPalIframe3/'};else body={status_code:1,currency:'KES',amount:609};return new Response(JSON.stringify(body),{status:200,headers:{'content-type':'application/json'}})};
  const provider=new PesapalProvider({PESAPAL_ENV:'sandbox',PESAPAL_CONSUMER_KEY:'key',PESAPAL_CONSUMER_SECRET:'secret',PESAPAL_IPN_ID:'ipn-guid',PESAPAL_CALLBACK_URL:'https://shop.example.test/payment-return'});
  const order=await provider.initiateCard({orderId:'order-guid',amountCents:60_900,customer:{email:'a@example.test',phone:'254712345678',name:'Amina Wanjiku'}});assert.equal(order.providerReference,'pesapal-track-1');assert.match(order.redirectUrl,/^https:\/\/cybqa\.pesapal\.com\//);assert.equal(calls.length,2);const body=JSON.parse(calls[1].options.body);assert.equal(body.currency,'KES');assert.equal(body.amount,609);assert.equal(body.notification_id,'ipn-guid');assert.equal('card_number' in body,false);assert.equal('cvv' in body,false);
  const status=await provider.verifyNotification('pesapal-track-1');assert.equal(status.status_code,1);
});

test('HMAC verifier compares signatures in constant time and rejects missing values',()=>{
  assert.equal(verifyHmac('body','', 'secret'),false);assert.equal(verifyHmac('body','sha256=00','secret'),false);
});

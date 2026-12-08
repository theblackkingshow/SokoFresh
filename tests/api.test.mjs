import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createDatabase } from '../src/db.mjs';
import { createAppServer } from '../src/server.mjs';

test('API catalog, customer session, protected checkout, idempotency and role boundaries',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'sokofresh-api-'));
  const db=createDatabase(join(dir,'test.sqlite'));
  let uncertainProvider=false,pesapalCalls=0;const fakePesapal={configured:true,initiateCard:async({orderId})=>{pesapalCalls++;if(uncertainProvider)throw new Error('network timeout');return{providerReference:`pesapal-${orderId}`,redirectUrl:'https://cybqa.pesapal.com/pesapalv3/iframe/test'}},verifyNotification:async tracking=>({status_code:1,currency:'KES',amount:313})};
  const app=createAppServer({db,env:{NODE_ENV:'test'},daraja:{configured:false},pesapal:fakePesapal});
  await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve));
  const base=`http://127.0.0.1:${app.address().port}`;
  t.after(async()=>{app.closeAllConnections();await new Promise(resolve=>app.close(resolve));db.close();rmSync(dir,{recursive:true,force:true})});

  const catalogResponse=await fetch(`${base}/api/catalog`),catalog=await catalogResponse.json();
  assert.equal(catalogResponse.status,200);assert.equal(catalog.shops.length,8);assert.equal(catalog.products.length,24);
  const availability=await fetch(`${base}/api/payment-methods`).then(r=>r.json());assert.deepEqual(availability,{cash:{enabled:true},mpesa:{enabled:false},card:{enabled:true}});
  const page=await fetch(base),markup=await page.text();assert.equal(page.status,200);assert.match(page.headers.get('content-security-policy'),/frame-ancestors 'none'/);assert.match(markup,/checkoutForm/);assert.doesNotMatch(markup,/name="cardNumber"|name="cvv"/);
  const client=await (await fetch(`${base}/app.js`)).text();assert.match(client,/api\('\/api\/orders'/);assert.doesNotMatch(client,/sokofresh-orders|sokofresh-user/);
  assert.equal((await fetch(`${base}/api/seller/orders`)).status,401);

  const register=await fetch(`${base}/api/auth/register`,{method:'POST',headers:{'content-type':'application/json',origin:base},body:JSON.stringify({name:'Amina Wanjiku',email:'amina@example.test',phone:'0712345678',password:'StrongPassphrase123!'})});
  assert.equal(register.status,201);const registration=await register.json();assert.equal(registration.user.role,'customer');
  const cookieParts=register.headers.getSetCookie().map(x=>x.split(';')[0]);const cookie=cookieParts.join('; '),csrf=decodeURIComponent(cookieParts.find(x=>x.startsWith('sf_csrf=')).slice('sf_csrf='.length));
  const session=await fetch(`${base}/api/auth/me`,{headers:{cookie}});assert.equal((await session.json()).user.email,'amina@example.test');

  const noCsrf=await fetch(`${base}/api/orders`,{method:'POST',headers:{cookie,origin:base,'content-type':'application/json','idempotency-key':'csrf-check-00001'},body:JSON.stringify({})});assert.equal(noCsrf.status,403);
  const payload={paymentMethod:'cash',delivery:{name:'Amina Wanjiku',phone:'0712345678',address:'Kilimani, Nairobi'},items:[{productId:1,quantity:2},{productId:5,quantity:1}]};
  const headers={cookie,origin:base,'content-type':'application/json','x-csrf-token':csrf,'idempotency-key':'order-test-key-00001'};
  const placed=await fetch(`${base}/api/orders`,{method:'POST',headers,body:JSON.stringify(payload)}),created=await placed.json();assert.equal(placed.status,201);assert.equal(created.order.payment_status,'cash_due');assert.equal(created.order.fulfilments.length,2);assert.equal(created.order.total_cents,60_900);
  const duplicate=await fetch(`${base}/api/orders`,{method:'POST',headers,body:JSON.stringify(payload)}),same=await duplicate.json();assert.equal(duplicate.status,200);assert.equal(same.order.id,created.order.id);
  const keyConflict=await fetch(`${base}/api/orders`,{method:'POST',headers,body:JSON.stringify({...payload,delivery:{...payload.delivery,address:'Different address, Nairobi'}})});assert.equal(keyConflict.status,409);
  const ownOrders=await fetch(`${base}/api/orders`,{headers:{cookie}});assert.equal((await ownOrders.json()).orders.length,1);
  const providerUnavailable=await fetch(`${base}/api/orders`,{method:'POST',headers:{...headers,'idempotency-key':'order-test-key-00002'},body:JSON.stringify({...payload,paymentMethod:'mpesa'})});assert.equal(providerUnavailable.status,503);
  const cardOrder=await fetch(`${base}/api/orders`,{method:'POST',headers:{...headers,'idempotency-key':'order-test-key-00003'},body:JSON.stringify({...payload,paymentMethod:'card',items:[{productId:2,quantity:1}]})});const card=await cardOrder.json();assert.equal(cardOrder.status,201);assert.equal(card.payment.status,'pending');
  const forged=await fetch(`${base}/api/webhooks/pesapal?OrderTrackingId=pesapal-wrong&OrderMerchantReference=${card.order.id}`);assert.equal(forged.status,404);
  const ipn=await fetch(`${base}/api/webhooks/pesapal?OrderTrackingId=pesapal-${card.order.id}&OrderMerchantReference=${card.order.id}&OrderNotificationType=IPNCHANGE`);assert.equal(ipn.status,200);
  const paid=(await fetch(`${base}/api/orders`,{headers:{cookie}}).then(r=>r.json())).orders.find(o=>o.id===card.order.id);assert.equal(paid.payment_status,'paid');assert.equal(paid.status,'confirmed');
  uncertainProvider=true;const uncertainPayload={...payload,paymentMethod:'card',items:[{productId:3,quantity:1}]},uncertainHeaders={...headers,'idempotency-key':'uncertain-provider-00001'};const uncertainResponse=await fetch(`${base}/api/orders`,{method:'POST',headers:uncertainHeaders,body:JSON.stringify(uncertainPayload)}),unknown=await uncertainResponse.json();assert.equal(uncertainResponse.status,202);assert.equal(unknown.payment.status,'unknown');const callCount=pesapalCalls;
  const uncertainRetry=await fetch(`${base}/api/orders`,{method:'POST',headers:uncertainHeaders,body:JSON.stringify(uncertainPayload)}),unknownAgain=await uncertainRetry.json();assert.equal(uncertainRetry.status,200);assert.equal(unknownAgain.payment.status,'unknown');assert.equal(pesapalCalls,callCount);
  const sellerA=randomUUID(),sellerB=randomUUID(),sellerSession=randomBytes(32).toString('base64url'),sellerCsrf=randomBytes(32).toString('base64url'),createdAt=new Date().toISOString();
  for(const [id,email]of [[sellerA,'seller-a@example.test'],[sellerB,'seller-b@example.test']])db.prepare("INSERT INTO users(id,name,email,phone,password_hash,role,created_at) VALUES(?,?,?,'254700000001','scrypt$salt$key','seller',?)").run(id,id,email,createdAt);
  db.prepare('UPDATE shops SET owner_user_id=? WHERE id=?').run(sellerA,'coast');db.prepare('UPDATE shops SET owner_user_id=? WHERE id=?').run(sellerB,'greenbasket');
  db.prepare('INSERT INTO sessions(token_hash,user_id,csrf_hash,expires_at,created_at) VALUES(?,?,?,?,?)').run(createHash('sha256').update(sellerSession).digest('hex'),sellerA,createHash('sha256').update(sellerCsrf).digest('hex'),new Date(Date.now()+60_000).toISOString(),createdAt);
  const sellerCookie=`sf_session=${sellerSession}; sf_csrf=${sellerCsrf}`,ownShop=await fetch(`${base}/api/seller/products?shopId=coast`,{headers:{cookie:sellerCookie}});assert.equal(ownShop.status,200);
  const otherShop=await fetch(`${base}/api/seller/products?shopId=greenbasket`,{headers:{cookie:sellerCookie}});assert.equal(otherShop.status,404);
  const otherWallet=await fetch(`${base}/api/seller/shops/greenbasket/wallet`,{headers:{cookie:sellerCookie}});assert.equal(otherWallet.status,404);
  const foreignEdit=await fetch(`${base}/api/seller/products/2`,{method:'PATCH',headers:{cookie:sellerCookie,origin:base,'content-type':'application/json','x-csrf-token':sellerCsrf},body:JSON.stringify({available:false})});assert.equal(foreignEdit.status,404);
  const addProduct=await fetch(`${base}/api/seller/products`,{method:'POST',headers:{cookie:sellerCookie,origin:base,'content-type':'application/json','x-csrf-token':sellerCsrf},body:JSON.stringify({shopId:'coast',name:'Test product',category:'Fruits',unit:'1 item',priceCents:12_500,stockQuantity:8,image:'photo-12345678'})});assert.equal(addProduct.status,201);
});

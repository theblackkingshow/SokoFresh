import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDatabase } from '../src/db.mjs';
import { createAppServer } from '../src/server.mjs';

test('Daraja callback matches secret path, pending checkout, amount and phone and is idempotent',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'sokofresh-daraja-')),db=createDatabase(join(dir,'callback.sqlite')),secret='s'.repeat(40);
  const daraja={configured:true,validateCallbackToken:value=>value===secret,initiateStk:async({orderId})=>({providerReference:`checkout-${orderId}`,merchantRequestId:'merchant-test'})};
  const app=createAppServer({db,env:{NODE_ENV:'test'},daraja,pesapal:{configured:false}});await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve));const base=`http://127.0.0.1:${app.address().port}`;
  t.after(async()=>{app.closeAllConnections();await new Promise(resolve=>app.close(resolve));db.close();rmSync(dir,{recursive:true,force:true})});
  const registered=await fetch(`${base}/api/auth/register`,{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify({name:'Payment Customer',email:'pay@example.test',phone:'0712345678',password:'Payment-Customer-Passphrase-1'})});const cookies=registered.headers.getSetCookie().map(v=>v.split(';')[0]),cookie=cookies.join('; '),csrf=decodeURIComponent(cookies.find(v=>v.startsWith('sf_csrf=')).slice(8));
  const orderResponse=await fetch(`${base}/api/orders`,{method:'POST',headers:{cookie,origin:base,'content-type':'application/json','x-csrf-token':csrf,'idempotency-key':'daraja-order-key-00001'},body:JSON.stringify({paymentMethod:'mpesa',mpesaPhone:'0712345678',delivery:{name:'Payment Customer',phone:'0712345678',address:'Kilimani, Nairobi'},items:[{productId:2,quantity:1}]})});const order=await orderResponse.json();assert.equal(orderResponse.status,201);
  const callback={Body:{stkCallback:{MerchantRequestID:'merchant-test',CheckoutRequestID:`checkout-${order.order.id}`,ResultCode:0,ResultDesc:'Success',CallbackMetadata:{Item:[{Name:'Amount',Value:313},{Name:'MpesaReceiptNumber',Value:'TEST123'},{Name:'PhoneNumber',Value:254712345678}]}}}};
  const callbackPath=`${base}/api/webhooks/daraja/${secret}/${order.order.id}`;
  const wrongToken=await fetch(`${base}/api/webhooks/daraja/${'x'.repeat(40)}/${order.order.id}`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(callback)});assert.equal(wrongToken.status,404);
  const first=await fetch(callbackPath,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(callback)});assert.equal(first.status,200);
  const second=await fetch(callbackPath,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(callback)});assert.equal(second.status,200);
  const saved=db.prepare('SELECT status FROM payments WHERE order_id=?').get(order.order.id);assert.equal(saved.status,'succeeded');assert.equal(db.prepare('SELECT COUNT(*) count FROM payment_events').get().count,1);
});

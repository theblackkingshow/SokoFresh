import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDatabase, createOrder, walletBalances } from '../src/db.mjs';
import { createAppServer } from '../src/server.mjs';

function addUser(db,id,role,email,phone){db.prepare('INSERT INTO users(id,name,email,phone,password_hash,role,created_at) VALUES(?,?,?,?,?,?,?)').run(id,id,email,phone,'scrypt$salt$key',role,new Date().toISOString())}
function addSession(db,userId){const token=randomBytes(32).toString('base64url'),csrf=randomBytes(32).toString('base64url'),now=new Date().toISOString();db.prepare('INSERT INTO sessions(token_hash,user_id,csrf_hash,expires_at,created_at) VALUES(?,?,?,?,?)').run(createHash('sha256').update(token).digest('hex'),userId,createHash('sha256').update(csrf).digest('hex'),new Date(Date.now()+60_000).toISOString(),now);return{cookie:`sf_session=${token}; sf_csrf=${csrf}`,csrf}}

test('rider completes a cash-on-delivery fulfilment and settlement credits seller pending balance',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'sokofresh-rider-')),db=createDatabase(join(dir,'rider.sqlite')),sellerId='seller-rider-test',customerId='customer-rider-test',riderId='rider-test';
  t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true})});addUser(db,sellerId,'seller','seller-rider@example.test','254700000001');addUser(db,customerId,'customer','customer-rider@example.test','254700000002');addUser(db,riderId,'rider','rider@example.test','254700000003');db.prepare('UPDATE shops SET owner_user_id=? WHERE id=\'coast\'').run(sellerId);db.prepare("INSERT INTO rider_profiles(user_id,vehicle_type,verification_status,is_available,verified_at,created_at,updated_at) VALUES(?,'bicycle','approved',1,?,?,?)").run(riderId,new Date().toISOString(),new Date().toISOString(),new Date().toISOString());
  const now=new Date().toISOString();let order;db.exec('BEGIN IMMEDIATE');try{order=createOrder(db,{customerId,idempotencyKey:'rider-order-test-00001',requestHash:'rider-request-hash',paymentMethod:'cash',delivery:{name:customerId,phone:'254700000002',address:'Kilimani, Nairobi'},items:[{productId:1,quantity:1}]});db.prepare("UPDATE orders SET status='confirmed',payment_status='cash_due' WHERE id=?").run(order.id);db.prepare("UPDATE order_fulfilments SET status='confirmed' WHERE order_id=?").run(order.id);db.exec('COMMIT')}catch(error){db.exec('ROLLBACK');throw error}
  const deliveryId=db.prepare('SELECT id FROM deliveries WHERE fulfilment_id=(SELECT id FROM order_fulfilments WHERE order_id=?)').get(order.id).id,sellerSession=addSession(db,sellerId),riderSession=addSession(db,riderId);
  const app=createAppServer({db,env:{NODE_ENV:'test'},daraja:{configured:false},pesapal:{configured:false}});await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve));const base=`http://127.0.0.1:${app.address().port}`;t.after(async()=>{app.closeAllConnections();await new Promise(resolve=>app.close(resolve))});
  const patch=async(path,session,body,method='PATCH')=>fetch(`${base}${path}`,{method,headers:{cookie:session.cookie,origin:base,'content-type':'application/json','x-csrf-token':session.csrf},body:JSON.stringify(body)});
  for(const status of ['accepted','preparing','ready_for_pickup']){const res=await patch(`/api/seller/fulfilments/${db.prepare('SELECT id FROM order_fulfilments WHERE order_id=?').get(order.id).id}`,sellerSession,{status});assert.equal(res.status,200)}
  const available=await fetch(`${base}/api/rider/jobs`,{headers:{cookie:riderSession.cookie}}).then(r=>r.json());assert.equal(available.available.length,1);assert.equal(available.available[0].due_cents,order.totalCents);
  const accepted=await patch(`/api/rider/deliveries/${deliveryId}/accept`,riderSession,{},'POST');assert.equal(accepted.status,200);
  assert.equal((await patch(`/api/rider/deliveries/${deliveryId}`,riderSession,{status:'out_for_delivery'})).status,200);
  const shortCash=await patch(`/api/rider/deliveries/${deliveryId}`,riderSession,{status:'delivered',cashCollectedCents:order.totalCents-100});assert.equal(shortCash.status,400);
  const completed=await patch(`/api/rider/deliveries/${deliveryId}`,riderSession,{status:'delivered',cashCollectedCents:order.totalCents});assert.equal(completed.status,200);
  assert.equal(db.prepare('SELECT status FROM orders WHERE id=?').get(order.id).status,'completed');assert.equal(db.prepare('SELECT payment_status FROM orders WHERE id=?').get(order.id).payment_status,'paid');assert.equal(walletBalances(db,'coast').pending,16_200);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDatabase } from '../src/db.mjs';
import { bootstrapAdmin, createAppServer } from '../src/server.mjs';

function sessionCookies(response){const parts=response.headers.getSetCookie().map(x=>x.split(';')[0]);return{cookie:parts.join('; '),csrf:decodeURIComponent(parts.find(x=>x.startsWith('sf_csrf=')).slice(8))}}

test('admin bootstrap, step-up controls, business approval and shop ownership are enforced',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'sokofresh-admin-')),db=createDatabase(join(dir,'admin.sqlite'));
  const adminPassword='Correct-Horse-Battery-Table-94';bootstrapAdmin(db,{BOOTSTRAP_ADMIN_EMAIL:'admin@example.test',BOOTSTRAP_ADMIN_PHONE:'0712345678',BOOTSTRAP_ADMIN_PASSWORD:adminPassword});
  const app=createAppServer({db,env:{NODE_ENV:'test'},daraja:{configured:false},pesapal:{configured:false}});await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve));const base=`http://127.0.0.1:${app.address().port}`;
  t.after(async()=>{app.closeAllConnections();await new Promise(resolve=>app.close(resolve));db.close();rmSync(dir,{recursive:true,force:true})});
  const adminLogin=await fetch(`${base}/api/auth/login`,{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify({email:'admin@example.test',password:adminPassword})});assert.equal(adminLogin.status,200);const admin=sessionCookies(adminLogin);
  const noStepUp=await fetch(`${base}/api/admin/settings`,{method:'PATCH',headers:{cookie:admin.cookie,origin:base,'content-type':'application/json','x-csrf-token':admin.csrf},body:JSON.stringify({defaultCommissionBps:1200})});assert.equal(noStepUp.status,403);
  const settings=await fetch(`${base}/api/admin/settings`,{headers:{cookie:admin.cookie}}).then(r=>r.json());assert.equal(settings.defaultCommissionBps,1000);
  const applicant=await fetch(`${base}/api/auth/register`,{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify({name:'Market Seller',email:'seller@example.test',phone:'0712345679',password:'Seller-Passphrase-2026!'})});assert.equal(applicant.status,201);const seller=sessionCookies(applicant);
  const apply=await fetch(`${base}/api/business-applications`,{method:'POST',headers:{cookie:seller.cookie,origin:base,'content-type':'application/json','x-csrf-token':seller.csrf},body:JSON.stringify({legalName:'Market Seller Shop'})});assert.equal(apply.status,201);const business=await apply.json();
  const review=await fetch(`${base}/api/admin/businesses/${business.id}`,{method:'PATCH',headers:{cookie:admin.cookie,origin:base,'content-type':'application/json','x-csrf-token':admin.csrf,'x-admin-password':adminPassword},body:JSON.stringify({status:'approved'})});assert.equal(review.status,200);
  const assign=await fetch(`${base}/api/admin/shops/assign`,{method:'POST',headers:{cookie:admin.cookie,origin:base,'content-type':'application/json','x-csrf-token':admin.csrf,'x-admin-password':adminPassword},body:JSON.stringify({shopId:'coast',ownerUserId:(await applicant.json()).user.id})});assert.equal(assign.status,200);
  const ownShops=await fetch(`${base}/api/seller/shops`,{headers:{cookie:seller.cookie}}).then(r=>r.json());assert.equal(ownShops.shops.length,2);
  const settingsChanged=await fetch(`${base}/api/admin/settings`,{method:'PATCH',headers:{cookie:admin.cookie,origin:base,'content-type':'application/json','x-csrf-token':admin.csrf,'x-admin-password':adminPassword},body:JSON.stringify({defaultCommissionBps:1200,serviceFeeBps:250})});assert.equal(settingsChanged.status,200);
  const updated=await fetch(`${base}/api/admin/settings`,{headers:{cookie:admin.cookie}}).then(r=>r.json());assert.equal(updated.defaultCommissionBps,1200);assert.equal(updated.serviceFeeBps,250);
  const commissionUrl=`${base}/api/admin/shops/coast/commission`,commissionHeaders={cookie:admin.cookie,origin:base,'content-type':'application/json','x-csrf-token':admin.csrf,'x-admin-password':adminPassword};const override=await fetch(commissionUrl,{method:'PATCH',headers:commissionHeaders,body:JSON.stringify({commissionBps:1500})});assert.equal(override.status,200);assert.equal(db.prepare('SELECT commission_bps FROM shops WHERE id=\'coast\'').get().commission_bps,1500);const reset=await fetch(commissionUrl,{method:'PATCH',headers:commissionHeaders,body:JSON.stringify({commissionBps:null})});assert.equal(reset.status,200);assert.equal(db.prepare('SELECT commission_bps FROM shops WHERE id=\'coast\'').get().commission_bps,null);
});

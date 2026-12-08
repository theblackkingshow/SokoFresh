import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDatabase, createOrder, completeOrder, releasePending, requestWithdrawal, walletBalances } from '../src/db.mjs';

test('delivered multi-shop order posts a balanced settlement and withdrawal reserves available funds',t=>{
  const dir=mkdtempSync(join(tmpdir(),'sokofresh-ledger-')),db=createDatabase(join(dir,'ledger.sqlite'));
  t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true})});
  db.prepare("INSERT INTO users(id,name,email,phone,password_hash,role,created_at) VALUES('customer-test','Test Customer','test@example.test','254712345678','scrypt$salt$key','customer',?)").run(new Date().toISOString());
  const order=(()=>{db.exec('BEGIN IMMEDIATE');try{const result=createOrder(db,{customerId:'customer-test',idempotencyKey:'ledger-order-00001',requestHash:'ledger-request-hash',paymentMethod:'cash',delivery:{name:'Test Customer',phone:'254712345678',address:'Kilimani, Nairobi'},items:[{productId:1,quantity:2},{productId:5,quantity:1}]});db.prepare("UPDATE orders SET status='delivered',payment_status='cash_due' WHERE id=?").run(result.id);completeOrder(db,result.id);db.exec('COMMIT');return result}catch(e){db.exec('ROLLBACK');throw e}})();
  assert.equal(order.totalCents,60_900);
  const transactions=db.prepare('SELECT id FROM ledger_transactions').all();assert.equal(transactions.length,1);
  const balanceCheck=db.prepare('SELECT SUM(CASE WHEN side=\'debit\' THEN amount_cents ELSE 0 END) debits,SUM(CASE WHEN side=\'credit\' THEN amount_cents ELSE 0 END) credits FROM ledger_entries WHERE transaction_id=?').get(transactions[0].id);assert.equal(balanceCheck.debits,60_900);assert.equal(balanceCheck.credits,60_900);
  const coastPending=walletBalances(db,'coast').pending,mamaPending=walletBalances(db,'mama-njeri').pending;
  assert.equal(coastPending,32_400);assert.equal(mamaPending,8_100);
  db.exec('BEGIN IMMEDIATE');releasePending(db,'coast',coastPending,'release:coast:001');db.exec('COMMIT');
  const methodId='payout-method-test';db.prepare("INSERT INTO payout_methods(id,shop_id,type,label,destination_encrypted,verified_at,created_at) VALUES(?,?,'mpesa','Verified test destination','ciphertext',?,?)").run(methodId,'coast',new Date().toISOString(),new Date().toISOString());
  db.exec('BEGIN IMMEDIATE');const withdrawal=requestWithdrawal(db,{shopId:'coast',payoutMethodId:methodId,amountCents:10_000,idempotencyKey:'withdrawal-test-00001'});db.exec('COMMIT');
  assert.equal(withdrawal.status,'pending');assert.equal(walletBalances(db,'coast').available,22_400);assert.equal(walletBalances(db,'coast').reserved,10_000);
});

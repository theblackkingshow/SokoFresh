import test from 'node:test';
import assert from 'node:assert/strict';
import { assertTransition, balancedPostings, calculateCommission, calculateOrder, calculateSettlement, normalizeKenyanPhone, withdrawalAllowed } from '../src/domain.mjs';

test('order totals use integer minor units and configured fees',()=>{
  const result=calculateOrder([{productId:1,quantity:2},{productId:2,quantity:1}],new Map([[1,{priceCents:18_000}],[2,{priceCents:9_000}]]),{deliveryFee:15_000,serviceRateBps:200,freeDeliveryCents:200_000});
  assert.deepEqual(result,{subtotalCents:45_000,deliveryCents:15_000,serviceCents:900,totalCents:60_900});
});

test('order totals reject duplicate lines, invalid quantities, and unknown products',()=>{
  const prices=new Map([[1,{priceCents:100}]]);
  assert.throws(()=>calculateOrder([{productId:1,quantity:1},{productId:1,quantity:1}],prices));
  assert.throws(()=>calculateOrder([{productId:1,quantity:0}],prices));
  assert.throws(()=>calculateOrder([{productId:2,quantity:1}],prices));
});

test('commission and settlement calculations stay in integer cents',()=>{
  assert.equal(calculateCommission(10_005,1_000),1_001);
  assert.deepEqual(calculateSettlement(10_000,1_000,200),{grossCents:10_000,commissionCents:1_000,paymentFeeCents:200,netCents:8_800});
  assert.throws(()=>calculateSettlement(100,1_000,100));
});

test('ledger postings must balance and be positive',()=>{
  assert.deepEqual(balancedPostings([{accountCode:'cash',side:'debit',amountCents:700},{accountCode:'revenue',side:'credit',amountCents:700}]),{debits:700,credits:700});
  assert.throws(()=>balancedPostings([{accountCode:'cash',side:'debit',amountCents:700},{accountCode:'revenue',side:'credit',amountCents:699}]));
  assert.throws(()=>balancedPostings([{accountCode:'cash',side:'debit',amountCents:0},{accountCode:'revenue',side:'credit',amountCents:0}]));
});

test('withdrawal eligibility blocks negative, small, and over-balance requests',()=>{
  assert.equal(withdrawalAllowed(100_000,50_000),true);
  assert.equal(withdrawalAllowed(100_000,-1),false);
  assert.equal(withdrawalAllowed(100_000,9_999),false);
  assert.equal(withdrawalAllowed(100_000,100_001),false);
});

test('Kenyan mobile numbers normalize to E.164 digits',()=>{
  assert.equal(normalizeKenyanPhone('0712 345 678'),'254712345678');
  assert.equal(normalizeKenyanPhone('+254 712 345 678'),'254712345678');
  assert.throws(()=>normalizeKenyanPhone('12345'));
});

test('order state machine rejects skipped or terminal transitions',()=>{
  assert.equal(assertTransition('confirmed','accepted'),true);
  assert.throws(()=>assertTransition('confirmed','delivered'));
  assert.throws(()=>assertTransition('completed','cancelled'));
});

import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { calculateOrder, balancedPostings } from './domain.mjs';

export function createDatabase(path = process.env.DATABASE_PATH || './data/sokofresh.sqlite') {
  const file = resolve(path);
  mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file, { timeout: 5000 });
  db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;');
  migrate(db);
  seed(db);
  return db;
}

function migrate(db) {
  const version=db.prepare('PRAGMA user_version').get().user_version;
  if(version<1)db.exec(`BEGIN IMMEDIATE;
    CREATE TABLE users (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      phone TEXT NOT NULL, password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('customer','seller','rider','admin')),
      verified_at TEXT, created_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE sessions (
      token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      csrf_hash TEXT NOT NULL, expires_at TEXT NOT NULL, created_at TEXT NOT NULL
    ) STRICT;
    CREATE INDEX sessions_user_id ON sessions(user_id);
    CREATE TABLE shops (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', image TEXT NOT NULL,
      owner_user_id TEXT REFERENCES users(id), is_approved INTEGER NOT NULL DEFAULT 0 CHECK(is_approved IN (0,1)),
      commission_bps INTEGER CHECK(commission_bps BETWEEN 0 AND 10000), created_at TEXT NOT NULL
    ) STRICT;
    CREATE INDEX shops_owner ON shops(owner_user_id);
    CREATE TABLE products (
      id INTEGER PRIMARY KEY, shop_id TEXT NOT NULL REFERENCES shops(id), name TEXT NOT NULL,
      category TEXT NOT NULL, unit TEXT NOT NULL, price_cents INTEGER NOT NULL CHECK(price_cents >= 0),
      image TEXT NOT NULL, available INTEGER NOT NULL DEFAULT 1 CHECK(available IN (0,1)),
      stock_quantity INTEGER NOT NULL DEFAULT 100 CHECK(stock_quantity >= 0), created_at TEXT NOT NULL
    ) STRICT;
    CREATE INDEX products_shop_category ON products(shop_id, category, available);
    CREATE TABLE orders (
      id TEXT PRIMARY KEY, customer_id TEXT NOT NULL REFERENCES users(id), idempotency_key TEXT NOT NULL,
      status TEXT NOT NULL, payment_method TEXT NOT NULL CHECK(payment_method IN ('mpesa','card','cash')),
      payment_status TEXT NOT NULL, subtotal_cents INTEGER NOT NULL, delivery_cents INTEGER NOT NULL,
      service_cents INTEGER NOT NULL, total_cents INTEGER NOT NULL,
      customer_name TEXT NOT NULL, customer_phone TEXT NOT NULL, delivery_address TEXT NOT NULL,
      delivery_notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      UNIQUE(customer_id,idempotency_key)
    ) STRICT;
    CREATE INDEX orders_customer_created ON orders(customer_id, created_at DESC);
    CREATE TABLE order_fulfilments (
      id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id), shop_id TEXT NOT NULL REFERENCES shops(id),
      status TEXT NOT NULL, subtotal_cents INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      UNIQUE(order_id,shop_id)
    ) STRICT;
    CREATE INDEX fulfilments_shop_status ON order_fulfilments(shop_id,status);
    CREATE TABLE order_items (
      id INTEGER PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id), fulfilment_id TEXT NOT NULL REFERENCES order_fulfilments(id),
      product_id INTEGER NOT NULL REFERENCES products(id), product_name TEXT NOT NULL, unit TEXT NOT NULL,
      unit_price_cents INTEGER NOT NULL, quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 100), line_total_cents INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE payments (
      id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id), provider TEXT NOT NULL,
      provider_reference TEXT UNIQUE, idempotency_key TEXT NOT NULL UNIQUE, status TEXT NOT NULL,
      amount_cents INTEGER NOT NULL CHECK(amount_cents > 0), metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE payment_events (
      id TEXT PRIMARY KEY, payment_id TEXT NOT NULL REFERENCES payments(id), provider_event_id TEXT NOT NULL UNIQUE,
      event_type TEXT NOT NULL, payload_hash TEXT NOT NULL, created_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE ledger_accounts (
      code TEXT PRIMARY KEY, shop_id TEXT REFERENCES shops(id), name TEXT NOT NULL,
      account_type TEXT NOT NULL CHECK(account_type IN ('asset','liability','equity','income','expense')),
      normal_side TEXT NOT NULL CHECK(normal_side IN ('debit','credit')), created_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE ledger_transactions (
      id TEXT PRIMARY KEY, reference TEXT NOT NULL UNIQUE, kind TEXT NOT NULL,
      related_order_id TEXT REFERENCES orders(id), related_withdrawal_id TEXT,
      memo TEXT NOT NULL, created_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE ledger_entries (
      id INTEGER PRIMARY KEY, transaction_id TEXT NOT NULL REFERENCES ledger_transactions(id),
      account_code TEXT NOT NULL REFERENCES ledger_accounts(code), side TEXT NOT NULL CHECK(side IN ('debit','credit')),
      amount_cents INTEGER NOT NULL CHECK(amount_cents > 0), created_at TEXT NOT NULL
    ) STRICT;
    CREATE INDEX ledger_entries_account ON ledger_entries(account_code,created_at);
    CREATE TABLE payout_methods (
      id TEXT PRIMARY KEY, shop_id TEXT NOT NULL REFERENCES shops(id), type TEXT NOT NULL CHECK(type IN ('mpesa','bank')),
      label TEXT NOT NULL, destination_encrypted TEXT NOT NULL, verified_at TEXT, created_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE withdrawals (
      id TEXT PRIMARY KEY, shop_id TEXT NOT NULL REFERENCES shops(id), payout_method_id TEXT NOT NULL REFERENCES payout_methods(id),
      amount_cents INTEGER NOT NULL CHECK(amount_cents > 0), fee_cents INTEGER NOT NULL DEFAULT 0 CHECK(fee_cents >= 0),
      status TEXT NOT NULL CHECK(status IN ('pending','processing','successful','failed','reversed','cancelled')),
      idempotency_key TEXT NOT NULL UNIQUE, provider_reference TEXT UNIQUE, failure_reason TEXT,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE platform_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL) STRICT;
    CREATE TABLE audit_logs (
      id INTEGER PRIMARY KEY, actor_user_id TEXT REFERENCES users(id), action TEXT NOT NULL,
      entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, details_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE reviews (
      id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id), customer_id TEXT NOT NULL REFERENCES users(id),
      shop_id TEXT NOT NULL REFERENCES shops(id), rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
      body TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, UNIQUE(order_id,shop_id)
    ) STRICT;
    CREATE TABLE addresses (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), label TEXT NOT NULL,
      recipient_name TEXT NOT NULL, phone TEXT NOT NULL, address TEXT NOT NULL, is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE refunds (
      id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id), payment_id TEXT REFERENCES payments(id),
      amount_cents INTEGER NOT NULL CHECK(amount_cents > 0), status TEXT NOT NULL, reason TEXT NOT NULL,
      provider_reference TEXT UNIQUE, idempotency_key TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE deliveries (
      id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id), fulfilment_id TEXT REFERENCES order_fulfilments(id),
      rider_user_id TEXT REFERENCES users(id), status TEXT NOT NULL, fee_cents INTEGER NOT NULL,
      assigned_at TEXT, collected_at TEXT, delivered_at TEXT, created_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE notifications (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), channel TEXT NOT NULL,
      kind TEXT NOT NULL, payload_json TEXT NOT NULL, sent_at TEXT, created_at TEXT NOT NULL
    ) STRICT;
    CREATE INDEX notifications_user ON notifications(user_id,created_at DESC);
    CREATE TABLE businesses (
      id TEXT PRIMARY KEY, owner_user_id TEXT NOT NULL REFERENCES users(id), legal_name TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected')), created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    ) STRICT;
    INSERT INTO ledger_accounts(code,name,account_type,normal_side,created_at) VALUES
      ('platform:cash_clearing','Payment clearing','asset','debit',datetime('now')),
      ('platform:commission_income','Commission income','income','credit',datetime('now')),
      ('platform:delivery_income','Delivery income','income','credit',datetime('now')),
      ('platform:service_income','Service fee income','income','credit',datetime('now')),
      ('platform:payout_clearing','Payout clearing','asset','debit',datetime('now'));
    INSERT INTO platform_settings(key,value,updated_at) VALUES
      ('default_commission_bps','1000',datetime('now')),
      ('delivery_fee_cents','15000',datetime('now')),
      ('service_fee_bps','200',datetime('now')),
      ('free_delivery_threshold_cents','200000',datetime('now'));
    PRAGMA user_version=1;
  COMMIT;`);
  if(db.prepare('PRAGMA user_version').get().user_version<2)db.exec(`BEGIN IMMEDIATE; ALTER TABLE orders ADD COLUMN request_hash TEXT; PRAGMA user_version=2; COMMIT;`);
  if(db.prepare('PRAGMA user_version').get().user_version<3)db.exec(`BEGIN IMMEDIATE;
    ALTER TABLE order_fulfilments ADD COLUMN due_cents INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE deliveries ADD COLUMN cash_collected_cents INTEGER NOT NULL DEFAULT 0;
    CREATE UNIQUE INDEX deliveries_one_per_fulfilment ON deliveries(fulfilment_id);
    CREATE TABLE rider_profiles(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,vehicle_type TEXT NOT NULL,verification_status TEXT NOT NULL CHECK(verification_status IN ('pending','approved','rejected')),is_available INTEGER NOT NULL DEFAULT 0 CHECK(is_available IN (0,1)),verified_at TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL) STRICT;
    PRAGMA user_version=3; COMMIT;`);
}

function seed(db) {
  const catalog = JSON.parse(readFileSync(new URL('../data/catalog.json', import.meta.url), 'utf8'));
  const now = new Date().toISOString();
  const shopCount = db.prepare('SELECT COUNT(*) AS count FROM shops').get().count;
  if (shopCount === 0) {
    const addShop = db.prepare('INSERT INTO shops(id,name,description,image,is_approved,created_at) VALUES(?,?,?,?,1,?)');
    const addProduct = db.prepare('INSERT INTO products(id,shop_id,name,category,unit,price_cents,image,created_at) VALUES(?,?,?,?,?,?,?,?)');
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const shop of catalog.vendors) {
        addShop.run(shop.id, shop.name, shop.type, shop.image, now);
        db.prepare('INSERT INTO ledger_accounts(code,shop_id,name,account_type,normal_side,created_at) VALUES(?,?,?,\'liability\',\'credit\',?)').run(`vendor:${shop.id}:available`, shop.id, `${shop.name} available wallet`, now);
        db.prepare('INSERT INTO ledger_accounts(code,shop_id,name,account_type,normal_side,created_at) VALUES(?,?,?,\'liability\',\'credit\',?)').run(`vendor:${shop.id}:pending`, shop.id, `${shop.name} pending wallet`, now);
        db.prepare('INSERT INTO ledger_accounts(code,shop_id,name,account_type,normal_side,created_at) VALUES(?,?,?,\'liability\',\'credit\',?)').run(`vendor:${shop.id}:reserved`, shop.id, `${shop.name} reserved wallet`, now);
      }
      for (const product of catalog.products) addProduct.run(product.id, product.vendor, product.name, product.category, product.unit, Math.round(product.price * 100), product.image, now);
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  }
}

export function postLedger(db, { reference, kind, orderId = null, withdrawalId = null, memo, postings }) {
  balancedPostings(postings);
  const now = new Date().toISOString(), txId = crypto.randomUUID();
  db.prepare('INSERT INTO ledger_transactions(id,reference,kind,related_order_id,related_withdrawal_id,memo,created_at) VALUES(?,?,?,?,?,?,?)')
    .run(txId, reference, kind, orderId, withdrawalId, memo, now);
  const insert = db.prepare('INSERT INTO ledger_entries(transaction_id,account_code,side,amount_cents,created_at) VALUES(?,?,?,?,?)');
  for (const entry of postings) insert.run(txId, entry.accountCode, entry.side, entry.amountCents, now);
  return txId;
}

export function walletBalances(db, shopId) {
  const rows = db.prepare(`SELECT a.code,a.normal_side,
    COALESCE(SUM(CASE WHEN e.side=a.normal_side THEN e.amount_cents ELSE -e.amount_cents END),0) AS balance_cents
    FROM ledger_accounts a LEFT JOIN ledger_entries e ON e.account_code=a.code
    WHERE a.shop_id=? GROUP BY a.code,a.normal_side`).all(shopId);
  return Object.fromEntries(rows.map(row => [row.code.split(':').at(-1), row.balance_cents]));
}

export function createOrder(db, { customerId, idempotencyKey, requestHash, items, delivery, paymentMethod }) {
  const now = new Date().toISOString();
  const priceMap = new Map();
  for (const item of items) {
    const product = db.prepare('SELECT id,shop_id,price_cents,stock_quantity,available,name,unit FROM products WHERE id=?').get(Number(item.productId));
    if (!product || !product.available || product.stock_quantity < Number(item.quantity)) throw new Error(`Product ${item.productId} is unavailable or out of stock`);
    priceMap.set(product.id, { priceCents: product.price_cents, shopId: product.shop_id, name: product.name, unit: product.unit });
  }
  const settings = Object.fromEntries(db.prepare('SELECT key,value FROM platform_settings').all().map(x => [x.key, Number(x.value)]));
  const totals = calculateOrder(items, priceMap, { deliveryFee: settings.delivery_fee_cents, serviceRateBps: settings.service_fee_bps, freeDeliveryCents: settings.free_delivery_threshold_cents });
  const orderId = crypto.randomUUID();
  db.prepare(`INSERT INTO orders(id,customer_id,idempotency_key,request_hash,status,payment_method,payment_status,subtotal_cents,delivery_cents,service_cents,total_cents,customer_name,customer_phone,delivery_address,delivery_notes,created_at,updated_at)
    VALUES(?,?,?,?,'awaiting_payment',?,'pending',?,?,?,?,?,?,?,?,?,?)`)
    .run(orderId, customerId, idempotencyKey, requestHash, paymentMethod, totals.subtotalCents, totals.deliveryCents, totals.serviceCents, totals.totalCents,
      delivery.name, delivery.phone, delivery.address, delivery.notes || '', now, now);
  const grouped = new Map();
  for (const item of items) { const p = priceMap.get(Number(item.productId)); const list = grouped.get(p.shopId) || []; list.push({ ...item, productId: Number(item.productId), product: p }); grouped.set(p.shopId, list); }
  const shopIds=[...grouped.keys()],sharedFees=totals.deliveryCents+totals.serviceCents,feeShare=Math.floor(sharedFees/shopIds.length),feeRemainder=sharedFees%shopIds.length;
  for (const [index,shopId] of shopIds.entries()) {
    const lines=grouped.get(shopId);
    const fulfilmentId = crypto.randomUUID(), shopSubtotal = lines.reduce((sum,x) => sum + x.product.priceCents * Number(x.quantity), 0);
    const dueCents=shopSubtotal+feeShare+(index===0?feeRemainder:0);
    db.prepare('INSERT INTO order_fulfilments(id,order_id,shop_id,status,subtotal_cents,created_at,updated_at,due_cents) VALUES(?,?,?,\'awaiting_payment\',?,?,?,?)').run(fulfilmentId, orderId, shopId, shopSubtotal, now, now, dueCents);
    db.prepare("INSERT INTO deliveries(id,order_id,fulfilment_id,status,fee_cents,created_at) VALUES(?,?,?,'pending',0,?)").run(crypto.randomUUID(),orderId,fulfilmentId,now);
    for (const line of lines) {
      const q = Number(line.quantity);
      db.prepare('INSERT INTO order_items(order_id,fulfilment_id,product_id,product_name,unit,unit_price_cents,quantity,line_total_cents) VALUES(?,?,?,?,?,?,?,?)').run(orderId, fulfilmentId, line.productId, line.product.name, line.product.unit, line.product.priceCents, q, line.product.priceCents*q);
      const changed = db.prepare('UPDATE products SET stock_quantity=stock_quantity-? WHERE id=? AND stock_quantity>=? AND available=1').run(q, line.productId, q).changes;
      if (!changed) throw new Error(`Product ${line.productId} stock changed; refresh your basket`);
    }
  }
  const paymentId = crypto.randomUUID();
  db.prepare('INSERT INTO payments(id,order_id,provider,idempotency_key,status,amount_cents,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)')
    .run(paymentId, orderId, paymentMethod === 'cash' ? 'cash_on_delivery' : paymentMethod, `payment:${idempotencyKey}`, paymentMethod === 'cash' ? 'cash_due' : 'pending', totals.totalCents, now, now);
  return { id: orderId, paymentId, status: 'awaiting_payment', paymentStatus: paymentMethod === 'cash' ? 'cash_due' : 'pending', ...totals };
}

export function completeOrder(db, orderId) {
  const order = db.prepare('SELECT * FROM orders WHERE id=?').get(orderId);
  if (!order || order.status!=='delivered' || !['paid','cash_due'].includes(order.payment_status)) throw new Error('Only a delivered and paid or cash-on-delivery order can be settled');
  const fulfils = db.prepare(`SELECT f.shop_id,f.subtotal_cents,s.commission_bps FROM order_fulfilments f JOIN shops s ON s.id=f.shop_id WHERE f.order_id=?`).all(orderId);
  const defaultRate = Number(db.prepare("SELECT value FROM platform_settings WHERE key='default_commission_bps'").get().value);
  const postings=[{accountCode:'platform:cash_clearing',side:'debit',amountCents:order.total_cents}];
  for (const f of fulfils) {
    const commission = Math.round(f.subtotal_cents * (f.commission_bps ?? defaultRate) / 10_000), net = f.subtotal_cents - commission;
    if(net)postings.push({accountCode:`vendor:${f.shop_id}:pending`,side:'credit',amountCents:net});
    if(commission)postings.push({accountCode:'platform:commission_income',side:'credit',amountCents:commission});
  }
  if(order.delivery_cents)postings.push({accountCode:'platform:delivery_income',side:'credit',amountCents:order.delivery_cents});
  if(order.service_cents)postings.push({accountCode:'platform:service_income',side:'credit',amountCents:order.service_cents});
  postLedger(db,{reference:`sale:${orderId}`,kind:'sale_earned',orderId,memo:'Marketplace settlement for delivered order',postings});
  db.prepare("UPDATE orders SET status='completed',payment_status='paid',updated_at=? WHERE id=?").run(new Date().toISOString(),orderId);
  db.prepare("UPDATE payments SET status='succeeded',updated_at=? WHERE order_id=? AND provider='cash_on_delivery' AND status='cash_due'").run(new Date().toISOString(),orderId);
}

export function releasePending(db, shopId, amountCents, reference) {
  const balances = walletBalances(db, shopId);
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0 || balances.pending < amountCents) throw new Error('Insufficient pending balance');
  postLedger(db, { reference, kind: 'settlement_release', memo: 'Release vendor earnings to available balance', postings: [
    { accountCode: `vendor:${shopId}:pending`, side: 'debit', amountCents },
    { accountCode: `vendor:${shopId}:available`, side: 'credit', amountCents }
  ] });
}

export function requestWithdrawal(db, { shopId, payoutMethodId, amountCents, feeCents = 0, idempotencyKey }) {
  const method = db.prepare('SELECT id,verified_at FROM payout_methods WHERE id=? AND shop_id=?').get(payoutMethodId, shopId);
  if (!method?.verified_at) throw new Error('Payout destination must be verified');
  const available = walletBalances(db, shopId).available || 0;
  if (!Number.isSafeInteger(amountCents) || !Number.isSafeInteger(feeCents) || feeCents<0 || feeCents>amountCents || amountCents < 10_000 || amountCents + feeCents > available) throw new Error('Withdrawal exceeds available balance or minimum amount');
  const id = crypto.randomUUID(), now = new Date().toISOString();
  db.prepare("INSERT INTO withdrawals(id,shop_id,payout_method_id,amount_cents,fee_cents,status,idempotency_key,created_at,updated_at) VALUES(?,?,?,?,?,'pending',?,?,?)")
    .run(id, shopId, payoutMethodId, amountCents, feeCents, idempotencyKey, now, now);
  postLedger(db, { reference: `withdrawal:reserve:${id}`, kind: 'withdrawal_reserved', withdrawalId: id, memo: 'Reserve vendor funds for withdrawal', postings: [
    { accountCode: `vendor:${shopId}:available`, side: 'debit', amountCents: amountCents + feeCents },
    { accountCode: `vendor:${shopId}:reserved`, side: 'credit', amountCents: amountCents + feeCents }
  ] });
  return { id, amountCents, feeCents, netCents: amountCents - feeCents, status: 'pending' };
}

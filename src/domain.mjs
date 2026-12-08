export const ORDER_TRANSITIONS = Object.freeze({
  awaiting_payment: ['confirmed', 'cancelled', 'payment_failed'],
  payment_failed: ['awaiting_payment', 'cancelled'],
  confirmed: ['accepted', 'rejected', 'cancelled'],
  accepted: ['preparing', 'cancelled'],
  preparing: ['ready_for_pickup', 'cancelled'],
  ready_for_pickup: ['rider_assigned', 'out_for_delivery'],
  rider_assigned: ['out_for_delivery'],
  out_for_delivery: ['delivered'],
  delivered: ['completed'],
  completed: [], rejected: [], cancelled: [], refunded: []
});

export function assertTransition(from, to) {
  if (!ORDER_TRANSITIONS[from]?.includes(to)) throw new Error(`Invalid order transition: ${from} -> ${to}`);
  return true;
}

export function calculateOrder(items, priceMap, { deliveryFee = 150, serviceRateBps = 200, freeDeliveryCents = 200_000 } = {}) {
  if (!Array.isArray(items) || items.length < 1 || items.length > 50) throw new Error('Order must contain between 1 and 50 distinct products');
  const seen = new Set();
  let subtotalCents = 0;
  for (const item of items) {
    const id = Number(item.productId), quantity = Number(item.quantity), product = priceMap.get(id);
    if (!Number.isSafeInteger(id) || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100 || !product) throw new Error('Invalid or unavailable product quantity');
    if (seen.has(id)) throw new Error('Duplicate product lines are not allowed');
    seen.add(id);
    const price = Number(product.priceCents);
    if (!Number.isSafeInteger(price) || price < 0 || price * quantity > Number.MAX_SAFE_INTEGER) throw new Error('Invalid product price');
    subtotalCents += price * quantity;
  }
  const deliveryCents = subtotalCents >= freeDeliveryCents ? 0 : deliveryFee;
  const serviceCents = Math.round(subtotalCents * serviceRateBps / 1_000_000) * 100;
  return { subtotalCents, deliveryCents, serviceCents, totalCents: subtotalCents + deliveryCents + serviceCents };
}

export function calculateCommission(grossCents, rateBps) {
  if (!Number.isSafeInteger(grossCents) || grossCents < 0 || !Number.isInteger(rateBps) || rateBps < 0 || rateBps > 10_000) throw new Error('Invalid commission inputs');
  return Math.round(grossCents * rateBps / 10_000);
}

export function normalizeKenyanPhone(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  if (/^0[17]\d{8}$/.test(digits)) return `254${digits.slice(1)}`;
  if (/^254[17]\d{8}$/.test(digits)) return digits;
  if (/^[17]\d{8}$/.test(digits)) return `254${digits}`;
  throw new Error('Enter a valid Kenyan mobile number');
}

export function balancedPostings(postings) {
  if (!Array.isArray(postings) || postings.length < 2) throw new Error('A journal transaction needs at least two postings');
  let debits = 0, credits = 0;
  for (const entry of postings) {
    const amount = Number(entry.amountCents);
    if (!entry.accountCode || !Number.isSafeInteger(amount) || amount <= 0) throw new Error('Invalid ledger posting');
    if (entry.side === 'debit') debits += amount;
    else if (entry.side === 'credit') credits += amount;
    else throw new Error('Ledger side must be debit or credit');
  }
  if (debits !== credits) throw new Error(`Unbalanced ledger transaction: debits ${debits}, credits ${credits}`);
  return { debits, credits };
}

export function withdrawalAllowed(availableCents, requestCents, minimumCents = 10_000) {
  return Number.isSafeInteger(availableCents) && Number.isSafeInteger(requestCents) && requestCents >= minimumCents && requestCents <= availableCents;
}

export function calculateSettlement(grossCents, commissionRateBps, paymentFeeCents = 0) {
  const commissionCents = calculateCommission(grossCents, commissionRateBps);
  if (!Number.isSafeInteger(paymentFeeCents) || paymentFeeCents < 0 || commissionCents + paymentFeeCents > grossCents) throw new Error('Invalid settlement deductions');
  return { grossCents, commissionCents, paymentFeeCents, netCents: grossCents - commissionCents - paymentFeeCents };
}

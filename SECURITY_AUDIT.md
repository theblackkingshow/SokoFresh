# Security audit

**Review date:** 8 December 2026 (Africa/Nairobi)
**Scope:** source in this workspace. This is an engineering review, not a penetration test or compliance opinion.

## Implemented controls

- Passwords are salted and hashed with Node's scrypt; raw passwords are not stored.
- Session identifiers are 256-bit random values. Only their SHA-256 digests are stored. Cookies are HttpOnly, SameSite=Strict, and gain Secure in production. Logout removes the server session.
- Mutations require a double-submit CSRF token bound to the server session and same-host Origin check.
- Seller and admin routes check roles on the server; seller product, order, wallet, payout-method, and withdrawal queries are scoped by owned shop.
- SQL is parameterized. Request bodies are bounded; catalog/order inputs and phone numbers are validated.
- Server totals and inventory are rechecked in an immediate SQLite transaction. Idempotency keys are unique for orders, payments, and withdrawals.
- Ledger rows are append-only through the application, use integer cents, and require balanced debit/credit postings. Wallet balances are derived from ledger entries.
- Card number/CVV fields have been removed. Pesapal redirects to its hosted checkout and IPN handling queries provider status server-side before confirming payment.
- M-PESA credentials remain server-side. Daraja STK callbacks require a high-entropy callback path and must match a pending provider checkout plus amount and phone.
- Provider submission timeouts are treated as uncertain, not automatically failed; the order key is bound to a request digest, inventory remains reserved, and retries cannot silently change the order payload.
- Response headers include CSP, frame denial, content sniffing protection, and a restrictive permissions policy. UI data inserted into HTML is escaped.
- Environment files and SQLite database files are ignored by Git.

## High-priority outstanding risks

1. **SQLite is single-process development storage.** No PostgreSQL migration, multi-instance locking strategy, managed backups, restore test, or database network boundary is implemented.
2. **Identity assurance is incomplete.** No email/phone verification, password reset, MFA, account recovery, login lockout, or notification provider exists. Admin bootstrap credentials are plaintext environment inputs and require a deployment secret manager.
3. **Daraja callback has no provider signature.** A random callback path plus matching pending CheckoutRequestID, phone, and amount is used. If the URL leaks, callback spoofing remains possible; reconcile live payments with Safaricom and add an approved independent status query/reconciliation flow before production.
4. **Payouts are not executable.** Payout destination encryption is implemented for collection, but destination verification, provider sends, callback authentication, failure release, reversals, and admin dual control are incomplete. No withdrawal can be marked successful through the app.
5. **Financial lifecycle is partial.** Delivery completion in the rider workflow posts the tested ledger settlement. Refunds, disputes, chargebacks, payment processing fees, reconciliation, immutable admin adjustments, and periodic settlement are not implemented.
6. **Operational protections are incomplete.** Rate limiting is in-memory and per-process; there is no durable distributed limit, email/SMS queue, structured external monitoring, alerting, file upload flow, or dependency scanning pipeline.
7. **Authorization scope is partial.** Rider role boundaries exist, but document/KYC verification and granular permissions do not. Business approval does not replace KYC/verification. Sample shop assignment remains an admin operation without a complete onboarding verification process.
8. **No production hardening review.** No independent penetration test, threat model sign-off, privacy/data-retention review, PCI/Safaricom certification, or regulatory assessment has been performed.

## Production gate

Keep provider modes in sandbox and do not launch live payouts until the outstanding identity, database, callback reconciliation, ledger lifecycle, operational, legal, and independent security-review work is complete. Never enter live card data on SokoFresh; card handling belongs on Pesapal's hosted page.

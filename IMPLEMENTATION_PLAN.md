# SokoFresh implementation plan and progress

## Phase 1 — Audit and baseline: complete

The original workspace was a static prototype with no server, database, package scripts, or tests. The 8-shop/24-product catalog and UI interactions were retained. See `PROJECT_AUDIT.md`.

## Phase 2 — Authoritative core: partial

Implemented a Node 24 HTTP API, versioned SQLite migrations, seeded catalog, scrypt password hashing, opaque server-side sessions, CSRF and same-origin checks, customer registration/login, server catalog, price/stock-checked multi-shop order creation, parent orders plus shop fulfilments, payment records, server order history, and role-scoped seller operations. Browser account/order/inventory state is no longer stored in local storage; only the basket is.

Still needed: email/phone verification, password recovery/MFA, PostgreSQL and ORM migration, product image upload/storage, addresses CRUD, product moderation, order cancellation/refunds, and thorough concurrency/race tests.

## Phase 3 — Financial integrity: partial

Implemented integer-cent pricing, basis-point commission settings (platform default and per shop), balanced immutable ledger transaction/posting tables, delivered-order settlement primitive, pending-to-available release, ledger-derived wallet balances, encrypted payout destination storage, and atomic idempotent withdrawal reservation/cancellation. Financial domain and ledger integration tests pass.

Still needed: connect order settlement to a verified delivery completion, payment processor fees, configurable settlement policy/worker, payout provider adapters/callbacks and verification, reversal/reconciliation workflow, financial statements, withdrawals UI, and broader concurrent withdrawal tests.

## Phase 4 — Provider boundaries: partial

Implemented a Daraja OAuth/STK Push adapter and secret-path callback matching a pending order, phone and amount. Implemented Pesapal API 3.0 hosted card checkout and IPN-triggered provider status lookup. Provider credentials are blank by default; unavailable providers are rejected. Uncertain provider submissions remain `unknown` and keep stock reserved for reconciliation. Mocked adapter tests pass; no external sandbox requests were made.

Still needed: provider account onboarding, live approval, independently reconciled Daraja status/settlement, refund APIs, payout APIs, credentials, sandbox transactions and production reconciliation procedures.

## Phase 5 — Marketplace workflows: partial

Implemented customer signup, browsing, cart, checkout, order history/reorder, business application, admin approval/assignment primitives, seller product availability/price/stock/product creation API, and seller fulfilment status transitions. Multi-shop orders have separate fulfilment rows.

Implemented a seller product create/edit/availability/inventory UI, admin business approval, platform and per-shop commission configuration, payout destination review, and pending-withdrawal cancellation UI. These controls are API-backed and admin financial/business changes require password step-up.

Still needed: full fulfilment state machine, reviews/favourites, cancellation/refund rules, GPS/routing and rider KYC, notifications, and complete admin order/product/customer management.

## Phase 6 — Frontend integration: partial

Storefront, login/register, checkout, order history, and seller controls now use the API. Card collection fields were removed; card customers are redirected to hosted provider checkout. Checkout payment methods are API-reported and unavailable methods are disabled. Render and Docker deployment files were added; deploy access and visual browser QA are still outstanding.

## Phase 7 — Verification and operations: partial

Sixteen Node unit/API/ledger/provider-mock tests pass; server startup, health, page, sample catalog, and schema migrations through version 3 were smoke-checked. Local start/test instructions and security/deployment notes exist.

Still needed: full Playwright customer/seller/admin E2E, lint/type checks, production build pipeline, PostgreSQL deployment, external provider sandbox, load/concurrency/security testing, backup restore drills, monitoring, and independent security/legal review.

## Next checkpoint

Prioritize refunds and cancellation rules, identity verification and recovery, payout execution and reconciliation, PostgreSQL migration, notifications, and browser E2E. Do not enable live provider mode until database migration, verification, reconciliation, withdrawal processing, and security release gates are complete. This checkpoint is not a production-ready sign-off.

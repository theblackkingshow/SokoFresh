# Test report

**Last run:** 8 December 2026 (Africa/Nairobi)
**Command:** `npm.cmd test` (Node's built-in test runner; no packages installed)

## Results

- 16 tests passed; 0 failed, 0 skipped on the latest full test run (8 December 2026).
- Order API: catalog seed count, static-page/CSP smoke check, payment-method readiness, registration/session, CSRF rejection, role boundary and cross-shop isolation, server-authoritative multi-shop cash checkout, idempotency conflict detection, order history, mocked Pesapal IPN status verification, uncertain-provider timeout/idempotency handling, and provider-not-configured behavior.
- Domain: integer-cent order totals, duplicate/invalid item rejection, commission/settlement calculations, balanced journal validation, withdrawal eligibility, Kenyan phone normalization, and state transitions.
- Ledger integration: balanced multi-shop settlement for a delivered COD order, pending-to-available release, and withdrawal reservation.
- Rider integration: verified rider accepts a seller-ready delivery, confirms outbound/delivered states, is blocked for incorrect COD collection, then settles the delivered order to vendor pending balance.
- Provider tests: Daraja credentials/configuration, STK request payload, secret-path callback amount/phone matching and duplicate callback handling; Pesapal hosted checkout/IPN server-side status query; HMAC utility rejection.
- `node --check app.js`, `src/server.mjs`, `src/db.mjs`, `src/payments.mjs`, and `src/domain.mjs` succeeded.
- `node src/server.mjs` startup smoke check succeeded using an isolated temp SQLite file; `/api/health` returned `ok`, `/` returned HTTP 200, and `/api/catalog` returned 8 shops and 24 products. SQLite migrations through schema version 3 were also checked.

## Not run / not covered

- No browser automation or visual/mobile browser test: the in-app browser was unavailable and no Playwright/browser dependency is installed.
- Docker image/Compose and Render Blueprint were prepared but not executed: Docker and Render access are unavailable in this workspace.
- No external sandbox transaction was run. Provider API calls are tested against mocked HTTP responses; this does not verify merchant credentials, public callback networking, account approval, or provider behavior.
- No PostgreSQL, concurrency, load, backup/restore, production build, lint, TypeScript, dependency audit, live payment/refund/payout, rider browser journey, notification, or full admin browser E2E test exists yet. Rider delivery and COD settlement have API integration coverage.
- Tests do not establish production readiness or legal/compliance status.

No unexecuted check is reported as passing.

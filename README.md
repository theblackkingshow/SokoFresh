# SokoFresh

SokoFresh is a Kenya-wide multi-shop grocery marketplace prototype. The project now includes a Node.js HTTP API with SQLite persistence alongside the responsive storefront. It retains 8 sample shops and 24 sample products, and uses server-side sessions, prices, inventory, orders, checkout fees, seller authorization, and payment confirmation.

## Requirements and startup

- Node.js 24 or newer (uses the built-in `node:sqlite` module).
- No third-party Node packages are required.

```powershell
Copy-Item .env.example .env
npm.cmd start
```

Open <http://localhost:4173>. The database is created and seeded at `data/sokofresh.sqlite` on the first launch. Do not open `index.html` as a local file; use the server so API and session protections work. To create the first administrator, set `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD` (at least 16 characters), and `BOOTSTRAP_ADMIN_PHONE` in `.env` before first start. Bootstrap credentials are ignored after an administrator already exists.

Run automated tests with `npm.cmd test`.

For a persistent single-instance container deployment, see the Docker Compose steps in [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md).

## Current functionality

- Searchable, filterable sample catalog and basket.
- Checkout accepts Kenyan addresses and device coordinates; customers and riders can open Google Maps directions for the destination.
- Server-side customer registration/login and order history; the basket alone is stored in browser local storage.
- Server-calculated prices, delivery/service fees, stock reservation, multi-shop fulfilments, and order idempotency.
- Cash-on-delivery order creation.
- Daraja STK Push initiation and callback validation behind sandbox/live environment configuration.
- Pesapal API 3.0 hosted card checkout and server-to-server transaction-status verification from its IPN callback.
- Checkout shows only payment methods that are configured on the server; cash remains available for local evaluation.
- Business application review, seller/shop ownership checks, seller order state changes, availability controls, wallet ledger balances, withdrawal reservation primitives, and admin summary routes.
- Seller product create/edit, stock/availability controls, and shop-level wallet, payout-method, and withdrawal request screens.
- Admin business and rider verification, fee/commission controls, payout-method review, withdrawal cancellation, and market summary.
- Rider applications, administrator verification, job claiming, delivery status updates, per-shop COD collection checks, and ledger settlement once all order fulfilments are delivered.
- Integer minor-unit money arithmetic and balanced immutable journal entries for delivered order settlement and wallet movements.

## Payment and wallet setup

With the example environment file, **online payments are disabled**. Cash-on-delivery orders can be exercised locally; no provider transaction is fabricated. Configure sandbox credentials and a publicly reachable HTTPS callback URL before testing Daraja or Pesapal end to end. Pesapal sends an IPN reference and requires the merchant to query transaction status; SokoFresh follows that server-side verification flow. See the [Daraja developer portal](https://developer.safaricom.co.ke/) and [Pesapal API 3.0 transaction documentation](https://developer.pesapal.com/how-to-integrate/e-commerce/api-30-json/submitorderrequest).

Card data is never collected by SokoFresh. Card checkout redirects to Pesapal's hosted checkout. Daraja callbacks use a high-entropy secret path and match the known pending checkout, phone, and amount; Safaricom does not provide a callback HMAC field in the documented STK callback, so protect the callback URL and reconcile live transactions with Safaricom before production operation.

The financial ledger uses KSh minor units and balanced entries; balances are derived from the journal. Vendor earnings post to pending balances only after a delivered order. A release-to-available function and atomic withdrawal reservation exist, but settlement release policy, payout execution/callbacks, reversal flows, and admin reconciliation UI are unfinished. No real withdrawal can be completed in this release.

## Known production gaps

This is an executable foundation, **not production-ready**. SQLite is appropriate for local single-process use but is not configured for horizontally scaled traffic. There is no PostgreSQL adapter, email/phone verification, password reset, MFA, notifications, ratings/favourites, cancellation/refund flow, live GPS/routing, rider KYC/document upload, complete admin order/customer/product moderation, settlement worker, or payout provider integration. Business approval creates an empty seller shop; existing sample shops need administrator assignment. Live Daraja and Pesapal credentials, Safaricom/Pesapal merchant approval, callback hosting, KYC, legal review, licensed product imagery, payout provider access, and operational delivery processes remain external requirements. Render and Docker deployment files target a persistent single-instance evaluation launch and were not deploy-tested in this environment.

For more detail, see [PROJECT_AUDIT.md](PROJECT_AUDIT.md), [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md), [SECURITY_AUDIT.md](SECURITY_AUDIT.md), [TEST_REPORT.md](TEST_REPORT.md), and [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md).

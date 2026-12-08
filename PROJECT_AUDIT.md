# SokoFresh project audit

**Audit date:** 8 December 2026 (Africa/Nairobi)

## Repository and runtime

- Workspace contains `index.html`, `styles.css`, `dashboard.css`, `app.js`, and `README.md` only. No Git repository, package manifest, backend, database, migrations, CI, or tests are present.
- The only app is a single-page static browser prototype. It can be opened as a local file; no server startup exists yet.
- Runtime available here is Node.js 24.15.0 and npm 11.12.1. Node's built-in SQLite module is present. Npm cache inspection failed with an OS access error, and external package availability/network access is not assumed.
- No payment, database, email/SMS, mapping, or cloud-storage credentials are present in the environment.

## Existing capabilities

- Eight hard-coded sample shops and 24 sample products with remote Unsplash image URLs.
- Category selection, text search, shop filtering, sorting, responsive storefront, and quantity controls.
- Basket, demo identity, demo orders, and stock availability saved in browser local storage.
- Checkout collects delivery details and offers M-PESA, cash, and card options. Each submits a simulated result and does not call a provider.
- Local seller dashboard can select any sample shop, change an order status, and toggle catalog availability. It has no identity or authorization boundary.

## Findings and risks

- All business and customer data is hard-coded or browser-controlled. Price, inventory, totals, identities, and order status are not authoritative.
- There is no authentication, verification, role separation, backend validation, persistent multi-user database, payment verification, or audit trail.
- The card form handles card number and CVV in browser code, even though it does not persist them. This must be removed before connecting a live checkout; card entry belongs in a PCI-compliant hosted provider flow.
- The local seller dashboard lets a visitor select all shops and change all sample orders.
- Order lifecycle and multi-shop fulfilment are not modeled. Financial balances, commission, ledger, refunds, payouts, rider operations, notifications, and administration do not exist.
- Images/fonts depend on third-party URLs; no upload validation or licensed asset inventory exists.
- Baseline automated test/build execution was impossible because no scripts or dependencies existed. The browser was unavailable in the preceding session. No baseline test pass is claimed.

## Keep and replace

Keep the current visual identity, responsive catalog, sample catalog content, and useful customer interaction patterns. Replace browser-local persistence and simulated payment/order outcomes with a server-authoritative API. Gate seller and admin operations behind server-side roles. Keep provider-specific behavior behind adapters and leave live payment disabled until credentials and provider approvals are configured.

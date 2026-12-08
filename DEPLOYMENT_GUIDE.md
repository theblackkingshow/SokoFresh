# Deployment guide

## Local development

1. Install Node.js 24 or newer.
2. Copy `.env.example` to `.env`. Configure only the first admin credentials if needed; leave payment credentials blank to keep online payment disabled.
3. Run `npm.cmd start` on Windows or `npm start` on macOS/Linux.
4. Open `http://localhost:4173`.
5. Run checks with `npm.cmd test` / `npm test`.

## Container launch

Docker Compose provides a reproducible single-instance deployment with a persistent SQLite volume and a health check:

1. Create `.env` from `.env.example` and set unique administrator bootstrap credentials before the first start.
2. Run `docker compose up --build -d`.
3. Open `http://localhost:4173` and confirm `GET /api/health` returns `ok`.
4. Back up the named `sokofresh-data` volume while the application is stopped, or use a SQLite-aware backup procedure.

The image runs as a non-root user. It is a persistent evaluation deployment for one application instance; it does not remove the single-process SQLite limitation. Place a managed TLS reverse proxy in front of it before exposing it publicly. Do not configure live payment credentials until the corresponding provider account and public HTTPS callbacks are verified.

## Render launch

`render.yaml` defines a Node 24 web service in Singapore, a persistent disk for SQLite, test-on-build, and a database-backed health check. It uses Render's paid `0.5c-512mb` plan because this app requires a persistent disk. Connect this repository to Render and create a Blueprint deployment. Set the administrator email and Kenyan phone when prompted; Render generates the initial administrator password. Retrieve that password from the service environment, sign in once, then remove all three `BOOTSTRAP_ADMIN_*` variables. Adding a custom domain is optional for a cash-on-delivery evaluation launch, and required before registering live payment callbacks.

The current workspace has no Git remote or Render connection, so the blueprint must be deployed from a connected Git repository. No live payment credentials are included: checkout will disable M-PESA or card until their respective provider configuration is complete. Live money requires Safaricom/Pesapal merchant approval, public HTTPS callbacks, successful sandbox transactions, payout credentials, and reconciliation procedures.

The first server start creates and seeds `data/sokofresh.sqlite`. Keep that directory on a persistent local volume. The `.env` and database files are ignored by Git.

## Administrator bootstrap

Before the first production start only, provide `BOOTSTRAP_ADMIN_EMAIL`, a unique `BOOTSTRAP_ADMIN_PASSWORD` (at least 16 characters), and `BOOTSTRAP_ADMIN_PHONE` using a secret manager. The server creates one admin when none exists. Once an admin exists, bootstrap variables do nothing. Remove bootstrap values from the runtime environment after creation. Admin bootstrap currently uses environment-supplied secrets; no admin invite/MFA flow is implemented.

## Provider configuration

Keep both providers disabled until sandbox credentials and a public HTTPS deployment are ready.

- **Daraja:** configure `DARAJA_ENV=sandbox`, sandbox consumer key/secret, shortcode/passkey, HTTPS callback base URL, and a randomly generated callback token of at least 32 characters. Register/allow the callback with the Safaricom developer account. Use `DARAJA_ENV=production` only after Safaricom grants live credentials and shortcode approval. Callback path: `/api/webhooks/daraja/<secret-token>`.
- **Pesapal:** configure sandbox consumer key/secret and the IPN identifier returned after registering `https://your-host/api/webhooks/pesapal`. Set the browser return URL to `https://your-host/payment-return`. SokoFresh queries Pesapal's status endpoint before marking the order paid. Switch to production only after merchant onboarding and sandbox reconciliation.
- **Payout destination encryption:** create a random 32-byte key, hex-encode to 64 characters, and set `PAYOUT_ENCRYPTION_KEY` in a secret manager. Back up the key separately; losing it makes stored payout destinations unrecoverable. Rotation needs a planned re-encryption migration.

Never commit `.env`, provider secrets, database files, or backups. Do not put provider credentials in frontend code.

## Production hosting guidance and current limits

The current application uses Node's built-in SQLite and is suitable for a single-process evaluation deployment only. Do not horizontally scale this build or put the SQLite file on an unreliable network volume. Before a commercial launch, migrate the persistence layer and migrations to PostgreSQL, run behind a managed process supervisor, and validate transaction isolation/concurrent inventory and withdrawal behavior.

For any internet-facing evaluation environment:

- Put a reverse proxy/load balancer in front of Node and terminate TLS with current certificates.
- Expose only the application port through the proxy; restrict administrative access and database/backup storage.
- Configure trusted proxy/IP handling and a distributed rate limiter before scaling. Current throttling is in-memory and is not shared across instances.
- Use a secret manager for credentials; set `NODE_ENV=production` so session cookies use `Secure`.
- Configure HTTPS provider callback URLs and verify callbacks through provider status APIs. Monitor failed/uncertain transaction events and reconcile them daily.
- Use encrypted, access-controlled backups and perform restore drills. WAL databases need a consistent backup procedure; do not copy only the main `.sqlite` file while the process is active.
- Add process health monitoring at `GET /api/health`, structured log forwarding, uptime alerts, database capacity alerts, and incident-response contacts.
- Use rolling deploys only after a PostgreSQL migration plan and compatibility checks exist. Current schema versioning is an in-code SQLite migration; there is no rollback migration or automated deployment pipeline.

Do not accept live customer money or seller withdrawals on the current SQLite build. See `SECURITY_AUDIT.md` for release gates.

## Vercel compatibility

This release is not ready for Vercel production deployment. The API opens a local SQLite database (data/sokofresh.sqlite) and relies on persistent process state for rate limiting and payment provider tokens. Vercel functions do not provide the persistent local disk or single long-lived process this app assumes. Deploying it unchanged can lose accounts and orders and can make sessions or callbacks unreliable. Before deploying on Vercel, migrate persistence to managed PostgreSQL and move rate limiting/session state to shared services, then deploy the API as serverless functions or a supported long-running service. The current Render blueprint is the supported persistent single-instance evaluation path.

The storefront accepts Kenyan delivery addresses and can launch Google Maps directions from a customer order or rider job. These links require an address with the town/county or a device location; the app does not yet track rider GPS in real time. Google Maps URLs launch navigation without embedding a billed Maps API.

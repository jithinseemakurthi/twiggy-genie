# Twiggy Genie
India AI Open · AI Engineer · Build

Day 1 implements account creation, sign-in, sign-out, profile editing, city and cuisine browsing, menus and the evaluator token contract. Ordering, MCP, the agent and evaluation metrics are pending. Menus display the full catalog without dietary filtering.

## Local setup
Use Node 24 with npm. No cloud account is required.

    npm ci
    npm run seed
    npm run build
    npm start

Open http://127.0.0.1:4317 and create a test account. Use fictional information. No shared credentials. Stop the server before reseeding the embedded database. Rebuild after frontend changes.

The seed command downloads the organizer's [official v1 archive](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip) if missing, verifies the archive SHA-256 and upserts the JSON files. It checks 6 cities, 120 restaurants, 25 dishes each and 40 sample intents. Keep data/ and .local/ private. Local mode uses PGlite and scrypt passwords for development only.

## Supabase
Use a dedicated project. Copy .env.example to .env and set DATABASE_URL to a PostgreSQL session connection with verified TLS, SUPABASE_URL to the project URL and SUPABASE_PUBLISHABLE_KEY to its publishable key. Use a database role able to create the private twiggy schema. Keep this schema outside the exposed schemas. Configure the Auth site URL for confirmation emails. Run the seed command against the new database, then build and start. Hosted mode uses Supabase email/password authentication plus an application session. Existing local accounts do not migrate. Production requires HTTPS and NODE_ENV=production. Do not expose the local test server.

## Verification

The [live app](https://twiggy-genie-weld.vercel.app) uses Supabase Auth and PostgreSQL in Mumbai. The [health endpoint](https://twiggy-genie-weld.vercel.app/api/health) should return 120 restaurants and auth mode supabase. Signup requires email confirmation. The hosted sign-in flow was checked with a temporary confirmed fixture, which was removed. Delivery of signup emails to external users is unverified. No shared login is published.

Run `node --import tsx server/smoke.ts https://twiggy-genie-weld.vercel.app` to check the live catalog, profile isolation, token revocation and invalid login handling. This creates two evaluation profiles and revokes both sessions. In a Vercel deployment without DATABASE_URL the app falls back to catalog-only mode.

For the hosted app, seed privately with a schema owner, provision a dedicated non-owner login named twiggy_runtime without elevated privileges, and apply server/runtime.sql as owner. Use the runtime login with a TLS-enabled transaction pooler URL for DATABASE_URL on Vercel. Configure SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY alongside it. Redeploy and check that /api/health reports supabase with 120 restaurants. Test the evaluator endpoint and sign-in separately. Do not put the owner connection or Supabase secret key into Vercel.
Run npm test for in-memory integration tests. For mobile UI testing, start the local app, run npx playwright install chromium and npx playwright test browser.spec.ts. This creates a test account. Optional CHROME_PATH selects an existing Chromium executable.

GET /api/health reports restaurant count and auth mode. POST /api/eval/token accepts JSON and creates a fresh isolated profile with a one-hour bearer session.

    {"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}

Use the returned token as Authorization Bearer on GET /api/me. Other diets are jain, eggetarian and nonveg. With no coordinates the profile uses approximate city-centre coordinates marked estimated. No MCP endpoint is available yet.

## AI usage log
Day 1 deployment — Codex configured the hosted database, restricted runtime permissions, TLS and Vercel integration and exercised the live endpoints and mobile login flow.

Day 1 — OpenAI Codex assisted with requirements analysis, dataset inspection, SQL, the TypeScript API, UI, tests and documentation. Review the implementation and record later changes before submission.

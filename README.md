# Twiggy Genie
India AI Open · AI Engineer · Build

Twiggy Genie supports simulated ordering through the [web app](https://twiggy-genie-weld.vercel.app) and a remote MCP server. Sign in, save a profile and use **Find dishes** for profile-filtered results. Restaurant menus remain browsable in full. The server checks every cart edit and checkout. No payments or real deliveries occur. Native chat and the intent evaluation harness are pending.

## Connect an external assistant

Use Streamable HTTP at `https://twiggy-genie-weld.vercel.app/mcp`. This endpoint accepts authenticated MCP POSTs. Opening it in a browser without credentials returns 401. [Integration guide and example calls](MCP.md).

For an existing account open **Profile → Connect an AI assistant → Create 1-hour token**. For judging, POST a fresh JSON profile to `/api/eval/token` as shown below and use the returned token in the same way. Keep tokens out of prompts, commits and screenshots.

## Commerce API

Use a session cookie or the evaluator bearer token. Send JSON for POST requests. All prices are rupees, with no fees. Each cart belongs to one user and one restaurant.

| Method and path | Request or result |
|---|---|
| POST /api/search | Optional q, restaurant, cuisine, minRating, minPrice, maxPrice, quantity, diet, allergens, budget, minSpice, maxSpice, maxEta. Returns matching dishes with restaurant, distance and ETA. |
| GET /api/cart | Current items, quantities, total, budget, ETA and any checkout block |
| POST /api/cart | {"action":"add","dish":"D0001","quantity":1,"constraints":{"budget":450,"maxEta":60}} |
| POST /api/cart | Use set with dish and quantity, remove with dish, swap with dish and replacement, or clear. Swap preserves quantity unless specified. |
| POST /api/orders/preview | Send {} for a server-priced review and a five-minute confirmationId |
| POST /api/orders/place | Send {"confirmationId":"…","confirmed":true} after approval. Above ₹2,000 show the returned second preview and wait for another yes. Send the new ID with confirmed and secondApproval both true. |
| GET /api/orders | Latest 30 simulated orders for this user |
| GET /api/orders/:id | Current status and receipt |
| POST /api/orders/:id/cancel | Send {} before preparation begins. Repeated cancellation is safe. |

For a stricter request attach constraints to add. Supported fields are diet, allergens, budget, maxEta, minSpice and maxSpice. They persist until the cart empties. A profile budget increase requires editing the profile. Unknown allergy labels block ordering. Allergy checks use the supplied dataset and cannot establish cross-contamination safety.

Run npm test for the focused checkout check and account tests. The checkout check uses simulated orders and an isolated evaluation account. Apply server/schema.sql and server/runtime.sql as owner before upgrading an existing hosted installation.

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
Day 3 — Codex extracted the shared commerce service, implemented MCP tools and assistant access, and verified the hosted service with the SDK and Inspector CLI.
Day 2 — Codex implemented transaction handling, cart and checkout rules, filtered search, order tracking, UI and focused verification.
Day 1 deployment — Codex configured the hosted database, restricted runtime permissions, TLS and Vercel integration and exercised the live endpoints and mobile login flow.

Day 1 — OpenAI Codex assisted with requirements analysis, dataset inspection, SQL, the TypeScript API, UI, tests and documentation. Review the implementation and record later changes before submission.

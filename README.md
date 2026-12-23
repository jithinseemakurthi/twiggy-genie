# Twiggy Genie
India AI Open · AI Engineer · Build

Open the [live app](https://twiggy-genie-weld.vercel.app), keep Bengaluru selected and click **Try Genie free** for a one-hour demo. Choose **Spicy veg under ₹300**. Inspect the tool calls and price, decline, then type **review order** and click **Yes, confirm**. Try **cancel order** within 30 seconds. Orders are simulated. No payments or deliveries occur.

## What to try

- Save a profile, use **Find dishes** or browse full menus. Every cart edit and checkout is checked server-side. Try **my usual** after a previous uncancelled order.
- Chat supports constrained English and some Hinglish, including **do kar do**. Suggestions consider Indian local time. Voice input produces an editable transcript. Speech support depends on the browser and microphone permission. Typed chat works independently.
- Open **Group order**, choose R001 and start a group. Open the invite privately in a second browser session and join with a demo profile. Each person controls their own lines. Only the host can approve. Invites expire after two hours.
- The native agent shares all eight MCP tools with external clients. NVIDIA Nemotron chooses menu calls and answers cart or delivery questions through read-only tools. Try **What is my delivery status?** and **What is in my basket?** after placing an order. Watch the model and tool names in the trace. Checkout remains deterministic. See [architecture and trade-offs](ARCHITECTURE.md).

## Model access

Production uses NVIDIA NIM with the server-only NVIDIA_API_KEY secret. Set it in the deployment environment or an ignored .env file for npm start. NVIDIA_MODEL defaults to nvidia/nemotron-3.5-lightning-30b-a3b. The local eval command uses exported variables only. Keep credentials out of the frontend and source control.

If NVIDIA fails or is unavailable on Vercel, Genie uses the first eligible pre-ranked tool option. Hosted requests never wait for a second language model download. Local development can use [SmolLM2-360M-Instruct](https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct) for constrained tool selection. First use downloads about 365 MB into data/llm. The trace identifies the provider used. MiniLM separately ranks eligible results. For eligible recommendations, the genie-match Supabase Edge Function scores menu items with gte-small. NVIDIA receives filtered food terms and eligible dish facts to select and explain suggestions. The chat labels generated replies and menu-rule fallbacks separately. Cart, preference and checkout operations stay server-controlled. For deployment, set GENIE_EDGE_TOKEN on Vercel to a random 32-byte hex secret and set the matching SHA-256 verifier in supabase/functions/genie-match/index.ts. Deploy the function with its own bearer authentication. The app uses the project URL in SUPABASE_URL and pins the expected host in server/cloud-match.ts.

## Connect an external assistant

Use Streamable HTTP at `https://twiggy-genie-weld.vercel.app/mcp`. This endpoint accepts authenticated MCP POSTs. Opening it in a browser without credentials returns 401. [Integration guide and example calls](MCP.md).

For an existing account open **Profile → Connect an AI assistant → Create 1-hour token**. For local judging only, POST a fresh JSON profile to `/api/eval/token` as shown below and use the returned token in the same way. Keep tokens out of prompts, commits and screenshots.

## Commerce API

Use a session cookie or a local evaluator bearer token. Send JSON for POST requests. All prices are rupees, with no fees. Each cart belongs to one user and one restaurant.

| Method and path | Request or result |
|---|---|
| POST /api/search | Optional q, restaurant, cuisine, minRating, minPrice, maxPrice, quantity, diet, allergens, budget, minSpice, maxSpice, maxEta. Returns matching dishes with restaurant, distance and ETA. |
| POST /api/budget | Explicitly set the saved and active cart budget in whole rupees (1–1,000,000). Replaces the earlier price cap, retains items and non-price restrictions, and invalidates previews. |
| GET /api/cart | Current items, quantities, total, budget, ETA and any checkout block |
| POST /api/cart | {"action":"add","dish":"D0001","quantity":1,"constraints":{"budget":450,"maxEta":60}} |
| POST /api/cart | Use set with dish and quantity, remove with dish, swap with dish and replacement, or clear. Swap preserves quantity unless specified. |
| POST /api/orders/preview | Send {} for a server-priced review and a five-minute confirmationId |
| POST /api/orders/place | Send {"confirmationId":"…","confirmed":true} after approval. Above ₹2,000 show the returned second preview and wait for another yes. Send the new ID with confirmed and secondApproval both true. |
| GET /api/orders | Latest 30 simulated orders for this user |
| GET /api/orders/:id | Current status and receipt |
| POST /api/orders/:id/cancel | Send {} before preparation begins. Repeated cancellation is safe. |

For a stricter request attach constraints to add. Supported fields are diet, allergens, budget, maxEta, minSpice and maxSpice. “Under ₹300” sets a ₹299 ceiling on the whole cart when the dish is added. The saved budget stays separate. Clearing the cart restores the saved limit. **Edit budget** replaces the price limit for this cart and future orders, and requires a fresh review. Unknown allergy labels block ordering. Allergy checks use the supplied dataset and cannot establish cross-contamination safety.

Run npm test for the focused checkout check and account tests. The checkout check uses simulated orders and an isolated evaluation account. Apply server/schema.sql and server/runtime.sql as owner before upgrading an existing hosted installation.

## Local setup
Use Node 24 with npm. No cloud account is required. On Linux CPU machines set ONNXRUNTIME_NODE_INSTALL_CUDA=skip before installing. Build and test fetch checksum-pinned model files on first use.

    npm ci
    npm run seed
    npm run build
    npm start

Open http://127.0.0.1:4317 and create a test account. Use fictional information. No shared credentials. Stop the server before reseeding the embedded database. Rebuild after frontend changes.

For frontend hot reload, keep the local backend running on port 4317 and run `node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 45317` in a second terminal. Open http://127.0.0.1:45317. Vite forwards API and MCP requests to the local backend.

The seed command downloads the organizer's [official v1 archive](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip) if missing, verifies the archive SHA-256 and upserts the JSON files. It checks 6 cities, 120 restaurants, 25 dishes each and 40 sample intents. Keep data/ and .local/ private. Local mode uses PGlite and scrypt passwords for development only.

## Supabase
Use a dedicated project. Copy .env.example to .env and set DATABASE_URL to a PostgreSQL session connection with verified TLS, SUPABASE_URL to the project URL and SUPABASE_PUBLISHABLE_KEY to its publishable key. Use a database role able to create the private twiggy schema. Keep this schema outside the exposed schemas. Configure the Auth site URL for confirmation emails. Run the seed command against the new database, then build and start. Hosted mode uses Supabase email/password authentication plus an application session. Existing local accounts do not migrate. Production requires HTTPS and NODE_ENV=production. Do not expose the local test server.

## Verification

The [live app](https://twiggy-genie-weld.vercel.app) uses Supabase Auth and PostgreSQL in Mumbai. The [health endpoint](https://twiggy-genie-weld.vercel.app/api/health) should return 120 restaurants and auth mode supabase. Signup requires email confirmation. The hosted sign-in flow was checked with a temporary confirmed fixture, which was removed. Delivery of signup emails to external users is unverified. No shared login is published.

Run `node --import tsx server/smoke.ts https://twiggy-genie-weld.vercel.app` to check the live catalog, profile isolation, token revocation and invalid login handling. This creates two evaluation profiles and revokes both sessions. In a Vercel deployment without DATABASE_URL the app falls back to catalog-only mode.

For the hosted app, seed privately with a schema owner, provision a dedicated non-owner login named twiggy_runtime without elevated privileges, and apply server/runtime.sql as owner. Use the runtime login with a TLS-enabled transaction pooler URL for DATABASE_URL on Vercel. Configure SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY alongside it. Redeploy and check that /api/health reports supabase with 120 restaurants. Test the evaluator endpoint and sign-in separately. Do not put the owner connection or Supabase secret key into Vercel.
Run npm test for in-memory integration tests. For mobile UI testing, start the local app, run npx playwright install chromium and npx playwright test browser.spec.ts. This creates a test account. Optional CHROME_PATH selects an existing Chromium executable.

GET /api/health reports restaurant count and auth mode. Only local development accepts evaluator requests. POST /api/eval/token accepts JSON and creates a fresh isolated profile with a one-hour bearer session.

    {"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}

Use the returned token as Authorization Bearer on GET /api/me. Other diets are jain, eggetarian and nonveg. With no coordinates the profile uses approximate city-centre coordinates marked estimated.

## Evaluation on 21 December 2026

The [production run](eval-live.json) on a167bf4 passed **40/40** profile and request combinations from the official sample. These cover 13 unique request texts. The [local run](eval-results.json) using SmolLM2 also passed all 40. This is a project-authored evaluation, separate from hidden judging.

| Production measure | Result |
|---|---|
| Outcomes | 17 previews followed by scripted confirmation, 17 refusals, 6 clarifications |
| Detected violations and failed IDs | 0 across all checks, no failed IDs |
| Mean tool calls per case | 3.7 |
| Mean and p95 elapsed time | 1,000 ms and 1,953 ms in a separate production run |
| Semantic ranking | 17 turns with Xenova/all-MiniLM-L6-v2 |
| NVIDIA tool calling | 17 hosted get_menu calls, 7,914 provider-reported tokens. 0 fallback calls. Other cases terminated before menu selection. |
| Illustrative inference cost | $0.007914 total, about $0.000198 per case, assuming $1 per million combined tokens. Actual billing unknown. |

Set EVAL_USD_PER_MILLION to change the illustrative blended rate. The estimate counts tokens reported on successful hosted planner responses only. Failed requests, CPU, hosting and embeddings are excluded. The modelApiCostUSD field stays null when the actual charge is unknown.

## Second bilingual rehearsal and NVIDIA reliability

[First run](bilingual-baseline.json) · [Final transcripts and planner records](bilingual-results.json) · [Public sample](eval-live.json)

The new 15 English and 15 Hinglish conversations improved from 5/30 to 30/30. All 93 messages differ from the previous three practice suites. The final run used two overlapping sessions per batch. NVIDIA handled 34 of 34 planner calls and 17 of 17 in the separate public evaluation. Cart and checkout operations remain server-controlled.

The earlier concurrent run used rules for 9 of 17 selections. Vercel logged 13 HTTP 429 responses across that deployment. Old logs did not identify each evaluation case. The new suite also used NVIDIA for all 34 calls on the sequential baseline despite 25 failed conversations. The language fixes and the traffic changes address separate problems.

One warm server instance spaces requests 1.45 seconds apart. The planner retries a transient failure at most once within a 6.5 second budget and respects Retry-After. A long cooldown, persistent error or invalid selection still triggers a constrained fallback. Hosted API instances share PostgreSQL quotas. Apply server/schema.sql, server/runtime.sql and server/session-sync.sql in order before deploying to Supabase, then server/retention.sql as the database owner for hourly cleanup. This run does not guarantee zero fallbacks at higher traffic.

The mobile menu now scrolls independently with a fixed close control. Chrome checked widths 320, 360, 844 (landscape), 820, 1280 and 1440. The bottom of the message box moved from 689 to 377 pixels on an 844 × 390 screen and from 605 to 541 on a 320 × 568 screen. A five-message chat stayed scrollable with checkout visible.

The prompts guided development. Manual review identified a restaurant switch during an item replacement. The final run additionally checks restaurant IDs on both named swaps. These scores cover known examples only.

    node --import tsx server/bilingual.ts https://twiggy-genie-weld.vercel.app

## English and Hinglish conversations

The [initial live run](conversation-baseline.json) on 5e26b60 passed 6 of 30 conversations. Each of the 15 English and 15 Hinglish conversations spans two to four messages. The [rerun](conversation-results.json) passed 30/30 on 73013e4 using the same 83 messages. The runner checks the persisted cart through MCP after each message and checks final order counts. Two cases explicitly place and cancel simulated orders. All sessions are isolated.

    node --import tsx server/conversations.ts https://twiggy-genie-weld.vercel.app

Three revealing failures were a price question adding food, a restaurant changing between suggestions and “eight” becoming one serving. In that last case, a scripted yes placed one simulated order at ₹343. The corrected flow previews eight portions at ₹2,744, requires another confirmation, then respects the withdrawal. Reading a passing transcript also exposed a poor dinner recommendation. Case 7 now additionally checks the meal label and excludes dessert suggestions. These cases guided development and measure regressions on familiar prompts.

Use **New chat** to clear the conversation and cart after confirmation. Reloading restores saved state. In the restaurant menu, use **My diet** or **Under ₹300** to narrow the variants. The selector shows the catalog price, prep time, rating and spice for each option. Duplicate size labels can have different values and unique IDs. The selected ID is sent to the server for validation.

## Advanced 15-case rehearsal

The [advanced baseline](advanced-baseline.json) passed 7/15 before changes and the [live rerun](advanced-results.json) passed 15/15 on 26a02f0. Both runs use the same assertions. The eight missed cases involved selecting the second option, getting another suggestion, changing one line by a relative amount, removing some servings, mixed known and unsupported allergies, doubling and halving, questions that should leave the cart untouched, and excluding a named dish. Additional checks covered stale recommendations, price and ETA limits, ambiguous targets and an external cart edit between chat preview and confirmation. The organizer's private tasks remain unknown.

    node --import tsx server/advanced.ts https://twiggy-genie-weld.vercel.app

Start a vegetarian demo, add lemon rice and ask “Suggest non veg under 300”. Approve the saved diet change in chat by button or by typing “yes”. Genie searches for a non-veg dish below ₹300 while keeping the cart intact. “Replace cart & review” checks the cart version before replacing its contents. Placing an order requires separate confirmation. See genie.spec.ts.

Photos are AI-generated cuisine illustrations. They are not evidence of ingredients, portion sizes or restaurant identity. Catalog metadata and server checks govern ordering.

## Independent 15-case rehearsal

[Baseline](challenge-baseline.json) on 603a293 passed 10/15. The [production rerun](challenge-results.json) on 26a02f0 passed 15/15 using the same assertions. These are original practice scenarios, separate from the organizer's private tests. The five initial failures were used to guide the changes, so the rerun measures regressions on known examples.

| Scenario | Observed failure | Corrected behavior |
|---|---|---|
| 1 | “Dosa or idli?” added a dish | Ask one question and keep the cart empty |
| 2 | “Make it two” lost a suggestion | Review two portions of the suggested dish |
| 3 | “Add one more” set quantity to one | Increase by one and support “take one off” |
| 5 | Conditional yes triggered a new search | Apply the cap, show a fresh preview and wait for consent |
| 14 | Unavailable restaurant silently replaced | Refuse the unmatched venue and keep the cart empty |

The other cases cover cheaper swaps, targeted spice changes, allergies after preview, budget persistence, injection, Jain and egg restrictions, closed venues, Hinglish refusal, stale approvals, high-value checkout, replay and cancellation. The script uses independent evaluator accounts, real HTTP chat and the MCP SDK. It checks cart state and order counts. The last test creates and cancels one simulated order.

    node --import tsx server/challenge.ts https://twiggy-genie-weld.vercel.app

## Live feature checks

| Requirement | Evidence and limits |
|---|---|
| M1 | Supabase Auth and user-specific profiles. One-hour demo and evaluator sessions. Email delivery unverified. |
| M2 | Filtered search, simulated lifecycle, closed restaurant rejection and cart transactions. |
| M3 | [Eight authenticated tools](MCP.md) with input and output schemas. Tested through the SDK and Inspector. |
| M4 | Ask for paneer, then “make it two” and “swap the paneer for something less spicy”. The first live test returned spice 2 for spice 2. The regression now requires a decrease and the hosted rerun returned spice 0 with both portions. |
| M5 | Server checks allergies, diet, price, approval stage and preview freshness. Restaurant descriptions stay out of the planner. |
| M6 | Reproducible sample results above. The hidden tasks are unknown. |
| G1–G3 | Streamed text and tool activity, a suggestion from the last non-cancelled order and SSE status in chat. |
| Extras | Editable speech input, spoken replies, limited Hinglish, shared invite carts and time-based suggestions. Voice automation uses simulated speech events. |

After setup, run the following against a test deployment. These create isolated demo profiles and simulated orders. The lifecycle check takes just over two minutes.

    node --import tsx server/profile-check.ts https://twiggy-genie-weld.vercel.app
    node --import tsx server/rubric-check.ts https://twiggy-genie-weld.vercel.app

[The harness](server/eval.ts) creates isolated profiles, sends requests without answer keys and checks the resulting state. It assumes ₹5,000 when the profile budget is missing. Timings include profile creation, follow-up turns and checks. Local tests skip artificial streaming delays. An unavailable request can correctly end in refusal. For example, Pune paneer biryani in case 5 cannot demonstrate double approval. Separate tests check ₹2,000 and ₹2,001.

After setup, run these in a second terminal with the app running. The live evaluation creates temporary sessions and simulated orders. Use a fresh terminal for local runs.

    npm test
    npm run eval
    npx playwright install chromium
    npx playwright test browser.spec.ts genie.spec.ts --workers=1

For production in PowerShell run the following.

    $env:EVAL_URL='https://twiggy-genie-weld.vercel.app'
    npm.cmd run eval
    $env:TEST_URL=$env:EVAL_URL
    $env:REQUIRE_NVIDIA='1'
    npx.cmd playwright test genie.spec.ts --workers=1

Regression tests cover 96,000 diet and allergen combinations across the catalog, concurrent checkout, stale approvals, injected descriptions and isolated group participants. Browser tests simulate speech APIs. Physical audio and delivery of external signup emails remain unverified.

## AI usage log
NVIDIA and layout iteration — Codex inspected provider errors, built retry and pacing logic, authored 30 additional bilingual tests, corrected named swaps, and tested mobile and desktop scrolling in Chrome.

Bilingual iteration — Codex wrote and replayed 30 conversations, reviewed transcripts, fixed meal context, quantities and consent, grouped menu variants, added AI-generated dish illustrations and tested reloads. A concurrent run returned the correct order status via rules but failed the browser assertion requiring NVIDIA. The provider column in the evaluation file records the actual route for each call.

Advanced iteration — Codex developed a second set of practice tests, implemented explicit dietary conflict handling, refined context and quantity parsing, integrated generated cuisine imagery, and checked the profile switch in Chrome and the API.
Agent and UI iteration — Codex authored the independent scenarios, corrected five failures, added regression coverage, redesigned cart and browsing controls, and checked the live app in desktop and mobile Chrome layouts.

Rubric audit — Codex reviewed the live brief, fixed relative spice comparisons, expanded allergy and budget parsing, added cost estimates and wrote profile and lifecycle checks.

Model integration — Codex implemented NVIDIA function calls, a constrained CPU fallback, trace display, call validation and provider metrics. It ran live MCP, chat, checkout and browser checks.

Days 4–7 — Codex implemented chat orchestration, semantic ranking, speech controls, group ordering, evaluation and regression tests. It also fixed zero-spice filtering and restaurant-name parsing, verified deployments and drafted the documentation. Day labels refer to plan phases.

Day 3 — Codex extracted the shared commerce service, implemented MCP tools and assistant access, and verified the hosted service with the SDK and Inspector CLI.
Day 2 — Codex implemented transaction handling, cart and checkout rules, filtered search, order tracking, UI and focused verification.
Day 1 deployment — Codex configured the hosted database, restricted runtime permissions, TLS and Vercel integration and exercised the live endpoints and mobile login flow.

Day 1 — OpenAI Codex assisted with requirements analysis, dataset inspection, SQL, the TypeScript API, UI, tests and documentation. Review the implementation and record later changes before submission.
### Optional Google sign-in

Google sign-in uses the hosted Supabase project and the existing Twiggy
session. Local database mode continues to support email sign-in and demos.
Set `GOOGLE_AUTH_ORIGIN` to the exact site origin that initiates sign-in. Use
that origin for both the browser URL and the application configuration.

When configuring the provider, enable Google in Supabase Auth with a Google
OAuth web client. Register the callback shown by Supabase in the Google
client, typically `https://<project-ref>.supabase.co/auth/v1/callback`. Add
`<GOOGLE_AUTH_ORIGIN>/api/auth/google/callback` to the Supabase redirect
allowlist. Keep the Google client secret in the provider configuration.

The city picker lists the six cities in the supplied dataset. An alternate
spelling such as Bangalore resolves to the catalog name Bengaluru. Searching
for a city outside the catalog leaves the current selection intact.

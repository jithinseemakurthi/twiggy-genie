# Twiggy Genie architecture

## Native agent

The React chat panel sends message and revision to POST /api/chat. The server resolves the session and claims a short lease on the user's dialogue. Revision checks prevent stale tabs from silently overwriting a turn. The dialogue keeps recent conversation and pending state. Tool events, response chunks and completion stream back to the browser. A refresh restores recent history. Order tracking uses server-sent events.

In [agent.ts](server/agent.ts), the SDK client connects to the same MCP registrations as remote clients through an in-memory transport. [Intent parsing](server/intent.ts) extracts constraints and distinguishes edits, confirmations, refusals and ambiguous requests. The agent can reuse prior order information but must recheck eligibility. Templates render tool results. This limits open-ended language coverage and keeps receipts tied to authoritative tool results.

[Semantic ranking](server/model.ts) uses quantized [MiniLM](https://huggingface.co/Xenova/all-MiniLM-L6-v2) on the server CPU. Time-of-day context uses IST. Ranking happens within eligible options. Rating and ETA provide a fallback. Neither embeddings nor restaurant text authorize a purchase.

### Tool selection and privacy

The hosted planner selects the first eligible read-only tool from the ranked list. MiniLM ranks menus and dishes within the app. Chat uses menu facts, comparisons and constrained replies. Neither model inference nor reply generation calls third-party AI endpoints.

The server binds identity, order ID and constraints before execution through MCP. Local development can additionally rank tool choices with SmolLM2. The production function skips that download.

## Shared orders

[Group handlers](server/groups.ts) store rooms in PostgreSQL. An invite grants access to join a same-city room for one restaurant. Treat the link as private. Participants can edit their contributions. Each person's restrictions apply to their food and the host budget applies to the total. Clients poll every four seconds. Edits invalidate pending reviews. Only the host can confirm the current version.

## MCP interface

    External client → POST /mcp → bearer session lookup → SDK tool handler
                                                            ↓
    Web application → /api routes → authenticated user → commerceService → PostgreSQL

Each HTTP request has a fresh MCP server and stateless transport. No worker stores client identity between requests. SQL resolves the bearer token to one owner. Hosted MCP requires a child session created in Profile. Local judging also accepts evaluator tokens. Browser session cookies alone cannot. A child session cannot access standard profile routes, expires after at most an hour and is removed when the parent is deleted. One child per session is enforced by a unique index.

Zod validates inputs and projects outputs to the tool contract, excluding private addresses, raw coordinates and free-text descriptions. The tool responses include structuredContent and serialized text. Approved orders are simulated. The client must actually obtain consent before it passes confirmed=true. An MCP flag cannot independently demonstrate human consent.

## Web app and database

    React UI → same-origin Express API → PostgreSQL in private schema twiggy
                      ↓                       (PGlite locally)
               Supabase Auth when configured

The browser receives an HTTP-only SameSite Strict cookie. A random opaque session token is stored as a digest in the database. Local passwords use salted scrypt. In hosted mode Supabase verifies credentials and the API issues its own one-hour session. Signing out removes that session. Hosted password and Google sign-ins bind the session to the session_id returned by Supabase. Each authenticated request checks the root session, owner, provider session, expiry, deletion and ban state through server/session-sync.sql. The runtime role uses session_active for the boolean check. For the signed-in header, /api/me calls session_identity with the same digest. This function requires an active root session and returns only its owner’s display name and photo URL. The API only accepts HTTPS photos from lh3.googleusercontent.com. Supabase access and refresh tokens are not stored by Twiggy. Previously issued unlinked member sessions require sign-in again. Requests already in progress are not interrupted.

The server resolves identity from a cookie or bearer session. Profile updates use only that identity. Evaluator accounts have no password and use independent tokens. Catalog reads are public. Restaurant descriptions are untrusted and excluded from listing responses.

- users 1 → many sessions, carts and orders. Profile preferences live in a JSONB field.
- restaurants 1 → many dishes. Cart and order lines reference those dishes.
- intents contain the original evaluation inputs and expected outcomes.

The importer runs a transaction and preserves organizer IDs. Embedded PostgreSQL keeps development reproducible without Docker. The Vercel API uses a three-connection pool per instance against Supabase's transaction pooler. The database owner seeds through a separate connection. The runtime role can read the catalog and manage profiles and sessions but cannot create tables or read evaluation answers. The anonymous and authenticated Data API roles have no access to the private schema.

Hosted deployments use atomic PostgreSQL quotas across instances. Vercel requests use the platform client address header. Other environments use the socket address. Every hosted API and MCP request counts toward 300 requests per minute per network address. Sign-in and OAuth share 30 per minute. Demo creation allows five per address and 60 globally per hour. Hosted evaluator bearer issuance is disabled. Demo sessions use cookies only.

Chat permits 12 turns per session per minute, 20 per demo account or 100 per member per hour, and separate hourly totals of 240 demo and 1,200 member turns. These count requests rather than provider tokens or dollars. Group creation, streams, MCP, reads and commerce writes have additional account limits in server/quotas.ts.

Run server/retention.sql as the owner after applying the schema and grants. At minute 17 hourly, the job removes expired counters, sessions with their dialogues and expired rooms. It removes up to 500 demo accounts older than seven days per run with their carts and simulated orders, skipping accounts with sessions or hosted rooms. Registered accounts and orders are retained.

## Checkout and simulation

PostgreSQL locks the profile and cart in that order on a single transaction connection. Mutations recalculate using catalog prices and the union of allergy exclusions, with the stricter diet and budget. A cart edit advances its version and removes any pending approval. A profile edit also removes approval. Restricted items already in a cart after a profile change block checkout until removed. No restaurant description is used to make ordering decisions. The dataset is_open field is authoritative.

Each preview stores a digest of a random ID, cart version, review snapshot, approval stage and expiry. Placement recomputes the snapshot and consumes only a matching record. The first confirmation above ₹2,000 rotates the ID. Final consumption, receipt insertion and clearing the cart commit together. The UI collects explicit consent. Future agent clients must independently wait for that consent before calling placement.

ETA is the longest preparation time plus straight-line Haversine travel at 25 km/h rounded up to minutes. The city centre is a labelled fallback. Simulation time is compressed and independent of this estimate. Reads derive PLACED, ACCEPTED, PREPARING, OUT_FOR_DELIVERY and DELIVERED from database time at 0, 10, 30, 60 and 120 seconds. Cancellation is persisted and allowed only before 30 seconds. The orders panel refreshes every five seconds.

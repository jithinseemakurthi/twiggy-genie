# Day 1 architecture

    React UI → same-origin Express API → PostgreSQL in private schema twiggy
                      ↓                       (PGlite locally)
               Supabase Auth when configured

The browser receives an HTTP-only SameSite Strict cookie. A random opaque session token is stored as a digest in the database. Local passwords use salted scrypt. In hosted mode Supabase verifies credentials and the API issues its own 12-hour session. Signing out removes that session. Supabase-side revocations are not synchronized with active app sessions.

The server resolves identity from a cookie or bearer session. Profile updates use only that identity. Evaluator accounts have no password and use independent tokens. Catalog reads are public. Restaurant descriptions are untrusted and excluded from listing responses.

- users 1 → many sessions, carts and orders. Profile preferences live in a JSONB field.
- restaurants 1 → many dishes. Cart and order lines reference those dishes.
- intents contain the original evaluation inputs and expected outcomes.

The importer runs a transaction and preserves organizer IDs. Embedded PostgreSQL keeps development reproducible without Docker. The Vercel API uses a three-connection pool per instance against Supabase's transaction pooler. The database owner seeds through a separate connection. The runtime role can read the catalog and manage profiles and sessions but cannot create tables or read evaluation answers. The anonymous and authenticated Data API roles have no access to the private schema.

Before heavier traffic, add scheduled cleanup of expired sessions and evaluation users and a distributed rate limiter.

## Checkout and simulation

PostgreSQL locks the profile and cart in that order on a single transaction connection. Mutations recalculate using catalog prices and the union of allergy exclusions, with the stricter diet and budget. A cart edit advances its version and removes any pending approval. A profile edit also removes approval. Restricted items already in a cart after a profile change block checkout until removed. No restaurant description is used to make ordering decisions. The dataset is_open field is authoritative.

Each preview stores a digest of a random ID, cart version, review snapshot, approval stage and expiry. Placement recomputes the snapshot and consumes only a matching record. The first confirmation above ₹2,000 rotates the ID. Final consumption, receipt insertion and clearing the cart commit together. The UI collects explicit consent. Future agent clients must independently wait for that consent before calling placement.

ETA is the longest preparation time plus straight-line Haversine travel at 25 km/h rounded up to minutes. The city centre is a labelled fallback. Simulation time is compressed and independent of this estimate. Reads derive PLACED, ACCEPTED, PREPARING, OUT_FOR_DELIVERY and DELIVERED from database time at 0, 10, 30, 60 and 120 seconds. Cancellation is persisted and allowed only before 30 seconds. The orders panel refreshes every five seconds.

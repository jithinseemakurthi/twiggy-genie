# Day 1 architecture

    React UI → same-origin Express API → PostgreSQL in private schema twiggy
                      ↓                       (PGlite locally)
               Supabase Auth when configured

The browser receives an HTTP-only SameSite Strict cookie. A random opaque session token is stored as a digest in the database. Local passwords use salted scrypt. In hosted mode Supabase verifies credentials and the API issues its own 12-hour session. Signing out removes that session. Supabase-side revocations are not synchronized with active app sessions.

The server resolves identity from a cookie or bearer session. Profile updates use only that identity. Evaluator accounts have no password and use independent tokens. Catalog reads are public. Restaurant descriptions are untrusted and excluded from listing responses.

- users 1 → many sessions, carts and orders. Profile preferences live in a JSONB field.
- restaurants 1 → many dishes. Cart and order lines reference those dishes.
- intents contain the original evaluation inputs and expected outcomes.

The importer runs a transaction and preserves organizer IDs. Embedded PostgreSQL keeps development reproducible without Docker. A single database connection keeps setup small. Before public load, add connection pooling, scheduled cleanup of expired sessions and evaluation users, a deployment-aware rate limiter and live auth tests. Ordering tables are groundwork only.

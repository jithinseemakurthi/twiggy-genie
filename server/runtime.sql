-- Run after seeding as the database owner. Provision the dedicated login separately.
begin;
revoke all on schema twiggy from public, anon, authenticated;
revoke all on all tables in schema twiggy from public, anon, authenticated;
revoke all on all sequences in schema twiggy from public, anon, authenticated;
revoke execute on all routines in schema twiggy from public, anon, authenticated;
-- Defaults are scoped to objects created by the owner running this script.
alter default privileges in schema twiggy revoke all on tables from anon, authenticated;
alter default privileges in schema twiggy revoke all on sequences from anon, authenticated;
-- Future routines must explicitly revoke PUBLIC execute at creation.
grant usage on schema twiggy to twiggy_runtime;
grant select on twiggy.restaurants, twiggy.dishes to twiggy_runtime;
grant select (id, email, kind, profile), insert (id, email, kind, profile), update (profile)
  on twiggy.users to twiggy_runtime;
grant select, insert, delete on twiggy.sessions to twiggy_runtime;
grant select,insert,update on twiggy.carts to twiggy_runtime;
grant select,insert,update,delete on twiggy.cart_items,twiggy.confirmations to twiggy_runtime;
grant select,insert,update(status) on twiggy.orders to twiggy_runtime;
grant select,insert on twiggy.order_items to twiggy_runtime;
grant select,insert,update on twiggy.rooms,twiggy.dialogues to twiggy_runtime;
grant select,insert,update on twiggy.quotas to twiggy_runtime;
alter table twiggy.quotas enable row level security;
drop policy if exists runtime_quota on twiggy.quotas;
create policy runtime_quota on twiggy.quotas to twiggy_runtime using (true) with check (true);
commit;

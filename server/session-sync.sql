-- Hosted only. Run as database owner after schema.sql and runtime.sql.
begin;
alter table twiggy.sessions add column if not exists provider_id uuid;
create or replace function twiggy.session_active(token_digest text)
returns boolean language sql stable security definer set search_path = ''
as $check$
 select exists (
   select 1 from twiggy.sessions s
   join twiggy.sessions root on root.digest=coalesce(s.parent_digest,s.digest)
     and root.owner=s.owner and root.parent_digest is null
   join auth.sessions a on a.id=root.provider_id and a.user_id=root.owner
   join auth.users u on u.id=a.user_id
   where s.digest=token_digest and s.expires>now() and root.expires>now()
     and (a.not_after is null or a.not_after>now())
     and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
 );
$check$;
revoke all on function twiggy.session_active(text) from public, anon, authenticated;
grant execute on function twiggy.session_active(text) to twiggy_runtime;
commit;

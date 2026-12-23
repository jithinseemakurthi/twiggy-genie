begin;
create extension if not exists pg_cron;
select cron.schedule('twiggy-retention','17 * * * *',$job$
do $cleanup$
declare ids uuid[];
begin
 delete from twiggy.quotas where expires<=now();
 delete from twiggy.sessions where expires<=now();
 delete from twiggy.rooms where expires<=now();
 select array_agg(id) into ids from (
  select id from twiggy.users u where kind='eval'
  and created_at<now()-interval '7 days'
  and not exists(select 1 from twiggy.sessions where owner=u.id)
  and not exists(select 1 from twiggy.rooms where host=u.id)
  order by created_at limit 500 for update skip locked
 ) candidates;
 delete from twiggy.cart_items where cart in (select id from twiggy.carts where owner=any(ids));
 delete from twiggy.carts where owner=any(ids);
 delete from twiggy.order_items where order_id in (select id from twiggy.orders where owner=any(ids));
 delete from twiggy.orders where owner=any(ids);
 delete from twiggy.users where kind='eval' and id=any(ids);
end
$cleanup$;
$job$);
commit;

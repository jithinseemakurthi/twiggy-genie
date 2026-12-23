create schema if not exists twiggy;
revoke all on schema twiggy from public;
create table if not exists twiggy.users(
 id uuid primary key, email text unique, password_hash text, kind text not null check(kind in ('local','supabase','eval')),
 profile jsonb not null default '{}', created_at timestamptz default now()
);
create table if not exists twiggy.sessions(
 digest text primary key, owner uuid references twiggy.users on delete cascade not null, expires timestamptz not null
);
alter table twiggy.sessions add column if not exists parent_digest text references twiggy.sessions(digest) on delete cascade;
alter table twiggy.sessions add column if not exists provider_id uuid;
create unique index if not exists one_assistant_per_session on twiggy.sessions(parent_digest);
create table if not exists twiggy.restaurants(
 id text primary key,name text not null,city text not null,cuisine text not null,description text,
 lat float8,lng float8,rating float8,open_hours text,is_open boolean,price_band integer
);
create table if not exists twiggy.dishes(
 id text primary key,restaurant_id text references twiggy.restaurants not null,name text not null,
 veg_type text,jain_friendly boolean,spice_level integer,allergens text[],price integer check(price>0),prep_minutes integer,rating float8
);
create index if not exists menu_lookup on twiggy.dishes(restaurant_id);
create table if not exists twiggy.intents(id int primary key,profile jsonb,text text,expect jsonb);
create table if not exists twiggy.carts(id uuid primary key,owner uuid not null references twiggy.users,version integer default 1);
create table if not exists twiggy.cart_items(cart uuid references twiggy.carts,dish text references twiggy.dishes,quantity int check(quantity>0),primary key(cart,dish));
create table if not exists twiggy.orders(id uuid primary key,owner uuid not null references twiggy.users,status text not null,total integer not null,created_at timestamptz default now());
create table if not exists twiggy.order_items(order_id uuid references twiggy.orders,dish text references twiggy.dishes,quantity int check(quantity>0),price int not null,primary key(order_id,dish));
create unique index if not exists one_cart on twiggy.carts(owner);
alter table twiggy.carts add column if not exists constraints_json jsonb not null default '{}';
alter table twiggy.orders add column if not exists summary jsonb not null default '{}';
create index if not exists order_history on twiggy.orders(owner,created_at desc);
create table if not exists twiggy.confirmations(
 cart uuid primary key references twiggy.carts on delete cascade,
 digest text not null, version int not null, snapshot jsonb not null,
 expires timestamptz not null, second_step boolean not null default false
);
create table if not exists twiggy.rooms(
 id uuid primary key, host uuid not null references twiggy.users,
 restaurant text not null references twiggy.restaurants, lines jsonb not null default '[]',
 version int not null default 1, expires timestamptz not null default (now()+interval '2 hours'),
 placed uuid references twiggy.orders
);
create index if not exists rooms_host on twiggy.rooms(host,expires);
create table if not exists twiggy.dialogues(
 session_id text primary key references twiggy.sessions(digest) on delete cascade,
 state jsonb not null default '{}', revision int not null default 0, busy_until timestamptz
);
create table if not exists twiggy.quotas(
  bucket text primary key, hits integer not null, expires timestamptz not null
);
create index if not exists quota_expiry on twiggy.quotas(expires);

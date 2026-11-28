-- ─────────────────────────────────────────────────────────────
--  supabase-setup.sql
--  Paste this whole file into Supabase → SQL Editor → New query → Run.
--  It creates the tables and the security rules. Safe to run once.
-- ─────────────────────────────────────────────────────────────

-- 1) Usernames. One row per account.
create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  username   text not null unique check (username ~ '^[a-z0-9_-]{3,20}$'),
  created_at timestamptz not null default now()
);

-- 2) Wishlist cards. One row per card on someone's list.
create table public.wishlist_items (
  id          bigint generated always as identity primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  card_id     text,                       -- TCGdex card id (empty for hand-added cards)
  name        text not null check (char_length(name) <= 120),
  set_name    text,
  card_number text,
  image_url   text,
  artist      text,
  rarity      text,
  variant     text,                       -- e.g. "normal", "reverse-holofoil"
  last_price  numeric(10, 2),             -- USD, refreshed whenever the list is opened
  tags        text[] not null default '{}',
  notes       text not null default '' check (char_length(notes) <= 2000),
  created_at  timestamptz not null default now()
);
create index wishlist_items_user_idx on public.wishlist_items (user_id);

-- 3) When someone signs up, copy their username into profiles automatically.
create function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, username)
  values (new.id, lower(new.raw_user_meta_data ->> 'username'));
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 4) Security rules ("row-level security").
--    Everyone can VIEW lists (that's what makes share links work).
--    Only the owner can ADD, EDIT or REMOVE their own cards.
alter table public.profiles       enable row level security;
alter table public.wishlist_items enable row level security;

create policy "Anyone can see usernames"
  on public.profiles for select using (true);

create policy "Anyone can see wishlists"
  on public.wishlist_items for select using (true);

create policy "Owners add their own cards"
  on public.wishlist_items for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Owners edit their own cards"
  on public.wishlist_items for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Owners remove their own cards"
  on public.wishlist_items for delete to authenticated
  using ((select auth.uid()) = user_id);

-- 5) Let the website talk to these tables (the rules above still apply).
grant select on public.profiles to anon, authenticated;
grant select on public.wishlist_items to anon, authenticated;
grant insert, update, delete on public.wishlist_items to authenticated;

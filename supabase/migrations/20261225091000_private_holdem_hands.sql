-- One current hand per account. The browser only needs the publishable key.
create table public.holdem_hands (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  revision bigint not null default 1 check (revision > 0),
  hand jsonb not null check (
    jsonb_typeof(hand) = 'object'
    and hand ?& array['playerCount', 'names', 'me', 'dealer', 'bets', 'cards', 'street']
    and octet_length(hand::text) <= 32768
  )
);

alter table public.holdem_hands enable row level security;
revoke all on table public.holdem_hands from public, anon, authenticated;
grant select, insert on table public.holdem_hands to authenticated;
grant update (hand, revision) on table public.holdem_hands to authenticated;

create policy "read own hand" on public.holdem_hands
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "create own hand" on public.holdem_hands
  for insert to authenticated with check ((select auth.uid()) = user_id and revision = 1);
create policy "update own hand" on public.holdem_hands
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

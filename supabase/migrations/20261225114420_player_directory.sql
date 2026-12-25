-- Keep the directory separate so an older browser saving a hand cannot erase it.
alter table public.holdem_hands add column roster jsonb not null default '[]'::jsonb
  check (jsonb_typeof(roster) = 'array' and octet_length(roster::text) <= 262144);

grant update (roster) on public.holdem_hands to authenticated;

-- Import existing seat names, retaining their order and the first spelling.
update public.holdem_hands as h set roster = (
  select coalesce(jsonb_agg(name order by seat), '[]'::jsonb)
  from (
    select distinct on (lower(btrim(value))) btrim(value) as name, seat
    from jsonb_array_elements_text(h.hand->'names') with ordinality as seats(value, seat)
    where btrim(value) <> ''
    order by lower(btrim(value)), seat
  ) as players
) where jsonb_typeof(h.hand->'names') = 'array';

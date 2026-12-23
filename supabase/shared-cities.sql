-- Shared city cache: the first person to open a city loads it from OpenStreetMap,
-- and everyone after them gets the saved copy (see src/services/sharedCities.ts).
--
-- Setup: Supabase > SQL Editor > New query, paste this whole file, press Run.
-- Safe to run again. Nothing about people is stored, only public place data.

create table if not exists public.shared_cities (
  id text not null,
  -- Layout of `bundle`. The app raises it when the layout changes, so old and new apps never mix.
  version integer not null,
  bundle jsonb not null,
  -- How many map parts (start points, food, neighborhoods) are still missing from the copy.
  missing integer not null,
  -- When the city was loaded from the map, by this server's clock.
  fetched_at timestamptz not null default now(),
  saved_at timestamptz not null default now(),
  primary key (id, version)
);
create index if not exists shared_cities_saved_at on public.shared_cities (saved_at);

-- Anyone may read. Nobody may write to the table directly: saving goes through save_city below.
alter table public.shared_cities enable row level security;
drop policy if exists "anyone can read shared cities" on public.shared_cities;
create policy "anyone can read shared cities" on public.shared_cities for select using (true);
revoke all on public.shared_cities from anon, authenticated;
grant select on public.shared_cities to anon, authenticated;

-- Saves a city. Returns 'saved', or 'kept' when the copy already there is as good.
-- A copy is only replaced when the new one has more of the city, or the old one is
-- over 90 days old (SHARED_CITY.maxAgeDays in the app). So a good copy can't be overwritten.
create or replace function public.save_city(p_id text, p_version integer, p_bundle jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  old public.shared_cities;
  new_missing integer;
begin
  if p_id is null or p_id !~ '^osm-[nwr][0-9]{1,13}$' or p_version is null or p_version not between 1 and 1000 then
    raise exception 'not a city id';
  end if;
  if p_bundle is null or octet_length(p_bundle::text) > 900000 then
    raise exception 'city is empty or too big';
  end if;
  if p_bundle #>> '{destination,id}' is distinct from p_id
    or jsonb_typeof(p_bundle -> 'attractions') is distinct from 'array'
    or jsonb_typeof(p_bundle #> '{neighborhoods,features}') is distinct from 'array'
    or jsonb_typeof(p_bundle -> 'pending') is distinct from 'array' then
    raise exception 'not a city';
  end if;
  if jsonb_array_length(p_bundle -> 'attractions') not between 5 and 400
    or jsonb_array_length(p_bundle #> '{neighborhoods,features}') > 200 then
    raise exception 'unlikely number of places';
  end if;
  -- Safety ratings are never shared: every device checks the cited sources itself.
  if exists (
    select 1 from jsonb_array_elements(p_bundle #> '{neighborhoods,features}') f
    where f #>> '{properties,cautionLevel}' is distinct from 'unknown'
  ) then
    raise exception 'safety ratings are not shared';
  end if;

  select count(*) into new_missing
    from (values ('presets'), ('food'), ('areas')) part (name)
    where (p_bundle -> 'pending') ? part.name;

  -- One save at a time per city, so two people opening it together can't clash.
  perform pg_advisory_xact_lock(hashtext(p_id));
  select * into old from public.shared_cities c where c.id = p_id and c.version = p_version;
  if found and not (
    new_missing < old.missing
    or (new_missing = old.missing and old.fetched_at < now() - interval '90 days')
  ) then
    return 'kept';
  end if;

  -- Against flooding: at most 200 saves an hour in all, and stay under the free plan's 500 MB.
  if (select count(*) from public.shared_cities c where c.saved_at > now() - interval '1 hour') >= 200 then
    raise exception 'too many cities saved this hour';
  end if;
  if pg_total_relation_size('public.shared_cities') > 400 * 1024 * 1024 then
    raise exception 'city storage is full';
  end if;

  insert into public.shared_cities as c (id, version, bundle, missing) values (p_id, p_version, p_bundle, new_missing)
  on conflict (id, version) do update set
    bundle = excluded.bundle,
    missing = excluded.missing,
    saved_at = now(),
    -- Filling in a recent copy's missing parts doesn't make its sights any newer.
    fetched_at = case when c.fetched_at < now() - interval '90 days' then now() else c.fetched_at end;
  return 'saved';
end $$;
revoke all on function public.save_city(text, integer, jsonb) from public;
grant execute on function public.save_city(text, integer, jsonb) to anon, authenticated;

-- Make the new table and function visible to the app right away.
notify pgrst, 'reload schema';

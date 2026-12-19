-- Wayside Local: the shared place feed.
-- Paste this whole file into Supabase > SQL Editor > New query, and press Run. Safe to run again.
-- Everyone signs in anonymously (Authentication > Sign In / Providers > "Allow anonymous sign-ins").

-- Posts ---------------------------------------------------------------------
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  city_id text not null check (char_length(city_id) between 1 and 80),
  place_id text check (char_length(place_id) <= 200),
  place_name text not null check (char_length(place_name) between 1 and 80),
  kind text not null check (kind in ('review', 'snap', 'happening')),
  body text not null default '' check (char_length(body) <= 1500),
  rating smallint check (rating between 1 and 5),
  photo_path text check (char_length(photo_path) <= 200),
  author_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  author_name text not null check (char_length(author_name) between 1 and 40),
  created_at timestamptz not null default now(),
  ends_at timestamptz,
  report_count integer not null default 0,
  -- A review needs stars; short posts stay short; a happening post ends within a day.
  constraint review_has_rating check (kind <> 'review' or rating is not null),
  constraint short_posts_are_short check (kind = 'review' or char_length(body) <= 280),
  constraint happening_ends check (kind <> 'happening' or (ends_at is not null and ends_at <= created_at + interval '25 hours'))
);
create index if not exists posts_city_time on public.posts (city_id, created_at desc);
create index if not exists posts_author_time on public.posts (author_id, created_at desc);

create table if not exists public.post_helpful (
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  primary key (post_id, user_id)
);

create table if not exists public.post_reports (
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

-- Each report bumps the post's counter (people can't edit the counter themselves).
create or replace function public.count_report() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.posts set report_count = report_count + 1 where id = new.post_id;
  return new;
end $$;
drop trigger if exists count_report on public.post_reports;
create trigger count_report after insert on public.post_reports for each row execute function public.count_report();

-- At most 20 posts per person per hour, against spam.
create or replace function public.limit_posts() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.posts where author_id = new.author_id and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'rate limit: too many posts, try again later';
  end if;
  new.created_at := now();
  new.report_count := 0;
  return new;
end $$;
drop trigger if exists limit_posts on public.posts;
create trigger limit_posts before insert on public.posts for each row execute function public.limit_posts();

-- Who can do what -------------------------------------------------------------
alter table public.posts enable row level security;
alter table public.post_helpful enable row level security;
alter table public.post_reports enable row level security;

-- Posts reported by 3 or more people are hidden from everyone but their author.
drop policy if exists "read posts" on public.posts;
create policy "read posts" on public.posts for select to authenticated
  using (report_count < 3 or author_id = (select auth.uid()));
drop policy if exists "write own posts" on public.posts;
create policy "write own posts" on public.posts for insert to authenticated
  with check (author_id = (select auth.uid()));
drop policy if exists "delete own posts" on public.posts;
create policy "delete own posts" on public.posts for delete to authenticated
  using (author_id = (select auth.uid()));

drop policy if exists "read helpful" on public.post_helpful;
create policy "read helpful" on public.post_helpful for select to authenticated using (true);
drop policy if exists "mark helpful" on public.post_helpful;
create policy "mark helpful" on public.post_helpful for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "unmark helpful" on public.post_helpful;
create policy "unmark helpful" on public.post_helpful for delete to authenticated using (user_id = (select auth.uid()));

-- You only ever see your own reports; others are just a count on the post.
drop policy if exists "read own reports" on public.post_reports;
create policy "read own reports" on public.post_reports for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "report" on public.post_reports;
create policy "report" on public.post_reports for insert to authenticated with check (user_id = (select auth.uid()));

-- Photos: a public bucket; each person writes only in their own folder. 5 MB, images only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('post-photos', 'post-photos', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = 5242880, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "upload own photos" on storage.objects;
create policy "upload own photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'post-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "delete own photos" on storage.objects;
create policy "delete own photos" on storage.objects for delete to authenticated
  using (bucket_id = 'post-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

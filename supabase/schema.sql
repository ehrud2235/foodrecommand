-- 오늘 뭐 먹지: 사람별 기록 저장용 테이블
-- Supabase 대시보드 > SQL Editor에 통째로 붙여넣고 Run.
-- 행 수준 보안(RLS)으로 각자 자기 기록만 읽고 쓸 수 있다.

-- 먹은 기록: 계속 쌓인다
create table if not exists public.meals (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  category text not null default '기타' check (char_length(category) <= 20),
  meal text check (char_length(meal) <= 10),
  eaten_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists meals_user_eaten on public.meals (user_id, eaten_at desc);

alter table public.meals enable row level security;
drop policy if exists "meals: read own" on public.meals;
drop policy if exists "meals: add own" on public.meals;
drop policy if exists "meals: delete own" on public.meals;
create policy "meals: read own" on public.meals
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "meals: add own" on public.meals
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "meals: delete own" on public.meals
  for delete to authenticated using ((select auth.uid()) = user_id);

-- 취향: 좋아하는 것, 못 먹는 것, 메뉴별 학습 점수
create table if not exists public.prefs (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  likes text[] not null default '{}',
  dislikes text[] not null default '{}',
  feedback jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.prefs enable row level security;
drop policy if exists "prefs: own" on public.prefs;
create policy "prefs: own" on public.prefs
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

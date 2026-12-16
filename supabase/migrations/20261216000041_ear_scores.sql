-- 음감 게임 전체 랭킹(12/16) — 한 줄 = 한 사람(owner)의 한 주(week='w20261214' …) 또는 역대(week='all') 최고 기록.
-- owner 는 'u:<계정>' 또는 'g:<기기>' (rank_ups·solo_days 와 같은 이름표).
-- 점수는 브라우저가 보낸 문제 기록(log)을 서버가 lib/ear.ts 의 answer() 로 다시 계산한 값만 들어온다.
-- 표가 없을 때 웹은 랭킹만 숨기고 게임은 그대로 돈다 — 이 마이그레이션 전에도 안전하다.

create table ear_scores (
  week text not null check (char_length(week) between 3 and 12),
  owner text not null check (char_length(owner) between 3 and 80),
  score int not null check (score between 0 and 10000000),
  title text not null default 't0' check (char_length(title) <= 4),
  name text not null default '' check (char_length(name) <= 16),
  combo int not null default 0,
  plays int not null default 1,
  updated_at timestamptz not null default now(),
  primary key (week, owner)
);

create index ear_scores_rank on ear_scores (week, score desc);

-- 서버(서비스 키)만 읽고 쓴다 — 정책 없음.
alter table ear_scores enable row level security;

-- 한 판 기록: 그 주와 역대 두 줄에 "더 높을 때만" 올린다. 판 수는 늘 센다.
create or replace function ear_submit(p_owner text, p_week text, p_score int, p_title text, p_name text, p_combo int)
returns void
language sql
security definer
set search_path = public
as $$
  insert into ear_scores as e (week, owner, score, title, name, combo)
  values (p_week, p_owner, p_score, p_title, p_name, p_combo),
         ('all', p_owner, p_score, p_title, p_name, p_combo)
  on conflict (week, owner) do update set
    plays = e.plays + 1,
    name = case when excluded.name <> '' then excluded.name else e.name end,
    title = greatest(e.title, excluded.title),
    combo = greatest(e.combo, excluded.combo),
    updated_at = case when excluded.score > e.score then now() else e.updated_at end,
    score = greatest(e.score, excluded.score);
$$;

revoke execute on function ear_submit(text, text, int, text, text, int) from public, anon, authenticated;

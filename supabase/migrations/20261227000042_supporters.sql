-- 코코 후원자(12/27) — 한 줄 = 한 사람(owner: 'u:<계정>' 또는 'g:<기기>', ear_scores 와 같은 이름표).
-- 흐름: 결과 화면 "사 주기" → 후원 코드(code) 발급 → 입금자명을 코드로 바꿔 송금 → 운영자가 /admin/support 에서 승인.
-- 승인할 때마다 times +1, 랜덤 선물(코코 헤드셋 색 skins 또는 후원 목숨 lives +3)을 굴려 last_gift 에 남긴다.
-- 표가 없을 때 웹은 코드 없이 계좌만 보여 준다 — 이 마이그레이션 전에도 안전하다.

create table supporters (
  owner text primary key check (char_length(owner) between 3 and 80),
  code text not null unique check (char_length(code) between 4 and 10),
  created_at timestamptz not null default now(),
  approved_at timestamptz,
  times int not null default 0,
  skins text[] not null default '{}',
  lives int not null default 0 check (lives >= 0),
  last_gift text not null default ''
);

create index supporters_approved on supporters (approved_at) where times > 0;

-- 서버(서비스 키)만 읽고 쓴다 — 정책 없음.
alter table supporters enable row level security;

-- 후원 목숨 하나 쓰기 — 남은 게 있을 때만 줄이고, 남은 수를 돌려준다(없으면 -1).
create or replace function support_use_life(p_owners text[])
returns int
language sql
security definer
set search_path = public
as $$
  with pick as (
    select owner from supporters where owner = any(p_owners) and lives > 0 order by lives desc limit 1
  )
  update supporters s set lives = s.lives - 1
  from pick where s.owner = pick.owner
  returning s.lives;
$$;

revoke execute on function support_use_life(text[]) from public, anon, authenticated;

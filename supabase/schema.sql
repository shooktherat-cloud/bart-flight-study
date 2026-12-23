-- BART 飞行风险实验：Supabase 数据表
-- 用法：Supabase 控制台 -> SQL Editor -> New query -> 粘贴本文件 -> Run
-- 注意：anon 角色只能新增数据，不能读取、修改或删除；研究者通过控制台导出数据。

create extension if not exists pgcrypto;

create table if not exists public.bart_responses (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),

  -- 一条作答一行；session_id 唯一，重试时返回 409，前端会当作已成功
  session_id text not null unique,
  subject_id text not null,

  started_at timestamptz,
  finished_at timestamptz,
  duration_ms integer,
  age integer check (age is null or (age >= 16 and age <= 60)),
  flight_hours text,
  consent_version text,

  -- 心理资本（PPQ）总分与四维度分数
  ppq_total integer,
  ppq_self_efficacy integer,
  ppq_hope integer,
  ppq_resilience integer,
  ppq_optimism integer,

  -- BART 汇总指标（仅正式气球）
  total_score integer,
  mean_pumps double precision,
  adjusted_mean_pumps double precision,
  explosion_rate double precision,

  -- 完整原始作答（人口学、PPQ 每题、每个气球 trial、设备信息等）
  raw_session jsonb not null
);

comment on table public.bart_responses is '飞行技术专业学生 BART 风险决策研究匿名作答';

create index if not exists bart_responses_subject_id_idx on public.bart_responses (subject_id);
create index if not exists bart_responses_finished_at_idx on public.bart_responses (finished_at);

alter table public.bart_responses enable row level security;

-- 仅允许匿名前端写入。
drop policy if exists "anon can insert bart responses" on public.bart_responses;
create policy "anon can insert bart responses"
  on public.bart_responses
  for insert
  to anon
  with check (true);

revoke all on table public.bart_responses from anon;
revoke all on table public.bart_responses from authenticated;
grant usage on schema public to anon;
grant insert on table public.bart_responses to anon;

-- 确认权限（可选）：应能看到 anon 只有 INSERT
-- select grantee, privilege_type
-- from information_schema.role_table_grants
-- where table_name = 'bart_responses'
-- order by grantee, privilege_type;

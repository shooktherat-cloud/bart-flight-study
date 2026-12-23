-- 可直接粘贴到 Supabase SQL Editor 运行，并按结果区的下载按钮导出 CSV。
-- 三张表对应分析用的三个层级：被试 / 气球 trial / PPQ 题目。

-- 1) 被试级（每次提交一行）
select
  subject_id,
  session_id,
  created_at,
  started_at,
  finished_at,
  age,
  flight_hours,
  ppq_total,
  ppq_self_efficacy,
  ppq_hope,
  ppq_resilience,
  ppq_optimism,
  total_score,
  mean_pumps,
  adjusted_mean_pumps,
  explosion_rate,
  (raw_session->'bart'->>'taskDurationMs')::double precision / 1000 as task_duration_seconds,
  (raw_session->'bart'->'summary'->>'explosionCount')::int as explosion_count,
  (raw_session->'bart'->>'config') as bart_config
from public.bart_responses
order by created_at;

-- 2) 气球 trial 级（练习 + 正式；分析时筛选 phase = 'test'）
select
  r.subject_id,
  r.session_id,
  r.age,
  r.flight_hours,
  r.ppq_total,
  (t.elem->>'phase') as phase,
  (t.elem->>'round')::int as round,
  (t.elem->>'trialId') as trial_id,
  (t.elem->>'threshold')::int as threshold,
  (t.elem->>'pumps')::int as pumps,
  (t.elem->>'exploded')::boolean as exploded,
  (t.elem->>'collected')::boolean as collected,
  (t.elem->>'roundScore')::int as round_score,
  (t.elem->>'countedInTotal')::boolean as counted_in_total,
  (t.elem->>'durationMs')::int as duration_ms,
  (t.elem->'pumpTimesMs'->>0)::int as first_pump_ms
from public.bart_responses r
cross join lateral jsonb_array_elements(r.raw_session->'bart'->'trials')
  with ordinality as t(elem, ord)
order by r.created_at, t.ord;

-- 3) PPQ 题目级（每个被试每题一行，可用于信度/验证性因素分析）
select
  r.subject_id,
  r.session_id,
  (m.elem->>'order')::int as item_order,
  (m.elem->>'id') as item_id,
  (m.elem->>'dimension') as dimension,
  (m.elem->>'reverse')::boolean as reverse,
  (r.raw_session->'ppq'->'responses'->>(m.elem->>'id'))::int as raw_response,
  (r.raw_session->'ppq'->'itemScores'->>(m.elem->>'id'))::int as scored_response
from public.bart_responses r
cross join lateral jsonb_array_elements(r.raw_session->'ppq'->'itemMap') as m(elem)
order by r.created_at, (m.elem->>'order')::int;

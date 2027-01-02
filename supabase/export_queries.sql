-- V2.0（2027-01-02）：可直接粘贴到 Supabase SQL Editor 运行，并按结果区的下载按钮导出 CSV。
-- 分析主表：public.bart_responses_v3（表名沿用；V2.0 自变量为 RTPS 驾驶感觉寻求7题均分）。
-- 逐轮数据的完整版本在 raw_session 里；bart_trials 只是中断/异常排查用的逐轮日志。

-- 1) 被试级（每次完整提交一行）
select
  subject_id,
  session_id,
  created_at,
  protocol_version,
  app_version,
  age,
  gender,
  flight_hours_band,
  rtps_dss_mean,
  total_score,
  mean_pumps,
  adjusted_mean_pumps,
  explosion_rate,
  explosion_count,
  cashout_count,
  total_successful_pumps,
  total_explosion_attempts,
  total_pumps_attempted,
  (raw_session->'bart'->>'taskDurationMs')::double precision / 1000 as task_duration_seconds,
  (raw_session->'bart'->'config') as bart_config,
  (raw_session->'demographics') as demographics_raw
from public.bart_responses_v3
order by created_at;

-- 2) 气球 trial 级（练习 + 正式；分析时筛选 phase = 'test'）
select
  r.subject_id,
  r.session_id,
  r.age,
  r.gender,
  r.flight_hours_band,
  r.rtps_dss_mean,
  (t.elem->>'phase') as phase,
  (t.elem->>'round')::int as round,
  (t.elem->>'trialId') as trial_id,
  (t.elem->>'threshold')::int as threshold,
  (t.elem->>'pumps')::int as pumps_attempted,
  (t.elem->>'successfulPumps')::int as successful_pumps,
  (t.elem->>'explosionAttempts')::int as explosion_attempts,
  (t.elem->>'exploded')::boolean as exploded,
  (t.elem->>'collected')::boolean as collected,
  (t.elem->>'cashedOut')::boolean as cashed_out,
  (t.elem->>'roundScore')::int as round_score,
  (t.elem->>'earnedPoints')::int as earned_points,
  (t.elem->>'countedInTotal')::boolean as counted_in_total,
  (t.elem->>'durationMs')::int as duration_ms,
  (t.elem->'pumpTimesMs'->>0)::int as first_pump_ms
from public.bart_responses_v3 r
cross join lateral jsonb_array_elements(r.raw_session->'bart'->'trials')
  with ordinality as t(elem, ord)
order by r.created_at, t.ord;

-- 3) RTPS（驾驶）感觉寻求题目级（每个被试在7个因子上每题一行，可用于信度/描述分析）
select
  r.subject_id,
  r.session_id,
  (m.elem->>'order')::int as item_order,
  (m.elem->>'id') as item_id,
  (m.elem->>'originalNumber')::int as original_item_number,
  (m.elem->>'dimension') as dimension,
  (m.elem->>'reverse')::boolean as reverse,
  (r.raw_session->'rtpsDss'->'responses'->>(m.elem->>'id'))::int as raw_response,
  (r.raw_session->'rtpsDss'->'itemScores'->>(m.elem->>'id'))::int as scored_response
from public.bart_responses_v3 r
cross join lateral jsonb_array_elements(r.raw_session->'rtpsDss'->'itemMap') as m(elem)
order by r.created_at, (m.elem->>'order')::int;

-- 4) 逐轮日志（用于检查中断、异常会话、重复或缺失的轮次）
--    完整被试的最终分析优先用上面的 raw_session trials；本表可辅助核对。
--    bart_trials 中保留了历史版本记录，这里只导出当前 V2.0（上限32）记录。
select
  subject_id,
  session_id,
  trial_number,
  phase,
  threshold,
  pumps_attempted,
  successful_pumps,
  explosion_attempts,
  exploded,
  cashed_out,
  earned_points,
  duration_ms,
  pump_times_ms,
  created_at
from public.bart_trials
where protocol_version = 'V2.0-20270102'
order by created_at, session_id, trial_number;

-- 5) 服务器端阈值审计表（仅当前 V2.0；每个 session 应恰好 30 行，1..32 均为整数）
select
  t.session_id,
  t.subject_id,
  count(*) as threshold_count,
  min(t.threshold) as min_threshold,
  max(t.threshold) as max_threshold,
  min(t.trial_number) as min_trial,
  max(t.trial_number) as max_trial
from public.bart_thresholds t
join public.bart_responses_v3 r on r.session_id = t.session_id
group by t.session_id, t.subject_id
order by max(t.created_at);

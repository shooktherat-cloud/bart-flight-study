-- V2.0 迁移：自变量由 PPQ 心理资本改为 RTPS“（驾驶）感觉寻求”因子均分
-- 仅用于已存在 V1.1 表结构且当前 bart_responses_v3 为空的项目。
-- 用法：Supabase SQL Editor 中整段运行。

begin;

alter table public.bart_responses_v3 drop column if exists ppq_total;
alter table public.bart_responses_v3 drop column if exists ppq_self_efficacy;
alter table public.bart_responses_v3 drop column if exists ppq_hope;
alter table public.bart_responses_v3 drop column if exists ppq_resilience;
alter table public.bart_responses_v3 drop column if exists ppq_optimism;

alter table public.bart_responses_v3 add column if not exists rtps_dss_mean double precision;
alter table public.bart_responses_v3 drop constraint if exists bart_responses_v3_rtps_dss_mean_check;
alter table public.bart_responses_v3
  add constraint bart_responses_v3_rtps_dss_mean_check
  check (rtps_dss_mean is null or (rtps_dss_mean >= 1 and rtps_dss_mean <= 5));

alter table public.bart_responses_v3
  alter column protocol_version set default 'V2.0-20270102';

comment on table public.bart_responses_v3 is
  'V2.0 匿名作答：RTPS（驾驶）感觉寻求7题均分（1–5）、BART 30轮/上限32、阈值1–32均匀；年龄、性别、飞行小时区间';
comment on column public.bart_responses_v3.rtps_dss_mean is
  'RTPS（驾驶）感觉寻求因子7题均分（原量表第8–14题；Likert 1–5；原文未报告反向题）';
comment on table public.bart_thresholds is
  'BART阈值审计（含历史版本；当前V2.0为每轮从1..32独立均匀抽取）';

commit;

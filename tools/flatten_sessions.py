#!/usr/bin/env python3
"""把 Supabase 导出的 bart_responses_v3 表整理成分析用的 CSV。

用法：
    python flatten_sessions.py --input bart_responses_v3.csv --out dir
    python flatten_sessions.py --input bart_responses_v3.json --out dir

输入：Supabase 表编辑器导出的 CSV（必须含 raw_session 列），或同内容的 JSON 数组。
输出：
    sessions.csv     每个被试一行（含 RTPS 驾驶感觉寻求均分与 BART 汇总）
    trials.csv       每个气球一行（含练习；分析时筛 phase == 'test'）
    rtps_dss_items.csv  每个被试在7个因子上每题一行（含原始分与计分后分数）
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import pandas as pd


def load_table(path: Path) -> pd.DataFrame:
    suffix = path.suffix.lower()
    if suffix == ".json":
        with path.open("r", encoding="utf-8-sig") as handle:
            data = json.load(handle)
        return pd.DataFrame(data)
    if suffix in {".csv", ".tsv"}:
        sep = "\t" if suffix == ".tsv" else ","
        return pd.read_csv(path, sep=sep, encoding="utf-8-sig")
    raise SystemExit("输入文件必须是 Supabase 导出的 .csv 或 .json")


def as_dict(value):
    if value is None:
        return {}
    if isinstance(value, dict):
        return value
    if isinstance(value, float) and pd.isna(value):
        return {}
    if not isinstance(value, str) or not value.strip():
        return {}
    try:
        parsed = json.loads(value)
        return parsed if isinstance(parsed, dict) else {}
    except json.JSONDecodeError:
        return {}


def first_value(*values):
    for value in values:
        if value is not None and not (isinstance(value, float) and pd.isna(value)):
            return value
    return None


def build_tables(df: pd.DataFrame):
    sessions = []
    trials = []
    items = []

    for _, row in df.iterrows():
        raw = as_dict(row.get("raw_session"))
        if not raw:
            continue

        demographics = raw.get("demographics") or {}
        dss = raw.get("rtpsDss") or {}
        bart = raw.get("bart") or {}
        summary = bart.get("summary") or {}
        responses = dss.get("responses") or {}
        item_scores = dss.get("itemScores") or {}

        subject_id = first_value(raw.get("subjectId"), row.get("subject_id"))
        session_id = first_value(raw.get("sessionId"), row.get("session_id"))

        sessions.append(
            {
                "subject_id": subject_id,
                "session_id": session_id,
                "protocol_version": raw.get("protocolVersion"),
                "app_version": raw.get("appVersion"),
                "age": first_value(demographics.get("age"), row.get("age")),
                "gender": first_value(demographics.get("gender"), row.get("gender")),
                "flight_hours_band": first_value(
                    demographics.get("flightHours"), row.get("flight_hours_band")
                ),
                "rtps_dss_mean": first_value(dss.get("mean"), row.get("rtps_dss_mean")),
                "rtps_dss_item_count": dss.get("itemCount"),
                "total_score": first_value(summary.get("totalScore"), row.get("total_score")),
                "mean_pumps": first_value(summary.get("meanPumps"), row.get("mean_pumps")),
                "adjusted_mean_pumps": first_value(
                    summary.get("adjustedMeanPumps"), row.get("adjusted_mean_pumps")
                ),
                "explosion_rate": first_value(
                    summary.get("explosionRate"), row.get("explosion_rate")
                ),
                "cashout_count": first_value(summary.get("cashoutCount"), row.get("cashout_count")),
                "total_successful_pumps": first_value(
                    summary.get("totalSuccessfulPumps"), row.get("total_successful_pumps")
                ),
                "total_explosion_attempts": first_value(
                    summary.get("totalExplosionAttempts"), row.get("total_explosion_attempts")
                ),
                "total_pumps_attempted": first_value(
                    summary.get("totalPumpsAttempted"), row.get("total_pumps_attempted")
                ),
                "explosion_count": summary.get("explosionCount"),
                "test_trials": summary.get("trialCount"),
                "task_duration_ms": bart.get("taskDurationMs"),
                "started_at": raw.get("startedAt"),
                "finished_at": raw.get("finishedAt"),
                "duration_ms": raw.get("durationMs"),
                "backend": (raw.get("dataQuality") or {}).get("backend"),
                "rtps_dss_placeholder_items": (raw.get("dataQuality") or {}).get(
                    "scalePlaceholderItems"
                ),
            }
        )

        for trial in bart.get("trials") or []:
            pump_times = trial.get("pumpTimesMs") or []
            exploded = trial.get("exploded")
            pumps = trial.get("pumps")
            successful_pumps = trial.get("successfulPumps")
            if successful_pumps is None and pumps is not None:
                successful_pumps = max(0, pumps - 1) if exploded else pumps
            trials.append(
                {
                    "subject_id": subject_id,
                    "session_id": session_id,
                    "phase": trial.get("phase"),
                    "round": trial.get("round"),
                    "trial_id": trial.get("trialId"),
                    "threshold": trial.get("threshold"),
                    "pumps": pumps,
                    "successful_pumps": successful_pumps,
                    "explosion_attempts": trial.get("explosionAttempts"),
                    "exploded": exploded,
                    "collected": trial.get("collected"),
                    "cashed_out": trial.get("cashedOut"),
                    "round_score": trial.get("roundScore"),
                    "earned_points": trial.get("earnedPoints"),
                    "counted_in_total": trial.get("countedInTotal"),
                    "total_score_after": trial.get("totalScoreAfter"),
                    "duration_ms": trial.get("durationMs"),
                    "first_pump_ms": pump_times[0] if pump_times else None,
                    "pump_times_ms": json.dumps(pump_times, ensure_ascii=False),
                    "started_at": trial.get("startedAt"),
                    "ended_at": trial.get("endedAt"),
                }
            )

        item_map = dss.get("itemMap") or []
        if item_map:
            for entry in item_map:
                item_id = entry.get("id")
                response = responses.get(item_id)
                scored = item_scores.get(item_id)
                items.append(
                    {
                        "subject_id": subject_id,
                        "session_id": session_id,
                        "order": entry.get("order"),
                        "item_id": item_id,
                        "original_item_number": entry.get("originalNumber"),
                        "dimension": entry.get("dimension"),
                        "reverse": entry.get("reverse"),
                        "raw_response": response,
                        "scored_response": scored,
                    }
                )

    return pd.DataFrame(sessions), pd.DataFrame(trials), pd.DataFrame(items)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", required=True, help="Supabase 导出的 CSV / JSON 文件")
    parser.add_argument("--out", default="export", help="输出目录")
    args = parser.parse_args()

    input_path = Path(args.input)
    output_dir = Path(args.out)
    output_dir.mkdir(parents=True, exist_ok=True)

    df = load_table(input_path)
    if "raw_session" not in df.columns:
        raise SystemExit("输入表缺少 raw_session 列。请从 Supabase 的 bart_responses_v3 表导出。")

    sessions, trials, items = build_tables(df)
    sessions.to_csv(output_dir / "sessions.csv", index=False, encoding="utf-8-sig")
    trials.to_csv(output_dir / "trials.csv", index=False, encoding="utf-8-sig")
    items.to_csv(output_dir / "rtps_dss_items.csv", index=False, encoding="utf-8-sig")

    print(f"已输出到 {output_dir.resolve()}")
    print(f"被试数（sessions）：{len(sessions)}")
    print(f"气球 trial 数（trials）：{len(trials)}")
    print(f"RTPS 驾驶感觉寻求题目行数（rtps_dss_items）：{len(items)}")


if __name__ == "__main__":
    main()

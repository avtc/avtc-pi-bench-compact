// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 avtc <tarasenkov@gmail.com>

// Merged full-report view across runs: each contributing run supplies an arm subset
// (e.g. the baseline arms from one run + re-compact arms from a scoped re-run), and
// the merged result-JSON renders through the ordinary headline report — the metric
// table with ΔvsA1, probe breakdown, compaction-cost breakdown, reliability. Comparative ranks
// are per-run cross-arm artifacts and are DROPPED in a merge (each arm's own rank
// cell still carries its source run's ranking).

import type { ArmId } from "../config/types.js";
import type { BenchResultJson } from "./result-json.js";

/** One contributing run: its result-JSON + the arm subset it supplies (undefined = all). */
export interface MergeSource {
  readonly runId: string;
  readonly result: BenchResultJson;
  readonly arms?: readonly ArmId[];
}

/** Merge outcome: the merged result-JSON, or a plain-language error. */
export type MergeResult = { readonly ok: true; readonly merged: BenchResultJson } | { readonly ok: false; readonly error: string };

/** Merge the sources' arm subsets into one result-JSON (first source supplies the
 *  header fields: timestamp, config, metricDefs, artifacts). Pure. */
export function mergeResultJsons(sources: readonly MergeSource[]): MergeResult {
  if (sources.length < 2) {
    return { ok: false, error: "merging requires at least two runs (e.g. runA:A1,A2 runB:A3)" };
  }
  const scenarioIds = new Set(sources.map((s) => s.result.scenario.id));
  if (scenarioIds.size > 1) {
    return { ok: false, error: `cannot merge runs from different scenarios ([${[...scenarioIds].join(", ")}])` };
  }
  const arms: Partial<Record<ArmId, BenchResultJson["arms"][ArmId]>> = {};
  const toolVersions: BenchResultJson["toolVersions"] = {};
  const failures: BenchResultJson["failures"][number][] = [];
  const seenFrom = new Map<ArmId, string>();
  for (const source of sources) {
    const keep = source.arms === undefined ? null : new Set(source.arms);
    for (const [arm, armResult] of Object.entries(source.result.arms) as [ArmId, BenchResultJson["arms"][ArmId]][]) {
      if (armResult === undefined) continue;
      if (keep !== null && !keep.has(arm)) continue;
      const prior = seenFrom.get(arm);
      if (prior !== undefined) {
        return { ok: false, error: `arm ${arm} is selected twice (run ${prior} and run ${source.runId}) — each arm may come from one run` };
      }
      seenFrom.set(arm, source.runId);
      arms[arm] = armResult;
      const version = source.result.toolVersions[arm];
      if (version !== undefined) toolVersions[arm] = version;
    }
    failures.push(...source.result.failures);
  }
  const first = sources[0].result;
  const merged: BenchResultJson = {
    ...first,
    runId: sources.map((s) => s.runId).join("+"),
    arms,
    toolVersions,
    // Comparative rankings are per-run cross-arm artifacts — a merged view spans
    // runs, so the Verdicts section is dropped (per-arm rank cells remain, each
    // carrying its source run's ranking).
    ranks: {},
    failures,
  };
  return { ok: true, merged };
}

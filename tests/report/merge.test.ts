// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 avtc <tarasenkov@gmail.com>

// Tests for the cross-run arm-subset merge (--merge): disjoint arms combine into
// one full-report result-JSON; comparative ranks drop; duplicates/scenario
// mismatches are rejected.

import { describe, expect, it } from "vitest";
import type { ArmId } from "../../src/config/types.js";
import type { BenchResultJson } from "../../src/report/result-json.js";
import { mergeResultJsons } from "../../src/report/merge.js";

const DEFS = {} as BenchResultJson["metricDefs"];

function mkResult(runId: string, arms: readonly ArmId[]): BenchResultJson {
  const armMap: Partial<Record<ArmId, BenchResultJson["arms"][ArmId]>> = {};
  for (const arm of arms) {
    armMap[arm] = {
      tool: `tool-${arm}`,
      runsCompleted: 1,
      runsFailed: 0,
      metrics: { "E5.1": { rate: 0.5, ci: [0, 1], n: 3 } },
    };
  }
  return {
    schema: "bench-compact.result-v1",
    runId,
    cfgId: "cfg-x",
    timestamp: "2026-08-17T00:00:00Z",
    piVersion: null,
    scenario: { id: "scen-1", manifestRef: "/m.json" },
    config: { armsEnabled: [...arms] } as BenchResultJson["config"],
    toolVersions: Object.fromEntries(arms.map((a) => [a, { source: "git", commit: "abc", dirty: false }])),
    metricDefs: DEFS,
    arms: armMap,
    ranks: { E1: { order: [...arms], elo: {} } },
    failures: arms.includes("A3") ? [{ arm: "A3", run: 1, phase: "probe", reason: "r", traceBranch: "b", resolved: false }] : [],
    artifacts: { scenarioRepo: "/repo", branches: [], judgeDir: "/j", config: "/c" },
  };
}

describe("mergeResultJsons (--merge full report across runs)", () => {
  it("combines disjoint arm subsets: arms + toolVersions + failures union, runId joined", () => {
    const merged = mergeResultJsons([
      { runId: "2026-08-16-4", result: mkResult("2026-08-16-4", ["A1", "A2"]), arms: ["A1", "A2"] },
      { runId: "2026-08-17-2", result: mkResult("2026-08-17-2", ["A3"]), arms: ["A3"] },
    ]);
    expect(merged.ok).toBe(true);
    if (!merged.ok) return;
    expect(Object.keys(merged.merged.arms).sort()).toEqual(["A1", "A2", "A3"]);
    expect(merged.merged.runId).toBe("2026-08-16-4+2026-08-17-2");
    expect(Object.keys(merged.merged.toolVersions).sort()).toEqual(["A1", "A2", "A3"]);
    expect(merged.merged.failures).toHaveLength(1); // A3's failure carried over
  });

  it("ranks are dropped (comparative orderings are per-run artifacts)", () => {
    const merged = mergeResultJsons([
      { runId: "a", result: mkResult("a", ["A1"]), arms: undefined },
      { runId: "b", result: mkResult("b", ["A2"]), arms: undefined },
    ]);
    expect(merged.ok && merged.merged.ranks).toEqual({});
  });

  it("an arm selected by two runs is rejected", () => {
    const merged = mergeResultJsons([
      { runId: "a", result: mkResult("a", ["A1", "A2"]) },
      { runId: "b", result: mkResult("b", ["A2", "A3"]) },
    ]);
    expect(merged.ok).toBe(false);
    if (merged.ok) return;
    expect(merged.error).toContain("A2 is selected twice");
  });

  it("different scenarios are rejected", () => {
    const other = { ...mkResult("b", ["A2"]), scenario: { id: "scen-2", manifestRef: "/m.json" } };
    const merged = mergeResultJsons([
      { runId: "a", result: mkResult("a", ["A1"]) },
      { runId: "b", result: other },
    ]);
    expect(merged.ok).toBe(false);
  });

  it("fewer than two runs is rejected", () => {
    expect(mergeResultJsons([{ runId: "a", result: mkResult("a", ["A1"]) }]).ok).toBe(false);
  });
});

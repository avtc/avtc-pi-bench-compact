// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 avtc <tarasenkov@gmail.com>

// Tool composition for the bench's out-of-session agent stages.
//
//  - `benchReadOnlyTools(cwd)` / `benchAuthoringTools(cwd)` thin-wrap pi's core tool
//    factories so the manifest-authoring agent and the judge agentLoop
//    operate on a real session JSONL / repo with the SAME tools a live
//    coding agent uses (read/grep/find/ls [+ bash/edit/write]).
//  - `makeJsonOutputTool(name, description, schema)` builds an `AgentTool` whose
//    `execute` validates the agent's arguments against a typebox schema and
//    accumulates the emitted JSON on `tool._captured`. This is the template the
//    manifest-authoring agent's `write_manifest` and the judge's `grade` tools
//    build on: one terminal JSON tool per stage whose captured
//    value is the stage's structured output.

import type { AgentTool, AgentToolParams, AgentToolResult } from "@earendil-works/pi-agent-core";
import { createBashTool, createReadOnlyTools } from "@earendil-works/pi-coding-agent";
import type { TSchema } from "typebox";
import { Type } from "typebox";
import { Value } from "typebox/value";

/** A tool of any parameter type — the type of pi's built-in tools as `createReadOnlyTools` returns
 *  them — so one list can hold the built-ins next to tools of other schemas. */
export type AnyTool = ReturnType<typeof createReadOnlyTools>[number];

/** Read-only core tools (read/grep/find/ls) bound to a working directory. Used by
 *  the judge agentLoop when it must not mutate files. */
export function benchReadOnlyTools(cwd: string): AgentTool[] {
  return createReadOnlyTools(cwd);
}

/** Authoring tool set: read-only core tools (read/grep/find/ls) + `bash`
 *  (for JSONL parsing via jq) + the stage's terminal JSON tool is added by the
 *  caller. Used by the manifest-authoring agent on the pre-sliced session JSONL. */
export function benchAuthoringTools(cwd: string): AnyTool[] {
  return [...createReadOnlyTools(cwd), createBashTool(cwd)];
}

/** An `AgentTool` that also exposes the JSON objects it has validated + captured
 *  across `execute` calls. Callers (manifest authoring, judge) read `._captured`
 *  as the stage's structured terminal output. */
export interface JsonOutputTool<TParameters extends TSchema = TSchema> extends AgentTool<TParameters> {
  /** Validated JSON objects the agent emitted via this tool (in call order). */
  readonly _captured: unknown[];
}

/** Build a JSON-output tool: the agent calls it once (or more) with structured
 *  arguments validated against `paramSchema`; validated objects accumulate on
 *  `tool._captured` and the agent is acked. Invalid arguments are rejected with
 *  an error text (nothing accumulated). */
/** Named no-op for an absent capture callback (explicit at call sites). */
export const NO_CAPTURE: (payload: unknown) => void = () => {};

/** Build a PROGRESSIVE tool: each call validates ONE item against `itemSchema`
 *  and hands it to `sink` (the caller accumulates); never terminates the stage —
 *  the agent keeps working (record findings as it confirms them). The terminal
 *  JSON tool ends the loop. */
export function makeAccumulatingTool<TParameters extends TSchema>(
  name: string,
  description: string,
  itemSchema: TParameters,
  sink: (item: Record<string, unknown>) => void,
): AgentTool<TParameters> {
  return {
    name,
    label: name,
    description,
    parameters: itemSchema,
    async execute(
      _toolCallId: string,
      params: AgentToolParams<TParameters>,
    ): Promise<AgentToolResult<{ accepted: number; rejected: number }>> {
      if (!Value.Check(itemSchema, params)) {
        return {
          content: [
            { type: "text", text: `rejected: arguments did not match the ${name} schema; fix and call ${name} again` },
          ],
          details: { accepted: 0, rejected: 1 },
        };
      }
      sink(params as Record<string, unknown>);
      return {
        content: [{ type: "text", text: `recorded ${name}; keep going` }],
        details: { accepted: 1, rejected: 0 },
      };
    },
  };
}

export function makeJsonOutputTool<TParameters extends TSchema>(
  name: string,
  description: string,
  paramSchema: TParameters,
  onCapture: (payload: unknown) => void,
): JsonOutputTool<TParameters> {
  const captured: unknown[] = [];
  const tool: JsonOutputTool<TParameters> = {
    name,
    label: name,
    description,
    parameters: paramSchema,
    async execute(
      _toolCallId: string,
      params: AgentToolParams<TParameters>,
    ): Promise<AgentToolResult<{ accepted: number; rejected: number }>> {
      if (!Value.Check(paramSchema, params)) {
        return {
          content: [
            { type: "text", text: `rejected: arguments did not match the ${name} schema; fix and call ${name} again` },
          ],
          details: { accepted: 0, rejected: 1 },
        };
      }
      captured.push(params);
      onCapture(params);
      return {
        content: [{ type: "text", text: `recorded ${name}; stop calling tools and reply Done` }],
        details: { accepted: 1, rejected: 0 },
        terminate: true,
      };
    },
    // expose the accumulator (defensive copy each read — callers cannot mutate
    // the internal state via the returned array) on the tool object
    get _captured(): unknown[] {
      return captured.slice();
    },
  };
  return tool;
}

/** Re-export `Type` so tool-schema authors import schema-building from the same
 *  module that builds the tool (one import surface for the manifest/judge tools). */
export { Type };

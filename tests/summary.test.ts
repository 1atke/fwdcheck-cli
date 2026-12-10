import test from "node:test";
import assert from "node:assert/strict";
import { parseTarget } from "../src/probe.ts";
import { summarize } from "../src/fwdcheck.ts";
import type { ProbeSample } from "../src/probe.ts";

function sample(attempt: number, ok: boolean, rttMs: number | null, error: string | null = null): ProbeSample {
  return { attempt, ok, rttMs, error };
}

test("a single success among failures stays flaky", () => {
  const report = summarize(parseTarget("127.0.0.1:5432"), [
    sample(1, false, null, "ECONNREFUSED"),
    sample(2, false, null, "timeout after 2000ms"),
    sample(3, true, 0.8),
  ]);
  assert.equal(report.verdict, "flaky");
  assert.equal(report.successes, 1);
  assert.equal(report.failures, 2);
  assert.equal(report.minRttMs, 0.8);
});

test("an empty sample set is unreachable", () => {
  const report = summarize(parseTarget("127.0.0.1:5432"), []);
  assert.equal(report.verdict, "unreachable");
  assert.equal(report.avgRttMs, null);
});

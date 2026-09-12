import test from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { parseTarget, probeOnce } from "../src/probe.ts";
import { DEFAULT_OPTIONS, exitCodeFor, formatReport, runChecks, summarize, validateOptions } from "../src/fwdcheck.ts";
import { parseArgs } from "../src/cli.ts";
import type { ProbeSample } from "../src/probe.ts";

function sample(attempt: number, ok: boolean, rttMs: number | null, error: string | null = null): ProbeSample {
  return { attempt, ok, rttMs, error };
}

test("parseTarget accepts host:port and trims input", () => {
  const target = parseTarget(" localhost:5432 ");
  assert.equal(target.host, "localhost");
  assert.equal(target.port, 5432);
  assert.equal(target.label, "localhost:5432");
});

test("parseTarget rejects malformed targets", () => {
  assert.throws(() => parseTarget(""), /empty/);
  assert.throws(() => parseTarget("localhost"), /host:port/);
  assert.throws(() => parseTarget("localhost:"), /host:port/);
  assert.throws(() => parseTarget("localhost:abc"), /numeric/);
  assert.throws(() => parseTarget("localhost:70000"), /out of range/);
});

test("summarize reports stats for mixed samples", () => {
  const target = parseTarget("127.0.0.1:8080");
  const report = summarize(target, [
    sample(1, true, 1.5),
    sample(2, false, null, "ECONNREFUSED"),
    sample(3, true, 2.5),
  ]);
  assert.equal(report.verdict, "flaky");
  assert.equal(report.successes, 2);
  assert.equal(report.failures, 1);
  assert.equal(report.minRttMs, 1.5);
  assert.equal(report.maxRttMs, 2.5);
  assert.equal(report.avgRttMs, 2);
});

test("summarize distinguishes unreachable from reachable", () => {
  const target = parseTarget("127.0.0.1:8080");
  const down = summarize(target, [sample(1, false, null, "ECONNREFUSED")]);
  const up = summarize(target, [sample(1, true, 0.4)]);
  assert.equal(down.verdict, "unreachable");
  assert.equal(up.verdict, "reachable");
  assert.equal(down.avgRttMs, null);
});

test("runChecks walks attempts and honours the interval", async () => {
  const target = parseTarget("127.0.0.1:9000");
  const sequence = [sample(1, true, 1), sample(2, false, null, "timeout after 50ms"), sample(3, true, 2)];
  const sleeps: number[] = [];
  const report = await runChecks(
    target,
    { timeoutMs: 50, attempts: 3, intervalMs: 10 },
    async (_target, _timeout, attempt) => sequence[(attempt ?? 1) - 1],
    async (ms) => {
      sleeps.push(ms);
    },
  );
  assert.equal(report.verdict, "flaky");
  assert.deepEqual(sleeps, [10, 10]);
});

test("formatReport keeps the verdict and per-attempt lines", () => {
  const target = parseTarget("127.0.0.1:5432");
  const report = summarize(target, [sample(1, true, 0.5), sample(2, false, null, "ECONNREFUSED")]);
  const text = formatReport(report);
  assert.match(text, /target\s+127\.0\.0\.1:5432/);
  assert.match(text, /verdict\s+flaky/);
  assert.match(text, /#2 fail ECONNREFUSED/);
});

test("exitCodeFor maps verdicts to process codes", () => {
  const target = parseTarget("127.0.0.1:5432");
  assert.equal(exitCodeFor(summarize(target, [sample(1, true, 1)])), 0);
  assert.equal(exitCodeFor(summarize(target, [sample(1, false, null, "ECONNREFUSED")])), 1);
  assert.equal(exitCodeFor(summarize(target, [sample(1, true, 1), sample(2, false, null, "x")])), 2);
});

test("validateOptions flags out-of-range values", () => {
  assert.deepEqual(validateOptions(DEFAULT_OPTIONS), []);
  assert.equal(validateOptions({ timeoutMs: 0, attempts: 1, intervalMs: 0 }).length, 1);
  assert.equal(validateOptions({ timeoutMs: 100, attempts: 0, intervalMs: 0 }).length, 1);
  assert.equal(validateOptions({ timeoutMs: 100, attempts: 2, intervalMs: -1 }).length, 1);
});

test("parseArgs fills defaults and reads flags", () => {
  const options = parseArgs(["localhost:5432", "--timeout", "250", "--json"]);
  assert.equal(options.target, "localhost:5432");
  assert.equal(options.timeoutMs, 250);
  assert.equal(options.attempts, DEFAULT_OPTIONS.attempts);
  assert.equal(options.json, true);
  assert.throws(() => parseArgs(["--bogus"]), /unknown flag/);
  assert.throws(() => parseArgs(["localhost:5432", "--timeout"]), /needs a value/);
});

test("probeOnce measures a live listener", async () => {
  const server = net.createServer((socket) => socket.end());
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address !== null && typeof address === "object");
  const target = { host: "127.0.0.1", port: address.port, label: `127.0.0.1:${address.port}` };
  const result = await probeOnce(target, 1000);
  assert.equal(result.ok, true);
  assert.ok(result.rttMs !== null && result.rttMs >= 0);
  await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
});

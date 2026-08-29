import { probeOnce } from "./probe.ts";
import type { ProbeReport, ProbeSample, Target, Verdict } from "./probe.ts";

export interface CheckOptions {
  timeoutMs: number;
  attempts: number;
  intervalMs: number;
}

export type ProbeFn = (target: Target, timeoutMs: number, attempt?: number) => Promise<ProbeSample>;
export type SleepFn = (ms: number) => Promise<void>;

export const DEFAULT_OPTIONS: CheckOptions = {
  timeoutMs: 2000,
  attempts: 3,
  intervalMs: 250,
};

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function validateOptions(options: CheckOptions): string[] {
  const problems: string[] = [];
  if (!Number.isInteger(options.timeoutMs) || options.timeoutMs < 1) {
    problems.push("timeout must be a positive integer number of milliseconds");
  }
  if (!Number.isInteger(options.attempts) || options.attempts < 1 || options.attempts > 20) {
    problems.push("attempts must be an integer between 1 and 20");
  }
  if (!Number.isInteger(options.intervalMs) || options.intervalMs < 0) {
    problems.push("interval must be zero or a positive integer");
  }
  return problems;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

export function summarize(target: Target, samples: ProbeSample[]): ProbeReport {
  const rtts = samples
    .filter((item) => item.ok && item.rttMs !== null)
    .map((item) => item.rttMs as number);
  const successes = rtts.length;
  const failures = samples.length - successes;
  let verdict: Verdict = "unreachable";
  if (samples.length > 0 && failures === 0) {
    verdict = "reachable";
  } else if (successes > 0) {
    verdict = "flaky";
  }
  const total = rtts.reduce((sum, value) => sum + value, 0);
  return {
    target,
    samples,
    successes,
    failures,
    minRttMs: rtts.length > 0 ? round(Math.min(...rtts)) : null,
    maxRttMs: rtts.length > 0 ? round(Math.max(...rtts)) : null,
    avgRttMs: rtts.length > 0 ? round(total / rtts.length) : null,
    verdict,
  };
}

export async function runChecks(
  target: Target,
  options: CheckOptions,
  probe: ProbeFn = probeOnce,
  sleep: SleepFn = delay,
): Promise<ProbeReport> {
  const samples: ProbeSample[] = [];
  for (let attempt = 1; attempt <= options.attempts; attempt += 1) {
    samples.push(await probe(target, options.timeoutMs, attempt));
    if (attempt < options.attempts && options.intervalMs > 0) {
      await sleep(options.intervalMs);
    }
  }
  return summarize(target, samples);
}

export function formatReport(report: ProbeReport): string {
  const lines: string[] = [];
  lines.push(`target   ${report.target.label}`);
  lines.push(`verdict  ${report.verdict}`);
  lines.push(`attempts ${report.samples.length} (${report.successes} ok, ${report.failures} failed)`);
  if (report.avgRttMs !== null) {
    lines.push(`rtt      min ${report.minRttMs} ms / avg ${report.avgRttMs} ms / max ${report.maxRttMs} ms`);
  }
  for (const sample of report.samples) {
    const detail = sample.ok ? `${sample.rttMs} ms` : (sample.error ?? "failed");
    lines.push(`  #${sample.attempt} ${sample.ok ? "ok  " : "fail"} ${detail}`);
  }
  return lines.join("\n");
}

export function exitCodeFor(report: ProbeReport): number {
  if (report.verdict === "reachable") {
    return 0;
  }
  if (report.verdict === "flaky") {
    return 2;
  }
  return 1;
}

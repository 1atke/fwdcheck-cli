import net from "node:net";

export type Verdict = "reachable" | "unreachable" | "flaky";

export interface Target {
  host: string;
  port: number;
  label: string;
}

export interface ProbeSample {
  attempt: number;
  ok: boolean;
  rttMs: number | null;
  error: string | null;
}

export interface ProbeReport {
  target: Target;
  samples: ProbeSample[];
  successes: number;
  failures: number;
  minRttMs: number | null;
  maxRttMs: number | null;
  avgRttMs: number | null;
  verdict: Verdict;
}

export function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function parseTarget(raw: string): Target {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new Error("target is empty");
  }
  const sep = trimmed.lastIndexOf(":");
  if (sep <= 0 || sep === trimmed.length - 1) {
    throw new Error(`expected host:port, got "${trimmed}"`);
  }
  const host = trimmed.slice(0, sep);
  const portText = trimmed.slice(sep + 1);
  if (!/^[0-9]{1,5}$/.test(portText)) {
    throw new Error(`port must be numeric, got "${portText}"`);
  }
  const port = Number(portText);
  if (port < 1 || port > 65535) {
    throw new Error(`port out of range: ${port}`);
  }
  return { host, port, label: `${host}:${port}` };
}

export function probeOnce(target: Target, timeoutMs: number, attempt = 1): Promise<ProbeSample> {
  return new Promise((resolve) => {
    const started = process.hrtime.bigint();
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const socket = net.connect({ host: target.host, port: target.port });
    const finish = (ok: boolean, error: string | null): void => {
      if (settled) {
        return;
      }
      settled = true;
      if (timer !== null) {
        clearTimeout(timer);
      }
      const elapsed = Number(process.hrtime.bigint() - started) / 1e6;
      socket.destroy();
      resolve({ attempt, ok, rttMs: ok ? round(elapsed) : null, error });
    };
    timer = setTimeout(() => finish(false, `timeout after ${timeoutMs}ms`), timeoutMs);
    socket.once("connect", () => finish(true, null));
    socket.once("error", (err: Error) => finish(false, err.message));
  });
}

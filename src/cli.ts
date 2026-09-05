import { DEFAULT_OPTIONS, exitCodeFor, formatReport, runChecks, validateOptions } from "./fwdcheck.ts";
import { parseTarget } from "./probe.ts";
import type { CheckOptions } from "./fwdcheck.ts";

const USAGE = [
  "usage: fwdcheck <host:port> [options]",
  "",
  "options:",
  `  --timeout <ms>    per-attempt connect timeout (default ${DEFAULT_OPTIONS.timeoutMs})`,
  `  --attempts <n>    number of probes to run (default ${DEFAULT_OPTIONS.attempts})`,
  `  --interval <ms>   pause between probes (default ${DEFAULT_OPTIONS.intervalMs})`,
  "  --json            print the report as JSON",
  "  -h, --help        show this message",
  "",
  "exit codes: 0 reachable, 1 unreachable, 2 flaky, 64 usage error",
].join("\n");

export interface CliOptions extends CheckOptions {
  target: string;
  json: boolean;
  help: boolean;
}

function readNumber(argv: string[], index: number, flag: string): { value: number; next: number } {
  const raw = argv[index + 1];
  if (raw === undefined) {
    throw new Error(`${flag} needs a value`);
  }
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    throw new Error(`${flag} expects a number, got "${raw}"`);
  }
  return { value, next: index + 1 };
}

export function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = { ...DEFAULT_OPTIONS, target: "", json: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      options.help = true;
    } else if (arg === "--json") {
      options.json = true;
    } else if (arg === "--timeout" || arg === "--attempts" || arg === "--interval") {
      const parsed = readNumber(argv, i, arg);
      i = parsed.next;
      if (arg === "--timeout") {
        options.timeoutMs = parsed.value;
      } else if (arg === "--attempts") {
        options.attempts = parsed.value;
      } else {
        options.intervalMs = parsed.value;
      }
    } else if (arg.startsWith("-")) {
      throw new Error(`unknown flag: ${arg}`);
    } else if (options.target === "") {
      options.target = arg;
    } else {
      throw new Error(`unexpected argument: ${arg}`);
    }
  }
  return options;
}

export async function main(argv: string[]): Promise<number> {
  let options: CliOptions;
  try {
    options = parseArgs(argv);
  } catch (err) {
    process.stderr.write(`${(err as Error).message}\n`);
    return 64;
  }
  if (options.help) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  if (options.target === "") {
    process.stderr.write(`missing target\n${USAGE}\n`);
    return 64;
  }
  const problems = validateOptions(options);
  if (problems.length > 0) {
    process.stderr.write(`${problems.join("\n")}\n`);
    return 64;
  }
  let target: ReturnType<typeof parseTarget>;
  try {
    target = parseTarget(options.target);
  } catch (err) {
    process.stderr.write(`${(err as Error).message}\n`);
    return 64;
  }
  const report = await runChecks(target, options);
  const output = options.json ? JSON.stringify(report, null, 2) : formatReport(report);
  process.stdout.write(`${output}\n`);
  return exitCodeFor(report);
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === `file://${entry}`) {
  main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}

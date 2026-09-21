# fwdcheck-cli

A small diagnostic for local port forwards: it opens TCP connections to a
`host:port` target a few times, measures the connect round-trip time, and
classifies the forward as reachable, unreachable, or flaky.

It came out of debugging cron-driven tunnels that were up most of the time
but dropped connections under load, where a single `nc -z` check was not
enough to tell the cases apart.

## Behaviour

- `parseTarget` rejects missing ports, non-numeric ports, and values outside
  1..65535 before any socket is opened.
- Each probe is bounded by `--timeout` milliseconds; a probe counts as a
  success only when the TCP handshake completes.
- RTT is the time between `connect()` and the `connect` event, rounded to two
  decimals.
- `--attempts` probes run with `--interval` milliseconds between them; set the
  interval to 0 for a burst.
- Verdicts: every probe ok is `reachable`, none ok is `unreachable`, and a mix
  is `flaky`.
- Exit codes follow the verdict: 0 reachable, 1 unreachable, 2 flaky, and 64
  for usage errors.

## Usage

```
node --experimental-strip-types src/cli.ts localhost:5432 --timeout 2000 --attempts 3
```

```
target   localhost:5432
verdict  reachable
attempts 3 (3 ok, 0 failed)
rtt      min 0.41 ms / avg 0.55 ms / max 0.72 ms
  #1 ok   0.41 ms
  #2 ok   0.52 ms
  #3 ok   0.72 ms
```

Add `--json` to get the same report as a serialized object.

## Caveats

- Only TCP is covered; UDP forwards and TLS handshakes are out of scope.
- RTT is handshake latency, not application response time.
- There are no background retries beyond `--attempts`; schedule the command
  from cron if you need continuous sampling.

## Tests

```
node --experimental-strip-types --test tests/
```

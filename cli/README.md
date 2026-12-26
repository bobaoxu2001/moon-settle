# Offline settlement CLI

Run a ledger through the same MoonBit engine as the [interactive lab](../README.md).
The single file needs Node.js 22+ and uses only built-in modules. It reads stdin
or local files, writes to stdout, and makes no network requests. No account,
credentials, npm install or MoonBit toolchain is needed to run the built file.

## Try the synthetic ledger

Run these commands in the checkout root. Building from source requires `moon` on PATH.

```sh
node cli/build.mjs
node cli/test.mjs
node dist/moon-settle.cjs examples/greedy-trap.json
node dist/moon-settle.cjs --summary < examples/greedy-trap.json
node dist/moon-settle.cjs --csv examples/batches.csv examples/credits.csv --window 3 --max-parts 2 --budget 50000
```

The summary should say `UNIQUE unique=1 ambiguous=0 impossible=0 limit=0`.
Retry the CSV example with `--max-parts 1`. The ledger now needs manual review
because its solution requires both splitting and merging.

- Supply one [JSON request](../examples/greedy-trap.json) or a saved `{input,output}` bundle.
  The CLI validates the original text and recomputes every result from `input`.
- For `--csv`, pass [batches](../examples/batches.csv) then [credits](../examples/credits.csv).
  Defaults are `--window 3 --max-parts 3 --budget 50000`. JSON carries its own policy.
- A single `-` reads stdin. Use regular files, strict UTF-8 and the [data contract](../README.md#data-contract).
  The CLI caps JSON at 2 MiB and each CSV at 1 MiB. The engine also enforces its text and row limits.
  Keep all related rows together. Splitting an account across runs can hide alternative matches.

## Results and privacy

| Exit | Meaning | Action |
| --- | --- | --- |
| 0 | Every account and currency has one solution | Continue the reconciliation workflow |
| 1 | At least one group is ambiguous, impossible or hit its budget | Review the reports |
| 2 | Invalid arguments, unreadable file, encoding, size or data error | Correct the input |
| 3 | Unexpected processing or output failure | Stop and investigate |

Default stdout is one JSON object with a `reports` array. `--summary` shows only
status counts. `--evidence` emits a fresh `{input,output}` bundle for the lab.
Reports contain IDs and amounts. Bundles also contain the supplied ledger.
Keep both out of shared CI logs. Handled errors return a JSON error code, with
a source or line number when available, and omit file paths and business values.
`--help` prints usage and exits 0 without running the engine.

## Local agent or CI

Pass a trusted local executable path and pipe the original JSON bytes. This
preserves duplicate-key checks. Keep raw reports local. Forward only a decision
to an external agent if needed.

```js
// Node.js ES module, run in the checkout root
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';

const result = spawnSync(process.execPath, ['dist/moon-settle.cjs', '--summary'], {
  input: readFileSync('examples/greedy-trap.json'), encoding: 'utf8', timeout: 30000
});
if (result.error || result.signal || ![0, 1].includes(result.status)) {
  throw new Error('Settlement check failed');
}
console.log(result.status === 0 ? 'unique' : 'manual review');
process.exitCode = result.status;
```

A unique plan applies only to the supplied rows and policy. No funds move and
the CLI never changes a ledger.

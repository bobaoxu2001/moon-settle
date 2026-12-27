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
node dist/moon-settle.cjs --summary-json < examples/partial.json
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

## Challenge a proposed match

Run `node dist/moon-settle.cjs --focus-row 3 examples/partial.json`. The first
two default plans agree on B03, but another legal plan changes it to C02.
The exit status is still 1. The argument is the one-based batch position in
the input, excluding the CSV header. This keeps real IDs out of shell history.
For a group marked `variable`, the second plan must change that group. A
fixed or unproven group carries no such guarantee. Focus is a display choice,
so it cannot be combined with summary or evidence export.

Run `node dist/moon-settle.cjs --summary examples/reviewed.json` to check
the same ledger with two synthetic facts. Those conditions force one plan.
An agent should never add rules just to obtain a successful exit status.

<a id="review-pairs"></a>

## Rank the next receipt check

```sh
node dist/moon-settle.cjs --review-pairs examples/review-choice.json
```

Expect exit 1 and four possible plans. Under `choices`, the first pair B01 → C02 leaves two plans whether confirmed or excluded. B02 → C02 leaves one or three. The counts are decimal strings. `counts.by_pair` follows input row order. `choices` includes IDs, so keep its output local. The command never records facts or picks a matching plan.

Supply the full request with `max_parts=1` and up to 16 rows per side. CSV mode needs an explicit `--max-parts 1`. Use this option only if the actual task is one-to-one. Unsupported requests return exit 2 with `reason` set to `count_scope`. Exact counting has its own size bound. Exit 0 means exactly one full assignment. Exit 1 means zero or multiple assignments. An empty list of questions can mean either zero or one, so inspect `counts.total`.

## Results and privacy

| Exit | Meaning | Action |
| --- | --- | --- |
| 0 | Every account and currency has one solution | Continue the reconciliation workflow |
| 1 | At least one group is ambiguous, impossible or hit its budget | Review the reports |
| 2 | Invalid arguments, unreadable file, encoding, size or data error | Correct the input |
| 3 | Unexpected processing or output failure | Stop and investigate |

Default stdout is one JSON object with a `reports` array. `--summary` shows
status counts as text. Use `--summary-json` for automation. The partial example
above exits 1 and returns this object without identifiers, amounts or plans.

```json
{"status":"review","counts":{"unique":0,"ambiguous":1,"impossible":0,"limit":0}}
```

Counts refer to account and currency groups. The status is `unique` only when
every group has a unique plan. Choose one output mode per invocation.
`--evidence` emits a fresh `{input,output}` bundle for the lab.
Reports contain IDs and amounts. Bundles also contain the supplied ledger.
Keep both out of shared CI logs. Handled errors return a JSON error code, with
a source or line number when available, and omit file paths and business values.
`--help` prints usage and exits 0 without running the engine.

## Correcting a rejected import

On exit 2, first branch on `error`. Optional details can narrow the correction
without copying raw error messages into logs. A decimal point in the second
batch's gross amount can produce the following response.

```json
{"error":"invalid_request","source":"json","reason":"money_format","section":"batches","row":2,"field":"gross"}
```

- JSON `section` is `batches`, `credits` or `links`. Its `row` starts at 1,
  including when reading archived input. CSV `source` names the table and
  `line` counts physical lines starting with header line 1.
- A `reason` such as `money_format`, `duplicate_id`, `day_range`, `quoting` or
  `header` identifies a category. `policy_range` gives the CSV option's
  `field`, `min` and `max`. `csv_only` means the policy belongs inside JSON.
  `output_mode` indicates conflicting display flags.
- Handle missing or unfamiliar details by reviewing the original input
  locally. Never adjust amounts or evidence automatically to get exit 0.

## Local agent or CI

Pass a trusted local executable path and pipe the original JSON bytes. This
preserves duplicate-key checks. Keep raw reports local. Forward only a decision
to an external agent if needed.

```js
// Node.js ES module, run in the checkout root
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';

const result = spawnSync(process.execPath, ['dist/moon-settle.cjs', '--summary-json'], {
  input: readFileSync('examples/greedy-trap.json'), encoding: 'utf8', timeout: 30000
});
if (result.error || result.signal || ![0, 1].includes(result.status)) {
  throw new Error('Settlement check failed');
}
const {status, counts} = JSON.parse(result.stdout);
console.log(status, counts);
process.exitCode = result.status;
```

A unique plan applies only to the supplied rows and policy. No funds move and
the CLI never changes a ledger.

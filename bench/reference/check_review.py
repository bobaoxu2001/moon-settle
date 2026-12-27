"""Compare MoonSettle's one-step review advice with exhaustive permutations."""
import json
import random
import subprocess
from collections import Counter
from functools import lru_cache
from itertools import permutations, product
from math import factorial
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BRIDGE = ROOT / "_build/js/release/build/bridge/bridge.js"
SEED = 20261228
NODE = r"""
const api = require(process.argv[1]);
require("node:readline").createInterface({input: process.stdin}).on("line", raw => {
  process.stdout.write(api.reviewPairs(raw) + "\n");
});
"""


def ledger(n, forbidden):
    # Non-lexical source order tests the matrix axes and the ID tie-break independently.
    base = dict(account="demo", currency="CNY", day=1)
    batches = [dict(base, id=f"B{i}", gross="105", refund="2", fee="3")
               for i in range(n, 0, -1)]
    credits = [dict(base, id=f"C{i}", amount="100") for i in [*range(2, n + 1), 1]]
    links = [dict(batch=batches[i]["id"], credit=credits[j]["id"], required=False)
             for i, j in sorted(forbidden)]
    return dict(batches=batches, credits=credits, links=links, max_parts=1, window=0, budget=1)


def oracle(n, forbidden):
    """Every ledger here has identical dates and net amounts, only its links vary."""
    return [p for p in permutations(range(n))
            if all((i, j) not in forbidden for i, j in enumerate(p))]


@lru_cache(maxsize=64)
def shortlex(text):
    # Big-endian bytes compare in unsigned UTF-16 code-unit order.
    units = text.encode("utf-16-be")
    return len(units), units


def edge(choice):
    return shortlex(choice["batch"]), shortlex(choice["credit"])


def score(choice):
    return max(int(choice["confirmed"]), int(choice["excluded"]))


def verify(run, q, plans, label):
    matrix, choices = [], []
    for i, b in enumerate(q["batches"]):
        row = []
        for j, c in enumerate(q["credits"]):
            yes = sum(p[i] == j for p in plans)
            no = sum(p[i] != j for p in plans)
            row.append(str(yes))
            if yes and no:
                choices.append(dict(batch=b["id"], credit=c["id"],
                                    confirmed=str(yes), excluded=str(no)))
        matrix.append(row)
    choices.sort(key=lambda x: (score(x), edge(x)))
    expected = dict(counts=dict(total=str(len(plans)), by_pair=matrix), choices=choices)
    actual = run(q)
    if expected != actual:
        raise ValueError(f"{label} links={q['links']} expected={expected} got={actual}")
    return actual["choices"]


def sweep(run):
    stats = Counter()
    for mask in range(1 << 9):
        forbidden = {divmod(bit, 3) for bit in range(9) if mask & (1 << bit)}
        plans = oracle(3, forbidden)
        choices = verify(run, ledger(3, forbidden), plans, f"3x3 mask={mask}")
        stats[("impossible", "unique", "ambiguous")[min(len(plans), 2)]] += 1
        stats["ranked_pairs"] += len(choices)
    print("3x3 exhaustive:", dict(stats))


def boundary(run):
    # The complete graph has n! permutations and (n-1)! through every edge.
    # This checks 64-bit counts and ties involving e.g. B2 and B10.
    full = ledger(16, set())
    total, yes = factorial(16), factorial(15)
    choices = [dict(batch=b["id"], credit=c["id"], confirmed=str(yes),
                    excluded=str(total - yes))
               for b, c in product(full["batches"], full["credits"])]
    counts = dict(total=str(total), by_pair=[[str(yes)] * 16 for _ in range(16)])
    if run(full) != dict(counts=counts, choices=sorted(choices, key=edge)):
        raise ValueError("16x16 complete graph disagrees with factorial counts or ID order")
    for out_of_scope in (ledger(17, set()), dict(ledger(3, set()), max_parts=2)):
        result = run(out_of_scope)
        if set(result) != {"error", "code"} or result["code"] != "count_scope":
            raise ValueError(f"unexpected out-of-scope result {result}")
    print("16x16 complete graph and scope checks passed")


def depths(run, q, plans, choices, label, ranked, depth=0):
    """Replay both possible answers, checking even the terminal bridge calls."""
    if len(plans) == 1:
        return {plans[0]: depth}
    choice = choices[0] if ranked else min(choices, key=edge)
    i = next(i for i, b in enumerate(q["batches"]) if b["id"] == choice["batch"])
    j = next(j for j, c in enumerate(q["credits"]) if c["id"] == choice["credit"])
    result = {}
    for required in (True, False):
        branch = [p for p in plans if (p[i] == j) == required]
        link = dict(batch=choice["batch"], credit=choice["credit"], required=required)
        child = dict(q, links=q["links"] + [link])
        options = verify(run, child, branch, label)
        result.update(depths(run, child, branch, options, label, ranked, depth + 1))
    return result


def experiment(run):
    rng = random.Random(SEED)
    combined = Counter()
    for n in (4, 5, 6):
        stats = Counter()
        for sample in range(32):
            forbidden = {ij for ij in product(range(n), repeat=2) if rng.random() >= 0.65}
            label = f"{n}x{n} sample={sample}"
            q = ledger(n, forbidden)
            plans = oracle(n, forbidden)
            options = verify(run, q, plans, label)
            if len(plans) < 2:
                stats["unique" if plans else "impossible"] += 1
                continue
            stats["ambiguous"] += 1
            stats["better_first"] += score(options[0]) < score(min(options, key=edge))
            baseline = depths(run, q, plans, options, label, False)
            ranked = depths(run, q, plans, options, label, True)
            delta = sum(ranked.values()) - sum(baseline.values())
            stats["graphs_" + comparison(delta)] += 1
            for plan in plans:
                a, b = baseline[plan], ranked[plan]
                stats["plans"] += 1
                stats["id_checks"] += a
                stats["ranked_checks"] += b
                stats[comparison(b - a)] += 1
                if b > a and stats["more"] == 1:
                    print(f"Longer path: {label} plan={plan} ID={a} ranked={b}")
        print(f"{n}x{n}:", dict(stats))
        combined.update(stats)
    print("4-6 total:", dict(combined))


def comparison(delta):
    return "fewer" if delta < 0 else "more" if delta > 0 else "same"


def main():
    if not BRIDGE.exists():
        raise SystemExit("Build the JS bridge first with node web/build.mjs")
    with subprocess.Popen(["node", "-e", NODE, str(BRIDGE)], text=True, bufsize=1,
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE) as proc:
        def run(q):
            print(json.dumps(q), file=proc.stdin)
            return json.loads(proc.stdout.readline())

        sweep(run)
        boundary(run)
        experiment(run)
        proc.stdin.close()
        if proc.wait():
            raise RuntimeError("bridge exited with a nonzero status")


if __name__ == "__main__":
    main()

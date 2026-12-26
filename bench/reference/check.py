"""Compare the compiled MoonBit bridge with a separate edge-based MILP model."""
import hashlib
import json
import platform
import random
import subprocess
import tempfile
from collections import Counter
from pathlib import Path

import numpy as np
import scipy
from scipy.optimize import Bounds, LinearConstraint, milp

ROOT = Path(__file__).resolve().parents[2]
SEED = 20261226
FAMILIES = ("mixed", "ties", "shift", "rebalance", "pair-only")
LABELS = ("impossible", "unique", "ambiguous")


def generate(rng, family, size):
    """Plant balanced stars, then perturb a policy, a date or two amounts."""
    left, right = [], []
    cap, window = rng.randint(2, 6), rng.randrange(5)
    while size:
        # Each star spends k+1 rows. Avoid leaving an isolated final row.
        widths = [k for k in range(1, min(size, cap + 1)) if size - (k + 1) != 1]
        k = rng.choice(widths)
        parts = [rng.randint(2, 6 if family == "ties" else 500) for _ in range(k)]
        a, b = [sum(parts)], parts
        if rng.getrandbits(1):
            a, b = b, a
        day = rng.randrange(2 if family == "ties" else 10)
        for net in a:
            fee, refund = rng.randrange(6), rng.randrange(20)
            left.append(dict(id=f"B{len(left)}", account="shop", currency="USD", day=day,
                             gross=str(net + fee + refund), fee=str(fee), refund=str(refund)))
        for value in b:
            right.append(dict(id=f"C{len(right)}", account="shop", currency="USD",
                              day=day + rng.randint(0, window), amount=str(value)))
        size -= k + 1
    rng.shuffle(left)
    rng.shuffle(right)
    if family == "shift":
        right[0]["day"] += window + 1
    if family == "rebalance":
        rows = right if len(right) > 1 else left
        key = "amount" if rows is right else "gross"
        for row, delta in zip(rows, (1, -1)):
            row[key] = str(int(row[key]) + delta)
    return dict(batches=left, credits=right, window=window, budget=200000,
                max_parts=1 if family == "pair-only" else cap)


def compare(q, report):
    # Complete bipartite graph. Forbid unavailable edges via their upper bound.
    left, right = q["batches"], q["credits"]
    net = [int(b["gross"]) - int(b["fee"]) - int(b["refund"]) for b in left]
    amounts = net + [int(c["amount"]) for c in right]
    edges = [(i, j) for i in range(len(left)) for j in range(len(right))]
    allowed = np.array([0 <= right[j]["day"] - left[i]["day"] <= q["window"]
                        for i, j in edges], dtype=int)
    degree = np.zeros((len(amounts), len(edges)), dtype=int)
    for e, (i, j) in enumerate(edges):
        degree[[i, len(left) + j], e] = 1
    flow = degree * [min(net[i], int(right[j]["amount"])) for i, j in edges]
    constraints = [LinearConstraint(flow, amounts, amounts),
                   LinearConstraint(degree, 1, q["max_parts"])]

    def check(x):
        if not (np.all((0 <= x) & (x <= allowed)) and np.all(flow @ x == amounts)
                and np.all(degree @ x <= q["max_parts"])):
            raise ValueError("invalid edge assignment")

    # Prove feasibility, then rule out exactly the first binary solution.
    solutions = []
    for _ in range(2):
        r = milp(np.zeros(len(edges)), integrality=1, bounds=Bounds(0, allowed),
                 constraints=constraints, options={"time_limit": 10})
        if r.status == 2:  # proven infeasible
            break
        if r.status != 0:
            raise RuntimeError(r.message)
        x = np.rint(r.x).astype(int)
        check(x)
        if np.max(abs(r.x - x)) > 1e-6 or x.tolist() in solutions:
            raise ValueError("non-binary or repeated solution")
        solutions.append(x.tolist())
        constraints.append(LinearConstraint(1 - 2 * x, 1 - x.sum(), np.inf))

    truth = LABELS[len(solutions)]
    if report["status"] != truth or len(report["plans"]) != len(solutions):
        raise ValueError(f"HiGHS {truth}, engine {report['status']}")
    # Check every witness, allowing the two solvers to find different valid ties.
    seen = set()
    for plan in report["plans"]:
        used, links = set(), set()
        for g in plan:
            bs, cs = g["batches"], g["credits"]
            if min(len(bs), len(cs)) != 1:
                raise ValueError("invalid group shape")
            for key in bs + cs:  # fixture IDs have disjoint B and C prefixes
                if key in used:
                    raise ValueError("reused row")
                used.add(key)
            if sum(v for row, v in zip(left, net) if row["id"] in bs) != int(g["amount"]):
                raise ValueError("invalid group amount")
            links.update((b, c) for b in bs for c in cs)
        if used != {r["id"] for r in left + right}:
            raise ValueError("missing or unknown row")
        x = np.array([int((left[i]["id"], right[j]["id"]) in links) for i, j in edges])
        check(x)
        seen.add(tuple(x))
    if len(seen) != len(solutions):
        raise ValueError("repeated engine witness")
    return truth


def main():
    rng = random.Random(SEED)
    requests = [(family, generate(rng, family, size)) for family in FAMILIES
                for size in [4, 30] + [rng.randint(5, 29) for _ in range(38)]]
    payload = json.dumps([q for _, q in requests], sort_keys=True, separators=(",", ":"))
    with tempfile.TemporaryDirectory() as out:
        subprocess.run(["moon", "build", "bridge", "--release", "--target", "js",
                        "--target-dir", out], cwd=ROOT, check=True, stdout=subprocess.DEVNULL)
        script = """
          const {settle} = require(process.argv[1]);
          const rows = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
          console.log(JSON.stringify(rows.map(q => JSON.parse(settle(JSON.stringify(q))))));
        """
        bridge = Path(out) / "js/release/build/bridge/bridge.js"
        result = subprocess.check_output(
            ["node", "-e", script, bridge], input=payload, text=True, timeout=60
        )
    stats = {f: Counter() for f in FAMILIES}
    witnesses = 0
    for i, ((family, q), output) in enumerate(zip(requests, json.loads(result), strict=True)):
        try:
            report, = output["reports"]
            stats[family][compare(q, report)] += 1
            witnesses += len(report["plans"])
        except Exception as exc:
            raise RuntimeError(f"case {i} ({family})\n{json.dumps(q)}") from exc
    print(f"Python {platform.python_version()}, NumPy {np.__version__}, SciPy {scipy.__version__}")
    print(f"Seed {SEED}, {len(requests)} cases, {witnesses} witnesses verified")
    print(f"Input SHA-256 {hashlib.sha256(payload.encode()).hexdigest()}")
    print("| Family | Impossible | Unique | Ambiguous |\n| --- | ---: | ---: | ---: |")
    for family, counts in [*stats.items(), ("Total", sum(stats.values(), Counter()))]:
        print(f"| {family} | " + " | ".join(str(counts[k]) for k in LABELS) + " |")


if __name__ == "__main__":
    main()

"""Exact whole-solution checks for links and group stability. Standard library only."""
import argparse
import hashlib
import json
import math
import platform
import random
import subprocess
import tempfile
from collections import Counter
from functools import cache
from itertools import combinations, islice, product
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SEED = 20261227
FULL = 200_000


def require(ok, msg):
    if not ok:
        raise ValueError(msg)


def net(b):
    return int(b["gross"]) - int(b["refund"]) - int(b["fee"])


def oracle(q):
    """Count all feasible edge assignments and intersect their edge sets."""
    credits = q["credits"]
    amounts = tuple(int(c["amount"]) for c in credits)
    cap = q["max_parts"]
    rules = {(r["batch"], r["credit"]): r["required"] for r in q.get("links", [])}
    options = []
    for b in q["batches"]:
        allowed, must = [], set()
        for j, c in enumerate(credits):
            edge = b["id"], c["id"]
            if rules.get(edge) is True:
                must.add(j)
            if rules.get(edge) is not False and 0 <= c["day"] - b["day"] <= q["window"]:
                allowed.append(j)
        choices = []
        for width in range(1, min(cap, len(allowed)) + 1):
            for cols in combinations(allowed, width):
                if not must.issubset(cols):
                    continue
                flow = [(j, min(net(b), amounts[j])) for j in cols]
                if sum(v for _, v in flow) == net(b):
                    edges = frozenset((b["id"], credits[j]["id"]) for j in cols)
                    choices.append((flow, edges))
        options.append(choices)

    @cache
    def count(i, remaining):
        if i == len(options):
            return int(all(v == 0 for v, _ in remaining)), frozenset()
        total, common = 0, frozenset()
        for flow, edges in options[i]:
            if any(remaining[j][0] < v or not remaining[j][1] for j, v in flow):
                continue
            after = list(remaining)
            for j, v in flow:
                value, slots = after[j]
                after[j] = value - v, slots - 1
            ways, tail = count(i + 1, tuple(after))
            if ways:
                common = common & (edges | tail) if total else edges | tail
                total += ways
        return total, common

    result = count(0, tuple((v, cap) for v in amounts))
    count.cache_clear()
    return result


def edges_of(group):
    return frozenset(product(group["batches"], group["credits"]))


def witness(q, plan):
    """Verify a concrete plan independently of the counting recurrence."""
    batches = {b["id"]: b for b in q["batches"]}
    credits = {c["id"]: c for c in q["credits"]}
    groups = []
    for group in plan:
        bs, cs = group["batches"], group["credits"]
        sizes = sorted((len(bs), len(cs)))
        require(sizes[0] == 1 and sizes[1] <= q["max_parts"], "invalid group shape")
        edges = edges_of(group)
        for b, c in edges:
            lag = credits[c]["day"] - batches[b]["day"]
            require(0 <= lag <= q["window"], "invalid posting date")
        left = sum(net(batches.pop(b)) for b in bs)
        right = sum(int(credits.pop(c)["amount"]) for c in cs)
        require(left == right and group["amount"] == str(left), "incorrect group amount")
        groups.append(edges)
    require(not batches and not credits, "incomplete plan")
    used = frozenset().union(*groups)
    for rule in q.get("links", []):
        edge = rule["batch"], rule["credit"]
        require((edge in used) == rule["required"], "violated link")
    return groups


def check(q, report, truth, stats, tight=False):
    count, common = truth
    expected = ("impossible", "unique", "ambiguous")[min(count, 2)]
    status, labels = report["status"], report["stability"]
    left = sum(map(net, q["batches"]))
    right = sum(int(c["amount"]) for c in q["credits"])
    require([report[k] for k in ("expected", "received", "delta")] ==
            [str(left), str(right), str(right - left)], "incorrect bucket totals")
    steps = report["steps"], report["audit_steps"]
    require(all(type(n) is int and n >= 0 for n in steps), "invalid step count")
    require(sum(steps) <= q["budget"], "budget exceeded")
    if status == "limit":
        require(tight and sum(steps) == q["budget"], "unexpected search limit")
        size = 0
    else:
        require(status == expected, f"expected {expected} ({count} plans), got {status}")
        size = min(count, 2)
    require(len(report["plans"]) == size, "wrong witness count")
    plans = [witness(q, plan) for plan in report["plans"]]
    require(len({frozenset(p) for p in plans}) == size, "repeated witness")
    if size == 2:
        require(report["diagnosis"]["code"] == "ambiguous", "incorrect diagnosis")
        changed = set(plans[0]) - set(plans[1])
        for index, side in enumerate(("batches", "credits")):
            ids = {edge[index] for group in changed for edge in group}
            require(sorted(report["diagnosis"][side]) == sorted(ids),
                    f"wrong changed {side}")
    first = plans[0] if plans else []
    require(len(labels) == len(first), "misaligned stability")
    for group, label in zip(first, labels):
        actual = "forced" if group <= common else "variable"
        if label == "unknown":
            require(tight and status == "ambiguous" and sum(steps) == q["budget"],
                    "unjustified unknown")
            require(group in plans[1], "second plan already proves variability")
        else:
            require(label == actual, f"{group} must be {actual}, got {label}")
        if actual == "variable" and group in plans[1]:
            stats["hidden"] += 1
        stats[label] += 1
    stats[status] += 1
    stats["witnesses"] += size
    stats["reports"] += 1


def ledger(pieces, cap, window=0):
    batches, credits = [], []
    for a, b, day in pieces:
        for v in a:
            batches.append(dict(id=f"B{len(batches)}", account="shop", currency="USD",
                                day=day, gross=str(v + 3), fee="1", refund="2"))
        for v in b:
            credits.append(dict(id=f"C{len(credits)}", account="shop", currency="USD",
                                day=day, amount=str(v)))
    return dict(batches=batches, credits=credits, max_parts=cap, window=window, budget=FULL)


def rule(i, j, required):
    return dict(batch=f"B{i}", credit=f"C{j}", required=required)


def cases():
    equal = ledger([([7] * 12, [7] * 12, 0)], 1)
    lots = [2, 3, 4]
    leaves = [1] * sum(lots)
    fixed = [
        ("pairs", equal, math.factorial(12)),
        ("splits", ledger([(lots, leaves, 0)], 4), 1260),
        ("merges", ledger([(leaves, lots, 0)], 4), 1260),
        ("independent", ledger([([2, 2], [2, 2], 0), ([3, 3], [3, 3], 5),
                                ([7], [4, 3], 9)], 2), 4),
        ("mixed", ledger([([3, 1, 2, 3], [1, 2, 3, 3], 0)], 3), None),
        ("large", ledger([([4_000_000_000_000_001] * 3,
                           [4_000_000_000_000_001] * 3, 0)], 2), 6),
    ]
    for name, q, known in fixed:
        if known:
            require(oracle(q)[0] == known, "closed-form count mismatch")
        yield name, q
        for links in [[], [rule(0, 0, True)], [rule(0, 0, False)],
                      [rule(0, 0, True), rule(0, 1, False)],
                      [rule(0, 0, True), rule(0, 1, True)],
                      [rule(0, j, False) for j in range(len(q["credits"]))]]:
            yield name, dict(q, links=links)
    for direction in (-1, 1):
        v = 4_000_000_000_000_001
        yield "delta", ledger([([v] * 3, [v, v, v + direction], 0)], 1)
    rng = random.Random(SEED)
    for _ in range(48):
        cap = rng.randint(2, 4)
        pieces = []
        for _ in range(rng.randint(2, 4)):
            a = [rng.randint(1, 5) for _ in range(rng.randint(1, cap))]
            b = [sum(a)]
            if rng.getrandbits(1):
                a, b = b, a
            pieces.append((a, b, rng.randrange(4)))
        q = ledger(pieces, cap, rng.randrange(4))
        for c in q["credits"]:
            c["day"] += rng.randint(0, q["window"])
        rng.shuffle(q["batches"])
        rng.shuffle(q["credits"])
        yield "dated", q
        yield "dated", dict(q, links=[rule(0, 0, True)])
        yield "dated", dict(q, links=[rule(0, 0, False)])
        edges = list(product(range(len(q["batches"])), range(len(q["credits"]))))
        links = [rule(i, j, bool(rng.getrandbits(1))) for i, j in rng.sample(edges, 3)]
        yield "dated", dict(q, links=links)
        yield "dated", dict(q, links=links, max_parts=1, window=0)

    # A five-center cycle can change only as a whole. In the two lot cases
    # every center also has a required leaf, yet no complete group is forced.
    for kind in ("pair", "split", "merge"):
        k = 1 if kind == "pair" else 2
        a, b = [k] * 5, [1] * (5 * k)
        if kind == "merge":
            a, b = b, a
        q = ledger([(a, b, 0)], k)
        links = []
        for i, j in product(range(5), range(5 * k)):
            if j % k == 0 and j // k in (i, (i + 1) % 5):
                continue
            required = j % k == 1 and j // k == i
            links.append(rule(j, i, required) if kind == "merge" else rule(i, j, required))
        cycle = dict(q, links=links)
        require(oracle(cycle)[0] == 2, "cycle count mismatch")
        yield "cycle", cycle
        yield "cycle", dict(q, links=links + [rule(0, 0, False)])
        yield "cycle", dict(q, links=links + [rule(0, 0, True)])

    for kind in ("pair", "split", "merge"):
        for _ in range(16):
            widths = [1] * 6 if kind == "pair" else [1, 2, 3, rng.randint(1, 3)]
            pieces = [([v], [1] * v, rng.randrange(3)) for v in widths]
            if kind == "merge":
                pieces = [(b, a, d) for a, b, d in pieces]
            q = ledger(pieces, max(widths), rng.randint(1, 3))
            for c in q["credits"]:
                c["day"] += rng.randint(0, q["window"])
            edges = list(product(range(len(q["batches"])), range(len(q["credits"]))))
            links = [rule(i, j, False) for i, j in rng.sample(edges[1:], len(edges) // 4)]
            yield "intervals", q
            yield "intervals", dict(q, links=links)
            yield "intervals", dict(q, links=links + [rule(0, 0, True)])


def partitions():
    q = ledger([([2] * 6, [2] * 6, 1)], 1)
    for side in ("batches", "credits"):
        for row in q[side][2:4]:
            row["account"] = "second"
        for row in q[side][4:]:
            row["currency"] = "CNY"
    return dict(q, links=[rule(0, 1, True), rule(2, 2, False)])


def pinned(size):
    q = ledger([([2] * size, [2] * size, 0)], 1)
    links = [rule(i, j, i == j) for i, j in product(range(size), repeat=2)]
    return dict(q, links=links[:257])


def invalid():
    q = partitions()
    r = rule(0, 0, True)
    for links in [None, {}, [r, r], [r, rule(0, 0, False)],
                  [rule(6, 0, True)], [rule(0, 6, False)],
                  [rule(0, 2, True)], [rule(0, 4, False)],
                  [rule(0, 0, 1)], [dict(r, extra=0)], [dict(batch="B0", credit="C0")]]:
        yield dict(q, links=links)
    yield pinned(17)


def key(row):
    return row["account"], row["currency"]


def verify(q, output, stats, baseline=None):
    reports = output["reports"]
    keys = {key(r) for r in q["batches"] + q["credits"]}
    require(sorted(map(key, reports)) == sorted(keys), "incorrect bucket list")
    for report in reports:
        left = [b for b in q["batches"] if key(b) == key(report)]
        right = [c for c in q["credits"] if key(c) == key(report)]
        ids = {b["id"] for b in left}
        links = [r for r in q.get("links", []) if r["batch"] in ids]
        part = dict(q, batches=left, credits=right, links=links)
        check(part, report, oracle(part), stats, tight=q["budget"] < FULL)
        if baseline is not None:
            ref = baseline[key(report)]
            if q["budget"] >= ref["steps"]:
                require(report["status"] == ref["status"], "premature search limit")
            if q["budget"] >= ref["steps"] + ref["audit_steps"]:
                require("unknown" not in report["stability"], "premature audit limit")


def run_bridge(bridge, queries, targets=None):
    script = """
        const {settle, illustrate} = require(process.argv[1]);
        const [rows, targets] = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
        console.log(JSON.stringify(rows.map((q, i) => {
            const raw = JSON.stringify(q);
            return JSON.parse(targets ? illustrate(raw, targets[i]) : settle(raw));
        })));
    """
    data = subprocess.check_output(["node", "-e", script, bridge],
                                   input=json.dumps([queries, targets]), text=True, timeout=60)
    results = json.loads(data)
    require(len(results) == len(queries), "missing output")
    return results


def targeted(bridge, queries, results):
    """Challenge every variable first-plan group by its first batch ID."""
    jobs = []
    for q, result in zip(queries, results):
        for i, report in enumerate(result["reports"]):
            for j, label in enumerate(report["stability"]):
                if label == "variable":
                    group = report["plans"][0][j]
                    jobs.append((q, result["reports"], i, group))
    if not jobs:
        return 0
    targets = [group["batches"][0] for _, _, _, group in jobs]
    answers = run_bridge(bridge, [q for q, *_ in jobs], targets)
    for (q, before, i, group), answer in zip(jobs, answers):
        try:
            after = answer["reports"]
            require(before[:i] + before[i + 1:] == after[:i] + after[i + 1:],
                    "unrelated partition changed")
            ref, alt = before[i], after[i]
            for field in ("account", "currency", "status", "steps", "audit_steps", "stability"):
                require(ref[field] == alt[field], f"{field} changed")
            require(ref["plans"][0] == alt["plans"][0], "first plan changed")
            require(edges_of(group) not in map(edges_of, alt["plans"][1]), "target unchanged")
            # Recompute the exact classification and check both plans, including
            # every ID in the difference. A reordered group cannot pass this test.
            verify(q, answer, Counter())
        except Exception as exc:
            raise RuntimeError(f"target {group}: {json.dumps(q)}\n{answer}") from exc
    return len(jobs)


def exhaustive(bridge):
    """Try every assignment of omitted, required or forbidden to each edge."""
    stats = Counter()
    calls = 0
    for a, b in [([2] * 3, [2] * 3), ([2, 2], [1] * 4),
                 ([1] * 4, [2, 2]), ([1, 2, 3], [1, 2, 3])]:
        q = ledger([(a, b, 0)], 3)
        edges = list(product(range(len(a)), range(len(b))))
        states = product((None, True, False), repeat=len(edges))
        while chunk := list(islice(states, 3000)):
            queries = [dict(q, links=[rule(i, j, v) for (i, j), v in zip(edges, bits)
                                      if v is not None]) for bits in chunk]
            results = run_bridge(bridge, queries)
            for item, result in zip(queries, results):
                try:
                    verify(item, result, stats)
                except Exception as exc:
                    raise RuntimeError(f"ternary links: {json.dumps(item)}\n{result}") from exc
            calls += targeted(bridge, queries, results)
    require(stats["reports"] == 52_488 and calls == stats["variable"], "incomplete sweep")
    print(f"Exhaustive ({calls} targeted calls)", dict(stats))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--exhaustive", action="store_true",
                        help="also check all 52,488 link states on four small ledgers")
    args = parser.parse_args()
    families = list(cases()) + [("partitions", partitions()), ("link cap", pinned(16))]
    queries = [q for _, q in families]
    bad = list(invalid())
    stats, low = Counter(), Counter()
    probes, references = [], []
    with tempfile.TemporaryDirectory() as out:
        subprocess.run(["moon", "build", "bridge", "--release", "--target", "js",
                        "--target-dir", out], cwd=ROOT, check=True, stdout=subprocess.DEVNULL)
        bridge = Path(out) / "js/release/build/bridge/bridge.js"
        results = run_bridge(bridge, queries)
        for i, ((name, q), result) in enumerate(zip(families, results)):
            try:
                verify(q, result, stats)
            except Exception as exc:
                raise RuntimeError(f"{name} #{i}: {json.dumps(q)}\n{result}") from exc
            budgets = {1}
            baseline = {key(r): r for r in result["reports"]}
            for report in baseline.values():
                s, a = report["steps"], report["audit_steps"]
                budgets.update([s - 1, s, s + a // 2, s + a - 1, s + a])
            for budget in sorted(budgets):
                if 0 < budget < FULL:
                    probes.append(dict(q, budget=budget))
                    references.append(baseline)
        answers = run_bridge(bridge, probes)
        for q, result, baseline in zip(probes, answers, references):
            try:
                verify(q, result, low, baseline)
            except Exception as exc:
                raise RuntimeError(f"budget probe: {json.dumps(q)}\n{result}") from exc
        for q, result in zip(bad, run_bridge(bridge, bad)):
            require(result.get("error") and "reports" not in result, f"accepted {q}")
        full_calls = targeted(bridge, queries, results)
        low_calls = targeted(bridge, probes, answers)
        require((full_calls, low_calls) == (stats["variable"], low["variable"]),
                "incomplete illustration coverage")
        if args.exhaustive:
            exhaustive(bridge)
    require(stats["hidden"] and low["unknown"] and low["limit"], "missing coverage")
    payload = json.dumps(queries + bad, sort_keys=True, separators=(",", ":"))
    print(f"Python {platform.python_version()}, seed {SEED}, {len(queries)} full requests")
    print("Full", dict(stats))
    print(f"Budget probes ({len(probes)})", dict(low))
    print(f"Rejected {len(bad)} invalid inputs")
    print(f"Targeted counterexamples checked: {full_calls} full, {low_calls} smaller-budget")
    print("Input SHA-256 (excluding adaptive probes)", hashlib.sha256(payload.encode()).hexdigest())


if __name__ == "__main__":
    main()

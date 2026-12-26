// Fixed synthetic ledgers. Truth follows from their construction, independently
// of either engine. Each side is a sequence of [minor units, day] pairs.
const repeat = (count, f) => Array.from({length: count}, (_, i) => f(i));
const base = {account: 'store', currency: 'USD'};
const id = (side, i) => side + String(i).padStart(3, '0');

function fixture(name, truth, left, right, options = {}) {
  const batches = left.map(([amount, day], i) => ({
    ...base, id: id('B', i), day,
    gross: String(amount + 5), fee: '2', refund: '3',
  }));
  const credits = right.map(([amount, day], i) => ({
    ...base, id: id('C', i), day, amount: String(amount),
  }));
  const request = {batches, credits, window: 1, max_parts: 3, budget: 50000, ...options};
  return {name, truth, request};
}

// Thousands digits encode group IDs. Leading digits 1, 2 and 4 force
// exactly one of each piece to reach 3 (pairs) or 7 (triples). At most
// three digits <= 84 can contribute to a position, so there is no carry.
function grouped(parts, groups, width, split) {
  const pieces = [];
  const totals = [];
  for (let i = 0; i < groups; i++) {
    const day = 3 * Math.floor(i / width);
    const amounts = repeat(parts, j => 1e9 * 2 ** j + i * 1000 ** j);
    for (const value of amounts) pieces.push([value, day + Number(split)]);
    totals.push([amounts.reduce((a,b) => a + b), day + Number(!split)]);
  }
  const label = (split ? 'split' : 'merge') + ' ' + groups + '×' + parts;
  return fixture(label, 'unique', split ? totals : pieces, split ? pieces : totals,
    {max_parts: parts, budget: 200000});
}

const sparse = repeat(128, i => [50000 + i, 3 * i]);
const dense = repeat(128, i => [50000 + i, 0]);
const equal = repeat(128, () => [50000, 0]);
// The total is preserved, but neither changed credit has a possible group.
const broken = dense.slice();
broken[0] = [49999,0];
broken[127] = [50128,0];

export const cases = [
  fixture('single', 'unique', [[500,0]], [[500,1]]),
  // The later batch can only use C000. A first-fit rule strands it.
  fixture('first-fit trap', 'unique', [[500,0],[500,1]], [[500,1],[500,0]]),
  // Every row has a partner but two early batches need the same credit.
  fixture('row conflict', 'impossible', [[500,0],[500,0],[500,1]], [[500,0],[500,2],[500,2]]),
  fixture('total mismatch', 'impossible', [[1000,1]], [[999,2]]),
  fixture('pair or merge', 'ambiguous', [[30,0],[70,0],[100,0]], [[100,1],[100,1]]),
  fixture('disjoint days', 'unique', sparse, sparse),
  fixture('distinct amounts', 'unique', dense, dense),
  fixture('balanced gaps', 'impossible', dense, broken),
  fixture('identical amounts', 'ambiguous', equal, equal, {budget: 200000}),
  grouped(2, 85, 85, false),
  grouped(2, 85, 85, true),
  grouped(3, 64, 8, false),
  grouped(3, 64, 8, true),
  fixture('one-step cap', 'ambiguous', equal.slice(0,2), equal.slice(0,2), {budget: 1}),
];

// Fourteen independent pair permutations precede a conflict on the last
// day. All rows have at least two partners. No pair-only cover can match
// four credits of 10 against only two batches of 10, despite equal totals.
const islands = repeat(28, i => [10, Math.floor(i / 2)]);
cases.push(fixture('late conflict', 'impossible',
  islands.concat([10,10,20,20,20].map(n => [n,14])),
  islands.concat([10,10,10,10,20,20].map(n => [n,14])),
  {window: 0, max_parts: 1}));

// Keep the general split/merge path active. Two tens cannot supply a thirty
// and the smaller pair on day 15 is isolated by a zero posting window.
cases.push(fixture('late conflict with merges', 'impossible',
  islands.concat([10,10,30,30,30].map(n => [n,14]), [[5,15]]),
  islands.concat([10,10,10,10,10,30,30].map(n => [n,14]), [[5,15]]),
  {window: 0, max_parts: 2}));

// 85 centers would each admit C(170,2) groups on one day. On separate
// dates, each center can take just its own two lots even though they tie.
for (const split of [false, true]) {
  for (const sameDay of [true, false]) {
    const centers = repeat(85, i => [100, sameDay ? 0 : i]);
    const lots = repeat(170, i => [50, sameDay ? 0 : Math.floor(i/2)]);
    cases.push(fixture((sameDay ? 'dense' : 'dated') + ' equal-lot ' + (split ? 'split' : 'merge'),
      sameDay ? 'ambiguous' : 'unique', split ? centers : lots, split ? lots : centers,
      {window: 0, max_parts: 2}));
  }
}

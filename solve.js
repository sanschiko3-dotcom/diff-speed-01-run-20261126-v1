const KEEP = '=';
const DELETE = '-';
const INSERT = '+';
const CONTEXT = 3;

function tokenize(text, intern, ids, lineValues) {
  if (text.length === 0) return;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) {
      const line = text.slice(start, i + 1);
      let id = intern.get(line);
      if (id === undefined) {
        id = intern.size;
        intern.set(line, id);
        lineValues[id] = line;
      }
      ids.push(id);
      start = i + 1;
    }
  }
  if (start < text.length) {
    const line = text.slice(start);
    let id = intern.get(line);
    if (id === undefined) {
      id = intern.size;
      intern.set(line, id);
      lineValues[id] = line;
    }
    ids.push(id);
  }
}

function editRuns(a, b) {
  const n = a.length;
  const m = b.length;
  const hist = [];

  const first = new Int32Array(1);
  let x = 0;
  while (x < n && x < m && a[x] === b[x]) x++;
  first[0] = x;
  hist.push(first);
  if (x >= n && x >= m) return [];

  let endD = -1;
  let endK = 0;
  for (let d = 1; ; d++) {
    const row = new Int32Array(2 * d + 1);
    row.fill(-1);
    const prev = hist[d - 1];
    for (let k = -d; k <= d; k += 2) {
      const delIndex = k - 1 + d - 1;
      const insIndex = k + 1 + d - 1;
      const xp = delIndex >= 0 && delIndex < prev.length ? prev[delIndex] : -1;
      const xq = insIndex >= 0 && insIndex < prev.length ? prev[insIndex] : -1;
      const canDel = xp >= 0 && xp < n;
      const canIns = xq >= 0 && xq - k <= m;
      if (!canDel && !canIns) continue;

      const xdel = canDel ? xp + 1 : -1;
      let x0;
      if (canDel && (!canIns || xdel >= xq)) x0 = xdel;
      else x0 = xq;

      let y = x0 - k;
      x = x0;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      row[k + d] = x;
      if (x >= n && y >= m) {
        endD = d;
        endK = k;
        break;
      }
    }
    hist.push(row);
    if (endD !== -1) break;
  }

  const reversed = [];
  let k = endK;
  x = hist[endD][k + endD];
  for (let d = endD; d > 0; d--) {
    const prev = hist[d - 1];
    const delIndex = k - 1 + d - 1;
    const insIndex = k + 1 + d - 1;
    const xp = delIndex >= 0 && delIndex < prev.length ? prev[delIndex] : -1;
    const xq = insIndex >= 0 && insIndex < prev.length ? prev[insIndex] : -1;
    const canDel = xp >= 0 && xp < n;
    const canIns = xq >= 0 && xq - k <= m;
    const xdel = canDel ? xp + 1 : -1;
    const deletion = canDel && (!canIns || xdel >= xq);
    const x0 = deletion ? xdel : xq;

    const snake = x - x0;
    if (snake > 0) reversed.push({ kind: KEEP, count: snake });
    reversed.push({ kind: deletion ? DELETE : INSERT, count: 1 });
    x = deletion ? x0 - 1 : x0;
    k = deletion ? k - 1 : k + 1;
  }
  if (x > 0) reversed.push({ kind: KEEP, count: x });

  reversed.reverse();
  const merged = [];
  for (const run of reversed) {
    const last = merged[merged.length - 1];
    if (last && last.kind === run.kind) last.count += run.count;
    else merged.push(run);
  }
  return merged;
}

function written(op, line) {
  return line.endsWith('\n') ? op + line : op + line + '\n%\n';
}

export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }

  const intern = new Map();
  const lineValues = [];
  const oldIds = [];
  const newIds = [];
  tokenize(input.old, intern, oldIds, lineValues);
  tokenize(input.new, intern, newIds, lineValues);
  const a = Int32Array.from(oldIds);
  const b = Int32Array.from(newIds);
  const n = a.length;
  const m = b.length;

  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;

  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  const middle = editRuns(a.subarray(prefix, n - suffix), b.subarray(prefix, m - suffix));
  for (const r of middle) {
    const last = runs[runs.length - 1];
    if (last && last.kind === r.kind) last.count += r.count;
    else runs.push({ kind: r.kind, count: r.count });
  }
  if (suffix > 0) {
    const last = runs[runs.length - 1];
    if (last && last.kind === KEEP) last.count += suffix;
    else runs.push({ kind: KEEP, count: suffix });
  }

  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (!c || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h && h[h.length - 1];
    if (prev && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written(KEEP, lineValues[a[at]]));
      for (let i = 0; i < c.dels; i++) out.push(written(DELETE, lineValues[a[c.o + i]]));
      for (let i = 0; i < c.ins; i++) out.push(written(INSERT, lineValues[b[c.p + i]]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written(KEEP, lineValues[a[at]]));
  }
  return out.join('');
}

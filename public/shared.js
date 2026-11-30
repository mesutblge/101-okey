(function (root) {
  const COLORS = ['kirmizi', 'sari', 'mavi', 'siyah'];
  const COLOR_NAMES = ['Kırmızı', 'Sarı', 'Mavi', 'Siyah'];

  function okeyOf(ind) {
    return { color: ind.color, num: ind.num === 13 ? 1 : ind.num + 1 };
  }

  function isWild(t, okey) {
    return !t.fake && t.color === okey.color && t.num === okey.num;
  }

  function resolve(t, okey) {
    if (t.fake) return { color: okey.color, num: okey.num, wild: false };
    if (isWild(t, okey)) return { wild: true };
    return { color: t.color, num: t.num, wild: false };
  }

  function faceValue(t, okey) {
    return t.fake ? okey.num : t.num;
  }

  function solveSet(rs) {
    const n = rs.length;
    if (n < 3 || n > 4) return null;
    const real = rs.filter(r => !r.wild);
    if (!real.length) return null;
    const num = real[0].num;
    const colors = new Set();
    for (const r of real) {
      if (r.num !== num || colors.has(r.color)) return null;
      colors.add(r.color);
    }
    return { type: 'set', value: num * n, positions: rs.map(() => num) };
  }

  function solveRun(rs) {
    const n = rs.length;
    if (n < 3 || n > 13) return null;
    const realIdx = [];
    rs.forEach((r, i) => { if (!r.wild) realIdx.push(i); });
    if (!realIdx.length) return null;
    const color = rs[realIdx[0]].color;
    if (realIdx.some(i => rs[i].color !== color)) return null;
    for (const aceHigh of [false]) {
      const pos = realIdx.map(i => (aceHigh && rs[i].num === 1) ? 14 : rs[i].num);
      const sorted = [...pos].sort((a, b) => a - b);
      let dup = false;
      for (let k = 1; k < sorted.length; k++) if (sorted[k] === sorted[k - 1]) dup = true;
      if (dup) continue;
      const minP = aceHigh ? 2 : 1, maxP = aceHigh ? 14 : 13;
      const lo = sorted[0], hi = sorted[sorted.length - 1];
      if (lo < minP || hi > maxP) continue;
      const span = hi - lo + 1;
      if (span > n) continue;
      let extra = n - span;
      let end = hi, start = lo;
      const up = Math.min(extra, maxP - hi);
      end += up; extra -= up;
      start -= extra;
      if (start < minP) continue;
      const used = new Set(pos);
      const free = [];
      for (let p = start; p <= end; p++) if (!used.has(p)) free.push(p);
      const positions = new Array(n);
      realIdx.forEach((i, k) => { positions[i] = pos[k]; });
      let f = 0;
      rs.forEach((r, i) => { if (r.wild) positions[i] = free[f++]; });
      const value = positions.reduce((s, p) => s + (p === 14 ? 1 : p), 0);
      return { type: 'run', color, value, positions };
    }
    return null;
  }

  function solvePair(rs) {
    if (rs.length !== 2) return null;
    const [a, b] = rs;
    if (a.wild || b.wild || (a.color === b.color && a.num === b.num)) {
      const r = a.wild ? b : a;
      const num = r.wild ? 0 : r.num;
      return { type: 'pair', value: num * 2, positions: [num, num] };
    }
    return null;
  }

  function solveMeld(tiles, okey, forceType) {
    const rs = tiles.map(t => resolve(t, okey));
    if (forceType === 'pair' || (!forceType && tiles.length === 2)) return solvePair(rs);
    if (forceType === 'run') return solveRun(rs);
    if (forceType === 'set') return solveSet(rs);
    return solveRun(rs) || solveSet(rs);
  }

  function addOptions(meld, tile, okey) {
    const res = { add: false, swap: null };
    if (meld.type === 'pair') {
      const w = meld.tiles.find(x => isWild(x, okey));
      const other = meld.tiles.find(x => x !== w);
      if (w && other && !isWild(other, okey) && !isWild(tile, okey) && solveMeld([other, tile], okey, 'pair')) res.swap = w.id;
      return res;
    }
    if (solveMeld([...meld.tiles, tile], okey, meld.type)) res.add = true;
    const setNeedsMore = meld.type === 'set' && meld.tiles.length < 4;
    if (!isWild(tile, okey) && !setNeedsMore) {
      for (const w of meld.tiles) {
        if (!isWild(w, okey)) continue;
        const cand = meld.tiles.map(x => x.id === w.id ? tile : x);
        if (solveMeld(cand, okey, meld.type)) { res.swap = w.id; break; }
      }
    }
    return res;
  }

  function orderedMeld(meld, okey) {
    const s = solveMeld(meld.tiles, okey, meld.type);
    if (!s) return meld.tiles.map(t => ({ tile: t, pos: null }));
    const items = meld.tiles.map((t, i) => ({ tile: t, pos: s.positions[i] }));
    if (meld.type === 'run') items.sort((a, b) => a.pos - b.pos);
    if (meld.type === 'set') {
      const ck = t => isWild(t, okey) ? 99 : (t.fake ? okey.color : t.color);
      items.sort((a, b) => ck(a.tile) - ck(b.tile));
    }
    return items;
  }

  function meldKey(t, okey) {
    const r = resolve(t, okey);
    return r.wild ? 'W' : r.color + ':' + r.num;
  }

  function wildVariants(base, push) {
    push(base);
    if (base.length > 4) return;
    for (let i = 0; i < base.length; i++) {
      if (base[i] === 'W') continue;
      const a = base.slice(); a[i] = 'W'; push(a);
      for (let j = i + 1; j < base.length; j++) {
        if (base[j] === 'W') continue;
        const b = a.slice(); b[j] = 'W'; push(b);
      }
    }
  }

  function meldCandidates(counts, wilds) {
    const out = new Map();
    const has = k => (counts.get(k) || 0) > 0;
    const add = value => keys => {
      const w = keys.filter(k => k === 'W').length;
      if (w > wilds || keys.length - w < 2) return;
      const id = keys.join(',');
      if (!out.has(id)) out.set(id, { keys, value, w });
    };
    for (let c = 0; c < 4; c++) {
      for (const aceHigh of [false]) {
        const minP = aceHigh ? 2 : 1, maxP = aceHigh ? 14 : 13;
        for (let s = minP; s <= maxP - 2; s++) {
          for (let e = s + 2; e <= maxP; e++) {
            if (aceHigh && e !== 14) continue;
            const keys = [];
            let value = 0;
            for (let p = s; p <= e; p++) {
              const k = c + ':' + (p === 14 ? 1 : p);
              keys.push(has(k) ? k : 'W');
              value += p === 14 ? 1 : p;
            }
            if (keys.filter(k => k !== 'W').length < 2) continue;
            wildVariants(keys, add(value));
          }
        }
      }
    }
    for (let n = 1; n <= 13; n++) {
      for (const cols of [[0, 1, 2], [0, 1, 3], [0, 2, 3], [1, 2, 3], [0, 1, 2, 3]]) {
        const keys = cols.map(c => has(c + ':' + n) ? c + ':' + n : 'W');
        wildVariants(keys, add(n * keys.length));
      }
    }
    return [...out.values()].sort((a, b) => b.value - a.value || a.w - b.w);
  }

  function bestMelds(hand, okey, budget) {
    const counts = new Map();
    for (const t of hand) { const k = meldKey(t, okey); counts.set(k, (counts.get(k) || 0) + 1); }
    const cands = meldCandidates(counts, counts.get('W') || 0);
    for (const c of cands) {
      const m = new Map();
      for (const k of c.keys) m.set(k, (m.get(k) || 0) + 1);
      c.need = [...m];
    }
    let best = { value: 0, chosen: [] };
    let left = budget || 300000;
    const chosen = [];
    const dfs = (i, total) => {
      if (total > best.value) best = { value: total, chosen: chosen.slice() };
      for (let j = i; j < cands.length; j++) {
        if (--left <= 0) return;
        const c = cands[j];
        let ok = true;
        for (const [k, v] of c.need) if ((counts.get(k) || 0) < v) { ok = false; break; }
        if (!ok) continue;
        for (const [k, v] of c.need) counts.set(k, counts.get(k) - v);
        chosen.push(c);
        dfs(j, total + c.value);
        chosen.pop();
        for (const [k, v] of c.need) counts.set(k, counts.get(k) + v);
        if (left <= 0) return;
      }
    };
    dfs(0, 0);
    const pool = new Map();
    for (const t of hand) { const k = meldKey(t, okey); if (!pool.has(k)) pool.set(k, []); pool.get(k).push(t); }
    const groups = [];
    for (const c of best.chosen) {
      const tiles = c.keys.map(k => pool.get(k).pop());
      const s = solveMeld(tiles, okey);
      if (s) groups.push({ tiles, s });
      else c.keys.forEach((k, i) => pool.get(k).push(tiles[i]));
    }
    for (const w of pool.get('W') || []) {
      let pick = null;
      for (const g of groups) {
        const s = solveMeld([...g.tiles, w], okey, g.s.type);
        if (s && (!pick || s.value - g.s.value > pick.gain)) pick = { g, s, gain: s.value - g.s.value };
      }
      if (pick) { pick.g.tiles.push(w); pick.g.s = pick.s; }
    }
    return groups.map(g => ({
      tiles: orderedMeld({ tiles: g.tiles, type: g.s.type }, okey).map(x => x.tile),
      value: g.s.value
    }));
  }

  const api = { COLORS, COLOR_NAMES, okeyOf, isWild, resolve, faceValue, solveMeld, addOptions, orderedMeld, bestMelds };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Okey = api;
})(this);

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const O = require('./public/shared.js');

const PORT = Number(process.env.PORT) || 3079;
let botSeq = 0;
const OPEN_MIN = 101;
const PAIR_MIN = 5;
const SIDE_RUN_MULT = 10;
const SIDE_PAIR_MULT = 20;
const OPEN_BONUS_SEC = 30;
const SOZ_PENALTY = 101;
const PAIR_BONUS = [[9, 200], [7, 100]];
const RUN_BONUS = [[180, 200], [150, 100]];
const OKEY_TAKE_PENALTY = 100;
const OKEY_HAND_VALUE = 100;
const FAIL_OPEN_PENALTY = 100;
const NEXT_ROUND_SEC = 5;

const game = {
  phase: 'lobby',
  players: [],
  hostId: null,
  spectators: [],
  round: 0,
  dealer: -1,
  pile: [],
  indicator: null,
  okey: null,
  melds: [],
  turn: 0,
  turnPhase: 'draw',
  sideTaken: null,
  log: [],
  chat: [],
  chatSeq: 0,
  result: null,
  history: [],
  meldSeq: 0,
  finished: false,
  settings: { help: false, rounds: 0, teams: false, doubling: true, turnSeconds: 30 },
  turnDeadline: null
};

let turnTimer = null;
let timerKey = '';

function armTimer() {
  const key = `${game.phase}:${game.round}:${game.turn}`;
  if (key === timerKey) return;
  timerKey = key;
  clearTimeout(turnTimer);
  turnTimer = null;
  game.turnExtended = false;
  const sec = game.settings.turnSeconds;
  const gone = game.phase === 'playing' && (cur().left || cur().bot);
  if (game.phase !== 'playing' || (!sec && !gone)) { game.turnDeadline = null; game.turnTotal = null; return; }
  game.turnDeadline = gone ? null : Date.now() + sec * 1000;
  game.turnTotal = gone ? null : sec * 1000;
  scheduleAuto(key, gone ? (cur().bot ? 1000 : 1500) : sec * 1000 + 250);
}

function scheduleAuto(key, delay) {
  clearTimeout(turnTimer);
  turnTimer = setTimeout(() => {
    if (`${game.phase}:${game.round}:${game.turn}` !== key) return;
    autoPlay(cur());
    armTimer();
    broadcast();
  }, delay);
}

function extendTurn(ms) {
  if (!game.turnDeadline || game.turnExtended) return false;
  game.turnExtended = true;
  game.turnDeadline += ms;
  game.turnTotal += ms;
  scheduleAuto(timerKey, game.turnDeadline - Date.now() + 250);
  return true;
}

function botPlan(hand, okey) {
  return O.bestMelds(hand, okey).map(g => ({ ids: g.tiles.map(t => t.id), value: g.value }));
}

function botPairs(hand, okey) {
  const pool = new Map();
  const wilds = [];
  for (const t of hand) {
    const r = O.resolve(t, okey);
    if (r.wild) { wilds.push(t); continue; }
    const k = r.color + ':' + r.num;
    if (!pool.has(k)) pool.set(k, []);
    pool.get(k).push(t);
  }
  const groups = [], singles = [];
  for (const list of pool.values()) {
    while (list.length >= 2) groups.push([list.pop().id, list.pop().id]);
    if (list.length) singles.push(list[0]);
  }
  singles.sort((a, b) => O.faceValue(b, okey) - O.faceValue(a, okey));
  while (wilds.length && singles.length) groups.push([singles.shift().id, wilds.pop().id]);
  return groups;
}

function botTrim(handLen, groups, min) {
  const used = () => groups.reduce((s, g) => s + g.length, 0);
  while (groups.length && handLen - used() < 1) {
    groups.sort((a, b) => b.length - a.length);
    groups.pop();
  }
  return groups.length >= min ? groups : [];
}

function botOpenPlan(hand) {
  const okey = game.okey;
  const plan = botPlan(hand, okey);
  const total = plan.reduce((s, g) => s + g.value, 0);
  const req = openReq();
  if (total >= req.run) {
    let groups = plan.map(g => g.ids);
    while (hand.length - groups.flat().length < 1 && plan.length) {
      plan.sort((a, b) => b.value - a.value);
      const g = plan.pop();
      if (total - g.value < req.run) { groups = []; break; }
      groups = plan.map(x => x.ids);
    }
    if (groups.length) return { groups, pairs: false };
  }
  const pairs = botTrim(hand.length, botPairs(hand, okey), req.pairs);
  if (pairs.length >= req.pairs) return { groups: pairs, pairs: true };
  return null;
}

function botLayPlan(p, hand) {
  const okey = game.okey;
  const groups = p.openedPairs ? botPairs(hand, okey) : botPlan(hand, okey).map(g => g.ids);
  return botTrim(hand.length, groups, 1);
}

function botMeldPhase(p) {
  if (!p.opened && game.sideTaken && game.sideSozOnly) {
    const pairs = botTrim(p.hand.length, botPairs(p.hand, game.okey), openReq().pairs);
    if (pairs.length >= openReq().pairs) actions.open(p, { groups: pairs, pairs: true });
    return;
  }
  if (!p.opened) {
    const plan = botOpenPlan(p.hand);
    if (plan) actions.open(p, plan);
    return;
  }
  if (p.openedThisTurn) return;
  const groups = botLayPlan(p, p.hand);
  if (groups.length) actions.open(p, { groups, pairs: p.openedPairs });
}

function botWantsSide(p) {
  const prev = game.players[prevIndex(game.turn)];
  const t = prev && prev.discards[prev.discards.length - 1];
  if (!t) return false;
  const hand = [...p.hand, t];
  if (prev.soz && !p.soz && !p.openedPairs) {
    if (p.opened) return false;
    const pairs = botTrim(hand.length, botPairs(hand, game.okey), openReq().pairs);
    return pairs.length >= openReq().pairs && pairs.flat().includes(t.id);
  }
  if (!p.opened) {
    const plan = botOpenPlan(hand);
    return !!plan && plan.groups.flat().includes(t.id);
  }
  if (!O.isWild(t, game.okey) && game.melds.some(m => { const o = O.addOptions(m, t, game.okey); return o.add || o.swap; })) return true;
  return botLayPlan(p, hand).flat().includes(t.id);
}

function botIsle(p) {
  if (!p.opened) return;
  for (let guard = 0; guard < 40; guard++) {
    let moved = false;
    for (const t of [...p.hand]) {
      if (O.isWild(t, game.okey)) continue;
      for (const m of game.melds) {
        const o = O.addOptions(m, t, game.okey);
        if (o.swap) { actions.add(p, { tileId: t.id, meldId: m.id, swap: true }); moved = true; break; }
        if (o.add && p.hand.length > 1) { actions.add(p, { tileId: t.id, meldId: m.id }); moved = true; break; }
      }
      if (moved) break;
    }
    if (!moved) return;
  }
}

function botDiscard(p) {
  const okey = game.okey;
  if (p.hand.length === 1) return p.hand[0];
  const planned = new Set();
  if (!p.opened) {
    botPlan(p.hand, okey).forEach(g => g.ids.forEach(id => planned.add(id)));
    const pairs = botPairs(p.hand, okey);
    if (pairs.length >= 3) pairs.forEach(g => g.forEach(id => planned.add(id)));
  }
  const islek = t => game.melds.some(m => { const o = O.addOptions(m, t, okey); return o.add || o.swap; });
  const rank = t => (O.isWild(t, okey) ? 3 : islek(t) ? 2 : planned.has(t.id) ? 1 : 0);
  const best = Math.min(...p.hand.map(rank));
  const pool = p.hand.filter(t => rank(t) === best);
  return pool[Math.floor(Math.random() * pool.length)];
}

function botPlay(p) {
  if (game.turnPhase === 'draw') {
    let took = false;
    try { if (botWantsSide(p)) { actions.takeSide(p); took = true; } } catch (e) {}
    if (!took) {
      actions.draw(p);
      if (game.phase !== 'playing') return;
    }
  }
  try { botMeldPhase(p); } catch (e) {}
  try { botIsle(p); } catch (e) {}
  if (game.sideTaken && p.hand.find(t => t.id === game.sideTaken)) {
    actions.undoSide(p);
    actions.draw(p);
    if (game.phase !== 'playing') return;
    try { botMeldPhase(p); } catch (e) {}
    try { botIsle(p); } catch (e) {}
  }
  actions.discard(p, { tileId: botDiscard(p).id });
}

function autoPlay(p) {
  if (p.bot) {
    try { botPlay(p); } catch (e) { log('Bot oynayamadı: ' + e.message); }
    return;
  }
  log(p.left ? `${p.name} (ayrıldı) yerine otomatik oynandı.` : `${p.name} süresini doldurdu, otomatik oynandı.`);
  try {
    if (game.sideTaken && p.hand.find(t => t.id === game.sideTaken)) actions.undoSide(p);
    if (game.turnPhase === 'draw') {
      actions.draw(p);
      if (game.phase !== 'playing') return;
    }
    actions.discard(p, { tileId: botDiscard(p).id });
  } catch (e) {
    log('Otomatik oyun yapılamadı: ' + e.message);
  }
}

const streams = new Map();

function isOnline(p) {
  if (p.bot) return true;
  const s = streams.get(p.token);
  return !!(s && s.size);
}

function members() {
  return [...game.players, ...game.spectators];
}

function newMember(name) {
  return { id: crypto.randomUUID(), token: crypto.randomUUID(), name, total: 0, hand: [], discards: [], penalty: 0, penaltyNotes: [] };
}

function addBot() {
  const b = newMember(`Bot ${++botSeq}`);
  b.bot = true;
  game.players.push(b);
}

function removeMember(p) {
  game.players = game.players.filter(x => x !== p);
  game.spectators = game.spectators.filter(x => x !== p);
  const s = streams.get(p.token);
  if (s) for (const res of s) res.end();
  streams.delete(p.token);
}

function isLocalReq(req) {
  let ip = req.socket.remoteAddress || '';
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  const local = new Set(['127.0.0.1', '::1']);
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) local.add(a.address);
  return local.has(ip);
}

function requireHost(p) {
  if (p.id !== game.hostId) throw new Error('Bunu sadece masa sahibi yapabilir.');
}

function log(msg) {
  game.log.push({ t: Date.now(), msg });
  if (game.log.length > 60) game.log.shift();
}

function byToken(token) {
  return members().find(p => p.token === token);
}

function cur() {
  return game.players[game.turn];
}

function prevIndex(i) {
  const n = game.players.length;
  return (i - 1 + n) % n;
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function buildTiles() {
  const tiles = [];
  let id = 1;
  for (let copy = 0; copy < 2; copy++)
    for (let c = 0; c < 4; c++)
      for (let n = 1; n <= 13; n++) tiles.push({ id: id++, color: c, num: n });
  tiles.push({ id: id++, fake: true });
  tiles.push({ id: id++, fake: true });
  return shuffle(tiles);
}

function startRound() {
  const n = game.players.length;
  game.round++;
  game.dealer = (game.dealer + 1) % n;
  const tiles = buildTiles();
  const indIdx = tiles.findIndex(t => !t.fake);
  game.indicator = tiles.splice(indIdx, 1)[0];
  game.okey = O.okeyOf(game.indicator);
  const starter = (game.dealer + 1) % n;
  game.players.forEach((p, i) => {
    p.hand = tiles.splice(0, i === starter ? 22 : 21);
    p.discards = [];
    p.opened = false;
    p.openedPairs = false;
    p.openedThisTurn = false;
    p.penalty = 0;
    p.penaltyNotes = [];
    p.soz = false;
    p.sideKept = [];
  });
  game.pile = tiles;
  game.melds = [];
  game.meldSeq = 0;
  game.sideFrom = {};
  game.roundId = crypto.randomUUID();
  game.nextRoundAt = null;
  clearTimeout(nextRoundTimer);
  game.turn = starter;
  game.turnPhase = 'play';
  game.sideTaken = null;
  game.sideSozOnly = false;
  game.sideUndone = false;
  game.openReq = { run: OPEN_MIN, pairs: PAIR_MIN };
  game.failed = null;
  game.result = null;
  game.phase = 'playing';
  game.log = [];
  log(`${game.round}. el başladı. ${cur().name} 22 taşla başlıyor, bir taş atacak.`);
}

function openReq() {
  if (!game.settings.doubling || !game.openReq) return { run: OPEN_MIN, pairs: PAIR_MIN };
  return game.openReq;
}

function returnFailed() {
  if (!game.failed) return;
  const o = game.players.find(x => x.id === game.failed.owner);
  if (o) o.hand.push(...game.failed.groups.flat());
  game.failed = null;
}

function addBonus(p, amount, note) {
  p.penalty -= amount;
  p.penaltyNotes.push(`${note} (−${amount})`);
  log(`${p.name}: ${note} → −${amount}`);
}

function sameTeam(a, b) {
  if (!game.settings.teams || game.players.length !== 4) return false;
  return game.players.indexOf(a) % 2 === game.players.indexOf(b) % 2;
}

function addPenalty(p, amount, note) {
  p.penalty += amount;
  p.penaltyNotes.push(`${note} (+${amount})`);
  log(`${p.name}: ${note} → +${amount} ceza`);
}

function handSum(p) {
  return p.hand.reduce((s, t) => s + (O.isWild(t, game.okey) ? OKEY_HAND_VALUE : O.faceValue(t, game.okey)), 0);
}

function endRound(winner, mult, reasons = []) {
  returnFailed();
  const st = game.settings;
  if (!st.doubling) { mult = 1; reasons = []; }
  const partner = winner && st.teams && game.players.length === 4
    ? game.players[(game.players.indexOf(winner) + 2) % 4] : null;
  for (const p of game.players) if (p.soz && !p.opened && p !== winner && p !== partner) addPenalty(p, SOZ_PENALTY, 'Söz verdi, açamadı');
  const rows = game.players.map(p => {
    let base, detail;
    if (winner && p === winner) {
      base = -101 * mult;
      detail = `Bitirdi${mult > 1 ? ` (${reasons.join(', ')} → x${mult})` : ''}`;
    } else if (p === partner) {
      base = 0;
      detail = 'Eşi bitirdi';
    } else if (!p.opened) {
      base = 202 * mult;
      detail = p.soz ? 'Söz verdi, açmadı' : 'Açmadı';
    } else {
      const sum = handSum(p);
      const k = (p.openedPairs ? 2 : 1) * mult;
      base = sum * k;
      detail = `Elde ${sum}${k > 1 ? ` x${k}` : ''}`;
    }
    const score = base + p.penalty;
    p.total += score;
    return {
      id: p.id, name: p.name, base, penalty: p.penalty, penaltyNotes: p.penaltyNotes,
      score, total: p.total, detail, hand: p.hand
    };
  });
  game.result = { winnerId: winner ? winner.id : null, mult, reasons, rows };
  game.history.push({ round: game.round, scores: Object.fromEntries(rows.map(r => [r.id, r.score])) });
  game.phase = 'roundEnd';
  game.finished = st.rounds > 0 && game.round >= st.rounds;
  log(winner ? `${winner.name} eli bitirdi!` : 'Ortadaki taşlar bitti, el sona erdi.');
  if (game.finished) log('Oyun bitti.');
  scheduleNextRound();
}

let nextRoundTimer = null;

function resetToLobby() {
  game.chat = [];
  game.phase = 'lobby';
  game.round = 0;
  game.dealer = -1;
  game.history = [];
  game.result = null;
  game.finished = false;
  game.nextRoundAt = null;
  clearTimeout(nextRoundTimer);
  game.melds = [];
  game.log = [];
  game.sideTaken = null;
  game.sideSozOnly = false;
  game.sideUndone = false;
  game.players = game.players.filter(p2 => !p2.left);
  game.players.forEach(p2 => { p2.total = 0; p2.hand = []; p2.discards = []; p2.opened = false; p2.openedPairs = false; p2.soz = false; p2.penalty = 0; });
}

function scheduleNextRound() {
  clearTimeout(nextRoundTimer);
  game.nextRoundAt = null;
  if (game.phase !== 'roundEnd' || game.finished) return;
  const round = game.round;
  game.nextRoundAt = Date.now() + NEXT_ROUND_SEC * 1000;
  nextRoundTimer = setTimeout(() => {
    if (game.phase !== 'roundEnd' || game.round !== round || game.finished) return;
    startRound();
    armTimer();
    broadcast();
  }, NEXT_ROUND_SEC * 1000);
}

function nextTurn() {
  returnFailed();
  const p = cur();
  p.openedThisTurn = false;
  game.sideTaken = null;
  game.sideSozOnly = false;
  game.sideUndone = false;
  if (game.pile.length === 0) {
    endRound(null, 1);
    return;
  }
  game.turn = (game.turn + 1) % game.players.length;
  game.turnPhase = 'draw';
}

function takeFromHand(p, ids) {
  const out = [];
  for (const id of ids) {
    const t = p.hand.find(x => x.id === id);
    if (!t) throw new Error('Taş elinde değil.');
    out.push(t);
  }
  p.hand = p.hand.filter(t => !ids.includes(t.id));
  return out;
}

function requireTurn(p, phase) {
  if (game.phase !== 'playing') throw new Error('Oyun şu an oynanmıyor.');
  if (cur() !== p) throw new Error('Sıra sende değil.');
  if (phase && game.turnPhase !== phase)
    throw new Error(phase === 'draw' ? 'Önce taş atmalısın.' : 'Önce taş çekmelisin.');
}

const actions = {
  start(p) {
    if (p.id !== game.hostId) throw new Error('Sadece masa sahibi başlatabilir.');
    if (game.phase === 'playing') throw new Error('Oyun zaten sürüyor.');
    if (game.finished) throw new Error('Oyun bitti, yeni oyun için sıfırla.');
    if (game.players.length < 2) throw new Error('En az 2 oyuncu gerekli.');
    if (game.settings.teams && game.players.length !== 4) throw new Error('Eşli oyun için 4 kişi gerekli.');
    if (game.phase === 'lobby') game.chat = [];
    startRound();
  },

  chat(p, { text }) {
    const msg = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    if (!msg) throw new Error('Boş mesaj gönderilemez.');
    const now = Date.now();
    if (p.lastChat && now - p.lastChat < 400) throw new Error('Biraz yavaş yaz.');
    p.lastChat = now;
    game.chat.push({ id: ++game.chatSeq, from: p.id, name: p.name, text: msg, t: now });
    if (game.chat.length > 100) game.chat.shift();
  },

  settings(p, { settings: s }) {
    if (p.id !== game.hostId) throw new Error('Ayarları sadece masa sahibi değiştirir.');
    if (game.phase !== 'lobby') throw new Error('Ayarlar sadece lobide değişir.');
    game.settings = {
      help: !!s.help,
      rounds: Math.max(0, Math.min(50, parseInt(s.rounds, 10) || 0)),
      teams: !!s.teams,
      doubling: !!s.doubling,
      turnSeconds: [0, 15, 30, 45, 60].includes(+s.turnSeconds) ? +s.turnSeconds : 30
    };
  },

  soz(p) {
    if (!game.players.includes(p)) throw new Error('İzleyiciler oynayamaz.');
    if (game.phase !== 'playing') throw new Error('Oyun şu an oynanmıyor.');
    if (cur() !== p) throw new Error('Söz sadece sıran gelince verilir.');
    if (p.opened) throw new Error('Açtıktan sonra söz verilemez.');
    if (p.soz) throw new Error('Zaten söz verdin.');
    p.soz = true;
    if (game.sideTaken && p.hand.find(t => t.id === game.sideTaken)) {
      p.sideKept.push(game.sideTaken);
      game.sideTaken = null;
      game.sideSozOnly = false;
    }
    log(`${p.name} söz verdi: çifte gidiyor.`);
  },

  reset(p) {
    if (p.id !== game.hostId) throw new Error('Sadece masa sahibi sıfırlayabilir.');
    resetToLobby();
  },

  kick(p, { playerId }) {
    requireHost(p);
    const target = members().find(x => x.id === playerId);
    if (!target) return;
    if (target.id === game.hostId) throw new Error('Kendini çıkaramazsın.');
    if (game.players.includes(target) && game.phase !== 'lobby') throw new Error('Oyuncular sadece lobide çıkarılabilir.');
    removeMember(target);
  },

  leave(p) {
    if (!game.players.includes(p) || game.phase === 'lobby') {
      removeMember(p);
      return;
    }
    p.left = true;
    const s = streams.get(p.token);
    if (s) for (const res of s) res.end();
    streams.delete(p.token);
    p.token = crypto.randomUUID();
    if (game.hostId === p.id) game.hostId = null;
    timerKey = '';
    if (!game.players.some(x => !x.bot && !x.left)) {
      resetToLobby();
      log(`${p.name} ayrıldı, masada oyuncu kalmadı: lobiye dönüldü.`);
      return;
    }
    log(`${p.name} oyundan ayrıldı, yeri otomatik oynanacak.`);
  },

  addBot(p) {
    requireHost(p);
    if (game.phase !== 'lobby') throw new Error('Bot sadece lobide eklenebilir.');
    if (game.players.length >= 4) throw new Error('Masa dolu (4 kişi).');
    addBot();
  },

  toSpectator(p, { playerId }) {
    requireHost(p);
    if (game.phase !== 'lobby') throw new Error('Sadece lobide yapılabilir.');
    const t = game.players.find(x => x.id === playerId);
    if (!t) throw new Error('Oyuncu bulunamadı.');
    game.players = game.players.filter(x => x !== t);
    game.spectators.push(t);
  },

  toPlayer(p, { playerId }) {
    requireHost(p);
    if (game.phase !== 'lobby') throw new Error('Sadece lobide yapılabilir.');
    if (game.players.length >= 4) throw new Error('Masa dolu (4 kişi).');
    const t = game.spectators.find(x => x.id === playerId);
    if (!t) throw new Error('İzleyici bulunamadı.');
    game.spectators = game.spectators.filter(x => x !== t);
    game.players.push(t);
  },

  sit(p) {
    if (game.phase !== 'lobby') throw new Error('Oyun sürerken masaya oturulamaz.');
    if (!game.spectators.includes(p)) throw new Error('Zaten masadasın.');
    if (game.players.length >= 4) throw new Error('Masa dolu (4 kişi).');
    game.spectators = game.spectators.filter(x => x !== p);
    game.players.push(p);
  },

  seat(p, { order }) {
    if (p.id !== game.hostId) throw new Error('Sadece masa sahibi dizebilir.');
    if (game.phase !== 'lobby') throw new Error('Sadece lobide.');
    const map = new Map(game.players.map(x => [x.id, x]));
    if (order.length !== game.players.length || order.some(id => !map.has(id))) throw new Error('Geçersiz sıra.');
    game.players = order.map(id => map.get(id));
  },

  draw(p) {
    requireTurn(p, 'draw');
    if (!game.pile.length) { endRound(null, 1); return; }
    p.hand.push(game.pile.pop());
    game.turnPhase = 'play';
  },

  takeSide(p) {
    requireTurn(p, 'draw');
    const prev = game.players[prevIndex(game.turn)];
    if (!prev.discards.length) throw new Error('Yanda alınacak taş yok.');
    if (game.sideUndone) throw new Error('Geri bıraktığın taşı bu tur tekrar alamazsın.');
    if (prev.soz && !p.soz && !p.openedPairs && p.opened)
      throw new Error(`${prev.name} söz verdi: çift açmadıkça onun taşını yandan alamazsın.`);
    const t = prev.discards.pop();
    p.hand.push(t);
    game.sideFrom[t.id] = prev.id;
    game.turnPhase = 'play';
    if (p.soz && !p.opened) {
      p.sideKept.push(t.id);
      log(`${p.name} söz ile yandan taş aldı.`);
    } else {
      game.sideTaken = t.id;
      game.sideSozOnly = !!(prev.soz && !p.opened);
      log(`${p.name} yandan taş aldı.`);
      if (game.sideSozOnly) log(`Uyarı: ${prev.name} söz verdi, bu taşla ${p.name} sadece çift açabilir.`);
    }
  },

  undoSide(p) {
    requireTurn(p, 'play');
    if (!game.sideTaken) throw new Error('Yandan alınmış taş yok.');
    if (game.failed && game.failed.owner === p.id) returnFailed();
    if (p.openedThisTurn) throw new Error('Açtıktan sonra geri bırakılamaz.');
    const t = p.hand.find(x => x.id === game.sideTaken);
    if (!t) throw new Error('Taş artık elinde değil.');
    p.hand = p.hand.filter(x => x !== t);
    game.players[prevIndex(game.turn)].discards.push(t);
    game.sideTaken = null;
    game.sideSozOnly = false;
    game.sideUndone = true;
    game.turnPhase = 'draw';
    log(`${p.name} yandan aldığı taşı geri bıraktı.`);
  },

  open(p, { groups, pairs }) {
    requireTurn(p, 'play');
    if (game.failed) throw new Error('Önce masadaki taşlarını geri topla.');
    if (!Array.isArray(groups) || !groups.length) throw new Error('Açılacak grup yok.');
    const all = groups.flat();
    if (new Set(all).size !== all.length) throw new Error('Aynı taş iki kez kullanılmış.');
    if (all.some(id => !p.hand.find(t => t.id === id))) throw new Error('Taş elinde değil.');
    if (p.hand.length - all.length < 1) throw new Error('Atmak için elinde en az bir taş kalmalı.');
    const usePairs = p.opened ? (p.openedPairs || !!pairs) : !!pairs;
    if (!p.opened && p.soz && !usePairs) throw new Error('Söz verdin, sadece çift açabilirsin.');
    if (p.opened && !p.openedPairs && pairs && !game.players.some(x => x.openedPairs))
      throw new Error('Masada çift açan yok, çift indiremezsin.');
    const solved = groups.map(g => {
      const tiles = g.map(id => p.hand.find(t => t.id === id));
      const s = O.solveMeld(tiles, game.okey, usePairs ? 'pair' : null);
      if (!s || (!usePairs && s.type === 'pair')) throw new Error(usePairs ? 'Geçersiz çift var.' : 'Geçersiz per/seri var.');
      return { tiles, s };
    });
    const firstOpen = !p.opened;
    if (firstOpen) {
      const req = openReq();
      const total = solved.reduce((s, x) => s + x.s.value, 0);
      if (game.sideTaken && !all.includes(game.sideTaken)) throw new Error('Yandan aldığın taşı açtığın perlerde kullanmalısın.');
      if (game.sideTaken && game.sideSozOnly && !usePairs) throw new Error('Söz verenin taşını aldın: bu taşla sadece çift açabilirsin. Çift aç ya da taşı geri bırak.');
      const have = usePairs ? solved.length : total;
      const need = usePairs ? req.pairs : req.run;
      if (have < need) {
        const what = usePairs ? `en az ${need} çift gerekli, ${have} çift açtı` : `en az ${need} gerekli, ${have} açtı`;
        if (!game.settings.doubling) throw new Error(usePairs ? `Çift açmak için en az ${need} çift gerekli.` : `Açmak için en az ${need} gerekli (şu an ${total}).`);
        game.failed = { owner: p.id, groups: solved.map(x => x.tiles) };
        takeFromHand(p, all);
        addPenalty(p, FAIL_OPEN_PENALTY, `Açamadı (${what})`);
        return;
      }
    }
    takeFromHand(p, all);
    for (const x of solved) {
      game.melds.push({ id: ++game.meldSeq, owner: p.id, type: x.s.type, tiles: x.tiles });
    }
    if (firstOpen) {
      p.opened = true;
      p.openedPairs = usePairs;
      if (game.settings.doubling) {
        const tot = solved.reduce((s, x) => s + x.s.value, 0);
        if (usePairs) game.openReq.pairs = Math.max(game.openReq.pairs, solved.length + 1);
        else game.openReq.run = Math.max(game.openReq.run, tot + 1);
      }
      p.openedThisTurn = true;
      const total = solved.reduce((s, x) => s + x.s.value, 0);
      log(usePairs ? `${p.name} ${solved.length} çift ile açtı.` : `${p.name} ${total} ile açtı.`);
      const opened = solved.flatMap(x => x.tiles);
      const sideIds = [...(game.sideTaken ? [game.sideTaken] : []), ...p.sideKept];
      for (const sid of sideIds) {
        const sideTile = opened.find(t => t.id === sid);
        if (!sideTile) continue;
        const v = O.faceValue(sideTile, game.okey);
        const m = usePairs ? SIDE_PAIR_MULT : SIDE_RUN_MULT;
        const giver = game.players.find(x => x.id === (game.sideFrom || {})[sid]);
        if (!giver) continue;
        addPenalty(giver, v * m, `Attığı taşla ${p.name} ${usePairs ? 'çift' : 'seri'} açtı (${v} x ${m})`);
      }
      p.sideKept = [];
      const bonus = (usePairs ? PAIR_BONUS : RUN_BONUS).find(([min]) => (usePairs ? solved.length : total) >= min);
      if (bonus) addBonus(p, bonus[1], usePairs ? `${solved.length} çift ile açtı` : `${total} ile açtı`);
    } else {
      log(`${p.name} yeni ${usePairs ? 'çift' : 'per'} indirdi.`);
    }
    if (extendTurn(OPEN_BONUS_SEC * 1000)) log(`${p.name} açtı: +${OPEN_BONUS_SEC} sn ek süre.`);
  },

  takeBack(p) {
    if (!game.failed || game.failed.owner !== p.id) throw new Error('Geri toplanacak taş yok.');
    returnFailed();
    log(`${p.name} taşlarını geri topladı.`);
  },

  add(p, { tileId, meldId, swap }) {
    requireTurn(p, 'play');
    if (!p.opened) throw new Error('İşlemek için önce açmalısın.');
    const meld = game.melds.find(m => m.id === meldId);
    if (!meld) throw new Error('Per bulunamadı.');
    const tile = p.hand.find(t => t.id === tileId);
    if (!tile) throw new Error('Taş elinde değil.');
    const opt = O.addOptions(meld, tile, game.okey);
    if (swap && opt.swap) {
      const w = meld.tiles.find(t => t.id === opt.swap);
      meld.tiles = meld.tiles.map(t => t.id === w.id ? tile : t);
      p.hand = p.hand.filter(t => t !== tile);
      p.hand.push(w);
      log(`${p.name} masadan okey aldı.`);
      const owner = game.players.find(x => x.id === meld.owner);
      if (owner && owner !== p && !sameTeam(owner, p)) addPenalty(owner, OKEY_TAKE_PENALTY, `Perindeki okeyi ${p.name} aldı`);
      return;
    }
    if (!opt.add) throw new Error('Bu taş bu pere işlenemez.');
    if (p.hand.length <= 1) throw new Error('Atmak için elinde en az bir taş kalmalı.');
    meld.tiles.push(tile);
    p.hand = p.hand.filter(t => t !== tile);
    log(`${p.name} taş işledi.`);
  },

  discard(p, { tileId }) {
    requireTurn(p, 'play');
    if (game.failed && game.failed.owner === p.id) returnFailed();
    if (game.sideTaken && p.hand.find(t => t.id === game.sideTaken))
      throw new Error('Yandan aldığın taşı kullanmadan taş atamazsın. Kullan ya da geri bırak.');
    const tile = p.hand.find(t => t.id === tileId);
    if (!tile) throw new Error('Taş elinde değil.');
    p.hand = p.hand.filter(t => t !== tile);
    p.discards.push(tile);
    const wild = O.isWild(tile, game.okey);
    if (p.hand.length === 0) {
      let mult = 1;
      const reasons = [];
      if (wild) { mult *= 2; reasons.push('Okey ile bitti'); }
      if (p.openedThisTurn) { mult *= 2; reasons.push('Elden bitti'); }
      if (p.openedPairs) { mult *= 2; reasons.push('Çiftle bitti'); }
      endRound(p, mult, reasons);
      return;
    }
    if (wild) addPenalty(p, 101, 'Okey attı');
    else if (game.melds.some(m => { const o = O.addOptions(m, tile, game.okey); return o.add || o.swap; }))
      addPenalty(p, 101, 'İşlek taş attı');
    nextTurn();
  }
};

let assetCache = { at: 0, v: '' };
function assetVersion() {
  if (Date.now() - assetCache.at < 2000) return assetCache.v;
  const dir = path.join(__dirname, 'public');
  let v = '';
  try { for (const f of fs.readdirSync(dir).sort()) v += f + ':' + fs.statSync(path.join(dir, f)).mtimeMs + ';'; } catch (e) {}
  assetCache = { at: Date.now(), v: crypto.createHash('sha1').update(v).digest('hex').slice(0, 12) };
  return assetCache.v;
}

function view(p) {
  const n = game.players.length;
  const isPlayer = game.players.includes(p);
  const meIdx = isPlayer ? game.players.indexOf(p) : 0;
  return {
    phase: game.phase,
    round: game.round,
    roundId: game.roundId || null,
    hostId: game.hostId,
    hostPresent: members().some(x => x.id === game.hostId),
    spectators: game.spectators.map(x => ({ id: x.id, name: x.name, connected: isOnline(x) })),
    settings: game.settings,
    finished: game.finished,
    turnDeadline: game.turnDeadline,
    turnTotal: game.turnTotal || null,
    nextRoundAt: game.phase === 'roundEnd' ? game.nextRoundAt || null : null,
    now: Date.now(),
    version: assetVersion(),
    me: {
      id: p.id, name: p.name, spectator: !isPlayer, hand: isPlayer ? p.hand || [] : [],
      opened: isPlayer && p.opened, openedPairs: isPlayer && p.openedPairs, openedThisTurn: isPlayer && p.openedThisTurn,
      soz: isPlayer && !!p.soz, sideKept: isPlayer ? p.sideKept || [] : []
    },
    players: game.players.map((x, i) => ({
      id: x.id, name: x.name, connected: isOnline(x), left: !!x.left, bot: !!x.bot,
      opened: !!x.opened, openedPairs: !!x.openedPairs, soz: !!x.soz,
      team: game.settings.teams && n === 4 ? i % 2 : null,
      discardTop: x.discards && x.discards.length ? x.discards[x.discards.length - 1] : null,
      discardCount: x.discards ? x.discards.length : 0,
      total: x.total, penalty: x.penalty || 0, rel: (i - meIdx + n) % n
    })),
    turnId: game.phase === 'playing' ? cur().id : null,
    turnPhase: game.turnPhase,
    sideTaken: isPlayer && cur() === p ? game.sideTaken : null,
    sideLocked: !!game.sideUndone,
    prevId: isPlayer && n ? game.players[prevIndex(meIdx)].id : null,
    pileCount: game.pile.length,
    indicator: game.indicator,
    okey: null,
    melds: game.melds,
    log: game.log.slice(-25),
    chat: game.chat,
    result: game.result,
    history: game.history,
    rules: { OPEN_MIN, PAIR_MIN },
    openReq: game.phase === 'lobby' ? null : openReq(),
    failed: game.failed || null
  };
}

function broadcast() {
  for (const p of members()) {
    const set = streams.get(p.token);
    if (!set) continue;
    const data = `data: ${JSON.stringify(view(p))}\n\n`;
    for (const res of set) res.write(data);
  }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', c => { chunks.push(c); size += c.length; if (size > 1e5) req.destroy(); });
    req.on('end', () => {
      try {
        const b = Buffer.concat(chunks).toString('utf8');
        resolve(b ? JSON.parse(b) : {});
      } catch (e) { reject(e); }
    });
  });
}

function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (req.method === 'POST' && url.pathname === '/api/join') {
      const { name } = await readBody(req);
      const nm = String(name || '').trim().slice(0, 16);
      if (!nm) return json(res, 400, { error: 'İsim gerekli.' });
      const low = s => s.toLocaleLowerCase('tr');
      const existing = members().find(x => low(x.name) === low(nm));
      let m = existing;
      if (existing) {
        if (existing.left) return json(res, 400, { error: 'Bu oyuncu oyundan ayrıldı, bu oyuna tekrar bağlanamaz.' });
        if (isOnline(existing)) return json(res, 400, { error: 'Bu isim şu an masada kullanılıyor.' });
      } else {
        m = newMember(nm);
        if (game.phase === 'lobby' && game.players.length < 4) game.players.push(m);
        else if (game.spectators.length < 12) game.spectators.push(m);
        else return json(res, 400, { error: 'Masa ve izleyici yerleri dolu.' });
      }
      if (isLocalReq(req) && !members().some(x => x.id === game.hostId)) game.hostId = m.id;
      broadcast();
      return json(res, 200, { token: m.token, spectator: game.spectators.includes(m) });
    }
    if (req.method === 'POST' && url.pathname === '/api/action') {
      const body = await readBody(req);
      const p = byToken(body.token);
      if (!p) return json(res, 401, { error: 'Oturum bulunamadı.' });
      const fn = actions[body.type];
      if (!fn) return json(res, 400, { error: 'Bilinmeyen işlem.' });
      try {
        fn(p, body);
      } catch (e) {
        return json(res, 400, { error: e.message });
      }
      armTimer();
      broadcast();
      return json(res, 200, { ok: true });
    }
    if (url.pathname === '/api/check') {
      return json(res, byToken(url.searchParams.get('token')) ? 200 : 401, {});
    }
    if (url.pathname === '/events') {
      const p = byToken(url.searchParams.get('token'));
      if (!p) { res.writeHead(401); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      if (!streams.has(p.token)) streams.set(p.token, new Set());
      streams.get(p.token).add(res);
      broadcast();
      const hb = setInterval(() => res.write(': hb\n\n'), 20000);
      req.on('close', () => {
        clearInterval(hb);
        const s = streams.get(p.token);
        if (s) s.delete(res);
        broadcast();
      });
      return;
    }
    const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    const fp = path.join(__dirname, 'public', path.normalize(file).replace(/^(\.\.[\\/])+/, ''));
    if (!fp.startsWith(path.join(__dirname, 'public')) || !fs.existsSync(fp)) { res.writeHead(404); return res.end('Yok'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(fp).pipe(res);
  } catch (e) {
    json(res, 500, { error: 'Sunucu hatası' });
  }
});


server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n  101 Okey sunucusu çalışıyor (port ${PORT})\n`);
  console.log(`  Sen:          http://localhost:${PORT}`);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal) console.log(`  Arkadaşların: http://${a.address}:${PORT}`);
    }
  }
  console.log('');
});

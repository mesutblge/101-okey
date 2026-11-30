(() => {
  const ROW = 16, SLOTS = 32;
  const app = document.getElementById('app');
  let token = localStorage.getItem('okey101_token');
  let S = null, es = null, loadedVersion = null;
  let rack = new Array(SLOTS).fill(null), rackRound = null;
  let suppressClick = false, pendingSlot = null;
  let drag = null, pendingRender = false, resultHiddenRound = null, clockOffset = 0;

  function timerHTML() {
    return S && S.phase === 'playing' && S.turnDeadline ? '<div class="timer" data-timer><div class="tbar"></div><span></span></div>' : '';
  }

  function tickTimers() {
    if (S && S.nextRoundAt) {
      const n = Math.max(0, Math.ceil((S.nextRoundAt - (Date.now() + clockOffset)) / 1000));
      document.querySelectorAll('[data-next]').forEach(el => { el.textContent = n; });
    }
    if (!S || !S.turnDeadline) return;
    const total = S.turnTotal || (S.settings.turnSeconds || 30) * 1000;
    const left = Math.max(0, S.turnDeadline - (Date.now() + clockOffset));
    const sec = Math.ceil(left / 1000);
    document.querySelectorAll('[data-timer]').forEach(el => {
      el.querySelector('.tbar').style.width = (left / total * 100) + '%';
      el.querySelector('span').textContent = sec + ' sn';
      el.classList.toggle('low', sec <= 10);
    });
  }
  setInterval(tickTimers, 200);

  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function toast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast.t);
    toast.t = setTimeout(() => el.classList.remove('show'), 3500);
  }

  async function post(url, body) {
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      return await r.json();
    } catch (e) {
      return { error: 'Sunucuya ulaşılamadı.' };
    }
  }

  async function act(type, extra = {}) {
    const r = await post('/api/action', { token, type, ...extra });
    if (r.error) toast(r.error);
    return r;
  }

  function connect() {
    if (es) es.close();
    es = new EventSource('/events?token=' + encodeURIComponent(token));
    es.onmessage = e => {
      S = JSON.parse(e.data);
      if (S.version) {
        if (!loadedVersion) loadedVersion = S.version;
        else if (S.version !== loadedVersion) { unloading = true; location.reload(); return; }
      }
      clockOffset = S.now - Date.now();
      syncRack();
      if (drag) pendingRender = true; else render();
    };
    es.onerror = () => {
      if (!es || es.readyState !== 2 || unloading) return;
      es = null;
      setTimeout(checkSession, 1500);
    };
  }

  let unloading = false;
  window.addEventListener('pagehide', () => { unloading = true; });

  async function checkSession() {
    if (!token || unloading) return;
    try {
      const r = await fetch('/api/check?token=' + encodeURIComponent(token));
      if (r.status === 401) {
        token = null; S = null;
        localStorage.removeItem('okey101_token');
        toast('Oturum bulunamadı, tekrar giriş yap.');
        return render();
      }
      connect();
    } catch (e) {
      setTimeout(checkSession, 3000);
    }
  }

  async function join() {
    const name = document.getElementById('name').value.trim();
    if (!name) return;
    const r = await post('/api/join', { name });
    if (r.error) return toast(r.error);
    token = r.token;
    localStorage.setItem('okey101_token', token);
    localStorage.setItem('okey101_name', name);
    rackRound = null;
    connect();
  }

  function OK() { return S && S.indicator ? Okey.okeyOf(S.indicator) : null; }
  function REQ() { return (S && S.openReq) || { run: S.rules.OPEN_MIN, pairs: S.rules.PAIR_MIN }; }
  function isPhone() { return window.matchMedia('(max-height: 520px) and (orientation: landscape)').matches; }
  function help() { return !!(S && S.settings && S.settings.help); }
  function isWild(t) { return Okey.isWild(t, OK()); }
  function key(t) { return t.fake ? { color: OK().color, num: OK().num } : t; }
  function handTile(id) { return S.me.hand.find(t => t.id === id); }

  function tileHTML(t, o = {}) {
    if (!t) return '<div class="tile empty"></div>';
    const cls = ['tile'];
    if (o.small) cls.push('small');
    let inner;
    if (t.fake) { cls.push('fake'); inner = '✿'; }
    else { cls.push('c' + t.color); inner = t.num; }
    const wild = help() && OK() && !t.fake && isWild(t);
    if (wild) cls.push('wild');
    if (o.side) cls.push('side');
    if (o.selected) cls.push('selected');
    if (o.islek) cls.push('islek');
    if (flying.has(t.id)) cls.push('flying');
    const attrs = o.drag ? ` data-drag="rack" data-tile="${t.id}"` : (o.small ? ` data-tid="${t.id}"` : '');
    const mark = o.islek ? '<span class="islek-mark" title="İşlenebilir">+</span>' : '';
    if (o.flipped) return `<div class="${cls.join(' ')} flipped"${attrs}>${mark}</div>`;
    return `<div class="${cls.join(' ')}"${attrs}>${inner}${wild ? '<span class="star">★</span>' : ''}${o.rep ? `<span class="rep">=${o.rep === 14 ? 1 : o.rep}</span>` : ''}${mark}</div>`;
  }

  let flipped = new Set();

  function toggleFlip(id) {
    const t = handTile(id);
    if (!flipped.has(id) && (!t || !isWild(t))) return false;
    if (flipped.has(id)) flipped.delete(id); else flipped.add(id);
    saveRack();
    render();
    return true;
  }

  function rackKey() { return 'okey101_rack_' + token; }
  function saveRack() {
    try { localStorage.setItem(rackKey(), JSON.stringify({ round: rackRound, rack, flipped: [...flipped] })); } catch (e) {}
  }
  function loadRack() {
    try {
      const o = JSON.parse(localStorage.getItem(rackKey()));
      if (o && Array.isArray(o.rack) && o.rack.length === SLOTS) {
        rack = o.rack;
        rackRound = o.round;
        flipped = new Set(o.flipped || []);
      }
    } catch (e) {}
  }

  function syncRack() {
    if (!S || S.phase === 'lobby' || !OK() || S.me.spectator) return;
    if (rackRound === null) loadRack();
    if (rackRound !== S.roundId) {
      rackRound = S.roundId;
      flipped = new Set(help() ? S.me.hand.filter(isWild).map(t => t.id) : []);
      if (help()) arrange('run');
      else {
        rack = new Array(SLOTS).fill(null);
        S.me.hand.forEach((t, i) => { rack[i] = t.id; });
        saveRack();
      }
      return;
    }
    const ids = new Set(S.me.hand.map(t => t.id));
    for (let i = 0; i < SLOTS; i++) if (rack[i] !== null && !ids.has(rack[i])) rack[i] = null;
    for (const id of [...flipped]) if (!ids.has(id) || !isWild(handTile(id))) flipped.delete(id);
    if (selectedTile !== null && !ids.has(selectedTile)) selectedTile = null;
    const placed = new Set(rack.filter(x => x !== null));
    for (const t of S.me.hand) {
      if (placed.has(t.id)) continue;
      let i = rack.lastIndexOf(null);
      if (pendingSlot !== null) {
        const near = [];
        for (let k = 0; k < SLOTS; k++) if (rack[k] === null) near.push(k);
        near.sort((a, b) => Math.abs(a - pendingSlot) - Math.abs(b - pendingSlot));
        if (near.length) i = near[0];
        pendingSlot = null;
      }
      if (i >= 0) rack[i] = t.id;
      if (help() && isWild(t)) flipped.add(t.id);
    }
    saveRack();
  }

  function arrange(mode) {
    if (!S || !OK()) return;
    const hand = [...S.me.hand];
    let wilds = hand.filter(isWild);
    let rest = hand.filter(t => !isWild(t));
    let groups = [], loose = [];
    if (mode === 'run') {
      groups = Okey.bestMelds(hand, OK()).map(g => g.tiles);
      const used = new Set(groups.flat().map(t => t.id));
      wilds = wilds.filter(t => !used.has(t.id));
      loose = rest.filter(t => !used.has(t.id));
      loose.sort((a, b) => key(a).color - key(b).color || key(a).num - key(b).num);
    } else {
      const m = new Map();
      for (const t of rest) {
        const k = key(t).color + '-' + key(t).num;
        if (!m.has(k)) m.set(k, []);
        m.get(k).push(t);
      }
      for (const [, ts] of m) {
        if (ts.length >= 2) groups.push(ts.slice(0, 2));
        loose.push(...ts.slice(2));
        if (ts.length === 1) loose.push(ts[0]);
      }
      groups.sort((a, b) => key(a[0]).color - key(b[0]).color || key(a[0]).num - key(b[0]).num);
      loose.sort((a, b) => key(a).color - key(b).color || key(a).num - key(b).num);
    }
    rack = new Array(SLOTS).fill(null);
    let pos = 0;
    const place = (g, gap) => {
      const rowEnd = Math.floor(pos / ROW) * ROW + ROW;
      if (pos + g.length > rowEnd && pos % ROW !== 0 && g.length <= ROW) pos = rowEnd;
      for (const t of g) { if (pos >= SLOTS) return; rack[pos++] = t.id; }
      if (gap) pos++;
    };
    groups.forEach(g => place(g, true));
    loose.forEach((t, i) => {
      const next = loose[i + 1];
      if (pos < SLOTS) rack[pos++] = t.id;
      if (next && key(next).color !== key(t).color && pos % ROW !== 0) pos++;
    });
    if (loose.length) pos++;
    wilds.forEach(t => { if (pos < SLOTS) rack[pos++] = t.id; });
    const placed = new Set(rack.filter(x => x !== null));
    for (const t of hand) {
      if (placed.has(t.id)) continue;
      const i = rack.indexOf(null);
      if (i >= 0) rack[i] = t.id;
    }
    saveRack();
  }

  function rackGroups() {
    const gs = [];
    for (let r = 0; r < SLOTS / ROW; r++) {
      let g = [];
      for (let c = 0; c < ROW; c++) {
        const id = rack[r * ROW + c];
        const t = id !== null && handTile(id);
        if (t) g.push(t);
        else { if (g.length) gs.push(g); g = []; }
      }
      if (g.length) gs.push(g);
    }
    return gs;
  }

  function openInfo() {
    const melds = [], pairs = [];
    let total = 0;
    for (const g of rackGroups()) {
      if (g.length === 2) { if (Okey.solveMeld(g, OK(), 'pair')) pairs.push(g); }
      else if (g.length >= 3) {
        const s = Okey.solveMeld(g, OK());
        if (s) { melds.push(g); total += s.value; }
      }
    }
    return { melds, pairs, total };
  }

  function render() {
    document.body.classList.toggle('in-game', !!(token && S && S.phase !== 'lobby'));
    if (!token) return renderJoin();
    if (!S) { app.innerHTML = '<div class="card">Bağlanıyor…</div>'; return; }
    if (S.phase === 'lobby') renderLobby(); else { renderGame(); tickTimers(); }
    notifyTurn();
  }

  function renderJoin() {
    app.innerHTML = `<div class="card join"><h1>101 Okey</h1>
      <input id="name" maxlength="16" placeholder="Adın" autocomplete="off">
      <button class="primary" data-act="join">Masaya otur</button>
      <p class="hint">Oyun başladıysa aynı isimle girersen yerine geri dönersin. Masa doluysa ya da oyun sürüyorsa izleyici olarak girersin.</p></div>`;
    const i = document.getElementById('name');
    i.value = localStorage.getItem('okey101_name') || '';
    i.focus();
    i.onkeydown = e => { if (e.key === 'Enter') join(); };
  }

  function settingsHTML(host) {
    const s = S.settings;
    const sel = (k, opts) => `<select data-setting="${k}" ${host ? '' : 'disabled'}>${opts.map(([v, l]) =>
      `<option value="${v}" ${String(s[k]) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
    return `<div class="settings">
      <label>Yardım ${sel('help', [[true, 'Yardımlı'], [false, 'Yardımsız']])}</label>
      <label>El sayısı ${sel('rounds', [[0, 'Sınırsız'], [1, '1'], [3, '3'], [5, '5'], [7, '7'], [9, '9'], [11, '11']])}</label>
      <label>Oyun ${sel('teams', [[false, 'Tek'], [true, 'Eşli']])}</label>
      <label>Katlama ${sel('doubling', [[true, 'Katlamalı'], [false, 'Katlamasız']])}</label>
      <label>Süre ${sel('turnSeconds', [[0, 'Süresiz'], [15, '15 sn'], [30, '30 sn'], [45, '45 sn'], [60, '60 sn']])}</label>
    </div>`;
  }

  function teamName(t) { return t === 0 ? 'A takımı' : 'B takımı'; }

  function renderLobby() {
    const host = S.hostId === S.me.id;
    const teams = S.settings.teams;
    const full = S.players.length >= 4;
    const hostM = [...S.players, ...S.spectators].find(x => x.id === S.hostId);
    const tags = p => `${p.bot ? ' <span class="badge bot">BOT</span>' : ''}${p.id === S.hostId ? ' <span class="badge">masa sahibi</span>' : ''}${p.id === S.me.id ? ' <small>(sen)</small>' : ''}`;
    const kickBtn = p => p.id !== S.hostId ? `<button data-act="kick" data-id="${p.id}">Çıkar</button>` : '';
    app.innerHTML = `<div class="card lobby"><h1>101 Okey · Lobi</h1>
      <p class="hint">Arkadaşların sunucu penceresinde yazan <b>http://IP:${esc(location.port || '80')}</b> adresine girsin.</p>
      <p class="hostline">${hostM ? `Masa sahibi: <b>${esc(hostM.name)}</b>` : '<span class="pen">Masa sahibi henüz gelmedi. Sunucuyu açan bilgisayardan girilince yetki ona geçer.</span>'}</p>
      <h3>Masa ayarları${host ? '' : ' <small>(sadece masa sahibi değiştirir)</small>'}</h3>
      ${settingsHTML(host)}
      ${teams ? '<p class="hint">Eşli: listede 1-3 ve 2-4 eş olur, karşılıklı oturur. 4 kişi gerekir.</p>' : ''}
      <h3>Oyuncular <small>${S.players.length}/4</small></h3>
      <ol class="plist">${S.players.map((p, i) => `<li><span class="dot ${p.connected ? 'on' : ''}"></span>${esc(p.name)}
        ${teams ? `<span class="badge">${teamName(i % 2)}</span>` : ''}${tags(p)}
        ${host ? `<span class="row-btns"><button data-act="up" data-i="${i}" ${i === 0 ? 'disabled' : ''}>▲</button>
          ${p.bot ? '' : `<button data-act="toSpectator" data-id="${p.id}">İzleyici yap</button>`}${kickBtn(p)}</span>` : ''}</li>`).join('')}</ol>
      ${host && S.players.length < 4 ? '<button data-act="addBot">+ Bot ekle</button> <span class="hint">Eksik kalırsanız masayı botla tamamlayabilirsin, botlar sırası gelince kendiliğinden oynar.</span>' : ''}
      <p class="hint">Oturma sırası listedeki sıradır. Oyun sağa doğru döner, taşı soldakinden alırsın.</p>
      <h3>İzleyiciler <small>${S.spectators.length}</small></h3>
      ${S.spectators.length ? `<ul class="plist">${S.spectators.map(p => `<li><span class="dot ${p.connected ? 'on' : ''}"></span>${esc(p.name)}${tags(p)}
        ${host ? `<span class="row-btns"><button data-act="toPlayer" data-id="${p.id}" ${full ? 'disabled' : ''}>Masaya al</button>${kickBtn(p)}</span>` : ''}</li>`).join('')}</ul>`
        : '<p class="hint">İzleyici yok. Masa doluyken ya da oyun sürerken gelenler izleyici olur.</p>'}
      ${S.me.spectator ? `<p><button data-act="sit" ${full ? 'disabled' : ''}>Masaya otur</button>
        ${full ? ' <span class="hint">Masa dolu, yer açılınca oturabilirsin.</span>' : ''}</p>` : ''}
      ${host ? `<button class="primary" data-act="start" ${S.players.length < 2 ? 'disabled' : ''}>Oyunu başlat</button>` : '<p>Masa sahibinin başlatması bekleniyor…</p>'}
      <button class="link" data-act="leave">Çıkış</button></div>`;
  }

  function penHTML(v) {
    if (!v) return '';
    return v > 0 ? ` · <span class="pen">ceza ${v}</span>` : ` · <span class="bonus">prim ${-v}</span>`;
  }

  function avatarHTML(p, cls = '') {
    const ch = esc((p.name || '?').trim().charAt(0).toLocaleUpperCase('tr'));
    return `<div class="avatar ${p.connected === false ? 'off' : ''} ${cls}">${ch}</div>`;
  }

  function handInfoHTML(info) {
    const me = S.me;
    if (me.spectator || S.phase !== 'playing') return '';
    const val = t => isWild(t) ? 100 : t.fake ? OK().num : t.num;
    const sum = ts => ts.reduce((s, t) => s + val(t), 0);
    const rest = used => { const ids = new Set(used.map(t => t.id)); return me.hand.filter(t => !ids.has(t.id)); };
    const x2 = v => ` <span class="x2">×2 = ${v * 2}</span>`;
    const parts = [];
    if (!me.opened) {
      if (!me.soz) {
        const left = sum(rest(info.melds.flat()));
        parts.push(`Per: <b>${info.total}</b>${info.total >= REQ().run ? ` · açınca elde kalan <b>${left}</b>` : ''}`);
      }
      const leftP = sum(rest(info.pairs.flat()));
      parts.push(`Çift: <b>${info.pairs.length}</b>${info.pairs.length >= REQ().pairs ? ` · elde kalan <b>${leftP}</b>${x2(leftP)}` : ''}`);
    } else {
      const rem = sum(me.hand);
      parts.push(`Elde kalan: <b>${rem}</b>${me.openedPairs ? x2(rem) : ''}`);
    }
    return `<div class="handinfo">${parts.map(x => `<span>${x}</span>`).join('')}</div>`;
  }

  function stateBadge(p, mine) {
    if (p.left) return '<span class="badge left">Ayrıldı</span>';
    if (p.bot) return '<span class="badge bot">BOT</span>';
    if (p.opened) return `<span class="badge">${p.openedPairs ? (mine ? 'Çift açtın' : 'Çift açtı') : (mine ? 'Açtın' : 'Açtı')}</span>`;
    if (p.soz) return `<span class="badge soz">${mine ? 'Söz verdin' : 'Söz verdi'}</span>`;
    return `<span class="muted">${mine ? 'Açmadın' : 'Açmadı'}</span>`;
  }

  function seatHTML(p, where, myTurn) {
    const active = S.phase === 'playing' && S.turnId === p.id;
    const takeable = S.phase === 'playing' && myTurn && S.turnPhase === 'draw' && p.id === S.prevId && p.discardTop && !S.sideLocked;
    const meP = S.players.find(x => x.id === S.me.id);
    const partner = !!meP && p.id !== meP.id && p.team !== null && p.team === meP.team;
    return `<div class="seat ${where} ${active ? 'turn' : ''}">
      ${active ? '<div class="turnchip">SIRADA</div>' : ''}
      ${bubbleHTML(p.id)}
      <div class="seathead">${avatarHTML(p)}
        <div class="pmeta"><div class="pname">${esc(p.name)}${partner ? ' <small>(eşin)</small>' : ''}</div>
          <div class="pinfo">${stateBadge(p)}</div>
          <div class="pinfo">Toplam <b>${p.total}</b>${penHTML(p.penalty)}</div></div></div>
      ${active ? timerHTML() : ''}
      <div class="discard ${takeable ? 'takeable' : ''}" ${takeable ? 'data-act="takeSide" data-drag="side" title="Yandan al (tıkla ya da ıstakaya sürükle)"' : ''}>
        <div class="dtile">${tileHTML(p.discardTop)}</div><small>${p.discardCount ? p.discardCount + ' atılan' : 'atılan yok'}</small>
        ${takeable ? '<span class="take-hint">AL</span>' : ''}</div></div>`;
  }

  function bannerHTML(myTurn, curP, pos) {
    if (S.phase !== 'playing') return '<div class="turnbanner idle">El bitti</div>';
    if (myTurn) {
      const what = S.turnPhase === 'draw' ? 'Ortadan çek ya da soldakinden al' : 'Açabilir, işleyebilir, sonra taşını at';
      return `<div class="turnbanner mine"><span class="arrow">▼</span><div class="bt"><b>SIRA SENDE</b><small>${what}</small></div>${timerHTML()}</div>`;
    }
    const arrows = { top: '▲', left: '◀', right: '▶', bottomseat: '▼' };
    const arrow = arrows[pos[curP.rel]] || '▶';
    const what = S.turnPhase === 'draw' ? 'taş çekiyor' : 'oynuyor';
    return `<div class="turnbanner"><span class="arrow">${arrow}</span><div class="bt">Sıra: <b>${esc(curP.name)}</b><small>${what}</small></div>${timerHTML()}</div>`;
  }

  let wasMyTurn = false;
  function notifyTurn() {
    const mine = !!(S && S.phase === 'playing' && S.turnId === S.me.id);
    document.title = mine ? '● SIRA SENDE · 101 Okey' : '101 Okey';
    if (mine && !wasMyTurn) beep();
    wasMyTurn = mine;
  }

  let audioCtx = null;
  function beep() {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      [[660, 0], [880, 0.13]].forEach(([f, t]) => {
        const o = audioCtx.createOscillator(), g = audioCtx.createGain();
        o.frequency.value = f;
        o.type = 'sine';
        g.gain.setValueAtTime(0.0001, audioCtx.currentTime + t);
        g.gain.exponentialRampToValueAtTime(0.18, audioCtx.currentTime + t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + t + 0.12);
        o.connect(g).connect(audioCtx.destination);
        o.start(audioCtx.currentTime + t);
        o.stop(audioCtx.currentTime + t + 0.13);
      });
    } catch (e) {}
  }

  let selectedTile = null;

  function canIsle() {
    return !!(S && S.phase === 'playing' && S.turnId === S.me.id && S.turnPhase === 'play' && S.me.opened);
  }

  function meldFits(meld, tileId) {
    const t = handTile(tileId);
    if (!t) return false;
    const o = Okey.addOptions(meld, t, OK());
    return o.add || !!o.swap;
  }

  function meldCls(meld, tileId) {
    if (tileId === null || tileId === undefined || !canIsle() || !help()) return '';
    return meldFits(meld, tileId) ? 'can-drop' : 'no-drop';
  }

  function markMelds(tileId) {
    document.querySelectorAll('.meld[data-meld]').forEach(el => {
      const m = S.melds.find(x => x.id === +el.dataset.meld);
      el.classList.remove('can-drop', 'no-drop', 'target');
      const c = m && meldCls(m, tileId);
      if (c) el.classList.add(c);
    });
  }

  function meldsHTML() {
    const html = S.players.map(p => {
      const ms = S.melds.filter(m => m.owner === p.id);
      if (!ms.length) return '';
      return `<div class="mgroup"><div class="mowner">${esc(p.name)}${p.openedPairs ? ' · çift' : ''}</div><div class="mlist">${ms.map(m =>
        `<div class="meld ${meldCls(m, selectedTile)}" data-drop="meld" data-meld="${m.id}">${Okey.orderedMeld(m, OK()).map(x =>
          tileHTML(x.tile, { small: true, rep: help() && isWild(x.tile) ? x.pos : null })).join('')}</div>`).join('')}</div></div>`;
    }).join('');
    const hint = help() && canIsle() && S.melds.some(m => m.type !== 'pair')
      ? '<div class="isle-hint">İşlemek için taşını bir pere sürükle ya da taşa tıkla, sonra pere tıkla · uygun perler yeşil yanar</div>' : '';
    const fp = S.failed && S.players.find(p => p.id === S.failed.owner);
    const failed = fp ? `<div class="mgroup failed"><div class="mowner">${esc(fp.name)} · açamadı</div><div class="mlist">${S.failed.groups.map(g =>
      `<div class="meld">${g.map(t => tileHTML(t, { small: true })).join('')}</div>`).join('')}</div></div>` : '';
    return hint + failed + (html || (failed ? '' : '<div class="empty-melds">Henüz kimse açmadı</div>'));
  }

  function statusHTML(myTurn, curName) {
    if (S.phase !== 'playing') return 'El bitti';
    if (!myTurn) return `<span class="muted">Sıra: ${esc(curName)}</span>`;
    const soz = S.me.soz && !S.me.opened;
    if (S.turnPhase === 'draw') return `Sıra sende<small>Ortadan taş çek ya da soldakinin attığı taşı al${soz ? ' (söz verdin, yandan aldığını tutabilirsin)' : ''}</small>`;
    let sub = 'Taşını "Taş at" alanına sürükle (ya da çift tıkla)';
    if (soz) sub = 'Söz verdin: çift açacaksın. Yandan aldıkların (turuncu) ile açınca taşı atana ×20 ceza yazar';
    if (S.sideTaken) sub = S.me.opened
      ? 'Yandan aldığın taşı (turuncu) bu tur kullanmalısın: işle ya da per/çift indir. Açık olduğun için ceza yok'
      : 'Yandan aldığın taşı (turuncu) kullanmalısın. Onunla açarsan taşı atana seri ×10, çift ×20 ceza yazılır';
    return `Sıra sende<small>${sub}</small>`;
  }

  function renderGame() {
    const me = S.me, n = S.players.length;
    const myTurn = S.turnId === me.id;
    const playing = S.phase === 'playing';
    const canPlay = playing && myTurn && S.turnPhase === 'play';
    const canDraw = playing && myTurn && S.turnPhase === 'draw';
    const host = S.hostId === me.id;
    const spect = !!me.spectator;
    const pos = n === 2 ? { 1: 'top' } : n === 3 ? { 1: 'right', 2: 'left' } : { 1: 'right', 2: 'top', 3: 'left' };
    if (spect) pos[0] = 'bottomseat';
    const myP = S.players.find(p => p.id === me.id) || { total: 0, penalty: 0 };
    const curP = S.players.find(p => p.id === S.turnId);
    const info = openInfo();

    const h = help();
    const cnt = v => ` (${v})`;
    const ok = cond => canPlay && cond ? '' : 'disabled';
    let openBtns = '';
    if (!me.opened) {
      const req = REQ();
      const kat = !!S.settings.doubling;
      const failedMine = !!(S.failed && S.failed.owner === me.id);
      const okOpen = cond => canPlay && !failedMine && (kat || cond) ? '' : 'disabled';
      openBtns = (me.soz ? '' : `<button class="primary" data-act="open" ${okOpen(info.total >= req.run)}>Aç (${info.total}/${req.run})</button>`)
        + `<button class="primary" data-act="openPairs" ${okOpen(info.pairs.length >= req.pairs)}>Çift aç (${info.pairs.length}/${req.pairs})</button>`;
      if (failedMine && canPlay) openBtns = '<button class="warn" data-act="takeBack">Geri topla</button>' + openBtns;
      if (!me.soz && playing && myTurn) openBtns += '<button data-act="soz">Söz ver<span class="long"> (çifte gidiyorum)</span></button>';
    } else if (me.openedPairs) {
      openBtns = `<button class="primary" data-act="openPairs" ${ok(info.pairs.length)}>Çift indir${cnt(info.pairs.length)}</button>`;
    } else {
      openBtns = `<button class="primary" data-act="open" ${ok(info.melds.length)}>Per indir${cnt(info.melds.length)}</button>`
        + (S.players.some(p => p.openedPairs) ? `<button class="primary" data-act="openPairs" ${ok(info.pairs.length)}>Çift indir${cnt(info.pairs.length)}</button>` : '');
    }
    const sideBtn = canPlay && S.sideTaken && !me.openedThisTurn && handTile(S.sideTaken)
      ? '<button class="warn" data-act="undoSide">Yandan alınanı geri bırak</button>' : '';
    const isleN = h && canPlay && me.opened ? isleCandidates().length : 0;
    const isleBtn = isleN || (isling && canPlay)
      ? `<button class="primary isle" data-act="isleAll" ${isling ? 'disabled' : ''}>${isling ? 'İşleniyor…' : 'İşle (' + isleN + ')'}</button>` : '';
    const arrangeBtns = h ? '<button data-act="arrangeRun">Seri diz</button><button data-act="arrangePair">Çift diz</button>' : '';
    const kept = new Set(me.sideKept || []);
    const isleks = new Set(h && playing
      ? me.hand.filter(t => !isWild(t) && S.melds.some(m => { const o = Okey.addOptions(m, t, OK()); return o.add || !!o.swap; })).map(t => t.id)
      : []);

    const slotHTML = (id, i) => {
      const t = id !== null ? handTile(id) : null;
      return `<div class="slot" data-drop="slot" data-slot="${i}">${t ? tileHTML(t, { drag: true, side: t.id === S.sideTaken || kept.has(t.id), flipped: flipped.has(t.id), selected: t.id === selectedTile, islek: isleks.has(t.id) }) : ''}</div>`;
    };
    const rackHTML = `<div class="rackrow">${rack.slice(0, ROW).map((id, i) => slotHTML(id, i)).join('')}</div>
      <div class="rackrow">${rack.slice(ROW).map((id, i) => slotHTML(id, i + ROW)).join('')}</div>`;

    const teams = S.players.some(p => p.team !== null);
    const teamTotals = teams ? [0, 1].map(k => ({
      k, names: S.players.filter(p => p.team === k).map(p => p.name).join(' & '),
      total: S.players.filter(p => p.team === k).reduce((s, p) => s + p.total, 0)
    })) : [];

    const showResult = S.phase === 'roundEnd' && S.result && resultHiddenRound !== S.roundId;
    const chat = S.chat || [];
    const lastChatId = chat.length ? chat[chat.length - 1].id : 0;
    const chatVisible = panel === 'chat' && (!isPhone() || document.body.classList.contains('side-open'));
    if (chatSeenId === null || lastChatId < chatSeenId || chatVisible) chatSeenId = lastChatId;
    const unread = chat.filter(m => m.id > chatSeenId && m.from !== me.id).length;
    const prevIn = document.getElementById('chatin');
    const keepIn = prevIn ? { v: prevIn.value, f: document.activeElement === prevIn, s: prevIn.selectionStart, e: prevIn.selectionEnd } : null;
    const prevLog = document.getElementById('chatlog');
    const stick = !prevLog || prevLog.scrollHeight - prevLog.scrollTop - prevLog.clientHeight < 40;
    const prevScroll = prevLog ? prevLog.scrollTop : 0;

    app.innerHTML = `<div id="game">
      <button class="sidebtn" data-act="toggleSide" aria-label="Menü">☰${unread ? `<span class="unread">${unread}</span>` : ''}</button>
      <div class="side-backdrop" data-act="toggleSide"></div>
      <div class="table">
      ${S.players.filter(p => p.rel !== 0).map(p => seatHTML(p, pos[p.rel], myTurn)).join('')}
      <div class="center">
        ${bannerHTML(myTurn, curP, pos)}
        <div class="centerbar">
          <div class="pile ${canDraw ? 'can' : ''}" ${canDraw ? 'data-act="draw" data-drag="pile" title="Taş çek (tıkla ya da ıstakaya sürükle)"' : ''}>
            <div class="stack"><div class="tile back"></div></div><span class="lbl">${S.pileCount} taş</span>${canDraw ? '<span class="take-hint">ÇEK</span>' : ''}</div>
          <div class="ind"><div class="stand">${tileHTML(S.indicator)}</div><span class="lbl">Gösterge</span></div>
          <div class="roundinfo"><b>${S.round}${S.settings.rounds ? ' / ' + S.settings.rounds : ''}. el</b>
            <small>${h ? 'Yardımlı' : 'Yardımsız'} · ${teams ? 'Eşli' : 'Tek'} · ${S.settings.doubling ? 'Katlamalı' : 'Katlamasız'}</small></div>
        </div>
        <div class="melds" data-drop="table">${meldsHTML()}</div>
      </div>
      </div>
      ${spect ? `<div class="bottom"><div class="spectbar">
        <div class="spectnote"><span class="eye">◉</span><div><b>İzleyici modu</b><small>Masayı canlı izliyorsun, kimsenin ıstakasını göremezsin.</small></div></div>
        ${S.players.filter(p => p.rel === 0).map(p => seatHTML(p, 'bottomseat', false)).join('')}
      </div></div>` : `<div class="bottom">
        <div class="mybar ${myTurn && playing ? 'turn' : ''}">
          ${avatarHTML(me, myTurn && playing ? 'glow' : '')}
          <div class="mymeta">${bubbleHTML(me.id)}<div class="pname">${esc(me.name)} ${myTurn && playing ? '<span class="turnchip inline">SIRA SENDE</span>' : ''}</div>
            <div class="pinfo">${stateBadge(me, true)} · Toplam <b>${myP.total}</b>${penHTML(myP.penalty)}</div></div>
          <div class="status">${statusHTML(myTurn, curP ? curP.name : '')}${myTurn ? timerHTML() : ''}</div>
          ${handInfoHTML(info)}
          <div class="btns">${openBtns}${isleBtn}${sideBtn}${arrangeBtns}</div>
        </div>
        <div class="rackwrap ${myTurn && playing ? 'myturn' : ''}">
          <div class="rack">${rackHTML}</div>
          <div class="mydiscard ${canPlay ? 'can' : ''}" data-drop="discard">${myP.discardTop ? tileHTML(myP.discardTop) : ''}<span>TAŞ AT</span></div>
        </div>
      </div>`}
      <aside>
        <div class="phone-only phone-tools"><button data-act="fullscreen">⛶ Tam ekran</button><button data-act="radio">📻 Radyo</button></div>
        ${S.spectators.length ? `<div class="spectlist">İzleyiciler: ${S.spectators.map(x => esc(x.name)).join(', ')}</div>` : ''}
        <div class="paneltabs">
          <button class="ptab ${panel === 'scores' ? 'on' : ''}" data-act="panelScores"><span class="caret">${panel === 'scores' ? '▲' : '▼'}</span> Puanlar</button>
          <button class="ptab ${panel === 'chat' ? 'on' : ''}" data-act="panelChat">💬 Sohbet${unread ? `<span class="unread">${unread}</span>` : ''}</button>
        </div>
        ${panel === 'scores' ? `<div class="panelbody">
          <table class="scores"><tr><th>El</th>${S.players.map(p => `<th title="${esc(p.name)}">${esc(p.name)}</th>`).join('')}</tr>
          ${S.history.map(h => `<tr><td>${h.round}</td>${S.players.map(p => `<td>${h.scores[p.id] ?? ''}</td>`).join('')}</tr>`).join('')}
          <tr class="tot"><td>Top.</td>${S.players.map(p => `<td>${p.total}</td>`).join('')}</tr></table>
          ${teamTotals.map(t => `<div class="teamtot">${esc(t.names)}: <b>${t.total}</b></div>`).join('')}</div>` : ''}
        ${panel === 'chat' ? `<div class="panelbody chat">
          <div class="chatlog" id="chatlog">${chat.length ? chat.map(m => `<div class="cmsg ${m.from === me.id ? 'mine' : ''}"><b>${esc(m.name)}</b><span>${esc(m.text)}</span></div>`).join('') : '<div class="chatempty">Henüz mesaj yok. İlk sen yaz!</div>'}</div>
          <form class="chatform" data-chatform><input id="chatin" maxlength="200" placeholder="Mesaj yaz…" autocomplete="off"><button type="submit" class="primary">Gönder</button></form>
        </div>` : ''}
        <h3>Olaylar</h3>
        <div class="log">${S.log.slice().reverse().map(l => `<div>${esc(l.msg)}</div>`).join('')}</div>
        <details class="rules"><summary>Kurallar</summary>
          Açmak için ${S.rules.OPEN_MIN} puan ya da ${S.rules.PAIR_MIN} çift.${S.settings.doubling ? ' Katlamalı: her açış barajı yükseltir (120 ile açıldıysa sonraki en az 121, 5 çift açıldıysa sonraki en az 6 çift); barajın altında açmaya çalışan 100 ceza yer, taşlarını Geri topla ile alır.' : ''} Istakada boşlukla ayrılan her grup bir per sayılır. 1 sadece serinin başında olur (1-2-3), 12-13-1 geçersiz.
          İşlemek için taşı masadaki pere sürükle; açtığın turda da işleyebilirsin. Okey ve işlek taş atmak 101 ceza.
          Perdeki (aynı sayı) okeyi almak için eksik renklerin hepsini koymalısın: 11-11-okey'de önce bir 11 işlenir, ikinci 11 ile okey alınır.
          Taşı ters çevirmek için ıstakada basılı tut${help() ? ' (yardımlıda okey ters gelir)' : ''}.
          Biri senin attığın taşı yandan alıp onunla açarsa ceza SANA yazılır: seri ×10, çift ×20 (taşın değeri).
          Söz veren çifte gider, yandan aldığını açmadan tutabilir; çift açınca o taşları atanlara ×20 ceza yazılır. Söz verip el sonuna kadar açamazsan açmama cezasına ek +101 ceza yazılır.
          Bu ceza sadece ilk açışta yazılır; açtıktan sonra yandan alıp işlemek ya da per/çift indirmek cezasızdır.
          Masadaki per, seri ya da çiftteki okeyi, okeyin yerini tuttuğu gerçek taşı koyarak alabilirsin. Rakibin perindeki okeyi alırsan o rakibe 100 ceza yazılır (kendi ya da eşinin perinden alırsan ceza yok). Açış primi: 7 çift −100, 9 çift −200; 150 ve üstü −100, 180 ve üstü −200. Söz verenin attığı taşı yandan sadece çift açan ya da çifte gidecek olan alabilir.
          Bitiren −101. Açmayan 202, açan elindeki taşların toplamını yazar (elde kalan okey 100 sayılır).
          ${S.settings.doubling ? 'Katlamalı: okeyle, elden ya da çiftle bitirmek puanları ikiye katlar.' : 'Katlamasız: bitirme katlaması yok.'} Çift açanın elinde kalan her modda ×2 sayılır.
          ${teams ? 'Eşli: bitirenin eşi el puanı yazmaz, takım puanı toplanır.' : ''}</details>
        ${S.phase === 'roundEnd' ? '<button data-act="showResult">El sonucunu göster</button>' : ''}
        ${spect ? '<button class="link" data-act="leave">İzlemeyi bırak (çıkış)</button>' : '<button class="link danger" data-act="leave">Oyundan çık</button>'}
        ${host ? '<button class="link" data-act="reset">Oyunu sıfırla (lobiye dön)</button>' : ''}
      </aside>
    </div>
    ${showResult ? resultHTML(host) : ''}`;
    const newIn = document.getElementById('chatin');
    if (newIn && keepIn) {
      newIn.value = keepIn.v;
      if (keepIn.f) { newIn.focus(); try { newIn.setSelectionRange(keepIn.s, keepIn.e); } catch (e) {} }
    }
    const newLog = document.getElementById('chatlog');
    if (newLog) newLog.scrollTop = stick ? newLog.scrollHeight : prevScroll;
    scheduleBubbleRefresh();
  }

  let panel = null, chatSeenId = null, bubbleTimer = null;
  try { const v = localStorage.getItem('okey101_panel'); if (v === 'scores' || v === 'chat') panel = v; } catch (e) {}

  function setPanel(p) {
    panel = panel === p ? null : p;
    try { localStorage.setItem('okey101_panel', panel || ''); } catch (e) {}
    render();
    if (panel === 'chat') { const i = document.getElementById('chatin'); if (i) i.focus(); }
  }

  const BUBBLE_MS = 6000;
  function bubbleHTML(pid) {
    if (!S || !S.chat) return '';
    const now = Date.now() + clockOffset;
    for (let i = S.chat.length - 1; i >= 0; i--) {
      const m = S.chat[i];
      if (now - m.t > BUBBLE_MS) break;
      if (m.from === pid) return `<div class="bubble">${esc(m.text)}</div>`;
    }
    return '';
  }

  function scheduleBubbleRefresh() {
    clearTimeout(bubbleTimer);
    if (!S || !S.chat || !S.chat.length) return;
    const now = Date.now() + clockOffset;
    const live = S.chat.filter(m => now - m.t < BUBBLE_MS);
    if (!live.length) return;
    const wait = Math.min(...live.map(m => BUBBLE_MS - (now - m.t))) + 50;
    bubbleTimer = setTimeout(() => { if (drag) pendingRender = true; else render(); }, wait);
  }

  function resultHTML(host) {
    const r = S.result;
    const w = r.winnerId && S.players.find(p => p.id === r.winnerId);
    let final = '';
    if (S.finished) {
      const teams = S.players.some(p => p.team !== null);
      const list = teams
        ? [0, 1].map(k => ({ name: S.players.filter(p => p.team === k).map(p => p.name).join(' & '), total: S.players.filter(p => p.team === k).reduce((s, p) => s + p.total, 0) }))
        : S.players.map(p => ({ name: p.name, total: p.total }));
      list.sort((a, b) => a.total - b.total);
      final = `<div class="final"><h2>Oyun bitti! Kazanan: ${esc(list[0].name)}</h2>
        <ol>${list.map(x => `<li>${esc(x.name)}: <b>${x.total}</b></li>`).join('')}</ol></div>`;
    }
    return `<div class="overlay"><div class="card result">
      ${final}
      <h2>${w ? esc(w.name) + ' eli bitirdi!' : 'Ortada taş kalmadı'}${r.mult > 1 ? ` <span class="mult">(${esc((r.reasons || []).join(', '))} → x${r.mult})</span>` : ''}</h2>
      <table><tr><th>Oyuncu</th><th>Durum</th><th>Ceza</th><th>El</th><th>Toplam</th></tr>
      ${r.rows.map(x => `<tr><td><b>${esc(x.name)}</b><div class="handtiles">${x.hand.map(t => tileHTML(t, { small: true })).join('')}</div></td>
        <td>${esc(x.detail)}</td><td>${x.penalty}${x.penaltyNotes.map(nn => `<div class="pn">${esc(nn)}</div>`).join('')}</td>
        <td><b>${x.score}</b></td><td><b>${x.total}</b></td></tr>`).join('')}</table>
      ${S.nextRoundAt ? '<div class="nextround">Yeni el <b data-next>5</b> sn içinde başlıyor…</div>' : ''}
      <div class="btns">${host
        ? (S.finished ? '<button class="primary" data-act="newGame">Yeni oyun (lobiye dön)</button>' : '<button class="primary" data-act="start">Hemen başlat</button>')
        : `<span class="hint">${S.finished ? 'Masa sahibi yeni oyun açabilir.' : ''}</span>`}
        <button data-act="hideResult">Masayı gör</button></div></div></div>`;
  }

  function askModal(title, html, okLabel, onOk, danger) {
    let m = document.getElementById('gameModal');
    if (!m) {
      m = document.createElement('div');
      m.id = 'gameModal';
      document.body.appendChild(m);
    }
    m.className = 'overlay game-modal';
    m.innerHTML = `<div class="card modal-box"><h2>${esc(title)}</h2><p>${html}</p>
      <div class="btns"><button class="${danger ? 'warn' : 'primary'}" data-m="ok">${esc(okLabel)}</button><button data-m="no">Vazgeç</button></div></div>`;
    m.onclick = e => {
      const b = e.target.closest('[data-m]');
      if (e.target === m || (b && b.dataset.m === 'no')) return m.remove();
      if (b && b.dataset.m === 'ok') { m.remove(); onOk(); }
    };
  }
  document.addEventListener('keydown', e => {
    const m = document.getElementById('gameModal');
    if (e.key === 'Escape' && m) m.remove();
  });

  function goFullscreen() {
    const el = document.documentElement;
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    const lock = () => { try { const p = screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape'); if (p && p.catch) p.catch(() => {}); } catch (e) {} };
    if (document.fullscreenElement || document.webkitFullscreenElement) return lock();
    if (!req) return toast('Bu tarayıcı tam ekranı desteklemiyor, telefonu yan çevirmen yeterli.');
    try { const p = req.call(el); if (p && p.then) p.then(lock).catch(() => {}); else lock(); } catch (e) {}
  }
  document.addEventListener('click', e => { if (e.target.closest('#fsBtn')) goFullscreen(); });

  function doLeave(inGame) {
    if (es) { es.close(); es = null; }
    post('/api/action', { token, type: 'leave' });
    localStorage.removeItem('okey101_token');
    token = null; S = null; rackRound = null;
    render();
    if (inGame) toast('Oyundan ayrıldın.');
  }

  let isling = false;
  const flying = new Set();

  function isleCandidates(skip) {
    if (!S || !S.me.opened || S.me.spectator) return [];
    const info = openInfo();
    const pairOk = S.me.openedPairs || S.players.some(p => p.openedPairs);
    const keep = new Set([...info.melds.flat(), ...(pairOk ? info.pairs.flat() : [])].map(t => t.id));
    const out = [];
    for (const t of S.me.hand) {
      if (isWild(t) || keep.has(t.id) || (skip && skip.has(t.id))) continue;
      const fits = S.melds.map(m => ({ m, o: Okey.addOptions(m, t, OK()) })).filter(x => x.o.swap || x.o.add);
      if (!fits.length) continue;
      const pick = fits.find(x => x.o.swap) || fits.find(x => x.m.owner === S.me.id) || fits[0];
      out.push({ tile: t, meld: pick.m, swap: !!pick.o.swap });
    }
    out.sort((a, b) => (b.swap ? 1 : 0) - (a.swap ? 1 : 0));
    return out;
  }

  function waitFor(cond, ms) {
    return new Promise(res => {
      const t0 = Date.now();
      const tick = () => { if (cond() || Date.now() - t0 > ms) return res(); setTimeout(tick, 40); };
      tick();
    });
  }

  function flyTile(html, from, id) {
    return new Promise(res => {
      const to = document.querySelector(`[data-tid="${id}"]`);
      if (!html || !from || !to) return res();
      const tr = to.getBoundingClientRect();
      const box = document.createElement('div');
      box.innerHTML = html;
      const el = box.firstElementChild;
      el.removeAttribute('data-drag');
      el.classList.remove('selected', 'islek');
      el.classList.add('flyer');
      Object.assign(el.style, { left: from.left + 'px', top: from.top + 'px', width: from.width + 'px', height: from.height + 'px' });
      document.body.appendChild(el);
      requestAnimationFrame(() => requestAnimationFrame(() => {
        el.style.transform = `translate(${tr.left - from.left}px, ${tr.top - from.top}px) scale(${tr.width / from.width}, ${tr.height / from.height})`;
      }));
      setTimeout(() => { el.remove(); res(); }, 520);
    });
  }

  async function isleAll() {
    if (isling) return;
    isling = true;
    selectedTile = null;
    render();
    const tried = new Set();
    let count = 0;
    try {
      for (let guard = 0; guard < 30; guard++) {
        if (!S || S.phase !== 'playing' || S.turnId !== S.me.id || S.turnPhase !== 'play') break;
        const step = isleCandidates(tried)[0];
        if (!step) break;
        if (!step.swap && S.me.hand.length <= 1) break;
        tried.add(step.tile.id);
        const from = document.querySelector(`[data-drag="rack"][data-tile="${step.tile.id}"]`);
        const rect = from ? from.getBoundingClientRect() : null;
        const html = from ? from.outerHTML : null;
        flying.add(step.tile.id);
        const r = await post('/api/action', { token, type: 'add', tileId: step.tile.id, meldId: step.meld.id, swap: step.swap });
        if (r.error) { flying.delete(step.tile.id); toast(r.error); continue; }
        await waitFor(() => S.melds.some(m => m.tiles.some(t => t.id === step.tile.id)), 2000);
        if (drag) pendingRender = true; else render();
        await flyTile(html, rect, step.tile.id);
        flying.delete(step.tile.id);
        count++;
        if (drag) pendingRender = true; else render();
        await new Promise(res => setTimeout(res, 120));
      }
    } finally {
      isling = false;
      flying.clear();
      render();
    }
    if (!count) toast('İşlenecek taş yok.');
  }

  function autoIsle(tileId, preferId) {
    const tile = handTile(tileId);
    if (!tile) return;
    const fits = S.melds.map(m => ({ m, o: Okey.addOptions(m, tile, OK()) })).filter(x => x.o.add || x.o.swap);
    if (!fits.length) return toast('Bu taş masada hiçbir pere işlenemez.');
    const pick = fits.find(x => x.m.id === preferId) || fits.find(x => x.o.swap) || fits.find(x => x.m.owner === S.me.id) || fits[0];
    act('add', { tileId, meldId: pick.m.id, swap: !!pick.o.swap });
  }

  function doOpen(pairs) {
    const info = openInfo();
    const groups = pairs ? info.pairs : info.melds;
    if (!groups.length) return toast(pairs ? 'Istakada geçerli çift yok.' : 'Istakada geçerli per yok.');
    act('open', { groups: groups.map(g => g.map(t => t.id)), pairs });
  }

  app.addEventListener('click', e => {
    if (suppressClick) return;
    if (selectedTile !== null) {
      const target = e.target.closest('.meld[data-meld]') || e.target.closest('[data-drop=discard]') || e.target.closest('[data-drop=table]');
      if (target) {
        const id = selectedTile;
        selectedTile = null;
        handleDrop(id, target);
        return render();
      }
    }
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    const a = b.dataset.act;
    if (a === 'join') return join();
    if (a === 'leave') {
      const inGame = S && !S.me.spectator && S.phase !== 'lobby';
      if (!inGame) return doLeave(false);
      const othersHuman = S.players.some(p => p.id !== S.me.id && !p.bot && !p.left);
      const msg = othersHuman
        ? 'Oyun sürerken çıkarsan bu oyuna <b>tekrar bağlanamazsın</b>. Yerin otomatik oynanır, puanın yine yazılır.'
        : 'Masada başka oyuncu yok: çıkarsan <b>oyun biter ve lobiye dönülür</b>. Tekrar girip yeni masa açabilirsin.';
      return askModal('Oyundan çık', msg, 'Çık', () => doLeave(true), true);
    }
    if (a === 'up') {
      const i = +b.dataset.i;
      const order = S.players.map(p => p.id);
      [order[i - 1], order[i]] = [order[i], order[i - 1]];
      return act('seat', { order });
    }
    if (a === 'kick') return act('kick', { playerId: b.dataset.id });
    if (a === 'toSpectator') return act('toSpectator', { playerId: b.dataset.id });
    if (a === 'toPlayer') return act('toPlayer', { playerId: b.dataset.id });
    if (a === 'sit') return act('sit');
    if (a === 'addBot') return act('addBot');
    if (a === 'start') return act('start');
    if (a === 'reset') return askModal('Oyunu sıfırla', 'Tüm puanlar silinip lobiye dönülsün mü?', 'Sıfırla', () => act('reset'), true);
    if (a === 'newGame') return act('reset');
    if (a === 'soz') return askModal('Söz ver', 'Söz veriyorsun: <b>çifte gidiyorsun</b>. Artık seri açamazsın; yandan aldığın taşları açmadan ıstakanda tutabilirsin.', 'Söz ver', () => act('soz'));
    if (a === 'draw') return act('draw');
    if (a === 'takeSide') return act('takeSide');
    if (a === 'undoSide') return act('undoSide');
    if (a === 'takeBack') return act('takeBack');
    if (a === 'open') return doOpen(false);
    if (a === 'openPairs') return doOpen(true);
    if (a === 'isleAll') return isleAll();
    if (a === 'arrangeRun') { arrange('run'); return render(); }
    if (a === 'arrangePair') { arrange('pair'); return render(); }
    if (a === 'hideResult') { resultHiddenRound = S.roundId; return render(); }
    if (a === 'showResult') { resultHiddenRound = null; return render(); }
    if (a === 'panelScores') return setPanel('scores');
    if (a === 'panelChat') return setPanel('chat');
    if (a === 'toggleSide') { document.body.classList.toggle('side-open'); return render(); }
    if (a === 'fullscreen') return goFullscreen();
    if (a === 'radio') { document.body.classList.remove('side-open'); render(); const rb = document.getElementById('radioBtn'); if (rb) rb.click(); return; }
  });

  app.addEventListener('submit', async e => {
    const f = e.target.closest('[data-chatform]');
    if (!f) return;
    e.preventDefault();
    const i = document.getElementById('chatin');
    const text = i.value.trim();
    if (!text) return;
    i.value = '';
    const r = await act('chat', { text });
    const j = document.getElementById('chatin');
    if (j) { if (r.error && !j.value) j.value = text; j.focus(); }
  });

  app.addEventListener('change', e => {
    if (!e.target.closest('[data-setting]')) return;
    const s = {};
    app.querySelectorAll('[data-setting]').forEach(x => {
      s[x.dataset.setting] = x.value === 'true' ? true : x.value === 'false' ? false : x.value;
    });
    act('settings', { settings: s });
  });

  app.addEventListener('dblclick', e => {
    const t = e.target.closest('[data-drag]');
    if (!t || !S || S.turnId !== S.me.id || S.turnPhase !== 'play') return;
    act('discard', { tileId: +t.dataset.tile });
  });

  function dropTargetAt(x, y) {
    const el = document.elementFromPoint(x, y);
    return el ? el.closest('[data-drop]') : null;
  }

  document.addEventListener('pointerdown', e => {
    const t = e.target.closest('[data-drag]');
    if (!t || e.button > 0 || isling) return;
    const kind = t.dataset.drag;
    if (kind !== 'rack') {
      const el = t.querySelector('.tile') || t;
      drag = { kind, id: null, el, sx: e.clientX, sy: e.clientY, moved: false, ghost: null, over: null, long: false };
      return;
    }
    const id = +t.dataset.tile;
    drag = { kind, id, el: t, sx: e.clientX, sy: e.clientY, moved: false, ghost: null, over: null, long: false };
    const d = drag;
    d.timer = setTimeout(() => {
      if (drag !== d || d.moved) return;
      d.long = toggleFlip(id);
    }, 650);
  });

  document.addEventListener('contextmenu', e => {
    if (e.target.closest('[data-drag]')) e.preventDefault();
  });

  document.addEventListener('pointermove', e => {
    if (!drag || drag.long) return;
    if (!drag.moved) {
      if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 6) return;
      drag.moved = true;
      drag.ghost = drag.el.cloneNode(true);
      drag.ghost.classList.add('ghost');
      document.body.appendChild(drag.ghost);
      drag.el.classList.add('dragging');
      if (drag.kind === 'rack') markMelds(drag.id);
    }
    e.preventDefault();
    drag.ghost.style.left = e.clientX + 'px';
    drag.ghost.style.top = e.clientY + 'px';
    let over = dropTargetAt(e.clientX, e.clientY);
    if (over && drag.kind !== 'rack' && over.dataset.drop !== 'slot') over = null;
    if (over !== drag.over) {
      if (drag.over) drag.over.classList.remove('hover');
      if (over) over.classList.add('hover');
      drag.over = over;
    }
  }, { passive: false });

  function endDrag(e, cancel) {
    if (!drag) return;
    const d = drag;
    drag = null;
    clearTimeout(d.timer);
    if (d.kind !== 'rack') {
      if (d.ghost) d.ghost.remove();
      if (d.over) d.over.classList.remove('hover');
      d.el.classList.remove('dragging');
      if (d.moved && !cancel) {
        suppressClick = true;
        setTimeout(() => { suppressClick = false; }, 0);
        const target = dropTargetAt(e.clientX, e.clientY);
        if (target && target.dataset.drop === 'slot') {
          pendingSlot = +target.dataset.slot;
          act(d.kind === 'pile' ? 'draw' : 'takeSide').then(r => { if (r.error) pendingSlot = null; });
        }
      }
      if (pendingRender) { pendingRender = false; render(); }
      return;
    }
    if (d.long) { pendingRender = false; return render(); }
    if (!d.moved && !cancel) {
      selectedTile = selectedTile === d.id ? null : d.id;
      pendingRender = false;
      return render();
    }
    if (d.moved) selectedTile = null;
    if (d.ghost) d.ghost.remove();
    if (d.over) d.over.classList.remove('hover');
    d.el.classList.remove('dragging');
    if (d.moved && !cancel) {
      const target = dropTargetAt(e.clientX, e.clientY);
      if (target) handleDrop(d.id, target);
    }
    if (pendingRender || d.moved) { pendingRender = false; render(); }
  }
  document.addEventListener('pointerup', e => endDrag(e, false));
  document.addEventListener('pointercancel', e => endDrag(e, true));

  function handleDrop(tileId, target) {
    const kind = target.dataset.drop;
    if (kind === 'slot') {
      const to = +target.dataset.slot;
      const from = rack.indexOf(tileId);
      if (from < 0 || from === to) return;
      [rack[from], rack[to]] = [rack[to], rack[from]];
      saveRack();
      return;
    }
    if (kind === 'discard') {
      act('discard', { tileId });
      return;
    }
    if (kind === 'meld') return autoIsle(tileId, +target.dataset.meld);
    if (kind === 'table') return autoIsle(tileId, null);
  }

  if (token) connect();
  render();
})();

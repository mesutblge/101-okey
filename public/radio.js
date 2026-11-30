(() => {
  const STATIONS = [
    { g: 'Türkçe', name: 'Power Türk', url: 'https://listen.powerapp.com.tr/powerturk/mpeg/icecast.audio' },
    { g: 'Türkçe', name: 'Power Türk Taptaze', url: 'https://listen.powerapp.com.tr/powerturktaptaze/mpeg/icecast.audio' },
    { g: 'Türkçe', name: 'Fenomen Türk', url: 'https://live.radyofenomen.com/fenomenturk/128/icecast.audio' },
    { g: 'Türkçe', name: 'Joy Türk', url: 'https://playerservices.streamtheworld.com/api/livestream-redirect/JOY_TURK.mp3' },
    { g: 'Türkçe', name: 'Süper FM', url: 'https://playerservices.streamtheworld.com/api/livestream-redirect/SUPER_FM.mp3' },
    { g: 'Türkçe', name: 'Alem FM', url: 'https://turkmedya.radyotvonline.net/alemfmaac' },
    { g: 'Yabancı', name: 'Power Pop', url: 'https://listen.powerapp.com.tr/powerpop/mpeg/icecast.audio' },
    { g: 'Yabancı', name: 'Power Dance', url: 'https://listen.powerapp.com.tr/powerdance/mpeg/icecast.audio' },
    { g: 'Yabancı', name: 'Metro FM', url: 'https://playerservices.streamtheworld.com/api/livestream-redirect/METRO_FM.mp3' },
    { g: 'Yabancı', name: 'Virgin Radio', url: 'https://playerservices.streamtheworld.com/api/livestream-redirect/VIRGIN_RADIO.mp3' },
    { g: 'Yabancı', name: 'Radyo Fenomen', url: 'https://live.radyofenomen.com/fenomen/128/icecast.audio' },
    { g: 'Slow & Caz', name: 'Power Love', url: 'https://listen.powerapp.com.tr/powerlove/mpeg/icecast.audio' },
    { g: 'Slow & Caz', name: 'Joy FM', url: 'https://playerservices.streamtheworld.com/api/livestream-redirect/JOY_FM.mp3' },
    { g: 'Slow & Caz', name: 'Joy Jazz', url: 'https://playerservices.streamtheworld.com/api/livestream-redirect/JOY_JAZZ.mp3' }
  ];

  const get = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let custom = [];
  try { custom = JSON.parse(get('okey101_radio_custom') || '[]'); } catch (e) {}
  let volume = Number(get('okey101_radio_vol'));
  if (!(volume >= 0 && volume <= 1) || get('okey101_radio_vol') === null) volume = 0.5;
  let muted = false;
  let current = null;
  let status = 'idle';

  const audio = new Audio();
  audio.preload = 'none';
  audio.volume = volume;

  const btn = document.createElement('button');
  btn.id = 'radioBtn';
  btn.type = 'button';
  document.body.appendChild(btn);

  const overlay = document.createElement('div');
  overlay.id = 'radioModal';
  overlay.className = 'radio-overlay hidden';
  document.body.appendChild(overlay);

  const all = () => [...STATIONS, ...custom.map(c => ({ ...c, g: 'Eklediklerin', custom: true }))];

  function renderBtn() {
    const on = status === 'playing';
    btn.className = on ? 'on' : '';
    btn.innerHTML = on
      ? `<span class="eq"><i></i><i></i><i></i></span><span class="rtxt">${esc(current.name)}</span>`
      : `<span class="ricon">📻</span><span class="rtxt">Radyo</span>`;
    btn.title = on ? `${current.name} çalıyor · ayarlar için tıkla` : 'Radyo aç';
  }

  function statusText() {
    if (!current) return 'Bir istasyon seç';
    if (status === 'loading') return `${current.name} · bağlanıyor…`;
    if (status === 'playing') return `${current.name} · çalıyor`;
    if (status === 'error') return `${current.name} · yayın açılamadı`;
    return `${current.name} · durdu`;
  }

  function renderModal() {
    const groups = {};
    for (const s of all()) (groups[s.g] = groups[s.g] || []).push(s);
    const vol = Math.round(volume * 100);
    const playing = status === 'playing' || status === 'loading';
    overlay.innerHTML = `<div class="radio-box" role="dialog" aria-label="Radyo">
      <div class="radio-head"><b>📻 Radyo</b><button class="radio-x" data-r="close" title="Kapat">✕</button></div>
      <div class="radio-now ${status}">
        <div class="radio-status">${status === 'playing' ? '<span class="eq"><i></i><i></i><i></i></span>' : ''}${esc(statusText())}</div>
        <div class="radio-ctrl">
          <button data-r="toggle" ${current ? '' : 'disabled'}>${playing ? '⏸ Durdur' : '▶ Çal'}</button>
          <button data-r="down" title="Sesi azalt">−</button>
          <input type="range" min="0" max="100" step="1" value="${vol}" data-r="vol" aria-label="Ses">
          <button data-r="up" title="Sesi artır">+</button>
          <button data-r="mute" title="Sessiz">${muted || vol === 0 ? '🔇' : '🔊'}</button>
          <span class="radio-vol">%${vol}</span>
        </div>
      </div>
      <div class="radio-list">${Object.entries(groups).map(([g, list]) => `<div class="radio-group"><h4>${esc(g)}</h4>
        <div class="radio-grid">${list.map(s => `<div class="radio-st ${current && current.url === s.url ? 'sel' : ''}" data-r="pick" data-url="${esc(s.url)}">
          <span>${esc(s.name)}</span>${s.custom ? `<button class="radio-del" data-r="del" data-url="${esc(s.url)}" title="Sil">✕</button>` : ''}</div>`).join('')}</div></div>`).join('')}</div>
      <details class="radio-add"><summary>+ Kendi radyonu ekle</summary>
        <input data-r="cname" placeholder="İsim (örn. Kral FM)" maxlength="30">
        <input data-r="curl" placeholder="Yayın adresi (http://… .mp3 / icecast)">
        <button data-r="add">Ekle</button>
        <div class="radio-err"></div>
      </details>
    </div>`;
    const range = overlay.querySelector('[data-r=vol]');
    range.addEventListener('input', () => setVolume(range.value / 100, true));
  }

  function setVolume(v, fromSlider) {
    volume = Math.max(0, Math.min(1, Math.round(v * 100) / 100));
    muted = false;
    audio.muted = false;
    audio.volume = volume;
    set('okey101_radio_vol', String(volume));
    if (fromSlider) {
      const lbl = overlay.querySelector('.radio-vol');
      if (lbl) lbl.textContent = '%' + Math.round(volume * 100);
      const m = overlay.querySelector('[data-r=mute]');
      if (m) m.textContent = volume === 0 ? '🔇' : '🔊';
    } else renderModal();
  }

  function play(st) {
    current = st;
    set('okey101_radio_last', st.url);
    status = 'loading';
    audio.src = st.url;
    audio.play().catch(() => { if (current === st) { status = 'error'; update(); } });
    update();
  }

  function stop() {
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    status = 'idle';
    update();
  }

  function update() {
    renderBtn();
    if (!overlay.classList.contains('hidden')) renderModal();
  }

  audio.addEventListener('playing', () => { status = 'playing'; update(); });
  audio.addEventListener('waiting', () => { if (status === 'playing') { status = 'loading'; update(); } });
  audio.addEventListener('error', () => { if (audio.getAttribute('src')) { status = 'error'; update(); } });

  function open() { overlay.classList.remove('hidden'); renderModal(); }
  function close() { overlay.classList.add('hidden'); }

  btn.addEventListener('click', open);
  overlay.addEventListener('click', e => {
    if (e.target === overlay) return close();
    const el = e.target.closest('[data-r]');
    if (!el) return;
    const r = el.dataset.r;
    if (r === 'close') return close();
    if (r === 'del') {
      e.stopPropagation();
      custom = custom.filter(c => c.url !== el.dataset.url);
      set('okey101_radio_custom', JSON.stringify(custom));
      if (current && current.url === el.dataset.url) stop();
      return renderModal();
    }
    if (r === 'pick') {
      const st = all().find(s => s.url === el.dataset.url);
      if (!st) return;
      if (current && current.url === st.url && (status === 'playing' || status === 'loading')) return stop();
      return play(st);
    }
    if (r === 'toggle') {
      if (status === 'playing' || status === 'loading') return stop();
      if (current) return play(current);
    }
    if (r === 'down') return setVolume(volume - 0.1);
    if (r === 'up') return setVolume(volume + 0.1);
    if (r === 'mute') {
      muted = !muted;
      audio.muted = muted;
      el.textContent = muted ? '🔇' : '🔊';
      return;
    }
    if (r === 'add') {
      const name = overlay.querySelector('[data-r=cname]').value.trim();
      const url = overlay.querySelector('[data-r=curl]').value.trim();
      if (!name || !/^https?:\/\//i.test(url)) {
        const err = overlay.querySelector('.radio-err');
        if (err) err.textContent = 'İsim ve http:// ya da https:// ile başlayan bir yayın adresi gir.';
        return;
      }
      if (!all().some(s => s.url === url)) {
        custom.push({ name, url });
        set('okey101_radio_custom', JSON.stringify(custom));
      }
      play(all().find(s => s.url === url));
    }
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !overlay.classList.contains('hidden')) close();
  });

  const last = get('okey101_radio_last');
  if (last) current = all().find(s => s.url === last) || null;
  renderBtn();
})();

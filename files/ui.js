/* RoadFusion Pulse — utilitaires d'interface : icônes, formats, toasts, boîtes de dialogue, bouton Retour, voix */
(function (root) {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- icônes (24×24, trait) ---------- */
  const ICONS = {
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    mic: '<rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3"/>',
    headphones: '<path d="M4 15v-3a8 8 0 0116 0v3"/><rect x="3" y="14" width="5" height="7" rx="1.5"/><rect x="16" y="14" width="5" height="7" rx="1.5"/>',
    locate: '<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="8"/><path d="M12 1v3M12 20v3M1 12h3M20 12h3"/>',
    compass: '<circle cx="12" cy="12" r="9"/><path d="M12 5l3.2 7h-6.4z" fill="#ff4d5e" stroke="#ff4d5e"/><path d="M12 19l-3.2-7h6.4z"/>',
    layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    volume: '<path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor"/><path d="M16.5 8.5a5 5 0 010 7M19 6a8.5 8.5 0 010 12"/>',
    volumeoff: '<path d="M4 9v6h4l5 4V5L8 9z" fill="currentColor"/><path d="M17 9l5 6M22 9l-5 6"/>',
    route: '<circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M8.5 18H15a3 3 0 000-6H9a3 3 0 010-6h6.5"/>',
    map: '<path d="M9 4L3 6.5v14L9 18l6 2.5 6-2.5v-14L15 6.5z"/><path d="M9 4v14M15 6.5v14"/>',
    bell: '<path d="M6 17v-6a6 6 0 0112 0v6l2 2H4z"/><path d="M10 21a2 2 0 004 0"/>',
    sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" fill="currentColor"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" fill="currentColor"/>',
    camera: '<path d="M4 8h3l2-3h6l2 3h3a1 1 0 011 1v10a1 1 0 01-1 1H4a1 1 0 01-1-1V9a1 1 0 011-1z"/><circle cx="12" cy="13.5" r="3.5"/>',
    bolt: '<path d="M13 2L5 14h6l-1 8 8-12h-6z"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/>',
    send: '<path d="M4 12l16-8-6 17-3-7z"/>',
    pin: '<path d="M12 21s-7-6.2-7-11a7 7 0 0114 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
    home: '<path d="M4 11l8-7 8 7v9H4z"/><path d="M10 20v-6h4v6"/>',
    work: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a1 1 0 011-1h4a1 1 0 011 1v2"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
    check: '<path d="M5 12l5 5 9-10"/>',
    navigate: '<path d="M12 3l7.5 17-7.5-4.2L4.5 20z" fill="currentColor"/>',
  };
  function icon(name, size) {
    return `<svg viewBox="0 0 24 24" width="${size || 24}" height="${size || 24}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
  }
  function hydrateIcons(rootEl) { $$('[data-icon]', rootEl).forEach((el) => { if (!el.dataset.done) { el.innerHTML = icon(el.dataset.icon, +el.dataset.size || 24); el.dataset.done = '1'; } }); }

  /* ---------- pictogrammes de manœuvre ---------- */
  const f1 = (n) => (Math.round(n * 10) / 10);
  const P = (x, y) => `${f1(x)},${f1(y)}`;
  function head(x, y, ang) {
    const r = ang * Math.PI / 180, dx = Math.sin(r), dy = -Math.cos(r), px = -dy, py = dx;
    return `<polygon points="${P(x + dx * 7, y + dy * 7)} ${P(x - dx * 3 + px * 9, y - dy * 3 + py * 9)} ${P(x - dx * 3 - px * 9, y - dy * 3 - py * 9)}" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>`;
  }
  function maneuverSvg(step, size) {
    size = size || 48;
    const k = step.kind, a = step.angle || 0, abs = Math.abs(a);
    const S = 'fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"';
    let g;
    if (k === 'arrive' || k === 'waypoint') {
      g = `<g ${S}><path d="M14 43V7"/><path d="M14 8h22l-5 8 5 8H14" fill="currentColor"/></g>`;
    } else if (k === 'roundabout') {
      const r = a * Math.PI / 180, dx = Math.sin(r), dy = -Math.cos(r);
      const sx = 24 + dx * 11, sy = 22 + dy * 11, ex = 24 + dx * 19, ey = 22 + dy * 19;
      g = `<g ${S}><circle cx="24" cy="22" r="10" stroke-width="4" opacity=".95"/><path d="M24 46V32"/><path d="M${P(sx, sy)} L${P(ex, ey)}"/></g>${head(ex, ey, a)}`;
    } else if (k === 'uturn' || abs >= 150) {
      const m = a >= 0 ? 1 : -1, X = (x) => (m === 1 ? x : 48 - x);
      g = `<g ${S}><path d="M${X(32)} 44V20Q${X(32)} 8 ${X(22)} 8T${X(13)} 20V30"/></g>${head(X(13), 30, 180)}`;
    } else if (k === 'merge') {
      g = `<g ${S}><path d="M13 44L24 26V12"/><path d="M35 44L24 26" opacity=".45"/></g>${head(24, 12, 0)}`;
    } else if (k === 'fork') {
      const m = a >= 0 ? 1 : -1, X = (x) => (m === 1 ? x : 48 - x);
      g = `<g ${S}><path d="M24 44V30"/><path d="M24 30L${X(36)} 14"/><path d="M24 30L${X(12)} 14" opacity=".45"/></g>${head(X(36), 14, m * 38)}`;
    } else {
      // flèche coudée : tige verticale puis segment dans la direction du virage
      const r = a * Math.PI / 180, dx = Math.sin(r), dy = -Math.cos(r);
      const cx = 24, cy = 28, len = 16;
      const ex = cx + dx * len, ey = cy + dy * len;
      const R = abs > 25 ? 6 : 0;
      const d = R ? `M24 44V${cy + R}Q${cx} ${cy} ${P(cx + dx * R, cy + dy * R)}L${P(ex, ey)}` : `M24 44L${P(ex, ey)}`;
      g = `<g ${S}><path d="${d}"/></g>${head(ex, ey, a)}`;
    }
    return `<svg viewBox="0 0 48 48" width="${size}" height="${size}" aria-hidden="true">${g}</svg>`;
  }

  /* ---------- formats ---------- */
  function fmtDist(m) {
    if (!isFinite(m)) return '—';
    if (m < 950) return Math.max(0, Math.round(m / 10) * 10) + ' m';
    return (m / 1000).toFixed(m < 10000 ? 1 : 0).replace('.', ',') + ' km';
  }
  function fmtDur(s) {
    const m = Math.max(1, Math.round(s / 60));
    return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0');
  }
  const fmtClock = (sec) => new Date(Date.now() + sec * 1000).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const ageText = (ts) => {
    if (!ts) return '';
    const m = Math.round((Date.now() - ts) / 60000);
    if (m < 1) return 'à l’instant';
    if (m < 60) return `il y a ${m} min`;
    if (m < 48 * 60) return `il y a ${Math.round(m / 60)} h`;
    const d = Math.round(m / 1440);
    return d < 60 ? `depuis ${d} jours` : `depuis ${Math.round(d / 30)} mois`;
  };
  const untilText = (iso) => { const t = Date.parse(iso); if (!t) return ''; return 'jusqu’au ' + new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: new Date(t).getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined }); };

  /* ---------- toast ---------- */
  let toastT;
  function toast(msg, ms) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms || 2600); }

  /* ---------- dialogue ---------- */
  function dialog(o) {
    return new Promise((resolve) => {
      const box = $('#dialogbox'), wrap = $('#dialog');
      box.innerHTML = `<h3>${esc(o.title || '')}</h3>${o.text ? `<p style="margin:0 0 14px;color:var(--mut);line-height:1.5">${o.text}</p>` : ''}${o.html || ''}
        <div class="sheet-actions" style="margin-top:6px">${(o.buttons || [{ label: 'OK', value: true, kind: 'primary' }]).map((b, i) => `<button class="btn ${b.kind || ''}" data-i="${i}">${esc(b.label)}</button>`).join('')}</div>`;
      wrap.classList.remove('hidden');
      $$('button[data-i]', box).forEach((btn) => { btn.onclick = () => { wrap.classList.add('hidden'); resolve((o.buttons || [{ value: true }])[+btn.dataset.i].value); }; });
    });
  }

  /* ---------- bouton Retour (historique du WebView) ----------
   * Pile logique (immédiate) + opérations d'historique sérialisées : un « back » programmatique attend son popstate
   * avant le « push » suivant, sinon le navigateur annulerait l'entrée qu'on vient d'ajouter. */
  const Back = {
    stack: [], q: [], busy: false, _tm: 0,
    _pump() {
      if (this.busy) return;
      const op = this.q.shift(); if (!op) return;
      if (op.t === 'push') { try { history.pushState({ rf: op.n }, ''); } catch (e) { /* ignoré */ } this._pump(); return; }
      this.busy = true;
      clearTimeout(this._tm);
      this._tm = setTimeout(() => { this.busy = false; this._pump(); }, 450);   // pas de popstate (historique vide) : on continue
      try { history.back(); } catch (e) { this.busy = false; clearTimeout(this._tm); this._pump(); }
    },
    push(name, closeFn) { this.stack.push({ name, closeFn }); this.q.push({ t: 'push', n: name }); this._pump(); },
    /** Fermeture « normale » (par l'interface) : retire l'entrée sans rappeler closeFn. */
    drop(name) {
      const i = this.stack.map((s) => s.name).lastIndexOf(name); if (i < 0) return;
      this.stack.splice(i, 1); this.q.push({ t: 'back' }); this._pump();
    },
    has(name) { return this.stack.some((s) => s.name === name); },
    onPop() {
      if (this.busy) { this.busy = false; clearTimeout(this._tm); this._pump(); return; }   // retour déclenché par drop()
      const top = this.stack.pop(); if (top) top.closeFn();
    },
  };
  window.addEventListener('popstate', () => Back.onPop());

  /* ---------- voix ----------
   * 1) pont natif Android « AndroidTTS » (TextToSpeech, fiable même quand le WebView n'a pas de voix) ;
   * 2) repli automatique sur Web Speech (speechSynthesis) si le pont est absent ou échoue.
   * État unique : Speech.enabled (réglage) et Speech.muted (bouton de la barre de guidage) ; onChange met l'interface à jour. */
  const Speech = {
    enabled: true, _muted: false, _voice: null, locale: 'fr-FR', unlocked: false, _voicesBound: false, _keep: [], listeners: [], lastEngine: '', lastError: '',
    get muted() { return this._muted; },
    set muted(v) { this._muted = !!v; this._emit(); },
    get on() { return this.enabled && !this._muted; },
    setEnabled(v) { this.enabled = !!v; if (v) this._muted = false; this._emit(); },
    toggle() { const turnOn = !this.on; if (turnOn) { this.enabled = true; this._muted = false; this.unlock(); } else { this._muted = true; this.cancel(); } this._emit(); return turnOn; },
    onChange(fn) { this.listeners.push(fn); },
    _emit() { this.listeners.forEach((fn) => { try { fn(this.on); } catch (e) { /* ignoré */ } }); },
    native() { const n = root.AndroidTTS; return n && typeof n.speak === 'function' ? n : null; },
    /** -2 : pas de pont natif ; sinon code TextToSpeech.isLanguageAvailable (≥ 0 = français disponible). */
    nativeStatus() { const n = this.native(); if (!n) return -2; try { return typeof n.status === 'function' ? +n.status() : 0; } catch (e) { return -2; } },
    _refreshVoice() {
      const ss = root.speechSynthesis; if (!ss) return null;
      try { const v = ss.getVoices() || []; this._voice = v.find((x) => /^fr[-_]FR/i.test(x.lang)) || v.find((x) => /^fr/i.test(x.lang)) || null; } catch (e) { this._voice = null; }
      return this._voice;
    },
    _initVoice() {
      const ss = root.speechSynthesis; if (!ss) return null;
      if (!this._voicesBound) { try { const f = () => this._refreshVoice(); if (ss.addEventListener) ss.addEventListener('voiceschanged', f); else ss.onvoiceschanged = f; this._voicesBound = true; } catch (e) { /* ignoré */ } }
      return this._refreshVoice();
    },
    unlock() {
      try { const C = root.AudioContext || root.webkitAudioContext; if (C) { this._ctx = this._ctx || new C(); if (this._ctx.state === 'suspended') this._ctx.resume(); } } catch (e) { /* ignoré */ }
      const ss = root.speechSynthesis;
      if (this.native() || !ss || typeof SpeechSynthesisUtterance === 'undefined') return !!this.native();
      this._initVoice();
      if (!this.unlocked) { try { const u = new SpeechSynthesisUtterance(' '); u.lang = 'fr-FR'; u.volume = 0; ss.speak(u); this.unlocked = true; } catch (e) { return false; } }
      return true;
    },
    voice() { return this._initVoice(); },
    speak(text, opts) {
      if (!this.on || !text) return false;
      const msg = String(text), interrupt = !opts || opts.interrupt !== false;
      try { if (root.AndroidCar && root.AndroidCar.say) root.AndroidCar.say(msg); } catch (e) { /* Android Auto absent */ }
      const n = this.native();
      if (n && msg.length > 3000) {                                      // 12.4.2 : Android refuse en silence au-delà de 4000 caractères
        const parts = msg.match(/[^.!?…]+[.!?…]*\s*/g) || [msg], out = []; let cur = '';
        for (const p of parts) { if ((cur + p).length > 2800 && cur) { out.push(cur); cur = ''; } cur += p.length > 2800 ? p.slice(0, 2800) : p; }
        if (cur.trim()) out.push(cur);
        let any = false;
        out.forEach((t, i) => { if (this.speak(t, Object.assign({}, opts, { interrupt: i === 0 ? interrupt : false }))) any = true; });
        return any;
      }
      if (n) {
        try {
          let ok;
          if (!interrupt && typeof n.enqueue === 'function') ok = n.enqueue(msg);
          else ok = n.speak(msg, 'fr-FR', (opts && opts.rate) || 1.0, 1.0, 1.0);
          if (ok !== false) { this.lastEngine = 'natif'; return true; }
          this.lastError = 'moteur natif pas prêt';
        } catch (e) { this.lastError = String(e.message || e); }
      }
      const ss = root.speechSynthesis;
      if (!ss || typeof SpeechSynthesisUtterance === 'undefined') { this.lastEngine = 'aucun'; return false; }
      try {
        this._initVoice();
        const go = () => {
          const base = this.locale && this.locale !== 'hmn' ? this.locale : 'fr-FR', L = (opts && opts.voiceLang) || this._sayLang || base;
          const u = new SpeechSynthesisUtterance(msg); u.lang = L; u.rate = (opts && opts.rate) || 1.0; u.pitch = 1; u.volume = 1;
          // 9.5 : phrase dans une autre langue que l'interface (secours en français) → voix de cette langue
          let vv = this._voice;
          if (L !== base || (vv && !new RegExp('^' + L.split('-')[0], 'i').test(vv.lang))) { try { const b = L.split('-')[0]; vv = (ss.getVoices() || []).find((x) => new RegExp('^' + b, 'i').test(x.lang)) || null; } catch (e) { vv = null; } }
          if (vv) u.voice = vv;
          this._keep.push(u); if (this._keep.length > 8) this._keep.shift();       // évite le ramasse-miettes de l'énoncé (bug Chrome/WebView)
          u.onerror = (e) => { this.lastError = e && e.error || 'erreur'; };
          if (ss.paused) ss.resume();
          ss.speak(u);
        };
        if (interrupt && (ss.speaking || ss.pending)) { ss.cancel(); setTimeout(go, 60); } else go();
        this.lastEngine = 'web';
        return true;
      } catch (e) { this.lastError = String(e.message || e); return false; }
    },
    cancel() {
      try { const n = this.native(); if (n && n.stop) n.stop(); } catch (e) { /* ignoré */ }
      try { root.speechSynthesis && root.speechSynthesis.cancel(); } catch (e) { /* ignoré */ }
    },
    /** Bip d'alerte. Désactivé en petite fenêtre (image dans l'image / pop-up) et en arrière-plan : Android y suspend le
     *  moteur audio de la page et le son sortait haché. La voix (moteur natif) n'est pas concernée. */
    beep(freq, dur) {
      if (!this.on) return;
      const doc = root.document;
      if (doc && (doc.hidden || (doc.getElementById('app') && doc.getElementById('app').classList.contains('mini')))) return;
      try {
        const C = root.AudioContext || root.webkitAudioContext; if (!C) return;
        const ctx = (this._ctx = this._ctx || new C());
        if (ctx.state !== 'running') { ctx.resume().catch(() => {}); return; }      // contexte pas prêt : pas de son tronqué
        const t0 = ctx.currentTime + 0.01, d = dur || 0.22;
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sine'; o.frequency.value = freq || 880;
        g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.16, t0 + 0.02); g.gain.setValueAtTime(0.16, t0 + d - 0.05); g.gain.linearRampToValueAtTime(0, t0 + d);
        o.connect(g); g.connect(ctx.destination); o.start(t0); o.stop(t0 + d + 0.02);
      } catch (e) { /* ignoré */ }
    },
    vibrate(p) { try { if (root.AndroidHaptics && root.AndroidHaptics.vibrate) root.AndroidHaptics.vibrate(Array.isArray(p) ? p[0] : p || 40); else if (navigator.vibrate) navigator.vibrate(p || 40); } catch (e) { /* ignoré */ } },
    /** Résumé lisible pour l'écran de diagnostic. */
    info() {
      const t = (x) => (root.RF && root.RF.t ? root.RF.t(x) : x);
      const st = this.nativeStatus();
      const nat = st === -2 ? t('absent') : st >= 0 ? t('prêt') + ' (fr)' : st === -1 ? t('voix non installée') + ' (fr)' : t('moteur non prêt');
      const web = root.speechSynthesis ? (this._initVoice() ? this._voice.name : t('disponible')) : t('absent');
      return `${t('Pont natif')} : ${nat} · Web Speech : ${web} · ${t('Dernier moteur utilisé')} : ${this.lastEngine || '—'}${this.lastError ? ' · ' + t('Dernière erreur') + ' : ' + this.lastError : ''}`;
    },
    test() { const was = this._muted; this._muted = false; const ok = this.speak('Test de la voix RoadFusion Pulse. Zone de danger dans 3 kilomètres.'); this._muted = was; this.beep(); return ok; },
  };

  /* ---------- reconnaissance vocale native (pont AndroidSTT) : résultat renvoyé dans RF.onNativeVoice ---------- */
  const Listen = {
    available() { return !!(root.AndroidSTT && root.AndroidSTT.start); },
    _cb: null,
    start(cb) { if (!this.available()) return false; this._cb = cb; const l = Speech.locale && Speech.locale !== 'hmn' ? Speech.locale : 'fr-FR'; try { return root.AndroidSTT.start(l) !== false; } catch (e) { return false; } },
    deliver(text, err) { const cb = this._cb; this._cb = null; if (cb) cb(text || '', err || ''); },
  };
  root.__rfVoiceResult = (text, err) => Listen.deliver(text, err);

  /* ---------- stockage local (jamais bloquant) ---------- */
  /* 12.0 : le stockage du téléphone (≈ 5 Mo) finissait plein de caches (radars, bornes, cartes, IA…) : chaque
     écriture échouait EN SILENCE, dont la mémoire des histoires déjà racontées → les mêmes histoires revenaient.
     Désormais : si c'est plein, on efface d'abord les plus gros caches (re-téléchargeables), jamais les réglages
     ni les mémoires, puis on réécrit. */
  // 12.5.15 : + mémoires des contes, devinettes, âge des enfants et réglages du journal (jamais effacés pour faire de la place)
  const PRECIOUS = /^(rfp\.|rf\.(conte\.|hmong\.|dev\.|kids\.|journal\.(region|sport|radio|vac|pins|tr|ics)\b|settings|lang|narr\.|patrimoine\.|disc\.|world\.|ag\.|copilot\.|tips\.|news\.|kb\.|reports|recents|odo|sync\.id|sync\.out|convoy|parking|noentry|voice\.|migration|ignored|visible|skin|trip|fatigue|ota\.|store\.))/;
  const STORE_STAT = { evictions: 0, freed: 0, fails: 0, lastFail: '' };
  function lsSize() { let n = 0; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); n += k.length + (localStorage.getItem(k) || '').length; } } catch (e) { /* ignoré */ } return n; }
  /** efface les plus gros caches (jamais les clés précieuses) jusqu'à libérer `need` caractères */
  function freeSpace(need, keep) {
    const items = [];
    try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k === keep || PRECIOUS.test(k)) continue; items.push([k, (localStorage.getItem(k) || '').length]); } } catch (e) { return 0; }
    items.sort((a, b) => b[1] - a[1]);
    let freed = 0;
    for (const [k, n] of items) { try { localStorage.removeItem(k); } catch (e) { /* ignoré */ } freed += n; STORE_STAT.evictions += 1; if (freed >= need) break; }
    STORE_STAT.freed += freed; return freed;
  }
  const store = {
    get(k, d) { try { const v = localStorage.getItem('rf.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) {
      const key = 'rf.' + k; let s; try { s = JSON.stringify(v); } catch (e) { return false; }
      try { localStorage.setItem(key, s); return true; } catch (e) { /* plein : on fait de la place */ }
      try { freeSpace(s.length * 2 + 300000, key); localStorage.setItem(key, s); return true; } catch (e) { /* encore plein */ }
      try { freeSpace(Infinity, key); localStorage.setItem(key, s); return true; } catch (e) { STORE_STAT.fails += 1; STORE_STAT.lastFail = k; return false; }
    },
    stats() { return Object.assign({ size: lsSize() }, STORE_STAT); },
    freeSpace, lsSize,
  };
  // au démarrage : au-delà de 4 millions de caractères (≈ 8 Mo en UTF-16), on allège les caches avant d'être bloqué
  try { const n = lsSize(); if (n > 4e6) freeSpace(n - 3e6); } catch (e) { /* ignoré */ }

  root.Speech = root.Speech || Speech;   // 11.2 : accessible aussi en global (sens interdit, météo, actualités l'utilisaient sans le trouver)
  root.UI = { $, $$, esc, icon, ICONS, hydrateIcons, maneuverSvg, fmtDist, fmtDur, fmtClock, ageText, untilText, toast, dialog, Back, Speech, Listen, store };
})(typeof window !== 'undefined' ? window : globalThis);

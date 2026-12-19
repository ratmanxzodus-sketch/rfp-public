/* RoadFusion Pulse 9.5 — lisibilité du guidage sur la carte.
 *  • Bulles posées sur la carte aux prochaines manœuvres : flèche + route à prendre (numéro D/N/A, sortie, nom de rue)
 *    et distance. La plus proche en grand, les deux suivantes (dans les 30 km) en petit.
 *  • Grande fenêtre de manœuvre : flèche, consigne, route, voies, décompte ; puis « Suivez … » après la manœuvre.
 *  • « 30 km » : liste de ce qui arrive sur les 30 prochains kilomètres (manœuvres, changements de route, bouchons,
 *    accidents, travaux du même sens, péage, arrivée), avec la distance depuis la voiture.
 * Coût : 3 marqueurs DOM au plus, mis à jour quand l'étape change ou toutes les 2 s (texte seulement).
 * La partie pure (routeLabel, aheadList) est testée sous Node.
 */
(function (root) {
  'use strict';
  const AHEAD_M = 30000;

  /** Libellé court de la route à prendre : sortie, numéro de route (A10, N20, D927, E5…), sinon nom de rue. */
  function routeLabel(step) {
    if (!step) return '';
    const name = String(step.name || ''), parts = [];
    if (step.exitRef) parts.push((root.RF && root.RF.t ? root.RF.t('Sortie') : 'Sortie') + ' ' + step.exitRef);
    const ref = /\b(A|N|D|E|M|RN|RD|C|RC)\s?-?\s?(\d{1,4}[A-Z]?)\b/.exec(name);
    if (ref) parts.push(ref[1].replace(/^R/, '') + ref[2]);
    const street = name.split(/\s*[\/;·]\s*/).find((x) => x && !/^(A|N|D|E|M|RN|RD|C|RC)\s?-?\s?\d/.test(x));
    if (street && parts.length < 2) parts.push(street.length > 28 ? street.slice(0, 27) + '…' : street);
    if (!parts.length && step.toward) parts.push('→ ' + String(step.toward).split(',')[0]);
    return parts.join(' · ');
  }

  const EV_LABEL = { jam: ['🚗', 'Bouchon'], accident: ['⚠️', 'Accident'], roadwork: ['🚧', 'Travaux'], closure: ['⛔', 'Route fermée'], stopped: ['🚨', 'Véhicule arrêté'], hazard: ['⚠️', 'Danger chaussée'], police: ['🚨', 'Contrôle'] };
  /** Ce qui arrive dans `range` mètres : [{ kind:'step'|'event'|'toll'|'arrive', along, d, icon, text, sub, step? }] trié. */
  function aheadList(route, index, along, range) {
    range = range || AHEAD_M;
    const out = [], end = along + range, steps = (route && route.steps) || [];
    let tollSaid = false;
    for (const s of steps) {
      if (s.along <= along + 5 || s.along > end) continue;
      if (s.kind === 'depart') continue;
      if (s.kind === 'arrive') { out.push({ kind: 'arrive', along: s.along, d: s.along - along, icon: '🏁', text: s.text || 'Arrivée', sub: '' }); continue; }
      if (s.kind === 'continue' && Math.abs(s.angle || 0) < 8 && !s.name) continue;      // « continuez » sans changement de route
      out.push({ kind: 'step', along: s.along, d: s.along - along, icon: '', text: s.text || '', sub: routeLabel(s), step: s });
      if (s.toll && !tollSaid) { tollSaid = true; out.push({ kind: 'toll', along: s.along + 1, d: s.along - along, icon: '💶', text: 'Péage', sub: '' }); }
    }
    for (const it of index || []) {
      if (!it || it.along <= along || it.along > end || it.rel === 'opposite') continue;
      const L = EV_LABEL[it.ev && it.ev.type]; if (!L) continue;
      if ((it.ev.confidence || 0) < 40) continue;
      const delay = it.ev.delaySec >= 60 ? `+${Math.round(it.ev.delaySec / 60)} min` : '';
      out.push({ kind: 'event', along: it.along, d: it.along - along, icon: L[0], text: L[1], sub: [it.rel === 'same' ? 'mon sens' : '', delay].filter(Boolean).join(' · '), ev: it.ev });
    }
    return out.sort((a, b) => a.along - b.along).slice(0, 14);
  }

  const api = { routeLabel, aheadList, AHEAD_M };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Nav95 = api;
  if (typeof window === 'undefined' || !window.RF || !window.UI || !window.MapView) return;

  const RF = window.RF, S = RF.S, { esc, fmtDist, maneuverSvg } = UI;
  const tt = (x) => (RF.t ? RF.t(x) : x);
  const B = { marks: [], key: '', t: 0, open: false, listT: 0 };

  function clearBubbles() { B.marks.forEach((m) => { try { m.remove(); } catch (e) { /* ignoré */ } }); B.marks = []; B.key = ''; }
  RF.clearManeuverBubbles = clearBubbles;
  function bubbleEl(step, big) {
    const el = document.createElement('div');
    el.className = 'mbub' + (big ? ' big' : '');
    el.innerHTML = `<div class="mb-in"><span class="mb-ic">${maneuverSvg(step, big ? 30 : 20)}</span><span class="mb-tx"><b class="mb-rt"></b><small class="mb-d"></small></span></div>`;
    return el;
  }
  function setBubbleText(m, step, dMe) {
    const el = m.getElement(); const rt = el.querySelector('.mb-rt'), d = el.querySelector('.mb-d');
    const lab = routeLabel(step) || (step.kind === 'arrive' ? tt('Arrivée') : step.text || '');
    if (rt.textContent !== lab) rt.textContent = lab;
    const dt = fmtDist(Math.max(0, dMe));
    if (d.textContent !== dt) d.textContent = dt;
  }
  /** Bulles des 2 prochaines manœuvres (dans les 30 km). */
  function updateBubbles(st) {
    const N = S.nav; if (!N || !N.route || !window.maplibregl || !MapView.map) return;
    if (N.overview || RF.ghostActive && RF.ghostActive()) { if (B.marks.length) clearBubbles(); return; }
    const steps = N.route.steps, list = [];
    for (let i = st.idx; i < steps.length && list.length < 2; i++) {   // 9.7 : 2 bulles (moins de travail à chaque image)
      const s = steps[i]; if (!s || s.kind === 'depart') continue;
      if (s.along - st.along > AHEAD_M) break;
      if (s.kind === 'continue' && Math.abs(s.angle || 0) < 8 && list.length) continue;
      list.push(s);
    }
    const key = list.map((s) => s.along).join(',');
    if (key !== B.key) {
      clearBubbles(); B.key = key;
      list.forEach((s, i) => {
        if (!s.loc) return;
        const m = new window.maplibregl.Marker({ element: bubbleEl(s, i === 0), anchor: 'bottom', offset: [0, -6] }).setLngLat([s.loc[1], s.loc[0]]).addTo(MapView.map);
        m._step = s; B.marks.push(m);
      });
    }
    B.marks.forEach((m) => setBubbleText(m, m._step, m._step.along - st.along));
  }

  /* --- panneau « 30 km » --- */
  function ensureAhead() {
    let p = document.getElementById('ahead30');
    if (p) return p;
    // 9.5 : un appui sur l'heure d'arrivée (barre du bas, petit 🔭) ouvre « 30 km devant » ; la liste se pose dans la pile du bas
    const eta = document.getElementById('nav-eta'), stack = document.getElementById('bstack') || document.getElementById('app');
    if (!eta || !stack) return null;
    eta.id === 'nav-eta' && eta.setAttribute('role', 'button');
    eta.setAttribute('aria-label', tt('30 km devant')); eta.classList.add('ahead-tap');
    const b = document.createElement('span'); b.id = 'btn-ahead'; b.className = 'ahead-btn'; b.textContent = '🔭 30 km ▾'; b.setAttribute('aria-hidden', 'true');
    eta.appendChild(b);
    eta.addEventListener('click', (e) => { e.stopPropagation(); RF.toggleAhead(); });
    p = document.createElement('div'); p.id = 'ahead30'; p.className = 'hidden'; p.setAttribute('role', 'list');
    stack.appendChild(p);
    return p;
  }
  function renderAhead(st) {
    const p = ensureAhead(); if (!p || !B.open) return;
    const N = S.nav; if (!N || !N.route) return;
    const items = aheadList(N.route, S.eventIndex || N.route.index, st.along, AHEAD_M);
    if (!items.length) { p.innerHTML = `<div class="ah-empty">${esc(tt('Rien de particulier sur les 30 prochains kilomètres : tout droit.'))}</div>`; return; }
    p.innerHTML = items.map((it) => `<div class="ah-row ah-${it.kind}" role="listitem"><span class="ah-ic">${it.kind === 'step' ? maneuverSvg(it.step, 22) : it.icon}</span>`
      + `<span class="ah-tx"><b>${esc(tt(it.text))}</b>${it.sub ? `<small>${esc(it.sub)}</small>` : ''}</span><span class="ah-d">${fmtDist(it.d)}</span></div>`).join('');
  }
  RF.toggleAhead = function (on) {
    const p = ensureAhead(); if (!p) return false;
    B.open = on == null ? !B.open : !!on;
    p.classList.toggle('hidden', !B.open);
    const b = document.getElementById('btn-ahead'); if (b) { b.classList.toggle('on', B.open); b.setAttribute('aria-expanded', B.open ? 'true' : 'false'); }
    if (B.open && S.nav && S.nav.st) renderAhead(S.nav.st);
    RF.layout && RF.layout();
    return B.open;
  };
  RF.aheadItems = () => (S.nav && S.nav.st ? aheadList(S.nav.route, S.eventIndex || S.nav.route.index, S.nav.st.along, AHEAD_M) : []);

  /* --- 9.5 : grande fenêtre de manœuvre (« pop-up ») ---
   * Apparaît avant chaque vraie manœuvre (≈ 14 s avant, entre 220 et 900 m) : grosse flèche, consigne, route à prendre,
   * voies conseillées quand on les connaît, distance qui décompte (barre). Juste après : « Suivez D927 · 12 km » 4 s.
   * Animations en transform/opacity seulement. */
  const TURN_KINDS = { turn: 1, roundabout: 1, exit: 1, ramp: 1, fork: 1, merge: 1, uturn: 1, arrive: 1, waypoint: 1 };
  const isReal = (s) => s && TURN_KINDS[s.kind] && !(s.kind === 'turn' && Math.abs(s.angle || 0) < 20);
  const TP = { idx: -1, shown: false, followT: 0, trig: 0 };
  function turnEl() {
    let el = document.getElementById('turnpop');
    if (el) return el;
    el = document.createElement('div'); el.id = 'turnpop'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
    el.innerHTML = '<div class="tp-card"><div class="tp-ic"></div><div class="tp-main"><div class="tp-d"></div><div class="tp-t"></div><div class="tp-rt"></div></div></div>'
      + '<div class="tp-lane"></div><div class="tp-lanes"></div><div class="tp-bar"><i></i></div>';
    // 9.7 : hors de la pile du bas (masquée en petite fenêtre) → visible en plein écran ET dans la petite fenêtre
    (document.getElementById('app') || document.body).appendChild(el);
    return el;
  }
  function laneHint(step, L) {
    const p = L && window.Lanes ? Lanes.phrase(L) : null;
    if (p) return '🛣️ ' + tt(p);
    if (!step || ['arrive', 'waypoint', 'uturn', 'roundabout', 'merge'].includes(step.kind)) return '';
    const a = step.angle || (['exit', 'ramp', 'fork'].includes(step.kind) ? 1 : 0);
    return a > 0 ? '➡️ ' + tt('Placez-vous sur la voie de droite') : a < 0 ? '⬅️ ' + tt('Placez-vous sur la voie de gauche') : '';
  }
  RF._laneHint = laneHint;
  function hideTurn() { const el = document.getElementById('turnpop'); if (el && TP.shown) { el.classList.remove('show', 'follow'); TP.shown = false; document.getElementById('app').classList.remove('turnpop-on'); } }
  RF.hideTurnPopup = hideTurn;
  function showFollow(next, gap) {
    if (!next || settings.turnPopup === false) return;
    const el = turnEl(), lab = routeLabel(next) || '';
    el.querySelector('.tp-ic').innerHTML = maneuverSvg({ kind: 'continue', angle: 0 }, 54);
    el.querySelector('.tp-d').textContent = '';
    el.querySelector('.tp-t').textContent = tt('Suivez la route') + (gap > 0 ? ' · ' + fmtDist(gap) : '');
    el.querySelector('.tp-rt').textContent = lab;
    el.querySelector('.tp-rt').classList.toggle('hidden', !lab);
    el.querySelector('.tp-lanes').innerHTML = ''; el.querySelector('.tp-lane').textContent = '';
    el._k = null;                                                  // la prochaine manœuvre réécrira tout
    el.classList.add('show', 'follow'); TP.shown = true; document.getElementById('app').classList.add('turnpop-on');
    clearTimeout(TP.followT); TP.followT = setTimeout(() => { if (el.classList.contains('follow')) hideTurn(); }, 4000);
  }
  function updateTurn(st, kmh) {
    const N = S.nav; if (!N || !st || !st.step) return;
    if (settings.turnPopup === false || N.overview || N.rerouting || st.off || (RF.ghostActive && RF.ghostActive())) { hideTurn(); return; }
    const step = st.step, v = Math.max(st.speed || 0, (kmh || 0) / 3.6, 5);
    const trig = Math.max(1000, Math.min(2000, v * 45));            // 9.8 : la fenêtre s'ouvre dès 1 km (1,6 km à 130 km/h)
    if (st.idx !== TP.idx) {                                       // manœuvre passée → confirmation de la route à suivre
      const wasShown = TP.shown && !document.getElementById('turnpop').classList.contains('follow');
      TP.idx = st.idx; TP.trig = trig;
      if (wasShown) { hideTurn(); showFollow(step.kind === 'arrive' ? null : step, st.distToStep); if (step.kind !== 'arrive') return; }
    }
    if (!isReal(step) || st.distToStep > trig) { const el = document.getElementById('turnpop'); if (TP.shown && !(el && el.classList.contains('follow'))) hideTurn(); return; }
    const el = turnEl();
    if (el.classList.contains('follow')) { clearTimeout(TP.followT); el.classList.remove('follow'); }
    const key = st.idx + '|' + (step.text || '') + '|' + (N.route && N.route.lang || '');   // 10.7 : nouvel itinéraire ou autre langue → texte refait
    if (el._k !== key) {
      el._k = key;
      el.querySelector('.tp-ic').innerHTML = maneuverSvg(step, 78);
      el.querySelector('.tp-t').textContent = step.kind === 'arrive' ? (step.text || tt('Arrivée')) : String(step.text || '').split(' · ')[0];
      const lab = routeLabel(step);
      el.querySelector('.tp-rt').textContent = lab; el.querySelector('.tp-rt').classList.toggle('hidden', !lab);
      const L0 = N.laneCache && N.laneCache[st.idx], L = L0 && window.Lanes ? Lanes.recommend(L0, step) : null;
      el.querySelector('.tp-lanes').innerHTML = L && L.length > 1 ? `<div class="lp-lanes">${Lanes.html(L, step)}</div>` : '';
      // 9.7 : la voie à prendre en toutes lettres (voies connues), sinon le côté où se placer
      el.querySelector('.tp-lane').textContent = laneHint(step, L);
      TP.trig = Math.max(trig, st.distToStep);
    }
    const dt = fmtDist(st.distToStep), d = el.querySelector('.tp-d');
    if (d.textContent !== dt) d.textContent = dt;
    el.querySelector('.tp-bar i').style.transform = `scaleX(${Math.max(0, Math.min(1, 1 - st.distToStep / TP.trig)).toFixed(3)})`;
    el.classList.toggle('now', st.distToStep < Math.max(60, v * 4));
    if (!TP.shown) { el.classList.add('show'); TP.shown = true; document.getElementById('app').classList.add('turnpop-on'); RF.layout && RF.layout(); }
  }
  const settings = { get turnPopup() { return RF.settings.turnPopup; }, set turnPopup(v) { RF.settings.turnPopup = v; } };

  const cb = document.getElementById('s-turnpop');
  if (cb) { cb.checked = settings.turnPopup !== false; cb.onchange = () => { settings.turnPopup = cb.checked; RF.saveSettings && RF.saveSettings(); if (!cb.checked) hideTurn(); }; }

  RF.nav95Tick = function (st) {
    if (!st) return;
    ensureAhead();
    updateTurn(st, arguments[2]);
    const now = Date.now();
    if (now - B.t > 2000 || B.key === '' || (st.step && B.key.split(',')[0] !== String(st.step.along))) { B.t = now; updateBubbles(st); }
    if (B.open && now - B.listT > 5000) { B.listT = now; renderAhead(st); }
  };
  // fin de navigation : plus de bulles ni de panneau
  const stop0 = RF.stopNav;
  if (stop0) RF.stopNav = function () { clearBubbles(); RF.toggleAhead(false); hideTurn(); TP.idx = -1; return stop0.apply(this, arguments); };
  setInterval(() => { if (!S.nav && (B.marks.length || TP.shown)) { clearBubbles(); RF.toggleAhead(false); hideTurn(); TP.idx = -1; } }, 3000);
})(typeof window !== 'undefined' ? window : globalThis);

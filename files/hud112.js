/* RoadFusion Pulse 11.2 — HUD de jeu en monde ouvert (style original, aucun élément d'un jeu existant) :
 *  • Mode radar : en guidage, hors manœuvres, la carte se réduit en radar rond en bas à gauche ; au centre, la vitesse en grand
 *    et la prochaine indication. La carte repasse en grand avant chaque manœuvre (≥ 1,5 km ou ~50 s avant), aux ronds-points,
 *    aux manœuvres rapprochées, hors itinéraire, à basse vitesse, et 15 s après un toucher. Aucune 2e carte : la même, plus petite
 *    (moins de pixels à dessiner → moins de chauffe). Hystérésis de 3 s pour ne pas clignoter.
 *  • HUD qui s'estompe : en roulant, après 5 s sans toucher, boutons / barres / vitesse passent à 30 % d'opacité ; tout revient
 *    au moindre toucher, à l'approche d'une manœuvre, sur une alerte, ou en excès de vitesse. Opacité seulement (pas de flou).
 * La partie pure (wantFull, shouldDim) est testée sous Node.
 */
(function (root) {
  'use strict';
  const COMPLEX = /roundabout|rotary|fork|merge|ramp|exit|uturn|u-turn/i;
  /** La carte doit-elle être en grand ? */
  function wantFull(o) {
    if (!o || !o.nav) return true;
    const v = Math.max(0, o.speed || 0), d = o.distToStep;
    if (o.offRoute || o.overview || o.walk) return true;
    if (v * 3.6 < 25) return true;                                             // ville, bouchons : on garde la carte
    if (d != null && d < Math.max(1500, v * 50)) return true;                 // manœuvre en approche
    if (o.nextKind && COMPLEX.test(o.nextKind) && d != null && d < 3000) return true;
    if (o.gapNext != null && o.gapNext < 400 && d != null && d < 4000) return true;   // deux manœuvres rapprochées
    if (o.sinceTouch != null && o.sinceTouch < 15000) return true;
    return false;
  }
  /** Le HUD doit-il s'estomper ? */
  function shouldDim(o) {
    if (!o || o.off) return false;
    if (!(o.nav || (o.speed || 0) * 3.6 > 10)) return false;
    if (o.sinceTouch < 5000 || o.busy || o.alert || o.over) return false;
    if (o.distToStep != null && o.distToStep < Math.max(1000, (o.speed || 0) * 40)) return false;   // manœuvre en approche : tout revient
    return true;
  }
  const api = { wantFull, shouldDim };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Hud112 = api;
  if (typeof window === 'undefined' || !window.RF || !window.UI) return;

  const RF = window.RF, S = RF.S, $ = (q) => document.querySelector(q);
  let lastTouch = Date.now(), radar = false, pending = null, pendingAt = 0;
  ['pointerdown', 'touchstart', 'keydown', 'wheel'].forEach((ev) => document.addEventListener(ev, () => { lastTouch = Date.now(); const a = $('#app'); if (a && a.classList.contains('hud-dim')) a.classList.remove('hud-dim'); }, { capture: true, passive: true }));

  /* caméra du radar : vue de dessus, sans marges, un peu plus large */
  if (window.MapView && !MapView._radarWrap) {
    const e0 = MapView.easeTo.bind(MapView);
    MapView.easeTo = function (o) {
      if (radar && o) o = Object.assign({}, o, { padding: { top: 0, bottom: 0, left: 0, right: 0 }, pitch: 0, zoom: Math.min(o.zoom != null ? o.zoom : 15, 15.2) - 0.8 });
      return e0(o);
    };
    MapView._radarWrap = true;
  }
  function stepInfo(Nv) {
    const N = Nv || S.nav, st = N && N.st, steps = N && N.route && N.route.steps;
    if (!st) return {};
    const next = steps && steps[st.idx], after = steps && steps[st.idx + 1];
    return { distToStep: st.distToStep, nextKind: next ? String(next.kind || next.type || '') + ' ' + String(next.modifier || '') : '', gapNext: next && after && isFinite(after.along - next.along) ? after.along - next.along : null, offRoute: st.onRoute === false };
  }
  function ensureHud() {
    let h = $('#radarhud');
    if (!h) { h = document.createElement('div'); h.id = 'radarhud'; h.className = 'hidden'; h.setAttribute('aria-hidden', 'true'); h.innerHTML = '<div class="rh-v">0</div><div class="rh-u">KM/H</div><div class="rh-n"></div>'; ($('#app') || document.body).appendChild(h); }
    return h;
  }
  function setRadar(on) {
    if (on === radar) return;
    const m = $('#map'), app = $('#app'); if (!m || !app) return;
    m.classList.add('swap');
    setTimeout(() => {
      radar = on;
      m.classList.toggle('radar', on); app.classList.toggle('radar-on', on);
      ensureHud().classList.toggle('hidden', !on);
      try { MapView.map && MapView.map.resize(); } catch (e) { /* carte pas prête */ }
      if (S.me && RF.recenter) RF.recenter(); else if (S.me && MapView.easeTo) MapView.easeTo({ center: [S.me.lon, S.me.lat], duration: 0 });
      setTimeout(() => m.classList.remove('swap'), 60);
    }, 250);
  }
  RF.radarActive = () => radar;
  RF.setRadar = setRadar;
  /** o (tests) : { mode, nav, speed } remplacent l'état réel. */
  function tick(o) {
    o = o || {};
    const st = RF.settings || {}, now = Date.now(), mode = o.mode || S.mode, Nv = o.nav || S.nav, v = o.speed != null ? o.speed : S.me ? S.me.speed || 0 : 0, si = stepInfo(Nv);
    const alertOn = (() => { const b = $('#alertbanner'); return !!(b && !b.classList.contains('hidden')); })();
    // radar
    if (st.radarMode !== false && mode === 'nav' && Nv) {
      const full = wantFull({ nav: true, speed: v, distToStep: si.distToStep, nextKind: si.nextKind, gapNext: si.gapNext, offRoute: si.offRoute, overview: !!Nv.overview, walk: !!Nv.walk || !!S.walking, sinceTouch: now - lastTouch });
      const want = !full;
      if (want !== radar) {
        if (pending !== want) { pending = want; pendingAt = now; }
        if (!want || now - pendingAt >= 3000) { setRadar(want); pending = null; }            // vers la grande carte : tout de suite
      } else pending = null;
      if (radar) {
        const h = ensureHud(), d = $('#hud-dist'), s = $('#hud-street');
        h.querySelector('.rh-v').textContent = String(Math.round(v * 3.6));
        h.querySelector('.rh-n').innerHTML = `${d ? (d.textContent || '').replace(/</g, '') : ''}<small>${s ? (s.textContent || '').replace(/</g, '') : ''}</small>`;
      }
    } else if (radar) setRadar(false);
    // HUD qui s'estompe
    const busy = !!document.querySelector('#search:not(.hidden),#dialog:not(.hidden),.panel-open,#layersheet:not(.hidden),#reportsheet:not(.hidden)') || !!($('#sheet') && !$('#sheet').classList.contains('hidden') && mode !== 'nav');
    const over = !!($('#speedbubble') && $('#speedbubble').classList.contains('over'));
    const dim = shouldDim({ off: st.hudFade === false, nav: mode === 'nav', speed: v, sinceTouch: now - lastTouch, busy, alert: alertOn, over, distToStep: si.distToStep });
    const app = $('#app'); if (app) { app.classList.toggle('hud-dim', dim); const sc = $('#speedcluster'); if (sc) sc.classList.toggle('over', over); }
  }
  RF.hudTick = tick;
  RF.hudTouch = (t) => { lastTouch = t != null ? t : Date.now(); };
  setInterval(() => { try { tick(RF._hudFake); } catch (e) { /* jamais bloquant */ } }, 1000);   // _hudFake : tests seulement

  /* réglages : deux cases dans « Affichage » */
  function ui() {
    const seg = document.getElementById('s-skin'); if (!seg || document.getElementById('s-radar')) return;
    const box = document.createElement('div');
    box.innerHTML = '<label class="check"><input id="s-radar" type="checkbox"> <span data-i18n="Mode radar en guidage : carte réduite hors manœuvres, en grand avant chaque manœuvre">Mode radar en guidage : carte réduite hors manœuvres, en grand avant chaque manœuvre</span></label>' +
      '<label class="check"><input id="s-hudfade" type="checkbox"> <span data-i18n="Estomper les boutons après 5 s sans toucher (en roulant)">Estomper les boutons après 5 s sans toucher (en roulant)</span></label>';
    (seg.closest('label') || seg).after(box);
    [['s-radar', 'radarMode'], ['s-hudfade', 'hudFade']].forEach(([id, k]) => {
      const cb = document.getElementById(id); cb.checked = RF.settings[k] !== false;
      cb.onchange = () => { RF.settings[k] = cb.checked; RF.saveSettings && RF.saveSettings(); tick(); };
    });
  }
  (function boot(n) { ui(); if (!document.getElementById('s-radar') && n < 20) setTimeout(() => boot(n + 1), 1500); })(0);
})(typeof window !== 'undefined' ? window : globalThis);

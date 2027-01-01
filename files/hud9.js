/* RoadFusion Pulse 9.0 / 9.1 — affichages SANS CAMÉRA (module 1) : HUD cockpit « Sci-Fi » et mode Ghost.
 * Aucun appel à la caméra ici. Sobriété : mise à jour 1 fois par seconde, aucune ombre ni flou, animations en
 * transform / opacity seulement ; la carte reste plafonnée à 30 images/s (perf.js), 2 images/s en mode Ghost.
 *
 *  • HUD cockpit (Réglages › Affichage) : bandeau cyan / violet pendant le guidage — vitesse, Éco-Score (calculé sur
 *    le téléphone à partir des freinages, accélérations et excès de vitesse), prochaine manœuvre et sa distance.
 *  • Mode Ghost (bouton 👻 de la barre de guidage) : écran noir absolu (pixels éteints sur l'écran OLED du S26),
 *    seulement la prochaine manœuvre et la distance en blanc fin au centre, plus l'alerte en cours. Les consignes
 *    vocales, l'audioguide et les alertes continuent. Un appui n'importe où rallume l'interface complète.
 *    Sécurité : l'écran ne s'éteint pas (le guidage garde l'écran allumé) ; à l'arrivée, Ghost se ferme tout seul.
 */
(function () {
  'use strict';
  if (!window.RF || !window.UI) return;
  const RF = window.RF, S = RF.S, settings = RF.settings, { $, esc, fmtDist } = UI;
  const T = (s) => (RF.t ? RF.t(s) : s);

  /* ---------------- HUD cockpit ---------------- */
  function hudEl() {
    let el = $('#scifi');
    if (!el) {
      el = document.createElement('div'); el.id = 'scifi'; el.className = 'hidden';
      el.innerHTML = '<div class="sf-cell sf-speed"><b id="sf-v">0</b><small>km/h</small></div><div class="sf-cell sf-eco"><b id="sf-eco">100</b><small>ÉCO</small></div><div class="sf-cell sf-next"><span id="sf-ico"></span><b id="sf-d">—</b></div>';
      $('#app').appendChild(el);
    }
    return el;
  }
  RF.scifiUpdate = function (me) {
    const on = settings.scifiHud === true && S.mode === 'nav';
    const el = hudEl(); el.classList.toggle('hidden', !on);
    $('#app').classList.toggle('scifi-on', on);
    if (on) {
      const st = S.nav && S.nav.st, v = Math.round(((me && me.speed) || 0) * 3.6), eco = RF.ecoScore ? RF.ecoScore() : 100;
      const set = (id, t) => { const x = $('#' + id); if (x && x.textContent !== String(t)) x.textContent = t; };
      set('sf-v', v); set('sf-eco', eco);
      $('#sf-eco').parentNode.className = 'sf-cell sf-eco ' + (eco >= 80 ? 'good' : eco >= 60 ? 'mid' : 'low');
      if (st && st.step) { set('sf-d', st.step.kind === 'arrive' && st.distToStep < 25 ? T('Arrivée') : fmtDist(st.distToStep)); const ico = $('#sf-ico'); const k = st.step.kind + ':' + Math.round((st.step.angle || 0) / 15); if (ico._k !== k) { ico._k = k; ico.innerHTML = UI.maneuverSvg(st.step, 30); } }
    }
    if (ghostOn) ghostUpdate();
  };

  /* ---------------- mode Ghost ---------------- */
  let ghostOn = false;
  function ghostUpdate() {
    const g = $('#ghost'); if (!g) return;
    const st = S.nav && S.nav.st;
    const line1 = st && st.step ? (st.step.kind === 'arrive' && st.distToStep < 25 ? T('Vous êtes arrivé') : fmtDist(st.distToStep)) : '—';
    const line2 = st && st.step ? (st.step.text || '') : (S.mode === 'nav' ? '' : T('Touchez l’écran pour revenir'));
    const b = $('#alertbanner'), alert = b && !b.classList.contains('hidden') ? b.textContent.trim().slice(0, 90) : '';
    const set = (id, t) => { const x = $('#' + id); if (x && x.textContent !== t) x.textContent = t; };
    set('gh-d', line1); set('gh-t', line2); set('gh-a', alert);
    if (S.nav && S.nav.arrived) RF.ghost(false);
  }
  RF.ghost = function (on) {
    on = on == null ? !ghostOn : !!on;
    if (on === ghostOn) return ghostOn;
    ghostOn = on;
    let g = $('#ghost');
    if (on) {
      if (!g) {
        g = document.createElement('div'); g.id = 'ghost'; g.setAttribute('role', 'button'); g.setAttribute('aria-label', T('Touchez l’écran pour revenir'));
        g.innerHTML = '<div id="gh-d"></div><div id="gh-t"></div><div id="gh-a"></div>';
        g.addEventListener('click', () => RF.ghost(false));
        document.body.appendChild(g);
      }
      g.classList.add('show');
      if (window.Perf) Perf.ghost = true;
      ghostUpdate();
      clearInterval(g._t); g._t = setInterval(ghostUpdate, 1000);
      RF.log && RF.log('ghost', 'écran noir');
    } else if (g) {
      g.classList.remove('show'); clearInterval(g._t);
      if (window.Perf) Perf.ghost = false;
      try { MapView.map && MapView.map.triggerRepaint(); } catch (e) { /* ignoré */ }
    }
    return ghostOn;
  };
  RF.ghostActive = () => ghostOn;
  function button() {
    const nb = $('#navbar'); if (!nb || $('#nav-ghost')) return;
    const b = document.createElement('button'); b.className = 'round'; b.id = 'nav-ghost'; b.setAttribute('aria-label', T('Mode Ghost (écran noir)')); b.title = 'Ghost';
    b.innerHTML = '<span style="font-size:20px">👻</span>';
    b.onclick = (e) => { e.stopPropagation(); RF.ghost(true); };
    nb.insertBefore(b, $('#nav-stop'));
  }
  button();
  // fin du guidage : on rallume
  const stop0 = RF.stopNav;
  RF.stopNav = function () { if (ghostOn) RF.ghost(false); const el = $('#scifi'); if (el) el.classList.add('hidden'); $('#app').classList.remove('scifi-on'); return stop0.apply(this, arguments); };
})();

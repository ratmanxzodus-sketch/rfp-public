/* RoadFusion Pulse 11.0 — météo toujours affichée, sans appuyer sur rien.
 *  • Pastille en bas à gauche : météo ici (icône, température, conditions) et, dès qu'une destination est choisie,
 *    la météo prévue à l'ARRIVÉE, à l'heure d'arrivée (Open-Meteo, prévision horaire).
 *  • Une annonce vocale au départ seulement si le temps à l'arrivée est mauvais (pluie forte, neige, verglas, orage, brouillard).
 *  • Le radar de pluie n'a plus de bouton sur la carte : on l'ouvre en touchant la pastille (ou Calques › Radar de pluie).
 * Anti-surchauffe : une requête météo d'arrivée toutes les 20 min au plus (ou quand la destination change), pas d'animation.
 * Une application web ne peut pas lire l'appli Météo de Samsung : les données viennent d'Open-Meteo (mêmes modèles Météo-France / ECMWF).
 */
(function (root) {
  'use strict';
  /** Index de l'heure de prévision la plus proche de l'heure d'arrivée (heures en secondes Unix). */
  function hourAt(times, etaMs) {
    if (!times || !times.length) return -1;
    const t = etaMs / 1000; let best = 0;
    for (let i = 1; i < times.length; i += 1) if (Math.abs(times[i] - t) < Math.abs(times[best] - t)) best = i;
    return Math.abs(times[best] - t) <= 2 * 3600 ? best : -1;
  }
  const BAD = [45, 48, 56, 57, 65, 66, 67, 71, 73, 75, 77, 81, 82, 85, 86, 95, 96, 99];
  const api = { hourAt, BAD };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Meteo11 = api;
  if (typeof window === 'undefined' || !window.RF || !window.UI) return;

  const RF = window.RF, S = RF.S, { $, esc } = UI;
  const T = (x) => (RF.t ? RF.t(x) : x);
  const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');
  const hhmm = (ms) => { const d = new Date(ms); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  let dest = null, busy = false, saidFor = '';

  function etaMs() {
    if (S.nav && S.nav.st && isFinite(S.nav.st.remDur)) return Date.now() + S.nav.st.remDur * 1000;
    const r = S.routes && S.routes[S.routeIdx || 0];
    return r && isFinite(r.dur) ? Date.now() + r.dur * 1000 : null;
  }
  const destKey = (d) => d ? d.lat.toFixed(3) + ',' + d.lon.toFixed(3) : '';

  async function fetchDest() {
    const d = S.dest, eta = etaMs();
    if (!d || !eta || busy || (RF.settings && RF.settings.weatherOn === false) || !navigator.onLine) return;
    const k = destKey(d);
    if (dest && dest.key === k && Date.now() - dest.at < 20 * 60e3 && Math.abs(dest.eta - eta) < 45 * 60e3) return;
    busy = true;
    try {
      const u = `https://api.open-meteo.com/v1/forecast?latitude=${d.lat.toFixed(3)}&longitude=${d.lon.toFixed(3)}&hourly=temperature_2m,weather_code,precipitation_probability&forecast_days=3&timeformat=unixtime&timezone=auto`;
      const j = await window.Sources.jfetch(u, {}, 12000), h = j.hourly || {}, i = hourAt(h.time, eta);
      if (i < 0) { dest = null; return; }
      const code = +h.weather_code[i], wx = (RF.WX && RF.WX[code]) || ['🌡️', ''];
      dest = { key: k, at: Date.now(), eta, name: (d.name || '').split(',')[0], code, ico: wx[0], label: wx[1], temp: Math.round(h.temperature_2m[i]), pop: h.precipitation_probability ? h.precipitation_probability[i] : null };
      render(); announce();
    } catch (e) { /* hors ligne : on réessaie au prochain passage */ } finally { busy = false; }
  }
  function announce() {
    if (!dest || !S.nav || saidFor === dest.key || !BAD.includes(dest.code)) return;
    saidFor = dest.key;
    const txt = `${T('À l’arrivée')}${dest.name ? ', ' + dest.name : ''}, ${T('vers')} ${hhmm(dest.eta).replace(':', ' h ')} : ${T(dest.label)}, ${dest.temp} ${T('degrés')}.`;
    window.Speech && Speech.speak(txt, { interrupt: false });
  }
  /** Pastille météo : ici + arrivée. */
  function render() {
    const el = $('#wx'); if (!el) return;
    if (RF.settings && RF.settings.weatherOn === false) { el.classList.add('hidden'); return; }
    const w = S.weather, rows = [];
    if (w && isFinite(w.temp)) {
      const wx = (RF.WX && RF.WX[w.code]) || ['🌡️', w.label || ''];
      rows.push(`<div class="wx-r"><span class="wx-i">${wx[0]}</span><b>${w.temp}°C</b><span class="wx-l">${esc(cap(T(wx[1] || w.label || '')))}</span></div>`);
    }
    const showDest = dest && S.dest && dest.key === destKey(S.dest);
    if (showDest) {
      const pop = dest.pop != null && dest.pop >= 30 ? ` · 💧${dest.pop}%` : '';
      rows.push(`<div class="wx-r wx-d"><span class="wx-i">🏁</span><span class="wx-l">${esc(T('Arrivée'))} ${hhmm(dest.eta)}</span><span class="wx-i">${dest.ico}</span><b>${dest.temp}°C</b><span class="wx-l">${esc(cap(T(dest.label)))}${pop}</span></div>`);
    }
    if (!rows.length) return;
    el.innerHTML = rows.join('');
    el.classList.remove('hidden'); el.classList.add('wx2');
    el.title = T('Toucher : radar de pluie');
  }
  RF.renderWx = render;
  RF.weatherDest = () => dest;
  function init() {
    const el = $('#wx');
    if (el && !el._tap) { el._tap = true; el.setAttribute('role', 'button'); el.onclick = () => RF.setRain && RF.setRain(!(document.getElementById('rain-tag'))); }
    const b = $('#btn-rain'); if (b) b.remove();                      // plus de bouton radar sur la carte
  }
  setTimeout(init, 1500);
  setInterval(() => { try { init(); fetchDest(); render(); } catch (e) { /* jamais bloquant */ } }, 15e3);
})(typeof window !== 'undefined' ? window : globalThis);

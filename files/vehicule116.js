/* RoadFusion Pulse 11.6 — type de motorisation : électrique, diesel, hybride ou essence (réglage propre à chaque téléphone).
 * Électrique : autonomie, plan de recharge, bornes (comme avant). Thermique / hybride : carburant par défaut, prix à la pompe,
 * stations-service, conseils adaptés (frein moteur, récupération hybride). Aucune donnée n'est partagée entre téléphones. */
(function (root) {
  'use strict';
  const ENERGIES = {
    ev: { icon: '⚡', label: 'Électrique', fuel: null },
    diesel: { icon: '⛽', label: 'Diesel', fuel: 'Gazole' },
    hybrid: { icon: '🔋', label: 'Hybride', fuel: 'E10' },
    petrol: { icon: '⛽', label: 'Essence', fuel: 'E10' },
  };
  const PETROL = ['E10', 'SP95', 'SP98', 'E85', 'GPLc'], DIESEL = ['Gazole'];
  /** carburant cohérent avec la motorisation (on garde le choix précédent s'il convient) */
  function fuelFor(energy, cur) {
    if (energy === 'diesel') return 'Gazole';
    if (energy === 'petrol' || energy === 'hybrid') return PETROL.includes(cur) ? cur : 'E10';
    return cur || 'Gazole';
  }
  /** description courte pour l'IA (conseils de conduite) */
  function describe(energy, name) {
    return energy === 'ev' ? `une voiture électrique${name ? ' ' + name : ''}` : energy === 'hybrid' ? 'une voiture hybride (essence + batterie)'
      : energy === 'diesel' ? 'une voiture diesel' : 'une voiture essence';
  }
  const api = { ENERGIES, PETROL, DIESEL, fuelFor, describe };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Energy = api;
  if (typeof window === 'undefined' || !window.RF) return;

  const RF = window.RF, settings = RF.settings, $ = (q) => document.querySelector(q);
  const T = (s) => (RF.t ? RF.t(s) : s);
  RF.energy = () => settings.energy || (settings.vehicle && settings.vehicle.enabled === false ? 'petrol' : 'ev');
  RF.energyLabel = () => describe(RF.energy(), settings.vehicle && settings.vehicle.name);

  function setEnergy(e) {
    if (!ENERGIES[e]) return;
    settings.energy = e;
    settings.vehicle.enabled = e === 'ev';
    if (e !== 'ev') settings.fuelType = fuelFor(e, settings.fuelType);
    RF.saveSettings();
    const cb = $('#v-enabled'); if (cb) { cb.checked = e === 'ev'; cb.dispatchEvent(new Event('change')); }
    render();
  }
  RF.setEnergy = setEnergy;

  function render() {
    const box = $('#v-energy'); if (!box) return;
    const e = RF.energy();
    box.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === e));
    const ev = e === 'ev';
    const bn = $('#v-chargers') && $('#v-chargers').nextElementSibling; if (bn && bn.classList.contains('note')) bn.id = 'v-evnote';
    ['#v-evonly', '#vehiclecard', '#v-chargers', '#v-evnote'].forEach((q) => { const el = $(q); if (el) el.classList.toggle('hidden', !ev); });
    const fc = $('#v-fuelcard'); if (!fc) return;
    fc.classList.toggle('hidden', ev);
    if (!ev) {
      const list = e === 'diesel' ? DIESEL : PETROL;
      const sel = $('#v-fuel'); sel.innerHTML = list.map((f) => `<option value="${f}"${f === settings.fuelType ? ' selected' : ''}>${f === 'E10' ? 'SP95-E10' : f}</option>`).join('');
      $('#v-fueltxt').textContent = e === 'hybrid'
        ? T('Hybride : prix du carburant et stations-service sur vos trajets ; dans les descentes, levez le pied pour recharger la batterie.')
        : T('Prix du carburant et stations-service les moins chères sur vos trajets ; le plan de recharge électrique est désactivé.');
    }
  }

  (function ui(n) {
    const panel = $('#panel-vehicle .pad'), odo = $('#odo-card');
    if (!panel || !odo) { if (n < 20) setTimeout(() => ui(n + 1), 500); return; }
    if ($('#v-energy')) return;
    const wrap = document.createElement('div');
    wrap.innerHTML = `<h3 class="v-h"><span data-i18n="Motorisation">Motorisation</span></h3>
      <div class="seg v-energy" id="v-energy" role="radiogroup" aria-label="Motorisation">${Object.keys(ENERGIES).map((k) => `<button type="button" role="radio" data-v="${k}">${ENERGIES[k].icon} <span data-i18n="${ENERGIES[k].label}">${ENERGIES[k].label}</span></button>`).join('')}</div>
      <div class="card hidden" id="v-fuelcard"><div class="t"><span>⛽ <span data-i18n="Carburant">Carburant</span></span><select id="v-fuel"></select></div>
        <div class="m" id="v-fueltxt"></div>
        <button class="btn primary" id="v-stations" style="width:100%;margin-top:8px"><span data-i18n="Stations-service autour de moi">Stations-service autour de moi</span></button></div>`;
    odo.after(...wrap.children);
    // tout ce qui ne concerne que l'électrique est regroupé
    const lead = odo.parentNode.querySelector('p.lead'), form = lead && lead.nextElementSibling;
    if (lead && form) { const g = document.createElement('div'); g.id = 'v-evonly'; lead.before(g); g.appendChild(lead); g.appendChild(form); }
    $('#v-energy').querySelectorAll('button').forEach((b) => (b.onclick = () => setEnergy(b.dataset.v)));
    $('#v-fuel').onchange = () => { settings.fuelType = $('#v-fuel').value; RF.saveSettings(); };
    $('#v-stations').onclick = () => { RF.showTab('map'); RF.showCategory && RF.showCategory('fuel'); };
    const cb = $('#v-enabled'); if (cb) cb.addEventListener('change', () => { const e = cb.checked ? 'ev' : (RF.energy() === 'ev' ? 'petrol' : RF.energy()); if (settings.energy !== e) { settings.energy = e; RF.saveSettings(); } render(); });
    render();
  })(0);
})(typeof window !== 'undefined' ? window : globalThis);

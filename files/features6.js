/* RoadFusion Pulse 6.0 — idées des GPS chinois (Amap / Baidu), adaptées : mémoire de stationnement, rappel de fatigue,
 * navigation en réalité augmentée (caméra), partage de trajet en direct. */
(function () {
  'use strict';
  const { $, esc, toast, dialog, Speech, store, fmtDist, fmtDur } = UI;
  const RF = window.RF, S = RF.S, settings = RF.settings, G = Geo;

  /* ---------- 1. Mémoire de stationnement ---------- */
  RF.parking = {
    get: () => store.get('parking.car', null),
    save(pos, auto) {
      const p = pos || S.me; if (!p) { toast('Position GPS indisponible'); return; }
      store.set('parking.car', { lat: p.lat, lon: p.lon, acc: p.acc || null, ts: Date.now(), auto: !!auto });
      MapView.setParked && MapView.setParked(this.get());
      RF.renderChips && RF.renderChips();
      if (!auto) { toast('🅿️ Place enregistrée'); Speech.vibrate(30); }
    },
    clear() { store.set('parking.car', null); MapView.setParked && MapView.setParked(null); RF.renderChips && RF.renderChips(); toast('Place oubliée'); },
    /** Itinéraire piéton vers la voiture. */
    goBack() {
      const c = this.get(); if (!c) { toast('Aucune place enregistrée'); return; }
      RF.previewTo({ name: 'Ma voiture', sub: 'Garée ' + UI.ageText(c.ts), lat: c.lat, lon: c.lon }, { walk: true });
    },
  };
  // pastilles de la carte : « Enregistrer ma place » / « Retour à ma voiture »
  const baseChips = RF.renderChips;
  RF.renderChips = function () {
    baseChips && baseChips();
    const box = $('#chips'), c = RF.parking.get();
    const mk = (ic, label, fn) => { const b = document.createElement('button'); b.className = 'chip'; b.innerHTML = `<span>${ic}</span>${esc(label)}`; b.onclick = fn; return b; };
    if (c) {
      const d = S.me ? ' · ' + fmtDist(G.haversine(S.me.lat, S.me.lon, c.lat, c.lon)) : '';
      const b = mk('🚗', 'Retour à ma voiture' + d, () => RF.parking.goBack());
      b.oncontextmenu = (e) => { e.preventDefault(); RF.parking.clear(); };
      box.insertBefore(b, box.children[2] || null);
    }
    box.insertBefore(mk('🅿️', 'Enregistrer ma place', () => RF.parking.save()), box.children[c ? 3 : 2] || null);
  };
  RF.renderChips();

  /* ---------- 2. Rappel de fatigue : 2 h de conduite continue, puis toutes les 30 min ---------- */
  const drive = Object.assign({ since: 0, last: 0, warned: 0 }, store.get('fatigue', {}));
  function fatigueTick(me) {
    if (settings.fatigue === false || !me) return;
    const now = Date.now(), kmh = (me.speed || 0) * 3.6;
    if (kmh > 15) {
      if (!drive.since || now - drive.last > 15 * 60e3) { drive.since = now; drive.warned = 0; }   // pause ≥ 15 min : compteur remis à zéro
      drive.last = now;
    }
    if (!drive.since || now - drive.last > 60e3) return;
    const elapsed = now - drive.since;
    const due = elapsed >= 2 * 3600e3 && (!drive.warned || now - drive.warned >= 30 * 60e3);
    if (due) {
      drive.warned = now;
      const h = Math.floor(elapsed / 3600e3), m = Math.round((elapsed % 3600e3) / 60e3);
      RF.banner(`<span style="font-size:22px">☕</span><span>Vous conduisez depuis ${h} h ${m ? m + ' min' : ''} — faites une pause</span>`, true, 15000);
      Speech.beep(660); Speech.speak(`Vous conduisez depuis ${h} heure${h > 1 ? 's' : ''}${m >= 5 ? ` et ${m} minutes` : ''}. Pensez à faire une pause d’au moins quinze minutes.`, { interrupt: false });
      RF.log('fatigue', `${h} h ${m} min de conduite`);
    }
    if (now - (drive.saved || 0) > 30000) { drive.saved = now; store.set('fatigue', drive); }
  }
  RF.drivingTime = () => (drive.since && Date.now() - drive.last < 15 * 60e3 ? drive.last - drive.since : 0);

  /* ---------- 3. Navigation en réalité augmentée ---------- */
  let arStream = null;
  RF.ar = {
    async open() {
      if (!S.nav) { toast('Lancez d’abord un guidage'); return; }
      const ok = await dialog({ title: 'Navigation en réalité augmentée', text: 'La caméra filme la route et la prochaine direction s’affiche par-dessus. Téléphone fixé sur un support, caméra vers la route : ne le tenez jamais en main en conduisant.', buttons: [{ label: 'Annuler', value: false }, { label: 'Activer', value: true, kind: 'primary' }] });
      if (!ok) return;
      try {
        arStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
        const v = $('#arvideo'); v.srcObject = arStream; await v.play().catch(() => {});
        $('#arview').classList.remove('hidden'); UI.Back.push('ar', () => RF.ar.close(true));
        if (S.nav.st) this.update(S.nav.st);
        // 9.0 (module 2, à la demande) : la caméra s'éteint toute seule après 15 s (chaleur, batterie)
        clearTimeout(this._off); this._off = setTimeout(() => { if (arStream) { RF.ar.close(); toast(RF.t ? RF.t('Réalité augmentée coupée (15 s)') : 'Réalité augmentée coupée (15 s)', 2200); } }, 15000);
      } catch (e) { toast('Caméra indisponible : ' + (e.message || e.name), 4000); }
    },
    close(fromBack) {
      clearTimeout(this._off);
      if (arStream) arStream.getTracks().forEach((t) => t.stop());
      arStream = null; $('#arview').classList.add('hidden');
      if (!fromBack && UI.Back.has('ar')) UI.Back.drop('ar');
    },
    update(st) {
      if (!arStream || !st || !st.step) return;
      const step = st.step, a = step.kind === 'arrive' ? 0 : Math.max(-150, Math.min(150, step.angle || 0));
      const near = st.distToStep < 300;
      $('#ar-arrow').style.transform = `perspective(600px) rotateX(58deg) rotate(${near ? a : 0}deg)`;
      $('#ar-arrow').classList.toggle('turn', near && Math.abs(a) > 15);
      $('#ar-dist').textContent = step.kind === 'arrive' && st.distToStep < 25 ? 'Arrivée' : fmtDist(st.distToStep);
      $('#ar-text').textContent = step.text || '';
      $('#ar-speed').textContent = Math.round((st.speed || 0) * 3.6) + (S.curLimit ? ' / ' + S.curLimit : '') + ' km/h';
    },
  };

  /* ---------- 4. Partage de trajet en direct (relais public ntfy.sh, lien aléatoire) ----------
   * Toutes les minutes (ou 500 m) un message est publié sur un canal secret de ntfy.sh : position (lien carte),
   * distance et heure d'arrivée. Le proche ouvre le lien reçu par SMS et voit les mises à jour arriver en direct.
   * Arrêt : bouton, fin du guidage, ou au bout de 6 h. */
  let share = null;
  const rnd = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('');
  function shareUrl(topic) { return 'https://ntfy.sh/' + topic; }
  async function publish(text) {
    if (!share) return;
    try {
      // titre passé en paramètre d'URL (les en-têtes HTTP n'acceptent pas les accents) ; requête simple, sans pré-vérification CORS
      const r = await fetch(shareUrl(share.topic) + '?title=' + encodeURIComponent('RoadFusion Pulse — trajet en direct') + '&tags=car', { method: 'POST', body: text });
      if (r.ok) share.lastOk = Date.now(); else RF.log('partage', 'refusé par le relais (' + r.status + ')');
    }
    catch (e) { RF.log('partage', 'envoi impossible (réseau)'); }
  }
  function message(me) {
    const t = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    const map = `https://www.openstreetmap.org/?mlat=${me.lat.toFixed(5)}&mlon=${me.lon.toFixed(5)}#map=15/${me.lat.toFixed(5)}/${me.lon.toFixed(5)}`;
    const N = S.nav, st = N && N.st;
    const eta = st ? ` · arrivée prévue ${UI.fmtClock(Date.now() + st.remDur * 1000)} (${fmtDist(st.remDist)} restants)` : '';
    return `📍 ${t}${eta} · ${Math.round((me.speed || 0) * 3.6)} km/h\n${map}`;
  }
  RF.share = {
    active: () => !!share,
    async start() {
      if (share) return this.stop();
      const ok = await dialog({ title: 'Partager mon trajet en direct', html: '<p>Un lien secret est créé. La personne qui l’ouvre voit votre position, votre vitesse et votre heure d’arrivée, mises à jour chaque minute, jusqu’à ce que vous arrêtiez le partage (ou la fin du guidage).</p><p class="note">Relais public gratuit ntfy.sh : les messages y restent environ 12 h. Ne partagez le lien qu’avec des personnes de confiance.</p>', buttons: [{ label: 'Annuler', value: false }, { label: 'Partager', value: true, kind: 'primary' }] });
      if (!ok) return;
      share = { topic: 'rf-' + rnd(22), t0: Date.now(), last: 0, lat: 0, lon: 0 };
      const url = shareUrl(share.topic);
      $('#btn-share').classList.add('on');
      if (S.me) { share.last = Date.now(); share.lat = S.me.lat; share.lon = S.me.lon; publish('🚗 Début du partage. ' + message(S.me)); }
      const body = `Suis mon trajet en direct sur RoadFusion Pulse : ${url}`;
      try { if (navigator.clipboard) navigator.clipboard.writeText(url).catch(() => {}); } catch (e) { /* ignoré */ }
      const go = await dialog({ title: 'Lien prêt', html: `<p style="word-break:break-all"><b>${esc(url)}</b></p><p class="note">Copié dans le presse-papiers.</p>`, buttons: [{ label: 'Fermer', value: false }, { label: 'Envoyer par SMS', value: true, kind: 'primary' }] });
      if (go) location.href = 'sms:?body=' + encodeURIComponent(body);
      RF.log('partage', 'démarré');
    },
    stop() {
      if (!share) return;
      publish('🏁 Fin du partage de trajet.');
      share = null; $('#btn-share').classList.remove('on'); toast('Partage arrêté');
    },
    tick(me) {
      if (!share || !me) return;
      const now = Date.now();
      if (now - share.t0 > 6 * 3600e3) { this.stop(); return; }
      if (now - share.last >= 60000 || G.haversine(me.lat, me.lon, share.lat, share.lon) > 500) {
        share.last = now; share.lat = me.lat; share.lon = me.lon; publish(message(me));
      }
    },
  };

  /* ---------- branchements ---------- */
  $('#btn-share').onclick = () => RF.share.start();
  $('#btn-ar').onclick = () => RF.ar.open();
  $('#ar-close').onclick = () => RF.ar.close();
  RF.features6Tick = function (me, st) {
    fatigueTick(me); RF.share.tick(me);
    if (st) RF.ar.update(st);
  };
  RF.onNavEnd6 = function (opts) {
    if (RF.ar) RF.ar.close();
    if (share) RF.share.stop();
    // arrivée en voiture : la place est retenue automatiquement (sauf trajet à pied)
    if (opts && opts.arrived && !S.walking && settings.autoPark !== false && S.me) RF.parking.save(S.me, true);
  };
  if (RF.parking.get() && MapView.setParked) MapView.setParked(RF.parking.get());
})();

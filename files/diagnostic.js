/* RoadFusion Pulse 12.5.16 — diagnostic du stockage (Réglages › Mises à jour et état › « 📊 Stockage »).
   Place utilisée (contes, actualités, voix hmong, caches), compteurs (contes, devinettes jamais posées, articles),
   dernières synchros, et « 🧹 Vider le cache » : efface seulement les caches re-téléchargeables (cartes, recherches,
   journal), JAMAIS les réglages, les mémoires d'écoute, le pack des contes, la voix hmong ni les actualités. */
(function (root) {
  'use strict';
  const mo = (b) => (b >= 1e6 ? (b / 1e6).toFixed(1).replace('.', ',') + ' Mo' : Math.max(0, Math.round(b / 1e3)) + ' Ko');
  const ago = (t, now) => { if (!t) return 'jamais'; const h = (now - t) / 3600e3; return h < 1 ? 'il y a ' + Math.max(1, Math.round(h * 60)) + ' min' : h < 48 ? 'il y a ' + Math.round(h) + ' h' : 'il y a ' + Math.round(h / 24) + ' j'; };

  /** Collecte tout (asynchrone, rien de bloquant). Renvoie des lignes [titre, valeur]. */
  async function collect(now) {
    now = now || Date.now();
    const RF = root.RF || {}, UI = root.UI || {}, st = UI.store, rows = [];
    try { const e = await navigator.storage.estimate(); rows.push(['Place utilisée par l’app', mo(e.usage || 0) + (e.quota ? ' sur ' + mo(e.quota) + ' permis' : '')]); } catch (e) { /* ignoré */ }
    const sz = root.BigStore && root.BigStore.sizes ? await root.BigStore.sizes() : {};
    const f = (k) => sz[k] || { n: 0, bytes: 0 };
    rows.push(['Contes téléchargés (en plus de ceux livrés avec l’APK)', f('pk').n + ' fichiers · ' + mo(f('pk').bytes)]);
    if (f('cc').n) rows.push(['Contes de ma clé Gemini', f('cc').n + ' morceaux · ' + mo(f('cc').bytes)]);
    rows.push(['Caches (cartes, recherches, journal)', f('cache').n + f('jr').n + ' éléments · ' + mo(f('cache').bytes + f('jr').bytes)]);
    if (st && st.lsSize) rows.push(['Réglages et mémoires', mo(st.lsSize() * 2)]);
    if (RF.newsArticles) rows.push(['Articles d’actualité gardés', RF.newsArticles().length + ' (800 au plus, 10 jours)']);
    if (RF.hmnRecCount) rows.push(['Voix hmong du guidage', RF.hmnRecCount() + ' / ' + RF.hmnRecTotal + ' morceaux']);
    if (RF.contesPack) { try { const av = await RF.contesPack.available(); rows.push(['Contes disponibles', av.filter((c) => !/~classique$/.test(c.id)).length + ' (dont ' + av.filter((c) => c.cat === 'hmong').length + ' hmong)']); } catch (e) { /* ignoré */ } }
    if (RF.devinettes && RF.devinettes.lib && st) {
      const told = st.get('dev.told', {}) || {}, nq = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
      const neuves = (c) => new Set(RF.devinettes.lib(c).filter((d) => !told[c + ':' + nq(d.q)]).map((d) => nq(d.q))).size;
      const durs = RF.devinettes.hard && RF.devinettes.riddleLevel ? new Set(RF.devinettes.lib('enfants').filter((d) => !told['enfants:' + nq(d.q)] && RF.devinettes.hard('enfants', d)).map((d) => nq(d.q))).size : null;
      const lvl = durs !== null && RF.devinettes.riddleLevel ? String(RF.devinettes.riddleLevel()).replace('.5', ' ans ½').replace(/^(\d+)$/, '$1 ans') : '';
      rows.push(['Devinettes jamais posées', neuves('enfants') + ' enfants' + (lvl ? ' (dont ' + durs + ' du niveau ' + lvl + ')' : '') + ' · ' + neuves('adultes') + ' adultes']);
    }
    if (st) {
      let ota = 0; try { ota = +root.localStorage.getItem('rf.ota.lastAt') || 0; } catch (e) { /* ignoré */ }
      rows.push(['Dernière recherche de mise à jour', ago(ota, now)]);
      rows.push(['Dernières actualités', ago(st.get('news.lastRun', 0), now) + (st.get('news.packAt', 0) ? ' (dossier du robot ' + ago(st.get('news.packAt', 0), now) + ')' : '')]);
      rows.push(['Dernières devinettes du robot', ago(st.get('jeux.at', 0), now)]);
      rows.push(['Pack des contes vérifié', ago(st.get('pk.checkAt', 0), now)]);
    }
    return rows;
  }
  /** Vide les caches re-téléchargeables. Jamais : réglages, mémoires, contes, voix hmong, actualités. */
  async function clear() {
    const r = root.BigStore && root.BigStore.clearCache ? await root.BigStore.clearCache(/^(pk|cc):/) : { n: 0, bytes: 0 };
    let ls = 0;
    try { const st = (root.UI || {}).store; if (st && st.freeSpace) ls = st.freeSpace(Infinity, ''); } catch (e) { /* ignoré */ }
    return { n: r.n, bytes: r.bytes + ls * 2 };
  }

  function ui() {
    if (document.getElementById('s-diag')) return true;
    const anchor = document.getElementById('s-backup') || document.getElementById('s-otasec'); if (!anchor) return false;
    const box = document.createElement('div'); box.id = 's-diag'; box.style.marginTop = '10px';
    box.innerHTML = '<div style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn small" id="s-dg-show">📊 Stockage</button><button class="btn small" id="s-dg-clear">🧹 Vider le cache</button></div><div id="s-dg-box" class="m hidden" style="margin-top:6px"></div>';
    anchor.parentNode.insertBefore(box, anchor.nextSibling);
    const out = document.getElementById('s-dg-box');
    const draw = async () => { out.classList.remove('hidden'); out.textContent = 'Mesure…'; const rows = await collect(); out.innerHTML = rows.map(([t, v]) => '<div style="margin:3px 0"><b>' + t + '</b> : ' + String(v).replace(/[<>&]/g, '') + '</div>').join(''); };
    document.getElementById('s-dg-show').onclick = () => { if (!out.classList.contains('hidden') && out.dataset.open) { out.classList.add('hidden'); out.dataset.open = ''; return; } out.dataset.open = '1'; draw(); };
    document.getElementById('s-dg-clear').onclick = async (ev) => {
      const b = ev.currentTarget;
      if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = '🧹 Confirmer (cartes, recherches)'; setTimeout(() => { b.dataset.sure = ''; b.textContent = '🧹 Vider le cache'; }, 5000); return; }
      b.dataset.sure = ''; b.textContent = '🧹 Vider le cache';
      const r = await clear();
      out.dataset.open = '1'; await draw();
      out.insertAdjacentHTML('afterbegin', '<div style="margin:3px 0">✓ Cache vidé : ' + mo(r.bytes) + ' libérés (réglages, mémoires, contes et actualités gardés).</div>');
    };
    return true;
  }
  root.RFP_DIAG = { collect, clear };
  if (root.RF) root.RF.diag = root.RFP_DIAG;
  if (typeof document !== 'undefined' && document.getElementById) (function boot(n) { if (!ui() && n < 40) setTimeout(() => boot(n + 1), 1500); })(0);
})(typeof window !== 'undefined' ? window : globalThis);

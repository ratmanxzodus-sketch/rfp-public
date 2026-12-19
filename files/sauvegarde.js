/* RoadFusion Pulse 12.5.15 — sauvegarde locale (JSON) des réglages et de l'historique d'écoute.
   Réglages › Mises à jour et état › « 💾 Sauvegarder » : le texte de la sauvegarde s'affiche, avec « Copier »
   (à coller dans une note, un e-mail à soi-même, Google Drive…) et « Télécharger » (fichier .json, si le téléphone l'accepte).
   « 📥 Restaurer » : coller la sauvegarde, vérifier, puis l'app redémarre avec tout.
   Ce qui est sauvegardé : réglages, langue, lieux, contes/devinettes/mots déjà écoutés, âge des enfants, réglages du journal,
   récents, stationnement… (les « clés précieuses » du stockage). Pas les caches (re-téléchargeables).
   Les clés API (Gemini, OpenAI, DeepSeek, TomTom, HERE, Open Charge Map) ne sont incluses que si on coche la case. */
(function (root) {
  'use strict';
  const FMT = 'roadfusion-sauvegarde', V = 1;
  // ce qui ne doit jamais être restauré : état des mises à jour, code d'accès, rapports, voix du robot, ancienne clé de dépôt
  const NEVER = /^(rf\.ota\.|rfp\.acces|rfp\.err\.|rfp\.hmnrobot|rf\.reports|rf\.store\.)/;
  const KEEP = /^(rfp\.|rf\.(conte\.|hmong\.|dev\.|kids\.|journal\.(region|sport|radio|vac|pins|tr|ics)\b|settings|lang|narr\.|patrimoine\.|disc\.|world\.|ag\.|copilot\.|tips\.|kb\.places|recents|odo|sync\.id|convoy|parking|noentry|ignored|visible|skin|trip|fatigue|mk\.))/;
  const SECRET_FIELDS = ['tomtom', 'here', 'ocmKey'];

  function strip(settings) {
    const s = JSON.parse(JSON.stringify(settings || {}));
    for (const k of Object.keys(s)) {
      if (SECRET_FIELDS.includes(k)) s[k] = '';
      else if (s[k] && typeof s[k] === 'object' && !Array.isArray(s[k]) && 'key' in s[k]) s[k].key = '';
    }
    return s;
  }
  /** Fabrique la sauvegarde (objet). withKeys : inclure les clés API. */
  function make(withKeys, ls) {
    ls = ls || root.localStorage;
    const data = {};
    for (let i = 0; i < ls.length; i++) {
      const k = ls.key(i);
      if (!k || NEVER.test(k) || !KEEP.test(k)) continue;
      let v = ls.getItem(k);
      if (k === 'rf.settings' && !withKeys) { try { v = JSON.stringify(strip(JSON.parse(v))); } catch (e) { continue; } }
      if (k === 'rf.ota.key') continue;
      data[k] = v;
    }
    return { fmt: FMT, v: V, at: new Date().toISOString(), app: (root.RF && root.RF.VERSION) || '', keys: !!withKeys, data };
  }
  /** Vérifie une sauvegarde collée : renvoie { ok, n, why, data }. */
  function check(text) {
    let o;
    try { o = typeof text === 'string' ? JSON.parse(text.trim()) : text; } catch (e) { return { ok: false, why: 'Ce texte n’est pas une sauvegarde RoadFusion (format illisible).' }; }
    if (!o || o.fmt !== FMT || !o.data || typeof o.data !== 'object') return { ok: false, why: 'Ce texte n’est pas une sauvegarde RoadFusion.' };
    const data = {};
    for (const [k, v] of Object.entries(o.data)) {
      if (typeof k !== 'string' || typeof v !== 'string' || NEVER.test(k) || !KEEP.test(k) || v.length > 2e6) continue;
      if (k === 'rf.settings') { try { const s = JSON.parse(v); if (!s || typeof s !== 'object') continue; } catch (e) { continue; } }
      data[k] = v;
    }
    const n = Object.keys(data).length;
    return n ? { ok: true, n, data, at: o.at, app: o.app } : { ok: false, why: 'Sauvegarde vide.' };
  }
  /** Restaure : les clés API déjà sur ce téléphone sont gardées si la sauvegarde ne les contient pas. */
  function restore(text, ls) {
    ls = ls || root.localStorage;
    const c = check(text); if (!c.ok) return c;
    if (c.data['rf.settings']) {
      try {
        const mine = JSON.parse(ls.getItem('rf.settings') || '{}'), s = JSON.parse(c.data['rf.settings']);
        for (const k of Object.keys(s)) {
          if (SECRET_FIELDS.includes(k) && !s[k] && mine[k]) s[k] = mine[k];
          else if (s[k] && typeof s[k] === 'object' && 'key' in s[k] && !s[k].key && mine[k] && mine[k].key) s[k].key = mine[k].key;
        }
        c.data['rf.settings'] = JSON.stringify(s);
      } catch (e) { /* réglages illisibles : remplacés tels quels */ }
    }
    let n = 0;
    for (const [k, v] of Object.entries(c.data)) { try { ls.setItem(k, v); n += 1; } catch (e) { /* stockage plein */ } }
    return { ok: true, n };
  }

  function ui() {
    const sec = document.getElementById('s-otasec'); if (document.getElementById('s-backup')) return true; if (!sec) return false;
    const box = document.createElement('div'); box.id = 's-backup'; box.style.marginTop = '10px';
    box.innerHTML = '<div style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn small" id="s-bk-save">💾 Sauvegarder mes réglages</button><button class="btn small" id="s-bk-load">📥 Restaurer</button></div>' +
      '<label class="m" style="display:block;margin-top:6px"><input type="checkbox" id="s-bk-keys"> Inclure mes clés API (Gemini…) dans la sauvegarde</label>' +
      '<div id="s-bk-area" class="hidden" style="margin-top:6px"><textarea id="s-bk-text" rows="6" style="width:100%;font:12px monospace" spellcheck="false"></textarea>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px"><button class="btn small" id="s-bk-copy">📋 Copier</button><button class="btn small" id="s-bk-dl">⬇️ Télécharger</button><button class="btn small hidden" id="s-bk-apply">✅ Restaurer maintenant</button></div>' +
      '<div class="m" id="s-bk-note" style="margin-top:4px"></div></div>';
    sec.parentNode.insertBefore(box, sec.nextSibling);
    const $ = (id) => document.getElementById(id), area = $('s-bk-area'), ta = $('s-bk-text'), note = $('s-bk-note');
    $('s-bk-save').onclick = () => {
      const o = make($('s-bk-keys').checked);
      ta.value = JSON.stringify(o); area.classList.remove('hidden'); $('s-bk-apply').classList.add('hidden');
      note.textContent = Object.keys(o.data).length + ' éléments sauvegardés' + (o.keys ? ' (avec vos clés : gardez ce texte pour vous).' : ' (sans vos clés API).') + ' Copiez-le dans une note ou un e-mail à vous-même.';
    };
    $('s-bk-load').onclick = () => { ta.value = ''; area.classList.remove('hidden'); $('s-bk-apply').classList.remove('hidden'); note.textContent = 'Collez ici votre sauvegarde, puis « Restaurer maintenant ».'; ta.focus(); };
    $('s-bk-copy').onclick = () => { try { navigator.clipboard.writeText(ta.value).then(() => { note.textContent = '✓ Copié.'; }, () => { ta.select(); note.textContent = 'Copie impossible : appuyez longuement dans le texte › Tout sélectionner › Copier.'; }); } catch (e) { ta.select(); } };
    $('s-bk-dl').onclick = () => {
      try {
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([ta.value], { type: 'application/json' }));
        a.download = 'RoadFusion-sauvegarde-' + new Date().toISOString().slice(0, 10) + '.json'; document.body.appendChild(a); a.click(); a.remove();
        note.textContent = 'Si rien ne se télécharge, utilisez « Copier ».';
      } catch (e) { note.textContent = 'Téléchargement impossible ici : utilisez « Copier ».'; }
    };
    $('s-bk-apply').onclick = () => {
      const c = check(ta.value); if (!c.ok) { note.textContent = c.why; return; }
      const r = restore(ta.value);
      note.textContent = '✓ ' + r.n + ' éléments restaurés. Redémarrage…';
      setTimeout(() => { try { location.reload(); } catch (e) { /* ignoré */ } }, 1200);
    };
    return true;
  }
  root.RFP_BACKUP = { make, check, restore, strip };
  if (root.RF) root.RF.backup = root.RFP_BACKUP;
  if (typeof document !== 'undefined' && document.getElementById) (function boot(n) { if (!ui() && n < 40) setTimeout(() => boot(n + 1), 1500); })(0);
})(typeof window !== 'undefined' ? window : globalThis);

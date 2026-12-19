/* RoadFusion Pulse 11.8 — partager la voix hmong enregistrée par un ami.
 * 1. L'ami installe RFP, enregistre les phrases (Réglages › Langue › Voix hmong enregistrée), corrige le hmong au besoin (✏️),
 *    puis « Envoyer cette voix » : la voix part sur ntfy.sh (déjà utilisé pour la synchronisation) et un code de 6 lettres s'affiche.
 * 2. Sur le téléphone de la compagne : « Recevoir une voix », taper le code → tous les morceaux sont importés.
 * Le lien de téléchargement affiché permet aussi d'envoyer le fichier à Claude pour l'intégrer dans l'application
 * (www/voix-hmong.js : RFP_HMN_PACK, importé une fois au démarrage). ntfy.sh garde les fichiers quelques heures seulement. */
(function (root) {
  'use strict';
  const ALPH = 'abcdefghjkmnpqrstuvwxyz23456789';
  const code6 = () => Array.from({ length: 6 }, () => ALPH[Math.floor(Math.random() * ALPH.length)]).join('');
  const topicOf = (c) => 'rfp-voix-hmong-' + String(c || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  /** découpe un paquet { clips: {k: dataURL} } en parts d'au plus maxBytes (JSON) */
  function splitPack(pack, maxBytes) {
    const parts = [], base = { fmt: pack.fmt, v: pack.v, at: pack.at, by: pack.by, fixes: pack.fixes };
    let cur = Object.assign({}, base, { clips: {} }), size = 400;
    for (const [k, d] of Object.entries(pack.clips || {})) {
      if (size + d.length + k.length > maxBytes && Object.keys(cur.clips).length) { parts.push(cur); cur = Object.assign({}, base, { clips: {} }); size = 400; }
      cur.clips[k] = d; size += d.length + k.length + 8;
    }
    parts.push(cur);
    return parts.map((p, i) => Object.assign(p, { part: i + 1, parts: parts.length }));
  }
  function mergePacks(list) {
    const out = { fmt: 'rfp-hmnvoice', v: 1, clips: {}, fixes: {} };
    list.forEach((p) => { if (!p || p.fmt !== 'rfp-hmnvoice') return; Object.assign(out.clips, p.clips || {}); Object.assign(out.fixes, p.fixes || {}); out.by = out.by || p.by; out.at = Math.max(out.at || 0, p.at || 0); });
    return out;
  }
  const api = { code6, topicOf, splitPack, mergePacks };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.HmnShare = api;
  if (typeof window === 'undefined' || !window.RF) return;

  const RF = window.RF, UI = window.UI || {}, esc = UI.esc || ((s) => String(s));
  const NTFY = 'https://ntfy.sh/';
  const LS = 'rfp.hmnfix';
  const loadFix = () => { try { return JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch (e) { return {}; } };
  const saveFix = (o) => { try { localStorage.setItem(LS, JSON.stringify(o)); } catch (e) { /* ignoré */ } };
  RF.hmnFixes = loadFix;

  const toData = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
  const fromData = async (d) => { const r = await fetch(d); return r.blob(); };

  function sheet(html) {
    const el = RF.showSheet(`<div class="hv"><div class="sheet-head"><h3>🎙️ Suab Hmoob</h3><button class="round" id="hs-close" data-icon="close" aria-label="Fermer"></button></div>${html}</div>`);
    el.querySelector('#hs-close').onclick = () => RF.hideSheet();
    return el;
  }

  /** ✏️ corriger le hmong d'une phrase (gardé sur le téléphone et envoyé avec la voix) */
  RF.hmnEditFix = function (k, cur, back) {
    const el = sheet(`<p class="note">Sau kab lus Hmoob kom raug · Écrivez la phrase hmong correcte (elle sera envoyée avec la voix).</p>
      <input id="hs-fix" type="text" value="${esc(cur)}" style="width:100%;font-size:18px;padding:10px" autocomplete="off" spellcheck="false">
      <div class="hv-share"><button class="btn primary" id="hs-ok">OK</button><button class="btn" id="hs-back">↩</button></div>`);
    el.querySelector('#hs-ok').onclick = () => { const v = el.querySelector('#hs-fix').value.trim(), f = loadFix(); const orig = (RF.hmnPhrases.find(([h]) => RF.hmnNorm(h) === k) || [k])[0];
      if (v && v !== orig) f[k] = v; else delete f[k]; saveFix(f); back ? back() : RF.hideSheet(); };
    el.querySelector('#hs-back').onclick = () => (back ? back() : RF.hideSheet());
  };

  async function buildPack() {
    const clips = RF.hmnClips(), out = { fmt: 'rfp-hmnvoice', v: 1, at: Date.now(), by: (RF.settings.myName || '').slice(0, 40), clips: {}, fixes: loadFix() };
    for (const [k, b] of Object.entries(clips)) out.clips[k] = await toData(b);
    return out;
  }
  RF.hmnBuildPack = buildPack;

  RF.hmnSendVoice = async function () {
    const n = Object.keys(RF.hmnClips()).length, fx = Object.keys(loadFix()).length;
    if (!n && !fx) { UI.toast && UI.toast('Tsis tau kaw dabtsi · Rien d’enregistré pour l’instant.', 3500); return; }
    const el = sheet(`<p class="note">Xa mus… · Envoi en cours…</p>`);
    try {
      const pack = await buildPack(), parts = splitPack(pack, 700000), code = code6(), links = [];
      for (const p of parts) {
        const r = await fetch(NTFY + topicOf(code), { method: 'PUT', body: new Blob([JSON.stringify(p)], { type: 'application/json' }),
          headers: { Filename: `voix-hmong-${code}-${p.part}.json`, Title: 'RFP voix hmong ' + p.part + '/' + p.parts } });
        if (!r.ok) throw new Error('ntfy ' + r.status);
        const j = await r.json().catch(() => ({})); if (j && j.attachment && j.attachment.url) links.push(j.attachment.url);
      }
      el.querySelector('.note').outerHTML = `<p class="note">✓ ${n} lub suab, ${fx} kev kho · ${n} enregistrements, ${fx} corrections envoyés.</p>
        <p style="font-size:40px;font-weight:800;letter-spacing:6px;text-align:center;margin:10px 0" id="hs-code">${code.toUpperCase()}</p>
        <p class="note">Muab tus lej no rau tus neeg siv · Donnez ce code : sur l’autre téléphone, « Recevoir une voix » et tapez-le. <b>Valable environ 3 heures.</b></p>
        ${links.length ? `<p class="note"><small>Lien du fichier (pour l’envoyer à Claude) :<br>${links.map((u) => `<span class="noi18n" style="word-break:break-all">${esc(u)}</span>`).join('<br>')}</small></p>` : ''}`;
      RF.log && RF.log('voix', 'voix hmong envoyée, code ' + code);
    } catch (e) {
      el.querySelector('.note').textContent = 'Xa tsis tau · Envoi impossible (' + String(e.message || e).slice(0, 80) + '). Vérifiez Internet et réessayez.';
    }
  };

  async function importPack(pack, keepMine) {
    const mine = RF.hmnClips(); let n = 0;
    for (const [k, d] of Object.entries(pack.clips || {})) {
      if (keepMine && mine[k]) continue;
      try { await RF.hmnPutKey(k, await fromData(d)); n += 1; } catch (e) { /* morceau illisible ignoré */ }
    }
    if (pack.fixes && Object.keys(pack.fixes).length) saveFix(Object.assign(loadFix(), pack.fixes));
    return n;
  }
  RF.hmnImportPack = importPack;
  /** 12.5.6 : voix du robot GitHub : remplace seulement ses propres morceaux, jamais ceux enregistrés par une personne. */
  const RLS = 'rfp.hmnrobot';
  RF.hmnRobotKeys = () => { try { return JSON.parse(localStorage.getItem(RLS) || '[]') || []; } catch (e) { return []; } };
  RF.hmnImportRobot = async function (pack) {
    const mine = RF.hmnClips(), robot = new Set(RF.hmnRobotKeys()), now = new Set(); let n = 0;
    for (const [k, d] of Object.entries(pack.clips || {})) {
      if (mine[k] && !robot.has(k)) continue;                              // voix d'une personne : gardée
      try { await RF.hmnPutKey(k, await fromData(d)); now.add(k); n += 1; } catch (e) { /* morceau illisible ignoré */ }
    }
    try { localStorage.setItem(RLS, JSON.stringify(Array.from(now))); } catch (e) { /* ignoré */ }
    return n;
  };

  RF.hmnReceiveVoice = function () {
    const el = sheet(`<p class="note">Ntaus tus lej · Tapez le code reçu (6 lettres).</p>
      <input id="hs-code-in" type="text" maxlength="8" autocomplete="off" autocapitalize="characters" spellcheck="false" style="width:100%;font-size:30px;letter-spacing:6px;text-align:center;padding:10px">
      <div class="hv-share"><button class="btn primary" id="hs-go">📥 Txais · Recevoir</button></div><p class="note" id="hs-st"></p>`);
    const st = el.querySelector('#hs-st');
    el.querySelector('#hs-go').onclick = async () => {
      const code = el.querySelector('#hs-code-in').value.trim(); if (code.length < 6) { st.textContent = 'Code incomplet.'; return; }
      st.textContent = 'Txais… · Réception…';
      try {
        const r = await fetch(NTFY + topicOf(code) + '/json?poll=1&since=all'); if (!r.ok) throw new Error('ntfy ' + r.status);
        const msgs = (await r.text()).split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch (e) { return null; } }).filter((m) => m && m.event === 'message' && m.attachment && m.attachment.url);
        if (!msgs.length) { st.textContent = 'Tsis pom · Rien trouvé pour ce code (code faux ou expiré : demandez un nouvel envoi).'; return; }
        const packs = [];
        for (const m of msgs) { const a = await fetch(m.attachment.url); if (a.ok) packs.push(await a.json()); }
        const n = await importPack(mergePacks(packs), false);
        st.innerHTML = `✓ ${n} lub suab · ${n} morceaux de voix importés. Le guidage hmong utilise maintenant cette voix.`;
        RF.log && RF.log('voix', 'voix hmong reçue : ' + n);
      } catch (e) { st.textContent = 'Txais tsis tau · Réception impossible (' + String(e.message || e).slice(0, 80) + ').'; }
    };
  };

  // voix intégrée à l'application (fichier envoyé à Claude) : importée une fois, sans écraser les enregistrements du téléphone
  setTimeout(async () => {
    const P = root.RFP_HMN_PACK; if (!P || !P.clips || !RF.hmnPutKey) return;
    const tag = 'rfp.hmnpack.' + (P.at || 0);
    try { if (localStorage.getItem(tag)) return; } catch (e) { /* ignoré */ }
    const n = await importPack(P, true);
    try { localStorage.setItem(tag, String(n)); } catch (e) { /* ignoré */ }
    RF.log && RF.log('voix', 'voix hmong intégrée importée : ' + n);
  }, 4000);
})(typeof window !== 'undefined' ? window : globalThis);

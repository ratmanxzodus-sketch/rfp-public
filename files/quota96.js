/* RoadFusion Pulse 9.6 — résilience de l'IA : l'application ne tombe jamais « en panne d'IA ».
 *  • Plusieurs clés Gemini (une par ligne) : rotation automatique, état de chaque clé dans les réglages
 *    (✅ OK · ⏳ pause d'une minute · 🌙 quota du jour, reprise à minuit heure du Pacifique · ❌ refusée).
 *  • Indicateur 🟢 Gemini · 🟡 DeepSeek / OpenAI · 🔴 voix du téléphone (réglages + pastille sur l'onglet Assistant).
 *  • Messages calmes : « Quota atteint. Basculement sur le fournisseur de secours… » (jamais un bandeau rouge) ;
 *    quota du jour épuisé partout : « L'assistant a atteint sa limite gratuite pour aujourd'hui. Le guidage vocal reste
 *    actif. Réessayez demain ou ajoutez une clé API dans les réglages. »
 *  • Le guidage vocal n'utilise jamais l'IA : il continue quoi qu'il arrive (voix du téléphone).
 * La logique (classement des 429, rotation, chaîne Gemini → DeepSeek → OpenAI) est dans ai.js (AI.Quota, AI.Status).
 */
(function () {
  'use strict';
  if (!window.RF || !window.AI || !window.UI) return;
  const RF = window.RF, { $, esc, toast } = UI;
  const tt = (x) => (RF.t ? RF.t(x) : x);
  const DAILY_MSG = 'L’assistant a atteint sa limite gratuite pour aujourd’hui. Le guidage vocal reste actif. Réessayez demain ou ajoutez une clé API dans les réglages.';
  const SWITCH_MSG = 'Quota atteint. Basculement sur le fournisseur de secours…';
  RF.QUOTA_MSG = { daily: DAILY_MSG, switching: SWITCH_MSG };

  /** Niveau affiché : 'gemini' (🟢), 'backup' (🟡), 'local' (🔴). */
  function level() {
    const st = AI.Status.cur, o = RF.geminiOpts ? RF.geminiOpts() : {};
    const gDown = o.key ? AI.Quota.geminiDown(o) : { daily: true };
    const backups = [o.deepseekKey && !AI.Quota.blocked(AI.Quota.id('deepseek', '', '')) ? 'DeepSeek' : '', o.openaiKey && !AI.Quota.blocked(AI.Quota.id('openai', '', '')) ? 'OpenAI' : ''].filter(Boolean);
    if (!AI.hasAnyKey(o)) return { lv: 'local', name: tt('voix du téléphone') };
    if (st.level === 'down' && Date.now() - st.at < 10 * 60e3) return { lv: 'local', name: tt('voix du téléphone') };
    if (o.key && !gDown && !(st.provider && st.provider !== 'gemini' && Date.now() - st.at < 60e3)) return { lv: 'gemini', name: 'Gemini' };
    if (backups.length) return { lv: 'backup', name: st.provider === 'openai' ? 'OpenAI' : backups[0] };
    if (o.key && gDown && !gDown.daily) return { lv: 'backup', name: 'Gemini (' + tt('pause d’une minute') + ')' };
    return { lv: 'local', name: tt('voix du téléphone') };
  }
  RF.aiLevel = level;
  const DOT = { gemini: '🟢', backup: '🟡', local: '🔴' };
  const LABEL = { gemini: 'IA disponible', backup: 'IA en mode secours', local: 'Quota atteint — voix du téléphone' };
  const hhmm = (t) => { const d = new Date(t); return String(d.getHours()).padStart(2, '0') + 'h' + String(d.getMinutes()).padStart(2, '0'); };

  function ensureUi() {
    const inp = $('#s-gemini');
    if (inp && inp.tagName === 'INPUT') {                                   // champ multi-lignes : une clé par ligne
      const ta = document.createElement('textarea');
      ta.id = 's-gemini'; ta.rows = 2; ta.className = 'keys'; ta.autocomplete = 'off'; ta.spellcheck = false;
      ta.placeholder = inp.placeholder; ta.setAttribute('data-i18n-ph', inp.getAttribute('data-i18n-ph') || '');
      ta.value = inp.value; inp.replaceWith(ta);
      const lab = ta.closest('label');
      if (lab) {
        const st = document.createElement('div'); st.id = 's-keystat'; st.className = 'keystat'; lab.after(st);
        const n = document.createElement('p'); n.className = 'note';
        n.innerHTML = `<span data-i18n="Plusieurs clés possibles, une par ligne. Les quotas gratuits de Google sont comptés par projet : une clé par projet Google Cloud = un quota de plus. RoadFusion Pulse passe tout seul à la clé suivante.">${esc(tt('Plusieurs clés possibles, une par ligne. Les quotas gratuits de Google sont comptés par projet : une clé par projet Google Cloud = un quota de plus. RoadFusion Pulse passe tout seul à la clé suivante.'))}</span>`;
        st.after(n);
      }
      const ai = document.createElement('p'); ai.id = 's-aistatus'; ai.className = 'aistatus';
      const h = $('#s-gemini').closest('.form'); if (h) h.before(ai);
    }
  }
  function render() {
    ensureUi();
    const L = level();
    const el = $('#s-aistatus');
    if (el) el.innerHTML = `${DOT[L.lv]} <b>${esc(tt(LABEL[L.lv]))}</b> · ${esc(L.name)}<br><small>🟢 Gemini · 🟡 DeepSeek / OpenAI · 🔴 ${esc(tt('voix du téléphone'))}</small>`;
    const ks = $('#s-keystat');
    if (ks) {
      const o = RF.geminiOpts ? RF.geminiOpts() : {};
      const list = AI.Quota.keyStates(RF.settings.gemini && RF.settings.gemini.key, o.model);
      ks.innerHTML = list.length ? `<b>${list.length} ${esc(tt(list.length > 1 ? 'clés' : 'clé'))}</b> : ` + list.map((k) => {
        const s = k.state === 'ok' ? '✅ OK' : k.state === 'rpm' ? `⏳ ${tt('pause d’une minute')}` : k.state === 'rpd' ? `🌙 ${tt('quota du jour')} → ${hhmm(k.until)}` : `❌ ${tt('refusée')}`;
        const lite = k.state !== 'ok' && k.state !== 'bad' && k.liteFree ? ' · ' + tt('modèles Lite de secours OK') : '';
        return `<span class="ks">${esc(k.tail)} ${esc(s + lite)}</span>`;
      }).join(' ') : '';
    }
    const tab = document.querySelector('#tabs [data-tab=assistant]');
    if (tab) { tab.dataset.ai = L.lv; tab.setAttribute('title', DOT[L.lv] + ' ' + tt(LABEL[L.lv])); }
  }
  RF.renderAiStatus = render;
  // redessiné à l'ouverture des réglages, à la saisie des clés et après chaque appel marqué par un quota
  const st0 = RF.showTab;
  if (st0) RF.showTab = function (t) { const r = st0.apply(this, arguments); if (t === 'settings') setTimeout(render, 0); return r; };
  document.addEventListener('input', (e) => { if (e.target && e.target.id === 's-gemini') render(); });
  const mk0 = AI.Quota.mark.bind(AI.Quota);
  AI.Quota.mark = function () { const r = mk0.apply(null, arguments); setTimeout(render, 0); return r; };
  AI.onStatus(() => render());
  setInterval(render, 30e3);
  setTimeout(render, 600);

  /* messages calmes lors d'un basculement (au plus un toutes les 10 min) */
  let lastSwitch = 0;
  const og = RF.geminiOpts;
  RF.geminiOpts = function () {
    const o = og ? og() : {};
    const prev = o.onFallback;
    o.onFallback = (e, next) => {
      if (prev) prev(e, next);
      if (e && e.code === 'quota' && Date.now() - lastSwitch > 10 * 60e3) { lastSwitch = Date.now(); toast(tt(SWITCH_MSG) + ' (' + next + ')', 3200); }
      render();
    };
    return o;
  };

  /* test des clés : chacune séparément (aucun basculement, aucune attente) */
  const tb = $('#s-gtest');
  if (tb) tb.onclick = async () => {
    const note = $('#s-gnote'), keys = AI.parseKeys($('#s-gemini').value);
    if (!keys.length) { note.textContent = tt('Collez d’abord votre clé.'); return; }
    note.textContent = tt('Test en cours…');
    const model = $('#s-gmodel').value === 'custom' ? $('#s-gcustom').value.trim() : $('#s-gmodel').value;
    const out = [];
    for (const key of keys) {
      AI.Quota.clear(AI.Quota.id('gemini', key, model));
      try {
        await AI.generate({ key, model, timeoutMs: 15000, noModelFallback: true, noWait: true, noLang: true }, { contents: [{ role: 'user', parts: [{ text: 'Réponds uniquement par le mot : prêt' }] }], generationConfig: { maxOutputTokens: 20, temperature: 0 } });
        out.push('…' + key.slice(-4) + ' ✅');
      } catch (e) { out.push('…' + key.slice(-4) + ' ' + (e.code === 'quota' ? (e.quotaKind === 'rpd' ? '🌙 ' + tt('quota du jour') : '⏳ ' + tt('pause d’une minute')) : '❌ ' + (e.message || e))); }
    }
    note.textContent = out.join(' · ') + ' — ' + tt('Pensez à enregistrer.');
    render();
  };
})();

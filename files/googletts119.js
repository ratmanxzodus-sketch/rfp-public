/* RoadFusion Pulse 11.9 — essai de la voix de Google Traduction pour le hmong.
 * generateHmongAudio(text) construit la même adresse que googleTTS.getAudioUrl() de la bibliothèque
 * « google-tts-api » (lang 'hmn', host translate.google.com) : la bibliothèque ne fait que fabriquer cette URL,
 * on l'écrit donc directement (pas de CDN à charger : l'appli marche hors ligne et en file://).
 * Réglages › Langue › « ▶ Tester la voix Google (hmong) » : si Google renvoie bien un son, la voix est activée
 * et utilisée pour le hmong quand il n'y a ni phrase gardée, ni morceaux enregistrés. */
(function (root) {
  'use strict';
  const MAX = 200;                                   // limite de Google par requête (comme google-tts-api)
  /** URL audio (MP3) de Google Traduction pour `text` — équivalent de googleTTS.getAudioUrl(text, { lang, slow, host }). */
  function generateHmongAudio(text, opts) {
    const o = Object.assign({ lang: 'hmn', slow: false, host: 'https://translate.google.com' }, opts || {});
    const t = String(text || '').trim();
    if (!t) throw new Error('texte vide');
    if (t.length > MAX) throw new Error('texte trop long (' + MAX + ' caractères au plus) : découpez-le avec splitForTts()');
    return o.host + '/translate_tts?ie=UTF-8&q=' + encodeURIComponent(t) + '&tl=' + encodeURIComponent(o.lang) +
      '&total=1&idx=0&textlen=' + t.length + '&client=tw-ob&prev=input&ttsspeed=' + (o.slow ? 0.24 : 1);
  }
  /** Découpe un texte long en morceaux ≤ 200 caractères (aux fins de phrase / virgules / espaces). */
  function splitForTts(text) {
    const out = []; let rest = String(text || '').replace(/\s+/g, ' ').trim();
    while (rest.length > MAX) {
      const cut = Math.max(rest.lastIndexOf('. ', MAX), rest.lastIndexOf(', ', MAX), rest.lastIndexOf(' ', MAX));
      const i = cut > 40 ? cut + 1 : MAX;
      out.push(rest.slice(0, i).trim()); rest = rest.slice(i).trim();
    }
    if (rest) out.push(rest);
    return out;
  }
  const api = { generateHmongAudio, splitForTts };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.generateHmongAudio = generateHmongAudio;
  root.GoogleTTS = api;
  if (typeof window === 'undefined' || !window.RF) return;

  const RF = window.RF, $ = (q) => document.querySelector(q), LS = 'rfp.googlehmn';
  const okFlag = () => { try { return localStorage.getItem(LS) === '1'; } catch (e) { return false; } };
  const setFlag = (v) => { try { v ? localStorage.setItem(LS, '1') : localStorage.removeItem(LS); } catch (e) { /* ignoré */ } };

  /** Joue les URL l'une après l'autre ; résout true si tout a été joué, false si Google n'a rien renvoyé de lisible. */
  function playUrls(urls) {
    return new Promise((done) => {
      let i = 0, any = false;
      try { RF.audioFocus && RF.audioFocus.take(3000 * urls.length + 1000); } catch (e) { /* facultatif */ }
      const next = () => {
        if (i >= urls.length) { done(any); return; }
        const a = new Audio(urls[i++]); let fin = false;
        const end = (ok) => { if (fin) return; fin = true; if (ok) any = true; if (!ok && !any) { done(false); return; } next(); };
        a.onended = () => end(true); a.onerror = () => end(false);
        a.play().catch(() => end(false));
        setTimeout(() => end(a.currentTime > 0), 15000);
      };
      next();
    });
  }
  RF.googleHmnSay = (text) => playUrls(splitForTts(text).map((t) => generateHmongAudio(t)));
  RF.googleHmnReady = () => okFlag() && navigator.onLine;

  async function test() {
    const st = $('#s-gttsnote'); if (st) st.textContent = 'Essai en cours…';
    const ok = await RF.googleHmnSay('Nyob zoo! Tshuav 300 meet, tig sab xis.');
    setFlag(ok);
    if (st) { st.textContent = ok ? '✓ Google a renvoyé une voix : elle sera utilisée pour le hmong (Internet nécessaire).'
      : !navigator.onLine ? 'Pas de réseau.' : '✗ Google ne renvoie aucune voix pour le hmong (langue sans synthèse vocale chez Google). Voix désactivée.';
      st.style.color = ok ? 'var(--acc)' : '#ff6b6b'; }
    RF.log && RF.log('voix', 'essai voix Google hmong : ' + (ok ? 'OK' : 'aucun son'));
    return ok;
  }
  RF.googleHmnTest = test;

  (function ui(n) {
    const box = $('#s-hmnrec');
    if (!box) { if (n < 40) setTimeout(() => ui(n + 1), 1000); return; }
    if ($('#s-gttsbox')) return;
    const d = document.createElement('div');
    d.id = 's-gttsbox'; d.className = 'card'; d.style.margin = '8px 0';
    d.innerHTML = `<div class="t"><span>🔊 <span data-i18n="Voix Google (hmong) — gratuite, à tester">Voix Google (hmong) — gratuite, à tester</span></span></div>
      <button type="button" class="btn small" id="s-gttstest"><span data-i18n="▶ Tester la voix Google (hmong)">▶ Tester la voix Google (hmong)</span></button>
      <div class="m" id="s-gttsnote" style="margin-top:6px">${okFlag() ? '✓ Activée.' : ''}</div>`;
    box.after(d);
    $('#s-gttstest').onclick = test;
  })(0);
})(typeof window !== 'undefined' ? window : globalThis);

/* RoadFusion Pulse 7.5 — une seule barre (et un seul bouton micro) pour tout : adresse OU question à l'IA.
 *  • « 12 rue de Rivoli », « Chartres », « 28310 » → recherche d'adresse (comme avant).
 *  • « Peux-tu me dire ce qui s'est passé dans la zone ? », « C'est quoi ce château ? », « Emmène-moi à la tour Eiffel »,
 *    « Trouve une borne rapide » → l'assistant répond directement dans la barre de recherche, à voix haute ;
 *    s'il lance un itinéraire, la recherche se ferme et l'aperçu s'affiche.
 *  • Micro de la barre et micro de l'écran principal : on parle, RoadFusion Pulse décide (adresse ou question) — sans
 *    passer par l'onglet Assistant ni regarder le téléphone.
 * La classification est indépendante du DOM et testée.
 */
(function (root) {
  'use strict';
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, "'").replace(/\s+/g, ' ').trim();
  const ASK_START = /^(qui|que|quoi|quel|quelle|quels|quelles|comment|pourquoi|combien|quand|ou est|ou sont|ou se trouve|est-ce|est ce|qu'est|qu est|c'est quoi|c est quoi|peux-tu|peux tu|pourrais-tu|pourrais tu|pouvez-vous|pouvez vous|tu peux|tu pourrais|dis-moi|dis moi|raconte|explique|parle-moi|parle moi|donne-moi|donne moi|y a-t-il|y a t il|y a-t'il|il y a quoi|quelle heure|je veux savoir|j'aimerais savoir|je voudrais savoir|aide-moi|aide moi|trouve|cherche-moi|cherche moi|emmene|emmenes|amene|conduis|guide-moi|guide moi|va a|vas a|aller a|allons|on va|itineraire vers|itineraire pour|ajoute|evite|combien de temps|a quelle|est-il|est il|fait-il|fait il|meteo|quel temps)\b/;
  const ASK_ANY = /\b(peux-tu|peux tu|pouvez-vous|s'il te plait|s'il vous plait|stp|svp|dis-moi|explique|raconte|ce qui s'est passe|que s'est-il passe|qu'est-ce que|c'est quoi|histoire de|pourquoi|comment)\b/;
  const PLACE_HINT = /\b(\d{5}|\d+\s?(bis|ter)?\s(rue|avenue|av|bd|boulevard|place|chemin|route|impasse|allee|quai|cours)|rue|avenue|boulevard|place|gare|aeroport|mairie|hopital|centre commercial)\b/;

  /** 'ask' (question / commande → IA), 'place' (adresse / lieu), ou 'maybe' (les deux possibles). */
  function classify(q) {
    const t = norm(q); if (!t) return 'place';
    const words = t.split(' ').length;
    if (/\?\s*$/.test(t)) return 'ask';
    if (ASK_START.test(t)) return 'ask';
    if (ASK_ANY.test(t) && words >= 4) return 'ask';
    if (PLACE_HINT.test(t) && words <= 7) return 'place';
    if (words >= 7) return 'ask';                                       // phrase longue : plutôt une question
    return words >= 4 ? 'maybe' : 'place';
  }

  const api = { classify, norm };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Intent = api;

  /* ---------------- intégration ---------------- */
  if (typeof window === 'undefined' || !window.RF || !window.UI) return;
  const RF = window.RF, S = RF.S, settings = RF.settings, { $, esc, toast, Speech } = UI;

  let seq = 0, autoT = 0, lastAsked = '';
  const hasKey = () => { const o = RF.geminiOpts ? RF.geminiOpts() : {}; return !!(AI.hasAnyKey(o)); };

  /** Pose la question à l'assistant et affiche la réponse dans la recherche. */
  async function askInSearch(text, how) {
    const body = $('#search-body'); if (!body) return;
    text = String(text || '').trim(); if (!text) return;
    lastAsked = text;
    const my = ++seq;
    let card = body.querySelector('#ix-answer');
    if (!card) { card = document.createElement('div'); card.id = 'ix-answer'; body.prepend(card); }
    if (!hasKey()) {
      card.className = 'ix-card';
      card.innerHTML = `<div class="ix-q">✨ ${esc(text)}</div><div class="ix-a">Ajoutez une clé Gemini (onglet Assistant ou Réglages) pour que je réponde aux questions ici.</div>`;
      return;
    }
    card.className = 'ix-card';
    card.innerHTML = `<div class="ix-q">${how === 'voice' ? '🎤' : '✨'} ${esc(text)}</div><div class="ix-a typing">Je réfléchis</div>`;
    const modeBefore = S.mode;
    const ans = window.Assistant ? await window.Assistant.exchange([{ text }], (how === 'voice' ? '🎤 ' : '') + text, {}) : null;
    if (my !== seq) return;
    // l'assistant a lancé un itinéraire ou une recherche de lieux : on ferme la recherche pour montrer la carte
    if (S.mode === 'preview' && modeBefore !== 'preview') { RF.closeSearch && RF.closeSearch(); toast('✨ Itinéraire prêt', 1800); return; }
    const a = card.querySelector('.ix-a'); if (!a) return;
    a.classList.remove('typing');
    a.textContent = ans || 'Je n’ai pas pu répondre (réseau ou clé). Réessayez.';
    const more = document.createElement('div'); more.className = 'ix-more';
    more.innerHTML = '<button class="linkbtn" data-ix="more">Continuer dans l’assistant</button><button class="linkbtn" data-ix="listen">🔊 Réécouter</button>';
    card.appendChild(more);
    more.querySelector('[data-ix="more"]').onclick = () => { RF.closeSearch && RF.closeSearch(); RF.showTab && RF.showTab('assistant'); };
    more.querySelector('[data-ix="listen"]').onclick = () => { if (ans) (RF.narrate || Speech.speak.bind(Speech))(ans, { interrupt: true, localized: true }); };
    // 9.4 : pas d'écoute automatique — pour répondre (« oui » / « non »), on réappuie sur le micro
  }
  RF.askInSearch = askInSearch;

  /** Appelé à chaque frappe (après la recherche d'adresses) : propose / lance la réponse IA. */
  RF.intentOnInput = function (q) {
    clearTimeout(autoT);
    const body = $('#search-body'); if (!body) return;
    const k = classify(q);
    const old = body.querySelector('#ix-row'); if (old) old.remove();
    if (k === 'place' || q.trim().length < 6) return;
    if (body.querySelector('#ix-answer') && lastAsked === q.trim()) return;
    const row = document.createElement('div');
    row.id = 'ix-row'; row.className = 'sg ix-row'; row.setAttribute('role', 'button');
    row.innerHTML = `<div class="ic">✨</div><div class="tx"><b>Demander à l’assistant</b><span>« ${esc(q.trim().slice(0, 90))} »</span></div><div class="go">›</div>`;
    row.onclick = () => askInSearch(q, 'text');
    body.prepend(row);
    // question évidente : réponse automatique quand on arrête d'écrire (1,2 s)
    // économie d'IA : réponse automatique seulement pour une vraie question (« ? ») ; sinon toucher la ligne ou Entrée
    if (k === 'ask' && (settings.aiEco === false || /\?\s*$/.test(q))) autoT = setTimeout(() => { if ($('#search-input').value.trim() === q.trim()) { row.remove(); askInSearch(q, 'text'); } }, 1200);
  };
  /** Entrée : question → assistant ; adresse → géocodage (false = laisser faire la recherche d'adresse). */
  RF.intentOnEnter = function (q) {
    if (classify(q) === 'place') return false;
    clearTimeout(autoT); const row = $('#ix-row'); if (row) row.remove();
    askInSearch(q, 'text');
    return true;
  };
  /** Voix : la phrase dictée part vers l'assistant si c'est une question ou une commande. */
  RF.intentOnVoice = function (t) {
    if (classify(t) === 'place') return false;
    askInSearch(t, 'voice');
    return true;
  };
})(typeof window !== 'undefined' ? window : globalThis);

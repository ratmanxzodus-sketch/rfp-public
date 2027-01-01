/* RoadFusion Pulse — assistant Gemini (API Google generateContent, clé fournie par l'utilisateur) — indépendant du DOM
 * La clé n'est jamais embarquée dans l'application : elle est saisie dans Réglages et reste sur l'appareil.
 */
(function (root) {
  'use strict';

  const API = 'https://generativelanguage.googleapis.com/v1beta';
  const MODELS = [
    { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite — rapide (recommandé)' },
    { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash — plus précis, un peu plus lent' },
    { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash-Lite' },
  ];

  class GeminiError extends Error {
    constructor(code, message, status) { super(message); this.name = 'GeminiError'; this.code = code; this.status = status; }
  }

  /* ---------- outils exposés au modèle ---------- */
  const CATS = ['fuel', 'charger', 'parking', 'pharmacy', 'restaurant', 'cafe', 'supermarket', 'hospital', 'atm', 'toilets', 'hotel', 'bakery'];
  function functionDeclarations() {
    return [
      { name: 'navigate_to', description: 'Calcule l’itinéraire vers un lieu ou une adresse et l’affiche pour confirmation (ne démarre pas le guidage).',
        parameters: { type: 'object', properties: {
          query: { type: 'string', description: 'Lieu ou adresse, ex. « gare de Lyon », « 12 rue de Rivoli Paris », « mon domicile », « mon travail ».' },
          avoid_tolls: { type: 'boolean', description: 'Éviter les péages.' },
          avoid_highways: { type: 'boolean', description: 'Éviter les autoroutes.' } }, required: ['query'] } },
      { name: 'find_nearby', description: 'Cherche des lieux proches de la position actuelle, triés par distance (stations, bornes, parkings, pharmacies…).',
        parameters: { type: 'object', properties: {
          category: { type: 'string', enum: CATS, description: 'Type de lieu.' },
          radius_km: { type: 'number', description: 'Rayon de recherche en km (défaut 3).' },
          limit: { type: 'integer', description: 'Nombre maximal de résultats (défaut 3).' },
          open_now: { type: 'boolean', description: 'Seulement les lieux ouverts maintenant (horaires connus).' },
          fast_only: { type: 'boolean', description: 'Bornes : seulement la recharge rapide (≥ 50 kW).' } }, required: ['category'] } },
      { name: 'cheapest_fuel', description: 'Trouve les stations-service les moins chères autour de la position pour un carburant donné (prix officiels France).',
        parameters: { type: 'object', properties: {
          fuel_type: { type: 'string', enum: ['Gazole', 'SP95', 'SP98', 'E10', 'E85', 'GPLc'] },
          radius_km: { type: 'number', description: 'Rayon en km (défaut 10).' },
          open_now: { type: 'boolean', description: 'Seulement les stations ouvertes maintenant (« ouverte »).' } }, required: ['fuel_type'] } },
      { name: 'route_status', description: 'État du trajet en cours ou prévisualisé : destination, distance et durée restantes, heure d’arrivée, alertes et retards prévus, météo.', parameters: { type: 'object', properties: {} } },
      { name: 'plan_charging', description: 'Planifie les arrêts de recharge nécessaires pour le trajet en cours avec le véhicule électrique de l’utilisateur (autonomie, bornes, durée de charge).', parameters: { type: 'object', properties: {} } },
      { name: 'vehicle_status', description: 'Profil du véhicule : batterie, niveau de charge, autonomie estimée.', parameters: { type: 'object', properties: {} } },
      { name: 'alerts_nearby', description: 'Alertes routières fusionnées autour de la position (accidents, ralentissements, travaux, dangers, zones de danger, météo).',
        parameters: { type: 'object', properties: { radius_km: { type: 'number', description: 'Rayon en km (défaut 10).' } } } },
      { name: 'report_hazard', description: 'Enregistre un signalement à la position actuelle.',
        parameters: { type: 'object', properties: { type: { type: 'string', enum: ['police', 'accident', 'hazard', 'stopped', 'jam', 'roadwork', 'noentry'], description: 'police = contrôle/vigilance ; hazard = danger sur la chaussée ; stopped = véhicule arrêté ; noentry = sens interdit (l’itinéraire ne repassera plus par là).' } }, required: ['type'] } },
      { name: 'travel_time_to_contact', description: 'Temps de trajet en voiture jusqu’au domicile d’un proche enregistré (ex. « à combien de temps suis-je de chez Léa ? »).',
        parameters: { type: 'object', properties: { name: { type: 'string', description: 'Prénom ou nom du proche.' } }, required: ['name'] } },
      { name: 'why_this_route', description: 'Explique pourquoi l’itinéraire actuel a été choisi : durée, péages, incidents et retards, alternatives.', parameters: { type: 'object', properties: {} } },
      { name: 'heritage_nearby', description: 'Fait culturel ou historique (2 phrases) sur un lieu remarquable proche (château, église, site classé…).', parameters: { type: 'object', properties: {} } },
      { name: 'paris_history', description: 'Histoires gardées dans l’application, sans Internet : Paris (des Parisii à novembre 2026), Orléans, Bourges, Beauce (Janville, Cœur de Beauce), et Neuchâtel, Bénin, Gabon, Japon, Chicago, Matsue. À utiliser pour toute question d’histoire sur ces lieux.', parameters: { type: 'object', properties: { sujet: { type: 'string', description: 'Sujet ou mot-clé (ex. « Haussmann », « tour Eiffel », « Commune », « 2025 »). Vide = grandes époques.' } } } },
      { name: 'add_stop', description: 'Ajoute une étape à l’itinéraire en cours.', parameters: { type: 'object', properties: { query: { type: 'string', description: 'Lieu ou adresse de l’étape.' } }, required: ['query'] } },
      { name: 'plan_departure', description: 'Heure de départ conseillée pour arriver à une heure donnée (« je dois être à Paris à 14 h ») : durée du trajet, incidents connus et marge.',
        parameters: { type: 'object', properties: { destination: { type: 'string', description: 'Lieu d’arrivée (vide = itinéraire affiché).' }, arrive_by: { type: 'string', description: 'Heure d’arrivée voulue, format HH:MM (24 h).' } }, required: ['arrive_by'] } },
      { name: 'navigation_control', description: 'Contrôle la navigation : démarrer (si un itinéraire est affiché), arrêter, couper ou remettre la voix.',
        parameters: { type: 'object', properties: { action: { type: 'string', enum: ['start', 'stop', 'mute', 'unmute'] } }, required: ['action'] } },
    ];
  }
  const mapTypes = (node, fn) => {
    if (Array.isArray(node)) return node.map((x) => mapTypes(x, fn));
    if (node && typeof node === 'object') { const o = {}; for (const k of Object.keys(node)) o[k] = k === 'type' && typeof node[k] === 'string' ? fn(node[k]) : mapTypes(node[k], fn); return o; }
    return node;
  };
  const upperTypes = (d) => mapTypes(d, (t) => t.toUpperCase());
  const lowerTypes = (d) => mapTypes(d, (t) => t.toLowerCase());

  /* 8.1 : mise en cache côté fournisseur (« prompt caching » implicite de Gemini et de DeepSeek) — le début de chaque
     requête doit être identique d'une question à l'autre : instructions fixes (systemFixed) puis outils, puis l'historique ;
     les données qui changent (heure, position, lieux proches, question) vont tout à la fin, dans le dernier message. */
  const CTX_TAG = '⟦contexte⟧ ';
  function systemFixed(lang) { return systemPrompt(null, lang); }
  function contextPart(ctx) { return { text: CTX_TAG + JSON.stringify(ctx || {}) }; }
  /** Retire les blocs de contexte des anciens messages (ils ne servent qu'au tour où ils ont été envoyés). */
  function stripContext(contents) {
    return contents.map((c) => (c.role === 'user' && c.parts.some((p) => typeof p.text === 'string' && p.text.startsWith(CTX_TAG))
      ? { role: 'user', parts: c.parts.filter((p) => !(typeof p.text === 'string' && p.text.startsWith(CTX_TAG))) }
      : c)).filter((c) => c.parts.length);
  }
  /* 8.3 : langue des réponses (français, anglais américain, japonais, hmong) */
  const LANG_NAME = {
    'fr-FR': 'français (France)',
    'en-US': 'anglais américain (English, USA)',
    'ja-JP': 'japonais (日本語), en registre poli (です・ます)',
    hmn: 'hmong blanc (Hmoob Dawb, alphabet RPA), tel que parlé par la communauté hmong de Guyane française ; garde les noms de lieux et de rues en français',
  };
  function curLang() {
    const l = typeof window !== 'undefined' && window.RF && window.RF.settings && window.RF.settings.lang;
    return l === 'fr' || !LANG_NAME[l] ? 'fr-FR' : l;
  }
  /** Consigne de langue placée dans le prompt système (identique d'une requête à l'autre : compatible avec le cache). */
  const langRule = (lang) => `Tu es un assistant de navigation. Réponds STRICTEMENT en ${LANG_NAME[lang] || LANG_NAME['fr-FR']}.${lang !== 'fr-FR' ? ' Traduis dans cette langue tout fait historique ou texte de référence fourni (noms propres inchangés).' : ''}`;
  function systemPrompt(ctx, lang) {
    lang = lang && LANG_NAME[lang] ? lang : lang === 'fr' ? 'fr-FR' : curLang();
    return [
      langRule(lang) + ' Tu es l’assistant de conduite de l’application RoadFusion Pulse, intégré à un GPS. Réponds très brièvement : une ou deux phrases courtes, sans markdown, sans liste, sans emoji, car ta réponse est lue à voix haute pendant que l’utilisateur conduit.',
      'Utilise les outils pour toute action (itinéraire, recherche à proximité, carburant, recharge, alertes, signalement) et pour toute information sur le trajet. N’invente jamais une distance, un prix, une durée, un horaire ou un lieu : si un outil renvoie une erreur ou aucun résultat, dis-le simplement.',
      'Quand l’utilisateur veut aller quelque part, appelle navigate_to : l’itinéraire s’affiche pour confirmation. Ne démarre jamais le guidage de toi-même, sauf demande explicite (« démarre », « c’est parti »).',
      'Pour les questions générales (conduite, sécurité, météo, règles de circulation), réponds avec prudence et précise qu’il s’agit d’une indication générale quand c’est une règle de droit. Ne pousse jamais à enfreindre la loi ni à manipuler l’appareil en roulant.',
      'Questions sur ce que l’utilisateur voit (« c’est quoi ce château ? », « cette église à droite ») : appuie-toi sur « position », « cap » et « lieux_proches » du contexte (distance et direction relative au cap). Choisis le lieu le plus proche qui correspond au type et à la direction évoqués, nomme-le et donne un fait utile tiré de son résumé. Si plusieurs lieux sont possibles ou qu’aucun ne correspond, dis-le honnêtement au lieu d’inventer.',
      'Recherche en langage naturel (« trouve-moi une station ouverte pas chère ») : extrais les filtres (type de lieu, ouvert maintenant, prix, puissance) et appelle l’outil adapté (cheapest_fuel pour « pas cher », find_nearby sinon). Réponds ensuite ainsi : nombre de lieux trouvés, le meilleur et sa distance, puis « Je lance le guidage ? ». Si l’utilisateur répond oui, appelle navigate_to vers ce lieu puis navigation_control pour démarrer.',
      'Conversation vocale : si l’utilisateur met fin à l’échange (merci, c’est tout, au revoir, stop, ça ira, rien d’autre), réponds en quelques mots et termine ta réponse par [FIN].',
      'Mode France : les radars s’appellent « zones de danger » et les contrôles « zones de vigilance ». Ne cherche pas à localiser des forces de l’ordre au-delà de ce que renvoient les outils.',
      'Le contexte actuel (heure, position, cap, lieux proches, véhicule) est donné en JSON au début du dernier message de l’utilisateur, après la balise ⟦contexte⟧.',
      ctx ? 'Contexte actuel (JSON) : ' + JSON.stringify(ctx) : '',
    ].filter(Boolean).join('\n');
  }

  /* ---------- appel HTTP ---------- */
  function mapError(status, j, model) {
    const msg = (j && j.error && j.error.message) || '';
    if (status === 400) {
      if (/API key not valid|API_KEY_INVALID|api key/i.test(msg)) return new GeminiError('key', 'Clé API Gemini invalide. Vérifiez-la dans Réglages.', status);
      if (/Invalid value at .*[Tt]ype/.test(msg)) return new GeminiError('schema', msg, status);
      return new GeminiError('bad', 'Gemini a refusé la requête : ' + msg.slice(0, 160), status);
    }
    if (status === 401 || status === 403) {
      if (/location|region|country/i.test(msg)) return new GeminiError('region', 'Gemini n’est pas disponible dans votre région avec cette clé.', status);
      return new GeminiError('key', 'Clé Gemini refusée. Vérifiez qu’elle est active dans Google AI Studio.', status);
    }
    if (status === 404) return new GeminiError('model', `Modèle « ${model} » introuvable. Choisissez-en un autre dans Réglages.`, status);
    if (status === 429) return new GeminiError('quota', 'Quota gratuit Gemini atteint : basculement sur le fournisseur de secours.', status);
    if (status >= 500) return new GeminiError('server', 'Gemini est momentanément indisponible. Réessayez.', status);
    return new GeminiError('http', 'Erreur Gemini (HTTP ' + status + ').', status);
  }

  let upperCase = false; // mémorise le format de schéma accepté par le serveur
  let thinkOff = false;  // 8.1 : le modèle refuse le réglage de réflexion → on ne l'envoie plus

  /* ---------- fournisseur de secours : OpenAI (Chat Completions) ----------
   * Le reste de l'application parle le format Gemini ; on traduit la requête et la réponse.
   * Bascule automatique si Gemini est en panne, saturé, injoignable ou absent et qu'une clé OpenAI est enregistrée. */
  const OPENAI_API = 'https://api.openai.com/v1';
  const FALLBACK_CODES = { quota: 1, server: 1, network: 1, timeout: 1, region: 1, key: 1, model: 1, empty: 1 };
  const reasoningModel = (m) => /^(o\d|gpt-5)/i.test(m || '');

  async function transcribeOpenAI(opts, b64wav) {
    const bin = typeof atob === 'function' ? atob(b64wav) : Buffer.from(b64wav, 'base64').toString('binary');
    const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const fd = new FormData();
    fd.append('file', new Blob([bytes], { type: 'audio/wav' }), 'voix.wav');
    fd.append('model', opts.openaiTranscribe || 'gpt-4o-mini-transcribe'); fd.append('language', 'fr');
    const doFetch = opts.fetchImpl || ((u, init) => fetch(u, init));
    const r = await doFetch(OPENAI_API + '/audio/transcriptions', { method: 'POST', headers: { Authorization: 'Bearer ' + opts.openaiKey }, body: fd });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new GeminiError('openai', 'Transcription OpenAI refusée : ' + ((j.error && j.error.message) || r.status));
    return j.text || '';
  }

  /** Requête Gemini → messages OpenAI (les identifiants d'appels d'outils sont reconstitués s'ils manquent). */
  async function toOpenAI(opts, body, prov) {
    prov = prov || { name: 'openai', model: opts.openaiModel || 'gpt-4o-mini', vision: true, maxKey: 'max_completion_tokens' };
    const msgs = [];
    const sys = body.systemInstruction && body.systemInstruction.parts && body.systemInstruction.parts.map((p) => p.text || '').join('\n');
    if (sys) msgs.push({ role: 'system', content: sys });
    let pendingIds = [], k = 0;
    for (const c of body.contents || []) {
      k++;
      if (c.role === 'model') {
        const text = c.parts.filter((p) => typeof p.text === 'string' && !p.thought).map((p) => p.text).join('');
        const calls = c.parts.filter((p) => p.functionCall).map((p, j) => ({ id: p.functionCall.id || `c${k}_${j}`, type: 'function', function: { name: p.functionCall.name, arguments: JSON.stringify(p.functionCall.args || {}) } }));
        pendingIds = calls.map((x) => x.id);
        msgs.push(Object.assign({ role: 'assistant', content: text || null }, calls.length ? { tool_calls: calls } : {}));
        continue;
      }
      const frs = c.parts.filter((p) => p.functionResponse);
      if (frs.length) {
        frs.forEach((p, j) => msgs.push({ role: 'tool', tool_call_id: p.functionResponse.id || pendingIds[j] || `c${k - 1}_${j}`, content: JSON.stringify(p.functionResponse.response) }));
        continue;
      }
      const content = [];
      for (const p of c.parts) {
        if (typeof p.text === 'string') content.push({ type: 'text', text: p.text });
        else if (p.inlineData && /^image\//.test(p.inlineData.mimeType)) content.push(prov.vision ? { type: 'image_url', image_url: { url: `data:${p.inlineData.mimeType};base64,${p.inlineData.data}` } } : { type: 'text', text: '[photo non lisible par ce fournisseur]' });
        else if (p.inlineData && /^audio\//.test(p.inlineData.mimeType)) content.push({ type: 'text', text: (opts.openaiKey ? await transcribeOpenAI(opts, p.inlineData.data).catch(() => '') : '') || '[message vocal : transcription indisponible, demandez à l’utilisateur de répéter]' });
      }
      msgs.push({ role: 'user', content: content.length === 1 && content[0].type === 'text' ? content[0].text : content });
    }
    const model = prov.model;
    const out = { model, messages: msgs };
    const g = body.generationConfig || {};
    if (g.maxOutputTokens) out[prov.maxKey || 'max_completion_tokens'] = reasoningModel(model) ? Math.max(1200, g.maxOutputTokens * 3) : g.maxOutputTokens;
    if (!reasoningModel(model) && g.temperature != null) out.temperature = g.temperature;
    if (reasoningModel(model)) out.reasoning_effort = 'low';
    const decl = body.tools && body.tools[0] && body.tools[0].functionDeclarations;
    if (decl) { out.tools = lowerTypes(decl).map((d) => ({ type: 'function', function: { name: d.name, description: d.description, parameters: d.parameters } })); out.tool_choice = 'auto'; }
    return out;
  }

  /* 8.1 : DeepSeek (format compatible OpenAI) — https://api.deepseek.com/chat/completions, modèle deepseek-chat.
     Pas de photo ni d'audio : la photo est remplacée par une mention, le message vocal par sa transcription OpenAI si
     une clé OpenAI existe (sinon l'utilisateur est invité à répéter). DeepSeek met aussi en cache le début des requêtes. */
  const DEEPSEEK_API = 'https://api.deepseek.com';
  const PROVIDERS = {
    openai: (o) => ({ name: 'openai', label: 'OpenAI', url: OPENAI_API + '/chat/completions', key: o.openaiKey, model: o.openaiModel || 'gpt-4o-mini', vision: true, maxKey: 'max_completion_tokens' }),
    deepseek: (o) => ({ name: 'deepseek', label: 'DeepSeek', url: DEEPSEEK_API + '/chat/completions', key: o.deepseekKey, model: o.deepseekModel || 'deepseek-chat', vision: false, maxKey: 'max_tokens' }),
  };
  async function compatGenerate(prov, opts, body) {
    const payload = await toOpenAI(opts, body, prov);
    const doFetch = opts.fetchImpl || ((u, init) => fetch(u, init));
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const t = ctl ? setTimeout(() => ctl.abort(), opts.timeoutMs || 40000) : null;
    Usage.add(opts.kind || 'texte', 0, prov.name);
    let r, j;
    try {
      r = await doFetch(prov.url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + prov.key }, body: JSON.stringify(payload), signal: ctl && ctl.signal });
      j = await r.json().catch(() => null);
    } catch (e) { throw new GeminiError(e && e.name === 'AbortError' ? 'timeout' : 'network', `Pas de connexion à ${prov.label}.`); } finally { if (t) clearTimeout(t); }
    if (!r.ok) {
      const m = (j && j.error && j.error.message) || '';
      if (r.status === 401 || r.status === 403) throw new GeminiError('key', `Clé ${prov.label} refusée. Vérifiez-la dans Réglages.`, r.status);
      if (r.status === 402) throw new GeminiError('quota', `Crédit ${prov.label} épuisé.`, 402);
      if (r.status === 429) throw new GeminiError('quota', `Quota ${prov.label} atteint.`, 429);
      if (r.status >= 500) throw new GeminiError('server', `${prov.label} est momentanément indisponible.`, r.status);
      throw new GeminiError(prov.name, `Erreur ${prov.label} : ` + (m || 'HTTP ' + r.status).slice(0, 160), r.status);
    }
    const ch = j && j.choices && j.choices[0], msg = ch && ch.message;
    if (!msg) throw new GeminiError('empty', `${prov.label} n’a pas répondu.`);
    if (j.usage) { const u = Usage.load(); u.tok = (u.tok || 0) + (j.usage.total_tokens || 0); Usage.save(u); }
    const parts = [];
    if (msg.content) parts.push({ text: msg.content });
    (msg.tool_calls || []).forEach((c) => { let args = {}; try { args = JSON.parse(c.function.arguments || '{}'); } catch (e) { /* arguments illisibles */ } parts.push({ functionCall: { id: c.id, name: c.function.name, args } }); });
    return { candidates: [{ content: { role: 'model', parts }, finishReason: ch.finish_reason === 'length' ? 'MAX_TOKENS' : 'STOP' }], provider: prov.name };
  }
  const openaiGenerate = (opts, body) => compatGenerate(PROVIDERS.openai(opts), opts, body);
  const deepseekGenerate = (opts, body) => compatGenerate(PROVIDERS.deepseek(opts), opts, body);

  /** Chaîne des fournisseurs : Gemini → OpenAI → DeepSeek (selon les clés). Gemini est sauté pour la journée
   *  quand son quota gratuit est atteint et qu'un autre fournisseur existe (pas de requête perdue). */
  function chain(opts) {
    const c = [], others = !!(opts.openaiKey || opts.deepseekKey);
    // 9.6 : Gemini → DeepSeek → OpenAI ; Gemini sauté tant que toutes ses clés/modèles sont en pause et qu'un secours existe
    if (opts.key && !(others && !opts.forceGemini && Quota.geminiDown(opts))) c.push(['Gemini', geminiGenerate]);
    const up = (n) => !Quota.blocked(Quota.id(n, '', ''));
    if (opts.deepseekKey && (up('deepseek') || !c.length)) c.push(['DeepSeek', deepseekGenerate]);
    if (opts.openaiKey && (up('openai') || !c.length)) c.push(['OpenAI', openaiGenerate]);
    if (!c.length && opts.deepseekKey) c.push(['DeepSeek', deepseekGenerate]);
    if (!c.length && opts.key) c.push(['Gemini', geminiGenerate]);
    return c;
  }
  /** 8.3 : ajoute la consigne de langue au prompt système (sauf opts.noLang : traduction, transcription, tests). */
  function withLang(opts, body) {
    const lang = opts.lang || curLang();
    if (opts.noLang || lang === 'fr-FR') return body;
    const si = body.systemInstruction && body.systemInstruction.parts ? body.systemInstruction.parts.map((p) => p.text || '').join('\n') : '';
    if (/STRICTEMENT en/.test(si)) return body;
    const extra = langRule(lang) + (opts.jsonOut ? ' Garde exactement les clés JSON, les nombres et le format demandés ; seuls les textes destinés à l’utilisateur sont traduits.' : '');
    return Object.assign({}, body, { systemInstruction: { parts: [{ text: si ? extra + '\n' + si : extra }] } });
  }
  async function generate(opts, body) {
    body = withLang(opts, body);
    const c = chain(opts);
    if (!c.length) throw new GeminiError('nokey', 'Ajoutez une clé Gemini, OpenAI ou DeepSeek dans Réglages.');
    let last = null;
    for (let i = 0; i < c.length; i++) {
      const isLast = i === c.length - 1;
      // 9.6 : on n'attend la fin d'une minute de quota Gemini que si aucun secours ne suit
      const o = c[i][0] === 'Gemini' ? Object.assign({}, opts, { allowWait: isLast && opts.allowWait !== false && !opts.noWait }) : opts;
      try {
        const j = await c[i][1](o, body);
        if (c[i][0] !== 'Gemini') Status.set(c[i][0].toLowerCase(), 'ok');
        return j;
      } catch (e) {
        last = e;
        if (c[i][0] !== 'Gemini' && e && e.code === 'quota') Quota.mark(Quota.id(c[i][0].toLowerCase(), '', ''), 'rpd', 3 * 3600e3);
        if (isLast || !(e && FALLBACK_CODES[e.code])) {
          if (e && e.code === 'quota') Status.set('local', 'down', e.quotaKind === 'rpm' ? 'minute' : 'jour');
          throw e;
        }
        if (opts.onFallback) opts.onFallback(e, c[i + 1][0]);
        if (root.AIEvents) root.AIEvents.emit('fallback', { from: c[i][0], to: c[i + 1][0], code: e.code, quotaKind: e.quotaKind });
      }
    }
    throw last || new GeminiError('empty', 'Aucune réponse.');
  }
  const hasAnyKey = (o) => !!(o && (o.key || o.openaiKey || o.deepseekKey));

  /* ---------- cache des réponses (questions générales sans outil) ---------- */
  const Cache = {
    max: 120, ttl: 24 * 3600e3, mem: null,
    _load() { if (this.mem) return this.mem; try { this.mem = JSON.parse((root.localStorage && root.localStorage.getItem('rf.aicache')) || '{}'); } catch (e) { this.mem = {}; } return this.mem; },
    _save() { try { root.localStorage && root.localStorage.setItem('rf.aicache', JSON.stringify(this.mem)); } catch (e) { /* quota */ } },
    key(text) { return String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim(); },
    get(text) { const m = this._load(), e = m[this.key(text)]; if (!e || Date.now() - e.t > this.ttl) return null; e.h = Date.now(); return e.v; },
    put(text, v) {
      const m = this._load(); m[this.key(text)] = { v, t: Date.now(), h: Date.now() };
      const ks = Object.keys(m); if (ks.length > this.max) ks.sort((a, b) => m[a].h - m[b].h).slice(0, ks.length - this.max).forEach((k) => delete m[k]);
      this._save();
    },
    clear() { this.mem = {}; this._save(); },
  };

  /* ---------- 8.1 : cache sémantique local (IndexedDB, 30 jours) ----------
   * Avant tout appel : empreinte = type de question + case GPS arrondie (≈ 1 km) + lieu interrogé + mots utiles de la
   * question. Même empreinte, ou question très proche (≥ 80 % de mots utiles en commun) dans la même case et pour le
   * même lieu → réponse locale, aucun appel. Les récits de lieux (kind « recit ») sont gardés sans limite de durée. */
  const STOP = new Set('a au aux avec c ce ces cet cette d dans de des du elle en est et il je la le les leur lui ma me mes moi mon ne nous on ou par pas pour qu que quel quelle quels quelles qui quoi sa se ses son sur ta te tes toi ton tu un une vous y l j m n s t est-ce estce peux pouvez dis dire donne explique raconte moi stp svp plait sait sais savoir'.split(' '));
  function words(q) {
    return String(q || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]+/g, ' ').split(' ')
      .filter((w) => w && !STOP.has(w)).map((w) => (w.length > 4 ? w.replace(/(es|s|x)$/, '') : w));
  }
  function similarity(a, b) {
    const A = new Set(words(a)), B = new Set(words(b));
    if (!A.size && !B.size) return String(a).trim().toLowerCase() === String(b).trim().toLowerCase() ? 1 : 0;
    let n = 0; A.forEach((w) => { if (B.has(w)) n++; });
    return n / (A.size + B.size - n);
  }
  const cellOf = (lat, lon, prec) => (lat == null || lon == null ? '-' : (Math.round(lat / prec) * prec).toFixed(3) + ',' + (Math.round(lon / prec) * prec).toFixed(3));
  function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
  const SemCache = {
    ttl: 30 * 86400e3, max: 600, mem: new Map(), dbp: null,
    bucket(o) { return [(o.kind || 'question') + '@' + (o.lang || curLang()), o.lat != null ? cellOf(o.lat, o.lon, o.prec || 0.01) : '-', String(o.poi || '').toLowerCase()].join('|'); },
    key(o) { return this.bucket(o) + '|' + hashStr(words(o.q).sort().join(' ')); },
    _db() {
      if (this.dbp) return this.dbp;
      this.dbp = new Promise((res) => {
        try {
          if (typeof indexedDB === 'undefined') return res(null);
          const rq = indexedDB.open('rf-aicache', 1);
          rq.onupgradeneeded = () => { const st = rq.result.createObjectStore('qa', { keyPath: 'k' }); st.createIndex('b', 'b'); };
          rq.onsuccess = () => res(rq.result); rq.onerror = () => res(null); rq.onblocked = () => res(null);
        } catch (e) { res(null); }
      });
      return this.dbp;
    },
    async _all(b) {
      const db = await this._db();
      if (!db) return Array.from(this.mem.values()).filter((e) => e.b === b);
      return new Promise((res) => { try { const r = db.transaction('qa').objectStore('qa').index('b').getAll(b); r.onsuccess = () => res(r.result || []); r.onerror = () => res([]); } catch (e) { res([]); } });
    },
    async _put(e) {
      const db = await this._db();
      if (!db) { this.mem.set(e.k, e); if (this.mem.size > this.max) this.mem.delete(this.mem.keys().next().value); return; }
      try { db.transaction('qa', 'readwrite').objectStore('qa').put(e); } catch (x) { /* plein : ignoré */ }
      if (Math.random() < 0.05) this.prune();
    },
    /** Réponse en cache pour { kind, q, lat, lon, poi } ou null. */
    async get(o, minSim) {
      const b = this.bucket(o), k = this.key(o), now = Date.now();
      const list = (await this._all(b)).filter((e) => !e.exp || e.exp > now);
      const exact = list.find((e) => e.k === k);
      const best = exact || list.map((e) => ({ e, s: similarity(o.q, e.q) })).filter((x) => x.s >= (minSim || 0.8)).sort((a, b2) => b2.s - a.s).map((x) => x.e)[0];
      if (best) { Usage.hit(o.kind || 'question'); return best.v; }
      return null;
    },
    /** permanent : true pour les récits de lieux (générés une seule fois). */
    async put(o, v, permanent) {
      if (!v) return;
      const now = Date.now();
      await this._put({ k: this.key(o), b: this.bucket(o), q: String(o.q || ''), v, t: now, exp: permanent ? 0 : now + this.ttl });
    },
    async prune() {
      const db = await this._db(); if (!db) return;
      try {
        const st = db.transaction('qa', 'readwrite').objectStore('qa'), now = Date.now();
        const r = st.getAll();
        r.onsuccess = () => {
          const all = r.result || [];
          all.filter((e) => e.exp && e.exp < now).forEach((e) => st.delete(e.k));
          const live = all.filter((e) => e.exp && e.exp >= now).sort((a, b) => a.t - b.t);
          live.slice(0, Math.max(0, live.length - this.max)).forEach((e) => st.delete(e.k));
        };
      } catch (e) { /* ignoré */ }
    },
    /** Vide les réponses (les récits de lieux, permanents, sont gardés sauf all = true). */
    async clear(all) {
      Array.from(this.mem.values()).forEach((e) => { if (all || e.exp) this.mem.delete(e.k); });
      const db = await this._db(); if (!db) return;
      try { const st = db.transaction('qa', 'readwrite').objectStore('qa'); if (all) st.clear(); else { const r = st.getAll(); r.onsuccess = () => (r.result || []).forEach((e) => { if (e.exp) st.delete(e.k); }); } } catch (e) { /* ignoré */ }
    },
  };


  /* ---------- 9.6 : quotas, rotation des clés et des modèles, état du fournisseur ----------
   * Les quotas gratuits de Gemini sont comptés par projet Google et par modèle : plusieurs clés de projets différents,
   * et les modèles « Flash-Lite », donnent chacun leur propre quota. Une erreur 429 est classée :
   *   • quota par minute (RPM) → cette clé/ce modèle est mis en pause jusqu'à la fin de la minute (délai donné par Google) ;
   *   • quota du jour (RPD) → en pause jusqu'à minuit, heure du Pacifique (remise à zéro de Google).
   * On passe aussitôt à la combinaison clé/modèle suivante, puis au fournisseur suivant. On n'attend la fin d'une minute
   * que s'il ne reste aucune autre possibilité (au plus 2 essais, attente maximale 60 s). */
  const LITE_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-2.5-flash-lite'];
  /** Clés saisies (une par ligne, ou séparées par des virgules / points-virgules / espaces). */
  function parseKeys(k) { const seen = new Set(); return String(k || '').split(/[\r\n,;]+/).map((x) => x.trim()).filter((x) => x.length >= 1 && !seen.has(x) && seen.add(x)); }
  /** Prochain minuit à Los Angeles (remise à zéro des quotas journaliers Google), en ms. */
  function nextPacificMidnight(now) {
    now = now || Date.now();
    let off = 8;                                                         // PST ; PDT (été) = 7
    try {
      const f = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', hour12: false, timeZoneName: 'short' }).formatToParts(new Date(now));
      const tz = (f.find((x) => x.type === 'timeZoneName') || {}).value || ''; if (/PDT/.test(tz)) off = 7;
    } catch (e) { /* Intl absent */ }
    const d = new Date(now - off * 3600e3);                               // heure locale du Pacifique exprimée en UTC
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1) + off * 3600e3;
  }
  /** Classe une réponse 429 : { kind: 'rpm' | 'rpd', waitMs }. */
  function classify429(j, now) {
    const err = (j && j.error) || {}, det = err.details || [];
    const txt = (err.message || '') + ' ' + JSON.stringify(det);
    let retry = 0;
    for (const d of det) if (d && /RetryInfo/.test(d['@type'] || '') && d.retryDelay) { const m = /([\d.]+)s/.exec(d.retryDelay); if (m) retry = Math.ceil(+m[1] * 1000); }
    if (!retry) { const m = /retry in ([\d.]+)\s*s/i.exec(txt); if (m) retry = Math.ceil(+m[1] * 1000); }
    if (/PerDay|per day|daily|RequestsPerDay|per_day/i.test(txt)) return { kind: 'rpd', waitMs: nextPacificMidnight(now) - (now || Date.now()) };
    if (/PerMinute|per minute|per_minute|RequestsPerMinute|TokensPerMinute/i.test(txt) || (retry && retry <= 120e3)) return { kind: 'rpm', waitMs: Math.max(2000, Math.min(65e3, retry || 60e3)) };
    if (/credit|billing|insufficient/i.test(txt)) return { kind: 'rpd', waitMs: nextPacificMidnight(now) - (now || Date.now()) };
    return { kind: 'rpm', waitMs: 60e3 };                               // inconnu : on suppose la minute
  }
  const Quota = {
    _k: 'rf.aiquota', _m: null, rr: 0,
    load() { let q = null; try { q = root.localStorage ? JSON.parse(root.localStorage.getItem(this._k) || 'null') : this._m; } catch (e) { /* ignoré */ } q = q || {}; const now = Date.now(); Object.keys(q).forEach((k) => { if (q[k].until < now) delete q[k]; }); return q; },
    save(q) { try { if (root.localStorage) root.localStorage.setItem(this._k, JSON.stringify(q)); else this._m = q; } catch (e) { /* ignoré */ } },
    id: (prov, key, model) => prov + ':' + String(key || '').slice(-6) + ':' + (model || ''),
    blocked(id) { const e = this.load()[id]; return e && e.until > Date.now() ? e : null; },
    mark(id, kind, waitMs) { const q = this.load(); q[id] = { kind, until: Date.now() + waitMs, at: Date.now() }; this.save(q); },
    clear(id) { const q = this.load(); if (q[id]) { delete q[id]; this.save(q); } },
    reset() { this.save({}); },
    /** Combinaisons Gemini clé × modèle, en tournant (round-robin) d'un appel à l'autre ; modèle choisi d'abord, puis les Lite. */
    combos(opts) {
      const keys = parseKeys(opts.key); if (!keys.length) return [];
      const models = [opts.model || MODELS[0].id].concat(opts.noModelFallback ? [] : LITE_MODELS).filter((m, i, a) => m && a.indexOf(m) === i);
      const start = this.rr++ % keys.length, out = [];
      for (const m of models) for (let i = 0; i < keys.length; i++) out.push({ key: keys[(start + i) % keys.length], model: m });
      return out;
    },
    /** Tout Gemini est-il en pause (et jusqu'à quand) ? */
    geminiDown(opts) {
      const c = this.combos(Object.assign({}, opts)); if (!c.length) return null;
      let soonest = Infinity, daily = true, quota = false;
      for (const x of c) {
        const b = this.blocked(this.id('gemini', x.key, x.model)); if (!b) return null;
        if (b.kind === 'bad') continue;                                   // clé refusée / modèle absent : pas un quota
        quota = true; soonest = Math.min(soonest, b.until); if (b.kind !== 'rpd') daily = false;
      }
      return quota ? { until: soonest, daily } : null;
    },
    /** État par clé (réglages) : [{ tail, state: 'ok' | 'rpm' | 'rpd' | 'bad', until }]. */
    keyStates(keyStr, model) {
      return parseKeys(keyStr).map((k) => {
        const ms = [model || MODELS[0].id].concat(LITE_MODELS);
        const bs = ms.map((m) => this.blocked(this.id('gemini', k, m)));
        const bad = bs.find((b) => b && b.kind === 'bad');
        const p = bs[0];                                                   // état du modèle choisi ; les Lite de secours à part
        return { tail: '…' + k.slice(-4), state: bad && bs.every(Boolean) ? 'bad' : p && p.kind !== 'bad' ? p.kind : 'ok', until: p ? p.until : 0, liteFree: bs.slice(1).some((b) => !b) };
      });
    },
  };
  /** 9.6 : fournisseur actuellement utilisé, pour l'indicateur 🟢 / 🟡 / 🔴 (écouteurs : AI.onStatus). */
  const Status = {
    cur: { provider: '', level: '', at: 0 }, fns: [],
    set(provider, level, info) { const prev = this.cur; this.cur = { provider, level, at: Date.now(), info: info || '' }; if (prev.provider !== provider || prev.level !== level) this.fns.forEach((f) => { try { f(this.cur, prev); } catch (e) { /* ignoré */ } }); },
  };

  /* 7.5 : compteur d'usage du jour (par type) et quota atteint → plus d'appels « confort » jusqu'au lendemain */
  const Usage = {
    _k: () => 'rf.aiusage', day: () => new Date().toISOString().slice(0, 10),
    _m: null,
    load() { let u = null; try { u = root.localStorage ? JSON.parse(root.localStorage.getItem(this._k()) || 'null') : this._m; } catch (e) { /* ignoré */ } if (!u || u.day !== this.day()) u = { day: this.day(), n: {}, quota: {} }; return u; },
    save(u) { try { if (root.localStorage) root.localStorage.setItem(this._k(), JSON.stringify(u)); else this._m = u; } catch (e) { /* ignoré */ } },
    add(kind, tokens, prov) { const u = this.load(); u.n[kind] = (u.n[kind] || 0) + 1; u.tok = (u.tok || 0) + (tokens || 0); if (prov) { u.p = u.p || {}; u.p[prov] = (u.p[prov] || 0) + 1; } this.save(u); },
    /** 8.1 : réponses servies par le cache local (aucun appel). */
    hit(kind) { const u = this.load(); u.c = u.c || {}; u.c[kind] = (u.c[kind] || 0) + 1; this.save(u); },
    hitQuota(kind) { const u = this.load(); u.quota[kind] = Date.now(); this.save(u); },
    quotaToday(kind) { return !!this.load().quota[kind]; },
    total() { const u = this.load(); return Object.values(u.n).reduce((a, b) => a + b, 0); },
  };
  async function geminiGenerate(opts, body) {
    const model = opts.model || MODELS[0].id, model0 = model;
    const kind = opts.kind || 'texte';
    Usage.add(kind, 0, 'gemini');
    const doFetch = opts.fetchImpl || ((u, init) => fetch(u, init));
    const send = async (u, headers, payload) => {
      const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const t = ctl ? setTimeout(() => ctl.abort(), opts.timeoutMs || 30000) : null;
      try {
        const r = await doFetch(u, { method: 'POST', headers, body: JSON.stringify(payload), signal: opts.signal || (ctl && ctl.signal) });
        const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch (e) { /* corps non JSON */ }
        return { ok: r.ok, status: r.status, j };
      } finally { if (t) clearTimeout(t); }
    };
    const prep = (b, mdl) => {
      const model = mdl || model0;
      const c = JSON.parse(JSON.stringify(b));
      // 8.1 : réponses courtes → réflexion réduite (sinon la « réflexion » du modèle mange le budget de jetons de sortie)
      const g = c.generationConfig || {};
      if (!thinkOff && g.maxOutputTokens && g.maxOutputTokens <= 400 && !g.thinkingConfig) {
        const m = /gemini-(\d+)(?:\.(\d+))?/.exec(model);
        if (m && +m[1] >= 3) g.thinkingConfig = { thinkingLevel: 'low' };
        else if (m && +m[1] === 2 && +(m[2] || 0) >= 5 && !/pro/.test(model)) g.thinkingConfig = { thinkingBudget: 0 };
        c.generationConfig = g;
      }
      if (c.tools) c.tools = c.tools.map((t) => (t.functionDeclarations ? { functionDeclarations: (upperCase ? upperTypes : lowerTypes)(t.functionDeclarations) } : t));
      return c;
    };
    const urlOf = (m) => `${API}/models/${encodeURIComponent(m)}:generateContent`;
    const attempt = async (payload, key, m) => {
      const u = urlOf(m || model);
      try { return await send(u, { 'Content-Type': 'application/json', 'x-goog-api-key': key }, payload); }
      catch (e) {
        if (e && e.name === 'AbortError') throw new GeminiError('timeout', 'Gemini met trop de temps à répondre.');
        try { return await send(`${u}?key=${encodeURIComponent(key)}`, { 'Content-Type': 'application/json' }, payload); }
        catch (e2) { throw new GeminiError('network', 'Pas de connexion à Gemini. Vérifiez votre réseau.'); }
      }
    };
    // 9.6 : rotation clé × modèle ; 429 → pause de la combinaison (minute ou jour) et combinaison suivante
    const combos = Quota.combos(Object.assign({}, opts, { model }));
    if (!combos.length) throw new GeminiError('nokey', 'Ajoutez une clé Gemini dans Réglages.');
    // clé corrigée, modèle revenu… : si tout n'est bloqué que par des refus (et non des quotas), on réessaie
    if (combos.every((cb) => { const b = Quota.blocked(Quota.id('gemini', cb.key, cb.model)); return b && b.kind === 'bad'; })) combos.forEach((cb) => Quota.clear(Quota.id('gemini', cb.key, cb.model)));
    let lastErr = null, firstErr = null, rpmOnly = true, tried = 0, sawQuota = false;
    for (let round = 0; round < 3; round++) {
      for (const cb of combos) {
        const qid = Quota.id('gemini', cb.key, cb.model);
        if (Quota.blocked(qid)) continue;
        tried++;
        let res = await attempt(prep(body, cb.model), cb.key, cb.model);
        if (!res.ok && res.status === 400 && !thinkOff && /thinking/i.test((res.j && res.j.error && res.j.error.message) || '')) { thinkOff = true; res = await attempt(prep(body, cb.model), cb.key, cb.model); }
        if (!res.ok && body.tools && mapError(res.status, res.j, cb.model).code === 'schema') { upperCase = !upperCase; res = await attempt(prep(body, cb.model), cb.key, cb.model); }
        if (res.ok) {
          if (res.j && res.j.usageMetadata) { const u = Usage.load(); u.tok = (u.tok || 0) + (res.j.usageMetadata.totalTokenCount || 0); Usage.save(u); }
          Status.set('gemini', 'ok', cb.model + (cb.key !== combos[0].key ? ' (clé ' + cb.key.slice(-4) + ')' : ''));
          if (res.j) res.j.provider = 'gemini';
          return res.j;
        }
        const err = mapError(res.status, res.j, cb.model);
        lastErr = err; if (res.status !== 429 && !firstErr) firstErr = err;
        if (res.status === 429) {
          const c = classify429(res.j);
          Quota.mark(qid, c.kind, c.waitMs); sawQuota = true;
          if (c.kind === 'rpd') { rpmOnly = false; Usage.hitQuota('texte'); }
          err.quotaKind = c.kind; err.waitMs = c.waitMs;
          if (opts.onQuota) opts.onQuota(c, cb);
          continue;                                                       // combinaison suivante, sans attendre
        }
        if (err.code === 'model') { Quota.mark(qid, 'bad', 7 * 86400e3); continue; }            // modèle absent pour cette clé
        if (err.code === 'key') { Quota.mark(qid, 'bad', 6 * 3600e3); rpmOnly = false; continue; } // clé refusée : on essaie les autres
        throw err;                                                        // réseau, serveur… : le fournisseur suivant prend le relais
      }
      // plus aucune combinaison libre : on n'attend la minute que si rien d'autre n'est possible
      const down = Quota.geminiDown(Object.assign({}, opts, { model }));
      if (!down || down.daily || !rpmOnly || !opts.allowWait || round === 2) break;
      if (down.until - Date.now() > (opts.maxWaitMs || 20e3)) break;    // reprise annoncée trop lointaine : message calme plutôt qu'un long silence
      const wait = Math.min(60e3, Math.max(1000 * Math.pow(2, round), down.until - Date.now()));   // backoff : 1 s, 2 s, 4 s… jamais plus de 60 s
      Status.set('gemini', 'wait', 'pause ' + Math.round(wait / 1000) + ' s');
      await new Promise((r) => setTimeout(r, opts.waitScale != null ? wait * opts.waitScale : wait));
      for (const cb of combos) { const qid = Quota.id('gemini', cb.key, cb.model), b = Quota.blocked(qid); if (b && b.kind === 'rpm' && b.until - Date.now() < 1500) Quota.clear(qid); }
      if (opts.waitScale != null) combos.forEach((cb) => { const qid = Quota.id('gemini', cb.key, cb.model), b = Quota.blocked(qid); if (b && b.kind === 'rpm') Quota.clear(qid); });
    }
    const down = Quota.geminiDown(Object.assign({}, opts, { model }));
    if (sawQuota || (down && !tried)) {
      const daily = down ? down.daily : lastErr && lastErr.quotaKind === 'rpd';
      Status.set('gemini', daily ? 'day' : 'minute');
      const e = new GeminiError('quota', daily ? 'Quota gratuit Gemini du jour atteint.' : 'Quota gratuit Gemini de la minute atteint.', 429);
      e.quotaKind = daily ? 'rpd' : 'rpm'; e.until = down ? down.until : 0;
      throw e;
    }
    throw firstErr || lastErr || new GeminiError('empty', 'Aucune réponse de Gemini.');
    return res.j;
  }

  const textOf = (content) => ((content && content.parts) || []).filter((p) => typeof p.text === 'string' && !p.thought).map((p) => p.text).join('').trim();

  /**
   * Boucle conversationnelle avec appels d'outils.
   * opts = { key, model, system, contents (historique), parts (message utilisateur), tools:boolean, run(name, args) → any, onTool?, maxSteps? }
   * → { text, contents, used: [noms d'outils] }
   */
  async function ask(opts) {
    if (!hasAnyKey(opts)) throw new GeminiError('nokey', 'Ajoutez une clé Gemini, OpenAI ou DeepSeek dans Réglages pour utiliser l’assistant.');
    const contents = (opts.contents || []).slice();
    // 8.1 : données variables (contexte) à la fin, après l'historique — le début de la requête reste identique
    contents.push({ role: 'user', parts: (opts.context ? [contextPart(opts.context)] : []).concat(opts.parts) });
    const used = [];
    const maxSteps = opts.maxSteps || 6;
    let budget = opts.maxTokens || 700;
    for (let step = 0; step < maxSteps; step++) {
      const body = { systemInstruction: { parts: [{ text: opts.system || '' }] }, contents, generationConfig: { temperature: 0.4, maxOutputTokens: budget } };
      if (opts.tools !== false) { body.tools = [{ functionDeclarations: functionDeclarations() }]; body.toolConfig = { functionCallingConfig: { mode: 'AUTO' } }; }
      const j = await generate(opts, body);
      const cand = j && j.candidates && j.candidates[0];
      if (!cand) {
        if (j && j.promptFeedback && j.promptFeedback.blockReason) throw new GeminiError('blocked', 'Gemini a refusé de répondre à cette demande.');
        throw new GeminiError('empty', 'Gemini n’a pas répondu. Réessayez.');
      }
      const content = cand.content && cand.content.parts ? cand.content : { role: 'model', parts: [] };
      const calls0 = content.parts.filter((p) => p.functionCall);
      // budget de sortie trop court (réponse vide) : un seul nouvel essai avec un budget plus large
      if (!calls0.length && !textOf(content) && cand.finishReason === 'MAX_TOKENS' && budget < 600) { budget = Math.min(600, budget * 3); step--; continue; }
      contents.push(content); // renvoyé tel quel (signatures de réflexion comprises)
      const calls = calls0;
      if (!calls.length) {
        let text = textOf(content);
        if (!text && cand.finishReason && cand.finishReason !== 'STOP' && cand.finishReason !== 'MAX_TOKENS') throw new GeminiError('blocked', 'Je ne peux pas répondre à cette demande.');
        if (text && cand.finishReason === 'MAX_TOKENS') text = cutSentence(text);       // jamais de phrase coupée en plein milieu
        return { text: text || 'Je n’ai pas de réponse à donner.', contents: stripContext(contents), used };
      }
      const replies = [];
      for (const p of calls) {
        const fc = p.functionCall; used.push(fc.name);
        if (opts.onTool) opts.onTool(fc.name, fc.args || {});
        let result;
        try { result = await opts.run(fc.name, fc.args || {}); } catch (e) { result = { error: String((e && e.message) || e) }; }
        if (result == null || typeof result !== 'object' || Array.isArray(result)) result = { result };
        const fr = { name: fc.name, response: result };
        if (fc.id) fr.id = fc.id;
        replies.push({ functionResponse: fr });
      }
      contents.push({ role: 'user', parts: replies });
    }
    return { text: 'Je n’ai pas réussi à terminer cette demande.', contents: stripContext(contents), used };
  }
  /** Coupe à la dernière phrase complète (réponse tronquée par la limite de jetons). */
  function cutSentence(t) {
    t = String(t || '').trim();
    if (/[.!?…»]$/.test(t)) return t;
    const k = Math.max(t.lastIndexOf('. '), t.lastIndexOf('! '), t.lastIndexOf('? '), t.lastIndexOf('… '));
    return k > 20 ? t.slice(0, k + 1) : t.replace(/[,;:\s]+\S*$/, '') + '.';
  }

  /** Garde les derniers échanges complets (un échange commence par un message texte/audio de l'utilisateur). */
  function trimHistory(contents, maxExchanges) {
    const starts = [];
    contents.forEach((c, i) => { if (c.role === 'user' && !c.parts.some((p) => p.functionResponse)) starts.push(i); });
    if (starts.length <= maxExchanges) return contents;
    return contents.slice(starts[starts.length - maxExchanges]);
  }
  /** Remplace l'audio par un marqueur texte avant stockage (évite de renvoyer des Mo à chaque tour). */
  function stripAudio(contents) {
    return contents.map((c) => (c.role === 'user' && c.parts.some((p) => p.inlineData)
      ? { role: 'user', parts: c.parts.filter((p) => !p.inlineData).concat(c.parts.some((p) => p.text) ? [] : [{ text: '[message vocal]' }]) }
      : c));
  }

  /* ---------- résumé du trajet ---------- */
  function summaryPrompt(f) {
    return 'Résume ce trajet pour un conducteur en 2 phrases courtes maximum (40 mots), en français, sans markdown. Dis l’essentiel : durée, retard éventuel et cause, alerte la plus importante sur la route, météo si elle pose problème, et un conseil concret si pertinent. N’invente rien : n’utilise que ces données.\n' + JSON.stringify(f);
  }
  async function summarize(opts, facts) {
    const r = await ask(Object.assign({}, opts, { tools: false, maxTokens: 150, parts: [{ text: summaryPrompt(facts) }], contents: [], system: 'Tu es l’assistant de conduite de RoadFusion Pulse. Réponds uniquement par le résumé demandé.' }));
    return r.text;
  }
  /** Résumé local (sans clé ou en cas d'erreur) : mêmes faits, phrases fixes. */
  function localSummary(f) {
    const parts = [];
    parts.push(`${f.dest ? 'Vers ' + f.dest + ' : ' : ''}${f.dur_min} min pour ${f.dist_km} km${f.arrival ? ', arrivée vers ' + f.arrival : ''}.`);
    const al = f.alerts || [];
    if (f.delay_min > 0) parts.push(`Compter environ ${f.delay_min} min de retard dû aux incidents signalés.`);
    if (al.length) { const a = al[0]; parts.push(`${al.length} alerte${al.length > 1 ? 's' : ''} sur la route, la plus proche : ${a.label}${a.in_km != null ? ' dans ' + a.in_km + ' km' : ''}.`); }
    else parts.push('Aucune alerte signalée sur la route.');
    if (f.weather && f.weather.length) parts.push('Météo : ' + f.weather[0] + '.');
    return parts.join(' ');
  }

  /* ---------- audio ---------- */
  /** Float32 mono → WAV 16 bits, ré-échantillonné à `rate`. */
  function encodeWav(samples, srcRate, rate) {
    rate = rate || 16000;
    const ratio = srcRate / rate, n = Math.floor(samples.length / ratio);
    const buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    const wr = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    wr(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); wr(8, 'WAVE'); wr(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); wr(36, 'data'); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) {
      // moyenne locale (anti-repliement simple) puis conversion
      const a = Math.floor(i * ratio), b = Math.max(a + 1, Math.floor((i + 1) * ratio));
      let s = 0; for (let k = a; k < b && k < samples.length; k++) s += samples[k]; s /= (b - a);
      s = Math.max(-1, Math.min(1, s)); v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return new Uint8Array(buf);
  }
  function toBase64(bytes) {
    let bin = ''; const CH = 0x8000;
    for (let i = 0; i < bytes.length; i += CH) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    return typeof btoa === 'function' ? btoa(bin) : Buffer.from(bin, 'binary').toString('base64');
  }

  const api = { Quota, Status, parseKeys, classify429, nextPacificMidnight, LITE_MODELS, onStatus: (f) => Status.fns.push(f), LANG_NAME, curLang, langRule, withLang, Cache, SemCache, similarity, words, cutSentence, Usage, deepseekGenerate, compatGenerate, chain, hasAnyKey, systemFixed, contextPart, stripContext, PROVIDERS, toOpenAI, openaiGenerate, geminiGenerate, API, MODELS, GeminiError, functionDeclarations, systemPrompt, ask, generate, trimHistory, stripAudio, summarize, summaryPrompt, localSummary, encodeWav, toBase64, upperTypes, lowerTypes, _setUpper: (v) => { upperCase = v; } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.AI = api;
})(typeof window !== 'undefined' ? window : globalThis);

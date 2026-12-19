/* RoadFusion Pulse 12.5.4 — rapports d'erreurs automatiques (anonymes).
   Une erreur JavaScript → un court rapport : version, message, fichier:ligne, modèle du téléphone.
   Avant l'envoi, tout ce qui pourrait être personnel est effacé : positions et nombres à décimales, clés (Gemini,
   GitHub, OpenAI), adresses e-mail, paramètres et chemins d'adresses web, numéros longs.
   Au plus 10 rapports par jour, 1 par erreur et par jour. Envoyés sur un canal ntfy secret, rangés par un robot
   GitHub dans le dépôt privé rfp-maj (reports/). Désactivable : Écouter › Réglages… › Rapports d'erreurs. */
(function (root) {
  'use strict';
  // autonome : chargé avant le reste de l'application, pour capter aussi les erreurs du démarrage
  const store = {
    get: (k, d) => { try { const v = localStorage.getItem('rfp.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: (k, v) => { try { localStorage.setItem('rfp.' + k, JSON.stringify(v)); } catch (e) { /* plein */ } },
  };
  const RF = () => window.RF || {};
  const TOPIC = 'rfp-err-7e388e8a94772c8890e69922', MAX_DAY = 10, Q = 'err.q';
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };

  /** Efface tout ce qui pourrait être personnel. */
  function scrub(s) {
    return String(s == null ? '' : s)
      .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[clé]').replace(/github_pat_[0-9A-Za-z_]+/g, '[clé]').replace(/\bgh[pousr]_[0-9A-Za-z]{10,}/g, '[clé]').replace(/\bsk-[0-9A-Za-z_-]{10,}/g, '[clé]')
      .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[e-mail]')
      .replace(/(https?:\/\/[^\s/?#'")]+)[^\s'")]*/g, '$1/…')
      .replace(/-?\d{1,3}\.\d{3,}/g, '[nombre]')
      .replace(/\d{6,}/g, '[nombre]')
      .slice(0, 600);
  }
  /** Seulement le nom du fichier et la ligne (jamais le chemin complet). */
  const where = (f, l, c) => (String(f || '').split(/[\\/]/).pop().split('?')[0] || '?') + ':' + (l || 0) + ':' + (c || 0);
  const frames = (stack) => String(stack || '').split('\n').slice(0, 6).map((x) => { const m = /([^\/\s()]+\.js)(?:\?[^:]*)?:(\d+):(\d+)/.exec(x); return m ? m[1] + ':' + m[2] : ''; }).filter(Boolean).slice(0, 4);
  const device = () => { const m = /Android\s+([\d.]+);\s*([^;)]+)/.exec(navigator.userAgent || ''); return m ? 'Android ' + m[1] + ' · ' + m[2].trim().slice(0, 30) : 'autre'; };

  const enabled = () => store.get('err.on', true) !== false;
  /** Prépare un rapport ; renvoie false s'il est écarté (désactivé, déjà vu aujourd'hui, plus de 10 aujourd'hui). */
  function report(msg, file, line, col, stack) {
    if (!enabled()) return false;
    const day = today(), st = store.get('err.day', null);
    const d = st && st.d === day ? st : { d: day, n: 0, seen: {} };
    const sig = scrub(msg).slice(0, 120) + '@' + where(file, line, col);
    if (d.seen[sig] || d.n >= MAX_DAY) return false;
    d.seen[sig] = 1; d.n += 1; store.set('err.day', d);
    const r = { v: RF().VERSION || '?', apk: window.__RFP_APK_CODE || 0, t: new Date().toISOString().slice(0, 16), msg: scrub(msg), at: where(file, line, col), stack: frames(stack), dev: device(), lang: (navigator.language || '').slice(0, 5), ota: (localStorage.getItem('rf.ota.ver') || '') };
    const q = store.get(Q, []) || []; q.push(r); store.set(Q, q.slice(-20));
    setTimeout(flush, 2000);
    return r;
  }
  let sending = false;
  /** Envoie les rapports en attente (connexion requise ; rien si l'économiseur de données est actif). */
  async function flush() {
    if (sending || !navigator.onLine || (navigator.connection && navigator.connection.saveData)) return 0;
    const q = store.get(Q, []) || []; if (!q.length) return 0;
    sending = true; let sent = 0;
    try {
      for (const r of q) {
        const res = await fetch('https://ntfy.sh/' + TOPIC, { method: 'POST', body: JSON.stringify(r), credentials: 'omit' });
        if (!res.ok) break;
        sent++;
      }
    } catch (e) { /* on réessaiera */ } finally {
      store.set(Q, (store.get(Q, []) || []).slice(sent)); sending = false;
    }
    return sent;
  }

  window.addEventListener('error', (e) => { if (e && e.message) report(e.message, e.filename, e.lineno, e.colno, e.error && e.error.stack); });
  window.addEventListener('unhandledrejection', (e) => { const r = e && e.reason; report('Promesse rejetée : ' + (r && r.message ? r.message : r), r && r.fileName, r && r.lineNumber, 0, r && r.stack); });
  window.addEventListener('online', () => setTimeout(flush, 3000));
  setTimeout(flush, 20000);

  const api = { report, flush, scrub, enabled, set: (on) => store.set('err.on', !!on), TOPIC };
  root.RFP_REPORTS = api;
  const attach = () => { if (window.RF) window.RF.reports = api; else setTimeout(attach, 500); };
  attach();
})(window);

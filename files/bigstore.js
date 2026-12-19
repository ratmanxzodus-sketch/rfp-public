/* RoadFusion Pulse 12.1 — grande mémoire du téléphone (IndexedDB « rf-big »), jusqu'à 2,5 Go.
 * Le petit stockage (localStorage, ≈ 5 Mo, taille fixée par Android) ne garde plus que réglages et mémoires ;
 * les gros caches (données de carte OpenStreetMap, etc.) vont ici. Au-delà du budget, les plus anciens partent d'abord.
 * Le téléphone est prié de ne jamais effacer cette mémoire de lui-même (navigator.storage.persist). */
(function (root) {
  'use strict';
  const BUDGET = 2.5e9;                                  // 2,5 Go au plus (et jamais plus de 60 % de la place accordée)
  let dbp = null;
  const open = () => dbp || (dbp = new Promise((ok, ko) => {
    if (!root.indexedDB) { ko(new Error('pas d’IndexedDB')); return; }
    const rq = indexedDB.open('rf-big', 1);
    rq.onupgradeneeded = () => { const s = rq.result.createObjectStore('kv'); s.createIndex('t', 't'); };
    rq.onsuccess = () => ok(rq.result); rq.onerror = () => { dbp = null; ko(rq.error); };
  }));
  const tx = async (mode, fn) => { const db = await open(); return new Promise((ok, ko) => { const t = db.transaction('kv', mode); let r; try { r = fn(t.objectStore('kv')); } catch (e) { ko(e); return; } t.oncomplete = () => ok(r && 'result' in r ? r.result : r); t.onerror = () => ko(t.error); t.onabort = () => ko(t.error); }); };
  let used = null;
  const BigStore = {
    async get(k) { try { const r = await tx('readonly', (s) => s.get(k)); return r ? r.v : undefined; } catch (e) { return undefined; } },
    async set(k, v) {
      try {
        // 12.5.15 : un son (Blob) compte pour sa vraie taille (avant : 2 octets, la limite ne le voyait pas)
        const n = root.Blob && v instanceof root.Blob ? v.size : (typeof v === 'string' ? v.length : JSON.stringify(v).length) * 2;
        await tx('readwrite', (s) => s.put({ v, t: Date.now(), n }, k));
        used = (used || 0) + n; if (used > (await BigStore.budget())) BigStore.trim();
        return true;
      } catch (e) { return false; }
    },
    async del(k) { try { await tx('readwrite', (s) => s.delete(k)); } catch (e) { /* ignoré */ } },
    async budget() { try { const e = await navigator.storage.estimate(); return Math.min(BUDGET, (e.quota || BUDGET) * 0.6); } catch (e) { return BUDGET; } },
    /** taille totale et nombre d'entrées */
    async stats() {
      const out = { n: 0, bytes: 0, quota: 0, persisted: false };
      try { await tx('readonly', (s) => { const c = s.openCursor(); c.onsuccess = () => { const x = c.result; if (x) { out.n += 1; out.bytes += x.value.n || 0; x.continue(); } }; }); } catch (e) { /* ignoré */ }
      try { const e = await navigator.storage.estimate(); out.quota = e.quota || 0; } catch (e) { /* ignoré */ }
      try { out.persisted = await navigator.storage.persisted(); } catch (e) { /* ignoré */ }
      used = out.bytes; return out;
    },
    /** 12.5.16 : place utilisée par famille de clés (« pk » contes, « cc » contes IA, « jr » journal, autres caches). */
    async sizes() {
      const out = {};
      try {
        await tx('readonly', (s) => { const c = s.openCursor(); c.onsuccess = () => { const x = c.result; if (!x) return; const k = String(x.key), fam = /^(pk|cc|jr):/.test(k) ? k.slice(0, 2) : 'cache';
          const v = x.value && x.value.v, n = root.Blob && v instanceof root.Blob ? v.size : (x.value.n || 0); out[fam] = out[fam] || { n: 0, bytes: 0 }; out[fam].n += 1; out[fam].bytes += n; x.continue(); }; });
      } catch (e) { /* mémoire indisponible */ }
      return out;
    },
    /** 12.5.16 : « Vider le cache » : efface tout sauf les familles protégées (contes du pack, contes IA). */
    async clearCache(keep) {
      keep = keep || /^(pk|cc):/;
      let n = 0, bytes = 0;
      try {
        await tx('readwrite', (s) => { const c = s.openCursor(); c.onsuccess = () => { const x = c.result; if (!x) return; if (!keep.test(String(x.key))) { const v = x.value && x.value.v; bytes += root.Blob && v instanceof root.Blob ? v.size : (x.value.n || 0); x.delete(); n += 1; } x.continue(); }; });
      } catch (e) { /* ignoré */ }
      used = null; return { n, bytes };
    },
    /** efface les entrées les plus anciennes jusqu'à revenir à 80 % du budget */
    async trim() {
      const st = await BigStore.stats(), lim = (await BigStore.budget()) * 0.8; let over = st.bytes - lim; if (over <= 0) return 0;
      let n = 0;
      await tx('readwrite', (s) => { const c = s.index('t').openCursor(); c.onsuccess = () => { const x = c.result; if (x && over > 0) { over -= x.value.n || 0; x.delete(); n += 1; x.continue(); } }; });
      used = null; return n;
    },
  };
  root.BigStore = BigStore;
  if (typeof window === 'undefined') return;
  // le téléphone ne doit pas vider cette mémoire quand il manque de place
  try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) { /* ignoré */ }
  // migration : les données de carte déjà gardées dans le petit stockage passent dans la grande mémoire
  setTimeout(async () => {
    try {
      const ks = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (/^overpass_/.test(k)) ks.push(k); }
      for (const k of ks) { try { const v = JSON.parse(localStorage.getItem(k)); if (v) await BigStore.set(k, v); } catch (e) { /* entrée abîmée */ } localStorage.removeItem(k); }
    } catch (e) { /* ignoré */ }
  }, 3000);
})(typeof window !== 'undefined' ? window : globalThis);

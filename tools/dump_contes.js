#!/usr/bin/env node
/* RoadFusion Pulse 12.4.6 — exporte les contes livrés, découpés comme l'application les lit
   (narration + répliques, une voix par personnage). Sortie JSON sur la sortie standard.
   12.4.7 : ajoute les contes écrits plus tard (contes-extra.json : { contes: [{ id, cat, title, paras, cast, added }] }).
   Usage : node tools/dump_contes.js [dossier www] [contes-extra.json] > contes.json */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const WWW = path.resolve(process.argv[2] || path.join(__dirname, '..', 'www'));
const store = { get: (k, d) => d, set() {} };
const ctx = {
  window: {}, UI: { store }, navigator: { webdriver: true }, location: { search: 'noconte' },
  document: { readyState: 'loading' }, setTimeout, setInterval, clearInterval, Date, Math, console,
};
ctx.window.RF = { narrate: () => true, stopNarration() {} };
ctx.window.addEventListener = () => {};
ctx.globalThis = ctx;
vm.createContext(ctx);
for (const f of ['contes-enfants.js', 'contes-adultes.js', 'contes-hmong.js', 'contes-casts.js', 'contes13.js']) {
  if (!fs.existsSync(path.join(WWW, f))) continue;
  vm.runInContext(fs.readFileSync(path.join(WWW, f), 'utf8'), ctx, { filename: f });
}
const C = ctx.window.RF.contes;
const out = [];
const row = (c, cat, added) => ({
  cat, id: c.id, title: c.title, added: added || 0, words: c.paras.join(' ').split(/\s+/).length,
  segs: C.segments(c, cat).map((s) => ({ text: s.text.trim(), slot: s.vo.slot, style: s.vo.style })),
});
for (const cat of ['enfants', 'adultes', 'hmong']) for (const c of (C.LIB[cat] ? C.LIB[cat]() : [])) {
  out.push(row(c, cat, 0));
  // 12.5.5 : version classique enregistrée à part (id « …~classique »), choisie sur le téléphone
  if (c.classique) out.push(row(Object.assign({}, c, { id: c.id + '~classique', title: c.title + ' (version classique)', paras: c.paras.map((p, i) => c.classique[i] || p) }), cat, 0));
}
const extra = process.argv[3] && fs.existsSync(process.argv[3]) ? JSON.parse(fs.readFileSync(process.argv[3], 'utf8')).contes || [] : [];
for (const c of extra) {
  const cast = (c.cast || []).map((p) => ({ n: (p.n || []).map((x) => C.NORM(String(x)).trim()).filter(Boolean), s: p.s || 'personnage expressif' })).filter((p) => p.n.length);
  out.push(row(Object.assign({}, c, { cast }), c.cat, c.added));
}
process.stdout.write(JSON.stringify(out, null, 1));

#!/usr/bin/env node
/* RoadFusion Pulse 12.5.1 — choisit l'édition nationale du journal à partir de flux RSS déjà téléchargés,
   avec exactement le code du téléphone (news.js : lecture des flux ; journal.js : sélection et texte).
   Usage : node tools/journal_edition.js www feed1.xml:lemonde feed2.xml:franceinfo … > edition.json */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const WWW = path.resolve(process.argv[2]);
const store = { get: (k, d) => d, set() {} };
const ctx = { window: {}, UI: { store }, navigator: { onLine: false }, document: { getElementById: () => null }, setTimeout: () => 0, setInterval: () => 0, clearTimeout() {}, Date, Math, console, JSON, Promise, indexedDB: undefined };
ctx.window.RF = {}; ctx.window.UI = ctx.UI; ctx.window.addEventListener = () => {}; ctx.globalThis = ctx;
vm.createContext(ctx);
for (const f of ['news.js', 'journal.js']) { try { vm.runInContext(fs.readFileSync(path.join(WWW, f), 'utf8'), ctx, { filename: f }); } catch (e) { if (!ctx.window.News && f === 'news.js') throw e; } }
const N = ctx.window.News, J = ctx.window.Journal;
const arts = [];
for (const arg of process.argv.slice(3)) {
  const [file, id] = arg.split(':');
  const src = N.FEEDS.find((f) => f.id === id);
  if (!src || !fs.existsSync(file)) continue;
  arts.push(...N.parseFeed(fs.readFileSync(file, 'utf8'), src, 20));
}
const now = Date.now();
const ed = J.pick(arts.filter((a) => a.cat === 'national'), {}, now, { sport: false, max: 12 });
const items = [].concat(ed.une, ed.fd);
const lines = J.script({ une: ed.une, fd: ed.fd, local: [], sport: [] }, new Date(now)).map((l) => l.replace(/^Votre journal RFP/, 'Votre journal national RFP'));
process.stdout.write(JSON.stringify({ at: new Date(now).toISOString(), lines, items: items.map((a) => ({ title: a.title, url: a.url })) }, null, 1));

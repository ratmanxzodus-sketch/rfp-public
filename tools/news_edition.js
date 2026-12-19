#!/usr/bin/env node
/* RoadFusion Pulse 12.5.5 — « dossier » d'actualités préparé par le robot GitHub toutes les 3 heures.
   Lit des flux RSS déjà téléchargés avec le code du téléphone (news.js : parseFeed), et écrit une liste compacte :
   titre, première phrase du résumé, source, catégorie, date. Usage : node tools/news_edition.js www id:fichier.xml … */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const WWW = path.resolve(process.argv[2]);
const ctx = { window: {}, UI: { store: { get: (k, d) => d, set() {} } }, navigator: { onLine: false }, document: { getElementById: () => null }, setTimeout: () => 0, setInterval: () => 0, clearTimeout() {}, Date, Math, console, JSON, Promise };
ctx.window.RF = {}; ctx.window.UI = ctx.UI; ctx.window.addEventListener = () => {}; ctx.globalThis = ctx;
vm.createContext(ctx);
try { vm.runInContext(fs.readFileSync(path.join(WWW, 'news.js'), 'utf8'), ctx, { filename: 'news.js' }); } catch (e) { if (!ctx.window.News) throw e; }
const N = ctx.window.News;
const items = [], ids = new Set();
for (const arg of process.argv.slice(3)) {
  const i = arg.indexOf(':'), id = arg.slice(0, i), file = arg.slice(i + 1);
  if (!fs.existsSync(file)) continue;
  const src = N.FEEDS.find((f) => f.id === id) || (id.startsWith('gn-') ? N.gnews(id.slice(3).replace(/-/g, ' ')) : null);
  if (!src) continue;
  const one = (s) => { const m = String(s || '').match(/^[\s\S]*?[.!?](\s|$)/); return (m ? m[0] : String(s || '')).trim().slice(0, 240); };
  for (const a of N.parseFeed(fs.readFileSync(file, 'utf8'), Object.assign({}, src, { name: src.name }), 25)) {
    if (ids.has(a.id)) continue; ids.add(a.id);
    items.push({ id: a.id, title: a.title, summary: one(a.summary), url: a.url, source: a.source, feed: a.feed, cat: a.cat, town: a.town || '', lang: a.lang || 'fr', date: a.date });
  }
}
items.sort((a, b) => (b.date || 0) - (a.date || 0));
// 12.5.6 : titres presque identiques (même info reprise plusieurs fois) : gardée une seule fois, la plus récente
const W = (t) => new Set(String(t).replace(/\s+[-–|]\s+[^-–|]{2,40}$/, '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter((w) => w.length >= 4));
const kept = [];
for (const a of items) {
  const x = W(a.title);
  if (kept.some((b) => { const y = b.w; let n = 0; for (const w of x) if (y.has(w)) n++; return x.size && y.size ? n / (x.size + y.size - n) >= 0.75 : false; })) continue;
  kept.push(Object.assign({ w: x }, a));
}
process.stdout.write(JSON.stringify({ at: Date.now(), items: kept.slice(0, 220).map((a) => { const o = Object.assign({}, a); delete o.w; return o; }) }));

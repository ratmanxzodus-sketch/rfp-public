/* RoadFusion Pulse 12.0 — « porte » de mise à jour (chargée par index.html seulement si une mise à jour est prête).
 * Lit la version téléchargée (IndexedDB « rfp-ota ») et l'affiche à la place de la version de l'APK, sur la même origine :
 * réglages, mémoires et voix enregistrées restent les mêmes. Au moindre problème : retour à la version de l'APK. */
(function () {
  'use strict';
  var V = window.__RFP_OTA_BOOT;
  function fallback(why) {
    try { localStorage.setItem('rf.ota.bad', V); localStorage.setItem('rf.ota.badWhy', String(why || '')); } catch (e) { /* ignoré */ }
    location.replace(location.pathname + '?noota=1');
  }
  function rebase(css) { return css.replace(/url\(\s*(['"]?)(?!data:|blob:|https?:|#)([^'")]+)\1\s*\)/g, function (m, q, p) { return 'url("' + new URL(p, location.href).href + '")'; }); }
  function build(B) {
    var files = B.files, html = files['index.html'];
    var blob = function (p) {
      if (files[p] == null) return null;
      var css = /\.css$/.test(p);
      return URL.createObjectURL(new Blob([css ? rebase(files[p]) : files[p]], { type: css ? 'text/css' : 'text/javascript' }));
    };
    html = html.replace(/(<script\b[^>]*\bsrc=")([^"]+)(")/g, function (m, a, p, c) { var u = blob(p); return u ? a + u + c : m; });
    html = html.replace(/(<link\b[^>]*\bhref=")([^"]+\.css)(")/g, function (m, a, p, c) { var u = blob(p); return u ? a + u + c : m; });
    try { localStorage.setItem('rf.ota.trying', V); localStorage.setItem('rf.ota.tries', String(+(localStorage.getItem('rf.ota.tries') || 0) + 1)); } catch (e) { /* ignoré */ }
    window.__RFP_OTA = V;
    document.open(); document.write(html); document.close();
  }
  try {
    var rq = indexedDB.open('rfp-ota', 1);
    rq.onupgradeneeded = function () { rq.result.createObjectStore('f'); };
    rq.onerror = function () { fallback('idb'); };
    rq.onsuccess = function () {
      try {
        var g = rq.result.transaction('f').objectStore('f').get('bundle');
        g.onsuccess = function () { var B = g.result; if (!B || B.ver !== V || !B.files || !B.files['index.html']) fallback('absent'); else build(B); };
        g.onerror = function () { fallback('lecture'); };
      } catch (e) { fallback(e.message); }
    };
  } catch (e) { fallback(e.message); }
})();

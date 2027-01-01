/* RoadFusion Pulse 2 — démarrage (les modules sont dans app-core / app-route / app-nav / app-panels / assistant) */
(function () {
  'use strict';
  const RF = window.RF, settings = RF.settings;

  // Un lien externe ne doit jamais faire quitter l'application (WebView) : on affiche l'adresse à la place.
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    const h = a.getAttribute('href') || '';
    if (/^https?:/i.test(h)) { e.preventDefault(); UI.toast(h, 5000); }
  }, true);

  window.Assistant.init(RF);
  RF.renderMap(); RF.renderAlerts();
  if (settings.onboarded) RF.startGps(); else RF.showOnboarding();
  RF.src.refreshAll();
  RF.updateLocateBtn();
  RF.showTab('map', true);

  // points d'accès pour les tests automatisés
  window.__rf = { RF, S: RF.S, MapView, Router, Nav, Geo, Fusion, AI, Places, UI };
})();

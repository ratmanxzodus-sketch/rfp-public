/* RoadFusion Pulse 7.1 — sobriété thermique (le téléphone ne doit plus chauffer).
 *
 * Causes de la surchauffe en 7.0, mesurées sur l'architecture :
 *  1. La carte se redessinait à la fréquence de l'écran (120 Hz sur S26 Ultra) pendant ~95 % du temps de guidage
 *     (caméra animée à chaque position GPS + curseur animé).
 *  2. Le curseur « ma position » était une couche GeoJSON réécrite à chaque image (120 setData/s → travail du
 *     processeur en continu). → remplacé par un marqueur DOM (mapview.js), sans calcul de tuiles.
 *  3. Le canevas WebGL était rendu en pleine définition (~2,8 à 3,75 pixels physiques par point).
 *  4. Une boucle requestAnimationFrame tournait en permanence pour mesurer les i/s, même carte immobile.
 *  5. Un flou d'arrière-plan (backdrop-filter) au-dessus d'une carte animée et des animations CSS infinies.
 *
 * Ce fichier (chargé AVANT MapLibre) plafonne les images par seconde de toute la page :
 *    guidage / suivi : 30 i/s (24 puis 20 si le téléphone peine) ; doigt sur la carte : 60 i/s ; petite fenêtre : 15 i/s.
 * et choisit la définition du canevas : ≤ 2 pixels par point (1,6 puis 1,25 en mode économie ; 1 en petite fenêtre).
 * Un régulateur passe en économie quand les images arrivent en retard (signe d'un processeur bridé par la chaleur).
 */
(function (root) {
  'use strict';
  const nRAF = root.requestAnimationFrame ? root.requestAnimationFrame.bind(root) : (cb) => setTimeout(() => cb(performance.now()), 16);
  const nCAF = root.cancelAnimationFrame ? root.cancelAnimationFrame.bind(root) : clearTimeout;

  const LEVELS = [
    { name: 'normal', fps: 30, dpr: 2 },
    { name: 'économie', fps: 24, dpr: 1.6 },
    { name: 'économie maximale', fps: 20, dpr: 1.25 },
  ];
  const P = {
    level: 0, touchUntil: 0, frames: 0, late: 0, windowT: 0, onLevel: [], log: [],
    settings() { return (root.RF && root.RF.settings) || {}; },
    mini() { const a = root.document && document.getElementById('app'); return !!(a && a.classList.contains('mini')); },
    /** Mode choisi : 'auto' (défaut) | 'eco' (économie maximale) | 'quality' (fluidité maximale, chauffe plus). */
    mode() { return this.settings().perfMode || 'auto'; },
    effLevel() { const m = this.mode(); return m === 'eco' ? 2 : m === 'quality' ? -1 : this.level; },
    /** Images par seconde autorisées maintenant. */
    fps() {
      if (this.ghost) return 2;                                        // 9.1 : mode Ghost — écran noir, carte presque à l'arrêt
      if (this.mini()) return 15;
      if (performance.now() < this.touchUntil) return 60;              // geste en cours : fluide
      const l = this.effLevel();
      return l < 0 ? 60 : LEVELS[l].fps;
    },
    /** Pixels physiques par point pour le canevas de la carte. */
    dpr() {
      const d = root.devicePixelRatio || 1;
      if (this.mini()) return 1;
      const l = this.effLevel();
      return Math.min(d, l < 0 ? 2.5 : LEVELS[l].dpr);
    },
    setLevel(l, why) {
      l = Math.max(0, Math.min(2, l));
      if (l === this.level) return;
      this.level = l;
      this.log.push({ t: Date.now(), l, why });
      this.onLevel.forEach((f) => { try { f(l, why); } catch (e) { /* ignoré */ } });
    },
  };
  root.Perf = P;
  P.LEVELS = LEVELS;

  /* --- plafond d'images par seconde pour toute la page (MapLibre, animations JS) --- */
  let lastOk = -1e9, seq = 0, lastFrameT = 0;
  const live = new Map();                                             // id public → id natif en cours
  function gate(t) {
    if (t === lastOk) return true;                                    // même image native : tous les rappels passent ensemble
    const iv = 1000 / P.fps();
    if (t - lastOk >= iv - 2.5) {
      // régulation : une image autorisée qui arrive bien après l'intervalle prévu = processeur en retard
      if (lastFrameT && t - lastOk < 400) { P.frames++; if (t - lastOk > iv * 1.6) P.late++; }
      lastOk = t; lastFrameT = t;
      return true;
    }
    return false;
  }
  root.requestAnimationFrame = function (cb) {
    const id = ++seq;
    const step = (t) => {
      if (!live.has(id)) return;
      if (root.document && document.hidden) { live.delete(id); cb(t); return; }
      if (!gate(t)) { live.set(id, nRAF(step)); return; }
      live.delete(id); cb(t);
    };
    live.set(id, nRAF(step));
    return id;
  };
  root.cancelAnimationFrame = function (id) { const n = live.get(id); if (n != null) { nCAF(n); live.delete(id); } };

  /* --- gestes : pleine fluidité pendant que le doigt bouge la carte --- */
  if (root.document) {
    const touch = () => { P.touchUntil = performance.now() + 1500; };
    ['touchstart', 'touchmove', 'pointerdown', 'wheel'].forEach((e) => document.addEventListener(e, touch, { passive: true, capture: true }));
  }

  /* --- régulateur : toutes les 20 s, si plus de 35 % des images sont en retard → niveau d'économie suivant ;
         après 10 minutes sans retard, on remonte d'un cran --- */
  let goodSince = performance.now();
  const gov = setInterval(() => {
    const f = P.frames, l = P.late; P.frames = 0; P.late = 0;
    if (P.mode() !== 'auto' || (root.document && document.hidden) || f < 60) return;   // trop peu d'images : carte immobile
    const ratio = l / f;
    if (ratio > 0.35) { goodSince = performance.now(); P.setLevel(P.level + 1, `${Math.round(ratio * 100)} % d'images en retard`); }
    else if (ratio < 0.08 && P.level > 0 && performance.now() - goodSince > 10 * 60e3) { goodSince = performance.now(); P.setLevel(P.level - 1, 'affichage régulier depuis 10 min'); }
  }, 20000);
  if (gov && gov.unref) gov.unref();                                  // (tests Node : ne retient pas le processus)

  if (typeof module !== 'undefined' && module.exports) module.exports = P;
})(typeof window !== 'undefined' ? window : globalThis);

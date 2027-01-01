/* RoadFusion Pulse 12.5.7 — code d'accès à l'ouverture de l'application.
   12.5.8 : code à 8 chiffres ; empreinte lente (PBKDF2-SHA-256, 200 000 tours) : un programme ne peut pas essayer
   les 100 millions de combinaisons rapidement. Demandé une seule fois par téléphone ; seule l'empreinte est dans l'application.
   Si le code change (nouvelle empreinte dans une mise à jour), il est redemandé partout.
   5 erreurs : attente de 30 s, puis le double à chaque nouvelle série (10 min au plus).
   C'est une porte fermée à clé pour les curieux, pas un coffre-fort : un code de 4 chiffres ne protège pas
   contre quelqu'un qui lit le code de l'application. Les tests automatisés ne sont pas bloqués. */
(function (root) {
  'use strict';
  const LEN = 8, SALT = 'rfp-acces-v2', ITER = 200000;
  const HASH = '075dd5b9f0c4a69222774b114e3d7a73f42eeb1dee1b4ad4539a0eca562e333d';   // PBKDF2-SHA-256(code, SALT, ITER)
  const LS = 'rfp.acces', LST = 'rfp.acces.try';
  const ls = (k, v) => { try { if (v === undefined) return root.localStorage.getItem(k); if (v === null) root.localStorage.removeItem(k); else root.localStorage.setItem(k, v); } catch (e) { /* ignoré */ } return null; };

  async function hashOf(code) {
    const S = root.crypto.subtle, enc = new TextEncoder();
    const k = await S.importKey('raw', enc.encode(String(code)), 'PBKDF2', false, ['deriveBits']);
    const h = await S.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(SALT), iterations: ITER }, k, 256);
    return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  const unlocked = () => ls(LS) === HASH;
  /** Attente avant un nouvel essai (ms), 0 si l'on peut essayer. */
  function waitMs(now) { const t = JSON.parse(ls(LST) || '{"n":0,"until":0}'); return Math.max(0, (t.until || 0) - (now || Date.now())); }
  /** Essaie un code : 'ok', 'bad' ou 'wait'. */
  async function tryCode(code, now) {
    now = now || Date.now();
    if (waitMs(now) > 0) return 'wait';
    if (await hashOf(code) === HASH) { ls(LS, HASH); ls(LST, null); return 'ok'; }
    const t = JSON.parse(ls(LST) || '{"n":0,"until":0,"s":0}'); t.n = (t.n || 0) + 1;
    if (t.n % 5 === 0) { t.s = (t.s || 0) + 1; t.until = now + Math.min(600e3, 30e3 * Math.pow(2, t.s - 1)); }
    ls(LST, JSON.stringify(t));
    return 'bad';
  }
  const api = { HASH, LEN, hashOf, tryCode, unlocked, waitMs };
  root.RFP_ACCESS = api;
  // tests automatisés : pas d'écran de code, sauf ?acces=1 (test de l'écran lui-même)
  const test = root.navigator && root.navigator.webdriver && !(root.location && /[?&]acces=1/.test(root.location.search || ''));
  root.RFP_LOCKED = !unlocked() && !test;
  if (!root.RFP_LOCKED || typeof document === 'undefined' || !document.createElement) return;

  const CSS = '#acces{position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;background:linear-gradient(160deg,#1d1047,#05040f);color:#eef;font:500 16px/1.4 system-ui,sans-serif;touch-action:manipulation}' +
    '#acces .ab{width:min(340px,92vw);text-align:center}#acces h1{margin:0 0 4px;font:800 22px/1.2 system-ui,sans-serif}#acces p{margin:0 0 18px;color:#9fb0e6;font-size:14px}' +
    '#acces .dots{display:flex;justify-content:center;gap:10px;margin:0 0 10px}#acces .dots i{width:14px;height:14px;border-radius:50%;border:2px solid #7fe9ff}#acces .dots i.on{background:#7fe9ff}' +
    '#acces .msg{min-height:22px;margin-bottom:10px;color:#ffb3c7;font-size:14px}#acces .keys{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}' +
    '#acces button{font:700 26px/1 system-ui,sans-serif;padding:18px 0;border-radius:16px;border:1px solid rgba(127,233,255,.25);background:rgba(127,233,255,.08);color:#e9fbff}' +
    '#acces button:active{background:rgba(127,233,255,.25)}#acces .shake{animation:sh .35s}@keyframes sh{25%{transform:translateX(-8px)}75%{transform:translateX(8px)}}';
  function show() {
    if (document.getElementById('acces')) return;
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    const el = document.createElement('div'); el.id = 'acces'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
    el.innerHTML = '<div class="ab"><h1>RoadFusion Pulse</h1><p>Entrez le code d’accès</p><div class="dots">' + '<i></i>'.repeat(LEN) + '</div><div class="msg" aria-live="polite"></div>' +
      '<div class="keys">' + ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map((k) => (k ? '<button type="button" data-k="' + k + '" aria-label="' + (k === '⌫' ? 'Effacer' : k) + '">' + k + '</button>' : '<span></span>')).join('') + '</div></div>';
    document.body.appendChild(el);
    // 12.5.9 : filet de sécurité : même verrouillé, l'app cherche tout de suite une mise à jour (correctif de cet écran)
    setTimeout(() => { try { root.RF && root.RF.otaCheck && root.RF.otaCheck(true); } catch (e) { /* ignoré */ } }, 6000);
    let code = '', busy = false;
    const dots = el.querySelectorAll('.dots i'), msg = el.querySelector('.msg'), box = el.querySelector('.dots');
    const draw = () => dots.forEach((d, i) => d.classList.toggle('on', i < code.length));
    // 12.5.9 : les gestes ne doivent pas atteindre la carte dessous, mais SANS couper le chemin vers les touches
    // (en 12.5.8, un blocage en phase de capture empêchait les touches de recevoir le toucher : code impossible à taper)
    const block = (ev) => { ev.stopPropagation(); };
    ['touchstart', 'touchmove', 'touchend', 'pointerdown', 'pointerup', 'wheel', 'keydown'].forEach((t) => el.addEventListener(t, block, false));
    el.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      const b = ev.target.closest && ev.target.closest('button[data-k]'); if (!b || busy) return;
      const w = waitMs(); if (w > 0) { msg.textContent = 'Trop d’essais : réessayez dans ' + Math.ceil(w / 1000) + ' s.'; return; }
      if (b.dataset.k === '⌫') { code = code.slice(0, -1); draw(); return; }
      if (code.length >= LEN) return;
      code += b.dataset.k; draw(); msg.textContent = '';
      if (code.length < LEN) return;
      msg.textContent = 'Vérification…';
      busy = true;
      const r = await tryCode(code).catch(() => 'bad');
      if (r === 'ok') { el.remove(); root.RFP_LOCKED = false; try { root.dispatchEvent(new Event('rfp-unlocked')); } catch (e) { /* ignoré */ } }
      else { box.classList.remove('shake'); void box.offsetWidth; box.classList.add('shake'); code = ''; draw(); const w2 = waitMs(); msg.textContent = w2 > 0 ? 'Trop d’essais : réessayez dans ' + Math.ceil(w2 / 1000) + ' s.' : 'Code incorrect.'; }
      busy = false;
    });
  }
  if (document.body) show(); else document.addEventListener('DOMContentLoaded', show);
})(typeof window !== 'undefined' ? window : globalThis);

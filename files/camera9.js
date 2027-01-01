/* RoadFusion Pulse 9.1 — MODULE 2 (caméra, à la demande uniquement) : Dashcam « mémoire tampon ».
 *
 *  La caméra ne s'allume QUE si l'utilisateur touche « 🎥 Activer la Dashcam » (Réglages › Affichage) et accepte.
 *  Vidéo 480p, 15 images/s, ~0,6 Mbit/s, sans son, enregistrée en mémoire seulement, par tranches de 5 s (fichiers
 *  complets, toujours lisibles) ; on garde les 4 dernières (≈ 15–20 s) — rien n'est écrit sur le téléphone.
 *  Choc violent (> 4 g, boîte noire) : la mémoire tampon est enregistrée dans le téléphone (IndexedDB, 10 clips au
 *  plus) puis la caméra est coupée. Les clips se revoient et se partagent depuis les Réglages.
 *  En quittant l'application, la caméra est coupée (Android l'exige) et reprend au retour si elle était active.
 */
(function () {
  'use strict';
  if (!window.RF || !window.UI) return;
  const RF = window.RF, S = RF.S, settings = RF.settings, { $, esc, toast, dialog, Speech } = UI;
  const T = (s) => (RF.t ? RF.t(s) : s);
  const SEG_MS = 5000, KEEP = 4, MAX_CLIPS = 10;
  const D = { stream: null, rec: null, segs: [], cur: [], timer: 0, on: false, resume: false, mime: '' };

  /* --- stockage des clips (IndexedDB) --- */
  let dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise((res) => { try { const r = indexedDB.open('rf-dashcam', 1); r.onupgradeneeded = () => r.result.createObjectStore('clips', { keyPath: 'id' }); r.onsuccess = () => res(r.result); r.onerror = () => res(null); } catch (e) { res(null); } });
    return dbp;
  }
  async function allClips() { const d = await db(); if (!d) return []; return new Promise((res) => { const r = d.transaction('clips').objectStore('clips').getAll(); r.onsuccess = () => res((r.result || []).sort((a, b) => b.t - a.t)); r.onerror = () => res([]); }); }
  async function putClip(c) {
    const d = await db(); if (!d) return false;
    const old = await allClips();
    const tx = d.transaction('clips', 'readwrite'), st = tx.objectStore('clips');
    old.slice(MAX_CLIPS - 1).forEach((x) => st.delete(x.id));
    st.put(c);
    return new Promise((res) => { tx.oncomplete = () => res(true); tx.onerror = () => res(false); });
  }
  async function delClip(id) { const d = await db(); if (d) d.transaction('clips', 'readwrite').objectStore('clips').delete(id); }

  /* --- enregistrement par tranches --- */
  function pickMime() { const l = ['video/webm;codecs=vp8', 'video/webm', 'video/mp4']; return l.find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) || ''; }
  function startSegment() {
    if (!D.stream) return;
    const chunks = [];
    let rec;
    try { rec = new MediaRecorder(D.stream, Object.assign({ videoBitsPerSecond: 600000 }, D.mime ? { mimeType: D.mime } : {})); } catch (e) { RF.log && RF.log('dashcam', 'enregistreur indisponible : ' + (e.message || e)); stop(); return; }
    rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    rec.onstop = () => { if (chunks.length) { D.segs.push({ t: Date.now(), blob: new Blob(chunks, { type: D.mime || 'video/webm' }) }); while (D.segs.length > KEEP) D.segs.shift(); } if (rec._done) rec._done(); };
    rec.start();
    D.rec = rec;
  }
  function rotate() { const r = D.rec; if (r && r.state === 'recording') { r.stop(); } startSegment(); }
  async function start(skipAsk) {
    if (D.on) return true;
    if (!skipAsk) {
      const ok = await dialog({ title: T('Activer la Dashcam ?'), text: T('La caméra arrière filme la route en basse résolution, en mémoire seulement (15 dernières secondes, rien n’est enregistré). En cas de choc violent, ces secondes sont gardées dans le téléphone. Téléphone fixé sur un support, caméra vers la route. Consomme de la batterie : à utiliser en connaissance de cause.'), buttons: [{ label: T('Annuler'), value: false }, { label: T('Activer'), value: true, kind: 'primary' }] });
      if (!ok) return false;
    }
    try {
      D.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 854 }, height: { ideal: 480 }, frameRate: { ideal: 15, max: 15 } }, audio: false });
    } catch (e) { toast(T('Caméra indisponible') + ' : ' + (e.message || e.name), 3500); return false; }
    D.mime = pickMime(); D.segs = []; D.on = true;
    startSegment(); D.timer = setInterval(rotate, SEG_MS);
    $('#app').classList.add('dashcam-on'); render();
    RF.log && RF.log('dashcam', 'active (480p, mémoire tampon 15 s)');
    return true;
  }
  function stop() {
    clearInterval(D.timer); D.timer = 0;
    try { if (D.rec && D.rec.state === 'recording') D.rec.stop(); } catch (e) { /* ignoré */ }
    if (D.stream) D.stream.getTracks().forEach((t) => t.stop());
    D.stream = null; D.rec = null; D.on = false;
    $('#app').classList.remove('dashcam-on'); render();
  }
  /** Choc : la mémoire tampon est gardée dans le téléphone, puis la caméra est coupée. */
  async function save(reason) {
    if (!D.on) return null;
    clearInterval(D.timer); D.timer = 0;
    const r = D.rec;
    if (r && r.state === 'recording') await new Promise((res) => { r._done = res; try { r.stop(); } catch (e) { res(); } setTimeout(res, 1500); });
    const parts = D.segs.map((s) => s.blob);
    stop();
    if (!parts.length) return null;
    const me = S.me || {};
    const clip = { id: 'c' + Date.now(), t: Date.now(), reason: reason || 'manuel', lat: me.lat, lon: me.lon, kmh: Math.round((me.speed || 0) * 3.6), parts, size: parts.reduce((n, b) => n + b.size, 0), type: D.mime || 'video/webm' };
    const ok = await putClip(clip);
    RF.log && RF.log('dashcam', `clip gardé (${reason}) : ${parts.length} tranche(s), ${Math.round(clip.size / 1024)} ko`);
    toast(ok ? '🎥 ' + T('Les dernières secondes sont gardées (Réglages › Dashcam)') : T('Impossible de garder la vidéo'), 3500);
    render();
    return ok ? clip : null;
  }
  RF.dashcam = { start, stop, save, active: () => D.on, clips: allClips, _state: D };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && D.on) { D.resume = true; stop(); }
    else if (!document.hidden && D.resume) { D.resume = false; start(true); }
  });

  /* --- réglages : bouton, état, clips --- */
  async function render() {
    const box = $('#dashcam-box'); if (!box) return;
    const clips = await allClips();
    box.innerHTML = `<div class="row" style="gap:8px;align-items:center"><button class="btn ${D.on ? 'danger' : 'primary'}" id="dc-toggle">${D.on ? '⏹️ ' + esc(T('Arrêter la Dashcam')) : '🎥 ' + esc(T('Activer la Dashcam'))}</button>${D.on ? '<span class="dc-rec">● REC 480p</span>' : ''}</div>
      ${clips.length ? `<div class="note">${esc(T('Clips gardés après un choc'))} :</div>` + clips.map((c) => `<div class="cv-row"><span>🎞️ ${new Date(c.t).toLocaleString()} · ${c.kmh} km/h · ${Math.round(c.size / 1024)} ko</span><span><button class="linkbtn" data-dcp="${c.id}">▶️</button><button class="linkbtn" data-dcs="${c.id}">📤</button><button class="linkbtn" data-dcd="${c.id}">🗑️</button></span></div>`).join('') : `<p class="note">${esc(T('La caméra ne s’allume que sur ce bouton. Mémoire tampon de 15 s, gardée seulement en cas de choc violent.'))}</p>`}`;
    $('#dc-toggle').onclick = () => (D.on ? stop() : start());
    const find = (id) => clips.find((c) => c.id === id);
    box.querySelectorAll('[data-dcp]').forEach((b) => (b.onclick = () => play(find(b.dataset.dcp))));
    box.querySelectorAll('[data-dcd]').forEach((b) => (b.onclick = async () => { await delClip(b.dataset.dcd); render(); }));
    box.querySelectorAll('[data-dcs]').forEach((b) => (b.onclick = async () => {
      const c = find(b.dataset.dcs); if (!c) return;
      const files = c.parts.map((p, i) => new File([p], `roadfusion-${c.id}-${i + 1}.${/mp4/.test(c.type) ? 'mp4' : 'webm'}`, { type: c.type }));
      try { if (navigator.canShare && navigator.canShare({ files })) { await navigator.share({ files, title: 'RoadFusion Pulse Dashcam' }); return; } } catch (e) { /* annulé */ }
      files.forEach((f) => { const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); });
    }));
  }
  function play(c) {
    if (!c) return;
    let i = 0;
    const v = document.createElement('video'); v.controls = true; v.autoplay = true; v.playsInline = true; v.className = 'dc-video';
    const next = () => { if (i >= c.parts.length) return; const u = URL.createObjectURL(c.parts[i++]); v.src = u; v.play().catch(() => {}); };
    v.onended = next;
    RF.showSheet(`<div class="grab"></div><div class="row"><div class="sheet-title">🎞️ ${new Date(c.t).toLocaleString()}</div><button class="round" id="dc-x" aria-label="${esc(T('Fermer'))}" data-icon="close"></button></div><div id="dc-player"></div>`);
    $('#dc-player').appendChild(v); next();
    $('#dc-x').onclick = () => RF.hideSheet();
  }
  RF.renderDashcam = render;
  setTimeout(render, 800);
})();

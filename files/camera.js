/* RoadFusion Pulse 4.1 — lecture de panneaux : photo (caméra arrière, sans quitter l'application) → IA multimodale → voix.
 * Gemini (modèle choisi dans Réglages) d'abord, OpenAI en secours. Réservé à l'arrêt ou au passager. */
(function () {
  'use strict';
  const { $, esc, toast, dialog, Speech } = UI;
  const RF = window.RF, S = RF.S, settings = RF.settings;
  let stream = null;

  const PROMPT = 'Tu es l’assistant de conduite RoadFusion Pulse. Lis le panneau routier (ou le texte de signalisation) visible sur cette photo et explique en 2 phrases courtes, en français, ce qu’il signifie concrètement pour un conducteur en France (limitation, interdiction, obligation, horaires, exceptions). Si aucun panneau n’est lisible, dis-le simplement. Pas de markdown.';

  /** Image (dataURL ou fichier) → JPEG base64 de 1024 px max. */
  function toJpeg(src) {
    return new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, 1024 / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        res(c.toDataURL('image/jpeg', 0.85).split(',')[1]);
      };
      img.onerror = () => rej(new Error('Image illisible'));
      img.src = src;
    });
  }

  async function analyze(b64) {
    const o = RF.geminiOpts();
    if (!o.key && !o.openaiKey) { toast('Ajoutez une clé Gemini ou OpenAI dans Réglages pour lire les panneaux', 4200); return; }
    RF.banner('<span style="font-size:22px">📷</span><span>Lecture du panneau…</span>', false, 20000);
    try {
      const j = await AI.generate(Object.assign({}, o, { timeoutMs: 30000 }), {
        contents: [{ role: 'user', parts: [{ text: PROMPT }, { inlineData: { mimeType: 'image/jpeg', data: b64 } }] }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 220 },
      });
      const c = j && j.candidates && j.candidates[0];
      const text = ((c && c.content && c.content.parts) || []).map((p) => p.text || '').join('').trim() || 'Je n’ai pas pu lire ce panneau.';
      RF.banner(`<span style="font-size:22px">📷</span><span>${esc(text)}</span>`, false, Math.min(20000, 5000 + text.length * 60));
      Speech.speak(text);
      RF.log('panneau', `${j.provider === 'openai' ? 'OpenAI' : 'Gemini'} : ${text}`);
    } catch (e) {
      RF.banner('<span>📷 ' + esc(e.message || String(e)) + '</span>', true, 6000);
    }
  }

  let autoT = 0, offT = 0;
  function close() {
    clearTimeout(autoT); clearTimeout(offT);
    if (stream) stream.getTracks().forEach((t) => t.stop());
    stream = null; $('#camview').classList.add('hidden');
    if (UI.Back.has('camera')) UI.Back.drop('camera');
  }

  async function open() {
    Speech.unlock();
    const kmh = S.me ? S.me.speed * 3.6 : 0;
    if (kmh > 10) {
      const ok = await dialog({ title: 'Lecture de panneau', text: 'Réservé au passager ou à l’arrêt : ne manipulez pas le téléphone en conduisant.', buttons: [{ label: 'Annuler', value: false }, { label: 'Je suis passager', value: true, kind: 'primary' }] });
      if (!ok) return;
    }
    // caméra intégrée à l'application (getUserMedia) ; à défaut, sélecteur photo du système
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
      const v = $('#camvideo'); v.srcObject = stream; await v.play().catch(() => {});
      $('#camview').classList.remove('hidden');
      UI.Back.push('camera', close);
      // 9.0 (module 2, à la demande) : 1 image prise toute seule après 2 s, caméra coupée au plus tard après 15 s
      clearTimeout(autoT); clearTimeout(offT);
      autoT = setTimeout(() => { if (stream && settings.signAuto !== false) $('#camshot').click(); }, 2000);
      offT = setTimeout(() => { if (stream) { close(); toast(RF.t ? RF.t('Caméra coupée (15 s)') : 'Caméra coupée (15 s)', 2000); } }, 15000);
    } catch (e) {
      RF.log('panneau', 'caméra intégrée indisponible (' + (e.name || e) + ') → sélecteur photo');
      $('#camfile').click();
    }
  }

  $('#btn-camera').onclick = open;
  $('#camclose').onclick = close;
  $('#camshot').onclick = async () => {
    const v = $('#camvideo'); if (!v.videoWidth) return;
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0);
    Speech.vibrate(30);
    const data = c.toDataURL('image/jpeg', 0.9);
    close();
    analyze(await toJpeg(data));
  };
  $('#camfile').onchange = async (e) => {
    const f = e.target.files && e.target.files[0]; e.target.value = '';
    if (!f) return;
    const url = URL.createObjectURL(f);
    try { analyze(await toJpeg(url)); } finally { setTimeout(() => URL.revokeObjectURL(url), 5000); }
  };

  RF.readSign = open;
  RF.analyzeSign = analyze;
})();

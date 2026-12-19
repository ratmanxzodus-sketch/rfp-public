#!/usr/bin/env python3
"""RoadFusion Pulse 12.5.6 — voix hmong du guidage, enregistrée par le robot GitHub (pas par le téléphone).

Les ~70 morceaux de phrases du guidage hmong (« Tshuav », « 300 meet », « tig sab xis »… : PHRASES de www/hmn-extra.js)
sont dits une fois par la voix Gemini (clé GEMINI_API_KEY du dépôt), compressés en Opus et rangés dans
OUT/hmn.json (format « rfp-hmnvoice », le même que la voix partagée entre téléphones). Le téléphone le télécharge
une fois et assemble ensuite chaque consigne avec ces morceaux : sans Internet et sans utiliser Gemini sur le téléphone.
Une voix enregistrée par une personne sur le téléphone reste toujours prioritaire (jamais remplacée).

Reprise : les morceaux déjà faits sont gardés ; au premier refus de quota, le robot s'arrête et reprend la nuit suivante.
Usage : python3 tools/make_voix_hmong.py www OUT [--engine gemini|test] [--max N]
"""
import argparse, base64, hashlib, json, os, subprocess, sys, time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import make_contes_pack as M  # noqa: E402  (moteurs de voix et gestion du quota)

STYLE = ('Lis ce texte en hmong blanc (Hmoob Dawb, écriture RPA), comme un GPS : voix féminine calme, claire et naturelle. '
         'En RPA, la dernière consonne des syllabes (b, j, v, s, g, m, d) indique seulement le ton et ne se prononce pas ; '
         'les voyelles doublées (oo, ee) sont nasales. Les nombres se lisent en hmong.')


# 12.5.11 : moteur « mms » : Meta MMS-TTS (modèle libre, appris sur de vraies voix hmong), sur le robot GitHub,
# sans quota ni clé : les 78 morceaux en quelques minutes. Licence CC-BY-NC 4.0 (usage non commercial : familial).
UNITS = ['', 'ib', 'ob', 'peb', 'plaub', 'tsib', 'rau', 'xya', 'yim', 'cuaj']


def hmong_number(n):
    """Nombre en hmong blanc (jusqu'à 9999) : 300 → « peb puas », 25 → « nees nkaum tsib »."""
    n = int(n); parts = []
    if n >= 1000: parts.append(UNITS[n // 1000] + ' txhiab'); n %= 1000
    if n >= 100: parts.append(UNITS[n // 100] + ' puas'); n %= 100
    if n >= 20: parts.append('nees nkaum' if n // 10 == 2 else UNITS[n // 10] + ' caug'); n %= 10
    elif n >= 10: parts.append('kaum'); n -= 10
    if n: parts.append(UNITS[n])
    return ' '.join(parts) or 'xoom'


def spoken(text):
    """Texte à dire : chiffres en mots hmong (« 1,5 kilomet » → « ib kilomet ib nrab »)."""
    import re
    t = re.sub(r'(\d+),5\s+(\w+)', lambda m: hmong_number(m.group(1)) + ' ' + m.group(2) + ' ib nrab', text)
    t = re.sub(r'\d+', lambda m: hmong_number(m.group(0)), t)
    return t.lower()


_MMS = {}


def mms_segment(text, slot, style, out_wav):
    if not _MMS:
        import torch
        from transformers import VitsModel, AutoTokenizer
        mid = os.environ.get('MMS_MODEL', 'facebook/mms-tts-mww')   # hmong blanc (Hmong Daw)
        _MMS.update(model=VitsModel.from_pretrained(mid), tok=AutoTokenizer.from_pretrained(mid), torch=torch)
    torch, model, tok = _MMS['torch'], _MMS['model'], _MMS['tok']
    torch.manual_seed(7)                                            # même voix à chaque fois
    inp = tok(spoken(text), return_tensors='pt')
    with torch.no_grad():
        w = model(**inp).waveform[0].numpy()
    import wave, numpy as np
    pcm = (np.clip(w, -1, 1) * 32767).astype('<i2').tobytes()
    with wave.open(out_wav, 'wb') as f:
        f.setnchannels(1); f.setsampwidth(2); f.setframerate(model.config.sampling_rate); f.writeframes(pcm)


# 12.5.11 : moteur « orpheus » : Orpheus-TTS-hmong-3b (LocalVoice.org, Apache-2.0, hmong blanc), sur le processeur
# du robot GitHub : lent (une à deux minutes par morceau) mais sans clé ni quota ; reprise automatique.
_ORP = {}


def orpheus_segment(text, slot, style, out_wav):
    if not _ORP:
        import torch
        from transformers import AutoModelForCausalLM, AutoTokenizer
        from snac import SNAC
        mid = os.environ.get('ORPHEUS_MODEL', 'Pakorn2112/Orpheus-TTS-hmong-3b')
        torch.set_num_threads(os.cpu_count() or 4)
        _ORP.update(torch=torch, tok=AutoTokenizer.from_pretrained(mid),
                    model=AutoModelForCausalLM.from_pretrained(mid, torch_dtype=torch.bfloat16, low_cpu_mem_usage=True).eval(),
                    snac=SNAC.from_pretrained('hubertsiuzdak/snac_24khz').eval())
    torch, tok, model, snac = _ORP['torch'], _ORP['tok'], _ORP['model'], _ORP['snac']
    import numpy as np, re, wave
    say = spoken(text)
    # syllabes attendues (en hmong, un mot ≈ une syllabe ; « kilomet » : trois)
    syl = sum(max(1, len(re.findall(r'[aeiouwy]+', w))) for w in say.split())
    expect = 0.30 * syl + 0.25
    ids = tok(say, return_tensors='pt').input_ids
    inp = torch.cat([torch.tensor([[128259]]), ids, torch.tensor([[128009, 128260]])], dim=1)
    best = None
    # 12.5.12 : jusqu'à 4 essais ; on garde celui qui parle d'une traite, sans redite ni long blanc (le « bug » entendu),
    # et dont la durée est la plus proche de l'attendu ; génération plus sage (température 0,4) et bornée.
    for essai in range(4):
        torch.manual_seed(7 + essai)
        with torch.no_grad():
            out = model.generate(inp, attention_mask=torch.ones_like(inp), max_new_tokens=int((expect * 1.8 + 0.8) * 86) + 28,
                                 do_sample=True, temperature=0.4, top_p=0.9, repetition_penalty=1.1, eos_token_id=128258)
        try:
            w = decode(out[0].tolist(), torch, snac)
        except RuntimeError:
            continue
        w, speech, gap = clean(w)
        score = abs(speech - expect) + (3 if gap > 0.25 else 0) + (2 if speech > expect * 1.8 else 0)
        if best is None or score < best[0]:
            best = (score, w)
        if gap <= 0.25 and abs(speech - expect) <= 0.35 * expect + 0.2:
            break
    if best is None:
        raise RuntimeError('aucun son produit')
    pcm = (np.clip(best[1], -1, 1) * 32767).astype('<i2').tobytes()
    with wave.open(out_wav, 'wb') as f:
        f.setnchannels(1); f.setsampwidth(2); f.setframerate(24000); f.writeframes(pcm)


def decode(row, torch, snac):
    if 128257 in row:
        row = row[len(row) - 1 - row[::-1].index(128257) + 1:]
    codes = [t - 128266 for t in row if t != 128258 and t >= 128266]
    codes = codes[:len(codes) // 7 * 7]
    if not codes:
        raise RuntimeError('aucun son produit')
    l1, l2, l3 = [], [], []
    for i in range(len(codes) // 7):
        c = codes[7 * i:7 * i + 7]
        l1.append(c[0]); l2.append(c[1] - 4096); l3.append(c[2] - 2 * 4096); l3.append(c[3] - 3 * 4096)
        l2.append(c[4] - 4 * 4096); l3.append(c[5] - 5 * 4096); l3.append(c[6] - 6 * 4096)
    if min(l1 + l2 + l3) < 0 or max(l1 + l2 + l3) > 4095:
        raise RuntimeError('codes audio hors limites')
    with torch.no_grad():
        return snac.decode([torch.tensor([l1]), torch.tensor([l2]), torch.tensor([l3])])[0, 0].numpy()


def clean(w, sr=24000):
    """Coupe les blancs du début et de la fin, adoucit les bords (pas de clic), mesure la parole et le plus long blanc interne."""
    import numpy as np
    fr = int(0.02 * sr)
    e = np.array([np.sqrt(np.mean(w[i:i + fr] ** 2)) for i in range(0, max(0, len(w) - fr), fr)]) if len(w) > fr else np.array([0.0])
    act = 20 * np.log10(e + 1e-6) > -38
    idx = np.where(act)[0]
    if not len(idx):
        return w, 0.0, 9.0
    a, b = idx[0], idx[-1] + 1
    gap = run = 0
    for v in act[a:b]:
        run = 0 if v else run + 1
        gap = max(gap, run)
    lo, hi = max(0, a * fr - int(0.04 * sr)), min(len(w), b * fr + int(0.08 * sr))
    w = w[lo:hi].copy()
    n = min(len(w) // 4, int(0.015 * sr))
    if n > 1:
        w[:n] *= np.linspace(0, 1, n); w[-n:] *= np.linspace(1, 0, n)
    peak = float(np.max(np.abs(w))) or 1.0
    w = w * min(4.0, 0.85 / peak)                       # même volume pour tous les morceaux
    return w, (b - a) * 0.02, gap * 0.02


def phrases(www):
    js = ("const x=require(%s);process.stdout.write(JSON.stringify(x.PHRASES.map(([h,f])=>({h,f,k:x.norm(h)}))))"
          % json.dumps(os.path.join(os.path.abspath(www), 'hmn-extra.js')))
    out = subprocess.run(['node', '-e', js], check=True, capture_output=True).stdout.decode()
    seen, res = set(), []
    for p in json.loads(out):
        if p['k'] and p['k'] not in seen:
            seen.add(p['k']); res.append(p)
    return res


def write(a, want, pack, clips, src, added, stopped):
    path, info = os.path.join(a.out, 'hmn.json'), os.path.join(a.out, 'hmn-info.json')
    keys = set(p['k'] for p in want)
    clips = {k: v for k, v in clips.items() if k in keys}          # morceaux qui ne servent plus : retirés
    src = {k: v for k, v in src.items() if k in clips}
    changed = added > 0 or len(clips) != len(pack.get('clips') or {})
    at = int(time.time() * 1000) if changed or not pack.get('at') else pack['at']
    out = {'fmt': 'rfp-hmnvoice', 'v': 1, 'at': at, 'by': 'robot', 'engine': a.engine, 'count': len(clips), 'total': len(want),
           'complete': len(clips) == len(want), 'clips': clips, 'src': src}
    json.dump(out, open(path, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    json.dump({'at': at, 'count': len(clips), 'total': len(want), 'complete': out['complete'], 'bytes': os.path.getsize(path)},
              open(info, 'w', encoding='utf-8'))
    print('VOIX HMONG %d / %d morceaux · %.0f Ko%s' % (len(clips), len(want), os.path.getsize(path) / 1024,
                                                     (' · PAUSE : ' + stopped) if stopped else ''))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('www'); ap.add_argument('out')
    ap.add_argument('--engine', choices=['gemini', 'mms', 'orpheus', 'test'], default='gemini')
    ap.add_argument('--max', type=int, default=200, help='morceaux au plus par lancement')
    ap.add_argument('--kbps', type=int, default=32)
    ap.add_argument('--pace', type=float, default=21, help='secondes entre deux demandes (gratuit : 3 par minute)')
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    path, info = os.path.join(a.out, 'hmn.json'), os.path.join(a.out, 'hmn-info.json')
    pack = json.load(open(path, encoding='utf-8')) if os.path.exists(path) else {}
    if pack.get('engine') != a.engine:
        pack = {}
    clips, src = dict(pack.get('clips') or {}), dict(pack.get('src') or {})
    want = phrases(a.www)
    work = os.path.join(os.path.expanduser('~'), '.cache', 'rfp-hmn', a.engine); os.makedirs(work, exist_ok=True)
    seg = {'gemini': M.gemini_segment, 'mms': mms_segment, 'orpheus': orpheus_segment}.get(a.engine, M.test_segment)
    added, stopped = 0, ''
    for p in want:
        sig = hashlib.sha1((a.engine + '|' + (os.environ.get('MMS_MODEL', '') if a.engine == 'mms' else 'v2-4prises' if a.engine == 'orpheus' else STYLE) + '|' + p['h']).encode()).hexdigest()[:12]
        if p['k'] in clips and src.get(p['k']) == sig:
            continue
        if added >= a.max:
            break
        wav, ogg = os.path.join(work, sig + '.wav'), os.path.join(work, sig + '.ogg')
        try:
            for essai in range(4):
                if os.path.exists(wav):
                    break
                try:
                    seg(p['h'], 0, STYLE, wav + '.tmp.wav'); os.replace(wav + '.tmp.wav', wav)
                except M.QuotaError as e:
                    # limite par minute (3 demandes/min en gratuit) : on attend et on reprend ; limite du jour : arrêt
                    if 'minute' in str(e).lower() and essai < 3:
                        time.sleep(65); continue
                    raise
                if a.engine == 'gemini':
                    time.sleep(a.pace)
        except M.QuotaError as e:
            stopped = str(e)[:120]; break
        except Exception as e:  # un morceau raté n'arrête pas les autres
            print('morceau raté (%s) : %s' % (p['h'], str(e)[:120]), flush=True); continue
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', wav, '-ar', '24000', '-ac', '1', '-c:a', 'libopus', '-b:a', '%dk' % a.kbps, '-application', 'voip', ogg], check=True)
        clips[p['k']] = 'data:audio/ogg;base64,' + base64.b64encode(open(ogg, 'rb').read()).decode()
        src[p['k']] = sig; added += 1
        print('+ %s (%s)' % (p['h'], p['f']), flush=True)
        if added % 5 == 0:   # moteur lent : rien de perdu si le robot est arrêté en route
            write(a, want, pack, clips, src, added, '')
    write(a, want, pack, clips, src, added, stopped)
    return 0


if __name__ == '__main__':
    sys.exit(main())

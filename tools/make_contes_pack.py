#!/usr/bin/env python3
"""RoadFusion Pulse 12.4.6 — fabrique le « pack audio » des contes, compressé en Opus.

Une seule fois, sur un ordinateur ou dans GitHub Actions (pas sur le téléphone) :
  1. découpe chaque conte comme l'application (narration + une voix par personnage) ;
  2. fait lire chaque morceau par un moteur de voix ;
  3. assemble le conte (courtes pauses entre les morceaux) et le compresse en Opus mono (24 kbit/s par défaut) ;
  4. écrit OUT/pack.json, OUT/pack.js (pour l'intégrer à l'APK) et OUT/audio/<catégorie>/<id>.ogg.

Le travail est repris là où il s'est arrêté (morceaux gardés dans --work, par défaut ~/.cache/rfp-contes) : quota atteint → relancer plus tard.
Pour intégrer le pack à l'APK : OUT = www/contes-pack (pack.js y remplace le fichier vide).

Moteurs :
  --engine gemini  voix Gemini (clé dans la variable GEMINI_API_KEY ; jamais en argument ni dans un fichier)
  --engine edge    voix Microsoft Edge (paquet Python edge-tts ; service non officiel, gratuit, sans clé)
  --engine test    sons de test hors ligne, de la bonne durée (pour vérifier le pipeline et mesurer le poids)

Exemples :
  GEMINI_API_KEY=... python3 tools/make_contes_pack.py www contes-pack --engine gemini
  python3 tools/make_contes_pack.py www contes-pack --engine edge
  python3 tools/make_contes_pack.py www contes-pack --engine test --kbps 24
Renouvellement (12.4.7) :
  --new 3   écrit 3 nouveaux contes par catégorie avec Gemini (texte, clé GEMINI_API_KEY ; quota texte bien plus large)
            et les garde dans OUT/contes-extra.json ;
  --max 20  garde au plus 20 contes par catégorie dans le pack : les plus récents ; les plus anciens sortent du pack.
  Exemple hebdomadaire : python3 tools/make_contes_pack.py www contes-pack --engine edge --new 3 --max 20
Besoins : python3, node, ffmpeg (avec libopus) ; pour edge : pip install edge-tts.
"""
import argparse, base64, hashlib, json, os, subprocess, sys, time, urllib.request, urllib.error, zipfile

GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions'
GEMINI_MODELS = ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts', 'gemini-3.1-flash-tts-preview']
GEMINI_NARR = 'Despina'
GEMINI_CAST = ['Despina', 'Charon', 'Kore', 'Algieba', 'Vindemiatrix', 'Iapetus', 'Gacrux', 'Sadaltager', 'Aoede', 'Achird', 'Sulafat', 'Rasalgethi', 'Erinome']
# Edge : narrateur Denise ; personnages répartis sur les autres voix françaises, avec un ton (hauteur) varié
EDGE_NARR = ('fr-FR-DeniseNeural', '+0Hz', '-4%')
EDGE_CAST = [('fr-FR-HenriNeural', '-6Hz', '+0%'), ('fr-FR-EloiseNeural', '+8Hz', '+4%'), ('fr-FR-RemyMultilingualNeural', '+0Hz', '+0%'),
             ('fr-FR-VivienneMultilingualNeural', '+0Hz', '+0%'), ('fr-FR-HenriNeural', '-14Hz', '-8%'), ('fr-FR-DeniseNeural', '+10Hz', '+6%'),
             ('fr-FR-EloiseNeural', '+2Hz', '+0%'), ('fr-FR-RemyMultilingualNeural', '-8Hz', '-6%')]
GAP_S = 0.35          # pause entre deux morceaux


def kids_age(now=None):
    """12.5.5 : âge des enfants : 5 ans le 18/12/2026, + 6 mois tous les 6 mois (KIDS_AGE l'impose)."""
    if os.environ.get('KIDS_AGE'):
        return float(os.environ['KIDS_AGE'])
    import datetime
    d = (now or datetime.date.today()) - datetime.date(2026, 12, 18)
    return 5 + max(0, int(d.days / 30.4375 // 6)) * 0.5
TEXT_URL = 'https://generativelanguage.googleapis.com/v1beta/models/%s:generateContent'
TEXT_MODELS = ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']
THEMES = {
    'enfants': ['un conte africain (Anansi, la tortue, le lièvre)', 'une fable avec une morale sur l’amitié', 'une histoire originale de petit animal courageux',
                'un conte du domaine public (Perrault, Grimm, Andersen) raconté autrement', 'une histoire de forêt, de magie douce et de partage',
                'une histoire d’étoile, de rêve ou de mer', 'un conte des Antilles, d’Asie ou d’Amérique du Sud', 'une histoire de grand-parent et de transmission'],
    'adultes': ['un conte africain ou akan avec une morale', 'une fable de sagesse (Ésope, La Fontaine, domaine public)', 'un récit original de voyage, de choix et de conséquences',
                'une légende du domaine public (Homère, Hamelin, contes populaires)', 'une histoire tendre sur le temps, la mémoire ou la transmission',
                'un conte mystérieux et philosophique, sans contenu explicite', 'un conte soufi, zen ou hassidique (domaine public) avec une morale', 'une légende de France ou de Bretagne'],
    # 12.5.6 : contes hmong (dab neeg Hmoob) : vrais contes de la tradition orale hmong, racontés pour les enfants
    'hmong': ['un conte hmong sur un animal malin ou courageux (tigre, singe, coq, crapaud, oiseau)', 'un conte hmong de l’orphelin (Nraug Ntsuag) dont la bonté est récompensée',
              'une légende hmong des origines (le riz, le feu, le soleil et la lune, les montagnes)', 'un conte hmong de famille, de grands-parents et de transmission',
              'un conte hmong sur l’entraide au village et la fête du Nouvel An hmong'],
}
CATS = ('enfants', 'adultes', 'hmong')
RATE = 24000          # fréquence de travail avant compression


class QuotaError(Exception):
    pass


def run(cmd):
    r = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if r.returncode:
        raise RuntimeError(' '.join(cmd[:4]) + ' … : ' + r.stderr.decode(errors='replace')[-400:])
    return r.stdout


def dump(www, extra=None):
    here = os.path.dirname(os.path.abspath(__file__))
    return json.loads(run(['node', os.path.join(here, 'dump_contes.js'), www] + ([extra] if extra else [])).decode('utf-8'))


def find_audio(o):
    """Cherche dans la réponse Gemini le premier bloc audio en base64 (même logique que voice.js)."""
    if isinstance(o, dict):
        d = o.get('data')
        if isinstance(d, str) and len(d) > 200 and (o.get('type') == 'audio' or str(o.get('mime_type') or o.get('mimeType') or '').startswith('audio/')):
            return o
        for v in o.values():
            f = find_audio(v)
            if f:
                return f
    elif isinstance(o, list):
        for v in o:
            f = find_audio(v)
            if f:
                return f
    return None


def gemini_segment(text, slot, style, dest):
    key = os.environ.get('GEMINI_API_KEY', '').strip()
    if not key:
        sys.exit('GEMINI_API_KEY manquante (variable d’environnement).')
    voice = GEMINI_NARR if slot == 0 else GEMINI_CAST[(slot - 1) % len(GEMINI_CAST)]
    last = None
    for model in GEMINI_MODELS:
        body = {
            'model': model,
            'input': [{'type': 'user_input', 'content': [{'type': 'text', 'text': text, 'annotations': [{'type': 'speech_metadata', 'style': style or ''}]}]}],
            'response_format': {'type': 'audio'},
            'generation_config': {'speech_config': [{'voice': voice}]},
        }
        req = urllib.request.Request(GEMINI_URL, data=json.dumps(body).encode(), method='POST',
                                     headers={'Content-Type': 'application/json', 'x-goog-api-key': key})
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                j = json.loads(r.read().decode())
        except urllib.error.HTTPError as e:
            msg = e.read().decode(errors='replace')[:300]
            if e.code == 429:
                raise QuotaError('quota Gemini atteint : ' + msg)
            last = RuntimeError('Gemini %s : %s' % (e.code, msg))
            continue
        a = find_audio(j)
        if not a:
            last = RuntimeError('réponse sans audio (' + model + ')')
            continue
        raw = base64.b64decode(a['data'])
        mime = str(a.get('mime_type') or a.get('mimeType') or '')
        if raw[:4] == b'RIFF':
            open(dest, 'wb').write(raw)
        else:   # PCM 16 bits brut
            rate = int((mime.split('rate=')[1].split(';')[0]) if 'rate=' in mime else 24000)
            tmp = dest + '.pcm'
            open(tmp, 'wb').write(raw)
            run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(rate), '-ac', '1', '-i', tmp, dest])
            os.remove(tmp)
        return
    raise last or RuntimeError('Gemini : échec')


def edge_segment(text, slot, style, dest):
    try:
        import asyncio
        import edge_tts
    except ImportError:
        sys.exit('Le moteur edge demande le paquet edge-tts : pip install edge-tts')
    voice, pitch, rate = EDGE_NARR if slot == 0 else EDGE_CAST[(slot - 1) % len(EDGE_CAST)]
    mp3 = dest + '.mp3'
    asyncio.run(edge_tts.Communicate(text, voice, rate=rate, pitch=pitch).save(mp3))
    run(['ffmpeg', '-v', 'error', '-y', '-i', mp3, '-ar', str(RATE), '-ac', '1', dest])
    os.remove(mp3)


def test_segment(text, slot, style, dest):
    """Son de test hors ligne : bruit coloré modulé, durée d'une lecture réelle (≈ 130 mots/min)."""
    secs = max(0.6, len(text.split()) * 60 / 130)
    f = 140 + 40 * (slot % 6)
    run(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'anoisesrc=color=pink:amplitude=0.25:sample_rate=%d:duration=%.2f' % (RATE, secs),
         '-f', 'lavfi', '-i', 'sine=frequency=%d:sample_rate=%d:duration=%.2f' % (f, RATE, secs),
         '-filter_complex', '[0][1]amix=inputs=2,volume=2,tremolo=f=4:d=0.7', '-ac', '1', dest])


ENGINES = {'gemini': gemini_segment, 'edge': edge_segment, 'test': test_segment}


def parse_story(raw, cat):
    """Même contrôle que l'application : titre, au moins 8 paragraphes, 550 mots ; répliques « … »."""
    t = (raw or '').strip()
    i, j = t.find('{'), t.rfind('}')
    if i < 0 or j < i:
        return None
    try:
        o = json.loads(t[i:j + 1])
    except ValueError:
        return None
    title = str(o.get('titre') or o.get('title') or '').strip()
    paras = [str(x).strip() for x in (o.get('paragraphes') or o.get('paragraphs') or []) if str(x).strip()]
    if not title or len(paras) < 8 or len(' '.join(paras).split()) < 550:
        return None
    cast = [{'n': [str(x) for x in p.get('noms', []) if str(x).strip()], 's': str(p.get('ton') or 'personnage expressif')[:200]}
            for p in (o.get('personnages') or []) if isinstance(p, dict)]
    return {'cat': cat, 'title': title[:120], 'paras': paras, 'cast': [c for c in cast if c['n']]}


# 12.5.4 : relecture. Liste de mots interdits (vérifiée sur place) + relecture Gemini (règles strictes).
FORBID = {
    'enfants': r"\b(mort|morte|morts|mourir|meur[ts]|tu[ée]r?|tua|tuée?s?|sang|sanglant\w*|arme\w*|fusil\w*|pistolet\w*|couteau\w*|épée\w*|poison\w*|empoisonn\w*|cadavre\w*|squelette\w*|dévor\w*|égorg\w*|bless[ée]\w*|cogn\w*|gifl\w*|frapp[ae]\w* (le|la|les|son|sa|ses) (visage|tête|ami|amie)|alcool\w*|vin|bière\w*|ivre|cigarette\w*|drogue\w*|stupide\w*|idiot\w*|imbécile\w*|crétin\w*|nul(le)?s?|démon\w*|diable\w*|enfer|cauchemar\w*|abandonn\w*|kidnapp\w*|enlev[ée] (par|l'enfant)|mickey|minnie|elsa|olaf|simba|nemo|buzz l'éclair|woody|pikachu|mario|spider-?man|batman|barbie|peppa)\b",
    'hmong': None,
    'adultes': r"\b(sexe|sexuel\w*|nu[es]?|nudité|viol|viols|violé\w*|violer|violeur\w*|pornograph\w*|égorg\w*|démembr\w*|torture\w*|suicid\w*|drogue dure|cocaïne|héroïne \(drogue\)|mickey|elsa|simba|pikachu)\b",
}
RULES = {
    'enfants': ("Public : enfants de l'âge indiqué (5 à 8 ans). Refuse si le conte contient : violence ou coups, mort ou blessure, arme, peur forte "
                "ou monstre effrayant, enfant perdu ou abandonné, méchanceté sans réparation, moquerie qui reste impunie, "
                "insulte ou gros mot, alcool, tabac, drogue, amour romantique, contenu triste sans fin heureuse, "
                "personnage ou marque protégés (Disney, Pixar, Nintendo…), message dangereux à imiter "
                "(monter sur un toit, parler à un inconnu, traverser seul…). Il faut une fin heureuse et rassurante."),
    'hmong': None,
    'adultes': ("Public : adultes en famille, en voiture, des enfants peuvent entendre. Refuse si le conte contient : contenu "
                "sexuel, violence détaillée ou gore, suicide, drogue, insulte grossière, propos haineux, personnage ou marque "
                "protégés (Disney…). Une morale claire est attendue."),
}


FORBID['hmong'] = FORBID['enfants']
RULES['hmong'] = RULES['enfants'] + (" C'est un conte de la tradition orale hmong : refuse aussi s'il n'est pas reconnaissable comme un conte hmong traditionnel, "
                                     "s'il est triste, s'il se moque de la culture hmong ou s'il présente comme des faits historiques des choses inventées. La morale doit être positive.")


def local_ok(st):
    import re as _re
    txt = st['title'] + ' ' + ' '.join(st['paras'])
    m = _re.search(FORBID[st['cat']], txt, _re.I)
    return (False, 'mot interdit : « %s »' % m.group(0)) if m else (True, '')


def review_story(st, fake=False):
    """Relecture : d'abord la liste de mots, puis Gemini (sans clé : refus, par prudence, pour les enfants)."""
    ok, why = local_ok(st)
    if not ok or fake:
        return ok, why
    key = os.environ.get('GEMINI_API_KEY', '').strip()
    if not key:
        return (st['cat'] == 'adultes'), 'pas de relecture possible sans clé'
    prompt = ('Tu es un relecteur très strict de contes audio. ' + RULES[st['cat']] + '\n'
              'Réponds uniquement en JSON : {"ok": true ou false, "raison": "phrase courte"}.\n\nTITRE : ' + st['title'] + '\n\n' + '\n'.join(st['paras']))
    body = {'contents': [{'role': 'user', 'parts': [{'text': prompt}]}], 'generationConfig': {'responseMimeType': 'application/json', 'temperature': 0}}
    for model in TEXT_MODELS:
        req = urllib.request.Request(TEXT_URL % model, data=json.dumps(body).encode(), method='POST', headers={'Content-Type': 'application/json', 'x-goog-api-key': key})
        try:
            with urllib.request.urlopen(req, timeout=180) as rr:
                j = json.loads(rr.read().decode())
        except urllib.error.HTTPError as e:
            if e.code == 429:
                raise QuotaError('quota Gemini (relecture) atteint')
            continue
        except Exception as e:   # délai dépassé, coupure : relecture par le modèle suivant
            print('relecture : modèle %s indisponible (%s)' % (model, str(e)[:60]), flush=True); continue
        txt = ''.join(p.get('text', '') for c in j.get('candidates', []) for p in (c.get('content') or {}).get('parts', []))
        try:
            o = json.loads(txt[txt.find('{'):txt.rfind('}') + 1])
            return bool(o.get('ok')), str(o.get('raison', ''))[:200]
        except ValueError:
            continue
    return False, 'relecture impossible'


def write_story(cat, avoid, fake=False):
    """Demande un conte à Gemini (texte). fake=True : texte de remplissage pour les tests hors ligne."""
    import random
    if fake:
        n = len(avoid) + 1
        paras = ['Paragraphe %d du conte de test numéro %d. « Bonjour », dit le renard. ' % (k, n) + 'mot ' * 60 for k in range(10)]
        return {'cat': cat, 'title': 'Conte de test %d' % n, 'paras': paras, 'cast': [{'n': ['renard'], 's': 'renard malicieux'}]}
    key = os.environ.get('GEMINI_API_KEY', '').strip()
    if not key:
        raise QuotaError('pas de clé GEMINI_API_KEY : pas de nouveaux contes cette fois (le pack est quand même fabriqué)')
    theme = random.choice(THEMES[cat])
    a = kids_age()
    if cat == 'hmong':
        prompt0 = ('Raconte en français, pour des enfants de %s ans, un vrai conte de la tradition orale hmong (dab neeg Hmoob) : un conte qui existe vraiment '
                   'et que des familles hmong racontent (pas une histoire inventée), dans une version douce et joyeuse, avec une morale positive dite à la fin. '
                   'Pas de tristesse, pas de violence, pas de peur forte. Tu peux garder quelques noms hmong (en alphabet RPA) en les expliquant simplement. '
                   'Choisis un conte DIFFÉRENT de ceux déjà racontés (même sujet interdit : par exemple pas d’autre conte du coq et du soleil si ce titre existe). '
                   'Commence par situer le conte (« Il y a très longtemps, dans les montagnes où vivaient les Hmong… »)' % ('%g' % a).replace('.', ','))
    prompt = ((prompt0 if cat == 'hmong' else 'Écris un conte en français ' + ('pour des enfants de %s ans : phrases adaptées à cet âge, quelques mots nouveaux à apprendre, joyeux, tendre et rassurant, sans violence, sans peur, sans méchant effrayant, avec une fin heureuse. Tu peux raconter un conte classique du domaine public (Perrault, Grimm, Andersen, contes africains), dans sa version douce' % ('%g' % a).replace('.', ',') if cat == 'enfants' else 'pour des adultes, posé, avec une vraie morale, sans contenu explicite')) +
              '. Thème : ' + theme + '.\nContraintes : ' + ('environ 1300 mots (un conte long, une dizaine de minutes), 14 à 18 paragraphes' if cat == 'hmong' else 'environ 750 mots, 10 à 12 paragraphes') + ', les répliques des personnages entre guillemets français « comme ceci ». '
              'Histoire originale ou conte du domaine public ; ne reproduis aucun texte ni personnage protégé (Disney, etc.). '
              'Titres déjà utilisés, à ne pas reprendre : ' + '; '.join(avoid[-60:]) + '.\n'
              'Réponds uniquement avec un objet JSON : {"titre": "...", "paragraphes": ["..."], "personnages": [{"noms": ["..."], "ton": "consigne de voix courte"}]}')
    body = {'contents': [{'role': 'user', 'parts': [{'text': prompt}]}],
            'generationConfig': {'responseMimeType': 'application/json', 'temperature': 1.0, 'maxOutputTokens': 6000}}
    for model in TEXT_MODELS:
        req = urllib.request.Request(TEXT_URL % model, data=json.dumps(body).encode(), method='POST',
                                     headers={'Content-Type': 'application/json', 'x-goog-api-key': key})
        try:
            with urllib.request.urlopen(req, timeout=180) as r:
                j = json.loads(r.read().decode())
        except urllib.error.HTTPError as e:
            if e.code == 429:
                raise QuotaError('quota Gemini (texte) atteint')
            continue
        txt = ''.join(p.get('text', '') for c in j.get('candidates', []) for p in (c.get('content') or {}).get('parts', []))
        st = parse_story(txt, cat)
        if st:
            return st
    return None


def review_existing(out, fake=False):
    """Relit les contes ajoutés pas encore relus ; ceux refusés sont retirés (ils sortent du pack)."""
    path = os.path.join(out, 'contes-extra.json')
    if not os.path.exists(path):
        return
    data = json.load(open(path, encoding='utf-8')); keep = []
    for c in data['contes']:
        ok, why = local_ok(c)
        if ok and not c.get('reviewed'):
            try:
                ok, why = review_story(c, fake)
            except QuotaError:
                keep.append(c); continue                             # quota : on relira plus tard
            if ok:
                c['reviewed'] = True
            elif why == 'pas de relecture possible sans clé':
                keep.append(c); continue
        if ok:
            keep.append(c)
        else:
            print('conte retiré après relecture (%s) : %s' % (c['title'], why), flush=True)
    data['contes'] = keep
    json.dump(data, open(path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)


class _Builtin(dict):
    def get(self, www, d=None):
        if not www: return d or []
        if www not in self:
            try: self[www] = sorted(set(s['title'].replace(' (version classique)', '') for s in dump(www)))
            except Exception: self[www] = []
        return self[www]


BUILTIN = _Builtin()


def add_new(out, n, fake=False, cats=('enfants', 'adultes'), www=None):
    """Écrit n nouveaux contes par catégorie et les ajoute à OUT/contes-extra.json."""
    path = os.path.join(out, 'contes-extra.json')
    data = json.load(open(path, encoding='utf-8')) if os.path.exists(path) else {'contes': []}
    for cat in cats:
        for _ in range(n):
            # 12.5.14 : ni les titres déjà écrits par le robot, ni ceux livrés dans l'application (même sujet : refusé)
            avoid = [c['title'] for c in data['contes']] + BUILTIN.get(www, [])
            st = None
            for essai in range(3):                                   # 12.5.4 : jusqu'à 3 essais si la relecture refuse
                try:
                    cand = write_story(cat, avoid, fake)
                    if not cand:
                        print('conte refusé (format)', flush=True); continue
                    ok, why = review_story(cand, fake)
                except QuotaError as e:
                    print('PAUSE écriture :', e, flush=True)
                    json.dump(data, open(path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
                    return path
                if ok:
                    cand['reviewed'] = True; st = cand; break
                print('conte refusé à la relecture (%s) : %s' % (cand['title'], why), flush=True)
            if not st:
                continue
            st['added'] = int(time.time() * 1000) + len(data['contes'])
            st['id'] = 'n%x' % st['added']
            data['contes'].append(st)
            print('+ nouveau conte (%s) : %s' % (cat, st['title']), flush=True)
            json.dump(data, open(path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    return path


def build_story(st, engine, work, out_file, kbps):
    """Fabrique un conte : morceaux (repris s'ils existent déjà), assemblage, compression Opus."""
    sdir = os.path.join(work, st['cat'], st['id'])
    os.makedirs(sdir, exist_ok=True)
    gap = os.path.join(work, 'gap.wav')
    if not os.path.exists(gap):
        run(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'anullsrc=r=%d:cl=mono' % RATE, '-t', str(GAP_S), gap])
    parts = []
    for i, sg in enumerate(st['segs']):
        h = hashlib.sha1((engine + '|' + str(sg['slot']) + '|' + (sg['style'] or '') + '|' + sg['text']).encode()).hexdigest()[:10]
        dest = os.path.join(sdir, '%03d-%s.wav' % (i, h))
        if not os.path.exists(dest) or os.path.getsize(dest) < 100:
            ENGINES[engine](sg['text'], sg['slot'], sg['style'], dest + '.tmp.wav')
            os.replace(dest + '.tmp.wav', dest)
            if engine == 'gemini':
                time.sleep(0.5)
        parts += [dest, gap]
    lst = os.path.join(sdir, 'list.txt')
    with open(lst, 'w') as f:
        for p in parts[:-1]:
            f.write("file '%s'\n" % os.path.abspath(p).replace("'", "'\\''"))
    os.makedirs(os.path.dirname(out_file), exist_ok=True)
    # tout est ramené au même format avant compression : mono, 24 kHz
    run(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', lst, '-ar', '24000', '-ac', '1',
         '-c:a', 'libopus', '-b:a', '%dk' % kbps, '-vbr', 'constrained', '-application', 'audio', out_file])
    secs = float(run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', out_file]).decode().strip() or 0)
    return secs


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('www')
    ap.add_argument('out')
    ap.add_argument('--engine', choices=sorted(ENGINES), default='gemini')
    ap.add_argument('--kbps', type=int, default=24, help='débit Opus en kbit/s (24 à 48)')
    ap.add_argument('--only', default='', help='ids séparés par des virgules (pour un essai)')
    ap.add_argument('--zip', action='store_true', help='crée aussi OUT.zip')
    ap.add_argument('--new', type=int, default=0, help='écrit N nouveaux contes par catégorie (Gemini, texte)')
    ap.add_argument('--hmong', type=int, default=0, help='12.5.6 : écrit N nouveaux contes hmong (toutes les deux semaines : 2)')
    ap.add_argument('--max-hmong', type=int, default=5, help='contes hmong gardés (les plus récents) : 5 longs (12.5.14)')
    ap.add_argument('--max', type=int, default=20, help='contes gardés par catégorie dans le pack (les plus récents)')
    ap.add_argument('--fake-writer', action='store_true', help=argparse.SUPPRESS)
    ap.add_argument('--work', default=os.path.join(os.path.expanduser('~'), '.cache', 'rfp-contes'), help='dossier de travail (morceaux gardés pour la reprise), hors de www')
    a = ap.parse_args()
    if not 16 <= a.kbps <= 64:
        sys.exit('--kbps doit être entre 16 et 64')
    os.makedirs(a.out, exist_ok=True)
    review_existing(a.out, a.fake_writer)                            # 12.5.4 : relecture des contes déjà écrits
    if a.new > 0:
        add_new(a.out, a.new, a.fake_writer, www=a.www)
    if a.hmong > 0:
        add_new(a.out, a.hmong, a.fake_writer, cats=('hmong',), www=a.www)
    extra = os.path.join(a.out, 'contes-extra.json')
    stories = dump(a.www, extra if os.path.exists(extra) else None)
    # rotation : les plus récents d'abord ; les plus anciens sortent du pack
    keep = []
    for cat in CATS:
        # contes livrés (added 0) : l'ordre du fichier départage, le plus haut d'abord pour les contes hmong
        keep += sorted([s for s in stories if s['cat'] == cat], key=lambda s: -s['added'])[:(a.max_hmong if cat == 'hmong' else a.max)]
    stories = keep
    if a.only:
        keep = set(a.only.split(','))
        stories = [s for s in stories if s['id'] in keep]
    work = os.path.join(a.work, a.engine)
    os.makedirs(work, exist_ok=True)
    man_path = os.path.join(a.out, 'pack.json')
    old = json.load(open(man_path, encoding='utf-8')) if os.path.exists(man_path) else {}
    done = {c['cat'] + ':' + c['id']: c for c in old.get('contes', []) if old.get('engine') == a.engine and old.get('kbps') == a.kbps}
    contes, missing = [], 0
    for st in stories:
        rel = 'audio/%s/%s.ogg' % (st['cat'], st['id'])
        dst = os.path.join(a.out, rel)
        k = st['cat'] + ':' + st['id']
        try:
            if k in done and os.path.exists(dst):
                secs = done[k]['secs']
            else:
                print('… %s (%d morceaux)' % (st['title'], len(st['segs'])), flush=True)
                secs = build_story(st, a.engine, work, dst, a.kbps)
        except QuotaError as e:
            print('PAUSE :', e, '— relancez plus tard, le travail est gardé.', flush=True)
            missing = len(stories) - len(contes)
            break
        contes.append({'id': st['id'], 'cat': st['cat'], 'title': st['title'], 'file': rel, 'bytes': os.path.getsize(dst), 'secs': round(secs, 1), 'added': st['added']})
    # fichiers des contes sortis du pack : effacés
    live = set(c['file'] for c in contes)
    for cat in CATS:
        d = os.path.join(a.out, 'audio', cat)
        for f in (os.listdir(d) if os.path.isdir(d) else []):
            if missing == 0 and 'audio/%s/%s' % (cat, f) not in live:
                os.remove(os.path.join(d, f))
    total = sum(c['bytes'] for c in contes)
    man = {'format': 1, 'engine': a.engine, 'kbps': a.kbps, 'codec': 'opus', 'version': time.strftime('%Y%m%d%H%M'),
           'count': len(contes), 'bytes': total, 'complete': missing == 0, 'contes': contes}
    json.dump(man, open(man_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    with open(os.path.join(a.out, 'pack.js'), 'w', encoding='utf-8') as f:
        f.write('/* Pack audio des contes, généré par tools/make_contes_pack.py */\nwindow.RFP_PACK = ' + json.dumps(man, ensure_ascii=False) + ';\n')
    if a.zip:
        zp = a.out.rstrip('/') + '.zip'
        with zipfile.ZipFile(zp, 'w', zipfile.ZIP_STORED) as z:
            for n in ['pack.json', 'pack.js'] + [c['file'] for c in contes]:
                z.write(os.path.join(a.out, n), 'contes-pack/' + n)
        print('ZIP', zp, os.path.getsize(zp), 'octets')
    print('PACK %d contes · %.1f Mo · %.0f min · moyenne %.2f Mo par conte%s' % (
        len(contes), total / 1e6, sum(c['secs'] for c in contes) / 60, total / 1e6 / max(1, len(contes)), '' if missing == 0 else ' · INCOMPLET (%d restants)' % missing))
    return 0 if missing == 0 else 3


if __name__ == '__main__':
    sys.exit(main())

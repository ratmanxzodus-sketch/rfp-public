#!/usr/bin/env python3
"""RoadFusion Pulse 12.5.5 — nouveaux mots à apprendre pour l'âge des enfants (robot GitHub).

Écrit N mots pour le niveau de l'âge du moment (5 ans le 18/12/2026, + 6 mois tous les 6 mois), avec une phrase
d'exemple et une explication simple ; contrôle par la liste de mots interdits et relecture Gemini ; pas de doublon.
Sortie : OUT/jeux.json { "mots": { "6": [ {m, e, x}, … ] } } — une simple donnée lue par les téléphones.
  GEMINI_API_KEY=… python3 tools/make_jeux.py files contes-pack --mots 10

12.5.11 : devinettes renouvelées chaque nuit (« --devinettes 20 ») : nouvelles devinettes enfants (pour l'âge du moment)
et adultes, sans doublon, relues ; datées (« at ») pour que les téléphones les posent dans l'ordre d'arrivée
(premier entré, premier sorti). On en garde au plus 400 par catégorie (les plus anciennes partent).
  GEMINI_API_KEY=… python3 tools/make_jeux.py files contes-pack --mots 0 --devinettes 20
"""
import time
import argparse, json, os, re, sys, urllib.request, urllib.error
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import make_contes_pack as M


def known(www, out):
    txt = open(os.path.join(www, 'mots-data.js'), encoding='utf-8').read() if os.path.exists(os.path.join(www, 'mots-data.js')) else ''
    words = set(x.lower() for x in re.findall(r"m: '([^']+)'", txt))
    data = json.load(open(out, encoding='utf-8')) if os.path.exists(out) else {'mots': {}}
    data.setdefault('mots', {})
    for lst in data['mots'].values():
        words |= set(w['m'].lower() for w in lst)
    return words, data


def ask(prompt, key):
    body = {'contents': [{'role': 'user', 'parts': [{'text': prompt}]}], 'generationConfig': {'responseMimeType': 'application/json', 'temperature': 0.9}}
    for model in M.TEXT_MODELS:
        req = urllib.request.Request(M.TEXT_URL % model, data=json.dumps(body).encode(), method='POST', headers={'Content-Type': 'application/json', 'x-goog-api-key': key})
        try:
            with urllib.request.urlopen(req, timeout=240) as r:
                j = json.loads(r.read().decode())
        except urllib.error.HTTPError as e:
            if e.code == 429: raise M.QuotaError('quota')
            continue
        except Exception as e:   # délai dépassé, coupure : modèle suivant
            print('modèle %s indisponible : %s' % (model, str(e)[:80])); continue
        t = ''.join(p.get('text', '') for c in j.get('candidates', []) for p in (c.get('content') or {}).get('parts', []))
        try: return json.loads(t[t.find('['):t.rfind(']') + 1])
        except ValueError: continue
    return []


KEEP = 400


def save(out, data):
    """jeux.json + petite fiche jeux-info.json (12.5.16 : les téléphones ne retéléchargent que si elle a changé)."""
    json.dump(data, open(out, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    n = sum(len(v) for v in (data.get('devinettes') or {}).values()) + sum(len(v) for v in (data.get('mots') or {}).values())
    json.dump({'at': int(time.time() * 1000), 'n': n}, open(os.path.join(os.path.dirname(out), 'jeux-info.json'), 'w', encoding='utf-8'))


def norm(s):
    import unicodedata
    s = unicodedata.normalize('NFD', str(s).lower())
    return re.sub(r'[^a-z0-9]+', ' ', ''.join(c for c in s if unicodedata.category(c) != 'Mn')).strip()


def known_dev(www, data):
    """Devinettes déjà connues (livrées dans l'application ou déjà écrites par le robot) : par question et par réponse."""
    txt = open(os.path.join(www, 'devinettes-data.js'), encoding='utf-8').read() if os.path.exists(os.path.join(www, 'devinettes-data.js')) else ''
    qs = set(norm(x) for x in re.findall(r"q: '((?:[^'\\]|\\.)*)'", txt))
    ans = set(norm(x) for x in re.findall(r"a: '((?:[^'\\]|\\.)*)'", txt))
    for lst in (data.get('devinettes') or {}).values():
        for d in lst:
            qs.add(norm(d['q'])); ans.add(norm(d['a']))
    return qs, ans


def review_riddles(items, cat, key):
    """Relecture des devinettes (pas des contes) : réponse juste et sans ambiguïté, adaptée au public, rien de choquant.
    Renvoie seulement les devinettes acceptées (aucune si la relecture ne répond pas)."""
    pub = 'des enfants de 6 à 8 ans (rien d’effrayant, de violent ou de triste)' if cat == 'enfants' else 'des adultes en famille (tout public, sans vulgarité ni politique)'
    lines = '\n'.join('%d. %s (indice : %s) Réponse : %s' % (i + 1, d['q'], d['h'], d['a']) for i, d in enumerate(items))
    prompt = ('Tu es un relecteur strict de devinettes pour %s. Pour chaque devinette, vérifie que la réponse est juste, '
              'qu’une seule réponse convient vraiment, que l’indice aide sans donner la réponse, et que le contenu convient à ce public. '
              + ('Refuse aussi les devinettes trop faciles (réponse évidente dès les premiers mots, comme « je fais miaou »). ' if cat == 'enfants' else '') +
              'Réponds uniquement par une liste JSON des numéros acceptés, par exemple [1,2,4].\n\n%s') % (pub, lines)
    res = ask(prompt, key)
    ok = set(n for n in res if isinstance(n, int)) if isinstance(res, list) else set()
    return [d for i, d in enumerate(items) if (i + 1) in ok]


def new_riddles(a, data, key, age):
    """Ajoute des devinettes (moitié enfants, moitié adultes si n est pair ; au moins 1 de chaque)."""
    qs, ans = known_dev(a.www, data)
    dv = data.setdefault('devinettes', {})
    total = 0
    for cat, n in (('enfants', a.devinettes), ('adultes', max(1, a.devinettes // 2))):
        if a.fake:
            cand = [{'q': 'Devinette de test %s %d %d ?' % (cat, int(time.time()), i), 'h': 'Un indice.', 'a': 'Réponse %s %d %d' % (cat, len(qs), i)} for i in range(n)]
        else:
            # 12.7.1 : les enfants trouvaient tout : niveau « âge + 1 an et demi » (6 ans et demi à 5 ans), plus de réflexion
            public = ('des enfants de %s ans qui trouvent facilement les devinettes de leur âge et en veulent de plus difficiles : '
                      'il faut réfléchir et croiser deux ou trois indices (forme, usage, matière, saison, lieu, métier), pas de cri d’animal ni de mot qui donne tout dès le début ; '
                      'thèmes variés : animaux moins connus, corps humain, objets de la maison et de l’école, nature, saisons, métiers, transports, aliments, petites énigmes de logique ; '
                      'phrases simples et courtes à écouter, joyeuses, rien d’effrayant. Exemples du bon niveau : '
                      '« Plus je sèche les autres, plus je deviens mouillée. Qui suis-je ? » (la serviette) ; '
                      '« Dans un pré, il y a trois vaches et deux poules. Combien de pattes en tout ? » (seize) ; '
                      '« J\'ai un lit, mais je ne dors jamais. Je cours tout le temps, mais je n\'ai pas de jambes. » (la rivière)'
                      % ('%g' % age).replace('.', ',')) if cat == 'enfants' else ('des adultes en voiture, en famille : malicieuses et un peu corsées, jeux de mots, double sens ou logique, '
                      'tout public, sans vulgarité ni politique')
            try:
                cand = ask(('Invente %d devinettes en français pour %s. Chacune : "q" la devinette (finissant par « Qui suis-je ? » ou une question), '
                            '"h" un petit indice, "a" la réponse courte (dite à voix haute, par ex. « Le soleil ! »). Elles doivent être différentes de celles-ci (réponses déjà utilisées) : %s. '
                            'Vérifie que chaque réponse est juste et sans ambiguïté. Réponds uniquement par une liste JSON [{"q":…,"h":…,"a":…}].')
                           % (n + 5, public, ', '.join(sorted(ans))[:3000]), key)
            except M.QuotaError:
                print('PAUSE : quota (devinettes)'); return total
        added = []
        for d in cand:
            if not isinstance(d, dict) or not all(isinstance(d.get(k), str) and 0 < len(d[k]) < 300 for k in ('q', 'h', 'a')): continue
            if norm(d['q']) in qs or norm(d['a']) in ans: continue
            ok, why = M.local_ok({'cat': 'enfants' if cat == 'enfants' else 'adultes', 'title': d['a'], 'paras': [d['q'], d['h'], d['a']]})
            if not ok: print('devinette refusée :', d['a'], why); continue
            item = {'q': d['q'].strip(), 'h': d['h'].strip(), 'a': d['a'].strip(), 'at': int(time.time() * 1000) + len(added)}
            if cat == 'enfants':
                item['lv'] = age                               # niveau des devinettes (le téléphone pose d'abord celles de son niveau)
            added.append(item)
            qs.add(norm(d['q'])); ans.add(norm(d['a']))
            if len(added) >= n: break
        if added and key and not a.fake:
            try:
                keep = review_riddles(added, cat, key)
            except M.QuotaError:
                print('devinettes %s : relecture impossible (quota)' % cat); continue
            if len(keep) < len(added):
                print('devinettes %s retirées à la relecture : %d' % (cat, len(added) - len(keep)))
            added = keep
        dv[cat] = (dv.get(cat, []) + added)[-KEEP:]      # premier entré, premier sorti
        total += len(added)
        print('DEVINETTES %s +%d, total %d' % (cat, len(added), len(dv[cat])))
    return total


def main():
    ap = argparse.ArgumentParser(); ap.add_argument('www'); ap.add_argument('outdir'); ap.add_argument('--mots', type=int, default=10)
    ap.add_argument('--devinettes', type=int, default=0, help='nouvelles devinettes enfants (et moitié moins pour adultes)')
    ap.add_argument('--fake', action='store_true', help=argparse.SUPPRESS)
    a = ap.parse_args()
    out = os.path.join(a.outdir, 'jeux.json'); os.makedirs(a.outdir, exist_ok=True)
    words, data = known(a.www, out)
    if a.devinettes > 0:
        key0 = os.environ.get('GEMINI_API_KEY', '').strip()
        if key0 or a.fake:
            new_riddles(a, data, key0, M.kids_age() + float(os.environ.get('RIDDLE_PLUS', '1.5')))
            save(out, data)
        else:
            print('pas de clé GEMINI_API_KEY : pas de nouvelles devinettes')
    if a.mots <= 0:
        return
    age = M.kids_age(); lv = str(int(age))
    key = os.environ.get('GEMINI_API_KEY', '').strip()
    if a.fake:
        cand = [{'m': 'mot%d' % (len(words) + i), 'e': 'Une phrase avec le mot%d.' % i, 'x': 'Une explication simple numéro %d.' % i} for i in range(a.mots)]
    elif not key:
        print('pas de clé GEMINI_API_KEY : pas de nouveaux mots'); return
    else:
        try:
            cand = ask(('Propose %d mots français utiles à apprendre pour un enfant de %s ans (niveau de vocabulaire de cet âge, ni trop faciles ni trop difficiles), '
                        'différents de : %s. Pour chacun : "m" le mot, "e" une courte phrase d’exemple qui aide à deviner le sens, "x" une explication très simple pour cet âge '
                        '(une ou deux phrases, commençant par le mot). Rien d’effrayant ni de violent. Réponds uniquement par une liste JSON [{"m":…,"e":…,"x":…}].')
                       % (a.mots + 4, ('%g' % age).replace('.', ','), ', '.join(sorted(words))[:3000]), key)
        except M.QuotaError:
            print('PAUSE : quota'); return
    added = []
    for w in cand:
        if not isinstance(w, dict) or not all(isinstance(w.get(k), str) and 0 < len(w[k]) < 300 for k in ('m', 'e', 'x')): continue
        if w['m'].lower() in words: continue
        ok, why = M.local_ok({'cat': 'enfants', 'title': w['m'], 'paras': [w['e'], w['x']]})
        if not ok: print('mot refusé :', w['m'], why); continue
        added.append({'m': w['m'].strip(), 'e': w['e'].strip(), 'x': w['x'].strip()}); words.add(w['m'].lower())
        if len(added) >= a.mots: break
    if added and key and not a.fake:
        try:
            ok, why = M.review_story({'cat': 'enfants', 'title': 'Mots à apprendre', 'paras': ['%s : %s %s' % (w['m'], w['e'], w['x']) for w in added]})
        except M.QuotaError:
            ok, why = False, 'quota'
        if not ok:
            print('liste refusée à la relecture :', why); return
    data['mots'].setdefault(lv, []).extend(added)
    save(out, data)
    print('MOTS +%d pour %s ans (niveau %s), total %d' % (len(added), ('%g' % age).replace('.', ','), lv, sum(len(x) for x in data['mots'].values())))


if __name__ == '__main__':
    main()

#!/usr/bin/env python3
"""RoadFusion Pulse 12.5.1 — pack audio du journal national (option), tous les 2 jours.

Télécharge les flux RSS nationaux (Le Monde, franceinfo, Ouest-France), choisit l'édition avec le code du téléphone
(vrais titres et première phrase du résumé, rien d'inventé), la fait lire (Gemini, Edge ou sons de test) et la compresse
en Opus mono. Sortie : OUT/journal.json + OUT/journal-<version>.ogg (≈ 1 Mo pour 5 minutes à 24 kbit/s).
  python3 tools/make_journal_pack.py www journal-pack --engine edge
  python3 tools/make_journal_pack.py www journal-pack --engine test --feeds-dir dossier_de_flux   (hors ligne)
"""
import argparse, glob, json, os, subprocess, sys, tempfile, time, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import make_contes_pack as M

FEEDS = [('lemonde', 'https://www.lemonde.fr/rss/une.xml'), ('franceinfo', 'https://www.francetvinfo.fr/titres.rss'),
         ('ouestfrance', 'https://www.ouest-france.fr/rss-en-continu.xml')]
STYLE = 'Présentatrice de journal radio : voix claire, posée et chaleureuse, rythme naturel, français de France.'


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('www'); ap.add_argument('out')
    ap.add_argument('--engine', choices=sorted(M.ENGINES), default='edge')
    ap.add_argument('--kbps', type=int, default=24)
    ap.add_argument('--feeds-dir', default='', help='flux déjà téléchargés (<id>.xml), pour un essai hors ligne')
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    tmp = tempfile.mkdtemp(prefix='rfp-jr-')
    args = []
    for fid, url in FEEDS:
        dst = os.path.join(tmp, fid + '.xml')
        if a.feeds_dir:
            src = os.path.join(a.feeds_dir, fid + '.xml')
            if not os.path.exists(src): continue
            open(dst, 'wb').write(open(src, 'rb').read())
        else:
            try:
                req = urllib.request.Request(url, headers={'User-Agent': 'RoadFusionPulse/12.5 (+journal)'})
                open(dst, 'wb').write(urllib.request.urlopen(req, timeout=30).read())
            except Exception as e:
                print('flux indisponible', fid, e); continue
        args.append(dst + ':' + fid)
    if not args: sys.exit('aucun flux')
    here = os.path.dirname(os.path.abspath(__file__))
    ed = json.loads(M.run(['node', os.path.join(here, 'journal_edition.js'), a.www] + args).decode('utf-8'))
    if len(ed['items']) < 3: sys.exit('édition trop courte')
    version = time.strftime('%Y%m%d%H%M')
    st = {'cat': 'journal', 'id': version, 'segs': [{'text': l, 'slot': 0, 'style': STYLE} for l in ed['lines']]}
    name = 'journal-%s.ogg' % version
    secs = M.build_story(st, a.engine, os.path.join(tmp, 'work'), os.path.join(a.out, name), a.kbps)
    for old in glob.glob(os.path.join(a.out, 'journal-*.ogg')):
        if not old.endswith(name): os.remove(old)
    man = {'version': version, 'at': ed['at'], 'file': name, 'bytes': os.path.getsize(os.path.join(a.out, name)), 'secs': round(secs, 1), 'items': ed['items']}
    json.dump(man, open(os.path.join(a.out, 'journal.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('JOURNAL %d infos · %.0f s · %.2f Mo' % (len(ed['items']), secs, man['bytes'] / 1e6))


if __name__ == '__main__':
    main()

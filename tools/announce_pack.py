#!/usr/bin/env python3
"""RoadFusion Pulse 12.5.4 — vérifie que le pack est prêt à être annoncé.

Depuis la 12.5.4, les téléphones lisent eux-mêmes contes-pack/pack.json (une simple donnée) lors de la vérification
des mises à jour. Le robot ne touche donc plus aux fichiers signés (manifest.json, files/) : il ne pourrait pas les
signer, et c'est voulu (la clé privée n'est jamais dans GitHub).
"""
import json, os, sys
p = os.path.join('contes-pack', 'pack.json')
if not os.path.exists(p):
    sys.exit(0)
m = json.load(open(p, encoding='utf-8'))
print(('pack prêt : ' if m.get('complete') else 'pack incomplet : ') + '%d contes, %.0f Mo, version %s' % (m.get('count', 0), m.get('bytes', 0) / 1e6, m.get('version')))

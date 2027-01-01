#!/usr/bin/env python3
"""RoadFusion Pulse 12.6.0 — robot « Transports & Déplacements » (secteur Janville-en-Beauce / Toury / Voves / Étampes).

Sources ouvertes, sans aucune clé (tout se passe sur le robot GitHub, rien dans l'application) :
  - SNCF TER / Intercités (GTFS) : https://eu.ftp.opendatasoft.com/sncf/plandata/Export_OpenData_SNCF_GTFS_NewTripId.zip
  - SNCF Transilien + RER (GTFS, dont RER C à Étampes) : https://eu.ftp.opendatasoft.com/sncf/gtfs/transilien-gtfs.zip
  - Cars Rémi Centre-Val de Loire (GTFS) : https://fr.ftp.opendatasoft.com/centrevaldeloire/OKINAGTFS/GTFS_AO/REMI.zip
  - Temps réel SNCF (GTFS-RT, retards et suppressions) : https://proxy.transport.data.gouv.fr/resource/sncf-gtfs-rt-trip-updates
  - Alertes SNCF (GTFS-RT) : https://proxy.transport.data.gouv.fr/resource/sncf-gtfs-rt-service-alerts
  - 12.6.1 Île-de-France (GTFS IDFM, métro, RER, tram, Transilien) : https://data.iledefrance-mobilites.fr/explore/dataset/offre-horaires-tc-gtfs-idfm/files/a925e164271e4bca93433756d6a340d1/download/
  - 12.6.1 Info trafic IDF (PRIM « Messages Info Trafic – requête globale ») : seulement si le secret GitHub PRIM_KEY existe
    (compte gratuit sur prim.iledefrance-mobilites.fr ; la clé reste dans GitHub, jamais dans l'application).
Les fichiers horaires sont téléchargés une fois par jour (cache) ; le temps réel à chaque passage.

Sortie (quelques dizaines de Ko) : OUT/transports.json + OUT/transports-info.json (petite fiche lue d'abord par les téléphones).
  python3 tools/make_transports.py transports [--cache ~/.cache/rfp-transports] [--now 2026-12-20T07:30] [--gtfs nom=fichier.zip] [--no-rt]
"""
import argparse, csv, datetime as dt, io, json, math, os, re, sys, time, unicodedata, urllib.request, zipfile
from zoneinfo import ZoneInfo

TZ = ZoneInfo('Europe/Paris')
SOURCES = {
    # 12.6.0 : fichier SNCF actuel (l'ancien « export-opendata-sncf-gtfs.zip » n'est plus à jour depuis juin 2026)
    'sncf': 'https://eu.ftp.opendatasoft.com/sncf/plandata/Export_OpenData_SNCF_GTFS_NewTripId.zip',
    'transilien': 'https://eu.ftp.opendatasoft.com/sncf/gtfs/transilien-gtfs.zip',
    'remi': 'https://fr.ftp.opendatasoft.com/centrevaldeloire/OKINAGTFS/GTFS_AO/REMI.zip',
}
IDFM_GTFS = 'https://data.iledefrance-mobilites.fr/explore/dataset/offre-horaires-tc-gtfs-idfm/files/a925e164271e4bca93433756d6a340d1/download/'
PRIM_TRAFIC = 'https://prim.iledefrance-mobilites.fr/marketplace/disruptions_bulk/disruptions/v2'
# 12.6.1 : grandes gares parisiennes (métro, RER, tram) ; nom simplifié → (libellé, noms d'arrêts acceptés)
HUBS = {
    'austerlitz': ('Gare d’Austerlitz', ('gare d austerlitz', 'paris austerlitz', 'austerlitz')),
    'montparnasse': ('Montparnasse', ('montparnasse bienvenue', 'gare montparnasse', 'paris montparnasse', 'montparnasse')),
    'bfm': ('Bibliothèque François Mitterrand', ('bibliotheque francois mitterrand', 'bibliotheque f. mitterrand', 'bibliotheque')),
    'chatelet': ('Châtelet – Les Halles', ('chatelet les halles', 'chatelet')),
    'gare_de_lyon': ('Gare de Lyon', ('gare de lyon', 'paris gare de lyon')),
    'juvisy': ('Juvisy', ('juvisy',)),
}
MODES = {'0': 'Tram', '1': 'Métro', '2': 'RER', '7': 'Funiculaire'}
RT_TU = 'https://proxy.transport.data.gouv.fr/resource/sncf-gtfs-rt-trip-updates'
RT_SA = 'https://proxy.transport.data.gouv.fr/resource/sncf-gtfs-rt-service-alerts'
# gares suivies (nom simplifié → libellé) ; Janville n'a plus de gare voyageurs : point de repère seulement
GARES = {'toury': 'Toury', 'voves': 'Voves', 'etampes': 'Étampes', 'austerlitz': 'Paris Austerlitz', 'montparnasse': 'Paris Montparnasse'}
# 12.6.1 : dans les gares parisiennes, seuls les trains qui desservent le secteur (retour à la maison)
HOME_STOPS = ('toury', 'voves', 'etampes', 'chartres', 'orleans', 'les aubrais')
JANVILLE = (48.2019, 1.8781)
RAYON_CARS_KM = 13
HORIZON_H = 36
MAX_TRAINS, MAX_CARS = 16, 14
# 12.6.1 : le robot ne tourne que de 22 h à 6 h et de 12 h à 17 h : chaque fichier doit couvrir le trou suivant
# (6 h → 12 h et 17 h → 22 h) : on garde tous les départs des 20 prochaines heures (140 par gare au plus)
KEEP_H, MAX_GARE = 20, 140
UA = {'User-Agent': 'RoadFusionPulse-robot/1.0 (usage familial ; github.com/ratmanxzodus-sketch/rfp-public)'}


def norm(s):
    s = unicodedata.normalize('NFD', str(s or '').lower())
    return re.sub(r'[^a-z0-9]+', ' ', ''.join(c for c in s if unicodedata.category(c) != 'Mn')).strip()


def km(a, b):
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(h))


def fetch(url, path, max_age_h=None):
    if max_age_h and os.path.exists(path) and time.time() - os.path.getmtime(path) < max_age_h * 3600:
        return path
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=180) as r:
        data = r.read()
    open(path + '.tmp', 'wb').write(data); os.replace(path + '.tmp', path)
    return path


def rows(z, name):
    try:
        f = z.open(name)
    except KeyError:
        return
    yield from csv.DictReader(io.TextIOWrapper(f, encoding='utf-8-sig'))


def active_services(z, days):
    """service_id actifs pour chaque date (calendar + calendar_dates)."""
    out = {d: set() for d in days}
    if os.environ.get('RFP_DEBUG'):
        print('DEBUG calendrier', [n for n in z.namelist() if 'calendar' in n])
        cd = list(rows(z, 'calendar_dates.txt') or [])
        if cd:
            ds = sorted(r.get('date', '') for r in cd)
            print('DEBUG calendar_dates', len(cd), list(cd[0].items()), 'de', ds[0], 'à', ds[-1])
    wd = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']
    for r in rows(z, 'calendar.txt') or []:
        a, b = r['start_date'], r['end_date']
        for d in days:
            s = d.strftime('%Y%m%d')
            if a <= s <= b and r.get(wd[d.weekday()]) == '1':
                out[d].add(r['service_id'])
    for r in rows(z, 'calendar_dates.txt') or []:
        for d in days:
            if r['date'] == d.strftime('%Y%m%d'):
                (out[d].add if r['exception_type'] == '1' else out[d].discard)(r['service_id'])
    return out


def secs(t):
    h, m, s = (t or '0:0:0').split(':')
    return int(h) * 3600 + int(m) * 60 + int(s)


def load(zpath, want_stop):
    """Lit un GTFS : arrêts retenus (want_stop(stop) → clé de regroupement ou None), et pour chaque passage à ces arrêts,
    l'heure, le voyage, et les arrêts suivants (pour savoir où va le train ou le car)."""
    z = zipfile.ZipFile(zpath)
    stops = {r['stop_id']: r for r in rows(z, 'stops.txt')}
    if os.environ.get('RFP_DEBUG'):
        for w in ('toury', 'voves', 'janville', 'etampes'):
            hit = [(sid, s.get('stop_name'), s.get('location_type'), s.get('parent_station')) for sid, s in stops.items() if w in norm(s.get('stop_name'))][:6]
            print('DEBUG', os.path.basename(zpath), w, hit)
    keep = {}
    for sid, s in stops.items():
        k = want_stop(s)
        if k:
            keep[sid] = k
    # les gares « parentes » : leurs quais aussi
    for sid, s in stops.items():
        if s.get('parent_station') in keep and sid not in keep:
            keep[sid] = keep[s['parent_station']]
    trips_at = {}
    for r in rows(z, 'stop_times.txt'):
        if r['stop_id'] in keep:
            trips_at.setdefault(r['trip_id'], []).append((int(r['stop_sequence']), r['stop_id'], r.get('departure_time') or r.get('arrival_time'), r.get('pickup_type', '0')))
    seq = {}
    for r in rows(z, 'stop_times.txt'):
        if r['trip_id'] in trips_at:
            seq.setdefault(r['trip_id'], []).append((int(r['stop_sequence']), r['stop_id']))
    trips = {r['trip_id']: r for r in rows(z, 'trips.txt') if r['trip_id'] in trips_at}
    if os.environ.get('RFP_DEBUG'):
        by = {}
        for tid, ps in trips_at.items():
            for p in ps: by.setdefault(keep[p[1]], []).append((tid, p[2], p[3], trips.get(tid, {}).get('service_id')))
        for k, v in by.items():
            print('DEBUG passages', os.path.basename(zpath), k, len(v), v[:3])
    routes = {r['route_id']: r for r in rows(z, 'routes.txt')}
    return z, stops, keep, trips_at, seq, trips, routes


def departures(src, zpath, want_stop, now, label_of=None):
    z, stops, keep, trips_at, seq, trips, routes = load(zpath, want_stop)
    days = [(now - dt.timedelta(days=1)).date(), now.date(), (now + dt.timedelta(days=1)).date()]
    act = active_services(z, days)
    if os.environ.get('RFP_DEBUG'):
        sv = {trips[t]['service_id'] for t in trips_at if t in trips}
        print('DEBUG services', os.path.basename(zpath), {str(d): len(act[d]) for d in days}, 'nos voyages', len(sv), 'actifs', {str(d): len(sv & act[d]) for d in days}, list(sv)[:3], list(act[days[1]])[:3])
    end = now + dt.timedelta(hours=HORIZON_H)
    out = {}
    for tid, passes in trips_at.items():
        t = trips.get(tid)
        if not t:
            continue
        r = routes.get(t['route_id'], {})
        order = [s for _, s in sorted(seq.get(tid, []))]
        names = [norm(stops.get(s, {}).get('stop_name')) for s in order]
        for sq, sid, tm, pick in passes:
            if not tm or pick == '1':
                continue                                   # pas de montée à cet arrêt
            try:
                i = order.index(sid)
            except ValueError:
                continue
            if i == len(order) - 1:
                continue                                   # terminus : on n'y monte pas
            after = names[i + 1:]
            for d in days:
                if t['service_id'] not in act[d]:
                    continue
                when = dt.datetime(d.year, d.month, d.day, tzinfo=TZ) + dt.timedelta(seconds=secs(tm))
                if when < now - dt.timedelta(minutes=2) or when > end:
                    continue
                to = stops.get(order[-1], {}).get('stop_name', '')
                dep = {
                    't': when.strftime('%Y-%m-%dT%H:%M'), 'to': clean(to), 'l': (r.get('route_short_name') or r.get('route_long_name') or '').strip()[:24],
                    'src': src, 'trip': tid, 'stop': sid,
                    'paris': any(re.search(r'paris|austerlitz|montparnasse|orsay|bibliotheque f', a) for a in after), 'orleans': any('orleans' in a or a.startswith('les aubrais') for a in after),
                    'chartres': any('chartres' in a for a in after),
                    'va': [k for k in ('toury', 'voves', 'etampes') if any(a == k or a.startswith(k + ' ') for a in after)],
                    'home': any(a.startswith(h) for a in after for h in HOME_STOPS),
                }
                pf = (stops.get(sid, {}).get('platform_code') or '').strip()
                if pf:
                    dep['voie'] = pf[:6]
                if src == 'remi' and re.search(r'sco|scolaire', norm(r.get('route_long_name', '') + ' ' + r.get('route_short_name', '') + ' ' + t.get('trip_headsign', ''))):
                    dep['sco'] = True
                if pick == '2':
                    dep['resa'] = True                     # sur réservation (0 806 70 33 33, la veille avant 17 h)
                if src == 'sncf':
                    dep['l'] = 'Intercités' if ':ICN:' in tid or 'intercite' in norm(r.get('route_long_name')) else 'TER'
                if src == 'remi':
                    fs = stops.get(order[-1], {})
                    try:
                        dep['tll'] = (float(fs['stop_lat']), float(fs['stop_lon']))
                    except (KeyError, TypeError, ValueError):
                        pass
                if t.get('trip_short_name'):
                    dep['n'] = t['trip_short_name'][:10]
                out.setdefault(keep[sid], []).append(dep)
    return out, stops, keep


def clean(name):
    s = re.sub(r'^(gare de |gare d\')', '', str(name or '').strip(), flags=re.I)[:40]
    return re.sub(r'\s*\([^)]*$', '', s)               # pas de parenthèse coupée : « Aéroport CDG 2 (Terminal 2 »


def commune(lat, lon, cache):
    """Nom de la commune d'un arrêt (les noms d'arrêts Rémi n'ont pas la commune : « Mairie », « Église »…)."""
    k = '%.4f,%.4f' % (lat, lon)
    if k in cache:
        return cache[k]
    try:
        req = urllib.request.Request('https://geo.api.gouv.fr/communes?lat=%s&lon=%s&fields=nom&format=json' % (lat, lon), headers=UA)
        with urllib.request.urlopen(req, timeout=20) as r:
            j = json.loads(r.read().decode())
        cache[k] = j[0]['nom'] if j else ''
        time.sleep(0.12)
    except Exception:
        return ''
    return cache[k]


def gare_key(s):
    n = norm(s.get('stop_name'))
    if n.startswith('paris austerlitz'):
        return 'austerlitz'
    if n.startswith('paris montparnasse'):
        return 'montparnasse'
    for k in GARES:
        if n == k or n.startswith(k + ' ') or n.endswith(' ' + k) or n == 'gare de ' + k:
            return k
    return None


def realtime(deps, alerts_out, use_rt):
    """Retards et suppressions (GTFS-RT SNCF) ; alertes de trafic pour nos gares."""
    if not use_rt:
        return False
    try:
        from google.transit import gtfs_realtime_pb2
    except Exception:
        print('temps réel : module gtfs-realtime-bindings absent'); return False
    def get(url):
        req = urllib.request.Request(url, headers=UA)
        with urllib.request.urlopen(req, timeout=60) as r:
            m = gtfs_realtime_pb2.FeedMessage(); m.ParseFromString(r.read()); return m
    # identifiants SNCF : « OCESN5744F1187_F:ICN:…:20261219 » (temps réel) et « OCESN5744F1187_F:ICN:…:20260130 » (horaires) :
    # même premier segment pour la même circulation
    base = lambda x: re.sub(r':\d{4}-\d{2}-\d{2}T.*$', '', x or '').split(':')[0]
    try:
        fm = get(RT_TU)
    except Exception as e:
        print('temps réel indisponible :', str(e)[:80]); return False
    if os.environ.get('RFP_DEBUG'):
        ids = [e.trip_update.trip.trip_id for e in fm.entity if e.HasField('trip_update')][:4]
        stat = [d['trip'] for g in deps.values() for d in g][:4]
        print('DEBUG rt ids', ids)
        print('DEBUG statiques', stat)
        su = [u.stop_id for e in fm.entity if e.HasField('trip_update') for u in e.trip_update.stop_time_update][:4]
        print('DEBUG rt stops', su)
    idx = {}
    for g in deps.values():
        for d in g:
            idx.setdefault(base(d['trip']), []).append(d)
            if d.get('n'):
                idx.setdefault('n:' + d['n'], []).append(d)
    hits = 0
    for e in fm.entity:
        if not e.HasField('trip_update'):
            continue
        tu = e.trip_update
        cand = idx.get(base(tu.trip.trip_id), [])
        if not cand:
            continue
        canceled = tu.trip.schedule_relationship == 3
        for d in cand:
            if tu.trip.start_date and tu.trip.start_date != d['t'][:10].replace('-', ''):
                # le départ affiché peut tomber le lendemain d'un départ de train de nuit : on accepte ±1 jour
                pass
            if canceled:
                d['x'] = True; hits += 1; continue
            for u in tu.stop_time_update:
                if u.stop_id == d['stop'] or base(u.stop_id) == base(d['stop']):
                    if u.schedule_relationship == 1:
                        d['x'] = True
                    ev = u.departure if u.HasField('departure') else u.arrival
                    if ev.HasField('delay'):
                        d['dly'] = int(round(ev.delay / 60))
                    hits += 1
                    break
    try:
        sa = get(RT_SA)
        mine = {d['stop'] for g in deps.values() for d in g}
        for e in sa.entity:
            if not e.HasField('alert'):
                continue
            a = e.alert
            if not any(ie.stop_id in mine for ie in a.informed_entity):
                continue
            txt = next((t.text for t in a.header_text.translation if t.language in ('fr', '')), '') or next((t.text for t in a.description_text.translation), '')
            if txt:
                alerts_out.append(re.sub(r'\s+', ' ', txt)[:180])
    except Exception as e:
        print('alertes indisponibles :', str(e)[:80])
    print('temps réel : %d passages mis à jour' % hits)
    return True


def hub_of(name):
    n = norm(name)
    for k, (_, names) in HUBS.items():
        for x in names:
            if n == x or n.startswith(x + ' ') or (len(x) > 12 and x in n):
                return k
    return None


def idf_index(zpath, day0, cache_file):
    """Une fois par jour : tous les départs (métro, RER, tram, Transilien) des grandes gares, pour aujourd'hui et demain.
    Une seule lecture de stop_times (≈ 1,5 Go décompressé) ; le résultat (quelques centaines de Ko) est gardé en cache."""
    if os.path.exists(cache_file):
        try:
            return json.load(open(cache_file))
        except Exception:
            pass
    z = zipfile.ZipFile(zpath)
    stops = {}
    for r in rows(z, 'stops.txt'):
        stops[r['stop_id']] = r
    keep = {}
    for sid, s in stops.items():
        k = hub_of(s.get('stop_name'))
        if k:
            keep[sid] = k
    for sid, s in stops.items():
        if s.get('parent_station') in keep and sid not in keep:
            keep[sid] = keep[s['parent_station']]
    routes = {r['route_id']: r for r in rows(z, 'routes.txt') if r.get('route_type') in MODES}
    trips = {r['trip_id']: r for r in rows(z, 'trips.txt') if r['route_id'] in routes}
    days = [day0, day0 + dt.timedelta(days=1)]
    act = active_services(z, days)
    last = {}
    out = {}
    for r in rows(z, 'stop_times.txt'):
        tid = r['trip_id']
        t = trips.get(tid)
        if not t:
            continue
        last[tid] = r['stop_id']                                   # pour repérer les terminus (le fichier est trié par voyage)
        sid = r['stop_id']
        if sid not in keep or r.get('pickup_type') == '1':
            continue
        tm = r.get('departure_time') or r.get('arrival_time')
        if not tm:
            continue
        ro = routes[t['route_id']]
        line = (ro.get('route_short_name') or ro.get('route_long_name') or '').strip()[:12]
        mode = MODES[ro['route_type']]
        if ro['route_type'] == '2' and not re.fullmatch(r'[A-E]', line):
            if line.upper() in ('TER', 'TGV', 'IC', 'INTERCITES', ''):
                continue                                           # les TER sont déjà dans l'onglet Trains
            mode = 'Train'                                         # Transilien (H, N, P, R, U…) et TER
        head = clean(t.get('trip_headsign') or '')
        for d in days:
            if t['service_id'] in act[d]:
                out.setdefault(keep[sid], {}).setdefault(mode + '|' + line + '|' + (t.get('direction_id') or '0'), []).append(
                    (d.isoformat(), secs(tm) // 60, head, tid, sid))
    # retirer les arrivées au terminus (le voyage s'arrête dans la gare)
    res = {}
    for hub, groups in out.items():
        for g, lst in groups.items():
            lst = [x for x in lst if last.get(x[3]) != x[4] and hub_of(x[2]) != hub]
            if lst:
                # destination = dernier arrêt du voyage (les RER n'ont qu'un code de mission : « JUJU », « ROMI »…)
                res.setdefault(hub, {})[g] = sorted({(a, b, clean(stops.get(last.get(t), {}).get('stop_name') or c)) for a, b, c, t, _ in lst})
    if os.environ.get('RFP_DEBUG'):
        for hub, groups in res.items():
            print('DEBUG idf', hub, sorted((g, len(v)) for g, v in groups.items())[:20])
    json.dump(res, open(cache_file, 'w'))
    return res


def idf_hubs(index, now):
    """Pour chaque gare et chaque ligne/sens : prochains départs (2 h), intervalle habituel par heure, premier et dernier."""
    sday = (now - dt.timedelta(hours=4)).date()                   # journée de service (le métro roule après minuit)
    hubs = {}
    for hub, groups in index.items():
        lines = []
        for g, lst in groups.items():
            mode, line, dirn = g.split('|')
            ts = []
            for d, m, head in lst:
                base = dt.datetime.fromisoformat(d).replace(tzinfo=TZ)
                ts.append((base + dt.timedelta(minutes=m), head, dt.date.fromisoformat(d)))
            ts.sort(key=lambda x: x[0])
            nxt = [x for x in ts if now - dt.timedelta(minutes=1) <= x[0] <= now + dt.timedelta(hours=2)][:10]
            s0 = dt.datetime(sday.year, sday.month, sday.day, 4, tzinfo=TZ)
            today = [x[0] for x in ts if s0 <= x[0] < s0 + dt.timedelta(days=1)]
            hw = [0] * 24
            for h in range(24):
                hs = [t for t in today if t.hour == h]   # (heures 0–3 : la nuit qui suit)
                if len(hs) >= 2:
                    gaps = sorted((b - a).total_seconds() / 60 for a, b in zip(hs, hs[1:]))
                    hw[h] = max(1, round(gaps[len(gaps) // 2]))
                elif len(hs) == 1:
                    hw[h] = 60
            heads = {}
            for x in ts:
                if s0 <= x[0] < s0 + dt.timedelta(days=1):
                    heads[x[1]] = heads.get(x[1], 0) + 1
            to = [h for h, _ in sorted(heads.items(), key=lambda kv: -kv[1])][:2]
            if not today and not nxt:
                continue
            lines.append({'m': mode, 'l': line, 'to': to, 'next': [[x[0].strftime('%Y-%m-%dT%H:%M'), x[1]] for x in nxt],
                          'hw': hw, 'first': today[0].strftime('%H:%M') if today else '', 'last': today[-1].strftime('%H:%M') if today else ''})
        order = {'Métro': 0, 'RER': 1, 'Train': 2, 'Tram': 3}
        lines.sort(key=lambda x: (order.get(x['m'], 9), x['l'].zfill(3), x['to']))
        hubs[hub] = {'nom': HUBS[hub][0], 'lignes': lines[:24]}
    return hubs


def idf_trafic(key):
    """Info trafic de toute l'Île-de-France (PRIM, requête globale) : lignes perturbées en ce moment, en une phrase chacune."""
    if not key:
        return None
    req = urllib.request.Request(PRIM_TRAFIC, headers=dict(UA, apikey=key, Accept='application/json'))
    with urllib.request.urlopen(req, timeout=60) as r:
        j = json.loads(r.read().decode())
    now = dt.datetime.now(TZ).strftime('%Y%m%dT%H%M%S')
    dis = {}
    for d in j.get('disruptions', []):
        if any((p.get('begin') or '') <= now <= (p.get('end') or '99999999T') for p in d.get('applicationPeriods') or [{}]):
            dis[d.get('id')] = d
    out = []
    for l in j.get('lines', []):
        mode = l.get('mode') or ''
        if mode not in ('Metro', 'RapidTransit', 'LocalTrain', 'Tramway', 'Rail', 'Funicular'):
            continue
        ids = {i for o in l.get('impactedObjects') or [] for i in o.get('disruptionIds') or []}
        cur = [dis[i] for i in ids if i in dis]
        if not cur:
            continue
        worst = max(cur, key=lambda d: {'BLOQUANTE': 3, 'PERTURBEE': 2}.get(d.get('severity'), 1))
        sev = {'BLOQUANTE': 'interrompu', 'PERTURBEE': 'perturbé'}.get(worst.get('severity'), 'travaux' if worst.get('cause') == 'TRAVAUX' else 'info')
        name = {'Metro': 'Métro', 'RapidTransit': 'RER', 'LocalTrain': 'Train', 'Tramway': 'Tram', 'Rail': 'Train', 'Funicular': 'Funiculaire'}[mode] + ' ' + (l.get('shortName') or l.get('name') or '')
        txt = re.sub(r'<[^>]+>', ' ', worst.get('title') or worst.get('message') or '')
        out.append({'n': name.strip()[:24], 's': sev, 'msg': re.sub(r'\s+', ' ', txt).strip()[:160]})
    rank = {'interrompu': 0, 'perturbé': 1, 'travaux': 2, 'info': 3}
    out.sort(key=lambda x: (rank[x['s']], x['n']))
    return {'at': int(time.time() * 1000), 'lignes': out[:60]}


TAD = {
    'nom': 'Rémi+ à la demande et cars Rémi sur réservation (Eure-et-Loir)',
    'tel': '0 806 70 33 33',
    'quand': 'La veille avant 17 h (le vendredi avant 17 h pour le lundi), du lundi au samedi de 6 h à 20 h, hors jours fériés.',
    'prix': 'Tarif des cars Rémi : se renseigner au moment de la réservation.',
    'source': 'remi-centrevaldeloire.fr',
}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('out')
    ap.add_argument('--cache', default=os.path.join(os.path.expanduser('~'), '.cache', 'rfp-transports'))
    ap.add_argument('--now', help='heure de calcul (essais), ex. 2026-12-20T07:30')
    ap.add_argument('--gtfs', action='append', default=[], help='nom=fichier.zip (essais hors ligne)')
    ap.add_argument('--no-rt', action='store_true')
    ap.add_argument('--no-idf', action='store_true')
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True); os.makedirs(a.cache, exist_ok=True)
    now = dt.datetime.fromisoformat(a.now).replace(tzinfo=TZ) if a.now else dt.datetime.now(TZ)
    local = dict(x.split('=', 1) for x in a.gtfs)
    paths, missing = {}, []
    for k, url in SOURCES.items():
        if k in local:
            paths[k] = local[k]; continue
        if a.gtfs:
            continue
        try:
            paths[k] = fetch(url, os.path.join(a.cache, k + '-' + os.path.basename(url)), max_age_h=20)
        except Exception as e:
            missing.append(k); print('source %s indisponible : %s' % (k, str(e)[:80]))
    # --- trains ---
    gares = {k: {'nom': v, 'deps': []} for k, v in GARES.items()}
    deps_all = {}
    for src in ('sncf', 'transilien'):
        if src not in paths:
            continue
        d, stops, keep = departures(src, paths[src], gare_key, now)
        for k, lst in d.items():
            deps_all.setdefault(k, []).extend(lst)
        for sid, k in keep.items():
            s = stops[sid]
            if s.get('stop_lat') and 'lat' not in gares[k]:
                gares[k]['lat'], gares[k]['lon'] = round(float(s['stop_lat']), 5), round(float(s['stop_lon']), 5)
    alerts = []
    rt = realtime(deps_all, alerts, not a.no_rt and not a.gtfs)
    for k, lst in deps_all.items():
        seen, uniq = set(), []
        sncf_t = {d['t'] for d in lst if d['src'] == 'sncf'}
        for d in sorted(lst, key=lambda x: (x['t'], x['src'] != 'sncf')):
            sig = (d['t'], norm(d['to']))
            if sig in seen:
                continue                                   # même train présent dans deux fichiers
            if d['src'] == 'transilien' and d['t'] in sncf_t and not re.match(r'^(rer|c$)', norm(d['l'])):
                continue                                   # TER déjà donné par le fichier SNCF (le fichier IDF le répète)
            if k in ('austerlitz', 'montparnasse') and not d.get('home'):
                continue                                   # Paris : seulement les trains vers le secteur
            if k in ('austerlitz', 'montparnasse') and d['src'] == 'transilien':
                continue                                   # le RER est dans l'onglet Île-de-France
            seen.add(sig); uniq.append(d)
        lim = (now + dt.timedelta(hours=KEEP_H)).strftime('%Y-%m-%dT%H:%M')
        gares[k]['deps'] = [slim(d) for d in uniq if d['t'] <= lim][:MAX_GARE]
    # --- cars Rémi autour de Janville ---
    cars = []
    if 'remi' in paths:
        def near(s):
            try:
                p = (float(s['stop_lat']), float(s['stop_lon']))
            except (TypeError, ValueError, KeyError):
                return None
            if km(p, JANVILLE) > RAYON_CARS_KM or s.get('location_type') == '1':
                return None
            return norm(s['stop_name'])
        d, stops, keep = departures('remi', paths['remi'], near, now)
        info, cpath = {}, os.path.join(a.cache, 'communes.json')
        cc = json.load(open(cpath)) if os.path.exists(cpath) else {}
        for sid, k in keep.items():
            s = stops[sid]; info.setdefault(k, {'nom': s['stop_name'].strip()[:50], 'lat': round(float(s['stop_lat']), 5), 'lon': round(float(s['stop_lon']), 5)})
        for k, i in info.items():
            if k in d and not a.gtfs:
                c = commune(i['lat'], i['lon'], cc)
                if c and norm(c) not in norm(i['nom']):
                    i['nom'] = (c + ' – ' + i['nom'])[:60]
        for lst in d.values():
            for x in lst:
                ll = x.pop('tll', None)
                if ll and not a.gtfs:
                    c = commune(ll[0], ll[1], cc)
                    if c and norm(c) not in norm(x['to']):
                        x['to'] = (c + ' – ' + x['to'])[:48]
        json.dump(cc, open(cpath, 'w'))
        for k, lst in d.items():
            if not lst:
                continue
            i = info[k]
            cars.append(dict(i, id=k, km=round(km((i['lat'], i['lon']), JANVILLE), 1), deps=[slim(x) for x in sorted(lst, key=lambda x: x['t'])[:MAX_CARS]]))
        cars.sort(key=lambda c: c['km'])
        cars = cars[:30]
    # --- 12.6.1 : Île-de-France (métro, RER, tram, Transilien dans les grandes gares ; info trafic si clé PRIM sur GitHub) ---
    idf = None
    if not a.no_idf:
        try:
            p = local.get('idfm') or (None if a.gtfs else fetch(IDFM_GTFS, os.path.join(a.cache, 'idfm-gtfs.zip'), max_age_h=20))
            if p:
                day0 = (now - dt.timedelta(hours=4)).date()
                index = idf_index(p, day0, os.path.join(a.cache, 'idf-index2-%s-%s.json' % (day0.isoformat(), os.path.getmtime(p) // 3600)))
                idf = {'v': 1, 'at': int(time.time() * 1000), 'calc': now.strftime('%Y-%m-%dT%H:%M'), 'hubs': idf_hubs(index, now), 'trafic': None}
        except Exception as e:
            missing.append('idfm'); print('Île-de-France indisponible :', str(e)[:120])
        try:
            tr = idf_trafic(os.environ.get('PRIM_KEY', '').strip())
            if idf is not None:
                idf['trafic'] = tr
            print('info trafic IDF :', 'sans clé PRIM (secret GitHub absent)' if tr is None else '%d lignes perturbées' % len(tr['lignes']))
        except Exception as e:
            print('info trafic IDF indisponible :', str(e)[:120])
    if idf is not None:
        di = json.dumps(idf, ensure_ascii=False, separators=(',', ':'))
        open(os.path.join(a.out, 'idf.json'), 'w', encoding='utf-8').write(di)
        print('IDF %d gares · %d lignes · %.1f Ko' % (len(idf['hubs']), sum(len(h['lignes']) for h in idf['hubs'].values()), len(di.encode()) / 1024))
    out = {
        'v': 1, 'at': int(time.time() * 1000), 'calc': now.strftime('%Y-%m-%dT%H:%M'), 'rt': rt,
        'gares': gares, 'janville': {'nom': 'Janville', 'note': 'Pas de gare voyageurs : gare la plus proche Toury (≈ 5 km).', 'lat': JANVILLE[0], 'lon': JANVILLE[1]},
        'cars': cars, 'alertes': alerts[:6], 'tad': TAD, 'manque': missing,
        'sources': ['SNCF (GTFS TER, Transilien, temps réel GTFS-RT)', 'Région Centre-Val de Loire (GTFS Rémi)'],
    }
    data = json.dumps(out, ensure_ascii=False, separators=(',', ':'))
    open(os.path.join(a.out, 'transports.json'), 'w', encoding='utf-8').write(data)
    n = sum(len(g['deps']) for g in gares.values()) + sum(len(c['deps']) for c in cars)
    json.dump({'at': out['at'], 'n': n, 'rt': rt, 'idf': idf['at'] if idf else 0}, open(os.path.join(a.out, 'transports-info.json'), 'w', encoding='utf-8'))
    print('TRANSPORTS %d départs · %d arrêts de car · %.1f Ko · temps réel %s%s' % (n, len(cars), len(data.encode()) / 1024, 'oui' if rt else 'non', (' · sources manquantes : ' + ', '.join(missing)) if missing else ''))
    for k, g in gares.items():
        print('  %s : %s' % (g['nom'], ', '.join(d['t'][11:] + '→' + d['to'] + ('!' if d.get('x') else '') for d in g['deps'][:5])))
    return 0


def slim(d):
    o = {k: d[k] for k in ('t', 'to', 'l', 'n', 'voie', 'dly', 'x', 'sco', 'resa') if d.get(k) not in (None, '', False, 0)}
    o['dir'] = 'paris' if d.get('paris') else 'orleans' if d.get('orleans') else 'chartres' if d.get('chartres') else ''
    if d['src'] == 'transilien':
        o['res'] = 'idf'
    if d.get('va'):
        o['va'] = d['va']
    return o


if __name__ == '__main__':
    sys.exit(main())

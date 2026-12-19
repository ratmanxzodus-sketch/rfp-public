#!/usr/bin/env python3
"""RoadFusion Pulse 12.5.5 — dossier d'actualités (robot GitHub, toutes les 3 heures).
Télécharge les flux (journaux nationaux, New York Times, grèves et transports, presse régionale, Google Actualités pour
la région maison), puis écrit OUT/news.json (titres + première phrase, ≈ 40 Ko). Les téléphones le récupèrent au lieu
d'interroger chaque site : moins de données, toujours à jour.
  python3 tools/make_news.py files news-pack --region "Eure-et-Loir, Loiret, Paris"
  python3 tools/make_news.py files news-pack --feeds-dir dossier   (essai hors ligne : <id>.xml)
"""
import argparse, json, os, subprocess, sys, tempfile, urllib.request

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('www'); ap.add_argument('out')
    ap.add_argument('--region', default='Eure-et-Loir, Loiret, Paris'); ap.add_argument('--feeds-dir', default='')
    a = ap.parse_args()
    here = os.path.dirname(os.path.abspath(__file__))
    feeds = json.loads(subprocess.check_output(['node', '-e', """
const fs=require('fs'),vm=require('vm');const ctx={window:{},UI:{store:{get:(k,d)=>d,set(){}}},navigator:{},document:{getElementById:()=>null},setTimeout:()=>0,setInterval:()=>0,clearTimeout(){},Date,Math,console,JSON,Promise};
ctx.window.RF={};ctx.window.UI=ctx.UI;ctx.window.addEventListener=()=>{};ctx.globalThis=ctx;vm.createContext(ctx);
try{vm.runInContext(fs.readFileSync(process.argv[1]+'/news.js','utf8'),ctx)}catch(e){}
const N=ctx.window.News;const reg=process.argv[2].split(',').map(x=>x.trim()).filter(Boolean);
console.log(JSON.stringify(N.FEEDS.map(f=>[f.id,f.url]).concat(reg.map(t=>{const g=N.gnews(t);return [g.id,g.url]}))));
""", a.www, a.region]).decode())
    tmp = tempfile.mkdtemp(prefix='rfp-news-'); args = []
    for fid, url in feeds:
        dst = os.path.join(tmp, fid + '.xml')
        try:
            if a.feeds_dir:
                src = os.path.join(a.feeds_dir, fid + '.xml')
                if not os.path.exists(src): continue
                open(dst, 'wb').write(open(src, 'rb').read())
            else:
                req = urllib.request.Request(url, headers={'User-Agent': 'RoadFusionPulse/12.5 (+actualites)'})
                open(dst, 'wb').write(urllib.request.urlopen(req, timeout=30).read())
            args.append(fid + ':' + dst)
        except Exception as e:
            print('flux indisponible', fid, e)
    data = subprocess.check_output(['node', os.path.join(here, 'news_edition.js'), a.www] + args)
    os.makedirs(a.out, exist_ok=True)
    open(os.path.join(a.out, 'news.json'), 'wb').write(data)
    # 12.5.16 : petite fiche lue d'abord par les téléphones (« a-t-il changé ? »), quelques octets au lieu de 40 Ko
    j = json.loads(data.decode('utf-8'))
    json.dump({'at': j.get('at'), 'n': len(j.get('items', []))}, open(os.path.join(a.out, 'news-info.json'), 'w', encoding='utf-8'))
    print('NEWS %d articles · %.0f Ko' % (len(json.loads(data)['items']), len(data) / 1024))

if __name__ == '__main__':
    main()

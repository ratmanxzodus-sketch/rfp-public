/* RoadFusion Pulse 4.7 — patrimoine local (9.5 : fiches revérifiées en novembre 2026, chaque fiche dit ce qui est vérifié ou non) : fiches historiques ajoutées à la carte (Janville-en-Beauce, 28310).
 * Chaque fiche : titre, texte (sourcé), position fixe ou adresse géocodée une fois (Photon) puis gardée sur le téléphone.
 * Affichage : points violets à partir du zoom 11 ; toucher → fiche complète, lecture à voix haute.
 * En roulant à moins de 1,5 km, la fiche passe avant les récits Wikipédia (une fois par lieu et par jour).
 * Pour ajouter un lieu : une entrée de plus dans PLACES. */
(function () {
  'use strict';
  const { esc, Speech, store, dialog } = UI;
  const RF = window.RF, S = RF.S, settings = RF.settings, G = Geo;

  const PLACES = [
    /* 9.7 : fiches très courtes. speak = ce qui est dit (1 à 2 phrases, une anecdote) ; text = ce qui s'affiche ;
       verif + sources = affichés en petit dans la fiche, jamais lus à voix haute. */
    {
      id: 'outrouville', title: 'Outrouville — place Saint-Martin', lat: 48.18934, lon: 1.84475, refine: 'Place Saint-Martin, Outrouville, Janville-en-Beauce', radius: 700,
      speak: 'Outrouville. Ce hameau a appartenu aux Beauharnais d’Orléans, dont un ancêtre a témoigné pour Jeanne d’Arc. Et sur la place, l’ancien café Saint-Martin est devenu une maison.',
      text: 'Ancien hameau d’Allaines, aujourd’hui dans Janville-en-Beauce.\nLa seigneurie d’Outreville a appartenu aux Beauharnais d’Orléans ; Jean Beauharnais avait témoigné au procès de réhabilitation de Jeanne d’Arc (1455-1456).\nSur la place, l’ancien café Saint-Martin est aujourd’hui une maison.',
      verif: 'Vérifié : témoignage de Jean Beauharnais (1455-1456), seigneurie d’Outreville des Beauharnais. Non vérifié : origine latine du nom. Café : information locale.',
      sources: 'Archives de l’Essonne 30J/103 ; généalogie Beauharnais ; information locale',
      checked: '2026-11',
    },
    {
      id: 'allaines', title: 'Allaines', query: 'Allaines, Janville-en-Beauce',
      speak: 'Allaines. Carmen Tessier y est née en 1911 : « la Commère » de France-Soir, la reine des potins du Tout-Paris.',
      text: 'Village rattaché à Janville-en-Beauce depuis 2019.\nCarmen Tessier, née ici en 1911, tenait « Les Potins de la Commère » dans France-Soir.',
      stories: ['Allaines. Selon la tradition locale, Marie-Anne de Tilly est d’ici : en 1696, elle a fondé une petite communauté de village… devenue les Sœurs de Saint-Paul de Chartres : plus de 4 000 religieuses dans le monde aujourd’hui.', 'Allaines. Vers 1111, le comte de Blois voulait y bâtir un fort ; le roi Louis VI a refusé net… et la Beauce s’est retrouvée en guerre.'],
      verif: 'Vérifié : naissance de Carmen Tessier à Allaines (24 juin 1911), rubrique de France-Soir ; Sœurs de Saint-Paul (1696, plus de 4 000) ; fort d’Allaines refusé (Suger, chap. XIX). Non vérifié : lieu de naissance de Marie-Anne de Tilly.',
      sources: 'Wikipédia (Carmen Tessier, Allaines-Mervilliers)',
      checked: '2026-11',
    },
    {
      id: 'mervilliers', title: 'Mervilliers — ancienne église Saint-Fiacre', query: 'Mervilliers, Janville-en-Beauce',
      speak: 'Mervilliers et son vieux portail Saint-Fiacre. C’est grâce à saint Fiacre qu’on dit « un fiacre » : un hôtel parisien à son nom louait des voitures à cheval.',
      text: 'Le portail du XIIe siècle de l’église Saint-Fiacre, classé en 1915, survit dans le mur d’une grange (propriété privée).\nSaint Fiacre, patron des jardiniers, a donné son nom aux fiacres parisiens.',
      stories: ['Mervilliers. Au Moyen Âge, on appelait les hémorroïdes « les figues de saint Fiacre » ; le cardinal de Richelieu, qui en souffrait, a fait le pèlerinage à son sanctuaire.', 'Mervilliers. La légende de saint Fiacre : on lui promit autant de terre qu’il pourrait en entourer d’un fossé en un jour. Il traça une ligne avec son bâton… et le fossé se creusa tout seul.'],
      verif: 'Vérifié : classement du 2 octobre 1915 (Mérimée PA00096953) ; origine du mot fiacre ; « figues de saint Fiacre », Richelieu, légende du fossé (Harvard Magazine).',
      sources: 'Base Mérimée ; Wikipédia (Fiacre) ; Harvard Magazine',
      checked: '2026-11',
    },
    {
      id: 'janville', title: 'Janville', lat: 48.2014, lon: 1.8831,
      speak: 'Janville. En 1429, après leur défaite à Patay, les Anglais en fuite viennent s’y réfugier… et les habitants leur ferment les portes au nez.',
      text: 'En 1428, les Anglais en font leur base pour assiéger Orléans ; en 1429, après Patay, la ville leur ferme ses portes.\nL’église Saint-Étienne (XIIe-XVe siècles) est classée depuis 1934.',
      stories: ['Janville. En 1428, c’est ici que l’armée anglaise du comte de Salisbury installe sa base pour aller assiéger Orléans… avant que Jeanne d’Arc ne vienne tout renverser.', 'Dans les années 1790, la Beauce tremble devant les « chauffeurs » d’Orgères, à moins de 20 km d’ici : des brigands qui brûlaient les pieds des fermiers pour leur faire avouer où était leur argent. Une vingtaine finissent guillotinés à Chartres en 1800… mais leur chef, le Beau-François, s’évade et n’est jamais retrouvé.'],
      verif: 'Vérifié : Salisbury à Janville (1428), portes fermées à Fastolf (1429), classement de l’église le 27 janvier 1934 ; chauffeurs d’Orgères (procès de Chartres en 1800, une vingtaine d’exécutés, chef évadé jamais retrouvé — les sources disent 21 ou 23 condamnés à mort).',
      sources: 'British Battles ; base Mérimée PA00097127',
      checked: '2026-11',
    },
    {
      id: 'lepuiset', title: 'Le Puiset — motte castrale', query: 'Le Puiset, Janville-en-Beauce',
      speak: 'Le Puiset. En 1111, quand le roi assiège le château, c’est un prêtre chauve, protégé d’une simple planche, qui va défaire la palissade.',
      text: 'Ici se dressait le château des sires du Puiset, assiégé par le roi Louis VI en 1111.\nUn descendant de la famille deviendra évêque de Durham, en Angleterre.',
      stories: ['Le Puiset. Le sire du Puiset pillait les terres de l’Église et rançonnait les paysans de Beauce : un vrai seigneur brigand. C’est pour l’arrêter que le roi Louis VI est venu l’assiéger.', 'Le Puiset. Un fils de la famille, Hugues du Puiset, devenu évêque de Durham en Angleterre, a carrément acheté le comté de Northumberland au roi Richard Cœur de Lion, en 1189.', 'Le Puiset. Un cousin, comte de Jaffa en Terre sainte, fut accusé en 1134 d’une liaison avec la reine de Jérusalem. Poignardé en pleine partie de dés… il a survécu.'],
      verif: 'Vérifié : siège de 1111 et épisode du prêtre (Suger) ; pillages du sire du Puiset (Suger, chap. XIX) ; Hugues du Puiset, évêque de Durham, achat du Northumberland (1189) ; Hugues II de Jaffa (1134).',
      sources: 'Suger, Vie de Louis VI ; Wikipédia (Hugh de Puiset)',
      checked: '2026-11',
    },
    {
      id: 'puiset-eglise', title: 'Église Saint-Étienne-et-Sainte-Madeleine (Le Puiset)', query: '131 rue de l’Église, Le Puiset',
      speak: 'L’église du Puiset : sa nef romane a plus de 800 ans.',
      text: 'Nef et portail romans (XIIe siècle), chœur du XIIIe. Classée monument historique en 1961.',
      verif: 'Vérifié : datation et classement du 4 janvier 1961 (Mérimée PA00097188).',
      sources: 'Base Mérimée',
      checked: '2026-11',
    },
    {
      id: 'puiset-musee', title: 'Espace des seigneurs du Puiset', query: '252 rue de la Chapelle, Le Puiset',
      speak: 'L’Espace des seigneurs du Puiset raconte le château et ses sièges ; la motte se voit depuis la route.',
      text: 'Petit musée sur les seigneurs du Puiset et les sièges du château. Visite d’environ une heure.\nHoraires : se renseigner à la mairie.',
      verif: 'Vérifié : adresse et contenu. Horaires 2026 non publiés.',
      sources: 'Val de Loire ; Eure-et-Loir Tourisme',
      checked: '2026-11',
    },
      /* 10.0 : base locale de l'axe Étampes – Beauce – Orléans (N20 / D2020) : racontée sans Internet ni IA. */
    {
      id: 'etampes', title: 'Étampes', lat: 48.4348, lon: 2.1615, radius: 3000,
      speak: 'Étampes. En 1193, le roi Philippe Auguste épouse Ingeburge de Danemark… et change d’avis dès le lendemain. Il finira par l’enfermer au château d’Étampes, pendant plus de dix ans.',
      stories: ['Étampes. C’est ici qu’est né en 1772 Étienne Geoffroy Saint-Hilaire, le naturaliste qui a accompagné de Marseille à Paris la girafe offerte au roi Charles X. Plus de 600 000 curieux sont venus la voir.', 'Étampes. En 1910, les écoles de pilotage de Farman puis de Blériot s’installent sur le plateau de Mondésir ; en 1931, la « patrouille d’Étampes » y voit le jour : c’est l’ancêtre de la Patrouille de France.'],
      text: 'Ville royale : la reine Ingeburge y fut enfermée par Philippe Auguste. Ville natale de Geoffroy Saint-Hilaire. Berceau de l’aviation militaire (Mondésir, 1910).',
      verif: 'Vérifié : mariage du 14 août 1193 et rejet le lendemain, enfermement au château d’Étampes, réconciliation en 1213 (Wikipédia, Ingeborg of Denmark) ; Geoffroy Saint-Hilaire né à Étampes le 15 avril 1772, girafe Zarafa (1827, plus de 600 000 visiteurs) ; Mondésir 1910, patrouille d’Étampes 1931.',
      sources: 'Wikipédia ; Fondation Napoléon ; Techno-Science (aéroport d’Étampes-Mondésir)',
      checked: '2026-11',
    },
    {
      id: 'mereville', title: 'Méréville', lat: 48.3197, lon: 2.0908, radius: 2500,
      speak: 'Méréville. En 1784, le banquier Jean-Joseph de Laborde, l’un des hommes les plus riches du royaume, y fait créer un parc féerique par le peintre Hubert Robert, surnommé « Robert des ruines ».',
      text: 'Domaine départemental : parc paysager de Laborde et d’Hubert Robert (fin XVIIIe).',
      verif: 'Vérifié : achat par Laborde en 1784, Hubert Robert architecte du parc à partir de 1786, surnom « Robert-les-ruines » (Wikipédia, Château de Méréville).',
      sources: 'Wikipédia (Château de Méréville)',
      checked: '2026-11',
    },
    {
      id: 'angerville', title: 'Angerville', lat: 48.3108, lon: 1.9975, radius: 2000,
      speak: 'Angerville. En 1933, l’armée de l’air aménage ici un terrain d’aviation annexe de la base d’Étampes : la Beauce, toute plate, était un paradis pour les pilotes.',
      text: 'Dernière commune de l’Essonne sur la N20. Terrain d’aviation annexe d’Étampes en 1933.',
      verif: 'Vérifié : terrains annexes de Gaudreville et d’Angerville en 1933 (aéroport d’Étampes-Mondésir). « Paradis pour les pilotes » : formule, pas une citation.',
      sources: 'Techno-Science (aéroport d’Étampes-Mondésir)',
      checked: '2026-11',
    },
    {
      id: 'toury', title: 'Toury', lat: 48.1947, lon: 1.9364, radius: 2500,
      speak: 'Toury. Le 31 octobre 1908, Louis Blériot décolle d’ici pour un aller-retour jusqu’à Artenay : 28 kilomètres, l’un des tout premiers vols de ville à ville… battu d’un seul jour par Henri Farman.',
      stories: ['Toury. Pendant 146 ans, de 1874 à 2020, la sucrerie de Toury a transformé la betterave de la Beauce ; à sa fermeture, elle employait encore 128 personnes.', 'Dans les années 1790, la Beauce tremble devant les « chauffeurs » d’Orgères, à moins de 20 km d’ici : des brigands qui brûlaient les pieds des fermiers pour leur faire avouer où était leur argent. Une vingtaine finissent guillotinés à Chartres en 1800… mais leur chef, le Beau-François, s’évade et n’est jamais retrouvé.'],
      text: 'Vol de Blériot Toury – Artenay (31 octobre 1908). Sucrerie de 1874 à 2020.',
      verif: 'Vérifié : vol du 31 octobre 1908, 28 km, Farman la veille (Wikipédia, Toury) ; sucrerie fondée en 1874, fermée en septembre 2020, 128 salariés (Pleinchamp) ; chauffeurs d’Orgères (procès de Chartres en 1800).',
      sources: 'Wikipédia (Toury) ; Pleinchamp ; Villamblain, un village beauceron',
      checked: '2026-11',
    },
    {
      id: 'artenay', title: 'Artenay', lat: 48.082, lon: 1.881, radius: 2500,
      speak: 'Artenay. Le 10 octobre 1870, les Bavarois du général von der Tann battent ici l’armée française ; dès le lendemain, Orléans tombe.',
      stories: ['Artenay. C’est jusqu’ici que Louis Blériot a volé depuis Toury le 31 octobre 1908, avant de faire demi-tour : un aller-retour de 28 kilomètres, un exploit pour l’époque.'],
      text: 'Bataille d’Artenay (10 octobre 1870). Étape du vol de Blériot en 1908.',
      verif: 'Vérifié : bataille du 10 octobre 1870, chute d’Orléans le 11 (Wikipédia, Battle of Artenay) ; vol Toury – Artenay (Wikipédia, Toury). Coordonnées approximatives (centre du bourg).',
      sources: 'Wikipédia (Battle of Artenay, Toury)',
      checked: '2026-11',
    },
  ];

  /** 9.5 : texte lu à voix haute = la fiche sans son paragraphe « Vérification » (affiché seulement). */
  /* 10.0 : chaque fiche peut avoir plusieurs anecdotes (speak puis stories[]) ; à chaque passage (après 2 jours), la suivante. */
  const storiesOf = (p) => [p.speak || String(p.text || '').split(/\n\n/)[0]].concat(p.stories || []).filter(Boolean);
  // 11.3 : l'anecdote suivante QUI N'A PAS ÉTÉ RACONTÉE depuis 7 jours ; s'il n'y en a plus, silence (jamais de redite)
  const spokenOf = (p) => {
    const L = storiesOf(p), n = store.get('patrimoine.n', {})[p.id] || 0;
    for (let i = 0; i < L.length; i += 1) { const t = String(L[(n + i) % L.length] || ''); if (t && !(RF.storyTold && RF.storyTold(t))) return t; }
    return '';
  };
  RF.patrimoineStory = (id) => { const p = PLACES.find((x) => x.id === id); return p ? spokenOf(p) || null : null; };
  RF.patrimoineAdvance = (id) => { const n = store.get('patrimoine.n', {}); n[id] = (n[id] || 0) + 1; store.set('patrimoine.n', n); };
  const COORDS_KEY = 'patrimoine.coords';
  async function locate() {
    const saved = store.get(COORDS_KEY, {});
    for (const p of PLACES) {
      if (p.refine && !saved[p.id]) {
        try {
          const j = await Sources.jfetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(p.refine)}&lat=${p.lat}&lon=${p.lon}&limit=1&lang=fr`, {}, 10000);
          const c = ((j.features || [])[0] || {}).geometry;
          if (c && G.haversine(c.coordinates[1], c.coordinates[0], p.lat, p.lon) < 2000) { p.lat = c.coordinates[1]; p.lon = c.coordinates[0]; saved[p.id] = [p.lat, p.lon]; store.set(COORDS_KEY, saved); }
        } catch (e) { /* on garde la position du hameau */ }
        continue;
      }
      if (p.refine && saved[p.id]) { p.lat = saved[p.id][0]; p.lon = saved[p.id][1]; continue; }
      if (p.lat != null) continue;
      if (saved[p.id]) { p.lat = saved[p.id][0]; p.lon = saved[p.id][1]; continue; }
      try {
        const j = await Sources.jfetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(p.query)}&lat=48.195&lon=1.86&limit=1&lang=fr`, {}, 10000);
        const c = ((j.features || [])[0] || {}).geometry;
        if (c && G.haversine(c.coordinates[1], c.coordinates[0], 48.195, 1.86) < 15000) {
          p.lat = c.coordinates[1]; p.lon = c.coordinates[0]; saved[p.id] = [p.lat, p.lon]; store.set(COORDS_KEY, saved);
        }
      } catch (e) { /* hors ligne : nouvel essai au prochain lancement */ }
    }
    render();
  }

  function render() {
    if (!RF.mapReady) return;
    if (RF.renderDiscovery) { RF.renderDiscovery(); return; }        // 7.0 : fiches locales + lieux du trajet
    MapView.setHeritage(settings.heritage !== false ? PLACES.filter((p) => p.lat != null) : []);
  }

  RF.showHeritage = async function (id) {
    const p = PLACES.find((x) => x.id === id); if (!p) return;
    const r = await dialog({ title: '🏛️ ' + p.title, html: `<p style="line-height:1.5;white-space:pre-line">${esc(p.text)}</p><p class="note">${esc(p.verif || '')}<br>Sources : ${esc(p.sources)}</p>`, buttons: [{ label: 'Fermer', value: false }, { label: '🔊 Écouter', value: true, kind: 'primary' }] });
    if (r) { Speech.unlock(); (RF.narrate || Speech.speak.bind(Speech))(spokenOf(p), { interrupt: true }); }
  };

  /** Fiche locale proche (≤ 1,5 km), pas encore racontée aujourd'hui. */
  RF.localHeritage = function (pos) {
    if (settings.heritage === false || !pos) return null;
    const day = new Date().toISOString().slice(0, 10), told = store.get('patrimoine.told', {});
    const c = PLACES.filter((p) => p.lat != null && told[p.id] !== day && G.haversine(pos.lat, pos.lon, p.lat, p.lon) < 1500 && spokenOf(p))
      .sort((a, b) => G.haversine(pos.lat, pos.lon, a.lat, a.lon) - G.haversine(pos.lat, pos.lon, b.lat, b.lon))[0];
    if (!c) return null;
    told[c.id] = day; store.set('patrimoine.told', told);
    return { title: c.title, text: spokenOf(c), pid: 'local:' + c.id, lat: c.lat, lon: c.lon, plat: c.lat, plon: c.lon, radius: c.radius || 0 };
  };

  /** Approche d'un lieu (rayon propre à la fiche, 800 m par défaut) : la fiche est lue par l'audioguide, une fois par jour. */
  RF.heritageTick = function (me) {
    if (RF.discoveryActive && RF.discoveryActive()) return;        // 7.0 : geofencing et file d'attente dans discovery.js
    if (settings.heritage === false || !me || (me.speed || 0) * 3.6 < 5 && S.mode !== 'nav') return;
    const told = store.get('patrimoine.told', {}), recent = (v) => (typeof v === 'number' ? Date.now() - v < 2 * 86400e3 : v === new Date().toISOString().slice(0, 10));
    const p = PLACES.find((x) => x.lat != null && !recent(told[x.id]) && G.haversine(me.lat, me.lon, x.lat, x.lon) < (x.radius || 800) && spokenOf(x));
    if (!p) return;
    const bn = document.getElementById('alertbanner');
    if (bn && !bn.classList.contains('hidden')) return;               // une alerte est affichée : on attend
    told[p.id] = Date.now(); store.set('patrimoine.told', told);          // 8.6 : pas deux fois en 7 jours
    RF.banner(`<span style="font-size:22px">🏛️</span><span><b>${esc(p.title)}</b> — ${esc(spokenOf(p).length > 200 ? spokenOf(p).slice(0, 197) + '…' : spokenOf(p))}</span>`, false, Math.min(30000, 6000 + spokenOf(p).length * 45));
    (RF.narrate || Speech.speak.bind(Speech))(spokenOf(p), { interrupt: false, story: true, key: 'local:' + p.id + '#' + (store.get('patrimoine.n', {})[p.id] || 0), at: { lat: p.lat, lon: p.lon, radius: p.radius || 800 } });
    RF.patrimoineAdvance(p.id);
    RF.log('patrimoine', p.title);
  };

  // 10.1 : base locale régionale (patrimoine-db.js) ajoutée aux fiches
  (window.RF_HERITAGE_DB || []).forEach((x) => { if (!PLACES.some((p) => p.id === x.id)) PLACES.push(x); });
  // 10.6 : anecdotes ajoutées aux fiches existantes (Orléans, Bourges, Janville…)
  Object.entries(window.RF_HERITAGE_EXTRA || {}).forEach(([id, list]) => { const p = PLACES.find((q) => q.id === id); if (p) p.stories = (p.stories || []).concat(list.filter((s) => !(p.stories || []).includes(s))); });
  RF.patrimoine = { PLACES, render, locate };
  if (RF.mapReady) locate(); else setTimeout(locate, 3000);
  MapView.on && MapView.on('styleready', render);
})();

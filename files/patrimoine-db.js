/* RoadFusion Pulse 10.1 — base locale d'anecdotes vérifiées (racontées sans Internet ni IA).
 * Sud de l'Île-de-France, Eure-et-Loir, Loiret, Centre jusqu'à Bourges, canton de Neuchâtel.
 * Règles : très court (1 à 2 phrases), une anecdote ; chaque fait vérifié (champ verif + sources, affichés, jamais lus).
 * Coordonnées : centre de la commune (approximatives sauf mention), rayon de déclenchement en mètres.
 * Pour ajouter un lieu : { id, title, lat, lon, radius, speak, stories?, text, verif, sources, checked }.
 */
(function (root) {
  'use strict';
  const C = '2026-11';
  root.RF_HERITAGE_DB = [
    /* ---------- Île-de-France (sud) ---------- */
    {
      id: 'fontainebleau', title: 'Fontainebleau', lat: 48.4047, lon: 2.7016, radius: 3500,
      speak: 'Fontainebleau. Le 10 novembre 1657, dans la galerie des Cerfs du château, l’ex-reine Christine de Suède fait exécuter à l’épée son favori Monaldeschi, qu’elle accusait de l’avoir trahie.',
      text: 'Affaire Monaldeschi (10 novembre 1657), galerie des Cerfs du château.',
      verif: 'Vérifié : date, lieu, ordre de Christine de Suède, motif invoqué (trahison) — Hérodote.', sources: 'Hérodote (10 novembre 1657)', checked: C,
    },
    {
      id: 'milly', title: 'Milly-la-Forêt', lat: 48.4044, lon: 2.4697, radius: 2500,
      speak: 'Milly-la-Forêt. Jean Cocteau y a acheté une maison en 1947 ; il repose dans la petite chapelle Saint-Blaise-des-Simples, qu’il avait lui-même décorée.',
      text: 'Maison de Jean Cocteau (1947) ; sa tombe dans la chapelle Saint-Blaise-des-Simples, décorée par lui.',
      verif: 'Vérifié : achat en 1947, mort le 11 octobre 1963, inhumation dans la chapelle qu’il avait décorée (Wikipédia, Jean Cocteau House).', sources: 'Wikipédia (Jean Cocteau House)', checked: C,
    },
    {
      id: 'arpajon', title: 'Arpajon', lat: 48.5903, lon: 2.2478, radius: 2500,
      speak: 'Arpajon, capitale du haricot ! Le chevrier est né d’une erreur heureuse : en 1872, un horticulteur de Brétigny, craignant le gel, rentre ses haricots trop tôt… et ils sèchent en restant verts.',
      text: 'Foire aux haricots chaque septembre depuis 1922 ; le haricot chevrier (Gabriel Chevrier, 1872).',
      verif: 'Vérifié : foire créée en 1922, haricot chevrier découvert en 1872 par Gabriel Chevrier à Brétigny-sur-Orge (Festivals en France).', sources: 'Festivals en France (Foire aux haricots d’Arpajon)', checked: C,
    },
    {
      id: 'rambouillet', title: 'Rambouillet', lat: 48.6444, lon: 1.8292, radius: 3000,
      speak: 'Rambouillet. En 1786, Louis XVI fait venir d’Espagne 366 moutons mérinos pour sa ferme expérimentale : c’est l’origine de la célèbre race de Rambouillet et de l’actuelle Bergerie nationale.',
      text: 'Bergerie royale (1786), aujourd’hui Bergerie nationale ; race mérinos de Rambouillet.',
      verif: 'Vérifié : 1786, 318 brebis, 41 béliers et 7 moutons, Bergerie royale devenue Bergerie nationale (Wikipédia, Rambouillet sheep).', sources: 'Wikipédia (Rambouillet sheep)', checked: C,
    },
    /* ---------- Eure-et-Loir ---------- */
    {
      id: 'chartres', title: 'Chartres', lat: 48.4469, lon: 1.4892, radius: 3500,
      speak: 'Chartres. Dans la nef de la cathédrale, un labyrinthe de pierre du XIIIe siècle de treize mètres de large : plus de 260 mètres de chemin pour arriver au centre… souvent caché sous les chaises.',
      stories: ['Chartres. En 1800, c’est ici que sont jugés les « chauffeurs » d’Orgères, la bande qui terrorisait la Beauce : une vingtaine sont guillotinés en ville, mais leur chef, le Beau-François, s’évade.'],
      text: 'Labyrinthe de la cathédrale (début XIIIe, ≈ 13 m, ≈ 261 m de chemin). Procès des chauffeurs d’Orgères (1800).',
      verif: 'Vérifié : labyrinthe du début du XIIIe siècle, ≈ 13 m, « plus de 261 m » (les sources diffèrent), chaises (Discover Chartres) ; procès de 1800 (Villamblain). ',
      sources: 'Discover Chartres ; Villamblain, un village beauceron', checked: C,
    },
    {
      id: 'chateaudun', title: 'Châteaudun', lat: 48.0708, lon: 1.3383, radius: 3000,
      speak: 'Châteaudun. Le 18 octobre 1870, 1 200 francs-tireurs, gardes nationaux et pompiers tiennent tête à l’armée prussienne ; la ville est incendiée la nuit suivante. Elle porte depuis la Légion d’honneur dans ses armoiries.',
      text: 'Défense héroïque du 18 octobre 1870 ; Légion d’honneur dans les armoiries (décret du 3 octobre 1877).',
      verif: 'Vérifié : 1 200 défenseurs, incendie dans la nuit du 18 au 19 octobre 1870, décret du 3 octobre 1877 (Chemins de mémoire).', sources: 'Chemins de mémoire (ministère des Armées)', checked: C,
    },
    {
      id: 'illiers', title: 'Illiers-Combray', lat: 48.3011, lon: 1.2483, radius: 2500,
      speak: 'Illiers-Combray. En 1971, pour les cent ans de Marcel Proust, Illiers a ajouté à son nom celui de « Combray », le village imaginaire de son roman : la maison de tante Léonie est devenue un musée.',
      text: 'Illiers devenu Illiers-Combray en 1971 (centenaire de Proust) ; maison de tante Léonie.',
      verif: 'Vérifié : changement de nom en 1971 pour le centenaire de Proust, maison de « tante Léonie » devenue musée (Wikipédia, Illiers-Combray).', sources: 'Wikipédia (Illiers-Combray)', checked: C,
    },
    /* ---------- Loiret ---------- */
    {
      id: 'orleans', title: 'Orléans', lat: 47.9025, lon: 1.909, radius: 4000,
      speak: 'Orléans. Libérée par Jeanne d’Arc le 8 mai 1429, la ville la fête chaque année depuis 1431, sans interruption : près de six siècles de fêtes johanniques.',
      stories: ['Orléans. En octobre 1870, au lendemain de leur victoire d’Artenay, les Bavarois du général von der Tann prennent la ville en une journée.'],
      text: 'Fêtes de Jeanne d’Arc célébrées sans interruption depuis 1431 (inventaire du patrimoine immatériel depuis 2018).',
      verif: 'Vérifié : libération du 8 mai 1429, fêtes « sans interruption depuis 1431 », inventaire en mars 2018 (Festivals en France) ; prise d’Orléans le 11 octobre 1870 (Wikipédia, Battle of Artenay).', sources: 'Festivals en France ; Wikipédia (Battle of Artenay)', checked: C,
    },
    {
      id: 'meung', title: 'Meung-sur-Loire', lat: 47.8275, lon: 1.6969, radius: 2000,
      speak: 'Meung-sur-Loire. En 1461, le poète-voyou François Villon, déjà coupable d’un meurtre et d’un cambriolage, croupit ici en prison… jusqu’à ce que le roi Louis XI, de passage, le libère.',
      text: 'Emprisonnement de François Villon (1461), libéré au passage de Louis XI.',
      verif: 'Vérifié : meurtre du prêtre Sermoise (1455), cambriolage du collège de Navarre (Noël 1456), prison de Meung sur ordre de l’évêque Thibault d’Aussigny (1461), libération au passage de Louis XI (Sorbonne, CCFS).', sources: 'CCFS-Sorbonne (François Villon)', checked: C,
    },
    {
      id: 'montargis', title: 'Montargis', lat: 47.9975, lon: 2.7333, radius: 3000,
      speak: 'Montargis, capitale de la praline : au XVIIe siècle, le cuisinier du duc de Plessis-Praslin enrobe des amandes de sucre grillé ; le nom du duc est resté collé à la friandise.',
      text: 'Berceau de la praline (cuisinier du duc de Plessis-Praslin, XVIIe siècle) ; maison Mazet.',
      verif: 'Vérifié : invention par le cuisinier du duc de Plessis-Praslin, boutique à Montargis au XVIIe siècle. Le nom du cuisinier diffère selon les sources (Jaluzot ou Lassagne) : non cité.', sources: 'Anecdotrip ; France Today', checked: C,
    },
    {
      id: 'pithiviers', title: 'Pithiviers', lat: 48.1719, lon: 2.2519, radius: 2500,
      speak: 'Pithiviers, la ville du gâteau du même nom : ce n’est qu’au XVIIIe siècle qu’un pâtissier a eu l’idée de glisser la crème d’amande entre deux pâtes feuilletées.',
      text: 'Le pithiviers (feuilleté à la crème d’amande, XVIIIe siècle) ; amandiers replantés depuis 2021.',
      verif: 'Vérifié : crème d’amande entre deux feuilletages au XVIIIe siècle (Gérard Bobet, Gault&Millau) ; plantation d’amandiers lancée en 2021.', sources: 'Gault&Millau (Le pithiviers, son histoire)', checked: C,
    },
    {
      id: 'gien', title: 'Gien', lat: 47.6886, lon: 2.6208, radius: 2500,
      speak: 'Gien. La célèbre faïencerie a été fondée en 1821 par un Anglais, Thomas Edme Hulm, qui voulait fabriquer ici la vaisselle « à l’anglaise ».',
      text: 'Faïencerie de Gien, fondée en 1821 par Thomas Edme Hulm.',
      verif: 'Vérifié : fondation en 1821 par Thomas Edme Hulm (Wikipédia, Faïencerie de Gien). « À l’anglaise » : formule.', sources: 'Wikipédia (Faïencerie de Gien)', checked: C,
    },
    {
      id: 'briare', title: 'Briare', lat: 47.6311, lon: 2.7361, radius: 2500,
      speak: 'Briare. Son pont-canal fait passer les bateaux au-dessus de la Loire sur 662 mètres : de 1896 à 2003, c’était le plus long du monde. Les piles sont signées de l’entreprise de Gustave Eiffel.',
      text: 'Pont-canal (662 m, inauguré le 16 septembre 1896), le plus long du monde jusqu’en 2003.',
      verif: 'Vérifié : 662 m, inauguration du 16 septembre 1896, record jusqu’en 2003 (Magdebourg), culées et piles par la société Eiffel (Wikipédia, Briare aqueduct).', sources: 'Wikipédia (Briare aqueduct)', checked: C,
    },
    /* ---------- Loir-et-Cher, Cher ---------- */
    {
      id: 'blois', title: 'Blois', lat: 47.5861, lon: 1.3359, radius: 3000,
      speak: 'Blois. Le 23 décembre 1588, au château, le duc de Guise est poignardé par les gardes du roi Henri III, les « Quarante-Cinq », à la porte de la chambre royale ; il s’effondre au pied du lit du roi.',
      text: 'Assassinat du duc de Guise (23 décembre 1588) au château de Blois.',
      verif: 'Vérifié : date, lieu, les Quarante-Cinq, chute au pied du lit du roi (Wikipédia, Assassination of Henri I, Duke of Guise).', sources: 'Wikipédia', checked: C,
    },
    {
      id: 'lamotte', title: 'Lamotte-Beuvron', lat: 47.6017, lon: 2.0272, radius: 2000,
      speak: 'Lamotte-Beuvron. Selon la légende, vers 1880, Stéphanie Tatin, débordée, oublie ses pommes dans le beurre et le sucre… et pose la pâte par-dessus. La tarte Tatin était née, à l’hôtel des sœurs Tatin.',
      text: 'Hôtel Tatin, berceau légendaire de la tarte Tatin (années 1880).',
      verif: 'Vérifié : hôtel Tatin, Stéphanie et Caroline Tatin, légende des années 1880 (Wikipédia, Tarte Tatin) — présentée comme une légende ; les tartes renversées existaient avant.', sources: 'Wikipédia (Tarte Tatin)', checked: C,
    },
    {
      id: 'aubigny', title: 'Aubigny-sur-Nère', lat: 47.4894, lon: 2.44, radius: 2000,
      speak: 'Aubigny-sur-Nère, la « cité des Stuarts » : un seigneur écossais venu combattre pour Charles VII en 1419 a reçu ces terres, et sa famille y est restée 400 ans. Elle fête encore l’Écosse chaque 14 juillet.',
      text: 'Cité des Stuarts (John Stewart of Darnley, 1419) ; fête franco-écossaise chaque 14 juillet.',
      verif: 'Vérifié : arrivée de John Stewart of Darnley en 1419, seigneurie d’Aubigny, 400 ans de présence, fête annuelle le 14 juillet (Wikipédia, Aubigny-sur-Nère).', sources: 'Wikipédia (Aubigny-sur-Nère)', checked: C,
    },
    {
      id: 'vierzon', title: 'Vierzon', lat: 47.2219, lon: 2.0686, radius: 3000,
      speak: 'Vierzon. Jacques Brel l’a rendue célèbre en 1968 en la citant dans sa chanson « Vesoul ».',
      text: 'Ville citée par Jacques Brel dans « Vesoul » (1968).',
      verif: 'Vérifié : « Vesoul » (1968) cite Vierzon (paroles).', sources: 'Wikipédia (Vesoul, chanson) ; paroles.net', checked: C,
    },
    {
      id: 'bourges', title: 'Bourges', lat: 47.0844, lon: 2.3964, radius: 4000,
      speak: 'Bourges. Le richissime marchand Jacques Cœur s’y fait bâtir un palais de 1443 à 1453… mais il est arrêté dès 1451, et meurt en exil sans jamais vraiment en profiter.',
      text: 'Palais Jacques-Cœur (1443-1453) ; Jacques Cœur arrêté en 1451, mort en exil en 1456.',
      verif: 'Vérifié : terrain acheté en 1443, travaux achevés en 1453, arrestation en 1451, mort en exil en 1456 (Wikipédia, Palais Jacques Cœur).',
      sources: 'Wikipédia (Palais Jacques Cœur)', checked: C,
    },
    /* ---------- Suisse : canton de Neuchâtel ---------- */
    {
      id: 'neuchatel', title: 'Neuchâtel', lat: 46.99, lon: 6.9306, radius: 4000,
      speak: 'Neuchâtel. Curiosité : de 1707 à 1848, ce coin de Suisse avait pour prince… le roi de Prusse. Il n’a renoncé officiellement à ses droits qu’en 1857.',
      stories: ['Neuchâtel. En 1806, Napoléon offre la principauté à son maréchal Berthier, devenu prince de Neuchâtel… qui n’y a jamais mis les pieds.'],
      text: 'Principauté prussienne (1707-1848), république le 1er mars 1848, renonciation de la Prusse en 1857 ; Berthier prince de Neuchâtel (1806-1814).',
      verif: 'Vérifié : 3 novembre 1707, 1er mars 1848, traité de Paris du 26 mai 1857, Berthier prince de 1806 à 1814 sans jamais venir (Wikipédia, Principality of Neuchâtel).', sources: 'Wikipédia (Principality of Neuchâtel)', checked: C,
    },
    {
      id: 'couvet', title: 'Val-de-Travers (Couvet)', lat: 46.9253, lon: 6.6333, radius: 4000,
      speak: 'Val-de-Travers, berceau de l’absinthe ! Interdite en Suisse de 1910 à 2005, elle a continué d’y couler en douce : on a compté plus de cent distilleries clandestines dans la vallée.',
      stories: ['Couvet. C’est ici qu’en 1797 Daniel-Henri Dubied et son gendre Henri-Louis Pernod fondent une distillerie d’absinthe ; le nom de Pernod a fait le tour du monde.'],
      text: 'Berceau de l’absinthe (Couvet, 1797) ; interdite en Suisse de 1910 à 2005.',
      verif: 'Vérifié : distillerie de 1797 (Dubied, Pernod), vote de 1908, interdiction effective en 1910, levée en 2005, plus de cent distilleries clandestines (Swissinfo).', sources: 'Swissinfo (Absinthe: the return of the green fairy)', checked: C,
    },
    {
      id: 'motiers', title: 'Môtiers', lat: 46.9111, lon: 6.6111, radius: 1500,
      speak: 'Môtiers. Chassé de France, Jean-Jacques Rousseau s’y réfugie plus de trois ans… jusqu’à ce que sa maison soit lapidée en 1765 ; il s’enfuit sur l’île Saint-Pierre.',
      text: 'Exil de Rousseau à Môtiers (1762-1765), lapidation de sa maison et fuite.',
      verif: 'Vérifié : exil de plus de trois ans, lapidation et fuite à l’île de Saint-Pierre en 1765 (R. Trousson, notice Rousseau online).', sources: 'Rousseau online (notice Eigeldinger) ; Société J.-J. Rousseau', checked: C,
    },
    {
      id: 'chauxdefonds', title: 'La Chaux-de-Fonds', lat: 47.1, lon: 6.8333, radius: 3500,
      speak: 'La Chaux-de-Fonds. Louis Chevrolet y est né le jour de Noël 1878 : il a donné son nom à la marque de voitures américaine… puis vendu ses parts, et n’a jamais fait fortune.',
      stories: ['La Chaux-de-Fonds. Karl Marx l’appelait une « ville-manufacture » : rebâtie en damier après de grands incendies, entièrement tournée vers l’horlogerie, elle est classée à l’UNESCO avec Le Locle.'],
      text: 'Ville natale de Louis Chevrolet (25 décembre 1878) ; urbanisme horloger classé à l’UNESCO avec Le Locle.',
      verif: 'Vérifié : naissance de Chevrolet le 25 décembre 1878, Chevrolet Motor Car Company (1911), parts vendues, pas de fortune (Swissinfo) ; « ville-manufacture » de Marx, plan après trois grands incendies (UNESCO).',
      sources: 'Swissinfo ; UNESCO (La Chaux-de-Fonds / Le Locle)', checked: C,
    },
  ];
  if (typeof module !== 'undefined' && module.exports) module.exports = root.RF_HERITAGE_DB;
})(typeof window !== 'undefined' ? window : globalThis);

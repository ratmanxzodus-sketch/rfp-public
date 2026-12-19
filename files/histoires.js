/* RoadFusion Pulse 10.6 — Orléans, Bourges, Cœur de Beauce + « histoires du monde » racontées au hasard en roulant.
 *  • Nouveaux lieux (anecdotes d'une phrase à l'approche) et anecdotes ajoutées aux fiches existantes (Orléans, Bourges, Janville…).
 *  • Chronologies lisibles : Réglages › Copilote › « 📜 Histoires » (Paris, Orléans, Bourges, Beauce, et le monde).
 *  • Histoires du monde : Neuchâtel, Bénin, Gabon, Japon, Chicago, Matsue (Shimane). Où que l'on soit, une anecdote au hasard
 *    toutes les ~10 min en roulant, jamais pendant une manœuvre ni par-dessus un autre récit ; une même histoire ne revient
 *    pas avant 2 jours ; jamais deux fois de suite le même pays.
 * Vérification : faits historiques établis ; faits 2023-2026 revérifiés en ligne en novembre 2026. Légendes et chiffres
 * discutés signalés comme tels. Les sources ne sont jamais lues à voix haute.
 */
(function (root) {
  'use strict';
  const C = '2026-11';
  const P = (id, title, lat, lon, radius, speak, stories, text, verif, sources) => ({ id, title, lat, lon, radius, speak, stories, text, verif, sources: sources || 'Wikipédia ; sites des villes', checked: C });

  /* ====================== 1. Lieux régionaux ====================== */
  const PLACES = [
    // --- Orléans ---
    P('orleans-cathedrale', 'Cathédrale Sainte-Croix (Orléans)', 47.9016, 1.9098, 300,
      'La cathédrale d’Orléans a été dynamitée par les protestants en 1568 ; c’est Henri IV, ancien protestant, qui a lancé sa reconstruction en 1601. Elle n’a été finie qu’en 1829.',
      ['La cathédrale d’Orléans. Ses vitraux racontent toute la vie de Jeanne d’Arc, de Domrémy au bûcher de Rouen.'],
      'Cathédrale gothique reconstruite de 1601 à 1829.', 'Vérifié : destruction de 1568 ; première pierre posée par Henri IV en 1601 ; achèvement en 1829 ; vitraux de Jeanne d’Arc (fin XIXe).'),
    P('orleans-groslot', 'Hôtel Groslot (Orléans)', 47.9026, 1.9080, 160,
      'L’hôtel Groslot. Le jeune roi François II, premier mari de Marie Stuart, y est mort en 1560, à seize ans, d’une infection à l’oreille.',
      ['L’hôtel Groslot. Il a servi d’hôtel de ville pendant près de deux siècles ; on y célèbre encore les mariages.'],
      'Hôtel Renaissance (vers 1550), ancien hôtel de ville.', 'Vérifié : mort de François II le 5 décembre 1560 (otite compliquée, selon les récits médicaux de l’époque) ; mairie de 1790 à 1982.'),
    P('orleans-martroi', 'Place du Martroi (Orléans)', 47.9028, 1.9044, 220,
      'Place du Martroi. La statue de Jeanne d’Arc à cheval, de 1855, porte sur son socle toute l’histoire de la Pucelle en bas-reliefs.',
      ['Orléans. En mai 1969, une folle rumeur accuse des commerçants juifs de faire disparaître des clientes dans leurs cabines d’essayage. Tout est faux ; le sociologue Edgar Morin en a tiré un livre célèbre, La Rumeur d’Orléans.'],
      'Statue de Denis Foyatier (1855).', 'Vérifié : statue de Foyatier (1855) ; rumeur d’Orléans (mai 1969), étude d’Edgar Morin (1969).'),
    P('orleans-loire', 'Pont George-V et la Loire (Orléans)', 47.8975, 1.9046, 350,
      'Orléans. Le 7 mai 1429, Jeanne d’Arc, blessée d’une flèche à l’épaule, revient à l’assaut du fort des Tourelles, au bout du pont ; le lendemain, les Anglais lèvent le siège.',
      ['Orléans. Le vinaigre d’Orléans est né sur la Loire : le vin qui tournait pendant le transport en bateau était transformé ici en vinaigre.',
        'Orléans. La Nouvelle-Orléans, aux États-Unis, porte le nom du duc d’Orléans, régent de France, en 1718.'],
      'Pont royal (1751-1760), renommé George-V.', 'Vérifié : blessure de Jeanne et prise des Tourelles (7 mai 1429) ; tradition vinaigrière (maison Martin-Pouret, 1797) ; fondation de La Nouvelle-Orléans (1718).'),
    P('orleans-jeanne', 'Maison de Jeanne d’Arc (Orléans)', 47.9017, 1.9013, 160,
      'La maison de Jeanne d’Arc. Jeanne a logé ici chez le trésorier du duc pendant le siège ; détruite par les bombardements de 1940, la maison a été reconstruite dans les années 1960.',
      ['Orléans. Charles Péguy, qui a tant écrit sur Jeanne d’Arc, est né à Orléans en 1873.'],
      'Maison de Jacques Boucher, reconstruite.', 'Vérifié : séjour chez Jacques Boucher ; destruction en juin 1940 ; reconstruction (1961-1965) ; naissance de Péguy à Orléans.'),
    P('aerotrain', 'Voie de l’Aérotrain (Saran – Ruan)', 48.0283, 1.8725, 3500,
      'Ce long rail de béton sur pilotis, au bord de la route, c’est la voie de l’Aérotrain de Jean Bertin : un train sur coussin d’air qui a dépassé les 400 km/h en 1974, avant d’être abandonné au profit du TGV.',
      ['L’Aérotrain. Sa voie d’essai fait 18 kilomètres entre Saran et Ruan ; plus de cinquante ans après, elle n’a jamais été démolie.'],
      'Voie d’essai de l’Aérotrain (1969), record en 1974.', 'Vérifié : voie de 18 km Saran-Ruan (1969) ; record de 1974 (plus de 400 km/h ; 417 ou 430 km/h selon les sources) ; abandon en 1977.'),
    P('patay', 'Patay', 48.0483, 1.6956, 2000,
      'Patay. Le 18 juin 1429, un cerf surgit des bois et les Anglais cachés crient en le voyant : ils trahissent leur position, et l’armée de Jeanne d’Arc les écrase.',
      ['Patay. Lors de cette bataille, le célèbre capitaine anglais Talbot est fait prisonnier.'],
      'Bataille de Patay (18 juin 1429).', 'Vérifié : épisode du cerf (chroniques de Jean de Wavrin et de Monstrelet) ; capture de Talbot.'),
    // --- Bourges ---
    P('bourges-cathedrale', 'Cathédrale Saint-Étienne (Bourges)', 47.0822, 2.3995, 350,
      'La cathédrale de Bourges n’a pas de transept : on la voit d’un seul tenant, comme un immense vaisseau. Elle est classée à l’Unesco depuis 1992.',
      ['La cathédrale de Bourges. Sa tour nord s’est effondrée le 31 décembre 1506 ; on l’a rebâtie en partie grâce aux dons des fidèles autorisés à manger du beurre pendant le carême : on l’appelle la tour de Beurre.',
        'La cathédrale de Bourges. Son horloge astronomique date de 1424 ; elle a été remise en marche en 1994.',
        'Bourges. Dans la crypte de la cathédrale repose le duc Jean de Berry, celui qui a commandé le plus célèbre manuscrit du Moyen Âge, les Très Riches Heures.'],
      'Cathédrale commencée vers 1195. Unesco (1992).', 'Vérifié : plan sans transept ; Unesco 1992 ; effondrement de 1506 et « tour de Beurre » (indulgences) ; horloge de Jean Fusoris (1424) ; gisant de Jean de Berry dans la crypte.'),
    P('bourges-jacquescoeur', 'Palais Jacques-Cœur (Bourges)', 47.0832, 2.3946, 200,
      'Le palais Jacques-Cœur. Sa devise est sculptée partout, avec des cœurs et des coquilles : « À vaillans cuers riens impossible », à cœur vaillant, rien d’impossible.',
      ['Bourges. Jacques Cœur, le plus riche marchand de France, a été accusé d’avoir empoisonné Agnès Sorel, la favorite du roi. Il s’est évadé de prison et il est mort en exil en 1456.'],
      'Palais (1443-1453).', 'Vérifié : devise ; accusation d’empoisonnement d’Agnès Sorel (abandonnée, condamné pour d’autres motifs) ; évasion ; mort à Chios en 1456.'),
    P('bourges-marais', 'Marais de Bourges', 47.0920, 2.4040, 600,
      'Les marais de Bourges. Des jardins potagers sur l’eau, cultivés depuis le Moyen Âge, qu’on rejoint encore en barque par des canaux.',
      ['Bourges. Depuis 1977, le Printemps de Bourges fait venir chaque année les grands noms de la chanson.',
        'Bourges sera Capitale européenne de la culture en 2028.'],
      'Marais (environ 135 hectares).', 'Vérifié : jardins maraîchers et barques ; Printemps de Bourges (1977) ; Capitale européenne de la culture 2028 (désignée en décembre 2023).'),
    P('bourges-centre', 'Bourges, vieille ville', 47.0844, 2.3964, 1200,
      'Bourges. En 52 avant J.-C., César assiège la ville gauloise d’Avaricum ; selon lui, sur 40 000 habitants, 800 seulement en réchappent.',
      ['Bourges. Pendant la guerre de Cent Ans, les Anglais tiennent Paris : on surnomme Charles VII, par moquerie, le « petit roi de Bourges ».',
        'Bourges. Le roi Louis XI y est né en 1423.',
        'Bourges. Le 22 juillet 1487, un incendie ravage un tiers de la ville ; c’est pour cela qu’on y voit tant de maisons à pans de bois du début du XVIe siècle.',
        'Bourges. En 1849, Barbès et Blanqui, chefs révolutionnaires de 1848, y sont jugés par une Haute Cour de justice.'],
      'Avaricum, capitale des Bituriges ; capitale de Charles VII.', 'Vérifié : chiffres de César (Guerre des Gaules, VII, 28 — source antique, sans doute exagérée) ; « roi de Bourges » ; naissance de Louis XI ; incendie de la Madeleine (1487) ; procès de Bourges (1849).'),
    // --- Cœur de Beauce (28) ---
    P('voves', 'Voves', 48.2706, 1.6267, 2000,
      'Voves. Sous l’Occupation, un camp y enfermait des résistants et des communistes ; dans la nuit du 5 au 6 mai 1944, 42 prisonniers s’évadent par un tunnel creusé avec des outils de fortune.',
      ['Voves. Le bourg est au cœur de la communauté de communes Cœur de Beauce, l’un des greniers à blé de la France.'],
      'Camp de Voves (1942-1944).', 'Vérifié : camp de Voves ; évasion de 42 internés par un tunnel (nuit du 5 au 6 mai 1944).'),
    P('loigny', 'Loigny-la-Bataille', 48.1236, 1.7353, 2000,
      'Loigny-la-Bataille. Le 2 décembre 1870, les zouaves pontificaux du colonel de Charette chargent les Prussiens sous une bannière du Sacré-Cœur ; leurs ossements reposent dans la crypte de l’église.',
      ['Loigny. Cette seule journée de décembre 1870 a fait des milliers de morts et de blessés, dans la neige et le froid de la Beauce.'],
      'Bataille de Loigny-Poupry (2 décembre 1870).', 'Vérifié : charge des zouaves de Charette sous la bannière du Sacré-Cœur ; ossuaire ; pertes de plusieurs milliers d’hommes.'),
    P('orgeres', 'Orgères-en-Beauce', 48.1467, 1.6853, 1800,
      'Orgères-en-Beauce. Les « chauffeurs » qui terrorisaient la Beauce à la fin du XVIIIe siècle avaient leur repaire dans les bois des environs ; ils tirent leur nom de leur méthode : chauffer les pieds des fermiers.',
      [],
      'Bande d’Orgères (années 1790).', 'Vérifié : bande d’Orgères, procès de Chartres (1800).'),
  ];

  /* Anecdotes ajoutées aux fiches déjà présentes (fusionnées par patrimoine.js). */
  const EXTRA = {
    orleans: ['Orléans. En 52 avant J.-C., la ville s’appelle Cenabum : les Carnutes y massacrent des marchands romains, et la nouvelle arrive le soir même chez les Arvernes, criée de champ en champ. C’est le début de la révolte de Vercingétorix.',
      'Orléans. En 451, l’évêque Aignan tient la ville face à Attila jusqu’à l’arrivée des secours romains.',
      'Orléans. En 1563, pendant les guerres de Religion, le duc de Guise est assassiné d’un coup de pistolet en assiégeant la ville.',
      'Orléans. Depuis 2012, dans le centre, le tramway roule sans fils au-dessus des rues : il est alimenté par le sol.'],
    bourges: ['Bourges. En 1438, Charles VII y signe la Pragmatique Sanction, qui limite le pouvoir du pape sur l’Église de France.'],
    janville: ['Janville-en-Beauce. La commune nouvelle est née le 1er janvier 2019 de la fusion de Janville, d’Allaines-Mervilliers et du Puiset.'],
    lepuiset: ['Le Puiset. En 1111, le roi Louis VI le Gros assiège le château de Hugues du Puiset, un seigneur pillard ; l’abbé Suger, qui était là, raconte le siège.'],
    toury: ['Toury. Ces grandes plaines ont inspiré Zola : son roman La Terre, en 1887, se passe en Beauce.'],
  };

  /* ====================== 2. Chronologies lisibles ====================== */
  const HIST = {
    orleans: { title: 'Orléans', eras: [
      { era: 'Antiquité', years: '52 av. J.-C. – Ve s.', items: [['52 av. J.-C.', 'Cenabum, ville des Carnutes : massacre de marchands romains, signal de la révolte gauloise ; César prend et brûle la ville.'], ['IIIe siècle', 'La ville prend probablement le nom d’Aurelianum, d’après l’empereur Aurélien (origine traditionnelle).'], ['451', 'L’évêque Aignan résiste à Attila jusqu’à l’arrivée d’Aetius.']] },
      { era: 'Moyen Âge', years: '511 – 1500', items: [['511', 'Premier concile d’Orléans, réuni par Clovis.'], ['1306', 'Fondation de l’université (le droit y est réputé ; Calvin y étudiera).'], ['1428-1429', 'Siège anglais ; Jeanne d’Arc entre dans la ville le 29 avril 1429, prend les Tourelles le 7 mai ; le siège est levé le 8 mai.'], ['1430-1431', 'Début des fêtes johanniques, célébrées chaque année depuis.']] },
      { era: 'Temps modernes', years: '1500 – 1789', items: [['1560', 'Mort de François II à l’hôtel Groslot.'], ['1563', 'Assassinat du duc de Guise pendant le siège de la ville protestante.'], ['1568', 'Les protestants font sauter la cathédrale ; reconstruction lancée par Henri IV en 1601.'], ['1718', 'La Nouvelle-Orléans reçoit le nom du régent, Philippe d’Orléans.'], ['XVIIIe siècle', 'Port de Loire prospère : sucre des Antilles, vinaigre, pont Royal (1760).']] },
      { era: 'Époque contemporaine', years: '1789 – 2026', items: [['1870', 'Ville prise par les Bavarois (octobre), reprise après Coulmiers (novembre), reperdue en décembre.'], ['1873', 'Naissance de Charles Péguy.'], ['Juin 1940', 'Bombardements : le centre historique est détruit en grande partie.'], ['1944', 'Libération le 16 août.'], ['1969', 'La « rumeur d’Orléans ».'], ['2000-2012', 'Deux lignes de tramway, la seconde sans fils dans le centre.']] },
    ] },
    bourges: { title: 'Bourges', eras: [
      { era: 'Antiquité', years: '– Ve s.', items: [['52 av. J.-C.', 'Siège d’Avaricum par César : selon lui, 800 survivants sur 40 000.'], ['Époque romaine', 'Capitale de la province d’Aquitaine première.']] },
      { era: 'Moyen Âge', years: 'Xe – XVe s.', items: [['Vers 1195', 'Début de la cathédrale Saint-Étienne.'], ['1360-1416', 'Jean de Berry, prince fastueux : Sainte-Chapelle (détruite au XVIIIe siècle), Très Riches Heures.'], ['1418-1437', 'Charles VII, chassé de Paris, gouverne depuis Bourges : le « roi de Bourges ».'], ['1423', 'Naissance de Louis XI.'], ['1438', 'Pragmatique Sanction de Bourges.'], ['1443-1453', 'Palais de Jacques Cœur, argentier du roi, arrêté en 1451.'], ['1463', 'Louis XI fonde l’université.'], ['1487', 'Grand incendie de la Madeleine.']] },
      { era: 'Époque moderne et contemporaine', years: '1500 – 2026', items: [['1506', 'Effondrement de la tour nord de la cathédrale.'], ['1849', 'Procès des révolutionnaires de 1848 devant la Haute Cour.'], ['XIXe-XXe siècle', 'Ville militaire et industrielle : arsenal, fonderie de canons, puis aéronautique et armement.'], ['1977', 'Premier Printemps de Bourges.'], ['1992', 'Cathédrale inscrite à l’Unesco.'], ['2028', 'Capitale européenne de la culture.']] },
    ] },
    beauce: { title: 'Beauce et Cœur de Beauce', eras: [
      { era: 'Repères', years: 'XIIe – 2026', items: [['1111', 'Siège du Puiset par Louis VI le Gros.'], ['1428-1429', 'Janville, base anglaise pour le siège d’Orléans ; après Patay (18 juin 1429), elle ferme ses portes aux Anglais.'], ['Années 1790', 'Les « chauffeurs » d’Orgères ; procès à Chartres en 1800.'], ['1870', 'Guerre franco-prussienne : Artenay, Loigny-Poupry (2 décembre).'], ['1874-2020', 'Sucrerie de Toury.'], ['1887', 'La Terre, roman de Zola, en Beauce.'], ['1908', 'Vol de Blériot Toury – Artenay et retour.'], ['1942-1944', 'Camp d’internement de Voves ; évasion de 42 internés en mai 1944.'], ['1969-1977', 'Aérotrain de Jean Bertin, voie d’essai entre Saran et Ruan.'], ['2019', 'Commune nouvelle de Janville-en-Beauce (Janville, Allaines-Mervilliers, Le Puiset).']] },
    ] },
  };

  /* ====================== 3. Histoires du monde (au hasard, où que l'on soit) ====================== */
  const WORLD = [
    { id: 'neuchatel', name: 'Neuchâtel', flag: '🇨🇭', stories: [
      'Neuchâtel. Pendant plus d’un siècle, de 1707 à 1848, ce canton suisse a eu pour prince… le roi de Prusse.',
      'Neuchâtel. En 1856, des royalistes tentent de rendre le canton à la Prusse ; la crise a failli déclencher une guerre entre la Suisse et la Prusse.',
      'Neuchâtel. Louis Chevrolet, le cofondateur des voitures Chevrolet, est né à La Chaux-de-Fonds en 1878.',
      'Neuchâtel. Le Corbusier est né à La Chaux-de-Fonds en 1887, une ville d’horlogers dessinée en damier, classée à l’Unesco avec Le Locle en 2009.',
      'Neuchâtel. L’absinthe est née au Val-de-Travers ; interdite en Suisse en 1910, elle a continué à être distillée en cachette pendant près d’un siècle, jusqu’à sa réautorisation en 2005.',
      'Neuchâtel. Les archéologues ont donné le nom d’un site du lac, La Tène, à toute une civilisation celte de l’âge du fer.',
      'Neuchâtel. En 1765, à Môtiers, des villageois lapident la maison de Jean-Jacques Rousseau ; il quitte le canton peu après.',
      'Neuchâtel. Le chocolatier Philippe Suchard ouvre sa fabrique à Serrières, aux portes de la ville, en 1826.',
      'Neuchâtel. Le génial horloger Abraham-Louis Breguet, inventeur du tourbillon, est né à Neuchâtel en 1747.',
      'Neuchâtel. Le 24 juillet 2023, une tempête d’une violence inouïe frappe La Chaux-de-Fonds : toits arrachés, des milliers d’arbres abattus, un mort.',
      'Neuchâtel. Le lac de Neuchâtel est le plus grand lac entièrement suisse.',
      'Neuchâtel. L’écrivain Friedrich Dürrenmatt y a vécu de 1952 à sa mort, en 1990 ; sa maison est devenue un musée dessiné par Mario Botta.',
    ] },
    { id: 'benin', name: 'Bénin', flag: '🇧🇯', stories: [
      'Bénin. Le royaume du Dahomey avait une armée de femmes guerrières, les Agojie, que les Européens appelaient les « Amazones ».',
      'Bénin. En 1990, une Conférence nationale met fin au régime militaire sans violence : un modèle repris ensuite par d’autres pays africains.',
      'Bénin. À Ouidah, la Porte du Non-Retour, élevée en 1995, marque la plage d’où partaient les esclaves vers les Amériques.',
      'Bénin. Le 10 janvier est la fête nationale du vodoun, religion née dans cette région.',
      'Bénin. Ganvié est un village bâti sur pilotis au milieu du lac Nokoué ; selon la tradition, ses habitants s’y réfugièrent parce que leurs ennemis n’avaient pas le droit d’entrer dans l’eau.',
      'Bénin. En 1894, le roi Béhanzin, vaincu par la France, est exilé en Martinique, puis en Algérie, où il meurt en 1906.',
      'Bénin. Le pays s’appelait Dahomey ; il prend le nom de Bénin en 1975.',
      'Bénin. En novembre 2021, la France rend au Bénin 26 trésors pillés au palais d’Abomey en 1892.',
      'Bénin. La chanteuse Angélique Kidjo, née à Ouidah, a remporté cinq Grammy Awards.',
      'Bénin. En décembre 2025, une tentative de coup d’État est déjouée en quelques heures, avec l’appui de frappes aériennes nigérianes.',
      'Bénin. En avril 2026, Romuald Wadagni, ministre des Finances, est élu président avec environ 94 % des voix, pour succéder à Patrice Talon.',
      'Bénin. Les palais royaux d’Abomey, en terre, sont inscrits au patrimoine mondial de l’Unesco depuis 1985.',
    ] },
    { id: 'gabon', name: 'Gabon', flag: '🇬🇦', stories: [
      'Gabon. Libreville, la capitale, a été fondée en 1849 par des esclaves libérés d’un navire négrier, l’Elizia : d’où son nom.',
      'Gabon. À Oklo, on a découvert en 1972 des réacteurs nucléaires naturels qui ont fonctionné tout seuls, il y a deux milliards d’années.',
      'Gabon. Le docteur Albert Schweitzer fonde son hôpital à Lambaréné en 1913 ; il reçoit le prix Nobel de la paix en 1952.',
      'Gabon. Sur les plages du parc de Loango, on a photographié des hippopotames qui nagent dans les vagues de l’océan : les « hippos surfeurs ».',
      'Gabon. La forêt couvre près de 90 % du pays ; on y a compté environ 95 000 éléphants de forêt en 2021.',
      'Gabon. Omar Bongo a gouverné le pays 41 ans, de 1967 à sa mort en 2009 ; son fils Ali lui a succédé.',
      'Gabon. Le 30 août 2023, des militaires renversent Ali Bongo, juste après une élection contestée.',
      'Gabon. En avril 2025, le général Brice Clotaire Oligui Nguema, chef de la transition, est élu président avec environ 90 % des voix.',
      'Gabon. En 2002, le pays crée d’un coup treize parcs nationaux, plus de 10 % de son territoire.',
      'Gabon. L’iboga, un arbuste sacré, est au cœur du rite bwiti.',
      'Gabon. Le chemin de fer Transgabonais, construit de 1974 à 1986, traverse la forêt sur près de 650 kilomètres.',
    ] },
    { id: 'japon', name: 'Japon', flag: '🇯🇵', stories: [
      'Japon. En 2017, une compagnie ferroviaire s’excuse publiquement : un train était parti vingt secondes en avance.',
      'Japon. Le chien Hachikō a attendu son maître, mort, à la gare de Shibuya chaque jour pendant près de dix ans.',
      'Japon. Hiroo Onoda, soldat japonais, a continué la guerre dans la jungle des Philippines jusqu’en 1974 : personne ne lui avait donné l’ordre d’arrêter.',
      'Japon. Nintendo a été fondé en 1889… pour fabriquer des cartes à jouer.',
      'Japon. L’entreprise Kongō Gumi, qui construisait des temples, a été fondée en 578 et est restée indépendante plus de 1 400 ans, jusqu’en 2006.',
      'Japon. En 2023, un nouveau comptage a révélé que le pays avait 14 125 îles, deux fois plus qu’on ne le pensait.',
      'Japon. Le premier Shinkansen roule en 1964, juste avant les Jeux de Tokyo.',
      'Japon. En 1703, les 47 rōnin vengent leur seigneur puis se donnent la mort : on fleurit encore leurs tombes à Tokyo.',
      'Japon. La dernière éruption du mont Fuji date de 1707 ; ses cendres sont tombées jusqu’à Edo, l’actuelle Tokyo.',
      'Japon. Le 1er janvier 2024, un séisme de magnitude 7,5 frappe la péninsule de Noto.',
      'Japon. En octobre 2025, Sanae Takaichi devient la première femme Première ministre du pays.',
      'Japon. L’Exposition universelle d’Osaka s’est tenue d’avril à octobre 2025, autour d’un immense anneau de bois.',
      'Japon. Les Jeux de Tokyo 2020 ont eu lieu en 2021, à cause du Covid, presque sans spectateurs.',
    ] },
    { id: 'chicago', name: 'Chicago', flag: '🇺🇸', stories: [
      'Chicago. En 1871, un incendie géant détruit le centre ; on a accusé la vache de Mme O’Leary d’avoir renversé une lanterne, mais le conseil municipal l’a officiellement innocentée en 1997.',
      'Chicago. En 1900, on a inversé le cours de la rivière, pour que les eaux usées n’aillent plus dans le lac Michigan.',
      'Chicago. Chaque année depuis 1962, pour la Saint-Patrick, la rivière est teinte en vert fluo.',
      'Chicago. Dans les années 1850 et 1860, on a surélevé la ville entière avec des vérins, immeubles compris, pour y glisser des égouts.',
      'Chicago. Al Capone, le roi de la pègre, n’est finalement tombé en 1931 que pour… fraude fiscale.',
      'Chicago. Le 14 février 1929, sept hommes d’un gang rival sont abattus dans un garage : le massacre de la Saint-Valentin.',
      'Chicago. La première grande roue a été construite pour l’Exposition universelle de 1893 par George Ferris.',
      'Chicago. Le Home Insurance Building, en 1885, est souvent considéré comme le premier gratte-ciel du monde.',
      'Chicago. En 2016, les Cubs gagnent le championnat de baseball pour la première fois depuis 108 ans.',
      'Chicago. Le 8 mai 2025, Robert Prevost, né à Chicago, devient le pape Léon XIV, premier pape américain.',
      'Chicago. Le surnom de « Windy City » viendrait moins du vent que des hommes politiques bavards : l’origine reste discutée.',
      'Chicago. Michael Jordan y a remporté six titres NBA avec les Bulls, en deux séries de trois.',
    ] },
    { id: 'matsue', name: 'Matsue (Shimane)', flag: '🇯🇵', stories: [
      'Matsue. Son château, achevé en 1611, est l’un des douze châteaux japonais d’origine ; il est devenu trésor national en 2015, après la découverte de plaquettes de bois portant sa date.',
      'Matsue. Selon une légende, une jeune fille aurait été emmurée vivante dans le château pour qu’il tienne debout.',
      'Matsue. L’écrivain Lafcadio Hearn n’y a vécu qu’un an, en 1890 et 1891, mais il y a épousé Koizumi Setsu et il est devenu japonais sous le nom de Koizumi Yakumo.',
      'Matsue. En 2025, la série du matin de la télévision NHK, Bakebake, raconte la vie de Koizumi Setsu, l’épouse de Lafcadio Hearn.',
      'Matsue. Le lac Shinji est célèbre pour ses couchers de soleil et ses petites palourdes, les shijimi.',
      'Matsue. Sur les canaux autour du château, les bateaux ont un toit qui s’abaisse pour passer sous les ponts.',
      'Matsue. Au XVIIIe siècle, le seigneur Matsudaira Fumai, grand maître de thé, a fait de la ville l’une des capitales des pâtisseries japonaises.',
      'Shimane. Au dixième mois lunaire, on dit que tous les dieux du Japon se réunissent à Izumo : partout ailleurs, c’est le « mois sans dieux ».',
      'Shimane. En 2000, on a retrouvé à Izumo d’énormes piliers faits de trois troncs de cèdre : le sanctuaire ancien aurait pu dépasser 40 mètres de haut.',
      'Shimane. La mine d’argent d’Iwami Ginzan, inscrite à l’Unesco en 2007, a fourni une grande partie de l’argent mondial au XVIIe siècle.',
      'Shimane. Le jardin du musée Adachi, à Yasugi, est classé meilleur jardin du Japon chaque année depuis 2003 par une revue américaine spécialisée.',
    ] },
  ];
  const WORLD_VERIF = {
    neuchatel: 'Vérifié : principauté prussienne (1707-1848) et affaire de Neuchâtel (1856-1857) ; Chevrolet (1878), Le Corbusier (1887) ; Unesco 2009 ; absinthe (1910-2005) ; La Tène ; Môtiers (1765) ; Suchard (1826) ; Breguet (1747) ; tempête du 24 juillet 2023 ; Dürrenmatt et Centre Dürrenmatt (2000).',
    benin: 'Vérifié : Agojie ; Conférence nationale (1990) ; Porte du Non-Retour (1995) ; 10 janvier ; Béhanzin ; nom de 1975 ; restitution de 2021 ; Kidjo ; tentative de coup d’État de décembre 2025 ; élection de Wadagni (12 avril 2026, environ 94 %) ; Unesco 1985. Tradition : l’origine de Ganvié.',
    gabon: 'Vérifié : Libreville et l’Elizia (1849) ; Oklo (1972) ; Schweitzer ; hippos de Loango (photos de M. Nichols) ; inventaire de 2021 (WCS) ; Omar Bongo ; coup du 30 août 2023 ; élection d’Oligui Nguema (12 avril 2025, 90,35 % provisoire) ; 13 parcs (2002) ; Transgabonais.',
    japon: 'Vérifié : excuses de Tsukuba Express (2017) ; Hachikō ; Onoda ; Nintendo (1889) ; Kongō Gumi ; recensement de 2023 (14 125 îles) ; Shinkansen (1964) ; 47 rōnin ; Fuji (1707) ; séisme de Noto ; Takaichi (21 octobre 2025) ; Expo 2025 ; Jeux de 2021.',
    chicago: 'Vérifié : incendie de 1871 et résolution de 1997 ; inversion de la rivière (1900) ; rivière verte (1962) ; surélévation ; Capone (1931) ; Saint-Valentin (1929) ; roue de Ferris (1893) ; Home Insurance Building ; Cubs (2016) ; Léon XIV (8 mai 2025) ; Bulls. Discuté : origine de « Windy City ».',
    matsue: 'Vérifié : château (1611, trésor national 2015, plaquettes retrouvées en 2012) ; Hearn à Matsue (1890-1891) ; Bakebake (NHK, 2025) ; Shinji et shijimi ; bateaux de Horikawa ; Matsudaira Fumai ; Kamiarizuki ; piliers d’Izumo (2000) ; Iwami Ginzan (2007) ; jardin Adachi. Légende : la jeune fille emmurée.',
  };

  /* ====================== 4. Exports ====================== */
  root.RF_HERITAGE_DB = (root.RF_HERITAGE_DB || []).concat(PLACES);
  root.RF_HERITAGE_EXTRA = Object.assign(root.RF_HERITAGE_EXTRA || {}, EXTRA);
  root.RF_HISTORIES = HIST;
  root.RF_WORLD_STORIES = WORLD;
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  /** Recherche locale dans toutes les histoires (Paris compris) — outil de l'assistant. */
  function searchAll(q, max) {
    const all = [];
    for (const k of Object.keys(HIST)) for (const e of HIST[k].eras) for (const [y, t] of e.items) all.push({ era: HIST[k].title + ' — ' + e.era, quand: y, fait: t });
    for (const p of PLACES) all.push({ era: 'Lieu', quand: p.title, fait: [p.speak].concat(p.stories).join(' ') });
    for (const w of WORLD) for (const s of w.stories) all.push({ era: w.name, quand: '', fait: s });
    const words = norm(q).split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !/^(les|des|une|sur|par|pour|dans|histoire|quoi|est|qui|que|raconte|moi)$/.test(w));
    const paris = root.RF_PARIS_SEARCH && (!words.length || /paris|lutece/.test(norm(q))) ? root.RF_PARIS_SEARCH(q, max) : [];
    if (!words.length) return paris;
    const mine = all.map((x) => ({ x, s: words.reduce((n, w) => n + (norm(x.era + ' ' + x.quand + ' ' + x.fait).includes(w) ? 1 : 0), 0) })).filter((r) => r.s > 0).sort((a, b) => b.s - a.s).map((r) => r.x);
    const fromParis = root.RF_PARIS_SEARCH && !/paris/.test(norm(q)) ? root.RF_PARIS_SEARCH(q, 3) : [];
    return paris.concat(mine, fromParis).slice(0, max || 8);
  }
  root.RF_HISTORY_SEARCH = searchAll;
  if (typeof module !== 'undefined' && module.exports) module.exports = { PLACES, EXTRA, HIST, WORLD, WORLD_VERIF, searchAll };
  if (typeof window === 'undefined' || !window.RF || !window.UI) return;

  /* ====================== 5. Histoires du monde au volant ====================== */
  const RF = window.RF, S = RF.S, { store, esc } = UI;
  const EVERY = 10 * 60e3, RETELL = 7 * 86400e3;                       // 11.3 : pas de redite avant 7 jours
  let lastWorld = Date.now() - EVERY + 3 * 60e3;               // première histoire ~3 min après le démarrage
  /** Sujets du monde : histoires intégrées (corrigées par la base de connaissances) + nouveautés vérifiées de la base (11.1). */
  function pool() {
    const fix = RF.kbFix || ((t) => t);
    const base = WORLD.map((w) => ({ id: w.id, name: w.name, flag: w.flag, stories: w.stories.map((s, i) => ({ k: w.id + ':' + i, text: fix(s) })).filter((x) => x.text) }));
    const extra = RF.kbWorld ? RF.kbWorld() : [];
    extra.forEach((e) => { const t = base.find((w) => w.id === e.id); if (t) t.stories = t.stories.concat(e.stories); else base.push(e); });
    return base;
  }
  function pick() {
    const told = store.get('world.told', {}), now = Date.now(), lastTopic = store.get('world.last', '');
    const free = (w) => w.stories.filter((s) => !(now - (told[s.k] || 0) < RETELL) && !(RF.storyTold && RF.storyTold(s.text)));
    const topics = pool().filter((w) => w.id !== lastTopic && free(w).length);
    if (!topics.length) return null;
    const w = topics[Math.floor(Math.random() * topics.length)], f = free(w);
    // une nouveauté de la base passe en priorité une fois sur deux
    const fresh = f.filter((s) => /^kb:/.test(s.k)), list = fresh.length && Math.random() < 0.5 ? fresh : f;
    const s = list[Math.floor(Math.random() * list.length)];
    return { w, k: s.k, text: s.text };
  }
  function markTold(w, k) {
    const t = store.get('world.told', {}), now = Date.now(); t[k] = now;
    Object.keys(t).forEach((x) => { if (now - t[x] > RETELL) delete t[x]; });
    store.set('world.told', t); store.set('world.last', w.id);
  }
  /** Raconte une histoire du monde si le moment s'y prête. force : ignore l'intervalle de 10 min (tests). */
  RF.worldStoryTick = function (force) {
    const st = RF.settings || {};
    if (st.worldStories === false || !S.me) return false;
    if (!force && Date.now() - lastWorld < EVERY) return false;
    if ((S.me.speed || 0) * 3.6 < 15 && S.mode !== 'nav') return false;               // seulement en roulant
    const ns = S.nav && S.nav.st;
    if (ns && ns.distToStep != null && ns.distToStep < 1500) return false;            // pas à l'approche d'une manœuvre
    if (RF.narrating && RF.narrating()) return false;
    if (!force && Date.now() - (RF.lastStoryAt || 0) < 4 * 60e3) return false;       // laisse la place aux récits locaux
    if (RF.discoveryQueue && RF.discoveryQueue.length) return false;
    const bn = document.getElementById('alertbanner'); if (bn && !bn.classList.contains('hidden')) return false;
    if (RF.storyGate && !RF.storyGate(true)) return false;
    const p = pick(); if (!p) return false;
    lastWorld = Date.now(); RF.lastStoryAt = Date.now(); markTold(p.w, p.k);
    RF.banner && RF.banner(`<span style="font-size:22px">${p.w.flag}</span><span><b>${esc(p.w.name)}</b> · ${esc(RF.t ? RF.t('Histoire du monde') : 'Histoire du monde')}</span>`, false, Math.min(25000, 5000 + p.text.length * 45));
    const narrate = RF.narrate || (window.Speech && Speech.speak.bind(Speech));
    narrate && narrate(p.text, { interrupt: false, story: true, key: 'world:' + p.k });
    RF.log && RF.log('histoire du monde', p.w.name);
    return true;
  };
  setInterval(() => { try { RF.worldStoryTick(false); } catch (e) { /* jamais bloquant */ } }, 30e3);

  /* ====================== 6. Lecture : « 📜 Histoires » ====================== */
  function sections() {
    const out = [];
    if (root.RF_PARIS_HISTORY) out.push({ id: 'paris', title: 'Paris', eras: root.RF_PARIS_HISTORY });
    for (const k of Object.keys(HIST)) out.push({ id: k, title: HIST[k].title, eras: HIST[k].eras });
    if (RF.kbSection) { const k = RF.kbSection(); if (k) out.push(k); }
    out.push({ id: 'monde', title: 'Le monde', eras: WORLD.map((w) => ({ era: w.flag + ' ' + w.name, years: '', items: w.stories.map((s) => ['', s.replace(/^[^.]+\.\s*/, '')]) })) });
    return out;
  }
  function show(which) {
    const secs = sections(), cur = secs.find((s) => s.id === which) || secs[0];
    const tabs = secs.map((s) => `<button type="button" class="btn small${s.id === cur.id ? ' primary' : ''}" data-hist="${s.id}" style="margin:0 6px 6px 0">${esc(s.title)}</button>`).join('');
    const body = cur.eras.map((e) => `<details class="phist"><summary><b>${esc(e.era)}</b> <small>${esc(e.years || '')}</small></summary>` +
      e.items.map(([y, t]) => `<p>${y ? `<b>${esc(y)}</b> — ` : ''}${esc(t)}</p>`).join('') + '</details>').join('');
    UI.dialog({ title: '📜 Histoires', html: `<div class="histtabs">${tabs}</div><p class="note">Gardé dans le téléphone (aucune connexion). Ce qui relève de la légende est signalé.</p>${body}`, buttons: [{ label: 'Fermer', value: false, kind: 'primary' }] });
    document.querySelectorAll('#dialogbox [data-hist]').forEach((b) => { b.onclick = () => show(b.dataset.hist); });
  }
  RF.showHistories = show;
  RF.showParisHistory = () => show('paris');
  function init() {
    RF.showParisHistory = () => show('paris');
    const b = document.getElementById('s-parishist');
    if (b) { b.innerHTML = '<span data-i18n="📜 Histoires (Paris, Orléans, Bourges, Beauce, monde)">📜 Histoires (Paris, Orléans, Bourges, Beauce, monde)</span>'; b.onclick = () => show('paris'); }
    const anchor = b || document.getElementById('s-journal');
    if (anchor && !document.getElementById('s-world')) {
      const l = document.createElement('label'); l.className = 'check';
      l.innerHTML = '<input id="s-world" type="checkbox"> <span data-i18n="Histoires du monde au volant (Neuchâtel, Bénin, Gabon, Japon, Chicago, Matsue)">Histoires du monde au volant (Neuchâtel, Bénin, Gabon, Japon, Chicago, Matsue)</span>';
      anchor.after(l);
      const cb = l.querySelector('input'); cb.checked = (RF.settings || {}).worldStories !== false;
      cb.onchange = () => { RF.settings.worldStories = cb.checked; RF.saveSettings && RF.saveSettings(); };
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(init, 50)); else setTimeout(init, 50);
})(typeof window !== 'undefined' ? window : globalThis);

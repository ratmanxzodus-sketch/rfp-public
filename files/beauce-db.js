/* RoadFusion Pulse 11.4 — Outrouville, Janville, Allaines, Mervilliers, Le Puiset : toutes les histoires vérifiées trouvées.
 * Ajoutées aux fiches existantes (une anecdote d'une phrase par passage, jamais la même avant 7 jours) et à la chronologie
 * « Beauce » des 📜 Histoires. Recherche de novembre 2026 ; ce qui n'est qu'une hypothèse est dit comme tel.
 * Sources : Wikipédia (Janville, Allaines-Mervilliers, Château du Puiset, Charles-Pierre Colardeau, Maurice Viollette,
 * Thierry la Fronde) ; base Mérimée (PA00097127, PA00096953) ; site de la commune de Janville-en-Beauce ; site de la ville de
 * Patay ; histoire-genealogie.com (Richart Grey) ; Cercle de recherches généalogiques du Perche-Gouët ; Who Was Who in Indology.
 */
(function (root) {
  'use strict';
  const ADD = {
    outrouville: [
      'Outrouville. Le hameau dépendait d’Allaines ; Allaines et Mervilliers ont fusionné au début des années 1970, puis ont rejoint Janville et Le Puiset en 2019 pour former Janville-en-Beauce.',
      'Outrouville. À trois kilomètres d’ici, Janville a abrité en 1428 une garnison anglaise d’une soixantaine d’hommes, pendant le siège d’Orléans.',
      'Outrouville. Le nom d’Allaines, dont dépendait le hameau, viendrait peut-être des Alains, un peuple venu des steppes ; on le trouve écrit « Alena » dans une charte de 1130.',
      'Outrouville. Tout près, à Mervilliers, un portail sculpté du XIIe siècle survit dans le mur d’une grange : on y voit un seigneur sur son trône qui autorise un don à l’Église.',
      'Outrouville. Les éoliennes des environs : les cinq premières, hautes de 125 mètres, ont été dressées entre Janville et Poinville en décembre 2005.',
      'Outrouville. Le héros de télévision Thierry la Fronde s’appelait Thierry de Janville : son créateur avait trouvé le nom en traversant la ville voisine.',
      'Outrouville. En 1939, à la fin de la guerre d’Espagne, Janville fait partie des 53 villages d’Eure-et-Loir qui accueillent plus de 2 000 réfugiés espagnols, surtout des femmes et des enfants.',
    ],
    janville: [
      'Janville. Le nom a beaucoup changé : Hiemivilla vers 1120, Yenville en 1381, puis Janville-au-Sel en 1592.',
      'Janville. Selon une hypothèse, le nom viendrait d’un certain Heminus, un Germain, et de « villa », le domaine agricole : la ferme d’Heminus.',
      'Janville. Sous Louis VI le Gros, c’était une ville royale, entourée d’un mur, d’un fossé et dominée par une grande tour : d’où le château sur ses armoiries.',
      'Janville. Les rues ont gardé leurs noms du Moyen Âge : rue des Trois-Pucelles, rue de l’Étape, rue du Bourdon-Blanc.',
      'Janville. Le 29 août 1428, le comte de Salisbury prend la ville ; son neveu, Richard Grey, en devient le capitaine, avant d’être tué devant Orléans le 3 mai 1429.',
      'Janville. Après Patay, en juin 1429, les Anglais de Fastolf trouvent ici les portes fermées ; ils ne rejoignent Étampes qu’au milieu de la nuit.',
      'Janville. Le chœur de l’église Saint-Étienne remonte au XIIe siècle, la nef au XVe : trois siècles les séparent.',
      'Janville. La chapelle dite de la Sœur Saint-Henri est un reste de l’ancien Hôtel-Dieu, avec des parties du XIIIe siècle et des vitraux des ateliers Lorin de Chartres.',
      'Janville. Le poète Charles-Pierre Colardeau, né ici en 1732, est élu à l’Académie française en 1776… et meurt trois mois plus tard, sans avoir jamais siégé.',
      'Janville. Colardeau s’est rendu célèbre à 24 ans avec une lettre d’amour en vers d’Héloïse à Abélard.',
      'Janville. Le peintre Lair, dit Lair de Janville, né ici en 1781, a peint une Jeanne d’Arc récompensée au Salon de 1808, selon les historiens locaux.',
      'Janville. Pierre Favre, né ici en 1812, part en mission en Malaisie ; il en rapporte des dictionnaires malais-français et javanais, publiés à Paris.',
      'Janville. Maurice Viollette, né ici en 1870, a été gouverneur général de l’Algérie, ministre du Front populaire et maire de Dreux pendant plus de cinquante ans.',
      'Janville. En 1936, Maurice Viollette, l’enfant de Janville, propose avec Léon Blum de donner la citoyenneté française à une partie des Algériens : le projet n’est jamais voté.',
      'Janville. Dans les années 1960, l’auteur Jean-Claude Deret traverse la ville en allant en Sologne ; il baptise son héros Thierry de Janville et lui donne les armoiries de la ville.',
      'Janville. Thierry la Fronde, c’est 52 épisodes de 1963 à 1966 ; la série a fait fleurir les frondes dans les cours de récréation.',
      'Janville. La grande salle de la commune porte le nom de Jean-Claude Drouot, l’acteur qui jouait Thierry la Fronde.',
      'Janville. Les foires se tenaient le 3 mars et le 25 octobre ; on vivait de la bonneterie, des fours à chaux et à plâtre, et d’une distillerie.',
      'Janville. Pendant la Révolution, de 1790 à 1795, la ville est chef-lieu d’un district.',
    ],
    allaines: [
      'Allaines. Le nom viendrait peut-être des Alains, un peuple venu des steppes ; il apparaît sous la forme « Alena » en 1130, dans une charte de l’abbaye de Bonneval.',
      'Allaines. Allaines et Mervilliers n’ont fait qu’une seule commune à partir du début des années 1970, avant de rejoindre Janville-en-Beauce en 2019.',
    ],
    mervilliers: [
      'Mervilliers. Le portail du XIIe siècle montre une donation : un seigneur sur son trône autorise le don, que reçoit un prêtre ; une inscription latine court tout autour.',
      'Mervilliers. Le village apparaît en 1233 sous le nom de « Marvillare », dans une charte du chapitre de Chartres.',
    ],
    lepuiset: [
      'Le Puiset. Le premier château, une motte de terre et une tour de bois, a été construit par le roi Robert le Pieux, le fils d’Hugues Capet.',
      'Le Puiset. À la mort de Robert le Pieux, en 1031, sa veuve Constance s’empare du château ; son propre fils, le roi Henri Ier, doit venir l’assiéger.',
      'Le Puiset. En 1079, le seigneur du Puiset bat l’armée du roi Philippe Ier tout près d’ici.',
      'Le Puiset. Après le second siège, en 1112, une tour, la tour de Boël, aurait été bâtie pour tenir le seigneur rebelle ; elle existe toujours derrière une ferme.',
      'Le Puiset. L’enceinte du château faisait environ 420 mètres sur 260 : près de huit hectares au milieu des champs.',
      'Le Puiset. Hugues III, le seigneur rebelle vaincu par Louis VI, finit ses jours en Terre sainte, en 1132.',
    ],
  };
  const HIST = [
    ['Vers 1000', 'Le roi Robert le Pieux élève au Puiset une motte avec une tour de bois.'],
    ['1031', 'À la mort du roi, la reine Constance s’empare du Puiset ; Henri Ier l’assiège.'],
    ['1079', 'Le seigneur du Puiset bat l’armée de Philippe Ier.'],
    ['Vers 1120', 'Janville apparaît sous le nom d’Hiemivilla ; ville royale sous Louis VI, entourée d’un mur, d’un fossé et d’une tour.'],
    ['1130 et 1233', 'Premières mentions d’Allaines (Alena) et de Mervilliers (Marvillare).'],
    ['XIIe siècle', 'Chœur de l’église Saint-Étienne de Janville ; portail sculpté de Mervilliers.'],
    ['29 août 1428', 'Salisbury prend Janville ; garnison anglaise d’une soixantaine d’hommes sous Richard Grey.'],
    ['18 juin 1429', 'Après Patay, Janville refuse d’ouvrir ses portes aux Anglais en fuite.'],
    ['1592', 'La ville est appelée Janville-au-Sel.'],
    ['1697', 'Les maladreries de Janville et du Puiset sont réunies.'],
    ['1732', 'Naissance du poète Colardeau à Janville (élu à l’Académie française en 1776).'],
    ['1790-1795', 'Janville, chef-lieu de district.'],
    ['1870', 'Naissance de Maurice Viollette à Janville.'],
    ['1934', 'Classement de l’église Saint-Étienne.'],
    ['1939', 'Accueil de réfugiés espagnols.'],
    ['1963-1966', 'Thierry de Janville, dit Thierry la Fronde, à la télévision.'],
    ['Années 1970', 'Fusion d’Allaines et de Mervilliers.'],
    ['2005', 'Premières éoliennes entre Janville et Poinville.'],
  ];
  const X = root.RF_HERITAGE_EXTRA = root.RF_HERITAGE_EXTRA || {};
  Object.keys(ADD).forEach((k) => { X[k] = (X[k] || []).concat(ADD[k]); });
  const H = root.RF_HISTORIES && root.RF_HISTORIES.beauce;
  if (H && H.eras) H.eras.unshift({ era: 'Outrouville, Janville et alentours', years: 'XIe s. – 2026', items: HIST });
  if (typeof module !== 'undefined' && module.exports) module.exports = { ADD, HIST };
})(typeof window !== 'undefined' ? window : globalThis);

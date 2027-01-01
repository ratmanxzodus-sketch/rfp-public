/* RoadFusion Pulse 12.3.1 — personnages de chaque conte : comment on les nomme dans le texte, et leur ton.
   n : formes du nom (sans accents, en minuscules) ; s : consigne de voix donnée au moteur (ton, timbre, émotion).
   Un personnage non listé est lu avec une voix « autre personnage ». */
(function (root) {
  root.RFP_CASTS = {
    'jack-haricot': [
      { n: ['jack'], s: 'garçon curieux et courageux, voix vive, un peu intrépide et joyeuse' },
      { n: ['mere', 'maman'], s: 'maman inquiète puis tendre, voix chaude et un peu fatiguée' },
      { n: ['vieil homme'], s: 'vieil homme malicieux, voix doucereuse et mystérieuse, presque chuchotée' },
      { n: ['geant'], s: 'géant très grave, voix de tonnerre, lente, qui gronde et menace' },
      { n: ['femme'], s: 'femme du géant, bourrue mais bonne, voix rocailleuse et douce' },
      { n: ['harpe'], s: 'harpe magique, voix claire et affolée, aiguë, qui crie au secours' }
    ],
    'petit-chaperon': [
      { n: ['chaperon', 'petite fille'], s: 'petite fille polie et vive, voix claire, un peu inquiète puis courageuse' },
      { n: ['loup'], s: 'loup rusé, voix doucereuse et mielleuse qui cache sa menace, puis grondante et affamée' },
      { n: ['grand-mere', 'grand mere'], s: 'grand-mère fatiguée puis effrayée, voix faible puis tremblante' },
      { n: ['bucheron'], s: 'bûcheron bourru et courageux, voix grave et rassurante' },
      { n: ['maman'], s: 'maman tendre, voix chaude et sérieuse' }
    ],
    'vilain-petit-canard': [
      { n: ['vilain petit canard', 'petit canard'], s: 'petit canard gris, voix timide et triste, puis émerveillée' },
      { n: ['canetons', 'autres canetons'], s: 'canetons moqueurs, voix narquoise et criarde' },
      { n: ['mere canard', 'cane'], s: 'cane maternelle, voix surprise et douce' },
      { n: ['oie'], s: 'vieille oie sauvage, voix sage, un peu rauque et bienveillante' },
      { n: ['cygne', 'cygnes'], s: 'cygnes élégants, voix douce et harmonieuse' },
      { n: ['enfant'], s: 'enfant enthousiaste, voix joyeuse et étonnée' }
    ],
    'anansi-calebasse': [
      { n: ['anansi'], s: 'Anansi, araignée malicieuse et flatteuse, voix enjouée avec un sourire dans la voix' },
      { n: ['roi'], s: 'vieux roi amusé puis sévère, voix ample et autoritaire' },
      { n: ['serpent'], s: 'serpent-léopard méfiant, voix sifflante et basse' },
      { n: ['fille'], s: 'petite fille gentille mais déterminée, voix claire et ferme' },
      { n: ['sorcier'], s: 'vieux sorcier mystérieux, voix caverneuse et sentencieuse' },
      { n: ['abeille'], s: 'vieille abeille sage, voix bourdonnante et exigeante' }
    ],
    'tortue-carapace': [
      { n: ['tortue'], s: 'tortue bavarde et vantarde, voix précipitée et fière, puis penaude' },
      { n: ['lievre'], s: 'lièvre patient et moqueur, voix vive et légèrement agacée' },
      { n: ['elephant'], s: 'vieil éléphant sage et bienveillant, voix grave, profonde et douce' }
    ],
    'petit-renard-voler': [
      { n: ['pipo'], s: 'petit renard curieux et persévérant, voix enthousiaste, puis découragée, puis triomphante' },
      { n: ['maman'], s: 'maman renarde, voix douce et sage' },
      { n: ['hibou'], s: 'vieux hibou sage, voix grave, lente et solennelle' },
      { n: ['souris'], s: 'petite souris rassurante, voix menue et chaleureuse' }
    ],
    'trois-petits-cochons': [
      { n: ['premier cochon'], s: 'premier cochon paresseux, voix traînante, nonchalante et un peu pleurnicharde' },
      { n: ['deuxieme cochon'], s: 'deuxième cochon pressé, voix vive et un peu fanfaronne' },
      { n: ['troisieme cochon'], s: 'troisième cochon sage et patient, voix posée, chaleureuse et rassurante' },
      { n: ['loup'], s: 'loup affamé, voix rauque et menaçante, puis dépitée et haletante' }
    ],
    // 12.5.6 : contes hmong
    'hmong-coq-soleil': [
      { n: ['petit coq', 'coq'], s: 'petit coq poli et courageux, voix claire, douce et joyeuse' },
      { n: ['tigre'], s: 'tigre fier et sûr de sa force, voix grave et rugissante' },
      { n: ['buffle'], s: 'grand buffle lent, voix très grave et lourde' },
      { n: ['grands-meres', 'grand-mere', 'plus agee'], s: 'grand-mère sage et inquiète, voix douce et chevrotante' },
      { n: ['jeune homme', 'archer', 'jeune archer'], s: 'jeune archer courageux et calme, voix posée' },
      { n: ['soleil'], s: 'soleil timide puis rassuré, voix douce et lumineuse' },
      { n: ['gens du village'], s: 'villageois inquiets, voix lasse' }
    ],
    'hmong-orphelin-dragon': [
      { n: ['nraug ntsuag', 'orphelin'], s: 'jeune orphelin hmong, gentil et modeste, voix douce et sincère' },
      { n: ['poisson dore', 'petit poisson', 'poisson'], s: 'petit poisson doré, voix fluette et reconnaissante' },
      { n: ['zaj laug', 'roi dragon', 'vieux dragon'], s: 'vieux Roi Dragon sage et bienveillant, voix grave, profonde et chaleureuse' },
      { n: ['nkauj zaj', 'jeune fille', 'fille du roi dragon'], s: 'fille du Roi Dragon, voix douce, claire et décidée' },
      { n: ['voisins'], s: 'voisins admiratifs, voix chaleureuse' }
    ],
    'hmong-recolte': [
      { n: ['paysan'], s: 'paysan tête en l’air, bon vivant, voix ensommeillée puis penaude puis joyeuse' },
      { n: ['riz', 'mais', 'recolte'], s: 'riz et maïs qui parlent en chœur, voix joyeuses puis un peu vexées' },
      { n: ['plus petite des filles', 'petite fille'], s: 'petite fille joyeuse, voix claire et rieuse' }
    ],
    'hansel-gretel': [
      { n: ['hansel'], s: 'Hansel, petit garçon courageux et malin, voix vive et rassurante' },
      { n: ['gretel', 'petite soeur'], s: 'Gretel, petite fille d’abord inquiète puis très astucieuse, voix claire et douce' },
      { n: ['vieille dame', 'vieille femme', 'sorciere', 'petite voix'], s: 'vieille femme grincheuse, voix chevrotante, rusée et un peu grinçante' },
      { n: ['belle-mere'], s: 'belle-mère dure et froide, voix sèche' },
      { n: ['bucheron', 'pere'], s: 'père bûcheron, voix grave, triste puis joyeuse' }
    ],
    'boucle-or': [
      { n: ['boucle d\'or'], s: 'Boucle d’Or, petite fille curieuse puis gênée, voix claire et espiègle, puis timide' },
      { n: ['papa ours', 'papa'], s: 'papa ours, voix grave et bourrue' },
      { n: ['maman ours'], s: 'maman ours, voix douce et maternelle' },
      { n: ['bebe ours', 'bebe'], s: 'bébé ours, voix menue, aiguë et enfantine' }
    ],
    'lina-etoile': [
      { n: ['lina'], s: 'fillette pleine d’enthousiasme et de bonté, voix chaleureuse et vive' },
      { n: ['sirius', 'etoile'], s: 'petite étoile d’argent, voix scintillante, fragile puis joyeuse' },
      { n: ['vieille dame'], s: 'vieille dame émue, voix douce et tremblante' }
    ],
    'dragon-noir': [
      { n: ['brasier'], s: 'Brasier, jeune dragon peureux puis courageux, voix grave et hésitante, qui se rassure peu à peu' },
      { n: ['tomette', 'grenouille'], s: 'Tomette, grenouille bavarde et gaie, voix aiguë et rieuse' },
      { n: ['chouette'], s: 'chouette sage, voix posée et mystérieuse' },
      { n: ['pere'], s: 'père dragon, voix de tonnerre, bourrue mais tendre' }
    ],
    'pecheur-femme': [
      { n: ['pecheur'], s: 'pêcheur simple et bon, voix douce, ahurie puis fatiguée' },
      { n: ['femme', 'reine', 'comtesse'], s: 'femme ambitieuse, voix aiguë et impérieuse qui s’emporte' },
      { n: ['poisson'], s: 'poisson enchanté, voix ample, calme et un peu triste' }
    ],
    'flute-hamelin': [
      { n: ['maire'], s: 'maire vaniteux et radin, voix pompeuse et nasillarde' },
      { n: ['joueur de flute', 'joueur'], s: 'joueur de flûte, voix mystérieuse, calme et sans émotion apparente' },
      { n: ['parents'], s: 'parents désespérés, voix brisées et suppliantes' }
    ],
    'anansi-histoires': [
      { n: ['anansi'], s: 'Anansi, araignée rusée et gourmande, voix enjouée et malicieuse' },
      { n: ['nyame'], s: 'Nyame, dieu du ciel, voix grave, sereine et amusée' },
      { n: ['abeille'], s: 'vieille abeille, voix sage, bourdonnante et exigeante' },
      { n: ['leopard'], s: 'léopard fier, voix rauque et orgueilleuse' }
    ],
    'tambour-kolo': [
      { n: ['kolo'], s: 'Kolo, artisan orgueilleux puis humble, voix d’abord cassante puis plus douce' },
      { n: ['aminata'], s: 'Aminata, musicienne déterminée, voix claire et posée' },
      { n: ['oumar'], s: 'Oumar, vieux musicien, voix chaude, lente, profonde et apaisante' }
    ],
    'rossignol-empereur': [
      { n: ['empereur', 'sire'], s: 'empereur d’abord vaniteux, puis malade, puis reconnaissant, voix ample et autoritaire' },
      { n: ['rossignol'], s: 'rossignol vivant, voix douce, pure et légère' },
      { n: ['courtisans'], s: 'courtisans flatteurs, voix mielleuses et empressées' }
    ],
    'ulysse-cyclope': [
      { n: ['ulysse'], s: 'Ulysse, roi rusé et fier, voix assurée et séduisante' },
      { n: ['polyphème', 'polypheme', 'cyclope'], s: 'Polyphème, géant borné et brutal, voix de tonnerre, rugueuse et menaçante' }
    ],
    'marchand-ombres': [
      { n: ['marchand'], s: 'vieux marchand d’ombres, voix lente, énigmatique et douce' },
      { n: ['rafi'], s: 'Rafi, jeune homme brisé, voix basse et tremblante, puis apaisée' }
    ],
    'cheval-troie': [
      { n: ['ulysse'], s: 'Ulysse, chef rusé, voix calme et stratège' },
      { n: ['sinon'], s: 'Sinon, prisonnier habile, voix mielleuse et sincère en apparence' },
      { n: ['laocoon', 'pretre'], s: 'prêtre Laocoon, voix véhémente et prophétique' }
    ],
    'horloger-lisbonne': [
      { n: ['tomas'], s: 'Tomás, horloger patient, voix chaude, lente, douce et un peu grave' },
      { n: ['ines'], s: 'Inês, jeune femme en deuil, voix fragile et émue' },
      { n: ['duarte'], s: 'Duarte, jeune apprenti enthousiaste, voix vive et un peu intimidée' }
    ],
    'vieille-fleuve': [
      { n: ['ndeye', 'vieille femme', 'vieille'], s: 'Ndeye, vieille gardienne de l’eau, voix ferme, chaleureuse et un peu rauque, pleine de sagesse' },
      { n: ['abdou'], s: 'Abdou, homme riche d’abord arrogant puis honteux, voix assurée puis hésitante' }
    ]
  };
})(typeof window !== 'undefined' ? window : globalThis);

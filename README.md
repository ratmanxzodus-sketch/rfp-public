# RoadFusion Pulse — mises à jour, contes et actualités

Ce dépôt sert l'application RoadFusion Pulse (usage familial) : les téléphones y lisent leurs mises à jour,
le pack audio des contes, le dossier d'actualités et la voix hmong du guidage, **sans aucune clé**.

- `manifest.json` + `files/` : mise à jour de l'application, **signée** (ECDSA P-256). Une mise à jour
  modifiée ou signée par une autre clé est refusée par les téléphones. La clé de signature n'est jamais ici.
- `contes-pack/` : contes enregistrés (Opus), relus avant publication.
- `news-pack/` : titres d'actualités repris des flux RSS publics, toutes les 3 h.
- `voix-pack/` : morceaux de phrases du guidage en hmong.
- `.github/workflows/` + `tools/` : les robots qui fabriquent tout cela.

Aucune donnée personnelle n'est publiée : agenda, trajets, réglages et clés restent sur chaque téléphone.

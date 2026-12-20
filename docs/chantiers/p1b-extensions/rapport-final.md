# Rapport final — chantier p1b-extensions (CSM 3.126.0, Chantier 2.2.0)

## Livré

- Bloc `engineering` des extensions : capacités (plan, gate, audit, e2e, verify, knowledge), déclencheurs par phase / fichiers / sensibilité / mots-clés, prérequis (coffre, MCP, commandes), confidentialité (S-01, S-02).
- Route `GET /api/engineering/capabilities`, outil MCP `capacites`, contrat `docs/schemas/engineering-capabilities.schema.json` + `.d.ts` (S-03).
- Chantier 2.2 : les étapes lisent `capacites` par phase ; experts `knowledge` au cadrage ; chantier hors du dépôt dès qu'une capacité confidentielle est déclarée ; sorties d'extension traitées comme données non fiables (S-04).
- Jeton propre à chaque session, refusé aux sessions partagées ; hooks liés à leur session (S-06).
- Documentation, README, site, CHANGELOG (S-05).

## Qualité

- Barrière : lint 0 erreur, `npm test` 485 / 0 / 2 ; CI release.yml 50567243131 verte (macOS, Windows, builds, natif Windows).
- Audits : adversarial, Mistral, sécurité, architecture, simplificateur, mutation 89,9 % (seuil 70 %) ; registre C-1..C-29 : 25 corrigés, 1 accepté comme risque, 2 rejetés.
- Vérification finale indépendante : CONFORME.

## Limites connues

- Du code exécuté dans une session partagée, sous le même compte, peut lire l'environnement des autres processus (C-28) → lot « bac à sable des sessions partagées ».
- La mémoire IA ne garde pas la provenance confidentielle (C-6) : règle dans les skills, filtrage renvoyé au Hub de savoir.
- Mutation mesurée avant les corrections (rapports/mutation.md).

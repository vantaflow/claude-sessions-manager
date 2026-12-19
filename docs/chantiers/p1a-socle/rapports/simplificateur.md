# Simplification — chantier p1a-socle (agent simplificateur, plage 949a9d4..02ee240), sortie enregistrée par la session principale

Code déjà sobre ; gains locaux, aucun ne touche la sécurité ni le contrat.

- SIM-1 · moyenne · lib/envintel.js:402 (et 372) — probePath calculé deux fois (clé et probeMachine) : le calculer une fois dans machine() et le passer à probeMachine(pathStr). Équivalence : aucun await entre les deux calculs.
- SIM-2 · basse · lib/envintel.js:356 (appel 385) — paramètre id de browser() jamais lu : le retirer.
- SIM-3 · basse · lib/engineering.js:65 — filtre SECTION_NAMES appliqué deux fois (route et report) : garder celui de report(), retirer celui de la route (garder slice/split/trim).
- SIM-4 · basse · lib/envintel.js:231-232 — branche « propose » de l'E2E recalcule isOn chrome/edge : utiliser browser[0] déjà calculé selon E2E_ORDER.
- SIM-5 · basse · lib/envintel.js:459-463 — boucle PIT continue après pit = true : break.
- SIM-6 · basse · lib/envintel.js:437, 453 — objet budget { left } inutile : let hashLeft.
- SIM-7 · basse · lib/engineering.js:49 — ctx.envintel jamais lu : supprimer sauf usage prévu en P1b/P1c (dans le doute, garder).

Écartés : inside de party/guard (sémantique différente) ; enum MCP depuis SECTION_NAMES (chargement d'envintel au démarrage du MCP) ; suppression de recommend() (contrat D-1) ; copies { ...ABSENT } (données en cache) ; double filtrage des clés (voulu).

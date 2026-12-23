'use strict';
// Service mémoire IA du serveur auto-hébergé (voir lib/app.js). Écoute 127.0.0.1 seulement (adresse fixe, aucune
// variable pour la changer) : seul le Worker local le joint. Fichiers créés lisibles par le seul compte du service.
//
// Variables : MEMORY_SECRET (obligatoire, 32 caractères au moins, le même que celui du Worker : sans lui le service
// refuse de démarrer ; jamais affiché), MEMORY_PORT (8790), MEMORY_DATA (./data), MEMORY_BUDGET_MB (1600,
// mémoire estimée des espaces ouverts : les plus gros sont libérés avant d'en charger un autre), MEMORY_MAX_MB (2000, mémoire
// du processus au-delà de laquelle un espace est libéré à chaque requête), MEMORY_MAX_SPACES (20 espaces ouverts au plus), MEMORY_IDLE_MS (10 min),
// MEMORY_SPACE_MB (300, fiches et index d'un espace) et MEMORY_SPACE_ITEMS (10 000 fiches par espace), MEMORY_DISK_MB (5120)
// et MEMORY_DISK_PCT (10) : sous le plus petit des deux de place libre, plus aucune fiche ne grossit,
// MEMORY_TOTAL_MB (20480, tous les comptes ensemble ; un cinquième réservé aux comptes de plus de 30 jours), MEMORY_NEW_MB (60,
// place d'un compte de moins de 30 jours).
// Modèle de la recherche par le sens : <MEMORY_DATA>/model, posé au déploiement par « npm run model » ; absent, la
// recherche se fait par mots seulement. CSM_SEMANTIC_FAKE : vecteurs factices (tests).
const http = require('http');
const path = require('path');
const { createApp } = require('./lib/app');

process.umask(0o077);
const HOST = '127.0.0.1';
const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);
const PORT = num(process.env.MEMORY_PORT, 8790);
const SECRET = process.env.MEMORY_SECRET || '';
if (SECRET.length < 32) {
  console.error('[mémoire] MEMORY_SECRET absent ou trop court (32 caractères au moins) : service non démarré');
  process.exit(1);
}
const app = createApp({
  secret: SECRET,
  data: path.resolve(process.env.MEMORY_DATA || path.join(__dirname, 'data')),
  fake: !!process.env.CSM_SEMANTIC_FAKE,
  maxMb: num(process.env.MEMORY_MAX_MB, 2000),
  budgetMb: num(process.env.MEMORY_BUDGET_MB, 1600),
  maxSpaces: num(process.env.MEMORY_MAX_SPACES, 20),
  idleMs: num(process.env.MEMORY_IDLE_MS, 10 * 60e3),
  spaceMb: num(process.env.MEMORY_SPACE_MB, 300),
  spaceItems: num(process.env.MEMORY_SPACE_ITEMS, 10000),
  diskMb: num(process.env.MEMORY_DISK_MB, 5120),
  diskPct: num(process.env.MEMORY_DISK_PCT, 10),
  totalMb: num(process.env.MEMORY_TOTAL_MB, 20480),
  newMb: num(process.env.MEMORY_NEW_MB, 60),
  startedAt: Date.now(),
});
// modèle chargé tout de suite : la première recherche ne l'attend pas
if (app.model.ready()) app.model.embed(['prêt']).catch(e => console.error('[mémoire] modèle : ' + e.message));
const srv = http.createServer(app.handle);
// délais courts (SEC-3) : une requête lente ou des en-têtes jamais finis ne gardent pas la connexion
srv.requestTimeout = 30e3;
srv.headersTimeout = 10e3;
srv.listen(PORT, HOST, () => console.log(`[mémoire] service prêt sur ${HOST}:${srv.address().port} (modèle : ${app.model.state().state})`));
const stop = () => { app.close(); srv.close(() => process.exit(0)); setTimeout(() => process.exit(0), 2000).unref(); };
process.on('SIGTERM', stop);
process.on('SIGINT', stop);

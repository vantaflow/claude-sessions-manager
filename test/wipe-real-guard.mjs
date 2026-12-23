// L'essai réel (test/wipe-real.mjs) efface pour de bon : jamais ailleurs que sur une machine jetable de GitHub. Fonction pure,
// testée à part (test/wipe.test.js). '' : autorisé ; sinon la raison du refus.
export function refuseReal({ env, user, platform, exists }) {
  if (env.CSM_CAGE) return 'dans la cage locale';
  if (env.CI !== 'true' || env.GITHUB_ACTIONS !== 'true') return 'hors de GitHub Actions';
  if (env.RUNNER_ENVIRONMENT !== 'github-hosted') return 'machine GitHub non jetable (auto-hébergée ?)';
  if (!['darwin', 'win32'].includes(platform)) return 'système non prévu';
  if (user !== (platform === 'darwin' ? 'runner' : 'runneradmin')) return 'compte inattendu';
  const found = exists(); return found ? 'machine déjà utilisée : ' + found : '';
}

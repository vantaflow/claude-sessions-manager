'use strict';
// Environnement donné à Windows PowerShell 5.1 (powershell.exe). PSModulePath, hérité d'un PowerShell 7 d'où CSM a été lancé, lui
// ferait charger des modules incompatibles : ConvertTo-SecureString introuvable, coffre inutilisable. Absent, il reprend le sien.
const psEnv = (env = process.env) => Object.fromEntries(Object.entries(env).filter(([k]) => !/^psmodulepath$/i.test(k)));
module.exports = { psEnv };

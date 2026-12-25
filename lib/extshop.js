'use strict';
// Boutique d'extensions (Réglages › Extensions) : catalogue public de Kalyxo (docs/boutique du dépôt, servi par le site)
// et installation en un clic. L'application n'envoie rien : elle lit une liste, puis un fichier. L'extension passe
// ensuite par le même contrôle qu'un import par lien (lib/extensions.js) et se met à jour depuis la même adresse.
// Chaque extension est signée par Kalyxo (scripts/sign-boutique.js) et vérifiée ici AVANT d'être lue : un site modifié par
// quelqu'un d'autre ne peut ni en proposer une fausse, ni changer celles déjà installées.
const { get } = require('./extfetch');
const { open, parseEnvelope } = require('./extsign');

const SIGNER = 'CIFOxiPP_XscAtan1DamX6C6lDgqbOmPaKs71TVdLNU'; // clé publique
const signer = () => process.env.CSM_SHOP_SIGNER || SIGNER; // tests

const SHOP = () => (process.env.CSM_SHOP_URL || 'https://kalyxo.cc/sessions/boutique/').replace(/\/?$/, '/');
const ID = /^[a-z0-9][a-z0-9-]{1,39}$/;
const FRESH_MS = 10 * 60e3, MAX_ITEMS = 100;

// catalogue relu avec prudence : une entrée invalide est écartée, les textes sont bornés et sans caractère de contrôle
function cleanCatalogue(o, plain) {
  if (o?.boutique !== 1 || !Array.isArray(o.extensions)) throw new Error('catalogue illisible');
  const text = x => ({ name: plain(x?.name ?? '', 60), description: plain(x?.description ?? '', 300) });
  const seen = new Set();
  return o.extensions.slice(0, MAX_ITEMS).filter(x => x && ID.test(x.id) && !seen.has(x.id) && seen.add(x.id))
    .map(x => ({ id: x.id, version: plain(x.version ?? '', 20), ...text(x), en: x.en ? text(x.en) : undefined })).filter(x => x.name);
}

module.exports = function extshop(ctx, { install, reload, plain, installed }) {
  const { route, json, readBody } = ctx;
  let cache = null;
  async function catalogue() {
    if (cache && Date.now() - cache.at < FRESH_MS) return cache.items;
    const res = await get(SHOP() + 'catalogue.json');
    if (res.status !== 200) throw new Error(`la boutique a répondu ${res.status}`);
    let o; try { o = JSON.parse(res.text); } catch { throw new Error('catalogue illisible'); }
    cache = { at: Date.now(), items: cleanCatalogue(o, plain) };
    return cache.items;
  }
  route('GET', /^\/api\/shop$/, async ({ res }) => {
    let items; try { items = await catalogue(); } catch (e) { return json(res, 502, { error: e.message }); }
    json(res, 200, items.map(x => ({ ...x, installed: installed(x.id) })));
  });
  route('POST', /^\/api\/shop\/install$/, async ({ req, res }) => {
    const id = String((await readBody(req))?.id || '');
    let done;
    try {
      if (!(await catalogue()).some(x => x.id === id)) return json(res, 404, { error: 'extension absente de la boutique' });
      if (installed(id)) return json(res, 409, { error: 'une extension avec cet identifiant est déjà installée' });
      const url = `${SHOP()}${id}.csmx-ext`, file = await get(url);
      if (file.status !== 200) throw new Error(`la boutique a répondu ${file.status}`);
      const env = parseEnvelope(file.text);
      if (!env) throw new Error('extension non signée : refusée');
      const { text } = open(env, { signer: signer() }); // signature fausse : exception
      let got; try { got = JSON.parse(text); } catch { throw new Error('extension illisible'); }
      if (got?.updateSigner !== signer()) throw new Error('extension non signée : refusée');
      if (got.id !== id) throw new Error('ce fichier n’est pas l’extension demandée');
      if (ctx.isWiping?.()) return json(res, 409, { error: 'effacement en cours' });
      if (installed(id)) return json(res, 409, { error: 'une extension avec cet identifiant est déjà installée' }); // double clic
      done = install(text, { url, file: `${id}.csmx-ext` });
    } catch (e) { return json(res, 400, { error: e.message }); }
    reload();
    json(res, 200, done);
  });
};
module.exports.cleanCatalogue = cleanCatalogue;
module.exports.SIGNER = SIGNER;

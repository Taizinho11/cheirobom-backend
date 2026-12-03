// Vérifie les prix du panier avant d'ouvrir le paiement.
// Référence : le catalogue publié sur le site (const CATALOGUE dans index.html), relu toutes les 5 minutes.
// ⚠️ Toute nouvelle promo ajoutée sur le site doit aussi être autorisée ici (voir maxDiscount),
//    sinon le serveur refusera les paniers remisés.

const CATALOG_URL = process.env.CATALOG_URL || 'https://cheirobom.fr/';
const TTL = 5 * 60 * 1000;
const NOEL_END = '2026-12-31';
const NOEL_SUFFIX = ' (offre Noël)';
const STALE_MESSAGE = 'Le prix d’un article a changé. Videz votre panier, rechargez la page puis ajoutez à nouveau vos articles.';

let cache = null; // { prices: Map, loadedAt }

// Extrait l'objet JSON qui suit « const CATALOGUE = » en comptant les accolades hors chaînes.
function parseCatalogue(html) {
  const head = 'const CATALOGUE = ';
  const at = html.indexOf(head);
  if (at < 0) throw new Error('CATALOGUE introuvable');
  const start = at + head.length;
  let depth = 0, inString = false;
  for (let i = start; i < html.length; i++) {
    const c = html[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return JSON.parse(html.slice(start, i + 1));
  }
  throw new Error('CATALOGUE incomplet');
}

const keyOf = (name, size) => `${name}|${size ?? ''}`;

// Pour chaque « nom|format » : la liste des prix connus (en centimes) avec leur catégorie.
function indexPrices(catalogue) {
  const prices = new Map();
  for (const [cat, list] of Object.entries(catalogue)) {
    for (const product of list) {
      for (const v of product.variations || []) {
        const cents = Math.round(parseFloat(v.price) * 100);
        if (!(cents > 0)) continue;
        const key = keyOf(product.name, v.size);
        if (!prices.has(key)) prices.set(key, []);
        prices.get(key).push({ cat, cents });
      }
    }
  }
  if (!prices.size) throw new Error('CATALOGUE vide');
  return prices;
}

async function loadPrices(force = false) {
  if (!force && cache && Date.now() - cache.loadedAt < TTL) return cache.prices;
  try {
    const res = await fetch(`${CATALOG_URL}?t=${Date.now()}`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    cache = { prices: indexPrices(parseCatalogue(await res.text())), loadedAt: Date.now() };
  } catch (err) {
    console.error('PriceGuard : catalogue illisible —', err.message);
  }
  return cache ? cache.prices : null;
}

// Remise maximale autorisée (en centimes). Offre de Noël : pour 2 parfums 70 mL, un 30 mL offert.
function maxDiscount(lines, today) {
  if (today > NOEL_END) return 0;
  let big = 0;
  const small = [];
  for (const line of lines) {
    if (!['femme', 'homme', 'mixte'].includes(line.cat)) continue;
    for (let q = 0; q < line.qty; q++) {
      if (line.size === '70ml') big++;
      else if (line.size === '30ml') small.push(line.list);
    }
  }
  small.sort((a, b) => a - b);
  const free = Math.min(Math.floor(big / 2), small.length);
  return small.slice(0, free).reduce((s, c) => s + c, 0);
}

function evaluate(items, prices, today) {
  const lines = [];
  let paid = 0, list = 0;
  for (const item of items) {
    if (typeof item.name !== 'string' || !Number.isInteger(item.qty) || item.qty < 1 || item.qty > 100) {
      return { ok: false, reason: 'article ou quantité invalide' };
    }
    const name = item.name.endsWith(NOEL_SUFFIX) ? item.name.slice(0, -NOEL_SUFFIX.length) : item.name;
    const found = prices.get(keyOf(name, item.size));
    if (!found) return { ok: false, reason: `article inconnu : ${name} (${item.size})` };
    // Deux produits peuvent partager nom et format : on retient le moins cher.
    const ref = found.reduce((a, b) => (b.cents < a.cents ? b : a));
    const cents = Math.round(item.price * 100);
    paid += cents * item.qty;
    list += ref.cents * item.qty;
    lines.push({ cat: ref.cat, size: item.size, qty: item.qty, list: ref.cents });
  }
  const floor = list - maxDiscount(lines, today);
  if (paid < floor) return { ok: false, reason: `total ${paid} inférieur au minimum ${floor} (centimes)` };
  return { ok: true };
}

const parisDate = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });

// Renvoie { ok: true } ou { ok: false, message }. Si le catalogue n'a jamais pu être lu,
// on laisse passer (mieux vaut une vente à vérifier qu'une boutique bloquée).
async function verifyCart(items) {
  let prices = await loadPrices();
  if (!prices) {
    console.warn('PriceGuard : panier NON vérifié (catalogue indisponible)');
    return { ok: true, unchecked: true };
  }
  let result = evaluate(items, prices, parisDate());
  if (!result.ok) {
    // Le site vient peut-être d'être mis à jour : on relit le catalogue avant de refuser.
    prices = await loadPrices(true);
    result = evaluate(items, prices, parisDate());
  }
  if (result.ok) return result;
  console.warn('PriceGuard : panier refusé —', result.reason);
  return { ok: false, message: STALE_MESSAGE };
}

module.exports = { verifyCart, evaluate, parseCatalogue, indexPrices, loadPrices };

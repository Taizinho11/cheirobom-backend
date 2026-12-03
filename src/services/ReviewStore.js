// Avis publiés dès leur envoi. Le serveur ne garde rien sur disque : chaque avis est rangé chez Stripe
// sous forme d'un produit inactif (invisible des clients), sans l'adresse e-mail.
// Un avis retiré après vérification passe en « avis_retire » : il peut être remis.

const crypto = require('crypto');

const TTL = 60 * 1000;
// La recherche Stripe a parfois une minute de retard : on garde nos propres changements ce temps-là.
const FRESH = 10 * 60 * 1000;

function createReviewStore(stripe, secret) {
  let cache = null; // { list, loadedAt }
  const changes = new Map(); // id → { review, visible, at }

  const toReview = p => ({
    id: p.id,
    prenom: p.metadata.p || '',
    parfum: p.metadata.f || '',
    note: Number(p.metadata.n) || 0,
    commentaire: p.metadata.c || '',
    date: p.metadata.d || '',
  });

  async function fetchAll() {
    const found = [];
    let page;
    do {
      const res = await stripe.products.search({
        query: "metadata['kind']:'avis'",
        limit: 100,
        ...(page ? { page } : {}),
      });
      found.push(...res.data.map(toReview));
      page = res.has_more ? res.next_page : null;
    } while (page && found.length < 500);
    return found;
  }

  async function list() {
    if (!cache || Date.now() - cache.loadedAt >= TTL) {
      try {
        cache = { list: await fetchAll(), loadedAt: Date.now() };
      } catch (err) {
        if (!cache) throw err;
        console.error('Avis : lecture impossible, liste précédente conservée —', err.message);
      }
    }
    const byId = new Map(cache.list.map(r => [r.id, r]));
    for (const [id, change] of changes) {
      if (Date.now() - change.at > FRESH) changes.delete(id);
      else if (change.visible) byId.set(id, change.review);
      else byId.delete(id);
    }
    return [...byId.values()].sort((a, b) => b.date.localeCompare(a.date));
  }

  async function add({ prenom, parfum, note, commentaire }) {
    const product = await stripe.products.create({
      name: `Avis client — ${prenom}`,
      active: false,
      metadata: { kind: 'avis', p: prenom, f: parfum, n: String(note), c: commentaire, d: new Date().toISOString() },
    });
    const review = toReview(product);
    changes.set(review.id, { review, visible: true, at: Date.now() });
    return review;
  }

  async function get(id) {
    const product = await stripe.products.retrieve(id);
    const kind = product.metadata?.kind;
    if (kind !== 'avis' && kind !== 'avis_retire') return null;
    return { review: toReview(product), visible: kind === 'avis' };
  }

  async function setVisible(id, visible) {
    const current = await get(id);
    if (!current) return null;
    await stripe.products.update(id, { metadata: { kind: visible ? 'avis' : 'avis_retire' } });
    changes.set(id, { review: current.review, visible, at: Date.now() });
    return { review: current.review, visible };
  }

  // Lien de vérification reçu par e-mail : seul le serveur peut fabriquer la signature.
  const sign = id => crypto.createHmac('sha256', String(secret)).update(`avis:${id}`).digest('hex').slice(0, 32);
  const checkSignature = (id, k) => {
    const a = Buffer.from(String(k || ''));
    const b = Buffer.from(sign(id));
    return Boolean(secret) && a.length === b.length && crypto.timingSafeEqual(a, b);
  };

  return { list, add, get, setVisible, sign, checkSignature };
}

module.exports = { createReviewStore };

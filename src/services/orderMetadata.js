// La commande est rangée dans les métadonnées de la session Stripe : le serveur la garde seulement
// en mémoire, et la retrouve ainsi même après un redémarrage.
// Limites Stripe : 50 clés, 500 caractères par valeur.

const CHUNK = 450;
const MAX_CHUNKS = 40;

function packOrder(order) {
  const customer = order.customer || {};
  const data = {
    c: [String(customer.name || '').slice(0, 100), String(customer.email || '').slice(0, 200)],
    t: order.total,
    i: (order.items || []).map(i => [String(i.name).slice(0, 200), i.quantity, i.price]),
  };
  let chars = Array.from(JSON.stringify(data));
  let dropped = 0;
  // Panier gigantesque : on retire des lignes plutôt que de faire échouer le paiement.
  while (chars.length > CHUNK * MAX_CHUNKS && data.i.length) {
    data.i.pop();
    data.d = ++dropped;
    chars = Array.from(JSON.stringify(data));
  }
  const metadata = {};
  for (let n = 0; n * CHUNK < chars.length; n++) {
    metadata[`order_${n}`] = chars.slice(n * CHUNK, (n + 1) * CHUNK).join('');
  }
  return metadata;
}

// Reconstruit la commande à partir d'une session Stripe. Renvoie null si elle ne vient pas du site.
function restoreOrder({ paymentId, amount, metadata = {} }) {
  if (!metadata.orderId) return null;
  let data = {};
  try {
    let json = '';
    for (let n = 0; metadata[`order_${n}`] !== undefined; n++) json += metadata[`order_${n}`];
    if (json) data = JSON.parse(json);
  } catch (err) {
    console.error('Commande illisible dans les métadonnées Stripe :', err.message);
  }
  const items = (data.i || []).map(([name, quantity, price]) => ({ name, quantity, price, currency: 'EUR' }));
  if (data.d) items.push({ name: `${data.d} autres lignes (voir le mail « Nouvelle commande »)`, quantity: 1, price: 0 });
  return {
    orderId: metadata.orderId,
    status: 'paid',
    items,
    total: data.t ?? amount,
    customer: { name: data.c?.[0], email: data.c?.[1] },
    shipping: {},
    paymentId,
  };
}

module.exports = { packOrder, restoreOrder };

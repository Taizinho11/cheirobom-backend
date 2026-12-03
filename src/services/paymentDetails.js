// Complète la commande avec ce que le client a saisi sur la page de paiement :
// montant réellement encaissé (livraison comprise), adresse, téléphone et mode de livraison.

function withPaymentDetails(order, result = {}) {
  const collected = result.shipping;
  const address = collected?.address;
  const shipping = address
    ? {
        name: collected.name ?? null,
        address: [address.line1, address.line2].filter(Boolean).join(', '),
        postal: address.postal_code,
        city: address.city,
        country: address.country,
      }
    : { ...(order.shipping || {}) };

  Object.assign(order, {
    shipping,
    phone: result.phone ?? null,
    deliveryMode: result.deliveryMode ?? null,
    shippingCost: result.shippingCost ?? null,
    amountPaid: result.amount > 0 ? result.amount : order.total,
  });
  return order;
}

module.exports = { withPaymentDetails };

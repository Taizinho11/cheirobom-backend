// src/fournisseurs/StripeProvider.js

const Stripe = require('stripe');
const PaymentProvider = require('./PaymentProvider');

const STATUS_MAP = {
  open: 'pending',
  complete: 'paid',
  expired: 'expired',
};

class StripeProvider extends PaymentProvider {
  constructor({ secretKey }) {
    super();
    if (!secretKey) console.warn('STRIPE_SECRET_KEY absent — les paiements Stripe échoueront');
    this.stripe = secretKey ? new Stripe(secretKey) : null;
    this.webhookSecret = process.env.STRIPE_WEBHOOK_SECRET || null;
    if (!this.webhookSecret) console.warn('STRIPE_WEBHOOK_SECRET absent — la signature des webhooks ne sera pas vérifiée');
  }

  async createPayment({ orderId, amount, currency, description, redirectUrl, metadata, customerEmail }) {
    const FREE_SHIPPING_THRESHOLD = 5000; // 50€ en centimes
    // Frais de port = 4,99 € comme sur le site. Le site n'envoie plus de ligne « Livraison » :
    // les frais ne sont comptés qu'ici (avant, ils l'étaient deux fois sous 45 € d'achat).
    const shippingCost = amount >= FREE_SHIPPING_THRESHOLD ? 0 : 499;

    const params = {
      mode: 'payment',
      line_items: [{
        price_data: {
          currency: currency.toLowerCase(),
          product_data: { name: description },
          unit_amount: amount,
        },
        quantity: 1,
      }],
      success_url: `${redirectUrl}&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${redirectUrl}&payment=cancelled`,
      client_reference_id: orderId,
      metadata: { ...metadata, orderId },

      // ✅ AJOUT 1 — Demande l'adresse de livraison au client
      shipping_address_collection: {
        allowed_countries: ['FR', 'IT', 'BE', 'CH', 'LU', 'MC', 'PT', 'ES'],
      },

      // ✅ AJOUT 2 — Propose Livraison ou Click & Collect
      shipping_options: [
        {
          shipping_rate_data: {
            type: 'fixed_amount',
            fixed_amount: { amount: shippingCost, currency: currency.toLowerCase() },
            display_name: shippingCost === 0 ? '🚚 Livraison gratuite' : '🚚 Livraison à domicile',
            delivery_estimate: {
              minimum: { unit: 'business_day', value: 3 },
              maximum: { unit: 'business_day', value: 5 },
            },
          },
        },
        {
          shipping_rate_data: {
            type: 'fixed_amount',
            fixed_amount: { amount: 0, currency: currency.toLowerCase() },
            display_name: '🏪 Click & Collect – Vallauris',
            delivery_estimate: {
              minimum: { unit: 'business_day', value: 1 },
              maximum: { unit: 'business_day', value: 2 },
            },
          },
        },
      ],

      // ✅ AJOUT 3 — Demande le numéro de téléphone
      phone_number_collection: { enabled: true },
    };

    // Stripe envoie lui-même un reçu au client à cette adresse.
    const email = /^[^\s@<>,;]+@[^\s@<>,;]+\.[a-z]{2,}$/i.test(customerEmail || '') ? customerEmail : null;
    let session;
    try {
      session = await this.stripe.checkout.sessions.create(email
        ? { ...params, customer_email: email, payment_intent_data: { receipt_email: email } }
        : params);
    } catch (err) {
      // Adresse refusée par Stripe : le paiement reste possible sans pré-remplissage.
      if (!email || !/email/i.test(err.param || err.message)) throw err;
      session = await this.stripe.checkout.sessions.create(params);
    }

    return { paymentId: session.id, checkoutUrl: session.url };
  }

  async getPayment(paymentId) {
    const session = await this.stripe.checkout.sessions.retrieve(paymentId, {
      expand: ['shipping_cost.shipping_rate'],
    });
    // Depuis les versions récentes de l'API Stripe, l'adresse est dans collected_information.
    const shipping = session.collected_information?.shipping_details ?? session.shipping_details ?? null;
    return {
      paymentId: session.id,
      status: STATUS_MAP[session.status] ?? session.status,
      paid: session.status === 'complete' && session.payment_status === 'paid',
      amount: session.amount_total ?? 0,
      currency: (session.currency ?? 'eur').toUpperCase(),
      metadata: session.metadata ?? {},
      // ✅ Adresse et livraison récupérables ici
      shipping,
      shippingCost: session.shipping_cost?.amount_total ?? null,
      deliveryMode: session.shipping_cost?.shipping_rate?.display_name ?? null,
      phone: session.customer_details?.phone ?? null,
    };
  }

  async markNotified(paymentId) {
    await this.stripe.checkout.sessions.update(paymentId, { metadata: { notified: '1' } });
  }

  async handleWebhook(body, headers) {
    // Valider la signature Stripe si STRIPE_WEBHOOK_SECRET est défini
    if (this.webhookSecret) {
      const sig = headers?.['stripe-signature'];
      if (!sig) throw new Error('Webhook Stripe : en-tête stripe-signature manquant');
      // body doit être le raw Buffer (pas le JSON parsé) pour que la vérification fonctionne
      try {
        this.stripe.webhooks.constructEvent(body, sig, this.webhookSecret);
      } catch (err) {
        throw new Error(`Webhook Stripe : signature invalide — ${err.message}`);
      }
    }

    const parsed = typeof body === 'string' || Buffer.isBuffer(body) ? JSON.parse(body) : body;
    const sessionId = parsed?.data?.object?.id;
    if (!sessionId) throw new Error('Webhook Stripe : data.object.id manquant');
    // Autre type d'événement Stripe : rien à faire, et surtout pas d'erreur.
    if (!String(sessionId).startsWith('cs_')) return { paymentId: sessionId, paid: false, status: 'ignored' };
    return this.getPayment(sessionId);
  }
}

module.exports = StripeProvider;

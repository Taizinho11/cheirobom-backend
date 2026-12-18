const config = require('../config');
const store = require('../store');
const orderService = require('./OrderService');
const emailService = require('./EmailService');
const MollieProvider = require('../providers/MollieProvider');
const SumUpProvider = require('../providers/SumUpProvider');
const PayPalProvider = require('../providers/PayPalProvider');
const StripeProvider = require('../providers/StripeProvider');
const TestProvider = require('../providers/TestProvider');
const { withPaymentDetails } = require('./paymentDetails');
const { packOrder, restoreOrder } = require('./orderMetadata');

function buildProvider() {
  switch (config.payment.provider) {
    case 'mollie':
      return new MollieProvider(config.payment.mollie.apiKey);
    case 'sumup':
      return new SumUpProvider(config.payment.sumup);
    case 'paypal':
      return new PayPalProvider(config.payment.paypal);
    case 'stripe':
      return new StripeProvider(config.payment.stripe);
    case 'test':
      return new TestProvider();
    default:
      throw new Error(`Fournisseur de paiement inconnu : "${config.payment.provider}"`);
  }
}

class PaymentService {
  constructor() {
    this.provider = buildProvider();
    this.sending = new Map(); // paymentId → envoi en cours
    this.sent = new Set();    // paymentId déjà signalés depuis le démarrage
  }

  // Alerte la boutique puis confirme au client, une seule fois par paiement.
  // Échoue si l'alerte boutique ne part pas : Stripe rappellera alors le webhook.
  notifyPaid(result) {
    const { paymentId, metadata = {} } = result;
    if (metadata.notified || this.sent.has(paymentId)) return Promise.resolve();
    if (this.sending.has(paymentId)) return this.sending.get(paymentId);

    const job = (async () => {
      const orderId = store.getOrderIdByPayment(paymentId);
      // Serveur redémarré depuis la commande : on la reconstruit à partir de la session Stripe.
      const order = (orderId && orderService.get(orderId)) || restoreOrder(result);
      if (!order) return;
      const full = withPaymentDetails(order, result);
      await emailService.onPaymentConfirmed(full);
      this.sent.add(paymentId);
      try { await this.provider.markNotified?.(paymentId); }
      catch (err) { console.error('Marquage Stripe impossible :', err.message); }
      // L'échec de l'e-mail client ne doit pas faire renvoyer l'alerte boutique.
      await emailService.onCustomerConfirmation(full)
        .catch(err => console.error('Email client :', err.message));
    })().finally(() => this.sending.delete(paymentId));

    this.sending.set(paymentId, job);
    return job;
  }

  async createCheckout(order) {
    const { orderId, total, items } = order;

    const description = items.length === 1
      ? `${items[0].name} — commande ${orderId}`
      : `${items.length} articles — commande ${orderId}`;

    const { paymentId, checkoutUrl } = await this.provider.createPayment({
      orderId,
      amount: total,
      currency: 'EUR',
      description,
      redirectUrl: `${config.urls.backend}/api/payments/return?orderId=${orderId}`,
      webhookUrl: `${config.urls.backend}/api/payments/webhook`,
      metadata: { orderId, ...packOrder(order) },
      customerEmail: order.customer?.email,
    });

    store.linkPayment(paymentId, orderId);
    orderService.updateStatus(orderId, 'awaiting_payment', paymentId);

    return { paymentId, checkoutUrl };
  }

  async getStatus(paymentId) {
    return this.provider.getPayment(paymentId);
  }

  async handleWebhook(body, headers) {
    const result = await this.provider.handleWebhook(body, headers);
    const { paymentId, paid, status } = result;

    const orderId = store.getOrderIdByPayment(paymentId);
    if (orderId && orderService.get(orderId)) orderService.updateStatus(orderId, paid ? 'paid' : status);
    if (paid) await this.notifyPaid(result);

    return result;
  }
}

module.exports = new PaymentService();

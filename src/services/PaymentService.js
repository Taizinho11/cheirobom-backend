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
    let order = orderId ? orderService.updateStatus(orderId, paid ? 'paid' : status) : null;
    // Serveur redémarré depuis la commande : on la reconstruit à partir de la session Stripe.
    if (!order && paid) order = restoreOrder(result);
    if (paid && order) {
      emailService.onPaymentConfirmed(withPaymentDetails(order, result))
        .catch(err => console.error('Email error:', err));
    }

    return result;
  }
}

module.exports = new PaymentService();

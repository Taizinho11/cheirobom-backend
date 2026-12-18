require('dotenv').config();
const express = require('express');
const cors = require('cors');
const config = require('./config');

const cartRouter = require('./routes/cart');
const ordersRouter = require('./routes/orders');
const paymentsRouter = require('./routes/payments');
const checkoutRouter = require('./routes/checkout');
const reviewsRouter = require('./routes/reviews');
const withdrawalRouter = require('./routes/withdrawal');

const app = express();
// Render place un relais devant le serveur : nécessaire pour reconnaître l'adresse de chaque visiteur.
app.set('trust proxy', 1);

const allowedOrigins = [
  config.cors.origin,
  'https://cheirobom-frontend.vercel.app',
  'https://cheirobom-site.vercel.app',
  'https://cheirobom.fr',
  'https://www.cheirobom.fr',
  'https://cheirobom-frontend.onrender.com',
].filter(Boolean);

const corsCheck = cors({
  origin: (origin, cb) => {
    if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
    cb(new Error(`CORS bloqué : ${origin}`));
  },
  credentials: true,
});
// La page de vérification d'un avis est servie par ce serveur lui-même (protégée par sa signature).
const MODERATION = /^\/api\/reviews\/[^/]+\/moderation\/?$/;
app.use((req, res, next) => (MODERATION.test(req.path) ? next() : corsCheck(req, res, next)));

// Le webhook Stripe nécessite le raw body pour vérifier la signature (doit être avant express.json)
app.use('/api/payments/webhook', express.raw({ type: 'application/json' }));

// Le webhook Mollie envoie application/x-www-form-urlencoded, SumUp envoie JSON.
app.use(express.json());
app.use(express.urlencoded({ extended: false }));

app.use('/api/cart', cartRouter);
app.use('/api/orders', ordersRouter);
app.use('/api/payments', paymentsRouter);
app.use('/api/checkout', checkoutRouter);
app.use('/api/reviews', reviewsRouter);
app.use('/api/retractation', withdrawalRouter);

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    provider: config.payment.provider,
    env: config.nodeEnv,
    emailConfigured: !!process.env.RESEND_API_KEY,
    priceCheck: true,
    paymentMailDetails: true,
    orderSavedInStripe: true,
    instantReviews: true,
    onlineWithdrawal: true,
    paymentRetry: true,
    lastEmail: require('./services/EmailService').lastSend || null,
    time: new Date().toISOString(),
  });
});

// Gestionnaire d'erreurs global
app.use((err, req, res, _next) => {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: err.message || 'Erreur interne du serveur' });
});

console.log('PORT env variable:', process.env.PORT);
app.listen(config.port, '0.0.0.0', () => {
  console.log(`Cheirobom backend démarré sur le port ${config.port} (provider: ${config.payment.provider})`);
});

module.exports = app;

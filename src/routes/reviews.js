const { Router } = require('express');
const Stripe = require('stripe');
const config = require('../config');
const emailService = require('../services/EmailService');
const { createReviewStore } = require('../services/ReviewStore');

const LINK = /(https?:|www\.|[a-z0-9-]+\.(com|fr|net|org|ru|io|xyz|shop|info|biz)\b)/i;
const HOUR = 60 * 60 * 1000;

const escapeHtml = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function moderationPage({ review, visible }, action) {
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Vérifier un avis — Cheirobom</title>
<style>body{font-family:system-ui,sans-serif;background:#f5f0e8;margin:0;padding:20px;color:#2c2414}.box{max-width:440px;margin:30px auto;background:#fff;border-radius:16px;padding:24px}p{line-height:1.6}.state{font-weight:700}button{width:100%;padding:14px;border:0;border-radius:30px;font-size:15px;font-weight:600;color:#fff;background:${visible ? '#9b3322' : '#3a5c3a'}}</style></head>
<body><div class="box"><h2>Avis de ${escapeHtml(review.prenom)}</h2><p>${'★'.repeat(review.note)}${'☆'.repeat(5 - review.note)} — ${escapeHtml(review.parfum)}</p><p><em>${escapeHtml(review.commentaire)}</em></p>
<p class="state">${visible ? 'Cet avis est en ligne.' : 'Cet avis est retiré du site.'}</p>
<form method="post" action="${escapeHtml(action)}"><input type="hidden" name="visible" value="${visible ? '0' : '1'}"><button>${visible ? 'Retirer du site' : 'Remettre en ligne'}</button></form></div></body></html>`;
}

function createReviewsRouter({ store, mailer, backendUrl }) {
  const router = Router();
  const hits = new Map(); // adresse IP → dates des derniers envois

  // Anti-robot : 3 avis par heure et par adresse.
  function tooMany(ip) {
    if (hits.size > 5000) hits.clear();
    const recent = (hits.get(ip) || []).filter(t => Date.now() - t < HOUR);
    if (recent.length >= 3) return true;
    hits.set(ip, [...recent, Date.now()]);
    return false;
  }

  router.get('/', async (req, res) => {
    try {
      const list = await store.list();
      res.json({ reviews: list.map(({ id, ...r }) => r) });
    } catch (err) {
      console.error('Avis : lecture impossible —', err.message);
      res.status(503).json({ reviews: [], error: 'Avis momentanément indisponibles.' });
    }
  });

  router.post('/', async (req, res, next) => {
    try {
      const text = v => (typeof v === 'string' ? v.trim() : '');
      const body = req.body || {};
      const prenom = text(body.prenom);
      const email = text(body.email);
      const parfum = text(body.parfum);
      const commentaire = text(body.commentaire);
      const note = Number(body.note);

      if (!prenom || !email || !parfum || !commentaire || !Number.isInteger(note) || note < 1 || note > 5) {
        return res.status(400).json({ error: 'Tous les champs sont requis.' });
      }
      if (prenom.length > 40 || email.length > 200 || parfum.length > 150) {
        return res.status(400).json({ error: 'Un des champs est trop long.' });
      }
      if (commentaire.length < 10 || commentaire.length > 480) {
        return res.status(400).json({ error: 'Votre commentaire doit faire entre 10 et 480 caractères.' });
      }
      if (LINK.test(`${prenom} ${parfum} ${commentaire}`)) {
        return res.status(400).json({ error: 'Les liens ne sont pas acceptés dans les avis.' });
      }
      if (tooMany(req.ip)) {
        return res.status(429).json({ error: 'Trop d’avis envoyés. Réessayez dans une heure.' });
      }

      // Si le rangement échoue, l'avis n'est pas perdu : il arrive quand même par e-mail.
      let moderationUrl = null;
      try {
        const saved = await store.add({ prenom, parfum, note, commentaire });
        moderationUrl = `${backendUrl}/api/reviews/${saved.id}/moderation?k=${store.sign(saved.id)}`;
      } catch (err) {
        console.error('Avis : publication impossible —', err.message);
      }

      try {
        await mailer.sendReviewNotification({ prenom, email, parfum, note, commentaire, moderationUrl });
      } catch (err) {
        if (!moderationUrl) throw err;
        console.error('Avis publié, mais e-mail non envoyé —', err.message);
      }

      res.json({ success: true, published: Boolean(moderationUrl) });
    } catch (err) {
      next(err);
    }
  });

  // Vérification après coup. La page (GET) ne modifie rien : seul le bouton (POST) agit.
  async function moderation(req, res, next) {
    try {
      const { id } = req.params;
      const { k } = req.query;
      if (!store.checkSignature(id, k)) return res.status(403).send('Lien invalide.');
      const state = req.method === 'POST'
        ? await store.setVisible(id, req.body?.visible === '1')
        : await store.get(id);
      if (!state) return res.status(404).send('Avis introuvable.');
      res.set('Cache-Control', 'no-store').set('Referrer-Policy', 'no-referrer');
      res.send(moderationPage(state, `/api/reviews/${encodeURIComponent(id)}/moderation?k=${encodeURIComponent(k)}`));
    } catch (err) {
      next(err);
    }
  }
  router.get('/:id/moderation', moderation);
  router.post('/:id/moderation', moderation);

  return router;
}

const secretKey = config.payment.stripe.secretKey;
const store = createReviewStore(secretKey ? new Stripe(secretKey) : null, secretKey);

// RENDER_EXTERNAL_URL est fourni par Render : le lien de vérification reste bon même sans BACKEND_URL.
const backendUrl = process.env.BACKEND_URL || process.env.RENDER_EXTERNAL_URL || config.urls.backend;

module.exports = createReviewsRouter({ store, mailer: emailService, backendUrl });
module.exports.createReviewsRouter = createReviewsRouter;

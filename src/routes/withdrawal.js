const { Router } = require('express');
const crypto = require('crypto');
const emailService = require('../services/EmailService');

const LINK = /(https?:|www\.)/i;
const HOUR = 60 * 60 * 1000;

// Rétractation en ligne (article L221-21 du Code de la consommation). Aucun motif n'est demandé.
function createWithdrawalRouter({ mailer }) {
  const router = Router();
  const hits = new Map();

  router.post('/', async (req, res) => {
    const text = v => (typeof v === 'string' ? v.trim() : '');
    const body = req.body || {};
    const nom = text(body.nom), email = text(body.email), commande = text(body.commande), produits = text(body.produits);

    if (!nom || !commande || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)) {
      return res.status(400).json({ error: 'Indiquez votre nom, votre commande et une adresse e-mail valide.' });
    }
    if (nom.length > 80 || email.length > 200 || commande.length > 120 || produits.length > 500 || LINK.test(`${nom} ${commande} ${produits}`)) {
      return res.status(400).json({ error: 'Un des champs est trop long ou contient un lien.' });
    }
    // Anti-robot : 5 envois par heure et par adresse.
    const recent = (hits.get(req.ip) || []).filter(t => Date.now() - t < HOUR);
    if (recent.length >= 5) {
      return res.status(429).json({ error: 'Trop d\u2019envois. Écrivez-nous à boutique.cheirobom@gmail.com.' });
    }
    if (hits.size > 5000) hits.clear();
    hits.set(req.ip, [...recent, Date.now()]);

    const w = {
      reference: 'RET-' + crypto.randomBytes(4).toString('hex').toUpperCase(),
      date: new Date().toLocaleString('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'long', timeStyle: 'medium' }) + ' (heure de Paris)',
      nom, email, commande, produits,
    };
    try {
      const { ackSent } = await mailer.onWithdrawal(w);
      res.json({ success: true, ackSent, ...w });
    } catch (err) {
      console.error('Rétractation non transmise', w.reference, err.message);
      res.status(503).json({ error: 'Envoi impossible pour le moment. Écrivez-nous à boutique.cheirobom@gmail.com : votre e-mail vaut rétractation.' });
    }
  });

  return router;
}

module.exports = createWithdrawalRouter({ mailer: emailService });
module.exports.createWithdrawalRouter = createWithdrawalRouter;

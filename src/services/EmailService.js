const { Resend } = require('resend');

const ADMIN_EMAIL  = 'boutique.cheirobom@gmail.com';
// Domaine cheirobom.fr vérifié chez Resend. Les réponses des clients vont à la boîte de la boutique.
const FROM_ADDRESS = process.env.MAIL_FROM || 'commande@cheirobom.fr';
const FROM_NAME    = 'Cheirobom';

// Prix stockés en centimes dans checkout.js → on divise par 100
function fmtPrice(centimes) {
  return (Number(centimes) / 100).toLocaleString('fr-FR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }) + ' €';
}

function fmtAddress(shipping = {}) {
  const parts = [
    shipping.name,
    shipping.address,
    [shipping.postal, shipping.city].filter(Boolean).join(' '),
    shipping.country,
  ].filter(Boolean);
  return parts.length ? parts.join(', ') : '—';
}

// Les saisies des clients sont échappées avant d'être insérées dans le HTML du mail.
function esc(value) {
  return String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function detailRow(label, value) {
  const cell = 'padding:10px 14px;border-bottom:1px solid #e8e0d0;';
  return `<tr>
        <td style="${cell}font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#9a8870;">${label}</td>
        <td style="${cell}font-size:13px;color:#2c2414;">${esc(value)}</td>
      </tr>`;
}

// Articles, mode de livraison, adresse et téléphone : tout ce qu'il faut pour préparer l'envoi.
function deliveryRows(order) {
  const items = (order.items || []).map(i => `${i.quantity} × ${i.name}`).join(' | ');
  const fee = order.shippingCost > 0 ? ` (${fmtPrice(order.shippingCost)})` : '';
  return [
    detailRow('Articles', items || '—'),
    detailRow('Mode de livraison', order.deliveryMode ? order.deliveryMode + fee : '—'),
    detailRow('Adresse livraison', fmtAddress(order.shipping)),
    detailRow('Téléphone', order.phone || '—'),
  ].join('');
}

function buildClient() {
  return new Resend(process.env.RESEND_API_KEY);
}

// ── Layout commun ────────────────────────────────────────────────────────────

function baseLayout(bodyHtml) {
  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Cheirobom</title>
</head>
<body style="margin:0;padding:0;background:#f5f0e8;font-family:'Helvetica Neue',Arial,sans-serif;color:#2c2414;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f5f0e8;padding:48px 16px;">
    <tr><td align="center">
      <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:2px;overflow:hidden;box-shadow:0 4px 24px rgba(44,36,20,.10);">

        <!-- En-tête -->
        <tr>
          <td style="background:#0f0a04;padding:36px 40px;text-align:center;">
            <div style="font-family:Georgia,'Times New Roman',serif;font-size:28px;letter-spacing:.18em;color:#c9a05a;text-transform:uppercase;">Cheirobom</div>
            <div style="margin-top:6px;font-size:10px;letter-spacing:.28em;text-transform:uppercase;color:#6b5a3a;">Extraits de Parfum · Olfazeta 30%</div>
          </td>
        </tr>

        <!-- Bande décorative dorée -->
        <tr>
          <td style="background:linear-gradient(90deg,#8b6914,#c9a05a,#8b6914);height:2px;font-size:0;line-height:0;">&nbsp;</td>
        </tr>

        <!-- Corps -->
        <tr><td style="padding:40px 40px 32px;">${bodyHtml}</td></tr>

        <!-- Séparateur -->
        <tr>
          <td style="padding:0 40px;">
            <div style="border-top:1px solid #e8e0d0;"></div>
          </td>
        </tr>

        <!-- Pied de page -->
        <tr>
          <td style="padding:24px 40px;text-align:center;">
            <p style="margin:0 0 6px;font-size:11px;color:#9a8870;letter-spacing:.06em;">© Cheirobom · Extraits de Parfum Olfazeta</p>
            <p style="margin:0;font-size:10px;color:#b8a888;">boutique.cheirobom@gmail.com</p>
          </td>
        </tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

// ── Tableau articles ─────────────────────────────────────────────────────────

function itemsTable(items = []) {
  const rows = items.map(item => `
    <tr>
      <td style="padding:10px 12px;border-bottom:1px solid #f0e8d8;font-size:13px;color:#2c2414;">${esc(item.name)}</td>
      <td style="padding:10px 12px;border-bottom:1px solid #f0e8d8;font-size:13px;color:#6b5a3a;text-align:center;">${item.quantity || item.qty || 1}</td>
      <td style="padding:10px 12px;border-bottom:1px solid #f0e8d8;font-size:13px;color:#2c2414;text-align:right;white-space:nowrap;">${fmtPrice((item.price) * (item.quantity || item.qty || 1))}</td>
    </tr>`).join('');

  return `
  <table cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin-bottom:20px;">
    <thead>
      <tr style="background:#0f0a04;">
        <th style="padding:10px 12px;font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:#c9a05a;font-weight:400;text-align:left;">Article</th>
        <th style="padding:10px 12px;font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:#c9a05a;font-weight:400;text-align:center;">Qté</th>
        <th style="padding:10px 12px;font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:#c9a05a;font-weight:400;text-align:right;">Prix</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>`;
}

// ── Email 1 — Nouvelle commande → admin ──────────────────────────────────────

function newOrderAdminHtml(order) {
  const { orderId, customer = {}, shipping = {}, items = [], subtotal, total, createdAt } = order;
  const date = new Date(createdAt).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'full', timeStyle: 'short' });

  const body = `
    <!-- Badge statut -->
    <div style="background:#f5f0e8;border-left:3px solid #c9a05a;padding:14px 18px;margin-bottom:28px;border-radius:0 2px 2px 0;">
      <span style="font-size:10px;letter-spacing:.2em;text-transform:uppercase;color:#c9a05a;">Panier en attente de paiement : attendre « Paiement reçu »</span>
      <div style="margin-top:4px;font-family:Georgia,serif;font-size:22px;color:#0f0a04;letter-spacing:.06em;">${orderId}</div>
      <div style="margin-top:4px;font-size:12px;color:#9a8870;">${date}</div>
    </div>

    <!-- Infos client -->
    <h2 style="margin:0 0 14px;font-size:11px;letter-spacing:.2em;text-transform:uppercase;color:#c9a05a;font-weight:400;">Informations client</h2>
    <table cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin-bottom:28px;background:#faf7f2;border:1px solid #e8e0d0;">
      <tr>
        <td style="padding:10px 14px;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#9a8870;width:38%;border-bottom:1px solid #e8e0d0;">Nom</td>
        <td style="padding:10px 14px;font-size:13px;color:#2c2414;border-bottom:1px solid #e8e0d0;">${customer.name || '—'}</td>
      </tr>
      <tr>
        <td style="padding:10px 14px;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#9a8870;border-bottom:1px solid #e8e0d0;">Email</td>
        <td style="padding:10px 14px;font-size:13px;color:#2c2414;border-bottom:1px solid #e8e0d0;">${customer.email || '—'}</td>
      </tr>
      <tr>
        <td style="padding:10px 14px;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#9a8870;border-bottom:1px solid #e8e0d0;">Téléphone</td>
        <td style="padding:10px 14px;font-size:13px;color:#2c2414;border-bottom:1px solid #e8e0d0;">${customer.phone || '—'}</td>
      </tr>
      <tr>
        <td style="padding:10px 14px;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#9a8870;">Adresse livraison</td>
        <td style="padding:10px 14px;font-size:13px;color:#2c2414;">${fmtAddress(shipping)}</td>
      </tr>
    </table>

    <!-- Articles -->
    <h2 style="margin:0 0 14px;font-size:11px;letter-spacing:.2em;text-transform:uppercase;color:#c9a05a;font-weight:400;">Articles commandés</h2>
    ${itemsTable(items)}

    <!-- Total -->
    <table cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin-bottom:32px;">
      <tr>
        <td style="padding:8px 12px;font-size:12px;color:#9a8870;text-align:right;">Sous-total</td>
        <td style="padding:8px 12px;font-size:12px;color:#2c2414;text-align:right;white-space:nowrap;width:120px;">${fmtPrice(subtotal)}</td>
      </tr>
      <tr style="background:#f5f0e8;">
        <td style="padding:10px 12px;font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:#2c2414;text-align:right;font-weight:600;">Total à payer</td>
        <td style="padding:10px 12px;font-family:Georgia,serif;font-size:18px;color:#c9a05a;text-align:right;white-space:nowrap;">${fmtPrice(total)}</td>
      </tr>
    </table>

    <!-- Mention confidentielle -->
    <p style="margin:0;padding:12px 16px;background:#faf7f2;border:1px solid #e8e0d0;font-size:10px;color:#9a8870;text-align:center;letter-spacing:.06em;">
      🔒 Informations confidentielles — Usage interne uniquement
    </p>`;

  return baseLayout(body);
}

// ── Email 2 — Confirmation → client ─────────────────────────────────────────

function confirmationClientHtml(order) {
  const { orderId, customer = {}, items = [], subtotal, total } = order;
  const firstName = (customer.name || 'cher(e) client(e)').split(' ')[0];

  const body = `
    <!-- Message de bienvenue -->
    <h1 style="margin:0 0 8px;font-family:Georgia,serif;font-size:26px;font-weight:400;color:#0f0a04;letter-spacing:.04em;">Merci, ${esc(firstName)} !</h1>
    <p style="margin:0 0 28px;font-size:14px;line-height:1.8;color:#6b5a3a;">
      Votre commande a bien été reçue et est en cours de traitement.<br>
      Votre paiement est confirmé.
    </p>

    <!-- Numéro de commande -->
    <div style="background:#f5f0e8;border:1px solid #e8e0d0;padding:18px 22px;margin-bottom:28px;text-align:center;">
      <div style="font-size:10px;letter-spacing:.24em;text-transform:uppercase;color:#9a8870;margin-bottom:6px;">Votre numéro de commande</div>
      <div style="font-family:Georgia,serif;font-size:24px;color:#0f0a04;letter-spacing:.1em;">${orderId}</div>
      <div style="margin-top:6px;font-size:11px;color:#9a8870;">Conservez ce numéro pour tout suivi</div>
    </div>

    <!-- Récapitulatif -->
    <h2 style="margin:0 0 14px;font-size:11px;letter-spacing:.2em;text-transform:uppercase;color:#c9a05a;font-weight:400;">Récapitulatif de votre commande</h2>
    ${itemsTable(items)}

    <!-- Total -->
    <table cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin-bottom:32px;">
      <tr>
        <td style="padding:8px 12px;font-size:12px;color:#9a8870;text-align:right;">Sous-total</td>
        <td style="padding:8px 12px;font-size:12px;color:#2c2414;text-align:right;white-space:nowrap;width:120px;">${fmtPrice(subtotal)}</td>
      </tr>
      <tr style="background:#f5f0e8;">
        <td style="padding:10px 12px;font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:#2c2414;text-align:right;font-weight:600;">Total</td>
        <td style="padding:10px 12px;font-family:Georgia,serif;font-size:18px;color:#c9a05a;text-align:right;white-space:nowrap;">${fmtPrice(order.amountPaid ?? total)}</td>
      </tr>
    </table>

    <!-- Délai de livraison -->
    <div style="background:#0f0a04;padding:20px 24px;margin-bottom:28px;text-align:center;">
      <div style="font-size:10px;letter-spacing:.24em;text-transform:uppercase;color:#c9a05a;margin-bottom:8px;">Délai de livraison estimé</div>
      <div style="font-family:Georgia,serif;font-size:18px;color:#ffffff;">${/collect/i.test(order.deliveryMode || '') ? 'Retrait à Vallauris : 1 à 2 jours ouvrés' : '3 à 5 jours ouvrés'}</div>
      <div style="margin-top:6px;font-size:11px;color:#9a8870;">selon votre localisation</div>
    </div>

    <!-- Contact -->
    <p style="margin:0 0 20px;font-size:13px;line-height:1.8;color:#6b5a3a;">
      Une question sur votre commande ? Notre équipe est disponible à<br>
      <a href="mailto:boutique.cheirobom@gmail.com" style="color:#c9a05a;text-decoration:none;font-weight:600;">boutique.cheirobom@gmail.com</a>
    </p>

    <!-- Mention RGPD -->
    <p style="margin:0;padding:12px 16px;background:#faf7f2;border:1px solid #e8e0d0;font-size:10px;color:#9a8870;text-align:center;letter-spacing:.04em;line-height:1.6;">
      🔒 Vos données personnelles sont protégées et ne seront jamais partagées avec des tiers,
      conformément au Règlement Général sur la Protection des Données (RGPD).
    </p>`;

  return baseLayout(body);
}

// ── Email 3 — Paiement confirmé → admin ─────────────────────────────────────

function paymentConfirmedAdminHtml(order) {
  const { orderId, customer = {}, shipping = {}, total, paymentId } = order;
  const now = new Date().toLocaleString('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'full', timeStyle: 'short' });

  const body = `
    <!-- Badge -->
    <div style="background:#0a1f0a;border-left:3px solid #4caf50;padding:14px 18px;margin-bottom:28px;border-radius:0 2px 2px 0;">
      <span style="font-size:10px;letter-spacing:.2em;text-transform:uppercase;color:#4caf50;">✓ Paiement confirmé</span>
      <div style="margin-top:4px;font-family:Georgia,serif;font-size:22px;color:#ffffff;letter-spacing:.06em;">${orderId}</div>
      <div style="margin-top:4px;font-size:12px;color:#9a9a9a;">${now}</div>
    </div>

    <!-- Infos -->
    <table cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin-bottom:28px;background:#faf7f2;border:1px solid #e8e0d0;">
      <tr>
        <td style="padding:10px 14px;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#9a8870;width:38%;border-bottom:1px solid #e8e0d0;">Client</td>
        <td style="padding:10px 14px;font-size:13px;color:#2c2414;border-bottom:1px solid #e8e0d0;">${customer.name || '—'}</td>
      </tr>
      <tr>
        <td style="padding:10px 14px;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#9a8870;border-bottom:1px solid #e8e0d0;">Email</td>
        <td style="padding:10px 14px;font-size:13px;color:#2c2414;border-bottom:1px solid #e8e0d0;">${customer.email || '—'}</td>
      </tr>
      ${deliveryRows(order)}
      <tr>
        <td style="padding:10px 14px;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#9a8870;border-bottom:1px solid #e8e0d0;">ID Paiement</td>
        <td style="padding:10px 14px;font-size:13px;color:#2c2414;border-bottom:1px solid #e8e0d0;">${paymentId || '—'}</td>
      </tr>
      <tr>
        <td style="padding:10px 14px;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#9a8870;">Montant encaissé</td>
        <td style="padding:10px 14px;font-family:Georgia,serif;font-size:20px;color:#c9a05a;">${fmtPrice(order.amountPaid ?? total)}</td>
      </tr>
    </table>

    <p style="margin:0;padding:12px 16px;background:#faf7f2;border:1px solid #e8e0d0;font-size:10px;color:#9a8870;text-align:center;letter-spacing:.06em;">
      🔒 Informations confidentielles — Usage interne uniquement
    </p>`;

  return baseLayout(body);
}

// ── Rétractation ─────────────────────────────────────────────────────────────

function withdrawalHtml(w, intro) {
  return baseLayout(`
    <p style="margin:0 0 20px;font-size:14px;line-height:1.7;">${intro}</p>
    <table cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;">
      ${detailRow('Référence', w.reference)}
      ${detailRow('Reçue le', w.date)}
      ${detailRow('Nom', w.nom)}
      ${detailRow('E-mail', w.email)}
      ${detailRow('Commande', w.commande)}
      ${detailRow('Produits concernés', w.produits || 'Toute la commande')}
    </table>`);
}

// ── EmailService ─────────────────────────────────────────────────────────────

class EmailService {
  constructor() {
    this._client = null;
  }

  _getClient() {
    if (!this._client) {
      this._client = buildClient();
    }
    return this._client;
  }

  async _send({ to, subject, html }) {
    if (!process.env.RESEND_API_KEY) {
      console.warn('[EmailService] RESEND_API_KEY manquant — email ignoré');
      this.lastSend = { ok: false, at: new Date().toISOString(), error: 'RESEND_API_KEY manquant' };
      return;
    }
    try {
      const { data, error } = await this._getClient().emails.send({
        from: `${FROM_NAME} <${FROM_ADDRESS}>`,
        replyTo: ADMIN_EMAIL,
        to,
        subject,
        html,
      });
      if (error) throw new Error(JSON.stringify(error));
      console.log(`[EmailService] Envoyé : "${subject}" → ${to} (id: ${data?.id})`);
      this.lastSend = { ok: true, at: new Date().toISOString(), error: null };
    } catch (err) {
      this.lastSend = { ok: false, at: new Date().toISOString(), error: String(err.message).slice(0, 200) };
      console.error(`[EmailService] Échec : "${subject}" → ${to} :`, err.message);
      throw err;
    }
  }

  // Appelé à la création d'une commande (checkout.js et OrderService)
  async onOrderCreated(order) {
    console.log(`[EmailService] onOrderCreated — ${order.orderId}`);
    const { customer = {} } = order;

    await this._send({
      to: ADMIN_EMAIL,
      subject: `🛒 Pas encore payé, ne rien commander — ${order.orderId}`,
      html: newOrderAdminHtml(order),
    });
  }

  async sendReviewNotification({ prenom, email, parfum, note, commentaire, moderationUrl }) {
    const check = moderationUrl
      ? `<p style="margin:22px 0 0;font-size:14px;color:#2c2414;">Cet avis est <strong>déjà en ligne</strong>.</p>
      <p style="margin:14px 0 0;"><a href="${esc(moderationUrl)}" style="display:inline-block;padding:12px 22px;background:#2c2414;color:#fff;border-radius:24px;text-decoration:none;font-size:13px;">Vérifier ou retirer cet avis</a></p>`
      : `<p style="margin:22px 0 0;font-size:14px;color:#9b3322;">Cet avis n’a <strong>pas</strong> pu être publié automatiquement.</p>`;
    const stars = '★'.repeat(note) + '☆'.repeat(5 - note);
    const html = baseLayout(`
      <h2 style="margin:0 0 24px;font-family:Georgia,serif;font-size:20px;font-weight:400;color:#2c2414;letter-spacing:.06em;">
        Nouvel avis client
      </h2>
      <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
        <tr>
          <td style="padding:10px 0;border-bottom:1px solid #f0e8d8;font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:#9a8870;width:140px;">Prénom</td>
          <td style="padding:10px 0;border-bottom:1px solid #f0e8d8;font-size:14px;color:#2c2414;">${esc(prenom)}</td>
        </tr>
        <tr>
          <td style="padding:10px 0;border-bottom:1px solid #f0e8d8;font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:#9a8870;">Email</td>
          <td style="padding:10px 0;border-bottom:1px solid #f0e8d8;font-size:14px;color:#2c2414;">${esc(email)}</td>
        </tr>
        <tr>
          <td style="padding:10px 0;border-bottom:1px solid #f0e8d8;font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:#9a8870;">Parfum</td>
          <td style="padding:10px 0;border-bottom:1px solid #f0e8d8;font-size:14px;color:#2c2414;">${esc(parfum)}</td>
        </tr>
        <tr>
          <td style="padding:10px 0;border-bottom:1px solid #f0e8d8;font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:#9a8870;">Note</td>
          <td style="padding:10px 0;border-bottom:1px solid #f0e8d8;font-size:16px;color:#c9a05a;letter-spacing:.05em;">${stars} <span style="font-size:13px;color:#6b5a3a;">(${note}/5)</span></td>
        </tr>
        <tr>
          <td style="padding:14px 0 6px;font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:#9a8870;vertical-align:top;">Commentaire</td>
          <td style="padding:14px 0 6px;"></td>
        </tr>
      </table>
      <p style="margin:0;padding:16px;background:#faf6ef;border-left:3px solid #c9a05a;font-size:14px;line-height:1.7;color:#2c2414;font-style:italic;">${esc(commentaire)}</p>
      ${check}
    `);

    await this._send({
      to: ADMIN_EMAIL,
      subject: `⭐ Nouvel avis — ${prenom} (${stars})`,
      html,
    });
  }

  // Rétractation en ligne : la boutique d'abord (obligatoire), puis l'accusé de réception au client.
  async onWithdrawal(w) {
    if (!process.env.RESEND_API_KEY) throw new Error('RESEND_API_KEY manquant');
    await this._send({
      to: ADMIN_EMAIL,
      subject: `↩️ Rétractation ${w.reference} — commande ${w.commande}`,
      html: withdrawalHtml(w, 'Demande de rétractation reçue. Vérifiez que le client a bien reçu son accusé de réception.'),
    });
    try {
      await this._send({
        to: w.email,
        subject: `Accusé de réception de votre rétractation — ${w.reference}`,
        html: withdrawalHtml(w, 'Nous accusons réception de votre rétractation. Renvoyez les produits dans les 14 jours à : Cheirobom, 241 chemin des Petits Brusquets, 06220 Vallauris. Conditions de retour et de remboursement : cheirobom.fr/cgv.html'),
      });
      return { ackSent: true };
    } catch (err) {
      return { ackSent: false };
    }
  }

  // Appelé quand le paiement est confirmé (statut 'paid')
  async onPaymentConfirmed(order) {
    console.log(`[EmailService] onPaymentConfirmed — ${order.orderId}`);
    if (!process.env.RESEND_API_KEY) throw new Error('RESEND_API_KEY manquant');
    await this._send({
      to: ADMIN_EMAIL,
      subject: `✅ Paiement reçu — ${order.orderId}`,
      html: paymentConfirmedAdminHtml(order),
    });
  }

  async onCustomerConfirmation(order) {
    const to = order.customer?.email;
    if (!to) return;
    await this._send({
      to,
      subject: `Votre commande Cheirobom — ${order.orderId}`,
      html: confirmationClientHtml(order),
    });
  }
}

module.exports = new EmailService();

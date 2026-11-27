// Envoi des e-mails. Si SMTP_HOST n'est pas défini (dev, tests), aucun e-mail
// réel n'est envoyé : le message est seulement construit (jsonTransport).
const nodemailer = require('nodemailer');

let transporter = null;

function getTransporter() {
  if (!transporter) {
    transporter = process.env.SMTP_HOST
      ? nodemailer.createTransport({
          host: process.env.SMTP_HOST,
          port: Number(process.env.SMTP_PORT) || 587,
          secure: process.env.SMTP_SECURE === 'true',
          auth: process.env.SMTP_USER
            ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
            : undefined,
        })
      : nodemailer.createTransport({ jsonTransport: true });
  }
  return transporter;
}

// Permet aux tests de remplacer le transport
function setTransporter(t) {
  transporter = t;
}

async function envoyerEmail({ to, subject, text }) {
  const info = await getTransporter().sendMail({
    from: process.env.MAIL_FROM || 'SmartCampus <no-reply@smartcampus.local>',
    to,
    subject,
    text,
  });
  if (!process.env.SMTP_HOST && process.env.NODE_ENV !== 'test') {
    console.log(`[e-mail simulé] à ${to} : ${subject}`);
  }
  return info;
}

module.exports = { envoyerEmail, setTransporter };

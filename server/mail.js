// Envio de e-mails do Discordia (recuperação de senha e verificação de conta).
//
// Suporta dois provedores diretamente por variável de ambiente:
//   1. Resend (HTTP API): RESEND_API_KEY + MAIL_FROM
//   2. SMTP (Gmail, Brevo, Mailgun, etc.): SMTP_HOST + SMTP_PORT + SMTP_USER + SMTP_PASS + MAIL_FROM
//
// Se nenhum estiver configurado, registra o link no log do servidor (útil em dev/teste).

import nodemailer from 'nodemailer';

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function layoutHtml({ title, preview, greeting, body, ctaLabel, ctaUrl, footer }) {
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:24px;background:#0b0c10;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,sans-serif;color:#eceef4;">
  <div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(preview)}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;margin:0 auto;background:#121419;border:1px solid #252a35;border-radius:16px;overflow:hidden;">
    <tr>
      <td style="padding:28px 28px 16px;">
        <div style="font-size:20px;font-weight:800;letter-spacing:-0.02em;color:#ffffff;">Discordia</div>
      </td>
    </tr>
    <tr>
      <td style="padding:8px 28px 28px;font-size:15px;line-height:1.6;color:#cfd4e2;">
        <p style="margin:0 0 14px;color:#ffffff;font-weight:600;">${escapeHtml(greeting)}</p>
        <p style="margin:0 0 22px;">${escapeHtml(body)}</p>
        <p style="margin:0 0 24px;">
          <a href="${escapeHtml(ctaUrl)}" style="display:inline-block;padding:12px 22px;border-radius:12px;background:#6656f5;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;">${escapeHtml(ctaLabel)}</a>
        </p>
        <p style="margin:0 0 12px;font-size:12px;color:#8f96a8;">Se o botão não abrir, copie e cole este link no navegador:</p>
        <p style="margin:0 0 20px;font-size:12px;word-break:break-all;"><a href="${escapeHtml(ctaUrl)}" style="color:#8b7dff;">${escapeHtml(ctaUrl)}</a></p>
        <hr style="border:none;border-top:1px solid #252a35;margin:20px 0;" />
        <p style="margin:0;font-size:12px;color:#6e7588;">${escapeHtml(footer)}</p>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function createMailer({ env = process.env, log = console.log, fetchImpl = fetch } = {}) {
  const resendKey = (env.RESEND_API_KEY || '').trim();
  const smtpHost = (env.SMTP_HOST || '').trim();
  const smtpPort = Number(env.SMTP_PORT || 587);
  const smtpSecure = env.SMTP_SECURE === 'true' || env.SMTP_SECURE === '1' || smtpPort === 465;
  const smtpUser = (env.SMTP_USER || '').trim();
  const smtpPass = (env.SMTP_PASS || '').trim();
  const from = (env.MAIL_FROM || smtpUser || 'Discordia <onboarding@resend.dev>').trim();

  let transport = null;
  if (!resendKey && smtpHost) {
    transport = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpSecure,
      ...(smtpUser ? { auth: { user: smtpUser, pass: smtpPass } } : {}),
    });
  }

  const provider = resendKey ? 'resend' : transport ? 'smtp' : 'none';
  const configured = provider !== 'none';

  async function send({ to, subject, html, text }) {
    if (provider === 'resend') {
      const res = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${resendKey}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ from, to: [to], subject, html, text }),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`Resend HTTP ${res.status}: ${errText.slice(0, 200)}`);
      }
      return { delivered: true, provider: 'resend' };
    }

    if (provider === 'smtp') {
      await transport.sendMail({ from, to, subject, html, text });
      return { delivered: true, provider: 'smtp' };
    }

    log(`[email] (sem provedor configurado) Para: ${to} | Assunto: ${subject}\n${text}`);
    return { delivered: false, provider: 'none' };
  }

  return {
    configured,
    provider,
    send,
    async sendPasswordReset({ to, name, url }) {
      const subject = 'Redefinir sua senha do Discordia';
      const html = layoutHtml({
        title: subject,
        preview: 'Use este link para criar uma nova senha no Discordia.',
        greeting: `Oi, ${name}!`,
        body: 'Recebemos um pedido para redefinir a senha da sua conta no Discordia. Clique no botão abaixo para escolher uma nova senha. Este link vale por 1 hora.',
        ctaLabel: 'Redefinir senha',
        ctaUrl: url,
        footer: 'Se você não pediu isso, pode ignorar este e-mail com segurança.',
      });
      const text = `Oi, ${name}!\n\nRecebemos um pedido para redefinir sua senha no Discordia.\nAbra este link (válido por 1 hora):\n${url}\n\nSe não foi você, ignore este e-mail.`;
      return send({ to, subject, html, text });
    },
    async sendEmailVerification({ to, name, url }) {
      const subject = 'Confirme seu e-mail no Discordia';
      const html = layoutHtml({
        title: subject,
        preview: 'Confirme seu endereço de e-mail no Discordia.',
        greeting: `Bem-vindo(a), ${name}!`,
        body: 'Sua conta no Discordia foi criada. Clique no botão abaixo para confirmar seu e-mail (isso ajuda na recuperação de conta).',
        ctaLabel: 'Confirmar e-mail',
        ctaUrl: url,
        footer: 'Este link vale por 24 horas. Se não reconhece esta conta, ignore este e-mail.',
      });
      const text = `Bem-vindo(a), ${name}!\n\nConfirme seu e-mail no Discordia pelo link abaixo (válido por 24 horas):\n${url}`;
      return send({ to, subject, html, text });
    },
  };
}

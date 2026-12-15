import nodemailer from 'nodemailer';
import { env, features, isProd } from '../config/env';
import { logger } from './logger';

export interface OutboxEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
  sentAt: string;
}

/** Without SMTP, emails are captured here (dev/test only) and logged to the console. */
export const devOutbox: OutboxEmail[] = [];

const transport = features.smtp
  ? nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
    })
  : null;

const layout = (title: string, body: string, cta?: { label: string; url: string }) => `<!doctype html>
<html><body style="margin:0;background:#f4f4f7;font-family:Inter,Segoe UI,Arial,sans-serif;color:#111827">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 12px">
<table width="520" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:14px;padding:32px">
<tr><td style="font-size:20px;font-weight:700;color:#4f46e5">LinkNova</td></tr>
<tr><td style="padding-top:20px;font-size:18px;font-weight:600">${title}</td></tr>
<tr><td style="padding-top:12px;font-size:14px;line-height:1.6;color:#374151">${body}</td></tr>
${cta ? `<tr><td style="padding-top:24px"><a href="${cta.url}" style="background:#4f46e5;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600;display:inline-block">${cta.label}</a></td></tr>
<tr><td style="padding-top:16px;font-size:12px;color:#6b7280">Or paste this link into your browser:<br>${cta.url}</td></tr>` : ''}
</table></td></tr></table></body></html>`;

export async function sendEmail(to: string, subject: string, text: string, html: string) {
  if (transport) {
    await transport.sendMail({ from: env.EMAIL_FROM, to, subject, text, html });
    return;
  }
  if (isProd) {
    logger.error('SMTP not configured in production — email not sent', { to, subject });
    return;
  }
  devOutbox.unshift({ to, subject, text, html, sentAt: new Date().toISOString() });
  devOutbox.splice(50);
  logger.info('email (dev outbox)', { to, subject, text });
}

export const emails = {
  verify: (to: string, name: string, url: string) =>
    sendEmail(
      to,
      'Verify your LinkNova email',
      `Hi ${name}, verify your email: ${url}`,
      layout('Confirm your email address', `Hi ${escapeHtml(name)}, thanks for signing up. Confirm your email to start creating links. This link expires in 24 hours.`, {
        label: 'Verify email',
        url,
      }),
    ),
  reset: (to: string, name: string, url: string) =>
    sendEmail(
      to,
      'Reset your LinkNova password',
      `Hi ${name}, reset your password: ${url} (expires in 1 hour). If you did not request this, ignore this email.`,
      layout('Reset your password', `Hi ${escapeHtml(name)}, we received a request to reset your password. This link expires in 1 hour. If you didn't ask for this, you can ignore this email.`, {
        label: 'Reset password',
        url,
      }),
    ),
};

export function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

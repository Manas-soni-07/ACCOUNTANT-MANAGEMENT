import nodemailer, { Transporter } from 'nodemailer';
import { env } from '../config/env';
import { logger } from '../utils/logger';

let cachedTransporter: Transporter | null = null;

export function isEmailDeliveryConfigured(): boolean {
  return Boolean(env.SMTP_USER && env.SMTP_PASS);
}

function getTransporter(): Transporter {
  if (!cachedTransporter) {
    cachedTransporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      auth: {
        user: env.SMTP_USER,
        pass: env.SMTP_PASS,
      },
    });
  }
  return cachedTransporter;
}

export async function sendLoginOtpEmail(params: {
  to: string;
  recipientName: string;
  otp: string;
  expiresMinutes: number;
}): Promise<void> {
  if (!isEmailDeliveryConfigured()) {
    throw new Error(
      'Email OTP service is not configured. Set SMTP_USER and SMTP_PASS environment variables.'
    );
  }

  const from = env.EMAIL_FROM || `AccountPro <${env.SMTP_USER}>`;
  const subject = `Your AccountPro Login OTP (${params.otp})`;
  const safeName = params.recipientName
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  const text = [
    `Hello ${params.recipientName},`,
    '',
    `Your AccountPro login verification code is: ${params.otp}`,
    '',
    `This code expires in ${params.expiresMinutes} minutes.`,
    'Do not share this code with anyone.',
    '',
    'If you did not request this login code, you can safely ignore this email.',
  ].join('\n');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; border: 1px solid #E2E8F0; border-radius: 12px; background: #FFFFFF; color: #0F172A;">
      <div style="font-size: 12px; font-weight: 700; letter-spacing: 1px; color: #1D4ED8; text-transform: uppercase;">AccountPro Security</div>
      <h2 style="margin: 8px 0 12px 0; font-size: 20px; color: #0F2942;">Login Verification Code</h2>
      <p style="font-size: 14px; color: #334155; line-height: 1.5; margin: 0 0 16px 0;">
        Hello <strong>${safeName}</strong>,<br/>
        Use the 6-digit OTP below to sign in to your AccountPro workspace:
      </p>
      <div style="background: #EFF6FF; border: 1.5px solid #93C5FD; border-radius: 10px; padding: 16px; text-align: center; margin-bottom: 16px;">
        <span style="font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #0F2942;">${params.otp}</span>
      </div>
      <p style="font-size: 12.5px; color: #64748B; line-height: 1.5; margin: 0;">
        This code expires in <strong>${params.expiresMinutes} minutes</strong>. Never share your OTP with anyone. If you did not request this login, please ignore this email.
      </p>
    </div>
  `;

  try {
    await getTransporter().sendMail({
      from,
      to: params.to,
      subject,
      text,
      html,
    });
    // Never log the OTP code itself
    logger.info('Login OTP email dispatched', {
      provider: 'smtp',
    });
  } catch (err) {
    logger.error('Failed to send login OTP email', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    throw err;
  }
}

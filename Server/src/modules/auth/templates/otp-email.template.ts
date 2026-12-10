import { OtpPurpose } from '../schemas/otp-verification.schema';

interface OtpEmailInput {
  brand: string;
  code: string;
  purpose: OtpPurpose;
  recipient: string;
  expiresInMinutes: number;
}

interface OtpEmail {
  subject: string;
  text: string;
  html: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Table layout + inline styles only: Gmail, Outlook and Apple Mail ignore <style> blocks and flexbox.
export function buildOtpEmail(input: OtpEmailInput): OtpEmail {
  const isLogin = input.purpose === OtpPurpose.LOGIN;
  const brand = escapeHtml(input.brand);
  const recipient = escapeHtml(input.recipient);
  const initial = brand.charAt(0).toUpperCase() || 'E';
  const year = new Date().getFullYear();

  const subject = isLogin
    ? `${input.code} is your ${input.brand} sign-in code`
    : `${input.code} is your ${input.brand} verification code`;
  const heading = isLogin ? 'Confirm it’s you' : 'Verify your email';
  const intro = isLogin
    ? `Someone is signing in to your ${brand} account. Enter this code to continue:`
    : `Welcome to ${brand}! Enter this code to verify your email and finish creating your account:`;
  const safetyNote = isLogin
    ? 'Didn’t try to sign in? Someone may know your password — change it as soon as possible. Never share this code with anyone, including our team.'
    : 'Didn’t create an account? You can safely ignore this email. Never share this code with anyone.';

  const text = [
    `${heading}`,
    '',
    isLogin
      ? `Your ${input.brand} sign-in code is: ${input.code}`
      : `Your ${input.brand} verification code is: ${input.code}`,
    `It expires in ${input.expiresInMinutes} minutes.`,
    '',
    safetyNote,
  ].join('\n');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f1f3f9;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#f1f3f9;">
    Your code is ${input.code}. It expires in ${input.expiresInMinutes} minutes.
  </div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f1f3f9;">
    <tr>
      <td align="center" style="padding:40px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;">

          <tr>
            <td align="center" style="padding-bottom:24px;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td width="36" height="36" align="center" valign="middle" style="width:36px;height:36px;background-color:#4f46e5;border-radius:10px;font-family:Arial,Helvetica,sans-serif;font-size:18px;font-weight:700;color:#ffffff;">${initial}</td>
                  <td style="padding-left:10px;font-family:Arial,Helvetica,sans-serif;font-size:18px;font-weight:700;color:#111827;">${brand}</td>
                </tr>
              </table>
            </td>
          </tr>

          <tr>
            <td style="background-color:#ffffff;border-radius:16px;border:1px solid #e5e7eb;overflow:hidden;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr><td height="4" style="height:4px;line-height:4px;font-size:0;background-color:#4f46e5;">&nbsp;</td></tr>
                <tr>
                  <td style="padding:36px 32px 8px 32px;font-family:Arial,Helvetica,sans-serif;">
                    <h1 style="margin:0 0 12px 0;font-size:22px;line-height:30px;font-weight:700;color:#111827;">${heading}</h1>
                    <p style="margin:0;font-size:15px;line-height:24px;color:#4b5563;">${intro}</p>
                  </td>
                </tr>
                <tr>
                  <td align="center" style="padding:24px 32px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#eef2ff;border:1px dashed #a5b4fc;border-radius:12px;">
                      <tr>
                        <td align="center" style="padding:22px 12px 6px 12px;font-family:'Courier New',Courier,monospace;font-size:38px;line-height:44px;font-weight:700;letter-spacing:10px;color:#3730a3;">${input.code}</td>
                      </tr>
                      <tr>
                        <td align="center" style="padding:0 12px 18px 12px;font-family:Arial,Helvetica,sans-serif;font-size:13px;color:#6366f1;">Expires in ${input.expiresInMinutes} minutes</td>
                      </tr>
                    </table>
                  </td>
                </tr>
                <tr>
                  <td style="padding:0 32px 32px 32px;font-family:Arial,Helvetica,sans-serif;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f9fafb;border-radius:10px;">
                      <tr>
                        <td style="padding:14px 16px;font-size:13px;line-height:20px;color:#6b7280;">
                          <strong style="color:#374151;">Security tip:</strong> ${safetyNote}
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr>
            <td align="center" style="padding:24px 16px 0 16px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:18px;color:#9ca3af;">
              This email was sent to ${recipient} because a code was requested for this address.<br>
              &copy; ${year} ${brand}. All rights reserved.
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, text, html };
}

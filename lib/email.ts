const escapes: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function isEmail(value: unknown): value is string {
  return typeof value === "string" && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, character => escapes[character]);
}

export function portalUrl(path: string) {
  return new URL(path, process.env.GLORY_HOUSE_PORTAL_URL || "https://admin.glory-house.online");
}

export async function sendGloryHouseEmail(message: {
  to: string;
  subject: string;
  title: string;
  paragraphs: string[];
  action?: { label: string; url: URL };
  secondaryAction?: { label: string; url: URL };
  idempotencyKey: string;
}) {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error("Configuration Resend manquante.");
  const paragraphs = message.paragraphs.map(line => `<p style="margin:0 0 16px;line-height:1.6">${escapeHtml(line)}</p>`).join("");
  const action = message.action && `<p style="margin:24px 0 8px"><a style="display:inline-block;background:#9f252c;color:#fff;padding:12px 18px;border-radius:6px;text-decoration:none;font-weight:bold" href="${escapeHtml(message.action.url.href)}">${escapeHtml(message.action.label)}</a></p>`;
  const secondaryAction = message.secondaryAction && `<p style="margin:12px 0 0;line-height:1.6"><a style="color:#123a7a;font-weight:bold" href="${escapeHtml(message.secondaryAction.url.href)}">${escapeHtml(message.secondaryAction.label)}</a></p>`;
  const html = `<!doctype html><html lang="fr"><body style="margin:0;background:#f3f5f9;font-family:Arial,sans-serif;color:#172d4d"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:12px;overflow:hidden"><tr><td style="background:#123a7a;color:#fff;padding:22px 26px;font-size:21px;font-weight:bold"><span style="display:inline-block;background:#9f252c;color:#fff;border-radius:8px;padding:8px 12px;margin-right:10px">G</span> Glory House</td></tr><tr><td style="padding:26px"><h1 style="font-size:23px;margin:0 0 18px">${escapeHtml(message.title)}</h1>${paragraphs}${action || ""}${secondaryAction || ""}</td></tr><tr><td style="padding:18px 26px;background:#eef2f8;font-size:13px;color:#42546e">Complexe scolaire Glory House · Kinshasa</td></tr></table></td></tr></table></body></html>`;
  const text = [message.title, ...message.paragraphs, message.action?.url.href, message.secondaryAction && `${message.secondaryAction.label}: ${message.secondaryAction.url.href}`].filter(Boolean).join("\n\n");
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": message.idempotencyKey },
    body: JSON.stringify({ from: "Glory House <notifications@email.glory-house.online>", to: [message.to], subject: message.subject, html, text }),
    signal: AbortSignal.timeout(10_000)
  });
  if (!response.ok) throw new Error(`Envoi Resend refusé (${response.status}).`);
}

export async function sendLoginCodeEmail(to: string, code: string) {
  const safeCode = escapeHtml(code);
  const html = `<!doctype html><html lang="fr"><body style="margin:0;background:#f3f5f9;font-family:Arial,sans-serif;color:#172d4d"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:12px;overflow:hidden"><tr><td style="background:#123a7a;color:#fff;padding:22px 26px;font-size:21px;font-weight:bold"><span style="display:inline-block;background:#9f252c;color:#fff;border-radius:8px;padding:8px 12px;margin-right:10px">G</span> Glory House</td></tr><tr><td style="padding:26px"><h1 style="font-size:23px;margin:0 0 18px">Code de connexion</h1><p style="line-height:1.6">Saisissez ce code dans le portail Glory House pour terminer votre connexion. Il expire dans dix minutes.</p><p style="background:#eef2f8;border-radius:8px;padding:16px;text-align:center;font-size:30px;font-weight:bold;letter-spacing:7px">${safeCode}</p><p style="line-height:1.6">Si vous n’êtes pas à l’origine de cette demande, ignorez ce message.</p></td></tr><tr><td style="padding:18px 26px;background:#eef2f8;font-size:13px;color:#42546e">Complexe scolaire Glory House · Kinshasa</td></tr></table></td></tr></table></body></html>`;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: "Glory House <notifications@email.glory-house.online>",
      to: [to],
      subject: "Votre code de connexion Glory House",
      html,
      text: `Votre code de connexion Glory House est ${code}. Il expire dans dix minutes.`
    }),
    signal: AbortSignal.timeout(10_000)
  });
  if (!response.ok) throw new Error(`Envoi Resend refusé (${response.status}).`);
}

export async function sendPasswordRecoveryCodeEmail(to: string, code: string) {
  const safeCode = escapeHtml(code);
  const html = `<!doctype html><html lang="fr"><body style="margin:0;background:#f3f5f9;font-family:Arial,sans-serif;color:#172d4d"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:12px;overflow:hidden"><tr><td style="background:#123a7a;color:#fff;padding:22px 26px;font-size:21px;font-weight:bold"><span style="display:inline-block;background:#9f252c;color:#fff;border-radius:8px;padding:8px 12px;margin-right:10px">G</span> Glory House</td></tr><tr><td style="padding:26px"><h1 style="font-size:23px;margin:0 0 18px">Réinitialisation du mot de passe</h1><p style="line-height:1.6">Saisissez ce code sur le portail Glory House pour choisir un nouveau mot de passe. Il expire dans dix minutes.</p><p style="background:#eef2f8;border-radius:8px;padding:16px;text-align:center;font-size:30px;font-weight:bold;letter-spacing:7px">${safeCode}</p><p style="line-height:1.6">Si vous n’êtes pas à l’origine de cette demande, ignorez ce message. Votre mot de passe ne changera pas.</p></td></tr><tr><td style="padding:18px 26px;background:#eef2f8;font-size:13px;color:#42546e">Complexe scolaire Glory House · Kinshasa</td></tr></table></td></tr></table></body></html>`;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: "Glory House <notifications@email.glory-house.online>",
      to: [to],
      subject: "Votre code de réinitialisation Glory House",
      html,
      text: `Votre code de réinitialisation Glory House est ${code}. Il expire dans dix minutes.`
    }),
    signal: AbortSignal.timeout(10_000)
  });
  if (!response.ok) throw new Error(`Envoi Resend refusé (${response.status}).`);
}

/**
 * External form capture — POST /f/:publicKey (Phase 2 Slice 1).
 *
 * The key in the URL is a CaptureSource public key, never the workspace id:
 * the old /f/:workspaceId endpoint was unauthenticated, unlimited, created a
 * duplicate contact per submit, and returned the contactId (an oracle). Now:
 *  - unknown key -> 404; a key that is a workspace id (legacy URL) -> 410
 *    with a migration message pointing at Settings -> Lead Capture;
 *  - optional secret: when the source has one, the caller must send
 *    x-capture-secret (or an x-capture-signature HMAC over the raw body);
 *  - origin allowlist enforced when configured;
 *  - honeypot field (`company_website` / `_hp`) filled -> recorded as spam,
 *    generic success, no contact created;
 *  - field validation + length caps; email or phone required;
 *  - dedupe through the capture spine (one contact/task/trigger);
 *  - generic success response — no contactId, no duplicate signal.
 * Rate limiting is applied at mount time in server.ts.
 */
import { Request, Response } from 'express';
import { db } from '../../infrastructure/database/client.js';
import {
  captureLead,
  normalizeEmail,
  normalizePhone,
  parseAllowedOrigins,
  recordSpamCapture,
  verifyCaptureSecret,
} from '../services/capture/capture.service.js';

const MAX_FIELD = 200;
const MAX_MESSAGE = 2000;

function str(raw: unknown, max = MAX_FIELD): string | null {
  if (typeof raw !== 'string') return null;
  const v = raw.trim();
  return v ? v.slice(0, max) : null;
}

export const formCaptureWebhook = async (req: Request, res: Response) => {
  try {
    const publicKey = req.params.publicKey || (req.params as any).workspaceId;
    if (!publicKey) {
      res.status(400).json({ error: 'Missing capture key' });
      return;
    }

    const source = await db.captureSource.findUnique({ where: { publicKey } });
    if (!source) {
      // Legacy URL shape: /f/<workspaceId>. Say so plainly instead of
      // silently capturing into the workspace with no key at all.
      const legacyWorkspace = await db.workspace.findUnique({
        where: { id: publicKey },
        select: { id: true },
      }).catch(() => null);
      if (legacyWorkspace) {
        res.status(410).json({
          error: 'This form URL is outdated. Open Settings, Lead Capture, and replace it with your capture link (it contains a key, not your workspace id).',
        });
        return;
      }
      res.status(404).json({ error: 'Capture link not found' });
      return;
    }
    if (!source.enabled) {
      res.status(410).json({ error: 'This capture link is turned off.' });
      return;
    }

    // Origin allowlist (only when the business configured one). Server-side
    // callers send no Origin and are governed by the secret instead; a
    // browser Origin that is present but not allowed is rejected.
    const allowedOrigins = parseAllowedOrigins(source.allowedOriginsJson);
    const origin = req.headers.origin;
    if (allowedOrigins.length > 0 && origin && !allowedOrigins.includes(origin)) {
      res.status(403).json({ error: 'Origin not allowed for this capture link.' });
      return;
    }

    // Optional secret / HMAC signature.
    if (source.secretHash) {
      const rawBody = (req as any).rawBody as Buffer | undefined;
      const ok = verifyCaptureSecret(
        source.secretHash,
        {
          secret: (req.headers['x-capture-secret'] as string) || null,
          signature: (req.headers['x-capture-signature'] as string) || null,
        },
        rawBody ?? (req.body ? JSON.stringify(req.body) : null),
      );
      if (!ok) {
        res.status(401).json({ error: 'Invalid or missing capture secret.' });
        return;
      }
    }

    const body = (req.body && typeof req.body === 'object') ? req.body : {};

    // Honeypot: a field real visitors never see/fill. Bots fill everything.
    if (str(body.company_website) || str(body._hp) || str(body.honeypot)) {
      await recordSpamCapture({
        workspaceId: source.workspaceId,
        source,
        kind: source.kind === 'qr' ? 'qr' : 'form',
        email: body.email,
        referrer: (req.headers.referer as string) || null,
      });
      res.status(200).json({ success: true });
      return;
    }

    const email = normalizeEmail(body.email);
    const phone = normalizePhone(body.phone);
    if (body.email && !email) {
      res.status(400).json({ error: 'A valid email address is required.' });
      return;
    }
    if (!email && !phone) {
      res.status(400).json({ error: 'An email address or phone number is required.' });
      return;
    }

    const utm: Record<string, unknown> = {};
    for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content']) {
      if (body[key]) utm[key] = body[key];
      else if (req.query[key]) utm[key] = req.query[key];
    }

    await captureLead({
      workspaceId: source.workspaceId,
      source,
      kind: source.kind === 'qr' ? 'qr' : 'form',
      firstName: str(body.firstName, 80),
      lastName: str(body.lastName, 80),
      name: str(body.name, 120),
      email,
      phone,
      utm,
      referrer: str(body.referrer, 500) || (req.headers.referer as string) || null,
      metadata: str(body.message, MAX_MESSAGE) ? { message: str(body.message, MAX_MESSAGE) } : null,
    });

    // Generic success: no contactId, no accepted/duplicate distinction.
    res.status(200).json({ success: true });
  } catch (error) {
    console.error('[Form Capture Webhook] Error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

const escHtml = (v: string) => v.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
export const formCapturePage = async (req: Request, res: Response) => {
  const source = await db.captureSource.findUnique({ where: { publicKey: req.params.publicKey }, include: { workspace: { select: { name: true } } } }).catch(() => null);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  if (!source) return res.status(404).send('<!doctype html><title>Not found</title><p>This link is not available.</p>');
  if (!source.enabled) return res.status(410).send('<!doctype html><title>Unavailable</title><p>This form is turned off.</p>');
  if (source.secretHash) return res.status(410).send('<!doctype html><title>Unavailable</title><p>This form accepts submissions from the business website only.</p>');
  const title = escHtml(source.label || source.workspace?.name || 'Contact us');
  return res.send(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>body{font-family:system-ui,sans-serif;max-width:520px;margin:40px auto;padding:0 20px;color:#111}label{display:block;margin:14px 0 4px;font-weight:600}input,textarea{width:100%;padding:10px;border:1px solid #ccc;border-radius:8px;box-sizing:border-box}button{margin-top:18px;padding:11px 18px;border:0;border-radius:8px;background:#111;color:#fff;cursor:pointer}.hp{position:absolute;left:-9999px}</style></head><body><h1>${title}</h1><form id="f"><label>Name<input name="name" autocomplete="name"></label><label>Email<input name="email" type="email" autocomplete="email"></label><label>Phone<input name="phone" autocomplete="tel"></label><label>Message<textarea name="message" rows="4"></textarea></label><input class="hp" name="company_website" tabindex="-1" autocomplete="off"><button>Send</button><p id="m" role="status"></p></form><script>
document.getElementById('f').addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.target);const body=Object.fromEntries(fd.entries());const q=new URLSearchParams(location.search);for(const k of ['utm_source','utm_medium','utm_campaign','utm_term','utm_content'])if(q.get(k))body[k]=q.get(k);body.referrer=document.referrer||undefined;const r=await fetch(location.pathname,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});document.getElementById('m').textContent=r.ok?'Thanks — your message was received.':'Something went wrong. Please check your email or phone and try again.';if(r.ok)e.target.reset();});
</script></body></html>`);
};

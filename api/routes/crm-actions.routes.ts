import express from 'express';
import twilio from 'twilio';
import { db } from '../../infrastructure/database/client.js';
import { recomputeLeadScore } from '../services/crm.service.js';
import { assertEmailRecipientNotDnd, ContactDndError } from '../services/contact-guard.service.js';

const router = express.Router();

function getTwilioClient() {
  if (!process.env.TWILIO_ACCOUNT_SID || !process.env.TWILIO_AUTH_TOKEN) {
    throw new Error('Twilio is not configured. Set TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN.');
  }
  return twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
}

// POST /api/crm/actions/sms
router.post('/sms', (req,res,next)=>{ if(process.env.ENABLE_SMS!=='true') return res.status(410).json({error:'SMS is not available at launch.'}); next(); }, async (req, res) => {
  try {
    const { contactId, message } = req.body;

    const contact = await db.contact.findFirst({ where: { id: contactId, workspaceId: req.workspaceId } });
    if (!contact || !contact.phone) {
      return res.status(400).json({ error: 'Contact not found or missing phone number' });
    }

    const twilioClient = getTwilioClient();
    const twilioPhone = process.env.TWILIO_PHONE_NUMBER!;
    const twilioResponse = await twilioClient.messages.create({
      body: message,
      from: twilioPhone,
      to: contact.phone,
    });

    const event = await db.contactEvent.create({
      data: {
        contactId,
        type: 'sms',
        title: 'Outbound SMS',
        content: message,
        metadataJson: JSON.stringify({ twilioMessageId: twilioResponse.sid, status: twilioResponse.status }),
      },
    });

    await db.contact.update({ where: { id: contactId }, data: { lastContactedAt: new Date() } });

    // Lead scoring (item 7): an outbound touch is a recency signal.
    recomputeLeadScore(contactId, req.workspaceId).catch(() => {});

    res.json({ success: true, event });
  } catch (err: any) {
    console.error('Twilio SMS Error:', err);
    res.status(500).json({ error: 'Failed to send SMS', details: err.message });
  }
});

// POST /api/crm/actions/email
router.post('/email', async (req, res) => {
  try {
    const { contactId, subject, body } = req.body;

    const contact = await db.contact.findFirst({ where: { id: contactId, workspaceId: req.workspaceId } });
    if (!contact || !contact.email) {
      return res.status(400).json({ error: 'Contact not found or missing email address' });
    }

    // Do Not Contact (Unified slice C): refuse before Gmail is touched;
    // nothing is sent and no event is recorded.
    try {
      await assertEmailRecipientNotDnd(req.workspaceId!, { contact, contactId, email: contact.email });
    } catch (dndErr: any) {
      if (dndErr instanceof ContactDndError) return res.status(400).json({ error: dndErr.message, code: dndErr.code });
      throw dndErr;
    }

    const gmailConn = await db.channelConnection.findFirst({
      where: { workspaceId: req.workspaceId, provider: 'gmail', isActive: true },
    });

    if (!gmailConn) {
      return res.status(400).json({ error: 'No active Gmail connection found. Please connect your Gmail in Settings.' });
    }

    const { sendGmailMessage } = await import('../services/channels/gmail.service.js');
    const plainText = body.replace(/<[^>]*>?/gm, '').trim();

    const result = await sendGmailMessage(
      gmailConn.id,
      contact.email,
      subject,
      plainText,
      undefined,
      body,
      'Stone AIO'
    );

    const event = await db.contactEvent.create({
      data: {
        contactId,
        type: 'email',
        title: `Email: ${subject}`,
        content: body,
        metadataJson: JSON.stringify({ messageId: result.messageId, status: 'sent', provider: 'gmail' }),
      },
    });

    await db.contact.update({ where: { id: contactId }, data: { lastContactedAt: new Date() } });

    // Lead scoring (item 7): an outbound touch is a recency signal.
    recomputeLeadScore(contactId, req.workspaceId).catch(() => {});

    res.json({ success: true, event });
  } catch (err: any) {
    console.error('Gmail Email Error:', err);
    res.status(500).json({ error: 'Failed to send Email', details: err.message });
  }
});

// POST /api/crm/actions/notes
router.post('/notes', async (req, res) => {
  try {
    const { contactId, note } = req.body;
    const contact = await db.contact.findFirst({ where: { id: contactId, workspaceId: req.workspaceId } });
    if (!contact) {
      return res.status(404).json({ error: 'Contact not found in this workspace' });
    }
    const event = await db.contactEvent.create({
      data: { contactId, type: 'note', title: 'Internal Note', content: note },
    });
    res.json({ success: true, event });
  } catch (err: any) {
    console.error('Note Error:', err);
    res.status(500).json({ error: 'Failed to save note', details: err.message });
  }
});

export default router;

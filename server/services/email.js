import nodemailer from 'nodemailer'
import db from '../db/client.js'

function isResendConfigured() {
  return Boolean(process.env.RESEND_API_KEY)
}

function isSmtpConfigured() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS)
}

export function isEmailConfigured() {
  return isResendConfigured() || isSmtpConfigured()
}

function getTransporter() {
  if (!isSmtpConfigured()) return null
  const port = parseInt(process.env.SMTP_PORT || '587', 10)
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: process.env.SMTP_SECURE === 'true' || port === 465,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  })
}

export function getEmailServiceInfo() {
  const resend = isResendConfigured()
  const smtp = isSmtpConfigured()
  const configured = resend || smtp
  return {
    configured,
    provider: resend ? 'resend' : smtp ? 'smtp' : null,
    host: smtp ? process.env.SMTP_HOST : null,
    from: configured
      ? (process.env.EMAIL_FROM || process.env.SMTP_FROM || process.env.SMTP_USER || 'Portfolio <onboarding@resend.dev>')
      : null,
    notifyTo: process.env.NOTIFY_EMAIL || process.env.ADMIN_EMAIL || process.env.SMTP_USER || null,
    reason: configured
      ? null
      : 'Set RESEND_API_KEY or SMTP_HOST/SMTP_USER/SMTP_PASS to enable email notifications.',
  }
}

async function getNotificationSettings() {
  try {
    const rows = await db.all(
      "SELECT key, value FROM site_settings WHERE key IN ('notify_email', 'notify_on_contact', 'notify_on_chat_start', 'notify_on_chat_message')"
    )
    const map = {}
    for (const r of rows) map[r.key] = r.value
    return {
      notifyEmail: map.notify_email || process.env.NOTIFY_EMAIL || process.env.ADMIN_EMAIL || process.env.SMTP_USER || '',
      notifyOnContact: map.notify_on_contact !== '0',
      notifyOnChatStart: map.notify_on_chat_start !== '0',
      notifyOnChatMessage: map.notify_on_chat_message === '1', // default false to avoid spam on every message
    }
  } catch {
    return {
      notifyEmail: process.env.NOTIFY_EMAIL || process.env.ADMIN_EMAIL || process.env.SMTP_USER || '',
      notifyOnContact: true,
      notifyOnChatStart: true,
      notifyOnChatMessage: false,
    }
  }
}

async function hasAlreadyNotified(eventType, referenceId) {
  try {
    const existing = await db.get(
      "SELECT id FROM notification_logs WHERE event_type = ? AND reference_id = ? AND status = 'sent'",
      [eventType, String(referenceId)]
    )
    return Boolean(existing)
  } catch {
    return false
  }
}

async function logNotification({ eventType, referenceId, recipient, status, attempts = 1, errorMessage = null }) {
  try {
    await db.run(
      'INSERT INTO notification_logs (event_type, reference_id, recipient, channel, status, attempts, error_message) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [eventType, String(referenceId), recipient || '', 'email', status, attempts, errorMessage]
    )
  } catch (err) {
    console.warn('[Email Service] Could not write notification_logs:', err.message)
  }
}

async function sendViaProvider({ to, subject, html, text, replyTo }) {
  const from =
    process.env.EMAIL_FROM ||
    process.env.SMTP_FROM ||
    process.env.SMTP_USER ||
    'Portfolio <onboarding@resend.dev>'

  if (isResendConfigured()) {
    const payload = { from, to: Array.isArray(to) ? to : [to], subject, html, text }
    if (replyTo) payload.reply_to = replyTo
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    })
    if (!res.ok) {
      const errText = await res.text().catch(() => '')
      throw new Error(`Resend HTTP ${res.status}: ${errText.slice(0, 200)}`)
    }
    return await res.json()
  }

  const transporter = getTransporter()
  if (!transporter) {
    throw new Error('No email provider configured')
  }
  return await transporter.sendMail({ from, to, subject, html, text, replyTo })
}

async function sendWithRetry({ eventType, referenceId, to, subject, html, text, replyTo }) {
  if (!isEmailConfigured()) {
    await logNotification({ eventType, referenceId, recipient: to, status: 'skipped', errorMessage: 'not_configured' })
    return { sent: false, reason: 'not_configured' }
  }
  if (!to) {
    await logNotification({ eventType, referenceId, recipient: '', status: 'skipped', errorMessage: 'no_recipient' })
    return { sent: false, reason: 'no_recipient' }
  }
  if (await hasAlreadyNotified(eventType, referenceId)) {
    return { sent: true, deduplicated: true }
  }

  const maxAttempts = 2
  let lastError = null
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await sendViaProvider({ to, subject, html, text, replyTo })
      await logNotification({ eventType, referenceId, recipient: to, status: 'sent', attempts: attempt })
      return { sent: true, attempts: attempt }
    } catch (err) {
      lastError = err
      console.warn(`[Email Service] Attempt ${attempt}/${maxAttempts} failed for ${eventType}:`, err.message)
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 800))
      }
    }
  }

  await logNotification({
    eventType,
    referenceId,
    recipient: to,
    status: 'failed',
    attempts: maxAttempts,
    errorMessage: lastError?.message || 'Unknown error',
  })
  return { sent: false, reason: 'send_failed', error: lastError?.message }
}

function getAdminUrl(sectionPath) {
  const base = (process.env.SITE_URL || process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'http://localhost:3000').replace(/\/$/, '')
  return `${base}${sectionPath}`
}

export async function sendNewMessageNotification(messageRecord) {
  const settings = await getNotificationSettings()
  if (!settings.notifyOnContact) {
    return { sent: false, reason: 'disabled_in_settings' }
  }
  const refId = messageRecord.message_uid || messageRecord.id
  const adminLink = getAdminUrl('/admin/messages')
  const subject = `[Portfolio Contact] ${messageRecord.subject} — from ${messageRecord.name}`
  const text = [
    `New contact message received on your portfolio:`,
    `Name: ${messageRecord.name}`,
    `Email: ${messageRecord.email}`,
    `Subject: ${messageRecord.subject}`,
    `Date: ${messageRecord.created_at || new Date().toISOString()}`,
    ``,
    messageRecord.message,
    ``,
    `View in Admin Panel: ${adminLink}`,
  ].join('\n')

  const html = `
    <div style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:20px;border:1px solid #e5e7eb;border-radius:8px;">
      <h2 style="margin-top:0;color:#111827;">New Contact Form Submission</h2>
      <p><strong>From:</strong> ${messageRecord.name} (${messageRecord.email})</p>
      <p><strong>Subject:</strong> ${messageRecord.subject}</p>
      <p><strong>Date:</strong> ${messageRecord.created_at || new Date().toISOString()}</p>
      <div style="background:#f9fafb;padding:14px;border-radius:6px;white-space:pre-wrap;margin:16px 0;">${messageRecord.message}</div>
      <a href="${adminLink}" style="display:inline-block;background:#2563eb;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;">View in Admin Panel</a>
    </div>
  `

  return sendWithRetry({
    eventType: 'contact_message',
    referenceId: refId,
    to: settings.notifyEmail,
    subject,
    html,
    text,
    replyTo: messageRecord.email,
  })
}

export async function sendNewChatConversationNotification(conversation, firstMessage) {
  const settings = await getNotificationSettings()
  if (!settings.notifyOnChatStart) {
    return { sent: false, reason: 'disabled_in_settings' }
  }
  const adminLink = getAdminUrl('/admin/chat-conversations')
  const visitorLabel = conversation.visitor_name || conversation.visitor_id
  const subject = `[Portfolio Chatbot] New conversation from ${visitorLabel}`
  const text = [
    `A visitor started a new chatbot conversation:`,
    `Visitor: ${visitorLabel}`,
    conversation.visitor_email ? `Email: ${conversation.visitor_email}` : null,
    `Date: ${conversation.started_at || new Date().toISOString()}`,
    `Message: ${firstMessage}`,
    ``,
    `View in Admin Panel: ${adminLink}`,
  ]
    .filter(Boolean)
    .join('\n')

  const html = `
    <div style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:20px;border:1px solid #e5e7eb;border-radius:8px;">
      <h2 style="margin-top:0;color:#111827;">New Chatbot Conversation</h2>
      <p><strong>Visitor:</strong> ${visitorLabel}</p>
      ${conversation.visitor_email ? `<p><strong>Email:</strong> ${conversation.visitor_email}</p>` : ''}
      <p><strong>Started:</strong> ${conversation.started_at || new Date().toISOString()}</p>
      <div style="background:#f9fafb;padding:14px;border-radius:6px;white-space:pre-wrap;margin:16px 0;">${firstMessage}</div>
      <a href="${adminLink}" style="display:inline-block;background:#2563eb;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;">Open Chat Conversations</a>
    </div>
  `

  return sendWithRetry({
    eventType: 'chat_new_conversation',
    referenceId: conversation.conversation_uid,
    to: settings.notifyEmail,
    subject,
    html,
    text,
  })
}

export async function sendNewChatMessageNotification(conversation, messageRecord) {
  const settings = await getNotificationSettings()
  if (!settings.notifyOnChatMessage) {
    return { sent: false, reason: 'disabled_in_settings' }
  }
  const adminLink = getAdminUrl('/admin/chat-conversations')
  const visitorLabel = conversation.visitor_name || conversation.visitor_id
  const subject = `[Portfolio Chatbot] New message from ${visitorLabel}`
  const text = [
    `New visitor message in existing conversation:`,
    `Visitor: ${visitorLabel}`,
    `Message: ${messageRecord.content}`,
    ``,
    `View in Admin Panel: ${adminLink}`,
  ].join('\n')

  return sendWithRetry({
    eventType: 'chat_new_message',
    referenceId: `${conversation.conversation_uid}:${messageRecord.id}`,
    to: settings.notifyEmail,
    subject,
    html: `<p><strong>Visitor:</strong> ${visitorLabel}</p><p>${messageRecord.content}</p><p><a href="${adminLink}">View in Admin Panel</a></p>`,
    text,
  })
}

export async function sendReplyEmail({ to, subject, body, inReplyToName }) {
  if (!isEmailConfigured()) {
    return { sent: false, reason: 'not_configured' }
  }
  try {
    await sendViaProvider({
      to,
      subject: subject.startsWith('Re:') ? subject : `Re: ${subject}`,
      text: body,
      html: `<div style="font-family:sans-serif;white-space:pre-wrap;">${body}</div>`,
    })
    return { sent: true }
  } catch (err) {
    return { sent: false, reason: 'send_failed', error: err.message }
  }
}

import crypto from 'crypto'
import db from '../db/client.js'

/**
 * Persistent rate-limiting and duplicate-submission check backed by `rate_limits` table.
 */
export async function validateSubmissionSpam(clientIp, email, messageText) {
  const now = Date.now()

  try {
    // 1. Duplicate check (same email + same message prefix within 60 seconds)
    const dupHash = crypto
      .createHash('sha256')
      .update(`${email.toLowerCase()}_${messageText.trim().slice(0, 60)}`)
      .digest('hex')
      .slice(0, 24)
    const dupKey = `dup:${dupHash}`

    const existingDup = await db.get('SELECT reset_at FROM rate_limits WHERE key = ?', [dupKey])
    if (existingDup && Number(existingDup.reset_at) > now) {
      return {
        allowed: false,
        reason: 'Duplicate message detected. Please wait a moment before sending again.',
      }
    }

    // 2. IP rate limit: max 5 submissions per 10 minutes
    const ipKey = `contact_ip:${clientIp}`
    const ipRow = await db.get('SELECT count, reset_at FROM rate_limits WHERE key = ?', [ipKey])
    if (ipRow && Number(ipRow.reset_at) > now) {
      if (Number(ipRow.count) >= 5) {
        return {
          allowed: false,
          reason: 'Too many messages sent recently. Please wait a few minutes before trying again.',
        }
      }
      await db.run('UPDATE rate_limits SET count = count + 1 WHERE key = ?', [ipKey])
    } else {
      await db.run(
        `INSERT INTO rate_limits (key, count, reset_at) VALUES (?, 1, ?)
         ON CONFLICT (key) DO UPDATE SET count = 1, reset_at = EXCLUDED.reset_at`,
        [ipKey, now + 10 * 60 * 1000]
      )
    }

    // Record duplicate guard for 60s
    await db.run(
      `INSERT INTO rate_limits (key, count, reset_at) VALUES (?, 1, ?)
       ON CONFLICT (key) DO UPDATE SET count = 1, reset_at = EXCLUDED.reset_at`,
      [dupKey, now + 60 * 1000]
    )

    return { allowed: true }
  } catch (err) {
    console.warn('[Storage Service] Rate limit check warning:', err.message)
    return { allowed: true }
  }
}

export async function saveMessage({ name, email, subject, message, clientIp }) {
  const messageUid = `msg_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`
  const cleanName = name.trim()
  const cleanEmail = email.trim().toLowerCase()
  const cleanSubject = subject.trim()
  const cleanMessage = message.trim()
  const createdAt = new Date().toISOString()

  const result = await db.run(
    `INSERT INTO contact_messages
      (message_uid, name, email, subject, message, status, client_ip, email_status, whatsapp_status, created_at)
     VALUES (?, ?, ?, ?, ?, 'unread', ?, 'pending', 'pending', ?)`,
    [messageUid, cleanName, cleanEmail, cleanSubject, cleanMessage, clientIp || '', createdAt]
  )

  try {
    await db.run(
      'INSERT INTO activity_logs (action, entity_type, entity_id, summary) VALUES (?, ?, ?, ?)',
      ['contact_received', 'contact_message', messageUid, `New contact message from ${cleanName}: "${cleanSubject}"`]
    )
  } catch {}

  return {
    id: result.lastInsertRowid || messageUid,
    message_uid: messageUid,
    name: cleanName,
    email: cleanEmail,
    subject: cleanSubject,
    message: cleanMessage,
    status: 'unread',
    created_at: createdAt,
  }
}

export async function updateMessageNotificationStatus(idOrUid, { emailStatus, whatsappStatus }) {
  try {
    await db.run(
      `UPDATE contact_messages
       SET email_status = COALESCE(?, email_status),
           whatsapp_status = COALESCE(?, whatsapp_status)
       WHERE message_uid = ? OR CAST(id AS TEXT) = ?`,
      [emailStatus || null, whatsappStatus || null, String(idOrUid), String(idOrUid)]
    )
  } catch (err) {
    console.warn('[Storage Service] Could not update notification status:', err.message)
  }
}

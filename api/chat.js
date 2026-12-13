import crypto from 'crypto'
import db from '../server/db/client.js'
import {
  answerPortfolioQuestion,
  buildSystemInstruction,
  loadPortfolioKnowledge,
} from '../server/services/portfolioKnowledge.js'
import {
  sendNewChatConversationNotification,
  sendNewChatMessageNotification,
} from '../server/services/email.js'

function normaliseBody(req) {
  if (!req.body) return {}
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body) } catch { return {} }
  }
  return req.body
}

export default async function handler(req, res) {
  // GET /api/chat?conversationId=...&visitorId=... -> restore conversation history
  if (req.method === 'GET') {
    try {
      const conversationUid = String(req.query?.conversationId || '').trim()
      const visitorId = String(req.query?.visitorId || '').trim()
      if (!conversationUid && !visitorId) {
        return res.status(400).json({ error: 'conversationId or visitorId is required' })
      }

      const conv = conversationUid
        ? await db.get('SELECT * FROM chat_conversations WHERE conversation_uid = ?', [conversationUid])
        : await db.get(
            "SELECT * FROM chat_conversations WHERE visitor_id = ? AND status != 'archived' ORDER BY last_activity_at DESC LIMIT 1",
            [visitorId]
          )

      if (!conv) {
        return res.json({ conversation: null, messages: [] })
      }

      const messages = await db.all(
        'SELECT id, sender_type, content, provider, created_at FROM chat_messages WHERE conversation_id = ? ORDER BY created_at ASC, id ASC',
        [conv.id]
      )

      return res.json({
        conversation: {
          conversationId: conv.conversation_uid,
          visitorId: conv.visitor_id,
          status: conv.status,
          startedAt: conv.started_at,
          lastActivityAt: conv.last_activity_at,
        },
        messages: messages.map((m) => ({
          id: m.id,
          sender: m.sender_type === 'visitor' ? 'user' : m.sender_type === 'owner' ? 'owner' : 'bot',
          text: m.content,
          createdAt: m.created_at,
        })),
      })
    } catch (err) {
      console.error('[Chat API] History load error:', err)
      return res.status(500).json({ error: 'Failed to load chat history.' })
    }
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', ['GET', 'POST'])
    return res.status(405).json({ error: `Method ${req.method} not allowed` })
  }

  try {
    const body = normaliseBody(req)
    const {
      message,
      history = [],
      visitorId: rawVisitorId,
      conversationId: rawConversationId,
      visitorName,
      visitorEmail,
    } = body

    if (!message || typeof message !== 'string' || !message.trim()) {
      return res.status(400).json({ error: 'Message cannot be empty.' })
    }
    if (message.length > 1500) {
      return res.status(400).json({ error: 'Please keep your question under 1500 characters.' })
    }

    const cleanMessage = message.trim()
    const visitorId =
      rawVisitorId && typeof rawVisitorId === 'string' && rawVisitorId.trim()
        ? rawVisitorId.trim().slice(0, 80)
        : `vis_${crypto.randomBytes(6).toString('hex')}`

    // Load or create conversation in persistent DB
    let conv = null
    let isNewConversation = false

    if (rawConversationId && typeof rawConversationId === 'string' && rawConversationId.trim()) {
      conv = await db.get('SELECT * FROM chat_conversations WHERE conversation_uid = ?', [
        rawConversationId.trim(),
      ])
    }

    if (!conv) {
      isNewConversation = true
      const conversationUid = `conv_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`
      const nowIso = new Date().toISOString()
      const insertRes = await db.run(
        `INSERT INTO chat_conversations
          (conversation_uid, visitor_id, visitor_name, visitor_email, status, unread_count, message_count, last_message_preview, started_at, last_activity_at)
         VALUES (?, ?, ?, ?, 'active', 0, 0, ?, ?, ?)`,
        [
          conversationUid,
          visitorId,
          visitorName ? String(visitorName).trim().slice(0, 120) : null,
          visitorEmail ? String(visitorEmail).trim().slice(0, 200) : null,
          cleanMessage.slice(0, 140),
          nowIso,
          nowIso,
        ]
      )
      conv = await db.get('SELECT * FROM chat_conversations WHERE id = ?', [insertRes.lastInsertRowid])
    }

    // Save visitor message
    const visitorMsgRes = await db.run(
      'INSERT INTO chat_messages (conversation_id, sender_type, content, is_read) VALUES (?, ?, ?, 0)',
      [conv.id, 'visitor', cleanMessage]
    )
    const visitorMsgId = visitorMsgRes.lastInsertRowid

    // Generate reply
    let knowledge = null
    try {
      knowledge = await loadPortfolioKnowledge()
    } catch (err) {
      console.error('[Chat API] Could not load portfolio knowledge:', err.message)
    }

    let replyText = ''
    let provider = 'knowledge-engine'

    if (knowledge?.settings?.chatbot_enabled === '0') {
      replyText =
        'The portfolio assistant is currently disabled. Please contact Urooj directly by email or WhatsApp.'
      provider = 'disabled'
    } else {
      const safeHistory = Array.isArray(history)
        ? history
            .filter((item) => item && typeof (item.content || item.text) === 'string')
            .slice(-6)
            .map((item) => ({
              role: item.role === 'model' || item.sender === 'bot' ? 'model' : 'user',
              content: String(item.content || item.text).slice(0, 2000),
            }))
        : []

      const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY
      if (geminiKey && knowledge) {
        try {
          const contents = safeHistory.map((item) => ({
            role: item.role,
            parts: [{ text: item.content }],
          }))
          contents.push({ role: 'user', parts: [{ text: cleanMessage }] })

          const model = process.env.GEMINI_MODEL || 'gemini-2.0-flash'
          const geminiEndpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiKey}`

          const response = await fetch(geminiEndpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              systemInstruction: {
                parts: [{ text: buildSystemInstruction(knowledge) }],
              },
              contents,
              generationConfig: {
                temperature: 0.3,
                maxOutputTokens: 900,
              },
            }),
          })

          if (response.ok) {
            const data = await response.json()
            const aiReply = data?.candidates?.[0]?.content?.parts
              ?.map((part) => part.text)
              .filter(Boolean)
              .join('')
            if (aiReply && aiReply.trim()) {
              replyText = aiReply.trim()
              provider = `gemini:${model}`
            }
          }
        } catch (geminiError) {
          console.warn('[Chat API] Gemini request failed, using knowledge engine:', geminiError.message)
        }
      }

      if (!replyText) {
        replyText = answerPortfolioQuestion(cleanMessage, knowledge)
        provider = 'knowledge-engine'
      }
    }

    // Save assistant reply
    await db.run(
      'INSERT INTO chat_messages (conversation_id, sender_type, content, provider, is_read) VALUES (?, ?, ?, ?, 1)',
      [conv.id, 'assistant', replyText, provider]
    )

    // Update conversation metadata
    await db.run(
      `UPDATE chat_conversations
       SET message_count = message_count + 2,
           unread_count = unread_count + 1,
           last_message_preview = ?,
           last_activity_at = ?,
           updated_at = ?
       WHERE id = ?`,
      [cleanMessage.slice(0, 140), new Date().toISOString(), new Date().toISOString(), conv.id]
    )

    // Log activity & send email notification (non-blocking best-effort)
    try {
      if (isNewConversation) {
        await db.run(
          'INSERT INTO activity_logs (action, entity_type, entity_id, summary) VALUES (?, ?, ?, ?)',
          ['chat_started', 'chat_conversation', conv.conversation_uid, `New chatbot conversation from ${conv.visitor_name || visitorId}`]
        )
        await sendNewChatConversationNotification(conv, cleanMessage)
      } else {
        await sendNewChatMessageNotification(conv, { id: visitorMsgId, content: cleanMessage })
      }
    } catch (notifyErr) {
      console.warn('[Chat API] Notification warning:', notifyErr.message)
    }

    return res.status(200).json({
      reply: replyText,
      provider,
      conversationId: conv.conversation_uid,
      visitorId,
      messageId: visitorMsgId,
    })
  } catch (err) {
    console.error('[Chat API] Error:', err)
    return res.status(500).json({ error: 'Something went wrong while processing your message.' })
  }
}

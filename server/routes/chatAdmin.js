import { Router } from 'express'
import db from '../db/client.js'

const router = Router()

// GET /api/admin/chat-conversations
router.get('/', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim().toLowerCase()
    const status = String(req.query.status || 'all').toLowerCase()
    const unreadOnly = req.query.unread === 'true' || req.query.unread === '1'
    const sort = req.query.sort === 'oldest' ? 'ASC' : 'DESC'

    const conditions = []
    const params = []

    if (status !== 'all' && ['active', 'closed', 'archived'].includes(status)) {
      conditions.push('status = ?')
      params.push(status)
    }
    if (unreadOnly) {
      conditions.push('unread_count > 0')
    }
    if (q) {
      conditions.push(
        '(LOWER(COALESCE(visitor_name, \'\')) LIKE ? OR LOWER(COALESCE(visitor_email, \'\')) LIKE ? OR LOWER(visitor_id) LIKE ? OR LOWER(COALESCE(last_message_preview, \'\')) LIKE ?)'
      )
      const like = `%${q}%`
      params.push(like, like, like, like)
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
    const conversations = await db.all(
      `SELECT * FROM chat_conversations ${whereClause} ORDER BY last_activity_at ${sort}, id ${sort}`,
      params
    )

    const unreadRow = await db.get(
      'SELECT COUNT(*) as count FROM chat_conversations WHERE unread_count > 0'
    )
    const totalRow = await db.get('SELECT COUNT(*) as count FROM chat_conversations')

    res.json({
      conversations,
      unread_conversations: Number(unreadRow?.count || 0),
      total_conversations: Number(totalRow?.count || 0),
    })
  } catch (err) {
    console.error('[Chat Admin] List error:', err)
    res.status(500).json({ error: 'Failed to load chat conversations.' })
  }
})

// GET /api/admin/chat-conversations/:id
router.get('/:id', async (req, res) => {
  try {
    const id = req.params.id
    const conv = await db.get(
      'SELECT * FROM chat_conversations WHERE conversation_uid = ? OR CAST(id AS TEXT) = ?',
      [id, id]
    )
    if (!conv) {
      return res.status(404).json({ error: 'Conversation not found.' })
    }

    if (req.query.markRead !== '0' && Number(conv.unread_count) > 0) {
      await db.run('UPDATE chat_conversations SET unread_count = 0 WHERE id = ?', [conv.id])
      await db.run('UPDATE chat_messages SET is_read = 1 WHERE conversation_id = ?', [conv.id])
      conv.unread_count = 0
    }

    const messages = await db.all(
      'SELECT * FROM chat_messages WHERE conversation_id = ? ORDER BY created_at ASC, id ASC',
      [conv.id]
    )

    res.json({ conversation: conv, messages })
  } catch (err) {
    console.error('[Chat Admin] Detail error:', err)
    res.status(500).json({ error: 'Failed to load conversation details.' })
  }
})

// PATCH /api/admin/chat-conversations/:id
router.patch('/:id', async (req, res) => {
  try {
    const id = req.params.id
    const conv = await db.get(
      'SELECT * FROM chat_conversations WHERE conversation_uid = ? OR CAST(id AS TEXT) = ?',
      [id, id]
    )
    if (!conv) {
      return res.status(404).json({ error: 'Conversation not found.' })
    }

    const { status, mark_read } = req.body || {}
    if (status && ['active', 'closed', 'archived'].includes(status)) {
      await db.run('UPDATE chat_conversations SET status = ?, updated_at = ? WHERE id = ?', [
        status,
        new Date().toISOString(),
        conv.id,
      ])
    }
    if (mark_read === true) {
      await db.run('UPDATE chat_conversations SET unread_count = 0 WHERE id = ?', [conv.id])
      await db.run('UPDATE chat_messages SET is_read = 1 WHERE conversation_id = ?', [conv.id])
    } else if (mark_read === false) {
      await db.run('UPDATE chat_conversations SET unread_count = 1 WHERE id = ?', [conv.id])
    }

    const updated = await db.get('SELECT * FROM chat_conversations WHERE id = ?', [conv.id])
    res.json({ conversation: updated })
  } catch (err) {
    console.error('[Chat Admin] Update error:', err)
    res.status(500).json({ error: 'Failed to update conversation.' })
  }
})

// POST /api/admin/chat-conversations/:id/reply
router.post('/:id/reply', async (req, res) => {
  try {
    const id = req.params.id
    const { content } = req.body || {}
    if (!content || typeof content !== 'string' || !content.trim()) {
      return res.status(400).json({ error: 'Reply content cannot be empty.' })
    }

    const conv = await db.get(
      'SELECT * FROM chat_conversations WHERE conversation_uid = ? OR CAST(id AS TEXT) = ?',
      [id, id]
    )
    if (!conv) {
      return res.status(404).json({ error: 'Conversation not found.' })
    }

    const cleanContent = content.trim()
    const nowIso = new Date().toISOString()
    const msgRes = await db.run(
      'INSERT INTO chat_messages (conversation_id, sender_type, content, provider, is_read, created_at) VALUES (?, ?, ?, ?, 1, ?)',
      [conv.id, 'owner', cleanContent, 'admin-owner', nowIso]
    )

    await db.run(
      `UPDATE chat_conversations
       SET message_count = message_count + 1,
           unread_count = 0,
           last_message_preview = ?,
           last_activity_at = ?,
           updated_at = ?
       WHERE id = ?`,
      [cleanContent.slice(0, 140), nowIso, nowIso, conv.id]
    )

    const message = await db.get('SELECT * FROM chat_messages WHERE id = ?', [msgRes.lastInsertRowid])
    res.status(201).json({ message })
  } catch (err) {
    console.error('[Chat Admin] Reply error:', err)
    res.status(500).json({ error: 'Failed to send reply.' })
  }
})

// DELETE /api/admin/chat-conversations/:id
router.delete('/:id', async (req, res) => {
  try {
    const id = req.params.id
    const conv = await db.get(
      'SELECT * FROM chat_conversations WHERE conversation_uid = ? OR CAST(id AS TEXT) = ?',
      [id, id]
    )
    if (!conv) {
      return res.status(404).json({ error: 'Conversation not found.' })
    }

    await db.run('DELETE FROM chat_messages WHERE conversation_id = ?', [conv.id])
    await db.run('DELETE FROM chat_conversations WHERE id = ?', [conv.id])
    res.json({ success: true })
  } catch (err) {
    console.error('[Chat Admin] Delete error:', err)
    res.status(500).json({ error: 'Failed to delete conversation.' })
  }
})

export default router

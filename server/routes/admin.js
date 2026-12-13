import { Router } from 'express'
import path from 'path'
import { requireAuth } from '../middleware/auth.js'
import { uploadImage, uploadDoc } from '../middleware/upload.js'
import { uploadFileBuffer } from '../services/fileStorage.js'
import { getEmailServiceInfo, sendReplyEmail } from '../services/email.js'
import db from '../db/client.js'

const router = Router()
router.use(requireAuth)

function parseJson(value, fallback = []) {
  try {
    return typeof value === 'string' ? JSON.parse(value) : (value ?? fallback)
  } catch {
    return fallback
  }
}

async function listProjects(req, res) {
  const rows = await db.all('SELECT * FROM projects ORDER BY category, display_order ASC, id ASC')
  res.json(rows.map(row => ({ ...row, technologies: parseJson(row.technologies) })))
}

function changed(result) {
  return Number(result?.changes || result?.rowCount || 0)
}

router.get('/stats', async (req, res) => {
  try {
    const [projects, skills, experience, education, documents, certificates, services, knowledge, messages, unread] =
      await Promise.all([
        db.get('SELECT COUNT(*) AS count FROM projects'),
        db.get('SELECT COUNT(*) AS count FROM skills'),
        db.get('SELECT COUNT(*) AS count FROM experience'),
        db.get('SELECT COUNT(*) AS count FROM education'),
        db.get('SELECT COUNT(*) AS count FROM documents'),
        db.get('SELECT COUNT(*) AS count FROM certificates'),
        db.get('SELECT COUNT(*) AS count FROM services'),
        db.get('SELECT COUNT(*) AS count FROM chatbot_knowledge'),
        db.get('SELECT COUNT(*) AS count FROM contact_messages'),
        db.get("SELECT COUNT(*) AS count FROM contact_messages WHERE status = 'unread'"),
      ])
    const n = row => Number(row?.count || 0)
    res.json({
      total_projects: n(projects),
      published_projects: n(await db.get('SELECT COUNT(*) AS count FROM projects WHERE published = 1')),
      total_skills: n(skills),
      total_experience: n(experience),
      total_education: n(education),
      total_documents: n(documents),
      published_documents: n(await db.get('SELECT COUNT(*) AS count FROM documents WHERE published = 1')),
      total_certificates: n(certificates),
      total_services: n(services),
      total_chatbot_entries: n(knowledge),
      unpublished_projects: n(projects) - n(await db.get('SELECT COUNT(*) AS count FROM projects WHERE published = 1')),
      total_messages: n(messages),
      unread_messages: n(unread),
    })
  } catch (err) {
    res.status(err.status || 500).json({ error: err.status === 503 ? 'Portfolio database temporarily unavailable.' : 'Failed to load dashboard statistics.' })
  }
})

router.get('/stats/:segment', async (req, res) => {
  const segment = String(req.params.segment).toLowerCase()
  if (!['career', 'freelance'].includes(segment)) return res.status(400).json({ error: 'segment must be career or freelance.' })
  try {
    const column = `show_in_${segment}`
    const total = await db.get(`SELECT COUNT(*) AS count FROM projects WHERE ${column} = 1`)
    const published = await db.get(`SELECT COUNT(*) AS count FROM projects WHERE ${column} = 1 AND published = 1`)
    res.json({
      total_projects: Number(total.count),
      published_projects: Number(published.count),
    })
  } catch (err) {
    res.status(err.status || 500).json({ error: err.status === 503 ? 'Portfolio database temporarily unavailable.' : 'Failed to load dashboard statistics.' })
  }
})

router.get('/projects', listProjects)
router.post('/projects', async (req, res) => {
  try {
    const b = req.body || {}
    if (!b.title || !b.category) return res.status(400).json({ error: 'Title and category are required.' })
    const slug = (b.slug || b.title).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')
    const r = await db.run(
      `INSERT INTO projects (slug,title,description,category,image,alt_text,live_url,github_url,technologies,featured,display_order,published,show_in_career,show_in_freelance,updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [slug, b.title, b.description || null, b.category, b.image || null, b.alt_text || null, b.live_url || null, b.github_url || null,
       JSON.stringify(b.technologies || []), b.featured ? 1 : 0, b.display_order || 0,
       b.published !== undefined ? (b.published ? 1 : 0) : 1,
       b.show_in_career === undefined ? 1 : (b.show_in_career ? 1 : 0),
       b.show_in_freelance === undefined ? 0 : (b.show_in_freelance ? 1 : 0),
       new Date().toISOString()]
    )
    res.json({ id: r.lastInsertRowid, message: 'Project created.' })
  } catch (err) {
    res.status(err.status || 500).json({ error: err.status === 503 ? 'Portfolio database temporarily unavailable.' : 'Failed to create project.' })
  }
})
router.put('/projects/:id', async (req, res) => {
  try {
    const b = req.body || {}
    if (!b.title || !b.category) return res.status(400).json({ error: 'Title and category are required.' })
    const r = await db.run(
      `UPDATE projects SET title=?,description=?,category=?,image=?,alt_text=?,live_url=?,github_url=?,technologies=?,
       featured=?,display_order=?,published=?,show_in_career=?,show_in_freelance=?,updated_at=? WHERE id=?`,
      [b.title, b.description || null, b.category, b.image || null, b.alt_text || null, b.live_url || null, b.github_url || null,
       JSON.stringify(b.technologies || []), b.featured ? 1 : 0, b.display_order || 0, b.published ? 1 : 0,
       b.show_in_career === undefined ? 1 : (b.show_in_career ? 1 : 0),
       b.show_in_freelance === undefined ? 0 : (b.show_in_freelance ? 1 : 0),
       new Date().toISOString(), req.params.id]
    )
    if (!changed(r)) return res.status(404).json({ error: 'Project not found.' })
    res.json({ message: 'Project updated.' })
  } catch (err) {
    res.status(err.status || 500).json({ error: err.status === 503 ? 'Portfolio database temporarily unavailable.' : 'Failed to update project.' })
  }
})
router.delete('/projects/:id', async (req, res) => {
  try {
    const r = await db.run('DELETE FROM projects WHERE id = ?', [req.params.id])
    if (!changed(r)) return res.status(404).json({ error: 'Project not found.' })
    res.json({ message: 'Project deleted.' })
  } catch (err) {
    res.status(err.status || 500).json({ error: err.status === 503 ? 'Portfolio database temporarily unavailable.' : 'Failed to delete project.' })
  }
})

router.post('/uploads/image', uploadImage.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded.' })
  const folder = String(req.query.folder || 'misc')
  try {
    const uploaded = await uploadFileBuffer({
      buffer: req.file.buffer,
      originalName: req.file.originalname,
      mimeType: req.file.mimetype,
      folder,
    })
    res.json({ url: uploaded.url, filename: uploaded.fileName })
  } catch (err) {
    res.status(503).json({ error: err.message })
  }
})

router.post('/uploads/document', uploadDoc.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded.' })
  const folder = String(req.query.folder || 'documents')
  try {
    const uploaded = await uploadFileBuffer({
      buffer: req.file.buffer,
      originalName: req.file.originalname,
      mimeType: req.file.mimetype,
      folder,
    })
    const ext = path.extname(req.file.originalname).toLowerCase()
    res.json({ url: uploaded.url, filename: req.file.originalname, type: ext === '.pdf' ? 'pdf' : 'image' })
  } catch (err) {
    res.status(503).json({ error: err.message })
  }
})

router.get('/skill-categories', async (req, res) => res.json(await db.all('SELECT * FROM skill_categories ORDER BY display_order ASC')))
router.post('/skill-categories', async (req, res) => {
  const b = req.body || {}
  if (!b.title) return res.status(400).json({ error: 'Title is required.' })
  const key = b.category_key || b.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  const r = await db.run(
    'INSERT INTO skill_categories (category_key,title,description,gradient,icon_name,display_order,published) VALUES (?,?,?,?,?,?,?)',
    [key, b.title, b.description || null, b.gradient || 'from-indigo-500 to-violet-600', b.icon_name || 'Code2', b.display_order || 0, b.published !== undefined ? (b.published ? 1 : 0) : 1]
  )
  res.json({ id: r.lastInsertRowid })
})
router.put('/skill-categories/:id', async (req, res) => {
  const b = req.body || {}
  await db.run('UPDATE skill_categories SET title=?,description=?,gradient=?,icon_name=?,display_order=?,published=? WHERE id=?',
    [b.title, b.description || null, b.gradient, b.icon_name, b.display_order || 0, b.published ? 1 : 0, req.params.id])
  res.json({ message: 'Category updated.' })
})
router.delete('/skill-categories/:id', async (req, res) => {
  await db.run('DELETE FROM skill_categories WHERE id=?', [req.params.id])
  res.json({ message: 'Category deleted.' })
})
router.get('/skills', async (req, res) => {
  const [categories, skills] = await Promise.all([
    db.all('SELECT * FROM skill_categories ORDER BY display_order ASC'),
    db.all('SELECT * FROM skills ORDER BY display_order ASC'),
  ])
  res.json({ categories, skills })
})
router.post('/skills', async (req, res) => {
  const b = req.body || {}
  if (!b.name) return res.status(400).json({ error: 'Name is required.' })
  const r = await db.run('INSERT INTO skills (category_id,name,tag,highlight,display_order,published) VALUES (?,?,?,?,?,?)',
    [b.category_id || null, b.name, b.tag || null, b.highlight ? 1 : 0, b.display_order || 0, b.published !== undefined ? (b.published ? 1 : 0) : 1])
  res.json({ id: r.lastInsertRowid })
})
router.put('/skills/:id', async (req, res) => {
  const b = req.body || {}
  await db.run('UPDATE skills SET category_id=?,name=?,tag=?,highlight=?,display_order=?,published=? WHERE id=?',
    [b.category_id || null, b.name, b.tag || null, b.highlight ? 1 : 0, b.display_order || 0, b.published ? 1 : 0, req.params.id])
  res.json({ message: 'Skill updated.' })
})
router.delete('/skills/:id', async (req, res) => {
  await db.run('DELETE FROM skills WHERE id=?', [req.params.id])
  res.json({ message: 'Skill deleted.' })
})

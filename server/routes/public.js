import { Router } from 'express'
import db from '../db/client.js'

const router = Router()

function parseJson(value, fallback = []) {
  try {
    return typeof value === 'string' ? JSON.parse(value) : (value ?? fallback)
  } catch {
    return fallback
  }
}

async function handle(res, operation) {
  try {
    return res.json(await operation())
  } catch (err) {
    console.error(JSON.stringify({
      level: 'error',
      category: err.code || err.name || 'DatabaseError',
      endpoint: res.req?.originalUrl,
      method: res.req?.method,
      message: err.message,
      timestamp: new Date().toISOString(),
    }))
    const status = err.status || 500
    return res.status(status).json({
      error: status === 503
        ? 'The portfolio database is temporarily unavailable. Please try again.'
        : 'Failed to load portfolio content.',
    })
  }
}

router.get('/projects', async (req, res) => {
  await handle(res, async () => {
    const projects = await db.all(
      `SELECT id, slug, title, description, category, image, alt_text, live_url, github_url,
              technologies, featured, display_order
       FROM projects WHERE published = 1
       ORDER BY category, display_order ASC, id ASC`
    )
    const mapped = projects.map(p => ({ ...p, technologies: parseJson(p.technologies) }))
    return { web: mapped.filter(p => p.category === 'web'), mobile: mapped.filter(p => p.category === 'mobile') }
  })
})

router.get('/projects/all', async (req, res) => {
  await handle(res, async () => {
    const projects = await db.all('SELECT * FROM projects ORDER BY category, display_order ASC, id ASC')
    return projects.map(p => ({ ...p, technologies: parseJson(p.technologies) }))
  })
})

router.get('/freelance-categories', async (req, res) => {
  await handle(res, () => db.all(
    'SELECT id, title, description, icon_name, display_order FROM freelance_categories WHERE published = 1 ORDER BY display_order ASC'
  ))
})

router.get('/skills', async (req, res) => {
  await handle(res, async () => {
    const categories = await db.all(
      'SELECT id, category_key, title, description, gradient, icon_name, display_order FROM skill_categories WHERE published = 1 ORDER BY display_order ASC'
    )
    const skills = await db.all(
      'SELECT id, category_id, name, tag, highlight, display_order FROM skills WHERE published = 1 ORDER BY display_order ASC'
    )
    return categories.map(category => ({
      ...category,
      skills: skills.filter(skill => skill.category_id === category.id),
    }))
  })
})

router.get('/experience', async (req, res) => {
  await handle(res, async () => {
    const rows = await db.all('SELECT * FROM experience WHERE published = 1 ORDER BY display_order ASC')
    return rows.map(row => ({
      ...row,
      skills: parseJson(row.skills_list),
      responsibilities: row.responsibilities
        ? row.responsibilities.split(/\r?\n|;/).map(v => v.trim()).filter(Boolean)
        : [],
    }))
  })
})

router.get('/education', async (req, res) => {
  await handle(res, () => db.all('SELECT * FROM education WHERE published = 1 ORDER BY display_order ASC'))
})

router.get('/documents', async (req, res) => {
  await handle(res, () => db.all(
    'SELECT id, title, description, category, version, file_path, filename, display_order FROM documents WHERE published = 1 ORDER BY display_order ASC'
  ))
})

router.get('/certificates', async (req, res) => {
  await handle(res, () => db.all(
    'SELECT id, title, issuer, issue_date, credential_url, description, image_url, display_order FROM certificates WHERE published = 1 ORDER BY display_order ASC'
  ))
})

router.get('/services', async (req, res) => {
  await handle(res, async () => {
    const rows = await db.all('SELECT * FROM services WHERE published = 1 ORDER BY display_order ASC')
    return rows.map(row => ({ ...row, technologies: parseJson(row.technologies) }))
  })
})

router.get('/about', async (req, res) => {
  await handle(res, async () => (await db.get('SELECT * FROM about_content LIMIT 1')) || {})
})

router.get('/contact', async (req, res) => {
  await handle(res, async () => {
    const rows = await db.all(
      'SELECT key, label, value, href, visible FROM contact_info WHERE visible = 1 ORDER BY display_order ASC'
    )
    const result = {}
    rows.forEach(row => { result[row.key] = row })
    return result
  })
})

router.get('/settings', async (req, res) => {
  await handle(res, async () => {
    const rows = await db.all('SELECT key, value FROM site_settings')
    return Object.fromEntries(rows.map(row => [row.key, row.value]))
  })
})

router.get('/chatbot-config', async (req, res) => {
  await handle(res, async () => {
    const rows = await db.all(
      "SELECT key, value FROM site_settings WHERE key IN ('chatbot_enabled','chatbot_greeting','chatbot_suggestions')"
    )
    const settings = Object.fromEntries(rows.map(row => [row.key, row.value]))
    return {
      enabled: settings.chatbot_enabled !== '0',
      greeting: settings.chatbot_greeting || "Hello! I'm Urooj Khadim's portfolio assistant.",
      suggestions: (settings.chatbot_suggestions || '')
        .split(/\r?\n|,/).map(v => v.trim()).filter(Boolean).slice(0, 6),
    }
  })
})

export default router

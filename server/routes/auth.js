// Admin auth routes
import { Router } from 'express'
import { requireAuth } from '../middleware/auth.js'
import { authenticateAdmin } from '../services/authService.js'
import { logApiError } from '../services/apiLogger.js'

const router = Router()

// POST /api/admin/login
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body || {}
    const clientIp = req.ip || req.connection?.remoteAddress || '127.0.0.1'

    const result = await authenticateAdmin({ email, password, clientIp, request: req })
    if (result.status !== 200) {
      return res.status(result.status).json({
        error: result.error,
        ...(result.correlationId ? { correlationId: result.correlationId } : {}),
      })
    }

    res.json(result.data)
  } catch (err) {
    const correlationId = logApiError(req, {
      category: 'AUTH_INTERNAL_ERROR',
      message: 'Admin login failed due to an internal error.',
    })
    res.status(500).json({ error: 'Login failed. Please try again.', correlationId })
  }
})

// GET /api/admin/me
router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.admin })
})

// POST /api/admin/logout (client-side, just confirm)
router.post('/logout', requireAuth, (req, res) => {
  res.json({ success: true })
})

export default router

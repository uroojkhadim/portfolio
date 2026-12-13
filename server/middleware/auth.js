// Auth middleware — verifies JWT Bearer token
import jwt from 'jsonwebtoken'
import { logApiError } from '../services/apiLogger.js'
import { getJwtConfigurationIssues } from '../services/authConfig.js'

export function isAuthConfigured() {
  return getJwtConfigurationIssues().length === 0
}

export function requireAuth(req, res, next) {
  const configIssues = getJwtConfigurationIssues()
  if (configIssues.length > 0) {
    const error = 'Admin authentication is temporarily unavailable due to server configuration.'
    const correlationId = logApiError(req, {
      category: 'AUTH_CONFIGURATION',
      message: configIssues.join('; '),
    })
    res.setHeader('X-Request-ID', correlationId)
    return res.status(503).json({ error, correlationId })
  }

  const authHeader = req.headers['authorization']
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized. Please log in.' })
  }
  const token = authHeader.slice(7)
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET)
    if (decoded.role !== 'admin') {
      return res.status(403).json({ error: 'Admin permission is required.' })
    }
    req.admin = decoded
    next()
  } catch {
    return res.status(401).json({ error: 'Invalid or expired session. Please log in again.' })
  }
}

export function signToken(payload) {
  const configIssues = getJwtConfigurationIssues()
  if (configIssues.length > 0) {
    throw new Error(`Admin authentication is not configured: ${configIssues.join('; ')}`)
  }
  return jwt.sign({ ...payload, role: 'admin' }, process.env.JWT_SECRET, { expiresIn: '24h' })
}

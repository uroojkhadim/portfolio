import bcrypt from 'bcryptjs'
import db from '../db/client.js'
import { isAuthConfigured, signToken } from '../middleware/auth.js'
import { checkRateLimit, recordAttempt, clearLoginAttempts } from '../middleware/rateLimiter.js'
import { logApiError } from './apiLogger.js'

/**
 * Validates admin login credentials against the configured database and/or environment variables.
 * Enforces rate limiting (max 5 attempts per 15 minutes per IP).
 */
export async function authenticateAdmin({ email, password, clientIp = '127.0.0.1', request }) {
  if (!isAuthConfigured()) {
    const error = 'Admin authentication is not configured.'
    const correlationId = logApiError(request, { category: 'AUTH_CONFIGURATION', message: error })
    return { status: 503, error, correlationId }
  }

  if (!email || !password) {
    return { status: 400, error: 'Email and password are required.' }
  }

  const cleanEmail = email.trim().toLowerCase()

  // 1. Rate Limiting Check
  const rateLimit = checkRateLimit(clientIp)
  if (!rateLimit.allowed) {
    return {
      status: 429,
      error: `Too many login attempts. Try again in ${rateLimit.retryAfter} minute(s).`
    }
  }

  // Record this attempt against the IP
  recordAttempt(clientIp)

  // 2. Check Database if available
  let user = null
  try {
    user = await db.get('SELECT * FROM admin_users WHERE email = ?', [cleanEmail])
  } catch (err) {
    console.warn('[Auth Service] Database lookup notice:', err.message)
  }

  // 3. If user is in database, verify password hash
  if (user && user.password_hash) {
    const valid = bcrypt.compareSync(password, user.password_hash)
    if (valid) {
      clearLoginAttempts(clientIp)
      const token = signToken({ id: user.id, email: user.email, name: user.name })
      return {
        status: 200,
        data: { token, user: { id: user.id, email: user.email, name: user.name } }
      }
    }
    return { status: 401, error: 'Invalid email or password.' }
  }

  // 4. Fallback verification against server-side configured admin credentials (e.g. on serverless/Vercel)
  const configuredEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase()
  const configuredHash = process.env.ADMIN_PASSWORD_HASH
  if (configuredEmail && configuredHash && cleanEmail === configuredEmail) {
    if (bcrypt.compareSync(password, configuredHash)) {
      clearLoginAttempts(clientIp)
      const token = signToken({ id: 1, email: configuredEmail, name: 'Urooj Khadim' })
      return {
        status: 200,
        data: { token, user: { id: 1, email: configuredEmail, name: 'Urooj Khadim' } }
      }
    }
  }

  return { status: 401, error: 'Invalid email or password.' }
}

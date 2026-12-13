import bcrypt from 'bcryptjs'
import db from '../db/client.js'
import { signToken } from '../middleware/auth.js'
import { checkRateLimit, recordAttempt, clearLoginAttempts } from '../middleware/rateLimiter.js'
import { logApiError } from './apiLogger.js'
import {
  getAdminCredentialConfigurationIssues,
  getJwtConfigurationIssues,
  isValidAdminEmail,
  isValidBcryptHash,
} from './authConfig.js'

/**
 * Validates admin login credentials against the configured database and/or environment variables.
 * Enforces rate limiting (max 5 attempts per 15 minutes per IP).
 */
export async function authenticateAdmin({ email, password, clientIp = '127.0.0.1', request }) {
  if (typeof email !== 'string' || !email.trim() || typeof password !== 'string' || !password) {
    return { status: 400, error: 'Email and password are required.' }
  }

  const cleanEmail = email.trim().toLowerCase()
  if (!isValidAdminEmail(cleanEmail)) {
    return { status: 400, error: 'Please provide a valid email address.' }
  }

  const jwtConfigurationIssues = getJwtConfigurationIssues()
  if (jwtConfigurationIssues.length > 0) {
    const error = 'Admin authentication is temporarily unavailable due to server configuration.'
    const correlationId = logApiError(request, {
      category: 'AUTH_CONFIGURATION',
      message: jwtConfigurationIssues.join('; '),
    })
    return { status: 503, error, correlationId }
  }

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
  let databaseError = null
  try {
    user = await db.get('SELECT * FROM admin_users WHERE email = ?', [cleanEmail])
  } catch (err) {
    databaseError = err
    logApiError(request, {
      category: err?.code || 'AUTH_DATABASE_LOOKUP',
      message: 'Admin account lookup failed because the database is unavailable.',
    })
  }

  // 3. If user is in the database, verify its password hash.
  if (user) {
    if (!isValidBcryptHash(user.password_hash)) {
      const error = 'The stored admin password hash is invalid.'
      const correlationId = logApiError(request, { category: 'AUTH_CONFIGURATION', message: error })
      return {
        status: 503,
        error: 'Admin authentication is temporarily unavailable due to server configuration.',
        correlationId,
      }
    }

    let valid
    try {
      valid = bcrypt.compareSync(password, user.password_hash)
    } catch {
      const correlationId = logApiError(request, {
        category: 'AUTH_CONFIGURATION',
        message: 'The stored admin password hash could not be verified.',
      })
      return {
        status: 503,
        error: 'Admin authentication is temporarily unavailable due to server configuration.',
        correlationId,
      }
    }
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
  const credentialIssues = getAdminCredentialConfigurationIssues(configuredEmail, configuredHash)

  if (credentialIssues.length === 0 && cleanEmail === configuredEmail) {
    let valid
    try {
      valid = bcrypt.compareSync(password, configuredHash)
    } catch {
      valid = false
    }
    if (valid) {
      clearLoginAttempts(clientIp)
      const token = signToken({ id: 1, email: configuredEmail, name: 'Urooj Khadim' })
      return {
        status: 200,
        data: { token, user: { id: 1, email: configuredEmail, name: 'Urooj Khadim' } }
      }
    }
    return { status: 401, error: 'Invalid email or password.' }
  }

  if (databaseError || credentialIssues.length > 0) {
    const error = databaseError
      ? 'Admin authentication is temporarily unavailable because the account store could not be reached.'
      : 'Admin credentials are not configured.'
    const correlationId = logApiError(request, {
      category: databaseError ? 'AUTH_DATABASE_UNAVAILABLE' : 'AUTH_CONFIGURATION',
      message: databaseError
        ? 'No usable admin account was available after the database lookup failed.'
        : credentialIssues.join('; '),
    })
    return { status: 503, error, correlationId }
  }

  return { status: 401, error: 'Invalid email or password.' }
}

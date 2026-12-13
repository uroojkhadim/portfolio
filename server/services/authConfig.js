const BCRYPT_HASH_PATTERN = /^\$2[aby]\$(0[4-9]|[12]\d|3[01])\$[./A-Za-z0-9]{53}$/
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function getJwtConfigurationIssues(secret = process.env.JWT_SECRET) {
  if (typeof secret !== 'string' || secret.length === 0) {
    return ['JWT_SECRET is missing']
  }
  if (secret.trim().length < 32) {
    return ['JWT_SECRET must contain at least 32 non-whitespace characters']
  }
  return []
}

export function isValidBcryptHash(hash) {
  return typeof hash === 'string' && BCRYPT_HASH_PATTERN.test(hash)
}

export function isValidAdminEmail(email) {
  return typeof email === 'string' && EMAIL_PATTERN.test(email.trim())
}

export function getAdminCredentialConfigurationIssues(
  email = process.env.ADMIN_EMAIL,
  hash = process.env.ADMIN_PASSWORD_HASH
) {
  const issues = []
  if (typeof email !== 'string' || !email.trim()) {
    issues.push('ADMIN_EMAIL is missing')
  } else if (!isValidAdminEmail(email)) {
    issues.push('ADMIN_EMAIL is not a valid email address')
  }
  if (typeof hash !== 'string' || !hash) {
    issues.push('ADMIN_PASSWORD_HASH is missing')
  } else if (!isValidBcryptHash(hash)) {
    issues.push('ADMIN_PASSWORD_HASH is not a valid bcrypt hash')
  }
  return issues
}

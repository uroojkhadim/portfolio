import { randomUUID } from 'node:crypto'

export function logApiError(req, { category, message }) {
  const correlationId = String(
    req?.headers?.['x-vercel-id'] ||
    req?.headers?.['x-request-id'] ||
    randomUUID()
  )

  console.error(JSON.stringify({
    level: 'error',
    endpoint: String(req?.originalUrl || req?.url || '/').split('?')[0],
    method: req?.method || 'UNKNOWN',
    category,
    message,
    timestamp: new Date().toISOString(),
    correlationId,
  }))

  return correlationId
}

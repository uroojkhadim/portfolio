/**
 * Unified Async Database Client
 * - Production / Vercel: PostgreSQL via `pg` (DATABASE_URL / POSTGRES_URL / NEON_DATABASE_URL)
 * - Local dev without DATABASE_URL: SQLite fallback via `better-sqlite3`
 */
import pg from 'pg'
import { POSTGRES_SCHEMA_SQL } from './postgresSchema.js'

const { Pool } = pg

const connectionString =
  process.env.DATABASE_URL ||
  process.env.POSTGRES_URL ||
  process.env.NEON_DATABASE_URL ||
  ''

export const isPostgres = Boolean(connectionString)

/**
 * Convert SQLite-style `?` placeholders to PostgreSQL `$1, $2, ...`
 * Skips `?` inside single-quoted string literals.
 */
function translatePlaceholders(sql) {
  let index = 0
  let inSingleQuote = false
  let out = ''
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i]
    if (ch === "'" && sql[i - 1] !== '\\') {
      inSingleQuote = !inSingleQuote
      out += ch
    } else if (ch === '?' && !inSingleQuote) {
      index += 1
      out += `$${index}`
    } else {
      out += ch
    }
  }
  return out
}

let pool = null
let initPromise = null

export class DatabaseConfigurationError extends Error {
  constructor(message) {
    super(message)
    this.name = 'DatabaseConfigurationError'
    this.status = 503
    this.code = 'DATABASE_NOT_CONFIGURED'
  }
}

export class DatabaseUnavailableError extends Error {
  constructor(message, cause) {
    super(message)
    this.name = 'DatabaseUnavailableError'
    this.status = 503
    this.code = 'DATABASE_UNAVAILABLE'
    this.cause = cause
  }
}

function isTransientDatabaseError(error) {
  const transientCodes = new Set([
    '57P01', '57P02', '57P03', '58000', '08000', '08006', '08001',
    'ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'ENETUNREACH',
  ])
  return transientCodes.has(error?.code)
    || /timeout|connection terminated|not receive a response|too many connections/i.test(error?.message || '')
}

function getPool() {
  if (!pool) {
    const useSsl =
      connectionString.includes('sslmode=require') ||
      connectionString.includes('neon.tech') ||
      connectionString.includes('supabase.co') ||
      process.env.NODE_ENV === 'production' ||
      Boolean(process.env.VERCEL)

    pool = new Pool({
      connectionString,
      ssl: useSsl ? { rejectUnauthorized: false } : false,
      max: process.env.VERCEL ? 5 : 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
      query_timeout: 10000,
      statement_timeout: 10000,
      idle_in_transaction_session_timeout: 10000,
    })
  }
  return pool
}

// Lazy SQLite fallback for local dev without DATABASE_URL
let sqliteDb = null
async function getSqliteDb() {
  if (!sqliteDb) {
    const mod = await import('../db.js')
    sqliteDb = mod.default
  }
  return sqliteDb
}

export async function ensureInitialized() {
  if (!isPostgres) {
    if (process.env.VERCEL) {
      throw new DatabaseConfigurationError(
        'DATABASE_URL is not configured. Vercel serverless functions require a persistent PostgreSQL database (e.g., Neon or Supabase).'
      )
    }
    await getSqliteDb()
    return
  }

  if (!initPromise) {
    initPromise = (async () => {
      const p = getPool()
      await p.query(POSTGRES_SCHEMA_SQL)
    })().catch((err) => {
      initPromise = null
      if (isTransientDatabaseError(err)) {
        throw new DatabaseUnavailableError('The database is temporarily unavailable.', err)
      }
      throw new DatabaseUnavailableError('Database connection or configuration failed.', err)
    })
  }
  return initPromise
}

async function executePostgres(sql, params = []) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await getPool().query(sql, params)
    } catch (err) {
      if (attempt === 0 && isTransientDatabaseError(err)) continue
      if (isTransientDatabaseError(err)) {
        throw new DatabaseUnavailableError('The database is temporarily unavailable.', err)
      }
      throw new DatabaseUnavailableError('Database connection or query failed.', err)
    }
  }
  throw new DatabaseUnavailableError('The database is temporarily unavailable.')
}

export async function query(sql, params = []) {
  await ensureInitialized()
  if (isPostgres) {
    const pgSql = translatePlaceholders(sql)
    return executePostgres(pgSql, params)
  }
  const sdb = await getSqliteDb()
  const stmt = sdb.prepare(sql)
  if (/^\s*(SELECT|PRAGMA|WITH)/i.test(sql)) {
    const rows = stmt.all(...params)
    return { rows, rowCount: rows.length }
  }
  const info = stmt.run(...params)
  return { rows: [], rowCount: info.changes, lastInsertRowid: info.lastInsertRowid }
}

export async function get(sql, params = []) {
  await ensureInitialized()
  if (isPostgres) {
    const pgSql = translatePlaceholders(sql)
    const res = await executePostgres(pgSql, params)
    return res.rows[0] || null
  }
  const sdb = await getSqliteDb()
  return sdb.prepare(sql).get(...params) || null
}

export async function all(sql, params = []) {
  await ensureInitialized()
  if (isPostgres) {
    const pgSql = translatePlaceholders(sql)
    const res = await executePostgres(pgSql, params)
    return res.rows
  }
  const sdb = await getSqliteDb()
  return sdb.prepare(sql).all(...params)
}

export async function run(sql, params = []) {
  await ensureInitialized()
  if (isPostgres) {
    let pgSql = translatePlaceholders(sql)
    const isInsert = /^\s*INSERT\s+/i.test(pgSql)
    const hasReturning = /\bRETURNING\b/i.test(pgSql)
    if (isInsert && !hasReturning) {
      pgSql = `${pgSql.replace(/;\s*$/, '')} RETURNING id`
    }
    const res = await executePostgres(pgSql, params)
    return {
      changes: res.rowCount || 0,
      lastInsertRowid: res.rows?.[0]?.id ?? null,
      rows: res.rows || [],
    }
  }
  const sdb = await getSqliteDb()
  const info = sdb.prepare(sql).run(...params)
  return {
    changes: info.changes,
    lastInsertRowid: info.lastInsertRowid,
    rows: [],
  }
}

export async function transaction(fn) {
  await ensureInitialized()
  if (isPostgres) {
    const client = await getPool().connect()
    try {
      await client.query('BEGIN')
      const tx = {
        get: async (sql, params = []) => {
          const res = await client.query(translatePlaceholders(sql), params)
          return res.rows[0] || null
        },
        all: async (sql, params = []) => {
          const res = await client.query(translatePlaceholders(sql), params)
          return res.rows
        },
        run: async (sql, params = []) => {
          let pgSql = translatePlaceholders(sql)
          if (/^\s*INSERT\s+/i.test(pgSql) && !/\bRETURNING\b/i.test(pgSql)) {
            pgSql = `${pgSql.replace(/;\s*$/, '')} RETURNING id`
          }
          const res = await client.query(pgSql, params)
          return {
            changes: res.rowCount || 0,
            lastInsertRowid: res.rows?.[0]?.id ?? null,
            rows: res.rows || [],
          }
        },
      }
      const result = await fn(tx)
      await client.query('COMMIT')
      return result
    } catch (err) {
      await client.query('ROLLBACK')
      throw err
    } finally {
      client.release()
    }
  }

  const sdb = await getSqliteDb()
  const tx = {
    get: async (sql, params = []) => sdb.prepare(sql).get(...params) || null,
    all: async (sql, params = []) => sdb.prepare(sql).all(...params),
    run: async (sql, params = []) => {
      const info = sdb.prepare(sql).run(...params)
      return { changes: info.changes, lastInsertRowid: info.lastInsertRowid, rows: [] }
    },
  }
  return fn(tx)
}

export default {
  isPostgres,
  ensureInitialized,
  query,
  get,
  all,
  run,
  transaction,
}

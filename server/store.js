import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { seed } from './demo.js'

export const collections = ['permits','plans','progress','inspections','evidence','cases','analyses','integrations','audit']
const storedCollections = [...collections, 'exceptions', 'evidence_folders']
export const roles = ['Administrator','Inspector','Viewer']

export function openStore(directory, { serviceMode = false, administrator } = {}) {
  mkdirSync(directory, { recursive: true })
  const db = new DatabaseSync(join(directory, 'sbcms.sqlite'))
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS buildings (id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
      role TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, secret TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, user_id TEXT REFERENCES users(id), expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    ${storedCollections.map(table => `CREATE TABLE IF NOT EXISTS ${table} (
      id TEXT PRIMARY KEY, building_id TEXT NOT NULL REFERENCES buildings(id), data TEXT NOT NULL
    ); CREATE INDEX IF NOT EXISTS ${table}_building ON ${table}(building_id);`).join('\n')}
  `)

  function insert(table, record) {
    const value = { ...record, id: record.id || randomUUID(), updatedAt: new Date().toISOString() }
    if (table === 'buildings') db.prepare('INSERT INTO buildings VALUES (?, ?)').run(value.id, JSON.stringify(value))
    else db.prepare(`INSERT INTO ${table} VALUES (?, ?, ?)`).run(value.id, value.buildingId, JSON.stringify(value))
    return value
  }

  function update(table, id, record) {
    const value = { ...record, id, updatedAt: new Date().toISOString() }
    db.prepare(`UPDATE ${table} SET data = ? WHERE id = ?`).run(JSON.stringify(value), id)
    return value
  }

  function list(table, buildingId) {
    const rows = buildingId
      ? db.prepare(`SELECT data FROM ${table} WHERE building_id = ? ORDER BY rowid DESC`).all(buildingId)
      : db.prepare(`SELECT data FROM ${table} ORDER BY rowid DESC`).all()
    return rows.map(row => JSON.parse(row.data))
  }

  function get(table, id) {
    const row = db.prepare(`SELECT data FROM ${table} WHERE id = ?`).get(id)
    return row && JSON.parse(row.data)
  }

  function createUser({ name, email, role, password }) {
    const id = randomUUID()
    db.prepare('INSERT INTO users (id, name, email, role, secret) VALUES (?, ?, ?, ?, ?)')
      .run(id, name, email, role, hash(password))
    return id
  }

  function transaction(work) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = work()
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  try {
    const config = db.prepare('SELECT value FROM settings WHERE key = ?')
    const serviceDatabase = config.get('workspace_mode')?.value === 'service'
    if (serviceMode) {
      if (config.get('seeded')) throw new Error('Use a separate SBCMS_DATA directory for the service workspace.')
      if (!serviceDatabase) {
        const email = administrator?.email?.trim().toLowerCase()
        const password = administrator?.password?.trim()
        if (!email || email.length > 200 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !password || password.length < 12 || password.length > 200) {
          throw new Error('Set SBCMS_ADMIN_EMAIL and an SBCMS_ADMIN_PASSWORD of at least 12 characters to create the service workspace.')
        }
        transaction(() => {
          createUser({ name: 'RAJUK Administrator', email, password, role: 'Administrator' })
          db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run('workspace_mode', 'service')
        })
      }
    } else {
      if (serviceDatabase) throw new Error('Set SBCMS_SERVICE_MODE=1 to open this service workspace.')
      seed(db, insert, createUser)
    }
  } catch (error) {
    db.close()
    throw error
  }
  return { db, insert, update, list, get, createUser, transaction }
}

export function hash(password, salt = randomBytes(16).toString('hex')) {
  return salt + ':' + scryptSync(password, salt, 64).toString('hex')
}

export function verify(password, secret) {
  return timingSafeEqual(Buffer.from(hash(password, secret.split(':')[0])), Buffer.from(secret))
}

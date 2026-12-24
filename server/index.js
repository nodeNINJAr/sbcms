import express from 'express'
import multer from 'multer'
import { mkdirSync, unlinkSync, existsSync, openSync, readSync, closeSync, statSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID, randomBytes } from 'node:crypto'
import { openStore, collections, roles, hash, verify } from './store.js'
import { analyze } from './spatial.js'
import { categories, checklist } from './demo.js'
import { simulateAnalysis, simulateIntegration, serviceNames, providers } from './services.js'
import { assert, buildingValues, choice, string, recordValues, construction, compliance, caseStatuses, caseTransitions, inspectionStatuses, reviewStatuses, reinspectionStatuses, permitStatuses } from './validation.js'

const project = fileURLToPath(new URL('../', import.meta.url))
const publicUser = 'id, name, email, role, active'
const writable = ['permits','plans','progress','inspections','cases']
const fileTypes = new Set(['image/jpeg','image/png','image/webp','video/mp4','video/webm','video/quicktime','application/pdf'])
const modelMimes = new Set(['model/gltf-binary','application/octet-stream',''])
const publicEmbedEnabled = () => process.env.SBCMS_PUBLIC_EMBED === '1' || process.argv.includes('--embed')

function isValidGlb(filePath) {
  let fd
  try {
    const size = statSync(filePath).size
    if (size < 12) return false
    const header = Buffer.alloc(12)
    fd = openSync(filePath, 'r')
    if (readSync(fd, header, 0, 12, 0) !== 12) return false
    const magic = header.readUInt32LE(0)
    const version = header.readUInt32LE(4)
    const length = header.readUInt32LE(8)
    // ASCII 'glTF' = 0x46546C67, version 2, declared total byte length matches file size.
    return magic === 0x46546C67 && version === 2 && length === size
  } catch {
    return false
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
}

export function createApp(directory = resolve(project, 'data'), options = {}) {
  const publicEmbed = options.publicEmbed ?? publicEmbedEnabled()
  const frameAncestors = process.env.SBCMS_FRAME_ANCESTORS || "'self'"
  const store = openStore(directory)
  const { db, get, list, insert, update, transaction } = store
  const uploads = join(directory, 'uploads')
  mkdirSync(uploads, { recursive: true })
  const app = express()
  app.disable('x-powered-by')
  app.use((_req, res, next) => {
    res.set('Content-Security-Policy', 'frame-ancestors ' + frameAncestors)
    next()
  })
  app.use(express.json({ limit: '1mb' }))
  const api = express.Router()
  app.use('/api', api)

  const upload = multer({
    storage: multer.diskStorage({ destination: uploads, filename: (_req, _file, done) => done(null, randomUUID()) }),
    limits: { fileSize: 30 * 1024 * 1024, files: 6 },
    fileFilter: (_req, file, done) => done(fileTypes.has(file.mimetype) ? null : Object.assign(new Error('Use a JPEG, PNG, WebP, MP4, MOV, WebM or PDF file.'), { status: 400 }), fileTypes.has(file.mimetype))
  })

  const modelUpload = multer({
    storage: multer.diskStorage({ destination: uploads, filename: (_req, _file, done) => done(null, randomUUID()) }),
    limits: { fileSize: 60 * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, done) => {
      const ok = /\.glb$/i.test(file.originalname || '') && modelMimes.has(file.mimetype)
      done(ok ? null : Object.assign(new Error('Upload a valid binary glTF (.glb) 3D model file.'), { status: 400 }), ok)
    }
  })

  const buildingFor = id => {
    const building = get('buildings', id)
    assert(building, 'Building not found.', 404)
    return building
  }

  api.use((req, _res, next) => {
    const token = req.headers.cookie?.match(/(?:^|;\s*)bw_session=([a-f0-9]{64})(?:;|$)/)?.[1]
    req.token = token
    if (token) req.user = db.prepare('SELECT u.id, u.name, u.email, u.role, u.active FROM users u JOIN sessions s ON s.user_id = u.id WHERE s.id = ? AND s.expires > ? AND u.active = 1').get(token, Date.now())
    next()
  })

  // In public embed mode only the sanitized map feed is readable; all dossiers,
  // records, evidence files, settings and login are blocked server-side.
  if (publicEmbed) api.use((req, res, next) => {
    if (req.method === 'GET' && (req.path === '/public/map' || req.path === '/health')) return next()
    res.status(403).json({ error: 'This is a read-only public map.' })
  })

  function access(admin = false) {
    return (req, _res, next) => {
      assert(req.user, 'Sign in to make changes.', 401)
      assert(admin ? req.user.role === 'Administrator' : req.user.role !== 'Viewer', 'Your role does not have permission for this action.', 403)
      next()
    }
  }

  function audit(buildingId, action, user, details = '') {
    insert('audit', { buildingId, action, actor: user.name, details, date: new Date().toISOString() })
  }

  function saveFiles(req, buildingId, parentType, parentId) {
    return (req.files || []).map(file => insert('evidence', {
      buildingId, parentType, parentId, title: req.body.title?.trim() || file.originalname,
      kind: file.mimetype.startsWith('image/') ? 'Photo' : file.mimetype.startsWith('video/') ? 'Video' : 'Document',
      filename: file.filename, mime: file.mimetype, originalName: file.originalname, simulated: false
    }))
  }

  function withFiles(req, res, action, status = 201) {
    try { res.status(status).json(transaction(action)) }
    catch (error) {
      for (const file of req.files || []) unlinkSync(file.path)
      throw error
    }
  }

  api.post('/login', (req, res) => {
    const email = string(req.body.email, 'Email', false, 200).toLowerCase()
    const password = string(req.body.password, 'Password', false, 200)
    const user = db.prepare('SELECT * FROM users WHERE email = ? AND active = 1').get(email)
    assert(user && verify(password, user.secret), 'Email or password is incorrect.', 401)
    const token = randomBytes(32).toString('hex')
    db.prepare('DELETE FROM sessions WHERE expires < ? OR id = ?').run(Date.now(), req.token || '')
    const maxAge = 8 * 60 * 60 * 1000
    db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(token, user.id, Date.now() + maxAge)
    res.cookie('bw_session', token, { httpOnly: true, sameSite: 'strict', maxAge, secure: req.secure })
    const { secret, ...profile } = user
    res.json(profile)
  })
  api.post('/logout', (req, res) => {
    if (req.token) db.prepare('DELETE FROM sessions WHERE id = ?').run(req.token)
    res.clearCookie('bw_session').json({ ok: true })
  })
  api.get('/session', (req, res) => res.json(req.user || null))

  api.get('/config', (_req, res) => res.json({
    checklist, categories, construction, compliance, caseStatuses, caseTransitions, inspectionStatuses, reviewStatuses, reinspectionStatuses,
    permitStatuses, roles, serviceNames, providers,
    inspectors: db.prepare("SELECT name FROM users WHERE role = 'Inspector' AND active = 1 ORDER BY name").all().map(row => row.name),
    settings: JSON.parse(db.prepare("SELECT value FROM settings WHERE key = 'workspace'").get()?.value || '{"workspace":"Dhaka Monitoring Workspace","timezone":"Asia/Dhaka"}')
  }))
  api.put('/settings', access(true), (req, res) => {
    const value = { workspace: string(req.body.workspace, 'Workspace name', false, 80), timezone: string(req.body.timezone, 'Timezone', false, 80) }
    try { new Intl.DateTimeFormat('en', { timeZone: value.timezone }) }
    catch { assert(false, 'Enter a valid IANA timezone.') }
    db.prepare("INSERT INTO settings VALUES ('workspace', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(value))
    res.json(value)
  })
  api.get('/users', access(true), (_req, res) => res.json(db.prepare(`SELECT ${publicUser} FROM users ORDER BY name`).all()))
  const userValues = body => {
    const email = string(body.email, 'Email', false, 200).toLowerCase()
    assert(/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email), 'Enter a valid email address.')
    return { email, name: string(body.name, 'Name', false, 120), role: choice(body.role, roles, 'role') }
  }
  const userPassword = value => {
    const password = string(value, 'Password', false, 200)
    assert(password.length >= 8, 'Use at least eight password characters.')
    return password
  }
  api.post('/users', access(true), (req, res) => {
    const id = store.createUser({ ...userValues(req.body), password: userPassword(req.body.password) })
    res.status(201).json(db.prepare(`SELECT ${publicUser} FROM users WHERE id = ?`).get(id))
  })
  api.put('/users/:id', access(true), (req, res) => {
    const current = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id)
    assert(current, 'User not found.', 404)
    const { email, name, role } = userValues(req.body)
    const active = req.body.active === false ? 0 : 1
    assert(current.id !== req.user.id || (active && role === 'Administrator'), 'Keep your own administrator account active.')
    const secret = req.body.password ? hash(userPassword(req.body.password)) : current.secret
    transaction(() => {
      db.prepare('UPDATE users SET name = ?, email = ?, role = ?, active = ?, secret = ? WHERE id = ?').run(name, email, role, active, secret, current.id)
      if (secret !== current.secret || !active) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(current.id)
    })
    res.json(db.prepare(`SELECT ${publicUser} FROM users WHERE id = ?`).get(current.id))
  })

  // Minimal allow-listed feed for the read-only iframe map: no permits,
  // inspections, cases, evidence, audit history, staff names or settings.
  api.get('/public/map', (_req, res) => res.json(list('buildings').map(({ id, name, lat, lng, location, compliance, geometry, plotNumber }) => ({ id, name, lat, lng, location, compliance, geometry, plotNumber }))))

  api.get('/buildings', (_req, res) => res.json(list('buildings').sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }))))
  api.post('/buildings', access(), (req, res) => res.status(201).json(transaction(() => {
    const maximum = list('buildings').reduce((max, building) => Math.max(max, Number(building.id.slice(3))), 0)
    assert(req.body.compliance !== 'Confirmed violation', 'Confirm violations through a field-verified compliance case.')
    const building = insert('buildings', { ...buildingValues(req.body), id: 'BW-' + String(maximum + 1).padStart(3, '0') })
    insert('permits', { buildingId: building.id, number: building.permitNumber, date: new Date().toISOString().slice(0, 10), status: 'Draft', notes: '' })
    audit(building.id, 'Building registered', req.user)
    return building
  })))
  api.put('/buildings/:id', access(), (req, res) => res.json(transaction(() => {
    const previous = buildingFor(req.params.id)
    const cases = list('cases', previous.id)
    const hasConfirmed = cases.some(record => record.status === 'Confirmed violation')
    const hasPotential = cases.some(record => record.status === 'Potential deviation')
    const required = hasConfirmed ? 'Confirmed violation' : hasPotential ? 'Needs review' : null
    assert(required ? req.body.compliance === required : req.body.compliance !== 'Confirmed violation', 'Update the active compliance case to change this status.')
    const building = update('buildings', previous.id, buildingValues(req.body, previous))
    const permit = list('permits', building.id)[0]
    if (permit && permit.number !== building.permitNumber) update('permits', permit.id, { ...permit, number: building.permitNumber })
    audit(building.id, 'Building updated', req.user, previous.compliance !== building.compliance ? previous.compliance + ' → ' + building.compliance : '')
    return building
  })))
  api.get('/buildings/:id', (req, res) => {
    const building = buildingFor(req.params.id)
    res.json({ building, analysis: analyze(building), ...Object.fromEntries(collections.map(table => [table, list(table, building.id)])) })
  })
  api.get('/buildings/:id/deviation', (req, res) => res.json(analyze(buildingFor(req.params.id))))

  api.get('/records/:table', (req, res) => {
    assert(collections.includes(req.params.table), 'Record type not found.', 404)
    const id = req.query.buildingId ? buildingFor(req.query.buildingId).id : undefined
    res.json(list(req.params.table, id))
  })

  function saveRecord(table, input, building, user, previous) {
    const values = { ...recordValues(table, input, building, previous), buildingId: building.id }
    if (table === 'cases') {
      const verification = values.verificationId && get('inspections', values.verificationId)
      const followUp = values.reinspectionId && get('inspections', values.reinspectionId)
      if (values.verificationId) assert(verification?.buildingId === building.id, 'Select a verification inspection from this building.')
      if (values.reinspectionId) {
        assert(followUp?.buildingId === building.id && followUp.id !== verification?.id, 'Select a separate follow-up inspection from this building.')
        if (verification) assert(followUp.date >= verification.date, 'The follow-up inspection must be on or after field verification.')
      }
      if (values.inspection === 'Field verified' || ['Confirmed violation','Cleared','Resolved'].includes(values.status)) {
        assert(verification && verification.status !== 'Pending', 'Link a completed field verification inspection.')
      }
      if (['Confirmed violation','Resolved'].includes(values.status)) {
        assert(['Needs review','Failed'].includes(verification.status), 'The verification inspection must document a concern or failed check.')
        assert(values.dueDate >= verification.date, 'The corrective deadline must be on or after field verification.')
      }
      if (values.reinspection === 'Scheduled') assert(followUp, 'Link the scheduled follow-up inspection.')
      if (values.reinspection === 'Completed') assert(followUp && followUp.status !== 'Pending', 'Link a completed follow-up inspection.')
      if (values.status === 'Resolved') assert(followUp.status === 'Passed', 'A passed follow-up inspection is required to resolve the violation.')
    }
    if (table === 'inspections' && previous) {
      for (const record of list('cases', building.id)) {
        if (record.verificationId === previous.id && record.inspection === 'Field verified') {
          assert(values.status !== 'Pending', 'This inspection is linked to a field-verified case.')
          if (['Confirmed violation','Resolved'].includes(record.status)) {
            assert(['Needs review','Failed'].includes(values.status), 'This inspection supports a confirmed violation.')
            assert(values.date <= record.dueDate, 'The verification date must be on or before the corrective deadline.')
          }
        }
        if (record.reinspectionId === previous.id && record.reinspection === 'Completed') {
          assert(values.status !== 'Pending', 'This inspection is linked to a completed reinspection.')
          if (record.status === 'Resolved') assert(values.status === 'Passed', 'This inspection supports a resolved violation.')
        }
        const isVerification = record.verificationId === previous.id
        if (record.verificationId && record.reinspectionId && (isVerification || record.reinspectionId === previous.id)) {
          const related = get('inspections', isVerification ? record.reinspectionId : record.verificationId)
          assert(isVerification ? values.date <= related.date : values.date >= related.date, 'Field verification must occur on or before the follow-up inspection.')
        }
      }
    }
    const saved = previous ? update(table, previous.id, values) : insert(table, values)
    if (table === 'permits' && values.number !== building.permitNumber) update('buildings', building.id, { ...building, permitNumber: values.number })
    if (table === 'cases') {
      const cases = list('cases', building.id)
      const status = cases.some(record => record.status === 'Confirmed violation') ? 'Confirmed violation'
        : cases.some(record => record.status === 'Potential deviation') ? 'Needs review' : 'Pending review'
      if (status !== building.compliance) update('buildings', building.id, { ...building, compliance: status })
    }
    audit(building.id, table[0].toUpperCase() + table.slice(1) + (previous ? ' updated' : ' recorded'), user,
      [values.stage, values.category, previous?.status !== values.status && previous?.status, values.status].filter(Boolean).join(' · '))
    return saved
  }

  api.post('/buildings/:id/records/:table', access(), upload.array('files', 6), (req, res) => withFiles(req, res, () => {
    const building = buildingFor(req.params.id)
    const table = req.params.table
    assert(writable.includes(table) || table === 'evidence', 'Record type not found.', 404)
    if (table === 'evidence') {
      assert(req.files?.length, 'Select at least one file.')
      audit(building.id, 'Evidence uploaded', req.user, req.body.title || '')
      return saveFiles(req, building.id, 'building', building.id)
    }
    assert(!req.files?.length || ['inspections','plans'].includes(table), 'Attachments are available for inspection and plan records.')
    const input = req.is('multipart/form-data') ? JSON.parse(req.body.record || '{}') : req.body
    const previous = table === 'permits' ? list('permits', building.id)[0] : null
    const saved = saveRecord(table, input, building, req.user, previous)
    saveFiles(req, building.id, table, saved.id)
    return saved
  }))

  api.put('/records/:table/:id', access(), upload.array('files', 6), (req, res) => withFiles(req, res, () => {
    const { table, id } = req.params
    assert(writable.includes(table), 'Record type not found.', 404)
    const previous = get(table, id)
    assert(previous, 'Record not found.', 404)
    assert(!req.files?.length || ['inspections','plans'].includes(table), 'Attachments are available for inspection and plan records.')
    const input = req.is('multipart/form-data') ? JSON.parse(req.body.record || '{}') : req.body
    const saved = saveRecord(table, input, buildingFor(previous.buildingId), req.user, previous)
    saveFiles(req, previous.buildingId, table, saved.id)
    return saved
  }, 200))

  api.post('/buildings/:id/models', access(), modelUpload.single('model'), (req, res) => {
    const file = req.file
    try {
      assert(file, 'Select a .glb 3D model file.')
      assert(isValidGlb(file.path), 'File is not a valid glTF 2.0 binary (.glb) model.')
      const saved = transaction(() => {
        const building = buildingFor(req.params.id)
        const title = string(req.body.title?.trim() || file.originalname.replace(/\.glb$/i, ''), 'Model title', false, 120)
        const record = insert('evidence', {
          buildingId: building.id, parentType: 'model', parentId: building.id, title,
          kind: 'Model', filename: file.filename, mime: 'model/gltf-binary',
          originalName: file.originalname, size: file.size, simulated: false
        })
        audit(building.id, '3D model uploaded', req.user, title)
        return record
      })
      res.status(201).json(saved)
    } catch (error) {
      if (file?.path && existsSync(file.path)) unlinkSync(file.path)
      throw error
    }
  })

  api.delete('/models/:id', access(), (req, res) => {
    const record = get('evidence', req.params.id)
    assert(record && record.kind === 'Model' && !record.simulated, '3D model not found.', 404)
    transaction(() => {
      db.prepare('DELETE FROM evidence WHERE id = ?').run(record.id)
      audit(record.buildingId, '3D model removed', req.user, record.title)
    })
    const target = join(uploads, record.filename)
    if (existsSync(target)) unlinkSync(target)
    res.json({ ok: true })
  })

  api.get('/evidence/:id', (req, res) => {
    const file = get('evidence', req.params.id)
    assert(file, 'Evidence not found.', 404)
    if (file.simulated) return res.redirect(file.filename)
    res.set('X-Content-Type-Options', 'nosniff')
    if (req.query.download === '1' || file.mime === 'application/pdf') return res.download(join(uploads, file.filename), file.originalName)
    res.type(file.mime).sendFile(file.filename, { root: uploads })
  })

  api.post('/buildings/:id/analyses/:type', access(), (req, res) => res.status(201).json(transaction(() => {
    const building = buildingFor(req.params.id)
    const type = choice(req.params.type, Object.keys(serviceNames), 'analysis type')
    const result = insert('analyses', { buildingId: building.id, ...simulateAnalysis(type, building) })
    audit(building.id, serviceNames[type] + ' simulated', req.user, result.change)
    return result
  })))
  
  api.post('/buildings/:id/integrations', access(true), (req, res) => res.status(201).json(transaction(() => {
    const building = buildingFor(req.params.id)
    const provider = choice(req.body.provider, providers, 'integration')
    const result = insert('integrations', { buildingId: building.id, ...simulateIntegration(provider, building) })
    audit(building.id, 'Integration simulated', req.user, provider)
    return result
  })))

  api.get('/health', (_req, res) => res.json({ ok: true }))
  api.use((_req, res) => res.status(404).json({ error: 'API route not found.' }))
  const dist = resolve(project, 'dist')
  app.use(express.static(dist))
  if (existsSync(join(dist, 'index.html'))) app.get('/{*path}', (_req, res) => res.sendFile(join(dist, 'index.html')))
  app.use((error, _req, res, _next) => {
    const unique = error.message.includes('UNIQUE constraint failed')
    const status = unique ? 409 : error.status || (error instanceof multer.MulterError || error instanceof SyntaxError ? 400 : 500)
    if (status >= 500) console.error(error)
    res.status(status).json({ error: unique ? 'That email address is already registered.' : status >= 500 ? 'The local server could not complete the request.' : error.message })
  })
  return { app, store }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const demo = process.argv.includes('--demo')
  const directory = process.env.SBCMS_DATA ? resolve(process.env.SBCMS_DATA) : demo ? resolve(project, 'data/demo') : undefined
  const publicEmbed = publicEmbedEnabled()
  const { app } = createApp(directory, { publicEmbed })
  const port = Number(process.env.PORT || (demo ? 4175 : 4174))
  const host = process.env.HOST || (process.env.RAILWAY_ENVIRONMENT_ID ? '0.0.0.0' : '127.0.0.1')
  const server = app.listen(port, host)
  server.on('listening', () => {
    console.log('SBCMS is listening on http://' + host + ':' + server.address().port + (publicEmbed ? ' (read-only public map mode)' : ''))
  })
  server.on('error', error => { console.error(error.message); process.exitCode = 1 })
}

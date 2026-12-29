import { satelliteHeight } from './satelliteHeight.js'
import express from 'express'
import multer from 'multer'
import { mkdirSync, unlinkSync, existsSync, openSync, readSync, closeSync, statSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID, randomBytes } from 'node:crypto'
import { openStore, collections, roles, hash, verify } from './store.js'
import { analyze } from './spatial.js'
import { categories, checklist } from './demo.js'
import { imageryMeasurements, simulateAnalysis, simulateIntegration, serviceNames, providers } from './services.js'
import { assert, buildingValues, choice, string, recordValues, imageryValues, heightMeasurementValues, construction, compliance, caseStatuses, caseTransitions, inspectionStatuses, reviewStatuses, reinspectionStatuses, permitStatuses } from './validation.js'
import { completionStage, verifiedInspectionProgress } from '../shared/constructionMonitoring.js'
import { exceptionStatuses, inspectionSnapshot, monitoringExceptions } from './monitoring.js'
import { evidenceFolderOptions } from '../shared/evidenceFolders.js'

const project = fileURLToPath(new URL('../', import.meta.url))
const publicUser = 'id, name, email, role, active'
const writable = ['permits','plans','progress','inspections','cases']
const imageryTypes = new Set(['image/jpeg','image/png','image/webp'])
const comparisonVideoTypes = new Set(['video/mp4','video/webm'])
const fileTypes = new Set([...imageryTypes, ...comparisonVideoTypes, 'video/quicktime','application/pdf'])
const captureFiles = [{ name: 'baseline', maxCount: 1 }, { name: 'current', maxCount: 1 }]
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

function fileHeader(file, length) {
  const fd = openSync(file.path, 'r')
  try {
    const header = Buffer.alloc(length)
    return header.subarray(0, readSync(fd, header, 0, length, 0))
  } finally {
    closeSync(fd)
  }
}

function hasImageHeader(file) {
  const header = fileHeader(file, 12)
  if (header.length !== 12) return false
  if (file.mimetype === 'image/jpeg') return header.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))
  if (file.mimetype === 'image/png') return header.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
  return header.toString('ascii', 0, 4) === 'RIFF' && header.toString('ascii', 8, 12) === 'WEBP'
}

function hasVideoHeader(file) {
  const header = fileHeader(file, 64)
  if (header.length < 12) return false
  if (file.mimetype === 'video/mp4') return header.toString('ascii', 4, 8) === 'ftyp'
  return header.subarray(0, 4).equals(Buffer.from('1a45dfa3', 'hex')) && header.includes('webm')
}

export function createApp(directory = resolve(project, 'data'), options = {}) {
  const publicEmbed = options.publicEmbed ?? publicEmbedEnabled()
  const serviceMode = options.serviceMode ?? process.env.SBCMS_SERVICE_MODE === '1'
  const frameAncestors = process.env.SBCMS_FRAME_ANCESTORS || "'self'"
  const store = openStore(directory, {
    serviceMode,
    administrator: options.administrator ?? { email: process.env.SBCMS_ADMIN_EMAIL, password: process.env.SBCMS_ADMIN_PASSWORD }
  })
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

  const storage = multer.diskStorage({ destination: uploads, filename: (_req, _file, done) => done(null, randomUUID()) })
  const upload = multer({
    storage,
    limits: { fileSize: 30 * 1024 * 1024, files: 6 },
    fileFilter: (_req, file, done) => done(fileTypes.has(file.mimetype) ? null : Object.assign(new Error('Use a JPEG, PNG, WebP, MP4, MOV, WebM or PDF file.'), { status: 400 }), fileTypes.has(file.mimetype))
  })

  const imageryUpload = multer({
    storage,
    limits: { fileSize: 30 * 1024 * 1024, files: 2 },
    fileFilter: (_req, file, done) => done(imageryTypes.has(file.mimetype) ? null : Object.assign(new Error('Use a JPEG, PNG or WebP image.'), { status: 400 }), imageryTypes.has(file.mimetype))
  })

  const videoComparisonUpload = multer({
    storage,
    limits: { fileSize: 120 * 1024 * 1024, files: 2 },
    fileFilter: (_req, file, done) => done(comparisonVideoTypes.has(file.mimetype) ? null : Object.assign(new Error('Use an MP4 or WebM video.'), { status: 400 }), comparisonVideoTypes.has(file.mimetype))
  })

  const modelUpload = multer({
    storage,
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

  const activeInspectors = () => db.prepare("SELECT id, name, email FROM users WHERE role = 'Inspector' AND active = 1 ORDER BY name, id").all()

  function assignedInspector(visit) {
    if (visit.inspectorId) return { id: visit.inspectorId, name: visit.inspector }
    if (!visit.inspector) return null
    const matches = db.prepare("SELECT id, name FROM users WHERE role = 'Inspector' AND active = 1 AND name = ? LIMIT 2").all(visit.inspector)
    return matches.length === 1 ? matches[0] : null
  }

  function inspectionForReader(visit, user) {
    if (user?.role === 'Administrator') return visit
    if (user?.role === 'Inspector' && assignedInspector(visit)?.id === user.id) return { ...visit, assignedToMe: true }
    const { inspectorId: _inspectorId, approval, ...record } = visit
    if (!approval) return record
    const decision = approval.status === 'Approved' ? approval.events?.at(-1) : undefined
    return { ...record, approval: { status: approval.status, approvedAt: decision?.date, approvedBy: decision?.actor } }
  }

  function saveFile(file, buildingId, parentType, parentId, title = file.originalname, { level, checklistItem } = {}) {
    return insert('evidence', {
      buildingId, parentType, parentId, title, ...(level && { level }), ...(checklistItem && { checklistItem }),
      kind: file.mimetype.startsWith('image/') ? 'Photo' : file.mimetype.startsWith('video/') ? 'Video' : 'Document',
      filename: file.filename, mime: file.mimetype, originalName: file.originalname, simulated: false
    })
  }

  function saveFiles(req, buildingId, parentType, parentId, { level, visit, photoItems } = {}) {
    const files = req.files || []
    if (photoItems !== undefined) {
      assert(visit && Array.isArray(photoItems) && photoItems.length === files.length,
        'Match each inspection photo to a checklist item or the general attachments.')
      photoItems.forEach((item, index) => {
        assert(item === null || (typeof item === 'string' && Object.hasOwn(visit.checklist, item)
          && imageryTypes.has(files[index].mimetype) && hasImageHeader(files[index])),
        'Checklist evidence must be a valid photo for an item on the selected stage.')
      })
    }
    return files.map((file, index) => saveFile(file, buildingId, parentType, parentId, req.body.title?.trim() || file.originalname,
      { level, checklistItem: photoItems?.[index] }))
  }

  const folderOptions = building => new Map(evidenceFolderOptions(building, list('inspections', building.id), list('evidence_folders', building.id)))

  function evidenceFolderLabel(building, level) {
    const label = folderOptions(building).get(level)
    assert(label, 'Select a valid evidence folder.')
    return label
  }

  function customFolderName(building, value, currentId) {
    const name = string(value, 'Folder name', false, 80).normalize('NFC')
    assert(!/[\u0000-\u001f\u007f]/u.test(name), 'Folder names cannot contain control characters.')
    const key = name.toLowerCase()
    const taken = [...folderOptions(building)].some(([id, label]) => id !== currentId && label.toLowerCase() === key)
    assert(!/^floor\s+\d+$/i.test(name) && !taken, 'A built-in or custom folder already uses this name.', 409)
    return name
  }

  function customFolderFor(building, id) {
    const folder = get('evidence_folders', id)
    assert(folder?.buildingId === building.id, 'Custom evidence folder not found.', 404)
    return folder
  }

  function visibleRecords(table, buildingId, user) {
    const records = list(table, buildingId)
    return table === 'inspections' ? records.map(visit => inspectionForReader(visit, user)) : records
  }

  function withFiles(req, res, action, status = 201) {
    try { res.status(status).json(transaction(action)) }
    catch (error) {
      const files = Array.isArray(req.files) ? req.files : Object.values(req.files || {}).flat()
      for (const file of files) unlinkSync(file.path)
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
  api.get('/session', (req, res) => res.set('Cache-Control', 'private, no-store').json(req.user || null))
  api.get('/health', (_req, res) => res.json({ ok: true }))
  api.get('/public/map', (_req, res) => {
    assert(!serviceMode, 'This workspace uses a private map.', 404)
    res.json(list('buildings').map(({ id, name, lat, lng, location, compliance, geometry, plotNumber }) => ({ id, name, lat, lng, location, compliance, geometry, plotNumber })))
  })
  api.use((req, res, next) => {
    res.set('Cache-Control', 'private, no-store')
    assert(req.user, 'Sign in to access the workspace.', 401)
    next()
  })

  api.get('/config', (req, res) => {
    const accounts = activeInspectors()
    res.set('Cache-Control', 'private, no-store').json({
      checklist, categories, construction, compliance, caseStatuses, caseTransitions, inspectionStatuses, reviewStatuses, reinspectionStatuses,
      permitStatuses, roles, serviceNames, providers,
      serviceMode,
      inspectors: accounts.map(account => account.name),
      ...(req.user?.role === 'Administrator' && { inspectorAccounts: accounts }),
      settings: JSON.parse(db.prepare("SELECT value FROM settings WHERE key = 'workspace'").get()?.value || '{"workspace":"Dhaka Monitoring Workspace","timezone":"Asia/Dhaka"}')
    })
  })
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

  api.get('/buildings', (_req, res) => res.json(list('buildings').sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }))))
  api.post('/buildings', access(), (req, res) => res.status(201).json(transaction(() => {
    const maximum = list('buildings').reduce((max, building) => Math.max(max, Number(building.id.slice(3))), 0)
    assert(req.body.compliance !== 'Confirmed violation', 'Confirm violations through a field-verified compliance case.')
    assert(req.body.construction !== 'Completed', 'Register the building and obtain an approved completion inspection before marking it complete.')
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
    const input = { ...req.body }
    if (input.construction === 'Completed') {
      const inspectionId = input.completionInspectionId || previous.completionInspectionId
      if (previous.construction !== 'Completed' || inspectionId) {
        const visit = typeof inspectionId === 'string' && get('inspections', inspectionId)
        assert(visit?.buildingId === previous.id && visit.status === 'Passed' && visit.approval?.status === 'Approved' &&
          (visit.stage === completionStage || visit.id === previous.completionInspectionId),
          'Select a passed Final completion inspection approved by an administrator.', 409)
        input.completionInspectionId = visit.id
        input.completedOn = input.completedOn || previous.completedOn || visit.date
        assert(input.completedOn <= visit.date, 'Completion cannot be dated after the inspection that confirms it.')
        if (visit.id !== previous.completionInspectionId) {
          audit(previous.id, 'Construction completion confirmed', req.user, visit.date + ' · ' + visit.id)
        }
      }
    }
    const building = update('buildings', previous.id, buildingValues(input, previous))
    const permit = list('permits', building.id)[0]
    if (permit && permit.number !== building.permitNumber) update('permits', permit.id, { ...permit, number: building.permitNumber })
    audit(building.id, 'Building updated', req.user, previous.compliance !== building.compliance ? previous.compliance + ' → ' + building.compliance : '')
    return building
  })))
  api.get('/buildings/:id', (req, res) => {
    const building = buildingFor(req.params.id)
    const records = Object.fromEntries(collections.map(table => [table, visibleRecords(table, building.id, req.user)]))
    res.set('Cache-Control', 'private, no-store').json({
      building, analysis: analyze(building), ...records, evidenceFolders: list('evidence_folders', building.id),
      inspectionProgress: verifiedInspectionProgress(building.approvedFloors, records.inspections)
    })
  })
  api.post('/buildings/:id/evidence-folders', access(), (req, res) => res.status(201).json(transaction(() => {
    const building = buildingFor(req.params.id)
    const name = customFolderName(building, req.body?.name)
    const folder = insert('evidence_folders', { buildingId: building.id, name })
    audit(building.id, 'Evidence folder created', req.user, name)
    return folder
  })))
  api.put('/buildings/:id/evidence-folders/:folderId', access(), (req, res) => res.json(transaction(() => {
    const building = buildingFor(req.params.id)
    const folder = customFolderFor(building, req.params.folderId)
    const name = customFolderName(building, req.body?.name, folder.id)
    if (name === folder.name) return folder
    const renamed = update('evidence_folders', folder.id, { ...folder, name })
    audit(building.id, 'Evidence folder renamed', req.user, folder.name + ' → ' + name)
    return renamed
  })))
  api.delete('/buildings/:id/evidence-folders/:folderId', access(), (req, res) => res.json(transaction(() => {
    const building = buildingFor(req.params.id)
    const folder = customFolderFor(building, req.params.folderId)
    const files = list('evidence', building.id).filter(file => file.parentType === 'building' && file.level === folder.id)
    for (const file of files) update('evidence', file.id, { ...file, level: '' })
    db.prepare('DELETE FROM evidence_folders WHERE id = ?').run(folder.id)
    audit(building.id, 'Evidence folder deleted', req.user, folder.name + ' · Moved to General evidence: ' + files.length)
    return { movedFiles: files.length }
  })))
  api.get('/buildings/:id/satellite-height', async (req, res) => {
    const building = buildingFor(req.params.id)
    const year = Number(req.query.year)
    assert(Number.isInteger(year) && year >= 2016 && year <= 2023, 'Choose an archive year from 2016 to 2023.')
    try {
      const result = await satelliteHeight(building, year)
      res.set('Cache-Control', 'private, no-store').json({ year, ...result })
    } catch {
      res.status(502).json({ error: 'Open Buildings data unavailable. Retry or choose another year.' })
    }
  })
  api.get('/buildings/:id/deviation', (req, res) => res.json(analyze(buildingFor(req.params.id))))

  api.get('/records/:table', (req, res) => {
    assert(collections.includes(req.params.table), 'Record type not found.', 404)
    const id = req.query.buildingId ? buildingFor(req.query.buildingId).id : undefined
    const records = visibleRecords(req.params.table, id, req.user)
    if (['inspections','analyses','evidence'].includes(req.params.table)) res.set('Cache-Control', 'private, no-store')
    res.json(records)
  })

  api.get('/inspection-approvals', access(true), (_req, res) => {
    res.set('Cache-Control', 'private, no-store').json(list('inspections').filter(visit => visit.approval?.submissionId))
  })

  function exceptionQueue() {
    const timezone = JSON.parse(db.prepare("SELECT value FROM settings WHERE key = 'workspace'").get()?.value || '{}').timezone || 'Asia/Dhaka'
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
    const current = monitoringExceptions({ buildings: list('buildings'), inspections: list('inspections'), analyses: list('analyses'), today })
    const queue = new Map(list('exceptions').map(item => [item.id, { ...item, active: false }]))
    for (const item of current) queue.set(item.id, { status: 'Open', ...queue.get(item.id), ...item, active: true })
    return [...queue.values()]
  }

  api.get('/exceptions', access(), (req, res) => {
    const items = exceptionQueue().filter(item => req.user.role === 'Administrator' || item.assigneeId === req.user.id)
    res.set('Cache-Control', 'private, no-store').json(items)
  })

  api.put('/exceptions/:id', access(), (req, res) => res.json(transaction(() => {
    const item = exceptionQueue().find(item => item.id === req.params.id)
    assert(item, 'Exception not found.', 404)
    const admin = req.user.role === 'Administrator'
    assert(admin || item.assigneeId === req.user.id, 'Only the assignee or an administrator can update this exception.', 403)
    assert(req.body && typeof req.body === 'object' && !Array.isArray(req.body), 'Enter the follow-up details.')
    const revision = item.revision ?? 0
    assert((req.body.revision ?? 0) === revision, 'This exception changed. Reopen it to see the latest update.', 409)
    const assignee = admin ? string(req.body.assigneeId ?? '', 'Assignee', true, 100) : item.assigneeId
    const account = assignee && db.prepare("SELECT id, name FROM users WHERE id = ? AND active = 1 AND role IN ('Administrator', 'Inspector')").get(assignee)
    assert(!assignee || account, 'Select an active administrator or inspector.')
    const status = choice(req.body.status, exceptionStatuses, 'exception status')
    const note = string(req.body.note ?? '', 'Action note', status !== 'Resolved', 2000)
    const { active, ...record } = item
    const values = { ...record, revision: revision + 1, assigneeId: assignee || null, assigneeName: account?.name || null, status, note }
    const saved = get('exceptions', item.id) ? update('exceptions', item.id, values) : insert('exceptions', values)
    audit(item.buildingId, 'Exception updated', req.user, [item.kind, status, account?.name, note].filter(Boolean).join(' · '))
    return { ...saved, active }
  })))

  api.post('/records/inspections/:id/submit', access(), (req, res) => res.json(transaction(() => {
    const visit = get('inspections', req.params.id)
    assert(visit, 'Inspection not found.', 404)
    assert(req.user.role === 'Inspector' && assignedInspector(visit)?.id === req.user.id,
      'Only the assigned inspector can submit this inspection.', 403)
    assert(['Draft', 'Changes requested'].includes(visit.approval?.status || 'Draft'),
      'This inspection is already submitted or approved.', 409)
    assert(visit.status !== 'Pending', 'Record the visit outcome and checklist before submitting.')
    const submissionId = randomUUID()
    const date = new Date().toISOString()
    const snapshot = inspectionSnapshot(visit, buildingFor(visit.buildingId), list('plans', visit.buildingId), list('evidence', visit.buildingId), submissionId, date)
    const approval = {
      status: 'Submitted', submissionId, submittedById: req.user.id,
      submissions: [...(visit.approval?.submissions || []), snapshot],
      events: [...(visit.approval?.events || []), { status: 'Submitted', submissionId, actor: req.user.name, date }]
    }
    const saved = update('inspections', visit.id, { ...visit, inspectorId: req.user.id, approval })
    audit(visit.buildingId, 'Inspection submitted for approval', req.user, visit.stage + ' · ' + visit.id)
    return saved
  })))

  api.post('/records/inspections/:id/review', access(true), (req, res) => res.json(transaction(() => {
    const visit = get('inspections', req.params.id)
    assert(visit, 'Inspection not found.', 404)
    assert(visit.approval?.status === 'Submitted', 'Only a submitted inspection can be reviewed.', 409)
    assert(req.body?.submissionId === visit.approval.submissionId, 'A newer submission is available. Refresh the visit before reviewing it.', 409)
    assert(visit.approval.submittedById !== req.user.id, 'You cannot review your own submission.', 403)
    const status = choice(req.body.decision, ['Approved', 'Changes requested'], 'inspection decision')
    const note = string(req.body.note ?? '', 'Review note', status === 'Approved', 2000)
    const approval = {
      ...visit.approval, status,
      events: [...visit.approval.events, { status, submissionId: visit.approval.submissionId, actor: req.user.name, date: new Date().toISOString(), note }]
    }
    const saved = update('inspections', visit.id, { ...visit, approval })
    audit(visit.buildingId, status === 'Approved' ? 'Inspection approved' : 'Inspection returned for changes', req.user, visit.stage + ' · ' + visit.id)
    return saved
  })))

  function inspectionAssignment(input, user, previous) {
    const prior = previous && assignedInspector(previous)
    if (user.role === 'Inspector') {
      assert(!previous || prior?.id === user.id, 'Only the assigned inspector can edit this visit.', 403)
      return { inspectorId: user.id, inspector: user.name }
    }
    const accounts = activeInspectors()
    const matches = input.inspectorId ? accounts.filter(item => item.id === input.inspectorId)
      : accounts.filter(item => item.name === input.inspector)
    if (matches.length === 1) return { inspectorId: matches[0].id, inspector: matches[0].name }
    if (previous && !input.inspectorId && input.inspector === previous.inspector) {
      return { inspectorId: previous.inspectorId, inspector: previous.inspector }
    }
    assert(false, 'Select an active inspector for this visit.')
  }

  function saveRecord(table, input, building, user, previous) {
    assert(input && typeof input === 'object' && !Array.isArray(input), 'Enter the record details.')
    let assignment = {}
    if (table === 'inspections') {
      assert(!previous || !['Submitted','Approved'].includes(previous.approval?.status),
        'Submitted and approved inspections cannot be edited.', 409)
      assignment = inspectionAssignment(input, user, previous)
    }
    const values = { ...recordValues(table, { ...input, ...assignment }, building, previous), ...assignment, buildingId: building.id }
    if (table === 'inspections') {
      const surveyIds = input.surveyIds === undefined ? previous?.surveyIds || [] : input.surveyIds
      assert(Array.isArray(surveyIds) && surveyIds.every(id => typeof id === 'string'), 'Select valid survey evidence.')
      values.surveyIds = [...new Set(surveyIds)]
      for (const id of values.surveyIds) {
        const survey = get('analyses', id)
        assert(survey?.buildingId === building.id && survey.simulated === false && ['satellite', 'drone'].includes(survey.type),
          'Select uploaded survey evidence from this building.')
      }
      values.approval = previous?.approval || { status: 'Draft', events: [] }
    }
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
      if (values.inspection === 'Field verified') {
        assert(verification.approval?.status === 'Approved', 'RAJUK administrator approval is required for the verification inspection.', 409)
      }
      if (values.reinspection === 'Scheduled') assert(followUp, 'Link the scheduled follow-up inspection.')
      if (values.reinspection === 'Completed') assert(followUp && followUp.status !== 'Pending', 'Link a completed follow-up inspection.')
      if (values.status === 'Resolved') assert(followUp.status === 'Passed', 'A passed follow-up inspection is required to resolve the violation.')
      if (values.reinspection === 'Completed') {
        assert(followUp.approval?.status === 'Approved', 'RAJUK administrator approval is required for the follow-up inspection.', 409)
      }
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
      const level = req.body.level ?? ''
      const label = evidenceFolderLabel(building, level)
      audit(building.id, 'Evidence uploaded', req.user, [label, req.body.title].filter(Boolean).join(' · '))
      return saveFiles(req, building.id, 'building', building.id, { level })
    }
    assert(!req.files?.length || ['inspections','plans'].includes(table), 'Attachments are available for inspection and plan records.')
    const input = req.is('multipart/form-data') ? JSON.parse(req.body.record || '{}') : req.body
    const previous = table === 'permits' ? list('permits', building.id)[0] : null
    const saved = saveRecord(table, input, building, req.user, previous)
    saveFiles(req, building.id, table, saved.id, { visit: table === 'inspections' ? saved : null, photoItems: input?.checklistPhotoItems })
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
    saveFiles(req, previous.buildingId, table, saved.id, { visit: table === 'inspections' ? saved : null, photoItems: input?.checklistPhotoItems })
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

  api.put('/evidence/:id/folder', access(), (req, res) => res.json(transaction(() => {
    const file = get('evidence', req.params.id)
    assert(file, 'Evidence file not found.', 404)
    assert(file.parentType === 'building', 'Files linked to a record follow that record’s folder.', 409)
    const level = req.body?.level
    const label = evidenceFolderLabel(buildingFor(file.buildingId), level)
    if (level === (file.level || '')) return file
    const saved = update('evidence', file.id, { ...file, level })
    audit(file.buildingId, 'Evidence folder changed', req.user, file.title + ' · ' + label)
    return saved
  })))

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

  function saveCaptureReview(req, res, video = false) {
    return withFiles(req, res, () => {
      const building = buildingFor(req.params.id)
      const type = video ? 'drone' : choice(req.params.type, ['satellite', 'drone'], 'imagery type')
      const current = req.files?.current?.[0]
      const baseline = req.files?.baseline?.[0]
      if (video) {
        assert(current && baseline && hasVideoHeader(current) && hasVideoHeader(baseline),
          'Upload valid baseline and current MP4 or WebM videos.')
      } else {
        assert(current && hasImageHeader(current), 'Upload a valid current JPEG, PNG or WebP image.')
        assert(type !== 'satellite' || baseline, 'Upload a baseline image for the remote sensing comparison.')
        assert(!baseline || hasImageHeader(baseline), 'Upload a valid baseline JPEG, PNG or WebP image.')
      }
      const values = imageryValues(req.body || {}, type, Boolean(baseline))
      assert(!video || !values.extent, 'Map extents apply to still imagery.')
      const measurements = imageryMeasurements(building)
      const id = randomUUID()
      const currentId = saveFile(current, building.id, 'analyses', id).id
      const baselineId = baseline ? saveFile(baseline, building.id, 'analyses', id).id : null
      const files = video
        ? { mediaType: 'video', currentVideoId: currentId, baselineVideoId: baselineId }
        : { currentImageId: currentId, baselineImageId: baselineId }
      const action = video ? 'Drone video comparison recorded' : type === 'drone' ? 'Drone survey imagery recorded' : 'Remote sensing imagery recorded'
      audit(building.id, action, req.user, values.captureDate)
      return insert('analyses', {
        id, buildingId: building.id, type, simulated: false,
        date: new Date().toISOString().slice(0, 10), ...files, ...values, ...measurements
      })
    })
  }

  api.post('/buildings/:id/analyses/:type/imagery', access(), imageryUpload.fields(captureFiles), (req, res) => saveCaptureReview(req, res))
  api.post('/buildings/:id/analyses/drone/videos', access(), videoComparisonUpload.fields(captureFiles), (req, res) => saveCaptureReview(req, res, true))

  api.post('/buildings/:id/analyses/drone/height', access(), (req, res) => res.status(201).json(transaction(() => {
    const building = buildingFor(req.params.id)
    const values = heightMeasurementValues(req.body || {})
    const result = insert('analyses', {
      buildingId: building.id, type: 'drone', mediaType: 'height', simulated: false,
      date: new Date().toISOString().slice(0, 10), approvedHeight: building.approvedHeight, ...values
    })
    audit(building.id, 'Height measurement recorded', req.user, values.captureDate + ' · ' + values.reportedHeight + ' m')
    return result
  })))
  
  api.post('/buildings/:id/integrations', access(true), (req, res) => res.status(201).json(transaction(() => {
    const building = buildingFor(req.params.id)
    const provider = choice(req.body.provider, providers, 'integration')
    const result = insert('integrations', { buildingId: building.id, ...simulateIntegration(provider, building) })
    audit(building.id, 'Integration simulated', req.user, provider)
    return result
  })))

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
  const serviceMode = process.env.SBCMS_SERVICE_MODE === '1'
  const port = Number(process.env.PORT || (demo ? 4175 : 4174))
  const host = process.env.HOST || (process.env.RAILWAY_ENVIRONMENT_ID ? '0.0.0.0' : '127.0.0.1')
  assert(!serviceMode || !publicEmbed, 'Run the public demo map separately from the service workspace.')
  // The demo accounts have published passwords, so serving them publicly is opt-in.
  const publicDemo = process.env.SBCMS_PUBLIC_DEMO === '1'
  assert(publicEmbed || serviceMode || publicDemo || ['127.0.0.1','localhost','::1'].includes(host),
    'Set SBCMS_SERVICE_MODE=1, or SBCMS_PUBLIC_DEMO=1 for the demo, to serve the workspace on a non-loopback address.')
  const { app } = createApp(directory, { publicEmbed, serviceMode })
  const server = app.listen(port, host)
  server.on('listening', () => {
    console.log('Smart Structure is listening on http://' + host + ':' + server.address().port + (publicEmbed ? ' (read-only public map mode)' : ''))
  })
  server.on('error', error => { console.error(error.message); process.exitCode = 1 })
}

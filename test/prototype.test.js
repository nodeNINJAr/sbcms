import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createApp } from '../server/index.js'
import { monitoringExceptions } from '../server/monitoring.js'
import { evidenceFolders } from '../shared/evidenceFolders.js'
import { analyze, sampleGeometries } from '../server/spatial.js'
import { RAJUK_LAYERS, RAJUK_MASTERPLAN_URL, rajukPlotUrl } from '../src/layers.js'
import { modelViewports } from '../src/modelScene.js'
import { compareSiteHeights, completionStage, heightAboveGround } from '../shared/constructionMonitoring.js'
import { checklistForStage, checklistVersion } from '../shared/inspectionChecklist.js'
import { archiveMonthDays, archiveMonthRange, projectArchiveRange, shiftArchiveMonth } from '../src/sentinelArchive.js'
import { archiveExtent, locateImageSite } from '../src/satelliteGrid.js'
import { buildDemoMouzaPlots, buildDemoRsPlots, extractBoundaryInfo, findPlotAtPoint, parseImportedMouzaGeoJSON, sqmToDecimal, sqmToKatha } from '../src/rajukQuery.js'

test('Mouza & Plot helpers normalize GeoJSON plots, demo records, area units and RAJUK boundaries', () => {
  assert.ok(Math.abs(sqmToKatha(66.8902) - 1) < 0.001)
  assert.ok(Math.abs(sqmToDecimal(40.4686) - 1) < 0.001)
  const imported = parseImportedMouzaGeoJSON(JSON.stringify({
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      properties: { PLOT_NO: '104', MOUZA_NAME: 'Dhanmondi', RS_DAG: '551', KHATIAN: '88', JL_NO: '14', LANDUSE: 'Residential', FAR: '3.5', CUSTOM_FIELD: 'Verified' },
      geometry: sampleGeometries(90.373, 23.746).plot.geometry
    }]
  }))
  assert.equal(imported.length, 1)
  assert.equal(imported[0].plotNo, '104')
  assert.equal(imported[0].mouza, 'Dhanmondi')
  assert.equal(imported[0].rsDag, '551')
  assert.equal(imported[0].khatian, '88')
  assert.equal(imported[0].landUse, 'Residential')
  assert.equal(imported[0].attributes.CUSTOM_FIELD, 'Verified')
  assert.ok(imported[0].areaSqm > 0 && imported[0].center)
  assert.throws(() => parseImportedMouzaGeoJSON('{"type":"Point","coordinates":[90,23]}'))

  const demo = buildDemoMouzaPlots([{
    id: 'BW-001', name: 'Test Site', location: 'Gulshan', plotNumber: 'P-42',
    permitNumber: 'DEMO-1', compliance: 'Compliant', construction: 'Under construction',
    approvedFloors: 6, actualFloors: 3, approvedHeight: 19.2, actualHeight: 9.6, inspector: 'Nusrat Jahan',
    geometry: sampleGeometries(90.412, 23.793)
  }])
  assert.equal(demo.length, 1)
  assert.equal(demo[0].plotNo, 'P-42')
  assert.equal(demo[0].mouza, 'Gulshan')
  assert.equal(demo[0].buildingId, 'BW-001')

  const boundary = extractBoundaryInfo({
    properties: {
      division_name: 'Dhaka', division_geocode: '30', district_name: 'Dhaka', district_geocode: '3026',
      city_name: 'Dhaka North City Corporation', upazila_thana_name: 'Cantonment', upazila_geocode: '30262508',
      union_ward_name: 'Ward No. 98', zone_geocode: '3026250801', SHAPE__Area: 2_500_000, SHAPE__Length: 6200
    }
  })
  assert.equal(boundary.city, 'Dhaka North City Corporation')
  assert.equal(boundary.areaSqKm, 2.5)
  assert.equal(boundary.perimeterKm, 6.2)
})

test('RS boundary clicks resolve the containing plot, preferring imported cadastral data', () => {
  const building = {
    id: 'BW-001', name: 'Test Site', location: 'Gulshan', plotNumber: 'P-42',
    permitNumber: 'DEMO-1', compliance: 'Compliant', construction: 'Under construction',
    approvedFloors: 6, actualFloors: 3, approvedHeight: 19.2, actualHeight: 9.6, inspector: 'Nusrat Jahan',
    geometry: sampleGeometries(90.412, 23.793)
  }
  const demo = buildDemoRsPlots([building])
  assert.equal(demo.length, 4)
  assert.equal(demo[0].plotNo, 'P-42/1')
  assert.ok(demo[0].rsDag && demo[0].khatian && demo[0].jlNo && demo[0].landUse && demo[0].far)
  assert.ok(demo[0].areaSqm > 0 && demo[0].center && demo[0].buildingId === 'BW-001')
  const hit = findPlotAtPoint(demo, demo[2].center.lat, demo[2].center.lng)
  assert.equal(hit.id, demo[2].id)
  assert.equal(findPlotAtPoint(demo, 23.9, 90.5), null)

  const imported = parseImportedMouzaGeoJSON(JSON.stringify({
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: { PLOT_NO: 'RS-551', MOUZA_NAME: 'Gulshan', RS_DAG: '551', KHATIAN: '88' }, geometry: sampleGeometries(90.412, 23.793).plot.geometry }]
  }))
  assert.equal(findPlotAtPoint([...demo, ...imported], demo[0].center.lat, demo[0].center.lng).plotNo, 'RS-551')
})

test('RAJUK Masterplan tile overlays use valid HTTPS ArcGIS {z}/{y}/{x} templates', () => {
  assert.equal(RAJUK_LAYERS.length, 4)
  assert.equal(new Set(RAJUK_LAYERS.map(layer => layer.key)).size, RAJUK_LAYERS.length)
  for (const layer of RAJUK_LAYERS) {
    assert.ok(layer.url.startsWith(RAJUK_MASTERPLAN_URL + 'server/rest/services/Hosted/'))
    assert.ok(layer.url.endsWith('/MapServer/tile/{z}/{y}/{x}'))
    assert.ok(layer.minZoom >= 0 && layer.minZoom <= layer.maxNativeZoom)
    assert.ok(layer.defaultOpacity > 0 && layer.defaultOpacity <= 1)
  }
})

test('RAJUK plot viewer links use longitude then latitude', () => {
  const url = new URL(rajukPlotUrl({ lat: 23.85, lng: 90.44 }))
  assert.equal(url.origin + url.pathname, RAJUK_MASTERPLAN_URL)
  assert.equal(url.searchParams.get('longlat'), '90.44,23.85')
})

test('3D comparison divides one canvas without leaving uncovered pixels', () => {
  assert.deepEqual(modelViewports(1001, 541, false), [[0, 0, 1001, 541]])
  assert.deepEqual(modelViewports(1001, 541, true), [[0, 0, 500, 541], [500, 0, 501, 541]])
  assert.deepEqual(modelViewports(391, 621, true), [[0, 310, 391, 311], [0, 0, 391, 310]])
})

test('the satellite calendar clips searches to monitoring and completion dates', () => {
  const date = '2026-12-24'
  const active = projectArchiveRange({ construction: 'Under construction', monitoringStartedOn: '2026-10-10' }, [], date)
  assert.equal(active.end, date)
  assert.deepEqual(archiveMonthRange('2026-10', active.start, active.end), { from: '2026-10-10', to: '2026-10-31' })
  const completed = projectArchiveRange({ construction: 'Completed', completedOn: '2026-11-12' }, [], date)
  assert.deepEqual(archiveMonthRange('2026-11', completed.start, completed.end), { from: '2026-11-01', to: '2026-11-12' })
  assert.equal(archiveMonthRange('2026-12', completed.start, completed.end), null)
  const progressDate = projectArchiveRange({ construction: 'Completed' }, [
    { date: '2026-11-18', percent: 100 }, { date: '2026-11-15', percent: 100 }, { date: '2026-11-01', percent: 95 }
  ], date)
  assert.equal(progressDate.end, '2026-11-15')
  assert.equal(projectArchiveRange({ construction: 'Completed' }, [], date).end, null)
  assert.equal(shiftArchiveMonth('2026-12', 1), '2027-01')
  assert.equal(archiveMonthDays('2024-02').count, 29)
})

test('satellite overlays place the building pin and footprints on the capture’s own grid', () => {
  const building = { lat: 23.813, lng: 90.426, geometry: sampleGeometries(90.426, 23.813, 2) }
  const extent = archiveExtent(building)
  const drawing = locateImageSite(building, extent)
  assert.deepEqual(drawing.point.map(Math.round), [500, 500])
  assert.deepEqual(drawing.outlines.map(outline => outline.kind), ['approved', 'observed'])
  const shifted = locateImageSite({ ...building, lng: (extent.east + building.lng) / 2 }, extent)
  assert.deepEqual(shifted.point.map(Math.round), [750, 500])
  assert.equal(locateImageSite({ ...building, lat: extent.north + 0.01 }, extent).point, null)
  assert.deepEqual(locateImageSite(building), { point: [500, 500], outlines: [] })
})

test('height comparisons account for the uncertainty in both observations', () => {
  const previous = { reportedHeight: heightAboveGround(27.75, 10), uncertainty: 0.15 }
  assert.deepEqual(compareSiteHeights(previous, { reportedHeight: 21.2, uncertainty: 0.15 }),
    { change: 3.45, tolerance: 0.3, finding: 'Height increase detected' })
  assert.equal(compareSiteHeights(previous, { reportedHeight: 18.05, uncertainty: 0.15 }).finding, 'No measurable height change')
  assert.equal(compareSiteHeights(previous, { reportedHeight: 17.2, uncertainty: 0.15 }).finding, 'Height decrease detected')
  assert.equal(compareSiteHeights(previous, { reportedHeight: 21.2, uncertainty: null }).finding, 'Measurement uncertainty unavailable')
})

test('monitoring exceptions use overdue visits and the newest observation at each measurement point', () => {
  const site = 'BW-001'
  const reading = { buildingId: site, mediaType: 'height', simulated: false, datum: 'Site benchmark' }
  const issues = monitoringExceptions({
    today: '2026-12-27',
    buildings: [{ id: site, approvedHeight: 20 }],
    inspections: [
      { id: 'past', buildingId: site, status: 'Pending', date: '2026-12-26' },
      { id: 'due', buildingId: site, status: 'Pending', date: '2026-12-27' }
    ],
    analyses: [
      { ...reading, id: 'prior', referencePoint: 'East slab', captureDate: '2026-12-20', reportedHeight: 21 },
      { ...reading, id: 'recent', referencePoint: 'EAST SLAB', captureDate: '2026-12-22', reportedHeight: 19 },
      { ...reading, id: 'west', referencePoint: 'West slab', captureDate: '2026-12-22', reportedHeight: 22 }
    ]
  })
  assert.deepEqual(issues.map(item => item.id), ['overdue-past', 'height-west'])
  assert.equal(issues[1].approved, 20)
})

test('service workspace starts without demo records or a public map and reopens with its administrator', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'sbcms-service-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  assert.throws(() => createApp(directory, { serviceMode: true }), /SBCMS_ADMIN_EMAIL/)
  const credentials = { email: 'administrator@example.test', password: 'test-service-password-2026' }
  const initial = createApp(directory, { serviceMode: true, administrator: credentials })
  initial.store.db.close()
  assert.throws(() => createApp(directory, { serviceMode: false }), /SBCMS_SERVICE_MODE=1/)
  const { app, store } = createApp(directory, { serviceMode: true })
  const server = app.listen(0, '127.0.0.1')
  t.after(async () => {
    if (server.listening) await new Promise(resolve => server.close(resolve))
    store.db.close()
  })
  await new Promise((resolve, reject) => server.once('listening', resolve).once('error', reject))
  const base = 'http://127.0.0.1:' + server.address().port + '/api'
  const login = body => fetch(base + '/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  assert.equal((await login({ email: 'admin@sbcms.demo', password: 'SBCMS2025!' })).status, 401)
  assert.equal((await fetch(base + '/public/map')).status, 404)
  const signedIn = await login(credentials)
  assert.equal(signedIn.status, 200)
  const headers = { Cookie: signedIn.headers.get('set-cookie').split(';')[0] }
  const buildings = await (await fetch(base + '/buildings', { headers })).json()
  assert.deepEqual(buildings, [])
  const users = await (await fetch(base + '/users', { headers })).json()
  assert.equal(users.length, 1)
  assert.equal(users[0].role, 'Administrator')
})

test('Turf calculates overlap, expansion and plot encroachment', () => {
  const base = { approvedSetbacks: {}, actualSetbacks: {} }
  const same = analyze({ ...base, geometry: sampleGeometries(90.39,23.76) })
  const expanded = analyze({ ...base, geometry: sampleGeometries(90.39,23.76,3) })
  assert.equal(same.outsideArea,0)
  assert.equal(same.encroachmentArea,0)
  assert.ok(Math.abs(same.approvedArea-same.overlapArea)<0.001)
  assert.ok(expanded.outsideArea > expanded.encroachmentArea)
  assert.ok(expanded.encroachmentArea > 0)
  assert.ok(Math.abs(expanded.observedArea - expanded.overlapArea - expanded.outsideArea) < .001)
  assert.ok(Math.abs(expanded.deviationPercent - expanded.outsideArea / expanded.approvedArea * 100) < .001)
})

test('the assigned inspector submits and the administrator returns or approves a specific submission', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'sbcms-approvals-'))
  const { app, store } = createApp(directory)
  const server = app.listen(0, '127.0.0.1')
  t.after(async () => {
    if (server.listening) await new Promise(resolve => server.close(resolve))
    store.db.close()
    rmSync(directory, { recursive: true, force: true })
  })
  await new Promise((resolve, reject) => server.once('listening', resolve).once('error', reject))
  const api = 'http://127.0.0.1:' + server.address().port + '/api'
  async function request(path, { cookie, method = 'GET', body, status = 200 } = {}) {
    const response = await fetch(api + path, {
      method, headers: { ...(cookie && { Cookie: cookie }), ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body)
    })
    const data = await response.json()
    assert.equal(response.status, status, method + ' ' + path + ': ' + JSON.stringify(data))
    return { data, cookie: response.headers.get('set-cookie')?.split(';')[0] }
  }
  const signIn = email => request('/login', { method: 'POST', body: { email, password: 'SBCMS2025!' } })
  const admin = await signIn('admin@sbcms.demo')
  const inspector = await signIn('inspector1@sbcms.demo')
  const other = await signIn('inspector2@sbcms.demo')
  const scope = '/buildings/BW-001'
  const { data: config } = await request('/config', admin)
  assert.ok(config.inspectorAccounts.some(account => account.id === inspector.data.id))
  await request('/config', { status: 401 })
  const survey = store.insert('analyses', { buildingId: 'BW-001', type: 'drone', simulated: false, source: 'Survey package' })
  const otherSurvey = store.insert('analyses', { buildingId: 'BW-002', type: 'drone', simulated: false, source: 'Other building survey' })
  const simulation = store.insert('analyses', { buildingId: 'BW-001', type: 'drone', simulated: true })
  const visitFields = {
    stage: 'Foundation & plinth', date: '2026-12-24', inspector: inspector.data.name,
    checklist: Object.fromEntries(config.checklist.map(item => [item, 'Pass']))
  }
  const { data: visit } = await request(scope + '/records/inspections', {
    ...admin, method: 'POST', status: 201,
    body: { ...visitFields, status: 'Pending', inspectorId: inspector.data.id, approval: { status: 'Approved' } }
  })
  assert.equal(visit.approval.status, 'Draft')
  const path = '/records/inspections/' + visit.id
  const submit = session => request(path + '/submit', { ...session, method: 'POST' })
  await request('/inspection-approvals', { status: 401 })
  await request('/inspection-approvals', { ...inspector, status: 403 })
  await request(path + '/submit', { ...inspector, method: 'POST', status: 400 })
  await request(path + '/submit', { ...other, method: 'POST', status: 403 })
  await request(path, { ...other, method: 'PUT', status: 403, body: { ...visitFields, status: 'Passed' } })
  await request(path, { ...inspector, method: 'PUT', status: 400, body: { ...visitFields, status: 'Failed', surveyIds: [otherSurvey.id, simulation.id] } })
  const { data: edited } = await request(path, {
    ...inspector, method: 'PUT', body: { ...visitFields, status: 'Failed', inspector: other.data.name, surveyIds: [survey.id, survey.id] }
  })
  assert.equal(edited.inspector, inspector.data.name)
  assert.equal(edited.inspectorId, inspector.data.id)
  assert.deepEqual(edited.surveyIds, [survey.id])
  const { data: first } = await submit(inspector)
  assert.equal(first.approval.status, 'Submitted')
  assert.deepEqual(first.approval.submissions[0].surveyIds, [survey.id])
  assert.equal(first.approval.submissions[0].observations, '')
  const review = (session, decision, submissionId, status = 200, note) => request(path + '/review', {
    ...session, method: 'POST', status, body: { decision, submissionId, note }
  })
  const { data: queue } = await request('/inspection-approvals', admin)
  assert.ok(queue.some(item => item.id === visit.id && item.approval.status === 'Submitted'))
  const { data: exceptions } = await request('/exceptions', admin)
  const awaiting = exceptions.find(item => item.sourceId === visit.id && item.kind === 'Awaiting approval')
  assert.ok(awaiting?.active)
  const exceptionPath = '/exceptions/' + awaiting.id
  await request(exceptionPath, { ...other, method: 'PUT', status: 403, body: { status: 'Resolved' } })
  const { data: assigned } = await request(exceptionPath, {
    ...admin, method: 'PUT', body: { status: 'In progress', assigneeId: inspector.data.id }
  })
  assert.equal(assigned.assigneeId, inspector.data.id)
  assert.ok((await request('/exceptions', inspector)).data.some(item => item.id === awaiting.id))
  assert.ok(!(await request('/exceptions', other)).data.some(item => item.id === awaiting.id))
  await request(exceptionPath, { ...inspector, method: 'PUT', status: 409, body: { status: 'Resolved', note: 'Checked.' } })
  await request(path, { ...inspector, method: 'PUT', status: 409, body: edited })
  await review(inspector, 'Approved', first.approval.submissionId, 403)
  await review(admin, 'Changes requested', first.approval.submissionId, 400)
  const { data: returned } = await review(admin, 'Changes requested', first.approval.submissionId, 200, 'Add the slab edge measurement.')
  assert.equal(returned.approval.status, 'Changes requested')
  assert.equal((await request('/exceptions', admin)).data.find(item => item.id === awaiting.id).active, false)
  await request(exceptionPath, { ...inspector, method: 'PUT', status: 400, body: { status: 'Resolved', revision: assigned.revision } })
  await request(exceptionPath, {
    ...inspector, method: 'PUT', body: { status: 'Resolved', note: 'Review returned for correction.', revision: assigned.revision }
  })
  const { data: ownDossier } = await request(scope, inspector)
  assert.equal(ownDossier.inspections.find(item => item.id === visit.id).approval.events.at(-1).note, 'Add the slab edge measurement.')
  await request('/records/inspections?buildingId=BW-001', { status: 401 })
  const { data: records } = await request('/records/inspections?buildingId=BW-001', other)
  assert.deepEqual(records.find(item => item.id === visit.id).approval, { status: 'Changes requested' })
  await request(path, { ...inspector, method: 'PUT', body: { ...visitFields, status: 'Failed', observations: 'Slab edge measurement added.' } })
  const { data: second } = await submit(inspector)
  assert.deepEqual(second.approval.submissions.map(item => item.observations), ['', 'Slab edge measurement added.'])
  assert.ok((await request('/exceptions', admin)).data.some(item => item.id === 'review-' + second.approval.submissionId && item.active))
  await review(admin, 'Approved', first.approval.submissionId, 409)
  const { data: approved } = await review(admin, 'Approved', second.approval.submissionId)
  assert.equal(approved.status, 'Failed')
  assert.deepEqual(approved.surveyIds, [survey.id])
  assert.deepEqual(approved.approval.events.map(event => event.status), ['Submitted', 'Changes requested', 'Submitted', 'Approved'])
  await request(path, { ...admin, method: 'PUT', body: { ...visitFields, status: 'Passed' }, status: 409 })
  await review(admin, 'Approved', second.approval.submissionId, 409)
  const { data: final } = await request(scope, admin)
  assert.ok(final.audit.some(item => item.action === 'Inspection approved' && item.details.includes(visit.id)))
  assert.ok(final.inspections.some(item => !item.approval && item.inspector === inspector.data.name))
  const { data: finalForOther } = await request(scope, other)
  const stamp = finalForOther.inspections.find(item => item.id === visit.id).approval
  assert.equal(stamp.approvedBy, admin.data.name)
  assert.ok(stamp.approvedAt)
  assert.equal(stamp.events, undefined)
})

test('analysis reviews store site imagery and video, validate uploads, and require a session to read media', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'sbcms-imagery-'))
  const { app, store } = createApp(directory)
  const server = app.listen(0, '127.0.0.1')
  t.after(async () => {
    if (server.listening) await new Promise(resolve => server.close(resolve))
    store.db.close()
    rmSync(directory, { recursive: true, force: true })
  })
  await new Promise((resolve, reject) => server.once('listening', resolve).once('error', reject))
  const base = 'http://127.0.0.1:' + server.address().port + '/api'
  const session = await fetch(base + '/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'inspector1@sbcms.demo', password: 'SBCMS2025!' })
  })
  assert.equal(session.status, 200)
  const headers = { Cookie: session.headers.get('set-cookie').split(';')[0] }
  const building = base + '/buildings/BW-003'
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jMioAAAAASUVORK5CYII=', 'base64')
  const image = new Blob([png], { type: 'image/png' })
  const uploadedCount = () => readdirSync(join(directory, 'uploads')).length
  const fields = { source: 'Site survey', captureDate: '2026-12-24', notes: 'Checked the east slab.' }
  function form(values = {}, baseline = false, current = image) {
    const payload = new FormData()
    for (const [key, value] of Object.entries({ ...fields, ...values })) payload.append(key, value)
    payload.append('current', current, 'latest.png')
    if (baseline) payload.append('baseline', image, 'baseline.png')
    return payload
  }
  const upload = (type, body, authenticated = true) => fetch(building + '/analyses/' + type + '/imagery', {
    method: 'POST', headers: authenticated ? headers : undefined, body
  })
  assert.equal((await upload('drone', form(), false)).status, 401)
  assert.equal((await upload('satellite', form())).status, 400)
  assert.equal((await upload('satellite', form({ baselineDate: '2026-12-25' }, true))).status, 400)
  assert.equal((await upload('drone', form({ west: '90.42' }))).status, 400)
  assert.equal((await upload('drone', form({}, false, new Blob(['not an image'], { type: 'image/png' })))).status, 400)
  assert.equal(uploadedCount(), 0)
  const satellite = await upload('satellite', form({ baselineDate: '2026-11-10', activityFinding: 'No visible change' }, true))
  assert.equal(satellite.status, 201)
  const comparison = await satellite.json()
  assert.ok(comparison.currentImageId && comparison.baselineImageId && comparison.footprint.outsideArea > 0)
  assert.equal(comparison.simulated, false)
  assert.equal(comparison.activityFinding, 'No visible change')
  const drone = await upload('drone', form({ reportedHeight: '21.4', west: '90.42', south: '23.78', east: '90.43', north: '23.79' }))
  assert.equal(drone.status, 201)
  const flight = await drone.json()
  assert.equal(flight.reportedHeight, 21.4)
  assert.deepEqual(flight.extent, { west: 90.42, south: 23.78, east: 90.43, north: 23.79 })
  assert.equal(flight.baselineImageId, null)
  assert.equal(uploadedCount(), 3)
  const site = await fetch(building, { headers }).then(response => response.json())
  assert.ok(site.analyses.some(item => item.id === flight.id && item.currentImageId === flight.currentImageId))
  assert.ok(site.evidence.some(item => item.parentId === flight.id && item.id === flight.currentImageId))
  assert.equal((await fetch(building)).status, 401)
  assert.equal((await fetch(base + '/evidence/' + flight.currentImageId)).status, 401)
  const downloaded = await fetch(base + '/evidence/' + flight.currentImageId, { headers })
  assert.equal(downloaded.status, 200)
  assert.equal(downloaded.headers.get('content-type'), 'image/png')
  assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), png)

  const webm = Buffer.concat([Buffer.from('1a45dfa387428284', 'hex'), Buffer.from('webm')])
  const videos = (both, blob = new Blob([webm], { type: 'video/webm' })) => {
    const payload = new FormData()
    for (const [key, value] of Object.entries({ ...fields, baselineDate: '2026-11-10' })) payload.append(key, value)
    payload.append('current', blob, 'current.webm')
    if (both) payload.append('baseline', blob, 'baseline.webm')
    return payload
  }
  const videoRoute = building + '/analyses/drone/videos'
  assert.equal((await fetch(videoRoute, { method: 'POST', body: videos(true) })).status, 401)
  assert.equal((await fetch(videoRoute, { method: 'POST', headers, body: videos(false) })).status, 400)
  assert.equal((await fetch(videoRoute, { method: 'POST', headers, body: videos(true, new Blob(['wrong'], { type: 'video/webm' })) })).status, 400)
  assert.equal(uploadedCount(), 3)
  const videoResponse = await fetch(videoRoute, { method: 'POST', headers, body: videos(true) })
  assert.equal(videoResponse.status, 201)
  const videoReview = await videoResponse.json()
  assert.equal(videoReview.mediaType, 'video')
  assert.ok(videoReview.baselineVideoId && videoReview.currentVideoId)
  assert.notEqual(videoReview.baselineVideoId, videoReview.currentVideoId)
  assert.equal(videoReview.extent, null)
  assert.equal(uploadedCount(), 5)
  const videoEvidence = base + '/evidence/' + videoReview.currentVideoId
  assert.equal((await fetch(videoEvidence)).status, 401)
  const range = await fetch(videoEvidence, { headers: { ...headers, Range: 'bytes=0-3' } })
  assert.equal(range.status, 206)
  assert.equal(range.headers.get('content-type'), 'video/webm')
  assert.deepEqual(Buffer.from(await range.arrayBuffer()), webm.subarray(0, 4))
})

test('buildings, roles, inspections, attachments and case transitions persist through the REST API', async t => {
  const directory = mkdtempSync(join(tmpdir(),'sbcms-test-'))
  const { app, store } = createApp(directory)
  const server = app.listen(0,'127.0.0.1')
  t.after(async () => {
    if (server.listening) await new Promise(resolve => server.close(resolve))
    store.db.close()
    rmSync(directory,{recursive:true,force:true})
  })
  await new Promise((resolve,reject) => server.once('listening',resolve).once('error',reject))
  const base = 'http://127.0.0.1:' + server.address().port + '/api'
  let cookie
  async function request(path, method = 'GET', body, status = 200) {
    const multipart = body instanceof FormData
    const headers = { ...(cookie ? { Cookie:cookie } : {}), ...(body && !multipart ? { 'Content-Type':'application/json' } : {}) }
    const response = await fetch(base + path,{ method, headers, body: multipart ? body : body ? JSON.stringify(body) : undefined })
    assert.equal(response.status,status, method + ' ' + path + ' ' + await response.clone().text())
    if (path === '/login') cookie = response.headers.get('set-cookie')?.split(';')[0]
    return response.headers.get('content-type')?.includes('json') ? response.json() : response
  }
  const publicSites = await request('/public/map')
  await request('/buildings','GET',undefined,401)
  await request('/records/inspections','GET',undefined,401)
  await request('/buildings','POST',{},401)
  await request('/login','POST',{ email:'admin@sbcms.demo',password:'SBCMS2025!' })
  const buildings = await request('/buildings')
  assert.equal(buildings.length,30)
  const publicSite = publicSites.find(site => site.id === buildings[0].id)
  assert.equal(publicSite.plotNumber, buildings[0].plotNumber)
  assert.deepEqual(Object.keys(publicSite).sort(), ['compliance', 'geometry', 'id', 'lat', 'lng', 'location', 'name', 'plotNumber'])
  assert.equal(buildDemoRsPlots([publicSite])[0].plotNo, buildings[0].plotNumber + '/1')
  assert.equal((await request('/records/inspections')).length,60)
  const cases = await request('/records/cases')
  assert.equal(cases.filter(record => record.status === 'Potential deviation').length,10)
  assert.equal(cases.filter(record => record.status === 'Confirmed violation').length,3)
  const team = await request('/users')
  assert.equal(team.filter(user => user.role === 'Inspector').length,5)
  const created = await request('/buildings','POST',{ ...buildings[0], name:'Test building', compliance:'Pending review', geometry:undefined },201)
  const scope = '/buildings/' + created.id
  assert.equal((await request(scope)).building.name,'Test building')
  const manualProgress = await request(scope + '/records/progress','POST',{date:'2026-06-24',percent:70,notes:'Inspector estimate'},201)
  const permit = (await request(scope)).permits[0]
  const revised = await request('/records/permits/' + permit.id,'PUT',{...permit,number:'DEMO-TEST'})
  assert.equal((await request(scope)).building.permitNumber,revised.number)
  const config = await request('/config')
  const options = { stage:'Foundation & plinth', inspector:created.inspector, date:'2026-06-24', status:'Passed', observations:'Site visit complete.', checklist:Object.fromEntries(config.checklist.map(item => [item,'Pass'])) }
  const survey = { method: 'Field survey', captureDate: options.date, referencePoint: 'East slab', datum: 'Site benchmark', source: 'Survey H-1', groundElevation: 10, topElevation: 27.75, uncertainty: 0.15 }
  const heightRoute = scope + '/analyses/drone/height'
  await request(heightRoute, 'POST', { ...survey, topElevation: 9 }, 400)
  await request(heightRoute, 'POST', { ...survey, groundElevation: [] }, 400)
  const reading = await request(heightRoute, 'POST', survey, 201)
  assert.equal(reading.mediaType, 'height')
  assert.equal(reading.reportedHeight, 17.75)
  assert.equal((await request(scope)).building.actualHeight, created.actualHeight)
  const form = new FormData()
  form.append('record', JSON.stringify(options))
  form.append('files',new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jMioAAAAASUVORK5CYII=','base64')],{type:'image/png'}),'test.png')
  const inspection = await request(scope + '/records/inspections','POST',form,201)
  const evidence = (await request(scope)).evidence[0]
  assert.equal(evidence.parentId, inspection.id)
  const floorUpload = new FormData()
  floorUpload.append('level', 'Ground floor')
  floorUpload.append('files', form.get('files'))
  const [libraryPhoto] = await request(scope + '/records/evidence', 'POST', floorUpload, 201)
  assert.equal(libraryPhoto.level, 'Ground floor')
  floorUpload.set('level', 'Missing floor')
  await request(scope + '/records/evidence', 'POST', floorUpload, 400)
  await request('/evidence/' + evidence.id + '/folder', 'PUT', { level: 'Ground floor' }, 409)
  await request('/evidence/' + libraryPhoto.id + '/folder', 'PUT', { level: '' })
  const dossierWithEvidence = await request(scope)
  const folders = evidenceFolders(dossierWithEvidence.building, dossierWithEvidence.inspections, dossierWithEvidence.evidence)
  assert.deepEqual(folders.get('').map(file => file.id), [libraryPhoto.id])
  assert.deepEqual(folders.get('Foundation & plinth').map(file => file.id), [evidence.id])
  assert.deepEqual(folders.get('Ground floor'), [])
  assert.equal((await request('/evidence/' + libraryPhoto.id)).headers.get('content-type'), 'image/png')
  const customRoute = scope + '/evidence-folders'
  const custom = await request(customRoute, 'POST', { name: '  Roof repairs  ' }, 201)
  assert.equal(custom.name, 'Roof repairs')
  assert.deepEqual((await request(scope)).evidenceFolders.map(item => item.id), [custom.id])
  await request(customRoute, 'POST', { name: 'roof repairs' }, 409)
  await request(customRoute, 'POST', { name: 'General evidence' }, 409)
  floorUpload.set('level', custom.id)
  await request('/buildings/BW-001/records/evidence', 'POST', floorUpload, 400)
  const [customPhoto] = await request(scope + '/records/evidence', 'POST', floorUpload, 201)
  await request('/evidence/' + libraryPhoto.id + '/folder', 'PUT', { level: custom.id })
  const withCustom = await request(scope)
  assert.deepEqual(evidenceFolders(withCustom.building, withCustom.inspections, withCustom.evidence, withCustom.evidenceFolders)
    .get(custom.id).map(file => file.id), [customPhoto.id, libraryPhoto.id])
  const folderPath = customRoute + '/' + custom.id
  await request(folderPath, 'PUT', { name: 'Ground floor' }, 409)
  await request('/buildings/BW-001/evidence-folders/' + custom.id, 'DELETE', undefined, 404)
  const renamed = await request(folderPath, 'PUT', { name: 'Roof repair photos' })
  assert.equal(renamed.id, custom.id)
  assert.equal(renamed.name, 'Roof repair photos')
  assert.equal((await request(scope)).evidence.find(file => file.id === customPhoto.id).level, custom.id)
  const removed = await request(folderPath, 'DELETE')
  assert.equal(removed.movedFiles, 2)
  const afterDelete = await request(scope)
  assert.deepEqual(afterDelete.evidenceFolders, [])
  const afterDeleteFolders = evidenceFolders(afterDelete.building, afterDelete.inspections, afterDelete.evidence)
  assert.deepEqual(afterDeleteFolders.get('').map(file => file.id), [customPhoto.id, libraryPhoto.id])
  assert.deepEqual(afterDeleteFolders.get('Foundation & plinth').map(file => file.id), [evidence.id])
  assert.equal((await request('/evidence/' + customPhoto.id)).headers.get('content-type'), 'image/png')
  await request('/evidence/' + libraryPhoto.id + '/folder', 'PUT', { level: custom.id }, 400)
  assert.equal((await request('/evidence/' + evidence.id)).headers.get('content-type'),'image/png')
  const guest = await fetch(base + '/evidence/' + evidence.id)
  assert.equal(guest.status,401)
  const caseRecord = { category:'Footprint expansion', status:'Potential deviation', evidence:'Compare the plans.', inspection:'Awaiting field verification', reinspection:'Not scheduled' }
  const opened = await request(scope + '/records/cases','POST',caseRecord,201)
  assert.equal((await request(scope)).building.compliance,'Needs review')
  await request('/records/cases/' + opened.id,'PUT',{...opened,status:'Confirmed violation'},400)
  const stageChecks = checklistForStage(options.stage)
  const finding = stageChecks[0]
  const guidedVisit = {
    ...options, status:'Failed', checklistVersion,
    checklist: Object.fromEntries(stageChecks.map(item => [item, item === finding ? 'Concern' : 'Pass'])),
    checklistNotes: { [finding]: 'Footing location needs remeasurement.' }
  }
  const visitRoute = scope + '/records/inspections'
  await request(visitRoute,'POST',{ ...guidedVisit, checklistNotes:{} },400)
  await request(visitRoute,'POST',{ ...guidedVisit, status:'Passed' },400)
  const findingPhoto = new FormData()
  findingPhoto.append('record', JSON.stringify({ ...guidedVisit, checklistPhotoItems: [checklistForStage('Floor 1')[0]] }))
  findingPhoto.append('files', form.get('files'))
  await request(visitRoute,'POST',findingPhoto,400)
  findingPhoto.set('record', JSON.stringify({ ...guidedVisit, checklistPhotoItems: [finding] }))
  const failedVisit = await request(visitRoute,'POST',findingPhoto,201)
  const failedEvidence = (await request(scope)).evidence.find(file => file.parentId === failedVisit.id)
  assert.equal(failedEvidence.checklistItem, finding)
  assert.deepEqual(failedVisit.checklistNotes, guidedVisit.checklistNotes)
  const followUp = await request(scope + '/records/inspections','POST',{
    ...options, stage: completionStage, status:'Pending', date:'2026-07-03'
  },201)
  const confirmed = {
    ...opened,status:'Confirmed violation',inspection:'Field verified',verificationId:failedVisit.id,
    reinspectionId:followUp.id,reinspection:'Scheduled',dueDate:'2026-07-01',action:'Correct the slab edge'
  }
  await request('/records/cases/' + opened.id,'PUT',{...confirmed,verificationId:inspection.id},400)
  await request('/records/cases/' + opened.id,'PUT',confirmed,409)
  const approveAsAdmin = async visit => {
    const email = config.inspectorAccounts.find(account => account.id === visit.inspectorId).email
    await request('/login','POST',{ email,password:'SBCMS2025!' })
    const submission = await request('/records/inspections/' + visit.id + '/submit','POST',{})
    await request('/login','POST',{ email:'admin@sbcms.demo',password:'SBCMS2025!' })
    return request('/records/inspections/' + visit.id + '/review','POST',{ submissionId: submission.approval.submissionId, decision: 'Approved' })
  }
  const approvedFinding = await approveAsAdmin(failedVisit)
  assert.deepEqual(approvedFinding.approval.submissions[0].checklistNotes, guidedVisit.checklistNotes)
  assert.deepEqual(approvedFinding.approval.submissions[0].fileIds, [failedEvidence.id])
  assert.equal((await request(scope)).inspectionProgress.verified, 0)
  await request('/records/cases/' + opened.id,'PUT',confirmed)
  assert.equal((await request(scope)).building.compliance,'Confirmed violation')
  const resolved = {...confirmed,status:'Resolved',reinspection:'Completed',action:'Site corrected'}
  await request('/records/cases/' + opened.id,'PUT',resolved,400)
  const completion = new FormData()
  completion.append('record', JSON.stringify({...options,stage:completionStage,date:followUp.date,surveyIds:[reading.id]}))
  completion.append('files',form.get('files'))
  await request('/records/inspections/' + followUp.id,'PUT',completion)
  assert.ok((await request(scope)).evidence.some(file => file.parentId === followUp.id))
  await request('/records/cases/' + opened.id,'PUT',resolved,409)
  const beforeCompletion = (await request(scope)).building
  const completionWith = id => ({ ...beforeCompletion, construction:'Completed', completionInspectionId:id })
  await request(scope,'PUT',completionWith(failedVisit.id),409)
  await request(scope,'PUT',completionWith(followUp.id),409)
  await approveAsAdmin(inspection)
  const afterFoundation = (await request(scope)).inspectionProgress
  assert.equal(afterFoundation.verified, 1)
  assert.equal(afterFoundation.total, created.approvedFloors + 2)
  assert.equal(afterFoundation.stages[0].visitId, inspection.id)
  const repeat = await request(scope + '/records/inspections', 'POST', { ...options, date: '2026-06-25' }, 201)
  await approveAsAdmin(repeat)
  assert.equal((await request(scope)).inspectionProgress.verified, 1)
  await request(scope,'PUT',completionWith(inspection.id),409)
  assert.deepEqual((await approveAsAdmin(followUp)).surveyIds,[reading.id])
  const approvedProgress = await request(scope)
  assert.equal(approvedProgress.inspectionProgress.verified, 2)
  assert.equal(approvedProgress.inspectionProgress.stages.at(-1).visitId, followUp.id)
  assert.deepEqual(approvedProgress.progress, [manualProgress])
  assert.equal(approvedProgress.building.construction, beforeCompletion.construction)
  await request('/records/cases/' + opened.id,'PUT',resolved)
  await request('/records/inspections/' + followUp.id,'PUT',{...options,status:'Failed',date:followUp.date},409)
  assert.equal((await request(scope)).building.compliance,'Pending review')
  const ready = { ...(await request(scope)).building, construction:'Completed', completionInspectionId:followUp.id }
  await request(scope,'PUT',{...ready,completedOn:'2026-07-04'},400)
  const completed = await request(scope,'PUT',ready)
  assert.equal(completed.completionInspectionId,followUp.id)
  assert.equal(completed.completedOn,followUp.date)
  assert.equal((await request(scope + '/analyses/ai','POST',{},201)).simulated,true)
  assert.equal((await request(scope + '/integrations','POST',{provider:'RAJUK permit portal'},201)).simulated,true)
  const gisIntegration = await request(scope + '/integrations','POST',{provider:'Government GIS registry'},201)
  assert.equal(gisIntegration.simulated,true)
  assert.equal(gisIntegration.portalUrl,RAJUK_MASTERPLAN_URL)
  const viewer = await request('/users','POST',{name:'Test viewer',email:'viewer@example.com',role:'Viewer',password:'ViewerPass123'},201)
  // GLB 2.0 upload, header validation, serving, RBAC and deletion
  const uploadsBefore = readdirSync(join(directory,'uploads')).length
  const badModel = new FormData()
  badModel.append('model', new Blob([Buffer.from('not a real glb')], { type:'model/gltf-binary' }), 'fake.glb')
  await request(scope + '/models','POST',badModel,400)
  assert.equal(readdirSync(join(directory,'uploads')).length, uploadsBefore)

  const jsonChunk = Buffer.from(JSON.stringify({ asset: { version: '2.0' } }))
  const pad = (4 - (jsonChunk.length % 4)) % 4
  const padded = Buffer.concat([jsonChunk, Buffer.alloc(pad, 0x20)])
  const glb = Buffer.alloc(12 + 8 + padded.length)
  glb.writeUInt32LE(0x46546C67, 0)
  glb.writeUInt32LE(2, 4)
  glb.writeUInt32LE(glb.length, 8)
  glb.writeUInt32LE(padded.length, 12)
  glb.writeUInt32LE(0x4E4F534A, 16)
  padded.copy(glb, 20)
  const goodModel = new FormData()
  goodModel.append('title', 'Test massing')
  goodModel.append('model', new Blob([glb], { type:'model/gltf-binary' }), 'massing.glb')
  const uploadedModel = await request(scope + '/models','POST',goodModel,201)
  assert.equal(uploadedModel.kind, 'Model')
  assert.equal(uploadedModel.mime, 'model/gltf-binary')
  assert.equal((await request('/evidence/' + uploadedModel.id)).headers.get('content-type'), 'model/gltf-binary')
  assert.equal(readdirSync(join(directory,'uploads')).length, uploadsBefore + 1)

  await request('/login','POST',{email:viewer.email,password:'ViewerPass123'})
  await request(customRoute, 'POST', { name: 'Viewer folder' }, 403)
  await request(folderPath, 'PUT', { name: 'Viewer rename' }, 403)
  await request(folderPath, 'DELETE', undefined, 403)
  await request('/buildings','POST',{},403)
  await request(scope + '/models','POST',goodModel,403)
  await request('/models/' + uploadedModel.id,'DELETE',undefined,403)

  await request('/login','POST',{ email:'admin@sbcms.demo',password:'SBCMS2025!' })
  await request('/models/' + uploadedModel.id,'DELETE',undefined,200)
  assert.equal(readdirSync(join(directory,'uploads')).length, uploadsBefore)
  assert.ok((await request(scope)).audit.length >= 9)
})

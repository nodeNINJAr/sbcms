import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createApp } from '../server/index.js'
import { analyze, sampleGeometries } from '../server/spatial.js'
import { RAJUK_LAYERS, RAJUK_MASTERPLAN_URL, rajukPlotUrl } from '../src/layers.js'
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
  const buildings = await request('/buildings')
  assert.equal(buildings.length,30)
  const publicSites = await request('/public/map')
  const publicSite = publicSites.find(site => site.id === buildings[0].id)
  assert.equal(publicSite.plotNumber, buildings[0].plotNumber)
  assert.deepEqual(Object.keys(publicSite).sort(), ['compliance', 'geometry', 'id', 'lat', 'lng', 'location', 'name', 'plotNumber'])
  assert.equal(buildDemoRsPlots([publicSite])[0].plotNo, buildings[0].plotNumber + '/1')
  assert.equal((await request('/records/inspections')).length,60)
  const cases = await request('/records/cases')
  assert.equal(cases.filter(record => record.status === 'Potential deviation').length,10)
  assert.equal(cases.filter(record => record.status === 'Confirmed violation').length,3)
  await request('/buildings','POST',{},401)
  await request('/login','POST',{ email:'admin@sbcms.demo',password:'SBCMS2025!' })
  const team = await request('/users')
  assert.equal(team.filter(user => user.role === 'Inspector').length,5)
  const created = await request('/buildings','POST',{ ...buildings[0], name:'Test building', compliance:'Pending review', geometry:undefined },201)
  const scope = '/buildings/' + created.id
  assert.equal((await request(scope)).building.name,'Test building')
  const permit = (await request(scope)).permits[0]
  const revised = await request('/records/permits/' + permit.id,'PUT',{...permit,number:'DEMO-TEST'})
  assert.equal((await request(scope)).building.permitNumber,revised.number)
  const config = await request('/config')
  const options = { stage:'Foundation & plinth', inspector:created.inspector, date:'2026-06-24', status:'Passed', observations:'Site visit complete.', checklist:Object.fromEntries(config.checklist.map(item => [item,'Pass'])) }
  const form = new FormData()
  form.append('record', JSON.stringify(options))
  form.append('files',new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jMioAAAAASUVORK5CYII=','base64')],{type:'image/png'}),'test.png')
  const inspection = await request(scope + '/records/inspections','POST',form,201)
  const evidence = (await request(scope)).evidence[0]
  assert.equal(evidence.parentId, inspection.id)
  assert.equal((await request('/evidence/' + evidence.id)).headers.get('content-type'),'image/png')
  const caseRecord = { category:'Footprint expansion', status:'Potential deviation', evidence:'Compare the plans.', inspection:'Awaiting field verification', reinspection:'Not scheduled' }
  const opened = await request(scope + '/records/cases','POST',caseRecord,201)
  assert.equal((await request(scope)).building.compliance,'Needs review')
  await request('/records/cases/' + opened.id,'PUT',{...opened,status:'Confirmed violation'},400)
  const failedVisit = await request(scope + '/records/inspections','POST',{
    ...options, status:'Failed', checklist:{...options.checklist,[config.checklist[0]]:'Concern'}
  },201)
  const followUp = await request(scope + '/records/inspections','POST',{
    ...options, status:'Pending', date:'2026-07-03'
  },201)
  const confirmed = {
    ...opened,status:'Confirmed violation',inspection:'Field verified',verificationId:failedVisit.id,
    reinspectionId:followUp.id,reinspection:'Scheduled',dueDate:'2026-07-01',action:'Correct the slab edge'
  }
  await request('/records/cases/' + opened.id,'PUT',{...confirmed,verificationId:inspection.id},400)
  await request('/records/cases/' + opened.id,'PUT',confirmed)
  assert.equal((await request(scope)).building.compliance,'Confirmed violation')
  const resolved = {...confirmed,status:'Resolved',reinspection:'Completed',action:'Site corrected'}
  await request('/records/cases/' + opened.id,'PUT',resolved,400)
  const completion = new FormData()
  completion.append('record', JSON.stringify({...options,date:followUp.date}))
  completion.append('files',form.get('files'))
  await request('/records/inspections/' + followUp.id,'PUT',completion)
  assert.ok((await request(scope)).evidence.some(file => file.parentId === followUp.id))
  await request('/records/cases/' + opened.id,'PUT',resolved)
  await request('/records/inspections/' + followUp.id,'PUT',{...options,status:'Failed',date:followUp.date},400)
  assert.equal((await request(scope)).building.compliance,'Pending review')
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
  await request('/buildings','POST',{},403)
  await request(scope + '/models','POST',goodModel,403)
  await request('/models/' + uploadedModel.id,'DELETE',undefined,403)

  await request('/login','POST',{ email:'admin@sbcms.demo',password:'SBCMS2025!' })
  await request('/models/' + uploadedModel.id,'DELETE',undefined,200)
  assert.equal(readdirSync(join(directory,'uploads')).length, uploadsBefore)
  assert.ok((await request(scope)).audit.length >= 9)
})

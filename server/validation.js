import { booleanValid, area } from '@turf/turf'
import { sampleGeometries } from './spatial.js'
import { categories, checklist, stages } from './demo.js'

export const construction = ['Planned','Under construction','Completed','On hold']
export const compliance = ['Compliant','Needs review','Confirmed violation','Pending review']
export const caseTransitions = {
  'Potential deviation': ['Potential deviation','Confirmed violation','Cleared'],
  'Confirmed violation': ['Confirmed violation','Resolved'],
  Cleared: ['Cleared','Potential deviation'],
  Resolved: ['Resolved','Potential deviation']
}
export const caseStatuses = Object.keys(caseTransitions)
export const inspectionStatuses = ['Pending','Passed','Needs review','Failed']
export const reviewStatuses = ['Awaiting field verification','Scheduled','Field verified']
export const reinspectionStatuses = ['Not scheduled','Scheduled','Completed']
export const permitStatuses = ['Draft','Issued','Expired','Suspended']

export function assert(condition, message, status = 400) {
  if (!condition) throw Object.assign(new Error(message), { status })
}

export function string(value, label, optional = false, limit = 2500) {
  assert(typeof value === 'string' && value.trim().length <= limit && (optional || value.trim()), label + ' is required or invalid.')
  return value.trim()
}

function number(value, label, min, max, integer = false) {
  assert(value !== '' && value !== null && value !== undefined && typeof value !== 'boolean', label + ' is required.')
  const result = Number(value)
  assert(Number.isFinite(result) && result >= min && result <= max && (!integer || Number.isInteger(result)), label + ' is out of range.')
  return result
}

export function choice(value, options, label) {
  assert(options.includes(value), 'Select a valid ' + label + '.')
  return value
}

function date(value) {
  assert(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value), 'Select a valid date.')
  const parsed = new Date(value)
  assert(Number.isFinite(+parsed) && parsed.toISOString().slice(0, 10) === value, 'Select a valid date.')
  return value
}

export function imageryValues(body, type, hasBaseline) {
  const captureDate = date(body.captureDate)
  const baselineDate = hasBaseline ? date(body.baselineDate) : null
  assert(!baselineDate || baselineDate <= captureDate, 'The baseline date must be on or before the current capture date.')
  assert(hasBaseline || !body.baselineDate, 'Upload a baseline image for the baseline date.')
  const coordinateFields = [
    ['west', 'West longitude', -180, 180], ['south', 'South latitude', -85.05112878, 85.05112878],
    ['east', 'East longitude', -180, 180], ['north', 'North latitude', -85.05112878, 85.05112878]
  ]
  const hasExtent = coordinateFields.some(([key]) => body[key] != null && body[key] !== '')
  const extent = hasExtent ? Object.fromEntries(coordinateFields.map(([key, label, min, max]) => [
    key, number(string(body[key] ?? '', label, false, 40), label, min, max)
  ])) : null
  assert(!extent || (extent.west < extent.east && extent.south < extent.north), 'Enter a west/south corner and an east/north corner with a positive extent.')
  const height = type === 'drone' ? string(body.reportedHeight ?? '', 'Height from survey report', true, 40) : ''
  const reportedHeight = height ? number(height, 'Height from survey report', 0, 1500) : null
  return {
    source: string(body.source, 'Imagery source or flight reference', false, 160),
    captureDate, baselineDate, extent, reportedHeight,
    notes: string(body.notes ?? '', 'Review notes', true)
  }
}

function polygonFeature(feature, label) {
  const geometry = feature?.geometry
  assert(feature?.type === 'Feature' && ['Polygon','MultiPolygon'].includes(geometry?.type), label + ' must be a GeoJSON polygon feature.')
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
  const validPoint = point => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite) && Math.abs(point[0]) <= 180 && Math.abs(point[1]) <= 90
  assert(Array.isArray(polygons) && polygons.length && polygons.every(poly =>
    Array.isArray(poly) && poly.length && poly.every(ring => Array.isArray(ring) && ring.length >= 4 && ring.every(validPoint) &&
      ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1])), label + ' contains an invalid ring.')
  const normalized = { type: 'Feature', properties: {}, geometry }
  assert(booleanValid(normalized) && area(normalized) > 0, label + ' contains invalid geometry.')
  return normalized
}

export function buildingValues(body, previous) {
  const lat = number(body.lat, 'Latitude', -85, 85)
  const lng = number(body.lng, 'Longitude', -180, 180)
  const geometry = body.geometry ? {
    plot: polygonFeature(body.geometry.plot, 'Plot'),
    approved: polygonFeature(body.geometry.approved, 'Approved footprint'),
    observed: body.geometry.observed ? polygonFeature(body.geometry.observed, 'Observed footprint') : null
  } : previous ? {
    ...previous.geometry,
    ...Object.fromEntries(Object.entries(previous.geometry).map(([key, item]) => {
      if (!item) return [key, item]
      const translate = (coordinates) => typeof coordinates[0] === 'number'
        ? [coordinates[0] + lng - previous.lng, coordinates[1] + lat - previous.lat]
        : coordinates.map(translate)
      return [key, { ...item, geometry: { ...item.geometry, coordinates: translate(item.geometry.coordinates) } }]
    }))
  } : { ...sampleGeometries(lng, lat), observed: null }
  const setbacks = (key) => Object.fromEntries(['Front','Rear','Left','Right'].map(side => [side, number(body[key]?.[side], side + ' setback', 0, 500)]))
  return {
    name: string(body.name, 'Building name', false, 120), location: string(body.location, 'Location', false, 150),
    plotNumber: string(body.plotNumber, 'Plot number', false, 80), permitNumber: string(body.permitNumber, 'Permit number', false, 80),
    lat, lng, geometry, approvedFloors: number(body.approvedFloors, 'Approved floors', 1, 100, true),
    actualFloors: number(body.actualFloors, 'Actual floors', 0, 100, true),
    approvedHeight: number(body.approvedHeight, 'Approved height', 1, 1000),
    actualHeight: number(body.actualHeight, 'Actual height', 0, 1000),
    plotArea: number(body.plotArea, 'Plot area', 1, 100000000),
    construction: choice(body.construction, construction, 'construction status'),
    compliance: choice(body.compliance, compliance, 'compliance status'),
    inspector: string(body.inspector, 'Inspector', false, 120),
    approvedSetbacks: setbacks('approvedSetbacks'), actualSetbacks: setbacks('actualSetbacks')
  }
}

export function recordValues(table, body, building, previous) {
  switch (table) {
    case 'inspections': return {
      stage: choice(body.stage, [...stages(building.approvedFloors), previous?.stage].filter(Boolean), 'inspection stage'),
      status: choice(body.status, inspectionStatuses, 'inspection outcome'),
      inspector: string(body.inspector, 'Inspector', false, 120), date: date(body.date),
      observations: string(body.observations ?? '', 'Observations', true),
      checklist: Object.fromEntries(checklist.map(item => [item, choice(body.checklist?.[item],
        body.status === 'Pending' ? ['Pass','Concern','Not assessed'] : ['Pass','Concern','N/A'], item)]))
    }
    case 'cases': {
      const status = choice(body.status, caseStatuses, 'case status')
      assert((previous ? caseTransitions[previous.status] : ['Potential deviation']).includes(status),
        'Open a potential case first and follow the verification and resolution workflow.')
      const inspection = choice(body.inspection, reviewStatuses, 'inspection status')
      const reinspection = choice(body.reinspection, reinspectionStatuses, 'reinspection status')
      if (['Confirmed violation','Cleared','Resolved'].includes(status)) assert(inspection === 'Field verified', 'Field verification is required.')
      if (status === 'Resolved') assert(reinspection === 'Completed', 'Complete reinspection before resolving a case.')
      const dateOrBlank = value => value ? date(value) : ''
      const action = string(body.action ?? '', 'Corrective action', !['Confirmed violation','Resolved'].includes(status))
      const dueDate = dateOrBlank(body.dueDate)
      if (['Confirmed violation','Resolved'].includes(status)) assert(dueDate, 'Enter a corrective action due date.')
      return {
        status, inspection, reinspection, category: choice(body.category, categories, 'category'), action, dueDate,
        evidence: string(body.evidence, 'Supporting evidence'),
        owner: string(body.owner ?? previous?.owner ?? building.inspector, 'Case owner', false, 120),
        verificationId: string(body.verificationId ?? previous?.verificationId ?? '', 'Verification inspection', true, 100),
        reinspectionId: string(body.reinspectionId ?? previous?.reinspectionId ?? '', 'Follow-up inspection', true, 100)
      }
    }
    case 'permits': return { number: string(body.number, 'Permit number'), date: date(body.date), status: choice(body.status, permitStatuses, 'permit status'), notes: string(body.notes ?? '', 'Notes', true) }
    case 'plans': return { title: string(body.title, 'Plan title'), revision: string(body.revision, 'Revision'), date: date(body.date), notes: string(body.notes ?? '', 'Notes', true) }
    case 'progress': return { date: date(body.date), percent: number(body.percent, 'Progress', 0, 100), notes: string(body.notes ?? '', 'Notes', true) }
  }
}

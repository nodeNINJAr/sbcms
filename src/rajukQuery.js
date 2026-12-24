import { area, booleanPointInPolygon } from '@turf/turf'

export const RAJUK_BOUNDARY_QUERY_URL = 'https://masterplan.rajuk.gov.bd/server/rest/services/Hosted/dhaka_geoPoly_3857/FeatureServer/0/query'

const SQM_PER_KATHA = 66.8902 // 720 sq ft
const SQM_PER_DECIMAL = 40.4686 // 435.6 sq ft

export const sqmToKatha = sqm => Number.isFinite(sqm) && sqm > 0 ? sqm / SQM_PER_KATHA : null
export const sqmToDecimal = sqm => Number.isFinite(sqm) && sqm > 0 ? sqm / SQM_PER_DECIMAL : null

function pick(props, keys) {
  for (const key of keys) {
    if (props[key] !== undefined && props[key] !== null && String(props[key]).trim() !== '') {
      return String(props[key]).trim()
    }
    const found = Object.keys(props).find(k => k.toLowerCase() === key.toLowerCase())
    if (found && props[found] !== undefined && props[found] !== null && String(props[found]).trim() !== '') {
      return String(props[found]).trim()
    }
  }
  return ''
}

function featureCenter(feature) {
  const geom = feature?.geometry
  if (!geom) return null
  const coords = geom.type === 'Polygon'
    ? geom.coordinates.flat()
    : geom.type === 'MultiPolygon'
      ? geom.coordinates.flat(2)
      : geom.type === 'Point'
        ? [geom.coordinates]
        : []
  if (!coords.length) return null
  let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity
  for (const [lng, lat] of coords) {
    if (lng < minLng) minLng = lng
    if (lng > maxLng) maxLng = lng
    if (lat < minLat) minLat = lat
    if (lat > maxLat) maxLat = lat
  }
  return { lat: (minLat + maxLat) / 2, lng: (minLng + maxLng) / 2 }
}

/**
 * Normalizes any GeoJSON polygon/multipolygon feature (demo or user-imported
 * cadastral GeoJSON) into a consistent plot record while preserving every raw attribute.
 */
export function normalizePlotFeature(feature, index = 0, source = 'imported') {
  if (!feature || feature.type !== 'Feature' || !['Polygon', 'MultiPolygon'].includes(feature.geometry?.type)) {
    return null
  }
  const props = feature.properties || {}
  let computedArea = null
  try { computedArea = area(feature) } catch { computedArea = null }
  const rawArea = Number(pick(props, ['SHAPE__Area', 'area', 'area_sqm', 'plotArea', 'PLOT_AREA']))
  const areaSqm = Number.isFinite(rawArea) && rawArea > 0 ? rawArea : computedArea
  const plotNo = pick(props, ['plotNo', 'plot_no', 'PLOT_NO', 'plotNumber', 'PERMIT_PLOT', 'dag_no', 'RS_DAG', 'DAG_NO', 'Plot']) || `Plot ${index + 1}`
  const mouza = pick(props, ['mouza', 'mouza_name', 'MOUZA_NAME', 'MOUZA', 'rs_mouza', 'location']) || 'Unspecified Mouza'
  const center = featureCenter(feature)

  return {
    id: `${source}:${mouza}:${plotNo}:${index}`,
    source,
    plotNo,
    mouza,
    rsDag: pick(props, ['rsDag', 'rs_dag', 'RS_DAG', 'dag_no', 'DAG_NO']),
    khatian: pick(props, ['khatian', 'khatian_no', 'KHATIAN', 'RS_KHATIAN']),
    jlNo: pick(props, ['jlNo', 'jl_no', 'JL_NO']),
    sheetNo: pick(props, ['sheetNo', 'sheet_no', 'SHEET_NO']),
    landUse: pick(props, ['landUse', 'land_use', 'LANDUSE', 'proposed_landuse', 'zone', 'ZONE']),
    far: pick(props, ['far', 'FAR', 'max_far']),
    roadWidth: pick(props, ['roadWidth', 'road_width', 'ROAD_WIDTH']),
    buildingId: pick(props, ['buildingId', 'building_id']) || null,
    areaSqm,
    center,
    feature,
    attributes: props
  }
}

/**
 * Parses an uploaded GeoJSON FeatureCollection or single Feature into plot records.
 */
export function parseImportedMouzaGeoJSON(rawText, fallbackName = 'Imported') {
  const parsed = JSON.parse(rawText)
  const features = parsed?.type === 'FeatureCollection' && Array.isArray(parsed.features)
    ? parsed.features
    : parsed?.type === 'Feature'
      ? [parsed]
      : null
  if (!features) throw new Error('Select a valid GeoJSON FeatureCollection or Feature file.')
  const plots = features
    .map((feature, index) => {
      const normalized = normalizePlotFeature(feature, index, 'imported')
      if (!normalized) return null
      if (normalized.mouza === 'Unspecified Mouza') normalized.mouza = fallbackName
      return normalized
    })
    .filter(Boolean)
  if (!plots.length) throw new Error('No Polygon or MultiPolygon plot features found in this file.')
  return plots
}

/**
 * Resolves the RS plot containing a clicked WGS84 point. Imported cadastral
 * plots take precedence over demonstration plots.
 */
export function findPlotAtPoint(plots, lat, lng) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  const point = [lng, lat]
  const ordered = [...plots].sort((a, b) => (b.source === 'imported' ? 1 : 0) - (a.source === 'imported' ? 1 : 0))
  for (const plot of ordered) {
    try { if (booleanPointInPolygon(point, plot.feature)) return plot }
    catch { /* Skip a malformed imported polygon. */ }
  }
  return null
}

/**
 * Builds clearly-labeled demonstration Mouza & Plot records from existing
 * SBCMS buildings so the Mouza/Plot selector works immediately offline.
 */
export function buildDemoMouzaPlots(buildings = []) {
  return buildings.map((building, index) => {
    const plotFeature = building.geometry?.plot
    if (!plotFeature) return null
    const rsDag = String(120 + index * 3)
    const khatian = String(45 + index)
    const jlNo = String(12 + (index % 9))
    const props = {
      'Plot No': building.plotNumber,
      'Mouza (Demo)': building.location,
      'RS Dag (Demo)': rsDag,
      'Khatian (Demo)': khatian,
      'JL No (Demo)': jlNo,
      'Building ID': building.id,
      'Building Name': building.name,
      'Permit No': building.permitNumber,
      'Compliance': building.compliance,
      'Construction': building.construction,
      'Approved Floors': building.approvedFloors,
      'Actual Floors': building.actualFloors,
      'Approved Height (m)': building.approvedHeight,
      'Actual Height (m)': building.actualHeight,
      'Inspector': building.inspector
    }
    const base = normalizePlotFeature(
      { type: 'Feature', properties: props, geometry: plotFeature.geometry },
      index,
      'demo'
    )
    if (!base) return null
    return {
      ...base,
      id: `demo:${building.location}:${building.plotNumber}:${building.id}`,
      plotNo: building.plotNumber,
      mouza: building.location,
      rsDag,
      khatian,
      jlNo,
      buildingId: building.id
    }
  }).filter(Boolean)
}

function plotBounds(feature) {
  const coords = feature?.geometry?.type === 'Polygon' ? feature.geometry.coordinates[0] : null
  if (!Array.isArray(coords) || coords.length < 4) return null
  const minLng = Math.min(...coords.map(point => point[0]))
  const maxLng = Math.max(...coords.map(point => point[0]))
  const minLat = Math.min(...coords.map(point => point[1]))
  const maxLat = Math.max(...coords.map(point => point[1]))
  // Only split axis-aligned rectangular plots; keep other shapes intact.
  if (coords.some(([x, y]) => (x !== minLng && x !== maxLng) || (y !== minLat && y !== maxLat))) return null
  return [minLng, minLat, maxLng, maxLat]
}

const demoLandUses = ['Residential', 'Commercial', 'Mixed use', 'Residential']
const demoRoads = ['20 ft', '25 ft', '30 ft', '40 ft']

/**
 * Subdivides demonstration building plots into clickable RS-style cadastral
 * parcels with Plot No, RS Dag, Khatian, JL No, area, land use and FAR.
 * These are fictional demo values, not official RAJUK land records.
 */
export function buildDemoRsPlots(buildings = []) {
  return buildings.flatMap((building, index) => {
    const plot = building.geometry?.plot
    if (!plot) return []
    const rect = plotBounds(plot)
    const cells = rect
      ? (() => {
        const [w, s, e, n] = rect
        const mx = (w + e) / 2
        const my = (s + n) / 2
        return [[w, s, mx, my], [mx, s, e, my], [w, my, mx, n], [mx, my, e, n]]
      })()
      : [null]
    return cells.map((cell, part) => {
      const geometry = cell
        ? { type: 'Polygon', coordinates: [[[cell[0], cell[1]], [cell[2], cell[1]], [cell[2], cell[3]], [cell[0], cell[3]], [cell[0], cell[1]]]] }
        : plot.geometry
      const rsDag = String(120 + index * 3 + part)
      const props = {
        'Plot No': rect ? `${building.plotNumber}/${part + 1}` : building.plotNumber,
        'Mouza (Demo)': building.location,
        'RS Dag (Demo)': rsDag,
        'Khatian (Demo)': String(45 + index),
        'JL No (Demo)': String(12 + (index % 9)),
        'Sheet No (Demo)': String(1 + (index % 12)),
        'Landuse (Demo)': demoLandUses[index % demoLandUses.length],
        'FAR (Demo)': String(3 + (index % 4) * 0.5),
        'Road Width (Demo)': demoRoads[(index + part) % demoRoads.length],
        'Building ID': building.id,
        'Building Name': building.name,
        'Permit No': building.permitNumber,
        'Compliance': building.compliance,
        'Construction': building.construction,
        'Approved Floors': building.approvedFloors,
        'Actual Floors': building.actualFloors,
        'Approved Height (m)': building.approvedHeight,
        'Actual Height (m)': building.actualHeight,
        'Inspector': building.inspector
      }
      const base = normalizePlotFeature({ type: 'Feature', properties: props, geometry }, index * 4 + part, 'demo')
      if (!base) return null
      return {
        ...base,
        id: `demo-rs:${building.id}:${part}`,
        plotNo: props['Plot No'],
        mouza: building.location,
        rsDag,
        khatian: props['Khatian (Demo)'],
        jlNo: props['JL No (Demo)'],
        sheetNo: props['Sheet No (Demo)'],
        landUse: props['Landuse (Demo)'],
        far: props['FAR (Demo)'],
        roadWidth: props['Road Width (Demo)'],
        buildingId: building.id
      }
    }).filter(Boolean)
  })
}

export function extractBoundaryInfo(feature) {
  const p = feature?.properties || {}
  const areaSqm = Number(p.SHAPE__Area)
  const perimeterM = Number(p.SHAPE__Length)
  return {
    division: pick(p, ['division_name']),
    district: pick(p, ['district_name']),
    city: pick(p, ['city_name']),
    upazilaThana: pick(p, ['upazila_thana_name']),
    municipality: pick(p, ['municipality_name']),
    unionWard: pick(p, ['union_ward_name']),
    zoneGeocode: pick(p, ['zone_geocode']),
    unionGeocode: pick(p, ['union_geocode']),
    upazilaGeocode: pick(p, ['upazila_geocode']),
    districtGeocode: pick(p, ['district_geocode']),
    divisionGeocode: pick(p, ['division_geocode']),
    areaSqKm: Number.isFinite(areaSqm) && areaSqm > 0 ? areaSqm / 1_000_000 : null,
    perimeterKm: Number.isFinite(perimeterM) && perimeterM > 0 ? perimeterM / 1000 : null,
    raw: p
  }
}

/**
 * Live query against RAJUK's public unauthenticated ArcGIS FeatureServer
 * (Hosted/dhaka_geoPoly_3857/FeatureServer/0) returning the intersecting
 * administrative boundary polygon and all attributes for a WGS84 point.
 */
export async function queryRajukBoundary(lat, lng, signal) {
  const params = new URLSearchParams({
    geometry: `${lng},${lat}`,
    geometryType: 'esriGeometryPoint',
    inSR: '4326',
    outSR: '4326',
    spatialRel: 'esriSpatialRelIntersects',
    outFields: '*',
    returnGeometry: 'true',
    f: 'geojson'
  })
  const response = await fetch(`${RAJUK_BOUNDARY_QUERY_URL}?${params.toString()}`, { signal })
  if (!response.ok) throw new Error('RAJUK boundary service returned HTTP ' + response.status + '.')
  const data = await response.json()
  if (data.error) throw new Error(data.error.message || 'RAJUK boundary query failed.')
  const feature = data.features?.[0] || null
  if (!feature) return null
  return { feature, info: extractBoundaryInfo(feature) }
}

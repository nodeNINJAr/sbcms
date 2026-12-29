import { fromUrl } from 'geotiff'
import proj4 from 'proj4'
import { bbox, booleanPointInPolygon, clone, coordEach } from '@turf/turf'

const bucket = 'https://storage.googleapis.com/open-buildings-temporal-data/v1/'
const manifests = new Map()

async function loadManifest(zone, year) {
  // S2 level-2 cell 37 covers the Dhaka service area.
  const key = '37_EPSG_326' + zone + '_' + year + '_06_30.json'
  if (!manifests.has(key)) {
    const request = fetch(bucket + 'manifests/' + key, { signal: AbortSignal.timeout(15000) })
      .then(response => {
        if (!response.ok) throw new Error('Manifest unavailable')
        return response.json()
      }).catch(error => { manifests.delete(key); throw error })
    manifests.set(key, request)
  }
  return manifests.get(key)
}

export function summarizeHeight(heights, presence, inside) {
  const values = []
  let total = 0
  for (let i = 0; i < heights.length; i++) {
    if (!inside(i)) continue
    total++
    if (presence[i] >= 0.5 && heights[i] > 0 && Number.isFinite(heights[i])) values.push(heights[i])
  }
  const coverage = total ? values.length / total : 0
  if (coverage < 0.5) return { height: null, coverage, reason: 'Insufficient building signal across this footprint.' }
  values.sort((a, b) => a - b)
  const mid = Math.floor(values.length / 2)
  return { height: (values[mid] + values[Math.floor((values.length - 1) / 2)]) / 2, coverage }
}

export async function satelliteHeight(building, year) {
  const zone = building.lng < 90 ? 45 : 46
  const project = proj4('EPSG:4326', '+proj=utm +zone=' + zone + ' +datum=WGS84 +units=m')
  const shape = clone(building.geometry.observed || building.geometry.approved)
  coordEach(shape, point => {
    const [x, y] = project.forward(point)
    point[0] = x
    point[1] = y
  })
  const [left, bottom, right, top] = bbox(shape, { recompute: true })
  delete shape.bbox
  if (right - left > 250 || top - bottom > 250) return { height: null, reason: 'Footprint exceeds the 250 m sampling limit.' }
  const manifest = await loadManifest(zone, year)
  const tile = manifest.tilesets[0].sources.find(({ affineTransform: a, dimensions: d }) =>
    left >= a.translateX && right <= a.translateX + d.width * a.scaleX &&
    top <= a.translateY && bottom >= a.translateY + d.height * a.scaleY)
  if (!tile) return { height: null, reason: 'No single archive tile covers this footprint.' }
  const { translateX: x, translateY: y, scaleX: dx, scaleY: dy } = tile.affineTransform
  const col = Math.floor((left - x) / dx), row = Math.floor((top - y) / dy)
  const window = [col, row, Math.ceil((right - x) / dx), Math.ceil((bottom - y) / dy)]
  const url = bucket + 'geotiffs/37' + tile.uris[0]
  const signal = AbortSignal.timeout(30000)
  const tiff = await fromUrl(url, { cacheSize: 32 }, signal)
  const image = await tiff.getImage()
  const samples = ['building_height', 'building_presence'].map(id => manifest.bands.find(b => b.id === id).tilesetBandIndex)
  const pixels = await image.readRasters({ window, samples, signal })
  const result = summarizeHeight(pixels[0], pixels[1], i => booleanPointInPolygon([
    x + (col + i % pixels.width + 0.5) * dx,
    y + (row + Math.floor(i / pixels.width) + 0.5) * dy
  ], shape))
  return { ...result, url }
}

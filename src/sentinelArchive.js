import proj4 from 'proj4'
import { archiveExtent, archiveImageSize as outputSize } from './satelliteGrid.js'

const catalog = 'https://earth-search.aws.element84.com/v1'
const collection = 'sentinel-2-c1-l2a'
const rasterOrigin = 'https://e84-earth-search-sentinel-data.s3.us-west-2.amazonaws.com'
const earliestDate = '2015-06-01'

export const sentinelSource = 'https://registry.opendata.aws/sentinel-2-l2a-cogs/'

export function projectArchiveRange(building, progress, today) {
  const start = [earliestDate, building.monitoringStartedOn].filter(Boolean).sort().at(-1)
  const completed = building.construction === 'Completed'
  const completion = completed ? building.completedOn || progress.filter(item => item.percent === 100 && item.date)
    .map(item => item.date).sort()[0] : null
  const end = completed && !completion ? null : [today, completion].filter(Boolean).sort()[0]
  return { start, end, completed, completion }
}

export function shiftArchiveMonth(month, offset) {
  const [year, number] = month.split('-').map(Number)
  return new Date(Date.UTC(year, number - 1 + offset, 1)).toISOString().slice(0, 7)
}

export function archiveMonthDays(month) {
  const [year, number] = month.split('-').map(Number)
  return {
    offset: new Date(Date.UTC(year, number - 1, 1)).getUTCDay(),
    count: new Date(Date.UTC(year, number, 0)).getUTCDate()
  }
}

export function archiveMonthRange(month, start, end) {
  if (!end) return null
  const from = [month + '-01', start].sort().at(-1)
  const to = [month + '-' + archiveMonthDays(month).count, end].sort()[0]
  return from <= to ? { from, to } : null
}

function sceneFromFeature(feature) {
  const source = feature.assets?.visual?.href
  const { datetime, platform } = feature.properties || {}
  const projection = feature.properties?.['proj:code'] ?? feature.properties?.['proj:epsg']
  const crs = /^(?:EPSG:)?(32[67])(\d\d)$/.exec(String(projection))
  if (!source || !URL.canParse(source) || !datetime || !crs || !feature.id) return null
  const url = new URL(source)
  if (url.origin !== rasterOrigin || !url.pathname.startsWith('/' + collection + '/')) return null
  const zone = Number(crs[2])
  if (zone < 1 || zone > 60) return null
  return {
    id: feature.id, date: datetime.slice(0, 10), observedAt: datetime,
    cloud: feature.properties['eo:cloud_cover'] ?? null, platform,
    asset: url.href, zone, south: crs[1] === '327',
    catalogUrl: catalog + '/collections/' + collection + '/items/' + encodeURIComponent(feature.id)
  }
}

export async function findArchiveScenes({ lat, lng }, { from, to }, signal) {
  const request = new URL(catalog + '/search')
  request.search = new URLSearchParams({
    collections: collection,
    intersects: JSON.stringify({ type: 'Point', coordinates: [lng, lat] }),
    datetime: from + 'T00:00:00Z/' + to + 'T23:59:59.999Z',
    limit: '100'
  })
  const response = await fetch(request, { signal, credentials: 'omit' })
  if (!response.ok) throw new Error('The Sentinel‑2 catalog returned HTTP ' + response.status + '.')
  const data = await response.json()
  if (!Array.isArray(data.features)) throw new Error('The Sentinel‑2 catalog returned an unexpected response.')
  return data.features.map(sceneFromFeature).filter(Boolean)
    .sort((a, b) => b.date.localeCompare(a.date) || (a.cloud ?? 101) - (b.cloud ?? 101) || a.id.localeCompare(b.id))
}

// Sample every capture onto the same site-centred WGS84 grid, including captures from adjoining UTM zones.
export async function renderArchiveScene(scene, { lat, lng }, signal) {
  const { fromUrl } = await import('geotiff')
  const tiff = await fromUrl(scene.asset, { credentials: 'omit', cacheSize: 32 }, signal)
  const image = await tiff.getImage()
  const [west, , , north] = image.getBoundingBox()
  const [stepX, stepY] = image.getResolution().map(Math.abs)
  const projection = proj4('EPSG:4326', '+proj=utm +zone=' + scene.zone + (scene.south ? ' +south' : '') + ' +datum=WGS84 +units=m')
  const extent = archiveExtent({ lat, lng })
  const latStep = (extent.north - extent.south) / outputSize
  const lngStep = (extent.east - extent.west) / outputSize
  const sourceWidth = image.getWidth()
  const sourceHeight = image.getHeight()
  const points = new Int32Array(outputSize * outputSize * 2).fill(-1)
  let minX = sourceWidth, minY = sourceHeight, maxX = -1, maxY = -1
  for (let row = 0; row < outputSize; row++) {
    const y = extent.north - (row + 0.5) * latStep
    for (let col = 0; col < outputSize; col++) {
      const x = extent.west + (col + 0.5) * lngStep
      const [easting, northing] = projection.forward([x, y])
      const sx = Math.floor((easting - west) / stepX)
      const sy = Math.floor((north - northing) / stepY)
      if (sx < 0 || sx >= sourceWidth || sy < 0 || sy >= sourceHeight) continue
      const offset = (row * outputSize + col) * 2
      points[offset] = sx
      points[offset + 1] = sy
      minX = Math.min(minX, sx)
      minY = Math.min(minY, sy)
      maxX = Math.max(maxX, sx)
      maxY = Math.max(maxY, sy)
    }
  }
  if (maxX < minX || maxY < minY) throw new Error('This capture does not cover the project area.')
  const pixels = await image.readRasters({ window: [minX, minY, maxX + 1, maxY + 1], samples: [0, 1, 2], interleave: true, signal })
  signal.throwIfAborted()
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = outputSize
  const context = canvas.getContext('2d')
  const frame = context.createImageData(outputSize, outputSize)
  const windowWidth = maxX - minX + 1
  for (let offset = 0; offset < points.length; offset += 2) {
    const x = points[offset]
    if (x < 0) continue
    const input = ((points[offset + 1] - minY) * windowWidth + x - minX) * 3
    const output = offset * 2
    frame.data[output] = pixels[input]
    frame.data[output + 1] = pixels[input + 1]
    frame.data[output + 2] = pixels[input + 2]
    frame.data[output + 3] = 255
  }
  context.putImageData(frame, 0, 0)
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('The satellite preview could not be prepared.')
  return { scene, extent, blob, url: canvas.toDataURL('image/png') }
}

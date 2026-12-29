import { booleanPointInPolygon } from '@turf/turf'

export function shadowHeight(length, elevation) {
  return length > 0 && elevation > 0 && elevation < 90 && Number.isFinite(Number(length))
    ? length * Math.tan(elevation * Math.PI / 180) : null
}

export function mappedHeight(elements, { lat, lng }) {
  const matches = elements.filter(({ geometry }) => {
    if (!geometry || geometry.length < 4) return false
    const ring = geometry.map(p => [p.lon, p.lat])
    return ring[0].every((v, i) => v === ring.at(-1)[i]) &&
      booleanPointInPolygon([lng, lat], { type: 'Polygon', coordinates: [ring] })
  })
  if (matches.length !== 1) return null
  const { tags, id } = matches[0]
  const metres = /^(\d+(?:\.\d+)?)\s*m?$/.exec(tags.height?.trim())
  const levels = /^\d+$/.test(tags['building:levels']) ? Number(tags['building:levels']) : null
  return { height: Number(metres?.[1]) || null, levels, id }
}

export async function lookupMapping(building, signal) {
  const query = '[out:json][timeout:12];way[building](around:100,' + building.lat + ',' + building.lng + ');out geom;'
  const response = await fetch('https://overpass-api.de/api/interpreter?data=' + encodeURIComponent(query), { signal })
  if (!response.ok) throw new Error('Map unavailable')
  const data = await response.json()
  if (data.remark) throw new Error(data.remark)
  return mappedHeight(data.elements, building)
}

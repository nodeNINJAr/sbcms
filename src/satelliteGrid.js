export const archiveImageSource = 'Copernicus Sentinel-2 L2A via Element 84 Earth Search'
export const archivePixelSize = 10
export const archiveImageSize = 256
export const siteOverlaySize = 1000

export function archiveExtent({ lat, lng }) {
  const radius = archiveImageSize * archivePixelSize / 2
  const latitudeOffset = radius / 110574
  const longitudeOffset = radius / (111320 * Math.cos(lat * Math.PI / 180))
  return { west: lng - longitudeOffset, south: lat - latitudeOffset, east: lng + longitudeOffset, north: lat + latitudeOffset }
}

export function locateImageSite(building, extent) {
  if (!extent) return { point: [siteOverlaySize / 2, siteOverlaySize / 2], outlines: [] }
  const { west, south, east, north } = extent
  const project = ([lng, lat]) => [
    (lng - west) / (east - west) * siteOverlaySize,
    (north - lat) / (north - south) * siteOverlaySize
  ]
  const point = project([building.lng, building.lat])
  const outlines = ['approved', 'observed'].flatMap(kind => {
    const geometry = building.geometry?.[kind]?.geometry
    const polygons = geometry?.type === 'MultiPolygon' ? geometry.coordinates
      : geometry?.type === 'Polygon' ? [geometry.coordinates] : []
    const rings = polygons.flatMap(polygon => polygon.map(ring => ring.map(project)))
    if (!rings.length) return []
    const path = rings.map(ring => 'M' + ring.map(([x, y]) => x.toFixed(2) + ',' + y.toFixed(2)).join('L') + 'Z').join(' ')
    return [{ kind, path }]
  })
  return {
    point: point.every(value => value >= 0 && value <= siteOverlaySize) ? point : null,
    outlines
  }
}

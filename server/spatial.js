import { area, difference, featureCollection, intersect, polygon } from '@turf/turf'

export function sampleGeometries(lng, lat, severity = 0) {
  const rect = (west, south, east, north) => polygon([[
    [lng + west, lat + south], [lng + east, lat + south], [lng + east, lat + north],
    [lng + west, lat + north], [lng + west, lat + south]
  ]])
  return {
    plot: rect(-.00026, -.00022, .00026, .00022),
    approved: rect(-.00016, -.00013, .00016, .00013),
    observed: rect(-.00016, -.00013, .00016 + severity * .000065, .00013 + severity * .00001)
  }
}

export function analyze(building) {
  const { approved, observed, plot } = building.geometry
  if (!observed) return null
  const outside = difference(featureCollection([observed, approved]))
  const encroachment = difference(featureCollection([observed, plot]))
  const approvedArea = area(approved)
  const outsideArea = outside ? area(outside) : 0
  const intersection = intersect(featureCollection([approved, observed]))
  return {
    approvedArea, observedArea: area(observed), overlapArea: intersection ? area(intersection) : 0,
    outsideArea, deviationPercent: approvedArea ? outsideArea / approvedArea * 100 : 0,
    encroachmentArea: encroachment ? area(encroachment) : 0,
    outside, encroachment,
    measurements: [
      { label: 'Building height', approved: building.approvedHeight, actual: building.actualHeight, unit: 'm', limit: 'max' },
      { label: 'Floor count', approved: building.approvedFloors, actual: building.actualFloors, unit: 'floors', limit: 'max' },
      ...['Front', 'Rear', 'Left', 'Right'].map(side => ({
        label: side + ' setback', approved: building.approvedSetbacks[side],
        actual: building.actualSetbacks[side], unit: 'm', limit: 'min'
      }))
    ]
  }
}

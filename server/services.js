import { analyze } from './spatial.js'

export const serviceNames = { satellite: 'Satellite comparison', drone: 'Drone survey', ai: 'AI change detection' }
export const providers = ['RAJUK permit portal', 'Government GIS registry']

export function imageryMeasurements(building) {
  const spatial = analyze(building)
  const footprint = spatial && {
    approvedArea: spatial.approvedArea, observedArea: spatial.observedArea, overlapArea: spatial.overlapArea,
    outsideArea: spatial.outsideArea, deviationPercent: spatial.deviationPercent, encroachmentArea: spatial.encroachmentArea
  }
  return { footprint, approvedHeight: building.approvedHeight, recordedHeight: building.actualHeight }
}

export function simulateAnalysis(type, building) {
  const spatial = analyze(building)
  const found = spatial?.outsideArea > 1
  const base = {
    type, simulated: true, date: new Date().toISOString().slice(0, 10),
    change: spatial ? found ? 'Potential footprint expansion' : 'No footprint expansion indicated' : 'Observed footprint unavailable',
    outsideArea: spatial?.outsideArea ?? null
  }
  if (type === 'drone') return { ...base, notes: 'Simulated orthomosaic and height comparison using stored demonstration measurements.', height: building.actualHeight }
  if (type === 'ai') return { ...base, notes: 'Rule-based demonstration using the footprint overlay. No model inference was performed.', confidence: spatial ? found ? 0.88 : 0.76 : null }
  return { ...base, notes: 'Simulated imagery comparison using the stored approved and observed footprints.' }
}

export function simulateIntegration(provider, building) {
  return {
    provider, date: new Date().toISOString(), simulated: true, status: 'Simulation completed',
    reference: building.permitNumber,
    ...(provider === 'Government GIS registry' ? { portalUrl: 'https://masterplan.rajuk.gov.bd/' } : {}),
    notes: 'Local demonstration response. No government endpoint was contacted.'
  }
}

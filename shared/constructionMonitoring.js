export const activityFindings = ['Possible construction activity', 'No visible change', 'Inconclusive']
export const completionStage = 'Final completion'
export const stages = floors => ['Foundation & plinth', 'Ground floor', ...Array.from({ length: floors - 1 }, (_, i) => 'Floor ' + (i + 1))]

export function verifiedInspectionProgress(approvedFloors, inspections) {
  const passed = new Map()
  for (const visit of inspections) {
    if (visit.status !== 'Passed' || visit.approval?.status !== 'Approved') continue
    const previous = passed.get(visit.stage)
    if (!previous || visit.date > previous.date) passed.set(visit.stage, visit)
  }
  const required = [...stages(approvedFloors), completionStage].map(stage => {
    const visit = passed.get(stage)
    return { stage, visitId: visit?.id ?? null, visitDate: visit?.date ?? null }
  })
  return { stages: required, verified: required.filter(stage => stage.visitId).length, total: required.length }
}

export function heightAboveGround(top, ground) {
  return Math.round((top - ground) * 1000) / 1000
}

export function compareSiteHeights(previous, current) {
  const change = heightAboveGround(current.reportedHeight, previous.reportedHeight)
  if (previous.uncertainty == null || current.uncertainty == null) {
    return { change, tolerance: null, finding: 'Measurement uncertainty unavailable' }
  }
  const tolerance = Math.round((previous.uncertainty + current.uncertainty) * 1000) / 1000
  const finding = Math.abs(change) <= tolerance ? 'No measurable height change'
    : change > 0 ? 'Height increase detected' : 'Height decrease detected'
  return { change, tolerance, finding }
}

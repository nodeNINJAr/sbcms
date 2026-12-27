export const activityFindings = ['Possible construction activity', 'No visible change', 'Inconclusive']
export const completionStage = 'Final completion'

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

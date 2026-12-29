import { heightAboveGround } from '../shared/constructionMonitoring.js'

export const exceptionStatuses = ['Open', 'In progress', 'Resolved']

export function monitoringExceptions({ buildings, inspections, analyses, today }) {
  const byBuilding = new Map(buildings.map(building => [building.id, building]))
  const issues = []
  for (const visit of inspections) {
    const base = { buildingId: visit.buildingId, sourceId: visit.id, detail: visit.stage }
    if (visit.status === 'Pending' && visit.date < today) {
      issues.push({ ...base, id: 'overdue-' + visit.id, kind: 'Overdue inspection', date: visit.date })
    }
    if (visit.approval?.status === 'Submitted') {
      issues.push({ ...base, id: 'review-' + visit.approval.submissionId, kind: 'Awaiting approval', date: visit.approval.events.at(-1).date })
    }
  }
  const latest = new Map()
  for (const reading of analyses) {
    if (reading.mediaType !== 'height' || reading.simulated !== false) continue
    const key = JSON.stringify([reading.buildingId, reading.referencePoint.toLowerCase(), reading.datum.toLowerCase()])
    const previous = latest.get(key)
    const order = item => item.captureDate + ' ' + item.updatedAt
    if (!previous || order(reading) > order(previous)) latest.set(key, reading)
  }
  for (const reading of latest.values()) {
    const approved = byBuilding.get(reading.buildingId)?.approvedHeight
    if (approved == null || heightAboveGround(reading.reportedHeight, approved) <= 0) continue
    issues.push({
      id: 'height-' + reading.id, buildingId: reading.buildingId, sourceId: reading.id, kind: 'Height above approval',
      date: reading.captureDate, detail: reading.referencePoint, measured: reading.reportedHeight, approved, uncertainty: reading.uncertainty
    })
  }
  return issues
}

export function inspectionSnapshot(visit, building, plans, evidence, submissionId, date) {
  const plan = plans.filter(record => record.date <= visit.date).sort((a, b) => b.date.localeCompare(a.date))[0]
  const files = (type, id) => evidence.filter(item => item.parentType === type && item.parentId === id).map(item => item.id)
  return {
    submissionId, date, visitDate: visit.date, stage: visit.stage, status: visit.status, observations: visit.observations,
    checklist: visit.checklist, checklistNotes: visit.checklistNotes, surveyIds: visit.surveyIds || [], fileIds: files('inspections', visit.id),
    approvedFloors: building.approvedFloors, approvedHeight: building.approvedHeight,
    plan: plan ? { title: plan.title, revision: plan.revision, date: plan.date, fileIds: files('plans', plan.id) } : null
  }
}

import { completionStage, stages } from './constructionMonitoring.js'

export const generalEvidenceFolder = 'General evidence'

export function evidenceLevels(building, inspections = []) {
  return [...new Set([
    ...stages(Math.max(building.approvedFloors, building.actualFloors)),
    ...inspections.map(visit => visit.stage).filter(stage => stage && stage !== completionStage),
    completionStage
  ])]
}

export function evidenceFolderOptions(building, inspections, customFolders = []) {
  return [
    ['', generalEvidenceFolder],
    ...evidenceLevels(building, inspections).map(level => [level, level]),
    ...[...customFolders].sort((a, b) => a.name.localeCompare(b.name)).map(folder => [folder.id, folder.name])
  ]
}

export function evidenceFolders(building, inspections, files, customFolders) {
  const byVisit = new Map(inspections.map(visit => [visit.id, visit.stage]))
  const folders = new Map(evidenceFolderOptions(building, inspections, customFolders).map(([id]) => [id, []]))
  for (const file of files) {
    const level = (file.parentType === 'inspections' ? byVisit.get(file.parentId) : file.level) || ''
    if (!folders.has(level)) folders.set(level, [])
    folders.get(level).push(file)
  }
  return folders
}

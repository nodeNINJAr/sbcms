import { completionStage } from './constructionMonitoring.js'

export const legacyChecklist = ['Construction matches approved drawings', 'Dimensions and alignment verified', 'Site safety and access checked', 'Photographic evidence reviewed']
export const checklistVersion = 1

const foundationChecks = [
  'Footing location and plot setbacks checked',
  'Foundation dimensions and grid alignment checked',
  'Plinth level and footprint checked'
]
const floorChecks = [
  'Floor layout and footprint checked',
  'Floor level and height checked',
  'Columns, slab edges and projections checked'
]
const completionChecks = [
  'As-built footprint and setbacks checked',
  'Final height and floor count checked',
  'Outstanding inspection findings reviewed'
]

export function checklistForStage(stage) {
  const checks = stage === 'Foundation & plinth' ? foundationChecks
    : stage === completionStage ? completionChecks : floorChecks
  return [...checks, 'Site safety and access checked', 'Photographic evidence reviewed']
}

import { area } from '@turf/turf'
import { sampleGeometries } from './spatial.js'

const sites = [
  ['Greenfield Heights','Dhanmondi',23.746,90.373], ['Lakeview Residency','Gulshan',23.793,90.412],
  ['Bashundhara Trade Centre','Bashundhara',23.813,90.426], ['Northern Courtyard','Uttara',23.873,90.392],
  ['Shapla Court','Mirpur',23.817,90.364], ['Tejgaon Commerce Hub','Tejgaon',23.762,90.402],
  ['Orchid Point','Banani',23.793,90.397], ['Pearl Garden','Mohammadpur',23.759,90.359],
  ['Northgate Suites','Uttara',23.862,90.378], ['Riverbend Plaza','Badda',23.785,90.433],
  ['Civic Square','Agargaon',23.780,90.381], ['Amber Tower','Rampura',23.761,90.427],
  ['Willow House','Baridhara',23.806,90.417], ['Silverleaf Place','Khilkhet',23.831,90.421],
  ['Eastern Gables','Aftabnagar',23.765,90.451], ['Prism Offices','Motijheel',23.733,90.420],
  ['Bricklane Apartments','Lalbagh',23.719,90.388], ['Fern Court','Kafrul',23.798,90.376],
  ['Crescent View','Gulshan',23.780,90.414], ['Southline Residency','Wari',23.716,90.423],
  ['Meridian Square','Khilgaon',23.750,90.439], ['Ashoka Residence','Shyamoli',23.773,90.365],
  ['Meadow Works','Farmgate',23.756,90.389], ['Mint Residency','Pallabi',23.831,90.361],
  ['Tamarind House','Dhanmondi',23.736,90.379], ['Sunridge Point','Niketan',23.772,90.406],
  ['Westbrook Court','Adabor',23.765,90.350], ['Indigo Centre','Mohakhali',23.780,90.397],
  ['Parkside Terrace','Eskaton',23.747,90.402], ['Horizon Yard','Dakshinkhan',23.854,90.436]
]

export const inspectors = ['Nusrat Jahan', 'Arif Hasan', 'Farhana Islam', 'Tanvir Ahmed', 'Samira Rahman']
export const checklist = ['Construction matches approved drawings', 'Dimensions and alignment verified', 'Site safety and access checked', 'Photographic evidence reviewed']
export const stages = floors => ['Foundation & plinth', 'Ground floor', ...Array.from({ length: floors - 1 }, (_, i) => 'Floor ' + (i + 1))]
export const categories = ['Footprint expansion', 'Plot encroachment', 'Excess height', 'Extra floor', 'Setback deficiency']

export function seed(db, insert, createUser) {
  if (db.prepare('SELECT 1 FROM settings WHERE key = ?').get('seeded')) return
  db.exec('BEGIN')
  try {
    createUser({ name: 'SRCL Administrator', email: 'admin@sbcms.demo', password: 'SBCMS2025!', role: 'Administrator' })
    inspectors.forEach((name, i) => createUser({ name, email: 'inspector' + (i + 1) + '@sbcms.demo', password: 'SBCMS2025!', role: 'Inspector' }))
    const relativeDate = days => {
      const date = new Date()
      date.setUTCDate(date.getUTCDate() + days)
      return date.toISOString().slice(0, 10)
    }
    const observations = [
      'Checked gridlines against the approved setting-out drawing. The site engineer provided the footing pour record and plinth level measurements.',
      'Measured the accessible slab edge and checked the stair opening against the approved floor plan. The site engineer accompanied the visit.',
      'Reviewed the column grid, slab edge and temporary edge protection from the completed deck. Recorded the accessible measurements in the site log.'
    ]
    sites.forEach(([name, location, lat, lng], i) => {
      const id = 'BW-' + String(i + 1).padStart(3, '0')
      const planned = i >= 27
      const completed = i >= 13 && i < 27 && i % 4 === 0
      const verified = i >= 10 && i < 13
      const flagged = i < 13
      const issue = flagged ? i === 2 ? 'Plot encroachment' : categories[i % categories.length] : null
      const severity = i === 2 ? 3 : issue === 'Plot encroachment' ? 2 : issue === 'Footprint expansion' ? 1 : 0
      const geometry = sampleGeometries(lng, lat, severity)
      if (planned) geometry.observed = null
      const approvedFloors = 5 + i % 6
      const actualFloors = planned ? 0 : issue === 'Extra floor' ? approvedFloors + 1 : completed || issue === 'Excess height' ? approvedFloors : 2 + i % 4
      const building = {
        id, name, location, lat, lng, plotNumber: 'P-' + (42 + i), permitNumber: 'DEMO-2026-' + (101 + i),
        approvedFloors, actualFloors, approvedHeight: approvedFloors * 3.2,
        actualHeight: actualFloors * 3.2 + (issue === 'Excess height' ? 1.4 : 0),
        plotArea: Math.round(area(geometry.plot)), construction: planned ? 'Planned' : completed ? 'Completed' : 'Under construction',
        inspector: inspectors[(i + Math.floor(i / 6)) % inspectors.length],
        compliance: verified ? 'Confirmed violation' : flagged ? 'Needs review' : planned ? 'Pending review' : 'Compliant',
        approvedSetbacks: { Front: 3, Rear: 2, Left: 2, Right: 2 },
        actualSetbacks: planned ? { Front: 0, Rear: 0, Left: 0, Right: 0 } : { Front: 3.1, Rear: 2.2, Left: 2.1, Right: severity > 1 ? 0 : severity || issue === 'Setback deficiency' ? 1.4 : 2.1 },
        geometry
      }
      insert('buildings', building)
      const planDate = relativeDate(-251 + i * 2)
      const permitDate = relativeDate(-238 + i * 2)
      const reviewDate = relativeDate(-18 + i % 7)
      const visitDate = relativeDate(i === 10 ? -2 : 3 + i % 9)
      const dueDate = relativeDate(i === 10 ? -4 : 7 + i % 9)
      insert('permits', { buildingId: id, number: building.permitNumber, status: 'Issued', date: permitDate, notes: 'Fictional construction authorization. Scope includes ' + approvedFloors + ' approved floors. Site layout revision ' + (i % 5 ? 'A.' : 'B.') })
      insert('plans', { buildingId: id, title: 'Site layout and footprint', revision: i % 5 ? 'A' : 'B', date: planDate, notes: 'Site layout includes the approved footprint and plot limits for ' + building.plotNumber + '.' })
      insert('progress', { buildingId: id, date: relativeDate(-4 - i % 12), percent: completed ? 100 : planned ? 0 : Math.min(92, Math.round(actualFloors / approvedFloors * 78 + i % 8)), notes: completed ? 'Superstructure and façade complete. Final documentation review recorded in the demo.' : planned ? 'Site handover recorded. Excavation has not started.' : 'Milestone update from site log. ' + actualFloors + ' floors recorded above plinth.' })
      const buildingStages = stages(approvedFloors)
      const issueStage = buildingStages[Math.min(Math.max(actualFloors, 1), approvedFloors)]
      const createVisit = (stage, date, status, observation) => insert('inspections', {
        buildingId: id, stage, date, inspector: building.inspector, status, observations: observation,
        checklist: Object.fromEntries(checklist.map((item, j) => [item, status === 'Pending' ? 'Not assessed' : status !== 'Passed' && j < 2 ? 'Concern' : 'Pass']))
      })
      const first = createVisit(verified ? issueStage : buildingStages[0], planned ? visitDate : verified ? reviewDate : relativeDate(-175 + i * 4), planned ? 'Pending' : verified ? 'Failed' : 'Passed',
        planned ? 'Confirm setting-out lines and request the latest structural plan before excavation.' : verified ? 'Recorded ' + issue.toLowerCase() + ' during the supervised site visit. Compare the field notes and current approved revision before closing the case.' : observations[0])
      const visitPending = planned || verified || i % 5 === 0
      const second = createVisit(planned ? buildingStages[1] : issueStage, visitPending ? (planned ? relativeDate(20 + i % 6) : visitDate) : relativeDate(-8 - i * 3),
        visitPending ? 'Pending' : flagged ? 'Needs review' : 'Passed',
        verified ? 'Revisit the affected area after the corrective deadline and record new measurements.' : flagged ? 'Compare the flagged ' + issue.toLowerCase() + ' against the approved site file and record verification measurements.' : planned ? 'Provisional ground floor check. Confirm date after the plinth visit.' : observations[1 + i % 2])
      if (flagged) insert('cases', {
        buildingId: id, category: issue, status: verified ? 'Confirmed violation' : 'Potential deviation',
        evidence: verified ? 'Field notes from the linked visit document the discrepancy at ' + issueStage + '.' : 'Demonstration measurement or footprint screening indicates ' + issue.toLowerCase() + '. Verify dimensions in the field.',
        owner: building.inspector, dueDate: verified ? dueDate : '', verificationId: verified ? first.id : '', reinspectionId: verified ? second.id : '',
        inspection: verified ? 'Field verified' : 'Awaiting field verification',
        action: verified ? 'Submit a corrected site measurement record against the approved drawing and make the affected area accessible for reinspection.' : '',
        reinspection: verified ? 'Scheduled' : 'Not scheduled'
      })
      if (i < 5 || verified) insert('evidence', { buildingId: id, parentType: 'inspections', parentId: verified ? first.id : second.status === 'Pending' ? first.id : second.id,
        title: 'Illustrative site photograph', kind: 'Photo', filename: '/site.webp', mime: 'image/webp', originalName: 'Simulated construction photograph', simulated: true })
      if (!planned) insert('analyses', { buildingId: id, type: 'satellite', date: relativeDate(-6 - i % 7), simulated: true, notes: 'Illustrative comparison from the current building footprint record.', change: severity ? 'Potential footprint expansion' : 'No footprint expansion indicated' })
    })
    db.prepare('INSERT INTO settings VALUES (?, ?)').run('seeded', 'true')
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

import { useState } from 'react'
import { Ruler } from 'lucide-react'
import { compareSiteHeights, heightAboveGround } from '../shared/constructionMonitoring'
import { Badge, Card, Editor, Empty, NotesField, SelectField, Table, TextField, dateLabel, format, today, useMutation } from './core'

function HeightEditor({ building, onClose, onSaved }) {
  const { save } = useMutation()
  const [ground, setGround] = useState('')
  const [top, setTop] = useState('')
  const preview = ground !== '' && top !== '' && Number(top) >= Number(ground)
    ? heightAboveGround(Number(top), Number(ground)) : null

  return <Editor title="Record height measurement" label="Save height measurement" onClose={onClose} onSave={async fields => {
    const result = await save('/buildings/' + building.id + '/analyses/drone/height', 'POST', Object.fromEntries(fields), 'Height measurement saved')
    onSaved(result.id)
  }}>
    <SelectField name="method" label="Measurement method" options={['Drone survey', 'Field survey']}/>
    <TextField name="captureDate" label="Measurement date" type="date" max={today()} record={{ captureDate: today() }}/>
    <TextField name="groundElevation" label="Ground elevation (m)" type="number" step="any" value={ground} defaultValue={undefined} onChange={event => setGround(event.target.value)}/>
    <TextField name="topElevation" label="Roof or top slab elevation (m)" type="number" step="any" value={top} defaultValue={undefined} onChange={event => setTop(event.target.value)}/>
    <div className="wide notice">Use elevations from the same vertical datum. Calculated height: <strong>{preview == null ? '—' : format(preview, 3) + ' m'}</strong></div>
    <TextField name="datum" label="Shared vertical datum or benchmark" maxLength={120}/>
    <TextField name="referencePoint" label="Building section or measurement point" maxLength={120}/>
    <TextField name="source" label="Survey reference" maxLength={160}/>
    <TextField name="uncertainty" label="Height uncertainty ± (m)" type="number" min="0" step="any" required={false}/>
    <NotesField name="notes" label="Measurement notes"/>
  </Editor>
}

const samePoint = (first, second) => ['referencePoint', 'datum'].every(key => first[key].toLowerCase() === second[key].toLowerCase())
const metres = value => format(value, 3) + ' m'
const signedMetres = value => (value > 0 ? '+' : '') + metres(value)

export default function HeightMonitoring({ building, records, currentId, onSelect }) {
  const { requireWrite } = useMutation()
  const [editorOpen, setEditorOpen] = useState(false)
  const readings = [...records].sort((a, b) => b.captureDate.localeCompare(a.captureDate) || b.updatedAt.localeCompare(a.updatedAt))
  const current = readings.find(item => item.id === currentId) || readings[0]
  const previous = current && readings.find(item => item.captureDate < current.captureDate && samePoint(item, current))
  const comparison = previous && compareSiteHeights(previous, current)

  return <Card title="Construction Height Tracking" detail="Compare dated roof or top slab measurements taken at the same building reference point."
    action={<button type="button" className="button primary" onClick={() => requireWrite(() => setEditorOpen(true))}><Ruler size={15}/> Record height measurement</button>}>
    {current ? <>
      <div className="spatial-numbers survey-heights">
        <div><small>Selected height</small><strong>{metres(current.reportedHeight)}</strong></div>
        <div><small>Previous comparable height</small><strong>{previous ? metres(previous.reportedHeight) : '—'}</strong></div>
        <div><small>Change since previous measurement</small><strong>{comparison ? signedMetres(comparison.change) : '—'}</strong></div>
        <div><small>Difference vs approved height</small><strong>{signedMetres(heightAboveGround(current.reportedHeight, current.approvedHeight))}</strong></div>
      </div>
      <div className="survey-notes">
        <Badge>{comparison?.finding || 'First comparable reading'}</Badge>
        <p>{current.method} · {current.referencePoint} · {current.datum} · {dateLabel(current.captureDate)}</p>
        <p>Top {metres(current.topElevation)} · Ground {metres(current.groundElevation)} · Survey reference: {current.source}</p>
        {comparison?.tolerance != null && <p>Combined uncertainty: ±{metres(comparison.tolerance)}.</p>}
        {comparison?.tolerance === null && <p>Enter uncertainty for both readings to classify the height change.</p>}
        {current.notes && <p>{current.notes}</p>}
      </div>
      <Table rows={readings} columns={[
        ['Measured on', item => dateLabel(item.captureDate)], ['Method', item => item.method],
        ['Reference point', item => item.referencePoint], ['Height', item => metres(item.reportedHeight)],
        ['Uncertainty', item => item.uncertainty == null ? '—' : '±' + metres(item.uncertainty)],
        ['Reading', item => <button type="button" className="button small" aria-pressed={item.id === current.id} onClick={() => onSelect(item.id)}>{item.id === current.id ? 'Viewing' : 'View reading'}</button>]
      ]}/>
    </> : <Empty>Record the first drone or field measurement to start the height history.</Empty>}
    {editorOpen && <HeightEditor building={building} onClose={() => setEditorOpen(false)} onSaved={onSelect}/>}
  </Card>
}

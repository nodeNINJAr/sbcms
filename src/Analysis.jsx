import { useState } from 'react'
import { CircleAlert, Play, Plus, Radar, ScanLine, ShieldCheck } from 'lucide-react'
import { Badge, BuildingLink, Card, Empty, Table, dateLabel, format, useMutation } from './core'
import { ScopedHeading } from './Buildings'
import BuildingMap, { MapLegend } from './Map'

export function Comparison({ analysis, interactive = true }) {
  const [exceptions, setExceptions] = useState(false)
  if (!analysis) return <Empty>Add an observed footprint to calculate the comparison.</Empty>
  const rows = analysis.measurements.filter(row => !exceptions || (row.limit === 'max' ? row.actual > row.approved : row.actual < row.approved))
  return <>
    {interactive && <label className="table-filter"><input type="checkbox" checked={exceptions} onChange={event => setExceptions(event.target.checked)}/> Show exceptions only</label>}
    <Table rows={rows} columns={[[ 'Measurement', r => r.label ],[ 'Approved', r => format(r.approved) + ' ' + r.unit ],[ 'Observed', r => format(r.actual) + ' ' + r.unit ],[ 'Difference', r => (r.actual > r.approved ? '+' : '') + format(r.actual - r.approved) + ' ' + r.unit ],[ 'Review', r => <Badge>{(r.limit === 'max' ? r.actual > r.approved : r.actual < r.approved) ? 'Needs review' : 'Within limit'}</Badge> ]]}/>
  </>
}

export function SpatialNumbers({ analysis }) {
  if (!analysis) return null
  return <div className="spatial-numbers">{[
    ['Approved area', analysis.approvedArea, 'm²'], ['Observed area', analysis.observedArea, 'm²'], ['Overlap', analysis.overlapArea, 'm²'],
    ['Outside approval', analysis.outsideArea, 'm²'], ['Footprint deviation', analysis.deviationPercent, '%'], ['Outside plot', analysis.encroachmentArea, 'm²']
  ].map(([label,value,unit]) => <div key={label}><small>{label}</small><strong>{format(value)} <span>{unit}</span></strong></div>)}</div>
}

function FootprintBreakdown({ analysis }) {
  const share = analysis.observedArea ? Math.min(100, analysis.overlapArea / analysis.observedArea * 100) : 0
  return <figure className="footprint-breakdown">
    <figcaption><strong>Observed footprint coverage</strong><span>{format(analysis.observedArea)} m² total</span></figcaption>
    <div className="footprint-bar" role="img" aria-label={format(analysis.overlapArea) + ' square metres overlap with the approved footprint; ' + format(analysis.outsideArea) + ' square metres lie outside it'}>
      <span style={{width:share + '%'}}/>
    </div>
    <div className="footprint-key"><span><i/> Overlap <strong>{format(analysis.overlapArea)} m²</strong></span><span><i/> Outside approved <strong>{format(analysis.outsideArea)} m²</strong></span></div>
  </figure>
}

export function Deviation({ dossier }) {
  const { building, analysis } = dossier
  const { requireWrite, save } = useMutation()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const createCase = () => requireWrite(async () => {
    setBusy(true)
    setError('')
    try {
      const category = analysis.encroachmentArea > 1 ? 'Plot encroachment' : analysis.outsideArea > 1 ? 'Footprint expansion'
        : building.actualHeight > building.approvedHeight ? 'Excess height' : building.actualFloors > building.approvedFloors ? 'Extra floor' : 'Setback deficiency'
      await save('/buildings/' + building.id + '/records/cases', 'POST', {
        category, status:'Potential deviation', evidence: 'Demo geometry review. Outside approved footprint: ' + format(analysis.outsideArea) + ' m². Outside plot: ' + format(analysis.encroachmentArea) + ' m². Verify the recorded measurements in the field.',
        inspection:'Awaiting field verification', reinspection:'Not scheduled'
      }, 'Potential deviation recorded')
      location.hash = 'compliance/' + building.id
    } catch (failure) { setError(failure.message) } finally { setBusy(false) }
  })
  const issue = analysis && (analysis.outsideArea > 1 || analysis.encroachmentArea > 1 || analysis.measurements.some(row => row.limit === 'max' ? row.actual > row.approved : row.actual < row.approved))
  return <>
    <ScopedHeading title="Building Deviation Analysis" detail="Compare approved geometry, observed construction and permit measurements." id={building.id} module="deviation" action={issue && <button className="button primary" disabled={busy} onClick={createCase}><Plus size={16}/> Open potential case</button>}/>
    {error && <p role="alert" className="error">{error}</p>}
    {analysis && <div className={'deviation-banner ' + (issue ? 'has-issue' : '')}>
      {issue ? <CircleAlert size={22}/> : <ShieldCheck size={22}/>}
      <div><strong>{issue ? 'Measurements need review' : 'Recorded measurements within limits'}</strong><p>{issue ? 'Review the shaded footprint and the measurements before opening a potential case.' : 'The stored footprint, height, floors and setbacks meet the compared values.'}</p></div>
      <a className="button small" href={'#registry/' + building.id}>Building dossier</a>
    </div>}
    <Card title="Footprint Overlay" detail={building.name + ' · ' + building.location + ' · Optional DAP / RS Mauza overlays in Layers'} action={<BuildingLink buildingId={building.id}/>}>
      <BuildingMap buildings={[building]} selected={building} technical analysis={analysis} controls/><MapLegend technical/>
      {analysis ? <><SpatialNumbers analysis={analysis}/><FootprintBreakdown analysis={analysis}/></> : <div className="notice">Observed geometry is unavailable. Add it in the building registry to run the comparison.</div>}
      <p className="method">Footprint deviation is the observed area outside the approved footprint divided by the approved area. Areas use WGS84 coordinates and Turf.js. Measurements are demonstration values; optional RAJUK Masterplan overlays are display-only tiles.</p>
    </Card>
    <Card title="Approved vs Observed Measurements" className="section-gap"><Comparison analysis={analysis}/></Card>
  </>
}

function FootprintOverlay({ building, observed }) {
  const source = observed ? building.geometry.observed : building.geometry.approved
  if (!source) return null
  const geometry = source.geometry
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
  const plot = building.geometry.plot.geometry
  const points = (plot.type === 'Polygon' ? [plot.coordinates] : plot.coordinates).flat(2)
  const xs = points.map(p => p[0])
  const ys = points.map(p => p[1])
  const xmin = Math.min(...xs), xmax = Math.max(...xs), ymin = Math.min(...ys), ymax = Math.max(...ys)
  return <svg className="footprint-overlay" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path fillRule="evenodd" d={polygons.flatMap(polygon => polygon.map(ring => ring.map(([x,y], i) => (i ? 'L' : 'M') + (32 + 36 * (x-xmin)/(xmax-xmin)) + ',' + (66 - 32 * (y-ymin)/(ymax-ymin))).join(' ') + 'Z')).join(' ')} fill={observed ? '#eeba4b45' : '#53d8a643'} stroke={observed ? '#ffd774' : '#69ecc0'} strokeWidth=".6"/></svg>
}

function Imagery({ building }) {
  const [split, setSplit] = useState(52)
  const [overlay, setOverlay] = useState(true)
  return <div className="imagery-pad"><div className="imagery">
    <div className="imagery-layer before"><img src="/aerial.webp" alt="Simulated aerial view before construction change"/>{overlay && <FootprintOverlay building={building}/>}</div>
    <div className="imagery-layer after" style={{clipPath:'inset(0 0 0 ' + split + '%)'}}><img src="/aerial-after.webp" alt="Simulated aerial view after construction change"/>{overlay && <FootprintOverlay building={building} observed/>}</div>
    <span className="image-time left">BEFORE · SIMULATED</span><span className="image-time right">AFTER · SIMULATED</span>
    <div className="image-divider" style={{left:split + '%'}}><i>↔</i></div>
    <input className="image-slider" type="range" min="0" max="100" value={split} onChange={e => setSplit(e.target.value)} aria-label="Before and after image comparison"/>
  </div><label className="table-filter"><input type="checkbox" checked={overlay} onChange={e => setOverlay(e.target.checked)}/> Show footprint overlays</label></div>
}

const analysisModules = {
  remote: ['satellite','Remote Sensing Monitoring','Compare simulated before and after imagery alongside stored footprints.'],
  drone: ['drone','Drone Survey Analysis','Simulate an orthomosaic survey and review the recorded height comparison.'],
  ai: ['ai','AI Change Detection','Run a simulated detector against stored footprint geometry.']
}

export function AnalysisService({ module, dossier }) {
  const { building, analyses, analysis } = dossier
  const { requireWrite, save } = useMutation()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [type, title, description] = analysisModules[module]
  const records = analyses.filter(item => item.type === type)
  const last = records[0]
  const run = () => requireWrite(async () => {
    setBusy(true)
    setError('')
    try { await save('/buildings/' + building.id + '/analyses/' + type, 'POST', {}, 'Simulation recorded') }
    catch (failure) { setError(failure.message) }
    finally { setBusy(false) }
  })
  return <>
    <ScopedHeading title={title} detail={description} id={building.id} module={module} action={<button className="button primary" disabled={busy} onClick={run}><Play size={16}/> {busy ? 'Running…' : 'Run simulation'}</button>}/>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="notice bottom-gap">Simulated service · Imagery is illustrative and shared across demo sites. Review findings in the field before confirming a violation.</div>
    {type !== 'ai' && <Card title={type === 'satellite' ? 'Before and After' : 'Illustrative Orthomosaic'} detail={building.name} action={<BuildingLink buildingId={building.id}/>}><Imagery building={building}/></Card>}
    <Card className="section-gap" title="Latest Result" detail={last ? last.notes : 'Run the simulation to create a result.'}>
      {last ? <div className="pad result-panel"><Radar size={24}/><div><strong>{last.change}</strong><p>{last.outsideArea != null ? format(last.outsideArea) + ' m² outside the approved footprint. ' : ''}{last.height != null ? 'Recorded height: ' + format(last.height) + ' m. ' : ''}{last.confidence != null ? 'Simulated confidence: ' + format(last.confidence * 100) + '%.' : ''}</p></div><Badge>Simulated</Badge></div> : <Empty>No simulation runs for this building.</Empty>}
      {analysis && <div className="pad"><a className="button" href={'#deviation/' + building.id}><ScanLine size={16}/> Inspect footprint comparison</a></div>}
    </Card>
    <Card className="section-gap" title="Run History"><Table rows={records} columns={[[ 'Date', r => dateLabel(r.date) ],[ 'Finding', r => r.change ],[ 'Outside area', r => r.outsideArea == null ? '—' : format(r.outsideArea) + ' m²' ],[ 'Source', () => <Badge>Simulated</Badge> ]]}/></Card>
  </>
}


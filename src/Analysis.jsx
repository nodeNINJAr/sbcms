import { lazy, Suspense, useMemo, useRef, useState } from 'react'
import { CircleAlert, Download, Play, Plus, Radar, ScanLine, ShieldCheck, Upload } from 'lucide-react'
import { Badge, BuildingLink, Card, Editor, Empty, Field, Loading, NotesField, SelectField, Table, TextField, dateLabel, format, useApp, useMutation } from './core'
import { ScopedHeading } from './Buildings'
import BuildingMap, { MapLegend } from './Map'
import DroneVideoComparison from './DroneVideoComparison'
import HeightMonitoring from './HeightMonitoring'
import { ImageZoomControls, useImageZoom } from './ImageZoom'
import SatelliteSiteOverlay from './SatelliteSiteOverlay'
import { archiveImageSource, locateImageSite } from './satelliteGrid'
import { activityFindings } from '../shared/constructionMonitoring'

const HeightEstimate = lazy(() => import('./HeightEstimate'))
const SatelliteCalendar = lazy(() => import('./SatelliteCalendar'))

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

const analysisModules = {
  remote: ['satellite', 'Remote Sensing Monitoring', 'Compare dated satellite or aerial captures with approved and observed site footprints.'],
  drone: ['drone', 'Drone Survey Analysis', 'Compare flight video or orthomosaics and review recorded survey measurements.'],
  ai: ['ai', 'AI Change Detection', 'Run a simulated detector against stored footprint geometry.']
}

const evidenceUrl = id => '/api/evidence/' + encodeURIComponent(id)
const imageTypes = 'image/jpeg,image/png,image/webp'
const videoTypes = 'video/mp4,video/webm,.mp4,.webm'
const demoCaptures = [
  { label: 'Demo baseline', url: '/aerial.webp' },
  { label: 'Demo follow-up', url: '/aerial-after.webp' }
]
const extentFields = [
  ['west', 'West longitude', -180, 180], ['south', 'South latitude', -85.05112878, 85.05112878],
  ['east', 'East longitude', -180, 180], ['north', 'North latitude', -85.05112878, 85.05112878]
]

function ImageryUpload({ building, type, video, onClose, onSaved }) {
  const { save } = useMutation()
  const drone = type === 'drone'
  const bothRequired = video || !drone
  const accept = video ? videoTypes : imageTypes
  return <Editor title={video ? 'Add video comparison' : drone ? 'Add drone survey' : 'Add imagery review'}
    label={video ? 'Save video comparison' : 'Save imagery'} onClose={onClose} onSave={async fields => {
    const saved = await save('/buildings/' + building.id + '/analyses/' + type + (video ? '/videos' : '/imagery'), 'POST',
      fields, video ? 'Video comparison saved' : 'Imagery saved')
    onSaved(saved.id)
  }}>
    <div className="wide notice">{video ? 'Upload two MP4 or WebM clips up to 120 MB each. Playback starts at the beginning of both clips.' : 'Upload JPEG, PNG, or WebP images up to 30 MB each. Use aligned captures for a swipe comparison.'}</div>
    <TextField name="source" label={drone ? 'Survey source or flight reference' : 'Imagery source or reference'} maxLength={160} wide/>
    <TextField name="captureDate" label="Current capture date" type="date"/>
    <Field label={video ? 'Current video' : drone ? 'Current orthomosaic' : 'Current image'}><input type="file" name="current" accept={accept} required/></Field>
    <TextField name="baselineDate" label="Baseline capture date" type="date" required={bothRequired}/>
    <Field label={video ? 'Baseline video' : drone ? 'Baseline orthomosaic (optional)' : 'Baseline image'}><input type="file" name="baseline" accept={accept} required={bothRequired}/></Field>
    {drone && <TextField name="reportedHeight" label="Height from survey report (m)" type="number" step="any" min="0" max="1500" required={false}/>}
    {!drone && <SelectField name="activityFinding" label="Visual activity assessment" options={[[ '', 'Not assessed' ], ...activityFindings]}/>}
    <NotesField name="notes" label="Review notes"/>
    {!video && <details className="wide survey-coordinates">
      <summary>Current image map extent (optional)</summary>
      <p>Enter the bounding coordinates of a north-up image in WGS84 decimal degrees to place it on the site map.</p>
      <div>{extentFields.map(([name, label, min, max]) => <TextField key={name} name={name} label={label} type="number" step="any" min={min} max={max} required={false}/>)}</div>
    </details>}
  </Editor>
}

function CaptureImage({ capture }) {
  const [failed, setFailed] = useState(false)
  return failed ? <span className="imagery-unavailable" role="status">Image unavailable</span>
    : <img src={capture.url} alt={capture.label} draggable={false} onError={() => setFailed(true)}/>
}

function Imagery({ captures, zoomable = false, archiveZoom, archiveSite }) {
  const [split, setSplit] = useState(50)
  const [view, setView] = useState(captures.length === 2 ? 'swipe' : 'current')
  const localZoom = useImageZoom()
  const zoom = archiveZoom || (zoomable ? localZoom : null)
  const before = captures.length === 2 ? captures[0] : null
  const current = captures.at(-1)
  const layers = view === 'side' ? captures : [current]
  const drawing = archiveSite && locateImageSite(archiveSite.building, archiveSite.extent)
  const viewportClass = 'imagery' + (archiveSite ? ' archive-frame' : '') + (zoom?.scale > 1 ? ' imagery-zoomed' : '')
  const renderLayer = capture => <div className="imagery-layer" style={zoom?.style}>
    <CaptureImage capture={capture}/>
  </div>
  const renderSite = () => drawing && <SatelliteSiteOverlay drawing={drawing}
    label={archiveSite.extent ? 'Building ' + archiveSite.building.id : 'Saved project location'} scale={zoom?.scale ?? 1} style={zoom?.style}/>
  const divider = <input className={zoom ? 'image-slider-control' : 'image-slider'} type="range" min="0" max="100"
    value={split} onChange={event => setSplit(Number(event.target.value))} aria-label="Before and after image comparison"/>
  return <div className="imagery-pad">
    {before && <div className="imagery-tools">
      <div className="segmented" role="group" aria-label="Imagery comparison mode">
        {[['swipe', 'Swipe'], ['side', 'Side by side'], ['current', 'Current image']].map(([key, label]) =>
          <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)}>{label}</button>
        )}
      </div>
      {view === 'swipe' && <button type="button" className="button small" onClick={() => setSplit(50)}>Reset divider</button>}
    </div>}
    {zoom && <ImageZoomControls zoom={zoom}/>}
    {view === 'swipe' ? <div className={viewportClass} {...zoom?.viewport}>
      {renderLayer(before)}
      <div className="imagery-layer" style={{ clipPath: 'inset(0 0 0 ' + split + '%)' }}>{renderLayer(current)}</div>
      <span className="image-time left">{before.label}</span><span className="image-time right">{current.label}</span>
      <div className="image-divider" style={{ left: split + '%' }} aria-hidden="true"><i>↔</i></div>
      {renderSite()}
      {!zoom && divider}
    </div> : <div className={view === 'side' ? 'imagery-pair' : undefined}>
      {layers.map(capture => <figure className={viewportClass} key={capture.url} {...zoom?.viewport}>
        {renderLayer(capture)}
        {renderSite()}
        <figcaption className="image-time left">{capture.label}</figcaption>
      </figure>)}
    </div>}
    {zoom && view === 'swipe' && <label className="image-divider-control"><span>Swipe divider</span>{divider}</label>}
    {drawing?.outlines.length > 0 && <div className="satellite-outline-legend" aria-label="Recorded building outlines">
      {drawing.outlines.map(({ kind }) => <span key={kind}><i className={kind}/>{kind === 'approved' ? 'Approved footprint' : 'Observed footprint'}</span>)}
    </div>}
  </div>
}

function SurveyHeights({ approved, recorded, reported }) {
  const difference = reported == null ? null : reported - approved
  return <div className="spatial-numbers survey-heights">{[
    ['Approved height', approved], ['Recorded site height', recorded],
    ['Height from survey report', reported], ['Survey vs approved', difference]
  ].map(([label, value]) => <div key={label}>
    <small>{label}</small><strong>{value == null ? '—' : <>{label === 'Survey vs approved' && value > 0 ? '+' : ''}{format(value)} <span>m</span></>}</strong>
  </div>)}</div>
}

function ImageryWorkspace({ type, dossier, record }) {
  const { building, analysis } = dossier
  const [showSurveyImage, setShowSurveyImage] = useState(true)
  const uploaded = record?.simulated === false
  const video = record?.mediaType === 'video'
  const baselineId = video ? record.baselineVideoId : record?.baselineImageId
  const currentId = video ? record.currentVideoId : record?.currentImageId
  const captures = uploaded ? [
    baselineId && { label: 'Baseline · ' + dateLabel(record.baselineDate), url: evidenceUrl(baselineId) },
    { label: 'Current · ' + dateLabel(record.captureDate), url: evidenceUrl(currentId) }
  ].filter(Boolean) : demoCaptures
  const surveyImage = useMemo(() => uploaded && !video && record.extent && showSurveyImage
    ? { extent: record.extent, url: evidenceUrl(currentId) } : null, [uploaded, video, record, currentId, showSurveyImage])
  const footprint = uploaded ? record.footprint : analysis
  const archiveSite = uploaded && type === 'satellite' && record.source === archiveImageSource ? { building, extent: record.extent } : null
  const title = video ? 'Drone Video Comparison' : type === 'drone' ? 'Drone Imagery' : 'Imagery Comparison'

  return <>
    <Card title={title} detail={uploaded ? record.source : building.name} action={<div className="filters">
      <Badge>{video ? 'Uploaded videos' : uploaded ? 'Uploaded imagery' : 'Demonstration imagery'}</Badge>
      {record?.activityFinding && <Badge>{record.activityFinding}</Badge>}
      {video && <a className="button small" href={evidenceUrl(baselineId) + '?download=1'}><Download size={14}/> Baseline video</a>}
      {uploaded && <a className="button small" href={evidenceUrl(currentId) + '?download=1'}><Download size={14}/> {video ? 'Current video' : 'Download current image'}</a>}
    </div>}>
      {!uploaded && <div className="notice">These sample images are shared across demo sites. Upload captures for this building to begin a site-specific review.</div>}
      {video ? <DroneVideoComparison captures={captures}/> : <Imagery captures={captures} zoomable={type === 'satellite'} archiveSite={archiveSite}/>}
      {uploaded && record.notes && <div className="survey-notes"><h3>Review notes</h3><p>{record.notes}</p></div>}
    </Card>
    <Card className="section-gap" title="Recorded Site Measurements"
      detail={uploaded ? 'Recorded values when the review was saved' : 'Current values from the building dossier'}
      action={<a className="button small" href={'#deviation/' + building.id}><ScanLine size={14}/> Review deviations</a>}>
      {type === 'drone' && <SurveyHeights approved={uploaded ? record.approvedHeight : building.approvedHeight}
        recorded={uploaded ? record.recordedHeight : building.actualHeight} reported={uploaded ? record.reportedHeight : null}/>}
      {footprint ? <><SpatialNumbers analysis={footprint}/><FootprintBreakdown analysis={footprint}/></>
        : <Empty>An observed footprint is needed to calculate footprint changes.</Empty>}
    </Card>
    <Card className="section-gap" title="Site Footprints" detail="Current approved and observed outlines from the building dossier"
      action={uploaded && !video && record.extent && <label className="survey-overlay-toggle">
        <input type="checkbox" checked={showSurveyImage} onChange={event => setShowSurveyImage(event.target.checked)}/> Show uploaded image on map
      </label>}>
      <BuildingMap buildings={[building]} selected={building} technical analysis={analysis} surveyImage={surveyImage} controls/>
      <MapLegend technical/>
      {uploaded && !video && record.extent && <p className="method">The image overlay uses the WGS84 extent supplied at upload.</p>}
    </Card>
  </>
}

export function AnalysisService({ module, dossier, query }) {
  const { building, analyses, analysis, progress } = dossier
  const { user } = useApp()
  const { requireWrite, save } = useMutation()
  const workspace = useRef(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [uploadMode, setUploadMode] = useState(null)
  const [selectedId, setSelectedId] = useState(() => new URLSearchParams(query).get('review') || '')
  const [view, setView] = useState(module === 'remote' ? new URLSearchParams(query).get('view') : null)
  const showHeight = view === 'height'
  const showAerial = view === 'aerial'
  const showCalendar = view === 'satellite' || showAerial
  const [type, title, description] = analysisModules[module]
  const records = analyses.filter(item => item.type === type && (item.simulated !== false || user))
  const imagery = type !== 'ai'
  const comparisons = records.filter(item => item.mediaType !== 'height')
  const selected = records.find(item => item.id === selectedId) || comparisons[0] || records[0]
  const viewingHeight = selected?.mediaType === 'height'
  const run = () => requireWrite(async () => {
    setBusy(true)
    setError('')
    try {
      const result = await save('/buildings/' + building.id + '/analyses/' + type, 'POST', {}, 'Simulation recorded')
      setSelectedId(result.id)
    } catch (failure) {
      setError(failure.message)
    } finally {
      setBusy(false)
    }
  })

  return <>
    <ScopedHeading title={title} detail={description} id={building.id} module={module} action={<>
      {!showHeight && !showCalendar && <button className={'button' + (imagery ? '' : ' primary')} disabled={busy} onClick={run}><Play size={16}/> {busy ? 'Running…' : 'Run simulation'}</button>}
      {imagery && !showHeight && !showCalendar && <button className={'button' + (type === 'drone' ? '' : ' primary')} onClick={() => requireWrite(() => setUploadMode('image'))}>
        <Upload size={16}/> {type === 'drone' ? 'Add drone survey' : 'Add imagery review'}
      </button>}
      {type === 'drone' && <button className="button primary" onClick={() => requireWrite(() => setUploadMode('video'))}>
        <Upload size={16}/> Add video comparison
      </button>}
    </>}/>
    {type === 'satellite' && <div className="segmented satellite-workspace-tabs" role="group" aria-label="Remote sensing workspace">
      <button type="button" aria-pressed={!showHeight && !showCalendar} onClick={() => setView(null)}>Imagery reviews</button>
      <button type="button" aria-pressed={view === 'satellite'} onClick={() => setView('satellite')}>Satellite calendar</button>
      <button type="button" aria-pressed={showAerial} onClick={() => setView('aerial')}>Detailed aerial view</button>
      <button type="button" aria-pressed={showHeight} onClick={() => setView('height')}>Measure height</button>
    </div>}
    {type === 'satellite' && <div hidden={!showHeight}><Suspense fallback={<Loading/>}>
      <HeightEstimate key={building.id} building={building} onCalendar={() => setView('satellite')}/>
    </Suspense></div>}
    {showHeight ? null : showCalendar ? <Suspense fallback={<Loading/>}>
      <SatelliteCalendar building={building} progress={progress} aerial={showAerial} onAerial={() => setView('aerial')}
        renderImagery={(captures, zoom, extent) => <Imagery key={captures.map(capture => capture.id).join(':')} captures={captures}
          archiveZoom={zoom} archiveSite={{ building, extent }}/>}
        onSaved={id => { setSelectedId(id); setView(null) }}/>
    </Suspense> : <>
    {error && <p className="error" role="alert">{error}</p>}
    {type === 'drone' && <div className="bottom-gap"><HeightMonitoring building={building}
      records={records.filter(item => item.mediaType === 'height')}
      currentId={viewingHeight ? selected.id : null} onSelect={setSelectedId}/></div>}
    {imagery && selected?.simulated && <div className="notice bottom-gap" role="status">Simulation result: {selected.change}. {selected.notes}</div>}
    {imagery ? <div ref={workspace} className="imagery-workspace">
      {!viewingHeight && <ImageryWorkspace key={selected?.id || 'demo'} type={type} dossier={dossier} record={selected}/>}
    </div> : <>
      <div className="notice bottom-gap">Simulated service. Review findings in the field before confirming a violation.</div>
      <Card title="Latest Result" detail={selected?.notes || 'Run the simulation to create a result.'}>
        {selected ? <div className="pad result-panel"><Radar size={24}/><div><strong>{selected.change}</strong><p>{selected.outsideArea != null ? format(selected.outsideArea) + ' m² outside the approved footprint. ' : ''}{selected.confidence != null ? 'Simulated confidence: ' + format(selected.confidence * 100) + '%.' : ''}</p></div><Badge>Simulated</Badge></div>
          : <Empty>No simulation runs for this building.</Empty>}
        {analysis && <div className="pad"><a className="button" href={'#deviation/' + building.id}><ScanLine size={16}/> Inspect footprint comparison</a></div>}
      </Card>
    </>}
    <Card className="section-gap" title={imagery ? 'Review History' : 'Run History'} action={<BuildingLink buildingId={building.id}/>}>
      <Table rows={comparisons} empty={imagery ? 'No imagery reviews or simulations for this building.' : 'No simulation runs for this building.'} columns={[
        ['Recorded', item => dateLabel(item.date)],
        ['Source', item => item.source || 'Simulation'],
        ['Finding / capture', item => item.captureDate ? [dateLabel(item.captureDate), item.activityFinding].filter(Boolean).join(' · ') : item.change],
        ['Outside approval', item => {
          const area = item.footprint?.outsideArea ?? item.outsideArea
          return area == null ? '—' : format(area) + ' m²'
        }],
        ['Type', item => <Badge>{item.simulated ? 'Simulated' : item.mediaType === 'video' ? 'Video comparison' : 'Uploaded imagery'}</Badge>],
        ...(imagery ? [['Review', item => <button type="button" className="button small" aria-pressed={selected?.id === item.id} onClick={() => {
          setSelectedId(item.id)
          workspace.current?.scrollIntoView({ block: 'start' })
        }}>{selected?.id === item.id ? 'Viewing' : 'View review'}</button>]] : [])
      ]}/>
    </Card>
    {uploadMode && <ImageryUpload building={building} type={type} video={uploadMode === 'video'} onClose={() => setUploadMode(null)} onSaved={setSelectedId}/>}
    </>}
  </>
}

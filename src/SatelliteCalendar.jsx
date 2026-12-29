import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, ExternalLink, Layers3 } from 'lucide-react'
import { BuildingLink, Card, Empty, Loading, Select, dateLabel, format, today, useMutation } from './core'
import { archiveMonthDays, archiveMonthRange, findArchiveScenes, projectArchiveRange, renderArchiveScene, sentinelSource, shiftArchiveMonth } from './sentinelArchive'
import { activityFindings } from '../shared/constructionMonitoring'
import { useImageZoom } from './ImageZoom'
import { archiveImageSource } from './satelliteGrid'
import BuildingMap, { MapLegend } from './Map'

const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const cloudLabel = scene => scene.cloud == null ? 'Scene cloud cover unavailable' : format(scene.cloud) + '% scene cloud cover'
const imageLabel = (label, preview) => label + ' · ' + dateLabel(preview.scene.date)

export default function SatelliteCalendar({ building, progress, renderImagery, onSaved, aerial, onAerial }) {
  const { requireWrite, save } = useMutation()
  const zoom = useImageZoom()
  const { id, lat, lng } = building
  const period = projectArchiveRange(building, progress, today())
  const firstMonth = period.start.slice(0, 7)
  const lastMonth = period.end?.slice(0, 7)
  const [requestedMonth, setRequestedMonth] = useState(lastMonth)
  const [requestedDay, setRequestedDay] = useState('')
  const [requestedScene, setRequestedScene] = useState('')
  const [cloudLimit, setCloudLimit] = useState('all')
  const [retry, setRetry] = useState(0)
  const [results, setResults] = useState(null)
  const [previewResult, setPreviewResult] = useState(null)
  const [baseline, setBaseline] = useState(null)
  const [assessment, setAssessment] = useState(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [showFootprints, setShowFootprints] = useState(true)

  const month = lastMonth ? [firstMonth, requestedMonth || lastMonth].sort().at(-1) : null
  const shownMonth = lastMonth && month > lastMonth ? lastMonth : month
  const range = shownMonth ? archiveMonthRange(shownMonth, period.start, period.end) : null
  const from = range?.from
  const to = range?.to
  const searchKey = [lat, lng, from, to, retry].join(':')
  const currentResults = results?.key === searchKey ? results : null

  useEffect(() => {
    if (aerial || !from || !to) return
    const controller = new AbortController()
    findArchiveScenes({ lat, lng }, { from, to }, controller.signal).then(scenes => {
      if (!controller.signal.aborted) setResults({ key: searchKey, scenes })
    }, error => {
      if (!controller.signal.aborted) setResults({ key: searchKey, error: error.message })
    })
    return () => controller.abort()
  }, [aerial, lat, lng, from, to, searchKey])

  const scenesByDay = new Map()
  for (const scene of currentResults?.scenes || []) {
    if (cloudLimit !== 'all' && (scene.cloud == null || scene.cloud > Number(cloudLimit))) continue
    if (!scenesByDay.has(scene.date)) scenesByDay.set(scene.date, [])
    scenesByDay.get(scene.date).push(scene)
  }
  const day = scenesByDay.has(requestedDay) ? requestedDay : scenesByDay.keys().next().value
  const dayScenes = scenesByDay.get(day) || []
  const scene = dayScenes.find(item => item.id === requestedScene) || dayScenes[0]
  const preview = previewResult?.sceneId === scene?.id ? previewResult?.preview : null
  const imageError = previewResult?.sceneId === scene?.id ? previewResult?.error : null
  const pair = baseline && preview && baseline.scene.date < preview.scene.date &&
    Object.keys(preview.extent).every(key => preview.extent[key] === baseline.extent[key]) ? [baseline, preview] : null
  const pairKey = pair?.map(item => item.scene.id).join(':')
  const finding = assessment && assessment.key === pairKey ? assessment.finding : 'Inconclusive'

  useEffect(() => {
    if (aerial || !scene) return
    const controller = new AbortController()
    renderArchiveScene(scene, { lat, lng }, controller.signal).then(result => {
      if (!controller.signal.aborted) setPreviewResult({ sceneId: scene.id, preview: result })
    }, error => {
      if (!controller.signal.aborted) setPreviewResult({ sceneId: scene.id, error: error.message })
    })
    return () => controller.abort()
  }, [aerial, scene, lat, lng])

  const changeMonth = value => {
    if (!value) return
    setRequestedMonth(value)
    setRequestedDay('')
    setRequestedScene('')
  }
  const saveComparison = () => requireWrite(async () => {
    setSaving(true)
    setSaveError('')
    try {
      const [before, after] = pair
      const fields = new FormData()
      fields.append('baseline', before.blob, before.scene.id + '.png')
      fields.append('current', after.blob, after.scene.id + '.png')
      fields.append('baselineDate', before.scene.date)
      fields.append('captureDate', after.scene.date)
      fields.append('activityFinding', finding)
      fields.append('source', archiveImageSource)
      Object.entries(after.extent).forEach(([name, value]) => fields.append(name, value))
      fields.append('notes', 'Contains modified Copernicus Sentinel data (' + [...new Set(pair.map(item => item.scene.date.slice(0, 4)))].join(', ') + '). Baseline: ' + before.scene.id + ' (' + cloudLabel(before.scene) + '). Current: ' + after.scene.id + ' (' + cloudLabel(after.scene) + '). True-color site crops use a shared 10 m grid.')
      const result = await save('/buildings/' + id + '/analyses/satellite/imagery', 'POST', fields, 'Satellite comparison saved')
      onSaved(result.id)
    } catch (error) {
      setSaveError(error.message)
    } finally {
      setSaving(false)
    }
  })

  if (aerial) return <Card title="Detailed aerial view" detail="Reference imagery from Esri World Imagery. Coverage and capture dates vary by location."
    action={<label className="survey-overlay-toggle"><input type="checkbox" checked={showFootprints} onChange={event => setShowFootprints(event.target.checked)}/> Show recorded outlines</label>}>
    <BuildingMap buildings={[building]} selected={building} technical aerial showFootprints={showFootprints} showDossierLinks={false}/>
    {showFootprints && <MapLegend technical footprintsOnly/>}
    <p className="method">Use the Satellite Calendar for dated comparisons, or upload a <a className="building-link" href={'#drone/' + id}>drone survey</a> for inspection evidence.</p>
  </Card>

  if (!period.end || period.start > period.end) {
    return <Card title="Satellite Calendar" action={<BuildingLink buildingId={id}>Building registry</BuildingLink>}>
      <Empty>{!period.end ? 'Record the project completion date in the building registry to set the final day of satellite monitoring.' : 'The satellite monitoring period has not started yet.'}</Empty>
    </Card>
  }

  const grid = archiveMonthDays(shownMonth)

  return <Card title="Satellite Calendar" detail={period.completed
    ? 'Monitoring ended ' + dateLabel(period.completion) + (building.completionInspectionId ? ' · Verified by an approved inspection' : '')
    : (building.monitoringStartedOn ? 'Monitoring from ' + dateLabel(period.start) + ' · ' : '') + 'Monitoring active'}
    action={<div className="filters">
      <button type="button" className="button small" onClick={onAerial}><Layers3 size={14}/> Open detailed aerial view</button>
      <a className="button small" href={sentinelSource} target="_blank" rel="noreferrer"><ExternalLink size={14}/> Sentinel-2 source</a>
    </div>}>
    <div className="satellite-calendar-layout">
      <div className="satellite-calendar-controls">
        <div className="satellite-month">
          <button type="button" className="icon-button" disabled={shownMonth <= firstMonth} aria-label="Previous month" onClick={() => changeMonth(shiftArchiveMonth(shownMonth, -1))}><ChevronLeft size={17}/></button>
          <input type="month" aria-label="Satellite capture month" min={firstMonth} max={lastMonth} value={shownMonth} onChange={event => changeMonth(event.target.value)}/>
          <button type="button" className="icon-button" disabled={shownMonth >= lastMonth} aria-label="Next month" onClick={() => changeMonth(shiftArchiveMonth(shownMonth, 1))}><ChevronRight size={17}/></button>
        </div>
        <div className="satellite-days" aria-label="Capture dates">
          {days.map(name => <span className="satellite-weekday" key={name}>{name}</span>)}
          {Array.from({ length: grid.offset }, (_, index) => <span key={'offset-' + index} aria-hidden="true"/>)}
          {Array.from({ length: grid.count }, (_, index) => {
            const date = shownMonth + '-' + String(index + 1).padStart(2, '0')
            const captures = scenesByDay.get(date)
            return <button type="button" key={date} disabled={!captures} aria-pressed={date === day}
              aria-label={date + (captures ? ' · ' + captures.length + ' captures' : ' · No capture available')}
              onClick={() => { setRequestedDay(date); setRequestedScene('') }}>{index + 1}</button>
          })}
        </div>
        <label className="field"><span>Scene cloud cover</span><Select value={cloudLimit} onChange={event => setCloudLimit(event.target.value)}
          options={[[ 'all', 'All captures' ], ['20', '20% or less'], ['50', '50% or less']]}/></label>
        {!currentResults && <Loading/>}
        {currentResults?.error && <div className="satellite-error"><p role="alert">{currentResults.error}</p><button className="button small" type="button" onClick={() => setRetry(retry + 1)}>Retry catalog</button></div>}
        {currentResults?.scenes && !scenesByDay.size && <p className="satellite-note">No available captures for the selected dates and cloud filter.</p>}
        <p className="satellite-note">Only acquisition days are selectable. Scene cloud cover is an estimate for the full satellite tile.</p>
      </div>
      <div className="satellite-preview">
        {scene && <>
          <div className="satellite-capture">
            <div><h3>{dateLabel(scene.date)}</h3><p>{cloudLabel(scene)} · 10 m pixels</p></div>
            {dayScenes.length > 1 && <Select aria-label="Satellite scene" value={scene.id} onChange={event => setRequestedScene(event.target.value)}
              options={dayScenes.map(item => [item.id, cloudLabel(item) + ' · ' + item.id])}/>}
          </div>
          {imageError ? <p className="error" role="alert">{imageError}</p> : !preview ? <Loading/>
            : renderImagery((pair || [preview]).map((item, index) => ({
              id: item.scene.id, label: imageLabel(pair && index === 0 ? 'Baseline' : 'Current', item), url: item.url
            })), zoom, preview.extent)}
          {pair && <label className="field">
            <span>Visual activity assessment</span>
            <Select value={finding} onChange={event => setAssessment({ key: pairKey, finding: event.target.value })} options={activityFindings}/>
            <small>Use Inconclusive when cloud cover or image resolution obscures the site.</small>
          </label>}
          <div className="satellite-actions">
            <a className="button small" href={scene.catalogUrl} target="_blank" rel="noreferrer"><ExternalLink size={14}/> Catalog record</a>
            <button type="button" className="button small" disabled={!preview || saving} onClick={() => { setBaseline(preview); setAssessment(null); setSaveError('') }}>Set as baseline</button>
            {baseline && <button type="button" className="button small" disabled={saving} onClick={() => { setBaseline(null); setAssessment(null) }}>Clear baseline</button>}
            {pair && <button type="button" className="button primary small" disabled={saving} onClick={saveComparison}>{saving ? 'Saving…' : 'Save satellite comparison'}</button>}
          </div>
          {baseline && <p className="satellite-note">Baseline: {dateLabel(baseline.scene.date)}{!pair && ' · Select a later capture to compare.'}</p>}
          {saveError && <p className="error" role="alert">{saveError}</p>}
          <p className="satellite-note">The marker shows the registered building location. Outlines come from the building record. Use the detailed aerial view for rooftop detail.</p>
          <p className="satellite-note">Contains modified Copernicus Sentinel data ({[...new Set([baseline?.scene.date.slice(0, 4), scene.date.slice(0, 4)].filter(Boolean))].join(', ')}).</p>
        </>}
        {!scene && currentResults?.scenes && <Empty>Select another month or adjust the cloud filter to find a capture.</Empty>}
      </div>
    </div>
  </Card>
}

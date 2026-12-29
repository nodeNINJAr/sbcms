import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, ArrowUpRight, Box, Building2, ClipboardCheck, Construction, Crosshair, ExternalLink, FileCheck2, FileText, Grid2X2, Image, Layers3, List, MapPin, Pencil, Plus, Radar, ScanLine, Search, ShieldCheck, Trash2, Upload, X } from 'lucide-react'
import { Badge, BuildingLink, BuildingSelect, Card, Editor, Empty, Field, Loading, PageHeading, Select, SelectField, Table, TextField, colors, dateLabel, format, stages, today, useApp, useLoad, useMutation } from './core'
import BuildingMap, { MapLegend } from './Map'
import { RAJUK_MASTERPLAN_URL, rajukPlotUrl } from './layers'
import { buildDemoRsPlots, findPlotAtPoint, parseImportedMouzaGeoJSON, queryRajukBoundary, sqmToDecimal, sqmToKatha } from './rajukQuery'
import { ActionGrid } from './VisualActions'
import { completionStage } from '../shared/constructionMonitoring'

const numericFields = [
  ['lat','Latitude',-85,85],['lng','Longitude',-180,180],['approvedFloors','Approved floors',1,100,1],['actualFloors','Actual floors',0,100,1],
  ['approvedHeight','Approved height (m)',1,1000],['actualHeight','Actual height (m)',0,1000],['plotArea','Plot area (m²)',1,100000000]
]
const sides = ['Front','Rear','Left','Right']
const defaults = {
  lat: 23.78, lng: 90.396, approvedFloors: 5, actualFloors: 0, approvedHeight: 16, actualHeight: 0, plotArea: 570,
  construction: 'Planned', compliance: 'Pending review', approvedSetbacks: { Front: 3, Rear: 2, Left: 2, Right: 2 }, actualSetbacks: { Front: 0, Rear: 0, Left: 0, Right: 0 }
}

function BuildingEditor({ building, inspections = [], onClose }) {
  const { config } = useApp()
  const { save } = useMutation()
  const record = building || defaults
  const [construction, setConstruction] = useState(record.construction)
  const completionVisits = inspections.filter(visit => visit.status === 'Passed' && visit.approval?.status === 'Approved' &&
    (visit.stage === completionStage || visit.id === record.completionInspectionId))
  return <Editor title={building ? 'Edit ' + building.id : 'Register a building'} onClose={onClose} onSave={async fields => {
    const values = Object.fromEntries(fields)
    for (const key of ['approvedSetbacks','actualSetbacks']) values[key] = Object.fromEntries(sides.map(side => [side, values[key + side]]))
    if (values.geometry?.trim()) {
      try { values.geometry = JSON.parse(values.geometry) } catch { throw new Error('Footprints must be valid GeoJSON.') }
    } else delete values.geometry
    const result = await save('/buildings' + (building ? '/' + building.id : ''), building ? 'PUT' : 'POST', values, building ? 'Building updated' : 'Building registered')
    if (!building) location.hash = 'registry/' + result.id
  }}>
    {[['name','Building name'],['location','Location'],['plotNumber','Plot number'],['permitNumber','Permit number']].map(([name,label]) => <TextField key={name} name={name} label={label} record={record}/>)}
    {numericFields.map(([name,label,min,max,step = 'any']) => <TextField key={name} name={name} label={label} type="number" min={min} max={max} step={step} record={record}/>)}
    <SelectField name="construction" label="Construction status" options={config.construction.filter(status => building || status !== 'Completed')} value={construction} onChange={event => setConstruction(event.target.value)} defaultValue={undefined}/>
    <TextField name="monitoringStartedOn" label="Satellite monitoring start (optional)" type="date" record={record} required={false}/>
    {construction === 'Completed' && <>
      <TextField name="completedOn" label="Project completion date" type="date" max={today()} record={record} required={false}/>
      <SelectField name="completionInspectionId" label="Approved completion inspection" record={record}
        required={record.construction !== 'Completed' || Boolean(record.completionInspectionId)}
        options={[[ '', 'Select a passed inspection' ], ...completionVisits.map(visit => [visit.id, dateLabel(visit.date) + ' · ' + visit.stage + ' · ' + visit.inspector])]}/>
      <div className="wide notice">Completion requires a passed Final completion inspection approved by a RAJUK administrator. Leave the completion date blank to use the inspection date. <a className="building-link" href={'#inspections/' + record.id} onClick={onClose}>Open inspections</a></div>
    </>}
    <SelectField name="compliance" label="Compliance status" record={record} options={config.compliance.filter(status => status !== 'Confirmed violation' || record.compliance === status)}/>
    <SelectField name="inspector" label="Assigned inspector" record={record} options={[...new Set([...(record.inspector ? [record.inspector] : []), ...config.inspectors])]} required/>
    {['approvedSetbacks','actualSetbacks'].map((key,i) => sides.map(side => <TextField key={key+side} name={key+side} label={(i ? 'Measured ' : 'Approved ') + side.toLowerCase() + ' setback (m)'} type="number" min="0" step="any" record={{ [key+side]: record[key][side] }}/>))}
    <Field label="Footprint and plot GeoJSON (optional)" wide><textarea name="geometry" rows="3" placeholder='{"plot": {…}, "approved": {…}, "observed": null}'/><small>Use WGS84 coordinates in longitude, latitude order. Leave blank to retain existing geometries or initialize a sample plot and approved footprint.</small></Field>
  </Editor>
}

export function Registry({ id, query }) {
  const { buildings, config, version } = useApp()
  const { requireWrite } = useMutation()
  const [edit, setEdit] = useState(false)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState(() => new URLSearchParams(query).get('status') || '')
  const [constructionStatus,setConstructionStatus] = useState(() => new URLSearchParams(query).get('construction') || '')
  const [view,setView] = useState('cards')
  const dossier = useLoad(id ? '/buildings/' + id : null, version)
  if (id && !dossier.data) return <Loading error={dossier.error}/>
  if (id) {
    const { building, inspections, evidence, cases, analyses, permits, plans, progress, audit, inspectionProgress } = dossier.data
    const stageList = stages(building.approvedFloors)
    const checkedStages = stageList.filter(stage => inspections.some(visit => visit.stage === stage && visit.status !== 'Pending')).length
    const latestProgress = [...progress].sort((a,b) => b.date.localeCompare(a.date))[0]
    const groups = [
      ['Site and approvals', [
        ['gis','Locate on map',MapPin,building.location + ' · DAP overlays','blue'],
        ['permits','View permit',FileCheck2,permits[0]?.number || building.permitNumber,'green'],
        ['plans','Open approved plans',FileText,plans.length + ' plan records','blue'],
        ['progress','Track construction',Construction,latestProgress ? latestProgress.percent + '% recorded progress' : 'No progress updates','amber']
      ]],
      ['Inspection and compliance', [
        ['inspections','Inspect by floor',ClipboardCheck,checkedStages + ' of ' + stageList.length + ' stages visited','green'],
        ['evidence','Review evidence',Image,evidence.length + ' attached files','blue'],
        ['deviation','Compare footprints',ScanLine,'Footprint and setback measurements','violet'],
        ['compliance','Review compliance',ShieldCheck,cases.length + ' linked cases','amber']
      ]],
      ['Imagery, models and reporting', [
        ['remote','Compare imagery',Radar,analyses.filter(r => r.type === 'satellite').length + ' satellite runs','blue'],
        ['drone','Review drone surveys',Layers3,analyses.filter(r => r.type === 'drone').length + ' survey records','violet'],
        ['ai','Review AI findings',ScanLine,analyses.filter(r => r.type === 'ai').length + ' simulated runs','violet'],
        ['model','Explore 3D model',Box,'Approved and observed massing','green'],
        ['reports','Print building report',FileText,'Inspection and compliance summary','green'],
        ['integrations','Check integrations',Layers3,'Simulated permit and GIS checks','blue']
      ]]
    ]
    return <>
      <PageHeading eyebrow={'BUILDING REGISTRY / ' + id} title={building.name} detail={building.location + ' · ' + building.permitNumber} action={<><a href="#registry" className="button">All buildings</a><a href={'#timeline/' + id} className="button">Project timeline</a><button className="button primary" onClick={() => requireWrite(() => setEdit(true))}><Pencil size={16}/> Edit building</button></>}/>
      <div className="site-snapshot">
        <div><span className="task-icon task-green"><ClipboardCheck size={21}/></span><span><small>Verified inspection stages</small><strong>{inspectionProgress.verified} / {inspectionProgress.total}</strong></span><progress aria-label="Verified inspection stages" value={inspectionProgress.verified} max={inspectionProgress.total}/></div>
        <div><span className="task-icon task-blue"><Construction size={21}/></span><span><small>Reported construction progress</small><strong>{latestProgress ? latestProgress.percent + '%' : '—'}</strong></span><progress aria-label="Reported construction progress" value={latestProgress?.percent ?? 0} max={100}/></div>
        <div><span className="task-icon task-amber"><ShieldCheck size={21}/></span><span><small>Current compliance</small><Badge>{building.compliance}</Badge></span></div>
      </div>
      <div className="dossier-workflows">{groups.map(([label, actions]) => <section className="card dossier-group" key={label}>
        <h2>{label}</h2>
        <ActionGrid label={label} actions={actions.map(([path,label,icon,description,tone]) => ({href:'#' + path + '/' + id,label,icon,description,tone}))}/>
      </section>)}</div>
      <div className="dashboard-grid"><Card title="Site location" action={<Badge>{building.compliance}</Badge>}><BuildingMap buildings={[building]} selected={building} compact/></Card>
      <Card title="Building details"><dl className="details">{[['Building ID',id],['Plot number',building.plotNumber],['Permit number',building.permitNumber],['Construction',building.construction],['Inspector',building.inspector],['Plot area',format(building.plotArea) + ' m²'],['Actual / approved floors',building.actualFloors + ' / ' + building.approvedFloors],['Actual / approved height',format(building.actualHeight) + ' / ' + format(building.approvedHeight) + ' m']].map(([label,value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        {building.completedOn && <div><dt>Completion date</dt><dd>{dateLabel(building.completedOn)}</dd></div>}
        {building.completionInspectionId && <div><dt>Verified by</dt><dd><a className="building-link" href={'#inspections/' + id + '/' + building.completionInspectionId}>Approved completion inspection</a></dd></div>}
      </dl></Card></div>
      <Card title="Recent record history" className="section-gap"><Table rows={audit.slice(0,8)} columns={[[ 'Action', r => r.action ],[ 'User', r => r.actor ],[ 'Details', r => r.details || '—' ]]}/></Card>
      {edit && <BuildingEditor building={building} inspections={inspections} onClose={() => setEdit(false)}/>}
    </>
  }
  const rows = buildings.filter(b => (!status || b.compliance === status) && (!constructionStatus || b.construction === constructionStatus) && [b.id,b.name,b.location,b.permitNumber,b.plotNumber].join(' ').toLowerCase().includes(search.toLowerCase()))
  return <>
    <PageHeading title="Building Registry" detail="Manage building records, permits and approved construction details." action={<button className="button primary" onClick={() => requireWrite(() => setEdit(true))}><Plus size={17}/> Add building</button>}/>
    <Card title="Registered Buildings" detail={rows.length + ' of ' + buildings.length + ' buildings'}>
      <div className="registry-toolbar">
        <div className="filters">
          <label className="search"><Search size={16}/><input placeholder="Search buildings" aria-label="Search buildings" value={search} onChange={e => setSearch(e.target.value)}/></label>
          <Select aria-label="Filter compliance" value={status} onChange={e => setStatus(e.target.value)} options={[[ '', 'All compliance statuses' ], ...config.compliance]}/>
          <Select aria-label="Filter construction" value={constructionStatus} onChange={e => setConstructionStatus(e.target.value)} options={[[ '', 'All construction statuses' ], ...config.construction]}/>
        </div>
        <div className="segmented" role="group" aria-label="Building registry layout">
          <button type="button" aria-pressed={view === 'cards'} onClick={() => setView('cards')}><Grid2X2 size={15}/> Cards</button>
          <button type="button" aria-pressed={view === 'table'} onClick={() => setView('table')}><List size={16}/> Table</button>
        </div>
      </div>
      {view === 'table' ? <Table rows={rows} columns={[[ 'Building', b => <><BuildingLink buildingId={b.id}>{b.name}</BuildingLink><small className="cell-note">{b.id}</small></> ],[ 'Location', b => b.location ],[ 'Permit', b => b.permitNumber ],[ 'Floors (actual / approved)', b => b.actualFloors + ' / ' + b.approvedFloors ],[ 'Construction', b => b.construction ],[ 'Compliance', b => <Badge>{b.compliance}</Badge> ],['Dossier', b => <a className="icon-button" aria-label={'View ' + b.name} href={'#registry/' + b.id}><ArrowRight size={17}/></a>]]}/>
      : rows.length ? <div className="registry-cards">{rows.map(building => <article key={building.id} className="registry-site" style={{'--site-tone':colors[building.compliance]}}>
        <div className="registry-site-top"><span className="task-icon"><Building2 size={22}/></span><Badge>{building.compliance}</Badge></div>
        <a className="registry-site-name" href={'#registry/' + building.id}>{building.name}</a>
        <p><MapPin size={14}/> {building.location} <span>· {building.id}</span></p>
        <div className="site-floors"><span>{building.construction}</span><strong>{building.actualFloors} / {building.approvedFloors} floors</strong></div>
        <progress value={Math.min(building.actualFloors,building.approvedFloors)} max={building.approvedFloors} aria-label={building.name + ' recorded floors'}/>
        <div className="registry-site-links"><a href={'#gis/' + building.id}><MapPin size={14}/> Map</a><a href={'#registry/' + building.id}>Open dossier <ArrowRight size={15}/></a></div>
      </article>)}</div> : <Empty>No matching buildings.</Empty>}
    </Card>
    {edit && <BuildingEditor onClose={() => setEdit(false)}/>}
  </>
}

export function GIS({ id, embed = false }) {
  const { buildings: appBuildings, config } = useApp()
  const publicMap = useLoad(embed ? '/public/map' : null)
  const buildings = embed ? (publicMap.data || []) : appBuildings
  const complianceOptions = config?.compliance || ['Compliant', 'Needs review', 'Confirmed violation', 'Pending review']
  const [tab, setTab] = useState('sites')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const [focus, setFocus] = useState(id || '')

  // Mouza & Plot explorer state
  const [importedPlots, setImportedPlots] = useState([])
  const [importError, setImportError] = useState('')
  const [mouza, setMouza] = useState('')
  const [plotQuery, setPlotQuery] = useState('')
  const [selectedPlotId, setSelectedPlotId] = useState('')
  const [rsPlotNotice, setRsPlotNotice] = useState('')
  const [fitPlotsKey, setFitPlotsKey] = useState('')
  const [rajukRequest, setRajukRequest] = useState(null)
  const [mapExpanded, setMapExpanded] = useState(false)
  const [showOfficialViewer, setShowOfficialViewer] = useState(false)
  const [officialViewerOpened, setOfficialViewerOpened] = useState(false)
  const [rajukPlotPoint, setRajukPlotPoint] = useState(null)
  const fileInputRef = useRef(null)

  // Live RAJUK administrative boundary inspect state
  const [inspectPoint, setInspectPoint] = useState(null)
  const [boundary, setBoundary] = useState({ loading: false, error: '', data: null })
  const inspectAbort = useRef(null)
  useEffect(() => () => inspectAbort.current?.abort(), [])

  const filtered = useMemo(() => buildings.filter(b => (!status || b.compliance === status) && [b.id,b.name,b.location].join(' ').toLowerCase().includes(query.toLowerCase())), [buildings, status, query])
  const selected = filtered.find(b => b.id === focus)

  const demoPlots = useMemo(() => buildDemoRsPlots(buildings), [buildings])
  const allPlots = useMemo(() => [...importedPlots, ...demoPlots], [importedPlots, demoPlots])
  const mouzas = useMemo(() => [...new Set(allPlots.map(plot => plot.mouza))].sort((a, b) => a.localeCompare(b)), [allPlots])
  const visiblePlots = useMemo(() => {
    const q = plotQuery.trim().toLowerCase()
    return allPlots.filter(plot => {
      if (mouza && plot.mouza !== mouza) return false
      if (!q) return true
      return [plot.plotNo, plot.mouza, plot.rsDag, plot.khatian, plot.jlNo, plot.landUse, plot.buildingId || '', Object.values(plot.attributes).join(' ')].join(' ').toLowerCase().includes(q)
    })
  }, [allPlots, mouza, plotQuery])
  const selectedPlot = useMemo(() => allPlots.find(plot => plot.id === selectedPlotId) || null, [allPlots, selectedPlotId])
  const mapPlots = useMemo(() => selectedPlot && !visiblePlots.includes(selectedPlot)
    ? [...visiblePlots, selectedPlot]
    : visiblePlots, [selectedPlot, visiblePlots])

  const inspectLocation = useCallback(async (lat, lng) => {
    if (inspectAbort.current) inspectAbort.current.abort()
    const controller = new AbortController()
    inspectAbort.current = controller
    setInspectPoint({ lat, lng })
    setBoundary({ loading: true, error: '', data: null })
    setTab('mouza')
    try {
      const result = await queryRajukBoundary(lat, lng, controller.signal)
      if (!controller.signal.aborted) {
        setBoundary({ loading: false, error: result ? '' : 'No RAJUK boundary polygon found at this point.', data: result })
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        setBoundary({ loading: false, error: failure.message || 'Could not reach RAJUK public boundary service.', data: null })
      }
    }
  }, [])

  const handleSelectPlot = useCallback(plot => {
    setSelectedPlotId(plot.id)
    setRsPlotNotice('')
    setTab('mouza')
    if (plot.buildingId) setFocus(plot.buildingId)
  }, [])

  const handleRsPlotPoint = useCallback((lat, lng, clickedPlot) => {
    const plot = findPlotAtPoint(allPlots, lat, lng) || clickedPlot
    setTab('mouza')
    if (plot) {
      handleSelectPlot(plot)
    } else {
      setSelectedPlotId('')
      setRsPlotNotice('No RS plot polygon covers this point. RAJUK RS Mauza tiles are display-only; import an authorized RS cadastral GeoJSON to inspect official Plot No, RS Dag and Khatian attributes.')
    }
  }, [allPlots, handleSelectPlot])

  const openRajukPlot = useCallback((lat, lng) => setRajukPlotPoint({ lat, lng }), [])

  const handleMouzaChange = value => {
    setMouza(value)
    setSelectedPlotId('')
    setRsPlotNotice('')
    setFitPlotsKey(value ? value + ':' + Date.now() : '')
  }

  const handleImportGeoJSON = async event => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setImportError('')
    try {
      const text = await file.text()
      const fallback = file.name.replace(/\.(geo)?json$/i, '').replace(/[_-]+/g, ' ').trim() || 'Imported Mouza'
      const parsed = parseImportedMouzaGeoJSON(text, fallback)
      setImportedPlots(prev => [...parsed, ...prev])
      setMouza(parsed[0].mouza)
      setSelectedPlotId('')
      setRsPlotNotice('')
      setFitPlotsKey(parsed[0].mouza + ':' + Date.now())
      setTab('mouza')
    } catch (failure) {
      setImportError(failure.message || 'Could not read GeoJSON file.')
    }
  }

  const overlayRsMauza = plot => {
    setRajukRequest({ key: 'rsMauza', center: plot?.center || (selected ? { lat: selected.lat, lng: selected.lng } : null), seq: Date.now() })
  }

  const showDetailsCard = Boolean(selectedPlot || rsPlotNotice || inspectPoint || boundary.loading || boundary.error || boundary.data)

  const closeDetails = () => {
    inspectAbort.current?.abort()
    setSelectedPlotId('')
    setRsPlotNotice('')
    setInspectPoint(null)
    setBoundary({ loading: false, error: '', data: null })
  }

  const detailsCard = showDetailsCard && <Card title="Selected Plot & RAJUK Location Details" action={<button type="button" className="icon-button" aria-label="Close details" onClick={closeDetails}><X size={17}/></button>}>
    <div className="plot-inspector-grid">
      <div className="plot-inspector-col">
        <div className="plot-col-head">
          <h3>Plot details</h3>
          {selectedPlot && <Badge>{selectedPlot.source === 'imported' ? 'Imported GeoJSON' : 'Demo plot data'}</Badge>}
        </div>
        {rsPlotNotice && <div className="notice" role="alert"><p style={{ margin: 0 }}>{rsPlotNotice}</p><button type="button" className="button small primary" onClick={() => fileInputRef.current?.click()}><Upload size={14}/> Import RS GeoJSON</button></div>}
        {mapExpanded && importError && <p className="error" role="alert">{importError}</p>}
        {selectedPlot ? <>
          <dl className="details plot-details">
            {[
              ['Plot No', selectedPlot.plotNo],
              ['Mouza', selectedPlot.mouza],
              ['RS Dag', selectedPlot.rsDag || '—'],
              ['Khatian', selectedPlot.khatian || '—'],
              ['JL No', selectedPlot.jlNo || '—'],
              ['Sheet No', selectedPlot.sheetNo || '—'],
              ['Land use / Zone', selectedPlot.landUse || '—'],
              ['FAR', selectedPlot.far || '—'],
              ['Road width', selectedPlot.roadWidth || '—'],
              ['Plot area', selectedPlot.areaSqm ? format(selectedPlot.areaSqm, 1) + ' m² · ' + format(sqmToKatha(selectedPlot.areaSqm), 2) + ' katha · ' + format(sqmToDecimal(selectedPlot.areaSqm), 2) + ' dec' : '—']
            ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
          <div className="filters pad">
            <button type="button" className="button small" onClick={() => overlayRsMauza(selectedPlot)}><Layers3 size={14}/> Overlay RS Mauza (z16+)</button>
            {selectedPlot.center && <button type="button" className="button small primary" onClick={() => inspectLocation(selectedPlot.center.lat, selectedPlot.center.lng)}><Crosshair size={14}/> Query RAJUK ward / thana</button>}
            {!embed && selectedPlot.buildingId && <>
              <a className="button small" href={'#registry/' + selectedPlot.buildingId}><Building2 size={14}/> Dossier</a>
              <a className="button small" href={'#deviation/' + selectedPlot.buildingId}><ScanLine size={14}/> Deviation</a>
              <a className="button small" href={'#model/' + selectedPlot.buildingId}><Box size={14}/> 3D Model</a>
            </>}
          </div>
          <details className="plot-raw-attrs" open>
            <summary>All plot attributes ({Object.keys(selectedPlot.attributes).length})</summary>
            <Table rows={Object.entries(selectedPlot.attributes).map(([key, value]) => ({ id: key, key, value: value == null || value === '' ? '—' : String(value) }))} columns={[['Field', r => r.key], ['Value', r => r.value]]}/>
          </details>
        </> : <Empty>Select a plot from the Mouza &amp; Plot list or click a plot polygon on the map.</Empty>}
      </div>

      <div className="plot-inspector-col">
        <div className="plot-col-head">
          <h3>RAJUK administrative boundary</h3>
          <Badge>{boundary.data ? 'Live · RAJUK public' : 'Public FeatureServer'}</Badge>
        </div>
        {boundary.loading && <Loading/>}
        {boundary.error && <p className="error" role="alert">{boundary.error}</p>}
        {boundary.data && <>
          <dl className="details plot-details">
            {[
              ['Division', boundary.data.info.division ? boundary.data.info.division + ' (' + boundary.data.info.divisionGeocode + ')' : '—'],
              ['District', boundary.data.info.district ? boundary.data.info.district + ' (' + boundary.data.info.districtGeocode + ')' : '—'],
              ['City corporation', boundary.data.info.city || '—'],
              ['Upazila / Thana', boundary.data.info.upazilaThana ? boundary.data.info.upazilaThana + ' (' + boundary.data.info.upazilaGeocode + ')' : '—'],
              ['Municipality', boundary.data.info.municipality || '—'],
              ['Union / Ward', boundary.data.info.unionWard || '—'],
              ['Zone geocode', boundary.data.info.zoneGeocode || '—'],
              ['Union geocode', boundary.data.info.unionGeocode || '—'],
              ['Boundary area', boundary.data.info.areaSqKm ? format(boundary.data.info.areaSqKm, 3) + ' km²' : '—'],
              ['Perimeter', boundary.data.info.perimeterKm ? format(boundary.data.info.perimeterKm, 2) + ' km' : '—'],
              ['Inspected point', inspectPoint ? inspectPoint.lat.toFixed(5) + ', ' + inspectPoint.lng.toFixed(5) : '—']
            ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
          <p className="method">Source: <code>Hosted/dhaka_geoPoly_3857/FeatureServer/0</code> on <code>masterplan.rajuk.gov.bd</code>. Dashed indigo outline highlights the returned boundary polygon on the map.</p>
        </>}
        {!boundary.loading && !boundary.error && !boundary.data && <Empty>Click <strong>Inspect</strong> on the map or <strong>Query RAJUK ward / thana</strong> to fetch live administrative data.</Empty>}
      </div>
    </div>
  </Card>

  if (embed && publicMap.error) return <Loading error={publicMap.error}/>

  const officialPlotUrl = rajukPlotPoint && rajukPlotUrl(rajukPlotPoint)
  const rajukPlotViewer = officialPlotUrl && <aside className="map-parcel-pane" aria-label="RAJUK plot details">
    <header className="card-head">
      <div>
        <h3>RAJUK Plot Details</h3>
        <p>{rajukPlotPoint.lat.toFixed(5)}, {rajukPlotPoint.lng.toFixed(5)}</p>
      </div>
      <div className="filters">
        <a className="icon-button" href={officialPlotUrl} target="_blank" rel="noreferrer" aria-label="Open selected RAJUK plot in new tab" title="Open in new tab"><ExternalLink size={15}/></a>
        <button type="button" className="icon-button" onClick={() => setRajukPlotPoint(null)} aria-label="Close RAJUK plot details"><X size={17}/></button>
      </div>
    </header>
    <iframe className="map-parcel-frame" title="Official RAJUK plot details" src={officialPlotUrl}/>
  </aside>

  return <>
    <input ref={fileInputRef} type="file" accept=".geojson,.json,application/geo+json,application/json" hidden onChange={handleImportGeoJSON}/>
    <PageHeading eyebrow={embed ? 'PUBLIC MAP' : 'MONITORING WORKSPACE'} title={embed ? 'Dhaka Site Map' : 'GIS Monitoring'} detail={embed ? 'Read-only public map · demo site markers and RS plots' : 'Explore Dhaka’s building sites, selectable Mouza plots, and live RAJUK boundary data.'} action={<>
      <a className="button" href={RAJUK_MASTERPLAN_URL} target="_blank" rel="noreferrer"><ExternalLink size={15}/> Open RAJUK in new tab</a>
      {!embed && id && <BuildingLink buildingId={id}>Building dossier</BuildingLink>}
    </>}/>
    <div className="gis-grid">
      <Card className={showOfficialViewer || rajukPlotPoint ? 'gis-map-wide' : ''} title="Dhaka Site Map"
        detail={showOfficialViewer ? 'Use Find Plot in the official RAJUK viewer to see parcel details.' : 'Turn on RAJUK RS Mauza or RS Plot, then click a location to open official plot details.'}
        action={<button type="button" className="button primary" onClick={() => {
          setShowOfficialViewer(!showOfficialViewer)
          setOfficialViewerOpened(true)
        }}><MapPin size={15}/> {showOfficialViewer ? 'Back to GIS map' : 'RAJUK Parcel Viewer'}</button>}>
        <div hidden={showOfficialViewer}>
          <BuildingMap
            buildings={filtered}
            selected={selected}
            controls
            plots={mapPlots}
            selectedPlotId={selectedPlotId}
            onRsPlotPoint={handleRsPlotPoint}
            onRajukPlotPoint={openRajukPlot}
            rajukPlotPoint={rajukPlotPoint}
            rajukPlotViewer={rajukPlotViewer}
            boundaryFeature={boundary.data?.feature || null}
            inspectPoint={inspectPoint}
            onInspectPoint={inspectLocation}
            fitPlotsKey={fitPlotsKey}
            rajukRequest={rajukRequest}
            showDossierLinks={!embed}
            expanded={mapExpanded}
            onExpandedChange={setMapExpanded}
            expandedDetails={!rajukPlotPoint && detailsCard}
          />
          <MapLegend/>
        </div>
        {officialViewerOpened && <div hidden={!showOfficialViewer}>
          <iframe className="rajuk-parcel-viewer" title="Official RAJUK Masterplan parcel viewer" src={RAJUK_MASTERPLAN_URL}/>
        </div>}
      </Card>
      {!showOfficialViewer && !rajukPlotPoint && <Card title={tab === 'sites' ? 'Building Sites' : 'Mouza & Plot Explorer'} detail={tab === 'sites' ? filtered.length + ' records' : visiblePlots.length + ' plots · ' + mouzas.length + ' mouzas'} action={<div className="segmented" role="tablist" aria-label="GIS sidebar mode">
        <button type="button" role="tab" aria-selected={tab === 'sites'} aria-pressed={tab === 'sites'} onClick={() => { setTab('sites'); setRsPlotNotice('') }}>Sites</button>
        <button type="button" role="tab" aria-selected={tab === 'mouza'} aria-pressed={tab === 'mouza'} onClick={() => { setTab('mouza'); setRsPlotNotice('') }}>Mouza &amp; Plot</button>
      </div>}>
        {tab === 'sites' ? <>
          <div className="stack pad">
            <label className="search"><Search size={16}/><input aria-label="Search map sites" placeholder="Search name, ID or area" value={query} onChange={e => setQuery(e.target.value)}/></label>
            <Select aria-label="Map compliance filter" value={status} onChange={e => setStatus(e.target.value)} options={[[ '', 'All compliance statuses' ], ...complianceOptions]}/>
            {focus && <button type="button" className="button small" onClick={() => setFocus('')}>Show all sites</button>}
          </div>
          <div className="site-list">{filtered.length ? filtered.map(b => <button type="button" key={b.id} className={selected?.id === b.id ? 'selected' : ''} onClick={() => setFocus(b.id)}><span><strong>{b.name}</strong><small>{b.id} · {b.location}</small></span><Badge>{b.compliance}</Badge></button>) : <Empty>No matching sites.</Empty>}</div>
        </> : <>
          <div className="stack pad">
            <Field label="Select Mouza"><Select aria-label="Select Mouza" value={mouza} onChange={e => handleMouzaChange(e.target.value)} options={[['', 'All mouzas (' + mouzas.length + ')'], ...mouzas.map(name => [name, name + ' (' + allPlots.filter(p => p.mouza === name).length + ')'])]}/></Field>
            <label className="search"><Search size={16}/><input aria-label="Search plot number or Dag" placeholder="Search Plot No, Dag or Khatian" value={plotQuery} onChange={e => setPlotQuery(e.target.value)}/></label>
            <div className="filters">
              <button type="button" className="button small" onClick={() => fileInputRef.current?.click()}><Upload size={14}/> Import Mouza GeoJSON</button>
              {importedPlots.length > 0 && <button type="button" className="button small" onClick={() => { setImportedPlots([]); setMouza(''); setSelectedPlotId('') }}><Trash2 size={14}/> Clear imported</button>}
            </div>
            {importError && <p className="error" role="alert" style={{ margin: 0 }}>{importError}</p>}
          </div>
          <div className="site-list">{visiblePlots.length ? visiblePlots.map(plot => <button type="button" key={plot.id} className={selectedPlotId === plot.id ? 'selected' : ''} onClick={() => handleSelectPlot(plot)}>
            <span><strong>{plot.plotNo}{plot.rsDag ? ' · Dag ' + plot.rsDag : ''}</strong><small>{plot.mouza}{plot.areaSqm ? ' · ' + format(plot.areaSqm, 0) + ' m²' : ''}</small></span>
            <Badge>{plot.source === 'imported' ? 'Imported' : 'Demo'}</Badge>
          </button>) : <Empty>No matching plots.</Empty>}</div>
          <div className="notice" style={{ marginTop: 10 }}>
            Use <strong>RAJUK RS Mauza</strong> or <strong>RS Plot</strong> to open the official viewer at the clicked location. Click a displayed parcel polygon to see its imported or demo attributes in Smart Structure.
          </div>
        </>}
      </Card>}
    </div>

    {!showOfficialViewer && !mapExpanded && !rajukPlotPoint && detailsCard && <div className="section-gap">{detailsCard}</div>}
  </>
}

export function ScopedHeading({ title, detail, id, module, action }) {
  return <PageHeading title={title} detail={detail} action={<><BuildingSelect value={id} onChange={value => { location.hash = module + '/' + value }}/>{action}</>}/>
}

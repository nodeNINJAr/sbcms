import { useState } from 'react'
import { ArrowRight, ArrowUpRight, Box, Building2, ClipboardCheck, Construction, ExternalLink, FileCheck2, FileText, Grid2X2, Image, Layers3, List, MapPin, Pencil, Plus, Radar, ScanLine, Search, ShieldCheck } from 'lucide-react'
import { Badge, BuildingLink, BuildingSelect, Card, Editor, Empty, Field, Loading, PageHeading, Select, SelectField, Table, TextField, colors, format, stages, useApp, useLoad, useMutation } from './core'
import BuildingMap, { MapLegend } from './Map'
import { RAJUK_MASTERPLAN_URL } from './layers'
import { ActionGrid } from './VisualActions'

const numericFields = [
  ['lat','Latitude',-85,85],['lng','Longitude',-180,180],['approvedFloors','Approved floors',1,100,1],['actualFloors','Actual floors',0,100,1],
  ['approvedHeight','Approved height (m)',1,1000],['actualHeight','Actual height (m)',0,1000],['plotArea','Plot area (m²)',1,100000000]
]
const sides = ['Front','Rear','Left','Right']
const defaults = {
  lat: 23.78, lng: 90.396, approvedFloors: 5, actualFloors: 0, approvedHeight: 16, actualHeight: 0, plotArea: 570,
  construction: 'Planned', compliance: 'Pending review', approvedSetbacks: { Front: 3, Rear: 2, Left: 2, Right: 2 }, actualSetbacks: { Front: 0, Rear: 0, Left: 0, Right: 0 }
}

function BuildingEditor({ building, onClose }) {
  const { config } = useApp()
  const { save } = useMutation()
  const record = building || defaults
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
    <SelectField name="construction" label="Construction status" record={record} options={config.construction}/>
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
    const { building, inspections, evidence, cases, analyses, permits, plans, progress, audit } = dossier.data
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
        ['drone','Review drone surveys',Layers3,analyses.filter(r => r.type === 'drone').length + ' simulated surveys','violet'],
        ['ai','Review AI findings',ScanLine,analyses.filter(r => r.type === 'ai').length + ' simulated runs','violet'],
        ['model','Explore 3D model',Box,'Approved and observed massing','green'],
        ['reports','Print building report',FileText,'Inspection and compliance summary','green'],
        ['integrations','Check integrations',Layers3,'Simulated permit and GIS checks','blue']
      ]]
    ]
    return <>
      <PageHeading eyebrow={'BUILDING REGISTRY / ' + id} title={building.name} detail={building.location + ' · ' + building.permitNumber} action={<><a href="#registry" className="button">All buildings</a><button className="button primary" onClick={() => requireWrite(() => setEdit(true))}><Pencil size={16}/> Edit building</button></>}/>
      <div className="site-snapshot">
        <div><span className="task-icon task-green"><ClipboardCheck size={21}/></span><span><small>Stages visited</small><strong>{checkedStages} / {stageList.length}</strong></span><progress aria-label="Inspection stages visited" value={checkedStages} max={stageList.length}/></div>
        <div><span className="task-icon task-blue"><Construction size={21}/></span><span><small>Recorded construction progress</small><strong>{latestProgress ? latestProgress.percent + '%' : '—'}</strong></span><progress aria-label="Recorded construction progress" value={latestProgress?.percent ?? 0} max={100}/></div>
        <div><span className="task-icon task-amber"><ShieldCheck size={21}/></span><span><small>Current compliance</small><Badge>{building.compliance}</Badge></span></div>
      </div>
      <div className="dossier-workflows">{groups.map(([label, actions]) => <section className="card dossier-group" key={label}>
        <h2>{label}</h2>
        <ActionGrid label={label} actions={actions.map(([path,label,icon,description,tone]) => ({href:'#' + path + '/' + id,label,icon,description,tone}))}/>
      </section>)}</div>
      <div className="dashboard-grid"><Card title="Site location" action={<Badge>{building.compliance}</Badge>}><BuildingMap buildings={[building]} selected={building} compact/></Card>
      <Card title="Building details"><dl className="details">{[['Building ID',id],['Plot number',building.plotNumber],['Permit number',building.permitNumber],['Construction',building.construction],['Inspector',building.inspector],['Plot area',format(building.plotArea) + ' m²'],['Actual / approved floors',building.actualFloors + ' / ' + building.approvedFloors],['Actual / approved height',format(building.actualHeight) + ' / ' + format(building.approvedHeight) + ' m']].map(([label,value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></Card></div>
      <Card title="Recent record history" className="section-gap"><Table rows={audit.slice(0,8)} columns={[[ 'Action', r => r.action ],[ 'User', r => r.actor ],[ 'Details', r => r.details || '—' ]]}/></Card>
      {edit && <BuildingEditor building={building} onClose={() => setEdit(false)}/>}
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

export function GIS({ id }) {
  const { buildings, config } = useApp()
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const [focus, setFocus] = useState(id || '')
  const filtered = buildings.filter(b => (!status || b.compliance === status) && [b.id,b.name,b.location].join(' ').toLowerCase().includes(query.toLowerCase()))
  const selected = filtered.find(b => b.id === focus)
  return <>
    <PageHeading title="GIS Monitoring" detail="Explore Dhaka’s building sites, footprints and optional RAJUK Masterplan / DAP overlays." action={<><a className="button" href={RAJUK_MASTERPLAN_URL} target="_blank" rel="noreferrer"><ExternalLink size={15}/> RAJUK Masterplan</a>{id && <BuildingLink buildingId={id}>Building dossier</BuildingLink>}</>}/>
    <div className="gis-grid"><Card title="Dhaka Site Map" detail="Toggle DAP, boundaries, roads or RS Mauza (z16+) in Layers"><BuildingMap buildings={filtered} selected={selected} controls/><MapLegend/></Card><Card title="Building Sites" detail={filtered.length + ' records'}><div className="stack pad"><label className="search"><Search size={16}/><input aria-label="Search map sites" placeholder="Search name, ID or area" value={query} onChange={e => setQuery(e.target.value)}/></label><Select aria-label="Map compliance filter" value={status} onChange={e => setStatus(e.target.value)} options={[[ '', 'All compliance statuses' ], ...config.compliance]}/>{focus && <button className="button small" onClick={() => setFocus('')}>Show all sites</button>}</div><div className="site-list">{filtered.length ? filtered.map(b => <button key={b.id} className={selected?.id === b.id ? 'selected' : ''} onClick={() => setFocus(b.id)}><span><strong>{b.name}</strong><small>{b.id} · {b.location}</small></span><Badge>{b.compliance}</Badge></button>) : <Empty>No matching sites.</Empty>}</div></Card></div>
  </>
}

export function ScopedHeading({ title, detail, id, module, action }) {
  return <PageHeading title={title} detail={detail} action={<><BuildingSelect value={id} onChange={value => { location.hash = module + '/' + value }}/>{action}</>}/>
}

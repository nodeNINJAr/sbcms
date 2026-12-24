import { useRef, useState } from 'react'
import { ArrowUpRight, Box, Building2, CalendarDays, Check, CircleAlert, ClipboardCheck, Clock3, Download, FileText, Flag, Layers3, Pencil, Plus, Search, ShieldCheck, Wrench } from 'lucide-react'
import { Badge, BuildingLink, Card, Editor, Empty, Field, FileInput, NotesField, PageHeading, Loading, Select, SelectField, Table, TextField, dateLabel, stages, today, useApp, useLoad, useMutation } from './core'
import { ScopedHeading } from './Buildings'
import { StatusFilters } from './VisualActions'

export function EvidenceFiles({ files, compact = false }) {
  if (!files.length) return <Empty>No evidence files uploaded.</Empty>
  return <div className={compact ? 'attachment-links' : 'evidence-grid'}>{files.map(file => {
    const href = '/api/evidence/' + file.id
    if (compact) return <a key={file.id} className="building-link" href={href} target="_blank" rel="noreferrer">{file.title}<ArrowUpRight size={13}/></a>
    return <article key={file.id} className="evidence-item">
      {file.kind === 'Photo' ? <img src={href} alt={file.title}/> : file.kind === 'Video' ? <video controls preload="metadata" src={href}/> : file.kind === 'Model' ? <a className="document-preview model-preview" href={'#model/' + file.buildingId} aria-label={'Open ' + file.title + ' in 3D viewer'}><Box size={34}/></a> : <div className="document-preview"><FileText size={34}/></div>}
      <div><strong>{file.title}</strong><small>{file.simulated ? 'Simulated evidence' : file.kind === 'Model' ? '3D model (.glb)' : file.kind}</small><a className="icon-button" aria-label={'Download ' + file.title} href={href + '?download=1'}><Download size={17}/></a></div>
    </article>
  })}</div>
}

const info = {
  permits: ['Construction Permits','Record construction authorization and permit status.','Edit permit'],
  plans: ['Approved Plans','Maintain plan revisions and approved drawing files.','Add plan revision'],
  progress: ['Construction Progress','Log site progress and review earlier updates.','Log progress'],
  inspections: ['Floor-wise Inspections','Record stage-by-stage site visits and supporting evidence.','New inspection'],
  evidence: ['Evidence Library','Review field photos, videos and documents linked to the building.','Upload evidence'],
  compliance: ['Compliance & Violations','Verify potential deviations and track corrective action.','Open case']
}

function RecordEditor({ module, dossier, record, stage, onClose }) {
  const { config } = useApp()
  const { save } = useMutation()
  const { building } = dossier
  const table = module === 'compliance' ? 'cases' : module
  const values = { date: today(), inspector: building.inspector, stage, ...record }
  const [outcome, setOutcome] = useState(values.status || 'Pending')
  return <Editor title={record ? 'Edit ' + (module === 'compliance' ? 'compliance case' : module === 'progress' ? 'progress update' : module === 'inspections' ? 'inspection' : module === 'plans' ? 'plan' : 'permit') : info[module][2]} onClose={onClose} onSave={fields => {
    const body = Object.fromEntries(fields)
    const files = fields.getAll('files').filter(file => file.size > 0)
    delete body.files
    if (module === 'inspections') body.checklist = Object.fromEntries(config.checklist.map((item,i) => [item, body['check' + i]]))
    if (module === 'evidence' && !files.length) throw new Error('Select at least one file.')
    const path = record ? '/records/' + table + '/' + record.id : '/buildings/' + building.id + '/records/' + table
    if (files.length) {
      const form = new FormData()
      form.append('record', JSON.stringify(body))
      if (body.title) form.append('title', body.title)
      files.forEach(file => form.append('files', file))
      return save(path, record ? 'PUT' : 'POST', form)
    }
    return save(path, record ? 'PUT' : 'POST', body)
  }}>
    {module === 'inspections' && <>
      <SelectField name="stage" label="Construction stage" record={values} options={[...new Set([...(values.stage ? [values.stage] : []), ...stages(building.approvedFloors)])]}/>
      <SelectField name="status" label="Inspection outcome" options={config.inspectionStatuses} value={outcome} onChange={event => setOutcome(event.target.value)} defaultValue={undefined}/>
      <TextField name="inspector" label="Inspector" record={values}/>
      <TextField name="date" label="Inspection date" record={values} type="date"/>
      {config.checklist.map((item,i) => <SelectField key={item + outcome} name={'check' + i} label={item} record={values.checklist?.[item] && values.checklist[item] !== 'Not assessed' ? { ['check' + i]: values.checklist[item] } : null} options={outcome === 'Pending' ? ['Not assessed','Pass','Concern'] : [['','Select outcome'], 'Pass','Concern','N/A']} required/>)}
      <NotesField name="observations" label="Inspector observations" record={values}/>
      <FileInput label="Photos and videos" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime"/>
    </>}
    {module === 'compliance' && <>
      <SelectField name="category" label="Violation category" record={values} options={config.categories}/>
      <SelectField name="status" label="Case status" record={values} options={record ? config.caseTransitions[record.status] : ['Potential deviation']}/>
      <SelectField name="inspection" label="Inspection status" record={values} options={config.reviewStatuses}/>
      <SelectField name="reinspection" label="Reinspection status" record={values} options={config.reinspectionStatuses}/>
      <TextField name="owner" label="Case owner" record={{owner:building.inspector, ...values}}/>
      <TextField name="dueDate" label="Corrective action due date" record={values} type="date" required={false}/>
      <SelectField name="verificationId" label="Field verification visit" record={values} options={visitOptions(dossier.inspections.filter(item => item.status !== 'Pending'))}/>
      <SelectField name="reinspectionId" label="Follow-up visit" record={values} options={visitOptions(dossier.inspections)}/>
      <div className="wide notice">Schedule or record visits in <a className="building-link" href={'#inspections/' + building.id} onClick={onClose}>Floor-wise Inspections</a>. Confirmation requires a completed visit that records a concern. Resolution requires a separate passed visit.</div>
      <NotesField name="evidence" label="Supporting evidence and references" record={values} required/>
      <NotesField name="action" label="Corrective action" record={values}/>
    </>}
    {module === 'permits' && <><TextField name="number" label="Permit number" record={{ number: building.permitNumber, ...values }}/><TextField name="date" label="Permit date" record={values} type="date"/><SelectField name="status" label="Permit status" record={values} options={config.permitStatuses}/><NotesField record={values}/></>}
    {module === 'plans' && <><TextField name="title" label="Plan title" record={values}/><TextField name="revision" label="Revision" record={values}/><TextField name="date" label="Approval date" record={values} type="date"/><NotesField record={values}/>{!record && <FileInput label="Approved drawings" accept="application/pdf,image/jpeg,image/png,image/webp"/>}</>}
    {module === 'progress' && <><TextField name="date" label="Update date" record={values} type="date"/><TextField name="percent" label="Progress (%)" record={values} type="number" min="0" max="100" step="any"/><NotesField record={values}/></>}
    {module === 'evidence' && <><TextField name="title" label="Evidence title" wide required={false}/><FileInput required/></>}
  </Editor>
}

const visitOptions = visits => [['', 'Select a visit'], ...visits.map(visit => [visit.id, dateLabel(visit.date) + ' · ' + visit.stage + ' · ' + visit.status])]

function VisitLink({ visit }) {
  if (!visit) return null
  return <a className="building-link" href={'#inspections/' + visit.buildingId + '/' + visit.id}>{dateLabel(visit.date)} <ArrowUpRight size={13}/></a>
}

export const caseReference = record => 'DV-' + record.id.slice(0, 8).toUpperCase()

export function CaseDeadline({ record }) {
  const closed = ['Cleared','Resolved'].includes(record.status)
  if (!record.dueDate) return <span>—</span>
  return <><span>{dateLabel(record.dueDate)}</span>{!closed && record.dueDate < today() && <span className="cell-note"><Badge>Overdue</Badge></span>}</>
}

function FloorDiagram({ stages, visits, selected, onSelect }) {
  const latest = new Map()
  visits.forEach(visit => { if (!latest.has(visit.stage)) latest.set(visit.stage, visit) })
  const visited = new Set(visits.filter(visit => visit.status !== 'Pending' && stages.includes(visit.stage)).map(visit => visit.stage))
  return <Card className="elevation-card" title="Building elevation" detail="Select a level to see its visits">
    <div className="elevation-summary"><Building2 size={18}/><strong>{visited.size} / {stages.length}</strong><span>stages visited</span></div>
    <div className="elevation">
      <div className="elevation-roof" aria-hidden="true"/>
      {[...stages].reverse().map(stage => {
        const visit = latest.get(stage)
        const tone = visit?.status === 'Passed' ? 'passed' : visit?.status === 'Failed' || visit?.status === 'Needs review' ? 'flagged' : visit?.status === 'Pending' ? 'scheduled' : 'unvisited'
        const Icon = {passed:Check, flagged:CircleAlert, scheduled:Clock3, unvisited:Layers3}[tone]
        return <button type="button" className={'elevation-level ' + tone} key={stage} aria-pressed={selected === stage} onClick={() => onSelect(stage)}>
          <Icon size={16} aria-hidden="true"/><strong>{stage}</strong><small>{tone === 'scheduled' ? 'Scheduled' : visit?.status || 'Not visited'}</small>
        </button>
      })}
      <div className="elevation-base" aria-hidden="true"/>
    </div>
    <div className="elevation-legend"><span className="passed"><i/>Passed</span><span className="flagged"><i/>Finding</span><span className="scheduled"><i/>Scheduled</span><span className="unvisited"><i/>Not visited</span></div>
  </Card>
}

function CaseCards({ cases, dossier, edit }) {
  if (!cases.length) return <Empty>No compliance cases for this building.</Empty>
  const { building, inspections } = dossier
  return <div className="case-cards">{cases.map(record => {
    const verification = inspections.find(visit => visit.id === record.verificationId)
    const followUp = inspections.find(visit => visit.id === record.reinspectionId)
    const closed = ['Cleared','Resolved'].includes(record.status)
    const hasAction = Boolean(record.action)
    const cleared = record.status === 'Cleared'
    const steps = [
      ['Field verification', Search, record.inspection, verification, record.inspection === 'Field verified' ? 'complete' : 'next'],
      ['Corrective action', Wrench, hasAction ? 'Action recorded' : cleared ? 'Not required' : 'Awaiting action', null, hasAction ? 'complete' : 'waiting'],
      ['Follow-up inspection', ClipboardCheck, cleared && !followUp ? 'Not required' : record.reinspection, followUp, record.reinspection === 'Completed' ? 'complete' : record.reinspection === 'Scheduled' ? 'next' : 'waiting']
    ]
    return <article className="case-card" key={record.id}>
      <div className="case-head"><div className="case-title"><span className={'task-icon ' + (closed ? 'task-green' : 'task-amber')}><Flag size={20}/></span><div><small>{caseReference(record)}</small><h3>{record.category}</h3></div></div><Badge>{record.status}</Badge></div>
      <div className="case-meta"><span><strong>Case owner</strong> {record.owner || building.inspector}</span>{record.dueDate && <span><CalendarDays size={15}/><strong>Due</strong> <CaseDeadline record={record}/></span>}</div>
      <ol className="case-steps" aria-label="Case workflow">
        {steps.map(([label,Icon,status,visit,state]) => <li key={label} className={state}>
          <span className="case-step-icon"><Icon size={17} aria-hidden="true"/></span><strong>{label}</strong><small>{status}</small>{visit && <VisitLink visit={visit}/>}
        </li>)}
      </ol>
      <div className="case-notes"><div><strong>Supporting evidence</strong><p>{record.evidence}</p></div>{hasAction && <div><strong>Corrective action</strong><p>{record.action}</p></div>}</div>
      <div className="case-actions"><a className="button small" href={'#inspections/' + building.id}><ClipboardCheck size={14}/> Open inspection log</a><button className="button small primary" aria-label="Edit record" onClick={() => edit(record)}><Pencil size={14}/> Update case</button></div>
    </article>
  })}</div>
}

export default function Records({ module, dossier, recordId }) {
  const { version } = useApp()
  const { requireWrite } = useMutation()
  const [editor, setEditor] = useState(null)
  const [detail, setDetail] = useState(recordId || null)
  const [stageFilter, setStageFilter] = useState('')
  const visitPanel = useRef(null)
  const { building, evidence, audit } = dossier
  const { id } = building
  const table = module === 'compliance' ? 'cases' : module
  const items = dossier[table]
  const [title, description, action] = info[module]
  const edit = (record = null, stage = '') => requireWrite(() => setEditor({ record, stage }))
  const files = record => evidence.filter(item => item.parentType === table && item.parentId === record.id)
  const rowAction = record => <button className="icon-button" aria-label="Edit record" onClick={() => edit(record)}><Pencil size={16}/></button>
  const allStages = stages(building.approvedFloors)
  const recent = [...items].sort((a,b) => (b.date || '').localeCompare(a.date || ''))
  const progress = recent[0]?.percent ?? null
  const selectedVisit = module === 'inspections' ? items.find(item => item.id === detail) : null
  const showVisitPanel = () => {
    if (window.matchMedia('(max-width: 790px)').matches) {
      requestAnimationFrame(() => visitPanel.current?.scrollIntoView({block:'start'}))
    }
  }
  const selectFloor = stage => {
    setStageFilter(stage === stageFilter ? '' : stage)
    setDetail(null)
    if (stage !== stageFilter) showVisitPanel()
  }
  const selectVisit = id => {
    setDetail(id)
    showVisitPanel()
  }
  return <>
    <ScopedHeading title={title} detail={description} id={id} module={module} action={<button className="button primary" onClick={() => edit(module === 'permits' ? items[0] : null)}><Plus size={17}/> {action}</button>}/>
    <div className="record-context"><BuildingLink buildingId={id}>{building.name}</BuildingLink><span>{building.location} · {building.permitNumber}</span><Badge>{building.compliance}</Badge></div>
    {module === 'inspections' ? <div className={'inspection-grid ' + (recordId ? 'inspection-deep-link' : '')}>
      <FloorDiagram stages={allStages} visits={recent} selected={stageFilter} onSelect={selectFloor}/>
      <div className="visit-panel" ref={visitPanel}><Card title="Inspection Records" detail={stageFilter || 'All construction stages'} action={stageFilter && <div className="filters"><button className="button small" onClick={() => selectFloor(stageFilter)}>All levels</button><button className="button primary small" onClick={() => edit(null, stageFilter)}>Inspect this stage</button></div>}>
        {selectedVisit && <div className="record-detail visit-highlight" key={version}>
          <div className="record-detail-title"><div><h3>{selectedVisit.stage} · {dateLabel(selectedVisit.date)}</h3><Badge>{selectedVisit.status}</Badge></div><button className="button small primary" onClick={() => edit(selectedVisit)}>{selectedVisit.status === 'Pending' ? 'Record visit result' : 'Edit visit'}</button></div>
          <p>{selectedVisit.observations || 'No observations recorded.'}</p>
          <div className="visit-checklist">{Object.entries(selectedVisit.checklist).map(([key,value]) => <div key={key}><span>{key}</span><Badge>{value}</Badge></div>)}</div>
          <EvidenceFiles files={files(selectedVisit)} compact/>
        </div>}
        <Table rows={recent.filter(r => !stageFilter || stageFilter === r.stage)} empty={stageFilter ? 'No visits recorded for this level.' : 'No visits recorded.'} columns={[[ 'Stage', r => <button className="text-button" onClick={() => selectVisit(r.id)}>{r.stage}</button> ],[ 'Date', r => dateLabel(r.date) ],[ 'Inspector', r => r.inspector ],[ 'Outcome', r => <Badge>{r.status}</Badge> ],[ 'Files', r => files(r).length ],[ 'Edit', rowAction ]]}/>
      </Card></div>
    </div> : module === 'evidence' ? <Card title="Building Evidence"><EvidenceFiles files={items}/></Card> : <>
      {module === 'progress' && <Card title="Latest Recorded Progress" className="section-gap bottom-gap"><div className="pad"><strong className="large-number">{progress == null ? '—' : progress + '%'}</strong><div className="progress-track"><i style={{width:(progress ?? 0) + '%'}}/></div><p>{building.actualFloors} of {building.approvedFloors} approved floors recorded · {building.construction}</p></div></Card>}
      {module === 'plans' && <Card title="Approved Footprint" className="bottom-gap"><div className="pad"><div className="filters"><a className="button" href={'#deviation/' + id}>View approved geometry <ArrowUpRight size={15}/></a><a className="button" download={id + '-approved-plan.geojson'} href={'data:application/geo+json,' + encodeURIComponent(JSON.stringify({ type: 'FeatureCollection', features: [{ ...building.geometry.plot, properties: { layer: 'Plot boundary', buildingId: id } }, { ...building.geometry.approved, properties: { layer: 'Approved footprint', buildingId: id } }] }))}><Download size={15}/> Download site plan</a></div></div></Card>}
      <Card title={module === 'compliance' ? 'Case Register' : title}>
        {module === 'compliance' && <div className="notice">Potential deviations require field verification. Confirmed violations and corrective actions are demonstration records.</div>}
        {module === 'compliance' ? <CaseCards cases={recent} dossier={dossier} edit={edit}/> : <Table rows={recent} columns={{
          permits: [[ 'Permit number', r => r.number ],[ 'Date', r => dateLabel(r.date) ],[ 'Status', r => <Badge>{r.status}</Badge> ],[ 'Notes', r => r.notes || '—' ],[ 'Edit', rowAction ]],
          plans: [[ 'Plan', r => r.title ],[ 'Revision', r => r.revision ],[ 'Date', r => dateLabel(r.date) ],[ 'Notes', r => r.notes || '—' ],[ 'Approved drawings', r => files(r).length ? <EvidenceFiles files={files(r)} compact/> : '—' ],[ 'Edit', rowAction ]],
          progress: [[ 'Date', r => dateLabel(r.date) ],[ 'Progress', r => r.percent + '%' ],[ 'Notes', r => r.notes || '—' ],[ 'Edit', rowAction ]],
        }[module]}/>}
      </Card>
      {module === 'compliance' && <Card title="Compliance History" className="section-gap"><Table rows={audit.filter(item => /cases/i.test(item.action) || (item.action === 'Building updated' && item.details))} columns={[[ 'Date', r => dateLabel(r.date) ],[ 'Event', r => r.action ],[ 'User', r => r.actor ],[ 'Details', r => r.details || '—' ]]}/></Card>}
    </>}
    {editor && <RecordEditor module={module} dossier={dossier} record={editor.record} stage={editor.stage} onClose={() => setEditor(null)}/>}
  </>
}

export function ComplianceOverview({ query }) {
  const { buildings, config, version } = useApp()
  const [filter, setFilter] = useState(() => new URLSearchParams(query).get('status') || '')
  const { data, error } = useLoad('/records/cases', version)
  return <>
    <PageHeading title="Compliance & Violations" detail="Review field verification, corrective actions and reinspections across registered buildings."/>
    {data && <StatusFilters label="Filter compliance cases" current={filter} onSelect={setFilter} options={[
      {value:'',label:'All cases',count:data.length,icon:Flag,tone:'blue'},
      {value:'Potential deviation',label:'Potential deviations',count:data.filter(item => item.status === 'Potential deviation').length,icon:Search,tone:'amber'},
      {value:'Confirmed violation',label:'Confirmed violations',count:data.filter(item => item.status === 'Confirmed violation').length,icon:CircleAlert,tone:'red'},
      {value:'Resolved',label:'Resolved cases',count:data.filter(item => item.status === 'Resolved').length,icon:ShieldCheck}
    ]}/>}
    <Card title="Dhaka Case Register" detail={data ? data.filter(record => !filter || record.status === filter).length + ' matching cases' : undefined} action={<Select aria-label="Filter cases" value={filter} onChange={event => setFilter(event.target.value)} options={[[ '', 'All case statuses' ], ...config.caseStatuses]}/>}>
      <div className="notice">Potential deviations are leads for field verification. Confirmed violations reflect recorded demonstration findings.</div>
      {data ? <Table rows={data.filter(record => !filter || record.status === filter)} columns={[
        ['Building', record => <BuildingLink buildingId={record.buildingId}>{buildings.find(item => item.id === record.buildingId)?.name}</BuildingLink>],
        ['Location', record => buildings.find(item => item.id === record.buildingId)?.location || '—'],
        ['Case / Category', record => <>{record.category}<small className="cell-note">{caseReference(record)}</small></>], ['Case status', record => <Badge>{record.status}</Badge>],
        ['Owner', record => record.owner || buildings.find(item => item.id === record.buildingId)?.inspector],
        ['Deadline', record => <CaseDeadline record={record}/>], ['Reinspection', record => record.reinspection],
        ['Case file', record => <a className="building-link" href={'#compliance/' + record.buildingId}>Review <ArrowUpRight size={13}/></a>]
      ]}/> : <Loading error={error}/>}
    </Card>
  </>
}

export function InspectionQueue({ query }) {
  const { buildings, config, version } = useApp()
  const [inspector, setInspector] = useState('')
  const [view, setView] = useState(() => new URLSearchParams(query).get('view') || 'scheduled')
  const { data, error } = useLoad('/records/inspections', version)
  const todayDate = today()
  const overdue = item => item.status === 'Pending' && item.date < todayDate
  const records = (data || []).filter(item => {
    if (inspector && item.inspector !== inspector) return false
    if (view === 'overdue') return overdue(item)
    if (view === 'scheduled') return item.status === 'Pending'
    if (view === 'completed') return item.status !== 'Pending'
    return true
  }).sort((first, second) => view === 'completed' ? second.date.localeCompare(first.date) : first.date.localeCompare(second.date))
  const [buildingId,setBuildingId] = useState(buildings[0]?.id || '')
  const inspectors = [...new Set([...config.inspectors, ...(data || []).map(item => item.inspector)])].sort()
  return <>
    <PageHeading title="Inspection Queue" detail="Review scheduled visits across Dhaka or open a building’s floor-wise inspection log." action={<>
      <Select aria-label="Building for inspection" value={buildingId} onChange={event => setBuildingId(event.target.value)} options={buildings.map(building => [building.id, building.id + ' · ' + building.name])}/>
      {buildingId && <a className="button primary" href={'#inspections/' + buildingId}><ClipboardCheck size={16}/> Open building log</a>}
    </>}/>
    {data && <StatusFilters label="Filter inspection visits" current={view} onSelect={setView} options={[
      {value:'scheduled',label:'Scheduled',count:data.filter(item => item.status === 'Pending').length,icon:CalendarDays,tone:'blue'},
      {value:'overdue',label:'Overdue',count:data.filter(overdue).length,icon:Clock3,tone:'red'},
      {value:'completed',label:'Completed',count:data.filter(item => item.status !== 'Pending').length,icon:ClipboardCheck},
      {value:'all',label:'All visits',count:data.length,icon:Layers3,tone:'violet'}
    ]}/>}
    <Card title="Site Visits" detail={data ? records.length + ' matching visits' : undefined} action={<div className="filters">
      <Select aria-label="Visit status" value={view} onChange={event => setView(event.target.value)} options={[[ 'scheduled','All scheduled visits' ],['overdue','Overdue'],['completed','Completed'],['all','All visits']]}/>
      <Select aria-label="Assigned inspector" value={inspector} onChange={event => setInspector(event.target.value)} options={[[ '', 'All inspectors' ], ...inspectors]}/>
    </div>}>
      {data ? <Table rows={records} columns={[
        ['Building', item => <BuildingLink buildingId={item.buildingId}>{buildings.find(building => building.id === item.buildingId)?.name}</BuildingLink>],
        ['Stage', item => item.stage], ['Visit date', item => dateLabel(item.date)], ['Inspector', item => item.inspector],
        ['Status', item => <Badge>{overdue(item) ? 'Overdue' : item.status === 'Pending' ? 'Scheduled' : item.status}</Badge>],
        ['Record', item => <a className="building-link" href={'#inspections/' + item.buildingId + '/' + item.id}>Open visit <ArrowUpRight size={13}/></a>]
      ]}/> : <Loading error={error}/>}
    </Card>
  </>
}

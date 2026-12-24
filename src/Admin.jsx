import { useState } from 'react'
import { Download, Pencil, Play, Plus, Printer } from 'lucide-react'
import { Badge, BuildingLink, Card, Editor, Field, Loading, PageHeading, Select, SelectField, Table, TextField, api, dateLabel, format, useApp, useLoad, useMutation } from './core'
import { ScopedHeading } from './Buildings'
import { Comparison, SpatialNumbers } from './Analysis'
import { CaseDeadline, EvidenceFiles, caseReference } from './Records'
import { RAJUK_MASTERPLAN_URL } from './layers'

export function Integrations({ dossier }) {
  const { config } = useApp()
  const { save, requireWrite } = useMutation()
  const [provider, setProvider] = useState(config.providers[0])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { building, integrations } = dossier
  return <>
    <ScopedHeading id={building.id} module="integrations" title="Government Integrations" detail="Exercise permit and GIS integration workflows with local fixtures."/>
    <Card title="Simulated Connection" detail={building.name + ' · ' + building.permitNumber}>
      <div className="notice">Simulation mode · Requests and responses stay in the local workspace. Public read-only DAP / RS Mauza map tiles are available in <a className="building-link" href={'#gis/' + building.id}>GIS Monitoring</a> (source: <a className="building-link" href={RAJUK_MASTERPLAN_URL} target="_blank" rel="noreferrer">RAJUK Masterplan</a>).</div>
      <div className="pad"><form className="filters" onSubmit={event => {
        event.preventDefault()
        requireWrite(async () => {
          setError('')
          setBusy(true)
          try { await save('/buildings/' + building.id + '/integrations','POST',{provider},'Integration result saved') }
          catch (failure) { setError(failure.message) } finally { setBusy(false) }
        }, true)
      }}><Field label="Demonstration provider"><Select options={config.providers} value={provider} onChange={e => setProvider(e.target.value)}/></Field><button className="button primary" disabled={busy}><Play size={16}/> {busy ? 'Running…' : 'Run simulated check'}</button></form>{error && <p className="error" role="alert">{error}</p>}</div>
    </Card>
    <Card title="Integration Log" className="section-gap"><Table rows={integrations} columns={[[ 'Date', r => dateLabel(r.date) ],[ 'Provider', r => r.provider ],[ 'Permit reference', r => r.reference ],[ 'Result', r => <Badge>{r.status}</Badge> ],[ 'Details', r => r.notes ]]}/></Card>
  </>
}

export function Users() {
  const { user, config, version } = useApp()
  const { requireWrite, save } = useMutation()
  const data = useLoad(user?.role === 'Administrator' ? '/users' : null, version)
  const [edit, setEdit] = useState(null)
  return <>
    <PageHeading title="User Management" detail="Manage administrator, inspector and viewer accounts." action={<button className="button primary" onClick={() => requireWrite(() => setEdit({ role:'Inspector' }), true)}><Plus size={16}/> Add user</button>}/>
    <Card title="Workspace Accounts">
      {user?.role !== 'Administrator' ? <div className="notice">Administrator access is required to view or manage accounts.</div> : data.data ? <Table rows={data.data} columns={[[ 'Name', r => r.name ],[ 'Email', r => r.email ],[ 'Role', r => r.role ],[ 'Status', r => <Badge>{r.active ? 'Active' : 'Inactive'}</Badge> ],[ 'Edit', r => <button className="icon-button" aria-label={'Edit ' + r.name} onClick={() => setEdit(r)}><Pencil size={16}/></button> ]]}/> : <Loading error={data.error}/>}
    </Card>
    {edit && <Editor title={edit.id ? 'Edit account' : 'Create account'} onClose={() => setEdit(null)} onSave={fields => {
      const values = Object.fromEntries(fields)
      values.active = values.active !== 'inactive'
      return save('/users' + (edit.id ? '/' + edit.id : ''), edit.id ? 'PUT' : 'POST', values, 'Account saved')
    }}>
      <TextField name="name" label="Full name" record={edit}/><TextField name="email" label="Email" type="email" record={edit}/><SelectField name="role" label="Role" record={edit} options={config.roles}/>
      <TextField name="password" label={edit.id ? 'New password (optional)' : 'Password'} type="password" autoComplete="new-password" required={!edit.id} minLength={8}/>
      {edit.id && <SelectField name="active" label="Account status" options={[[ 'active','Active' ],[ 'inactive','Inactive' ]]} record={{active:edit.active ? 'active' : 'inactive'}}/>}
    </Editor>}
  </>
}

export function Settings() {
  const { config } = useApp()
  const { save, requireWrite } = useMutation()
  const [edit, setEdit] = useState(false)
  return <>
    <PageHeading title="Settings" detail="Manage the demonstration workspace and review the Rule 28 reference."/>
    <Card title="Workspace Settings" action={<button className="button" onClick={() => requireWrite(() => setEdit(true),true)}><Pencil size={16}/> Edit settings</button>}><dl className="details"><div><dt>Workspace name</dt><dd>{config.settings.workspace}</dd></div><div><dt>Workspace timezone</dt><dd>{config.settings.timezone}</dd></div><div><dt>Environment</dt><dd>Local demonstration</dd></div></dl></Card>
    <Card title="Rule 28 Reference" className="section-gap"><div className="pad prose-content"><p>Dhaka Metropolitan Building Rules, 2025 · S.R.O. 469-Law/2025 · Rule 28 addresses inspection by the authority, including inspection through plinth level and at each floor, and provides for remote sensing where needed.</p><p>SBCMS is a prototype developed by Sustainable Research &amp; Consultancy Limited (SRCL). It has no official RAJUK affiliation. The stage checklists and fictional datasets illustrate the workflow.</p><div className="filters"><a className="building-link" href="https://rajuk.portal.gov.bd/pages/static-pages/6922e0df933eb65569e28f3e" target="_blank" rel="noreferrer">RAJUK rules and regulations</a><a className="building-link" href={RAJUK_MASTERPLAN_URL} target="_blank" rel="noreferrer">RAJUK Masterplan &amp; DAP GIS Portal</a></div></div></Card>
    {edit && <Editor title="Edit workspace settings" onClose={() => setEdit(false)} onSave={fields => save('/settings','PUT',Object.fromEntries(fields),'Settings updated')}><TextField name="workspace" label="Workspace name" record={config.settings}/><TextField name="timezone" label="IANA timezone" record={config.settings}/></Editor>}
  </>
}

export function Reports({ dossier }) {
  const { building, analysis, inspections, cases, permits, evidence } = dossier
  const [kind, setKind] = useState('combined')
  const completed = inspections.filter(r => r.status !== 'Pending')
  const findings = cases.filter(r => ['Potential deviation','Confirmed violation'].includes(r.status))
  const spatialFinding = analysis && (analysis.outsideArea > 1 || analysis.encroachmentArea > 1 || analysis.measurements.some(row => row.limit === 'max' ? row.actual > row.approved : row.actual < row.approved))
  const title = kind === 'inspection' ? 'Building Inspection Report' : kind === 'compliance' ? 'Building Compliance Report' : 'Inspection & Compliance Report'
  return <>
    <ScopedHeading title="Reports" detail="Preview a building report and print it or save it as a PDF." id={building.id} module="reports" action={<button className="button primary" onClick={() => window.print()}><Printer size={16}/> Print / Save PDF</button>}/>
    <div className="record-context report-controls"><Field label="Report type"><Select options={[[ 'combined','Combined report' ],[ 'inspection','Inspection report' ],[ 'compliance','Compliance report' ]]} value={kind} onChange={e => setKind(e.target.value)}/></Field><BuildingLink buildingId={building.id}/></div>
    <article className="card report">
      <header className="report-head"><span className="eyebrow">SUSTAINABLE RESEARCH &amp; CONSULTANCY LIMITED</span><h2>{title}</h2><p>Prototype report · Fictional demonstration data · {dateLabel(new Date().toISOString())}</p></header>
      <h3>{building.name} · {building.id}</h3>
      <dl className="details report-details">{[[ 'Location',building.location ],[ 'Plot',building.plotNumber + ' · ' + format(building.plotArea) + ' m²' ],[ 'Permit',building.permitNumber + (permits[0] ? ' · ' + permits[0].status : '') ],[ 'Assigned inspector',building.inspector ],[ 'Construction status',building.construction ],[ 'Compliance status',building.compliance ]].map(([label,value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      {kind !== 'compliance' && <section><h3>Inspection Results and Observations</h3><Table rows={[...inspections].sort((a,b) => b.date.localeCompare(a.date))} columns={[[ 'Stage',r => r.stage ],[ 'Date',r => dateLabel(r.date) ],[ 'Inspector',r => r.inspector ],[ 'Result',r => r.status ],[ 'Observations',r => r.observations || '—' ],[ 'Checklist',r => Object.entries(r.checklist).map(([key,value]) => <div key={key}>{key}: {value}</div>) ]]}/></section>}
      <section><h3>Measurements and Deviations</h3><SpatialNumbers analysis={analysis}/><Comparison analysis={analysis} interactive={false}/></section>
      {kind !== 'inspection' && <section><h3>Compliance Cases</h3><Table rows={cases} columns={[[ 'Case / Category',r => <>{r.category}<small className="cell-note">{caseReference(r)}</small></> ],[ 'Status',r => r.status ],[ 'Evidence',r => r.evidence ],[ 'Corrective action',r => r.action || '—' ],[ 'Owner',r => r.owner || building.inspector ],[ 'Deadline',r => <CaseDeadline record={r}/> ],[ 'Verification visit',r => dateLabel(inspections.find(visit => visit.id === r.verificationId)?.date) ],[ 'Reinspection',r => <>{r.reinspection}{r.reinspectionId && <small className="cell-note">{dateLabel(inspections.find(visit => visit.id === r.reinspectionId)?.date)}</small>}</> ]]}/></section>}
      <section><h3>Photographic Evidence</h3><EvidenceFiles files={evidence.filter(e => e.kind === 'Photo')}/></section>
      <section><h3>Recommendations</h3><ul className="report-recommendations">
        {(spatialFinding || findings.length > 0) && <li>Verify flagged geometry and measurements in the field and document corrective action for confirmed findings.</li>}
        {(inspections.length > completed.length || building.construction !== 'Completed') && <li>Schedule outstanding stage inspections and attach dated site evidence.</li>}
        <li>Retain the approved plan revision and inspection evidence with the permit record.</li>
      </ul></section>
    </article>
  </>
}

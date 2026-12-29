import { useState } from 'react'
import { Download, Pencil, Play, Plus, Printer } from 'lucide-react'
import { Badge, BuildingLink, Card, Editor, Field, Loading, PageHeading, Select, SelectField, Table, TextField, api, dateLabel, format, roleLabel, useApp, useLoad, useMutation } from './core'
import { ScopedHeading } from './Buildings'
import { CaseDeadline, EvidenceFiles, InspectionFindings, InspectionSurveyEvidence, approvedInspection, caseReference, generalInspectionEvidence } from './Records'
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
      {user?.role !== 'Administrator' ? <div className="notice">Administrator access is required to view or manage accounts.</div> : data.data ? <Table rows={data.data} columns={[[ 'Name', r => r.name ],[ 'Email', r => r.email ],[ 'Role', r => roleLabel(r.role) ],[ 'Status', r => <Badge>{r.active ? 'Active' : 'Inactive'}</Badge> ],[ 'Edit', r => <button className="icon-button" aria-label={'Edit ' + r.name} onClick={() => setEdit(r)}><Pencil size={16}/></button> ]]}/> : <Loading error={data.error}/>}
    </Card>
    {edit && <Editor title={edit.id ? 'Edit account' : 'Create account'} onClose={() => setEdit(null)} onSave={fields => {
      const values = Object.fromEntries(fields)
      values.active = values.active !== 'inactive'
      return save('/users' + (edit.id ? '/' + edit.id : ''), edit.id ? 'PUT' : 'POST', values, 'Account saved')
    }}>
      <TextField name="name" label="Full name" record={edit}/><TextField name="email" label="Email" type="email" record={edit}/><SelectField name="role" label="Role" record={edit} options={config.roles.map(role => [role, roleLabel(role)])}/>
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
    <Card title="Rule 28 Reference" className="section-gap"><div className="pad prose-content"><p>Dhaka Metropolitan Building Rules, 2025 · S.R.O. 469-Law/2025 · Rule 28 addresses inspection by the authority, including inspection through plinth level and at each floor, and provides for remote sensing where needed.</p><p>Smart Structure is a prototype developed by Sustainable Research &amp; Consultancy Limited (SRCL). It has no official RAJUK affiliation. The stage checklists and fictional datasets illustrate the workflow.</p><div className="filters"><a className="building-link" href="https://rajuk.portal.gov.bd/pages/static-pages/6922e0df933eb65569e28f3e" target="_blank" rel="noreferrer">RAJUK rules and regulations</a><a className="building-link" href={RAJUK_MASTERPLAN_URL} target="_blank" rel="noreferrer">RAJUK Masterplan &amp; DAP GIS Portal</a></div></div></Card>
    {edit && <Editor title="Edit workspace settings" onClose={() => setEdit(false)} onSave={fields => save('/settings','PUT',Object.fromEntries(fields),'Settings updated')}><TextField name="workspace" label="Workspace name" record={config.settings}/><TextField name="timezone" label="IANA timezone" record={config.settings}/></Editor>}
  </>
}

export function Reports({ dossier }) {
  const { config } = useApp()
  const { building, inspections, cases, permits, evidence, analyses } = dossier
  const [kind, setKind] = useState('combined')
  const approvedVisits = inspections.filter(approvedInspection).sort((a, b) => b.date.localeCompare(a.date))
  const approvedById = new Map(approvedVisits.map(visit => [visit.id, visit]))
  const finalCases = cases.filter(record => ['Confirmed violation', 'Cleared', 'Resolved'].includes(record.status)
    && approvedById.has(record.verificationId)
    && (!(record.reinspection === 'Completed' || record.status === 'Resolved') || approvedById.has(record.reinspectionId)))
  const caseVisitIds = new Set(finalCases.flatMap(record => [record.verificationId, record.reinspectionId]))
  const reportVisits = kind === 'compliance' ? approvedVisits.filter(visit => caseVisitIds.has(visit.id)) : approvedVisits
  const approvalStamp = visit => {
    const decision = visit.approval.events?.at(-1)
    const reviewer = decision?.actor ?? visit.approval.approvedBy
    const date = decision?.date ?? visit.approval.approvedAt
    return [reviewer, date && dateLabel(date)].filter(Boolean).join(' · ') || 'Approved'
  }
  const title = kind === 'inspection' ? 'Building Inspection Report' : kind === 'compliance' ? 'Building Compliance Report' : 'Inspection & Compliance Report'
  return <>
    <ScopedHeading title="Reports" detail="Print approved inspections, linked evidence, and compliance decisions supported by approved visits." id={building.id} module="reports" action={<button className="button primary" disabled={!reportVisits.length} onClick={() => window.print()}><Printer size={16}/> Print / Save PDF</button>}/>
    <div className="record-context report-controls"><Field label="Report type"><Select options={[[ 'combined','Combined report' ],[ 'inspection','Inspection report' ],[ 'compliance','Compliance report' ]]} value={kind} onChange={e => setKind(e.target.value)}/></Field><BuildingLink buildingId={building.id}/></div>
    {reportVisits.length > 0 ? <article className="card report">
      <header className="report-head"><span className="eyebrow">SMART STRUCTURE · SUSTAINABLE RESEARCH &amp; CONSULTANCY LIMITED</span><h2>{title}</h2><p>{config.serviceMode ? 'Approved workspace records' : 'Approved demonstration records'} · {dateLabel(new Date().toISOString())}</p></header>
      <h3>{building.name} · {building.id}</h3>
      <dl className="details report-details">{[[ 'Location',building.location ],[ 'Plot',building.plotNumber + ' · ' + format(building.plotArea) + ' m²' ],[ 'Permit',building.permitNumber + (permits[0] ? ' · ' + permits[0].status : '') ]].map(([label,value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      <section><h3>Approved Inspection Results</h3><Table rows={reportVisits} columns={[[ 'Stage', r => r.stage ],[ 'Visit date', r => dateLabel(r.date) ],[ 'Inspector', r => r.inspector ],[ 'Outcome', r => r.status ],[ 'Approval', approvalStamp ],[ 'Observations', r => r.observations || '—' ],[ 'Checklist', r => Object.entries(r.checklist).map(([key, value]) => <div key={key}>{key}: {value}</div>) ]]}/></section>
      {kind !== 'inspection' && <section><h3>Compliance Decisions</h3><Table rows={finalCases} empty="No case decisions supported by approved inspections." columns={[[ 'Case / Category',r => <>{r.category}<small className="cell-note">{caseReference(r)}</small></> ],[ 'Status',r => r.status ],[ 'Evidence',r => r.evidence ],[ 'Corrective action',r => r.action || '—' ],[ 'Owner',r => r.owner || building.inspector ],[ 'Deadline',r => <CaseDeadline record={r}/> ],[ 'Verification visit',r => dateLabel(approvedById.get(r.verificationId)?.date) ],[ 'Reinspection',r => <>{r.reinspection}{approvedById.has(r.reinspectionId) && <small className="cell-note">{dateLabel(approvedById.get(r.reinspectionId).date)}</small>}</> ]]}/></section>}
      <section><h3>Approved Inspection Evidence</h3>
        {reportVisits.map(visit => {
          const files = evidence.filter(file => file.parentType === 'inspections' && file.parentId === visit.id)
          const general = generalInspectionEvidence(visit, files)
          const photos = general.filter(file => file.kind === 'Photo')
          const documents = general.filter(file => file.kind !== 'Photo')
          return <div className="report-visit-evidence" key={visit.id}>
            <h4>{visit.stage} · {dateLabel(visit.date)}</h4>
            <InspectionFindings visit={visit} files={files} detailsOnly report/>
            {photos.length > 0 && <EvidenceFiles files={photos}/>}
            {documents.length > 0 && <EvidenceFiles files={documents} compact/>}
            <InspectionSurveyEvidence visit={visit} analyses={analyses} evidence={evidence} report/>
            {!files.length && !visit.surveyIds?.length && <p>No evidence attached to this visit.</p>}
          </div>
        })}
      </section>
    </article> : <div className="notice">{kind === 'compliance' ? 'A case decision supported by approved inspections is required before printing.' : 'Approve an inspection before printing a final report.'}</div>}
  </>
}

import { useState } from 'react'
import { ArrowUpRight, MapPin } from 'lucide-react'
import { Badge, BuildingLink, Card, Editor, Loading, NotesField, PageHeading, Select, SelectField, Table, dateLabel, format, useApp, useLoad, useMutation } from './core'
import { ScopedHeading } from './Buildings'

const visitHref = (buildingId, id) => '#inspections/' + buildingId + '/' + id
const surveyHref = (module, buildingId, id) => '#' + module + '/' + buildingId + '?review=' + encodeURIComponent(id)

function timelineEvents({ building, plans, permits, progress, inspections, analyses }) {
  const { id } = building
  const events = [
    ...permits.map(item => ({ key: item.id, date: item.date, group: 'Approvals', title: 'Permit ' + item.number, detail: item.status, href: '#permits/' + id })),
    ...plans.map(item => ({ key: item.id, date: item.date, group: 'Approvals', title: item.title, detail: 'Revision ' + item.revision, href: '#plans/' + id })),
    ...progress.map(item => ({ key: item.id, date: item.date, group: 'Progress', title: item.percent + '% recorded progress', detail: item.notes, href: '#progress/' + id })),
    ...inspections.flatMap(visit => [
      { key: visit.id, date: visit.date, group: 'Inspections', title: visit.stage, detail: visit.inspector + ' · ' + (visit.status === 'Pending' ? 'Scheduled' : visit.status), href: visitHref(id, visit.id) },
      ...(visit.approval?.events || (visit.approval?.approvedAt ? [{ status: 'Approved', date: visit.approval.approvedAt, actor: visit.approval.approvedBy }] : []))
        .map((event, index) => ({ key: visit.id + '-' + index, date: event.date, group: 'Inspections', title: event.status + ' · ' + visit.stage, detail: event.actor, href: visitHref(id, visit.id) }))
    ]),
    ...analyses.filter(item => item.simulated === false).map(item => {
      const satellite = item.type === 'satellite'
      const height = item.mediaType === 'height'
      const title = height ? format(item.reportedHeight, 3) + ' m measured height'
        : satellite ? 'Satellite comparison' : item.mediaType === 'video' ? 'Drone video comparison' : 'Drone survey'
      return {
        key: item.id, date: item.captureDate || item.date, group: 'Surveys', title,
        detail: [height && item.referencePoint, item.baselineDate && 'Baseline ' + dateLabel(item.baselineDate), item.activityFinding, item.source].filter(Boolean).join(' · '),
        href: surveyHref(satellite ? 'remote' : 'drone', id, item.id)
      }
    })
  ]
  if (building.monitoringStartedOn) events.push({ key: 'start', date: building.monitoringStartedOn, group: 'Progress', title: 'Satellite monitoring started', href: '#remote/' + id + '?view=satellite' })
  if (building.completedOn) events.push({
    key: 'complete', date: building.completedOn, group: 'Progress', title: 'Construction completed',
    detail: building.completionInspectionId ? 'Verified by an approved inspection' : 'Recorded completion',
    href: building.completionInspectionId ? visitHref(id, building.completionInspectionId) : '#registry/' + id
  })
  return events.filter(event => event.date).sort((a, b) => b.date.localeCompare(a.date)).map(({ key, ...event }) => ({ ...event, id: key }))
}

export function ProjectTimeline({ dossier }) {
  const { building } = dossier
  const [group, setGroup] = useState('')
  const rows = timelineEvents(dossier).filter(event => !group || event.group === group)
  return <>
    <ScopedHeading title="Project Timeline" detail={building.name + ' · ' + building.location} id={building.id} module="timeline"
      action={<a className="button" href={'#gis/' + building.id}><MapPin size={16}/> View site on GIS</a>}/>
    <div className="record-context"><BuildingLink buildingId={building.id}>{building.name}</BuildingLink><span>Plot {building.plotNumber} · {building.permitNumber}</span><Badge>{building.construction}</Badge></div>
    <Card title="Project activity" detail={rows.length + ' dated records'} action={
      <Select aria-label="Activity type" value={group} onChange={event => setGroup(event.target.value)} options={[[ '', 'All activity' ], 'Approvals', 'Progress', 'Inspections', 'Surveys']}/>
    }>
      <Table rows={rows} empty="No dated records in this view." columns={[
        ['Date', event => dateLabel(event.date)], ['Activity', event => <><strong>{event.title}</strong><small className="cell-note">{event.detail}</small></>],
        ['Type', event => event.group], ['Record', event => <a className="building-link" href={event.href} aria-label={'Open ' + event.title}>Open record <ArrowUpRight size={13}/></a>]
      ]}/>
    </Card>
  </>
}

function ExceptionEditor({ item, accounts, admin, onClose }) {
  const { save } = useMutation()
  const statuses = ['Open', 'In progress', 'Resolved']
  const [status, setStatus] = useState(item.status)
  return <Editor title="Update exception" onClose={onClose} onSave={fields => save('/exceptions/' + item.id, 'PUT',
    { ...Object.fromEntries(fields), revision: item.revision ?? 0 }, 'Exception updated')}>
    <div className="wide notice">{item.kind} · {item.detail}</div>
    {admin && <SelectField name="assigneeId" label="Assign to" record={item}
      options={[[ '', 'Unassigned' ], ...accounts.map(account => [account.id, account.name + ' · ' + account.role])]}/>}
    <SelectField name="status" label="Follow-up status" value={status} defaultValue={undefined} onChange={event => setStatus(event.target.value)} options={statuses}/>
    <NotesField name="note" label={status === 'Resolved' ? 'Resolution note' : 'Action note'} required={status === 'Resolved'} record={item}/>
  </Editor>
}

export function ExceptionQueue() {
  const { buildings, user, version, reload } = useApp()
  const admin = user.role === 'Administrator'
  const allowed = admin || user.role === 'Inspector'
  const { data, error } = useLoad(allowed ? '/exceptions' : null, version)
  const accounts = useLoad(admin ? '/users' : null, version)
  const [filter, setFilter] = useState('follow-up')
  const [kind, setKind] = useState('')
  const [editing, setEditing] = useState(null)
  const rows = (data || []).filter(item => (!kind || item.kind === kind) &&
    (filter === 'all' || (filter === 'resolved' ? item.status === 'Resolved' : item.status !== 'Resolved')))
    .sort((a, b) => a.date.localeCompare(b.date))
  return <>
    <PageHeading title="Exception Queue" detail={admin
      ? 'Assign and track overdue inspections, submissions awaiting approval, and height readings above approval.'
      : 'Track follow-up assigned to you.'}
      action={allowed && <button type="button" className="button" onClick={reload}>Refresh exceptions</button>}/>
    {!allowed ? <div className="notice">The queue is available to inspectors and administrators.</div> : <Card title="Monitoring exceptions" action={<div className="filters">
      <Select aria-label="Exception type" value={kind} onChange={event => setKind(event.target.value)} options={[[ '', 'All exceptions' ], 'Overdue inspection', 'Awaiting approval', 'Height above approval']}/>
      <Select aria-label="Follow-up filter" value={filter} onChange={event => setFilter(event.target.value)} options={[[ 'follow-up', 'Needs follow-up' ], ['resolved', 'Resolved'], ['all', 'All statuses']]}/>
    </div>}>
      {accounts.error && <p className="error" role="alert">{accounts.error}</p>}
      {data ? <Table rows={rows} empty="No exceptions match this view." columns={[
        ['Building', item => <BuildingLink buildingId={item.buildingId}>{buildings.find(building => building.id === item.buildingId)?.name}</BuildingLink>],
        ['Exception', item => <><strong>{item.kind}</strong><small className="cell-note">{item.detail}</small>
          {item.measured != null && <small className="cell-note">{format(item.measured, 3)} m measured · {format(item.approved, 3)} m approved{item.uncertainty != null ? ' · ±' + format(item.uncertainty, 3) + ' m' : ''}</small>}
          {!item.active && <small className="cell-note">Source condition cleared</small>}</>],
        ['Date', item => dateLabel(item.date)], ['Assigned to', item => item.assigneeName || 'Unassigned'],
        ['Follow-up', item => <><Badge>{item.status}</Badge>{item.note && <small className="cell-note exception-note">{item.note}</small>}</>],
        ['Actions', item => <div className="filters"><a className="button small" href={item.kind === 'Height above approval' ? surveyHref('drone', item.buildingId, item.sourceId) : visitHref(item.buildingId, item.sourceId)}>Open source</a>
          <button type="button" className="button small" disabled={admin && !accounts.data} onClick={() => setEditing(item)}>Update</button></div>]
      ]}/> : <Loading error={error}/>}
    </Card>}
    {editing && <ExceptionEditor item={editing} admin={admin} accounts={(accounts.data || []).filter(account => account.active && account.role !== 'Viewer')} onClose={() => setEditing(null)}/>}
  </>
}

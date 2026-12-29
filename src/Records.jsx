import { useRef, useState } from 'react'
import { ArrowLeft, ArrowUpRight, Box, Building2, CalendarDays, Check, ChevronRight, CircleAlert, ClipboardCheck, Clock3, Download, FileText, Flag, Folder, FolderPlus, Layers3, Pencil, Plus, Search, ShieldCheck, Trash2, Wrench } from 'lucide-react'
import { Badge, BuildingLink, Card, Editor, Empty, Field, FileInput, NotesField, PageHeading, Loading, Select, SelectField, Table, TextField, dateLabel, format, stages, today, useApp, useLoad, useMutation } from './core'
import { ScopedHeading } from './Buildings'
import { StatusFilters } from './VisualActions'
import { completionStage } from '../shared/constructionMonitoring'
import { evidenceFolderOptions, evidenceFolders } from '../shared/evidenceFolders'
import { checklistForStage, checklistVersion, legacyChecklist } from '../shared/inspectionChecklist'

export function EvidenceFiles({ files, compact = false, photoLinks = false, onMove }) {
  if (!files.length) return <Empty>No evidence files uploaded.</Empty>
  return <div className={compact ? 'attachment-links' : 'evidence-grid'}>{files.map(file => {
    const href = '/api/evidence/' + file.id
    if (compact) return <a key={file.id} className="building-link" href={href} target="_blank" rel="noreferrer">{file.title}<ArrowUpRight size={13}/></a>
    const photo = <img src={href} alt={file.title} loading={photoLinks ? 'lazy' : undefined}/>
    return <article key={file.id} className="evidence-item">
      {file.kind === 'Photo' ? (photoLinks ? <a className="evidence-photo-link" href={href} target="_blank" rel="noreferrer" aria-label={'Open ' + file.title}>{photo}</a> : photo)
        : file.kind === 'Video' ? <video controls preload="metadata" src={href}/> : file.kind === 'Model' ? <a className="document-preview model-preview" href={'#model/' + file.buildingId} aria-label={'Open ' + file.title + ' in 3D viewer'}><Box size={34}/></a> : <div className="document-preview"><FileText size={34}/></div>}
      <div><strong>{file.title}</strong><small>{file.simulated ? 'Simulated evidence' : file.kind === 'Model' ? '3D model (.glb)' : file.kind}</small>
        {photoLinks && file.checklistItem && <small>{file.checklistItem}</small>}
        <a className="icon-button" aria-label={'Download ' + file.title} href={href + '?download=1'}><Download size={17}/></a>
        {onMove && file.parentType === 'building' && <button type="button" className="text-button evidence-move" aria-label={'Move ' + file.title + ' to folder'} onClick={() => onMove(file)}>Move to folder</button>}
      </div>
    </article>
  })}</div>
}

function EvidenceLibrary({ dossier }) {
  const { building, inspections, evidence, evidenceFolders: customFolders } = dossier
  const { user } = useApp()
  const { save } = useMutation()
  const [folder, setFolder] = useState(null)
  const [upload, setUpload] = useState(false)
  const [folderAction, setFolderAction] = useState(null)
  const [moving, setMoving] = useState(null)
  const folders = evidenceFolders(building, inspections, evidence, customFolders)
  const options = evidenceFolderOptions(building, inspections, customFolders)
  const labels = new Map(options)
  const canEdit = user?.role === 'Administrator' || user?.role === 'Inspector'
  const custom = customFolders?.find(item => item.id === folder)
  const folderPath = '/buildings/' + building.id + '/evidence-folders'
  const destination = labels.has(folder) ? folder : ''
  return <>
    <ScopedHeading title="Evidence Library" detail="Browse site photos, videos and documents by floor or custom folder." id={building.id} module="evidence"
      action={canEdit && <>
        {folder === null && <button type="button" className="button" onClick={() => setFolderAction('create')}><FolderPlus size={17}/> New folder</button>}
        <button type="button" className="button primary" onClick={() => setUpload(true)}><Plus size={17}/> Upload evidence</button>
      </>}/>
    <div className="record-context"><BuildingLink buildingId={building.id}>{building.name}</BuildingLink><span>{building.location} · {building.permitNumber}</span></div>
    {folder === null ? <Card title="Evidence folders" detail={evidence.length + (evidence.length === 1 ? ' file' : ' files')}>
      <div className="evidence-folders" aria-label="Evidence folders">
        {[...folders].map(([level, files]) => {
          const count = files.length
          return <button type="button" className="evidence-folder" key={level} onClick={() => setFolder(level)}>
            <span className="task-icon"><Folder size={19}/></span><span><strong>{labels.get(level) ?? level}</strong><small>{count} {count === 1 ? 'file' : 'files'}</small></span><ChevronRight size={15} aria-hidden="true"/>
          </button>
        })}
      </div>
    </Card> : <Card title={labels.get(folder) ?? (folders.has(folder) ? folder : 'Evidence folder')} action={<div className="filters">
      <button type="button" className="button small" onClick={() => setFolder(null)}><ArrowLeft size={15}/> All folders</button>
      {canEdit && custom && <>
        <button type="button" className="button small" onClick={() => setFolderAction('rename')}><Pencil size={15}/> Rename folder</button>
        <button type="button" className="button small" onClick={() => setFolderAction('delete')}><Trash2 size={15}/> Delete folder</button>
      </>}
    </div>}>
      <EvidenceFiles files={folders.get(folder) || []} photoLinks onMove={canEdit ? setMoving : undefined}/>
    </Card>}
    {folderAction && folderAction !== 'delete' && <Editor title={custom ? 'Rename evidence folder' : 'New evidence folder'}
      label={custom ? 'Save name' : 'Create folder'} onClose={() => setFolderAction(null)} onSave={async fields => {
      const values = { name: fields.get('name') }
      if (custom) await save(folderPath + '/' + custom.id, 'PUT', values, 'Folder renamed')
      else await save(folderPath, 'POST', values, 'Folder created')
    }}>
      <TextField name="name" label="Folder name" record={custom} maxLength={80} autoFocus wide/>
    </Editor>}
    {folderAction === 'delete' && custom && <Editor title="Delete evidence folder" label="Delete folder" onClose={() => setFolderAction(null)} onSave={async () => {
      const result = await save(folderPath + '/' + custom.id, 'DELETE', undefined, 'Folder deleted')
      setFolder(result.movedFiles ? '' : null)
    }}>
      <p className="wide">Delete <strong>{custom.name}</strong>? Any files in this folder will move to General Evidence.</p>
    </Editor>}
    {upload && <Editor title="Upload evidence" label="Upload files" onClose={() => setUpload(false)} onSave={async fields => {
      await save('/buildings/' + building.id + '/records/evidence', 'POST', fields, 'Evidence uploaded')
      setFolder(fields.get('level'))
    }}>
      <SelectField name="level" label="Evidence folder" options={options} record={{ level: destination }}/>
      <TextField name="title" label="Evidence title" wide required={false}/>
      <FileInput required/>
    </Editor>}
    {moving && <Editor title="Move evidence" label="Move file" onClose={() => setMoving(null)} onSave={async fields => {
      const level = fields.get('level')
      await save('/evidence/' + moving.id + '/folder', 'PUT', { level }, 'Evidence moved')
      setFolder(level)
    }}>
      <div className="wide">{moving.title}</div>
      <SelectField name="level" label="Destination folder" options={options} record={{ level: destination }}/>
    </Editor>}
  </>
}

const info = {
  permits: ['Construction Permits','Record construction authorization and permit status.','Edit permit'],
  plans: ['Approved Plans','Maintain plan revisions and approved drawing files.','Add plan revision'],
  progress: ['Construction Progress','Track reported work and inspection verification.','Log progress'],
  inspections: ['Floor-wise Inspections','Record site visits and submit completed reports for RAJUK administrator review.','New inspection'],
  compliance: ['Compliance & Violations','Verify potential deviations and track corrective action.','Open case']
}

const approvalStatuses = ['Draft', 'Submitted', 'Changes requested', 'Approved']
const approvalStatus = visit => visit.approval?.status || 'Draft'
const editableInspection = visit => ['Draft', 'Changes requested'].includes(approvalStatus(visit))
export const approvedInspection = visit => visit?.approval?.status === 'Approved'

function surveyName(survey) {
  if (survey.mediaType === 'height') return survey.method + ' height measurement'
  if (survey.mediaType === 'video') return 'Drone video comparison'
  return survey.type === 'drone' ? 'Drone survey' : 'Remote sensing review'
}

export function InspectionSurveyEvidence({ visit, analyses, evidence, report = false }) {
  const surveys = analyses.filter(survey => visit.surveyIds?.includes(survey.id))
  if (!surveys.length) return null
  return <div className="inspection-surveys">
    <h4>Linked survey evidence</h4>
    {surveys.map(survey => {
      const files = evidence.filter(file => file.parentType === 'analyses' && file.parentId === survey.id)
      const module = survey.type === 'drone' ? 'drone' : 'remote'
      const photos = report ? files.filter(file => file.kind === 'Photo') : []
      const links = files.filter(file => !photos.includes(file))
      return <section className="inspection-survey" key={survey.id}>
        <div className="record-detail-title">
          <strong>{surveyName(survey)} · {survey.source}</strong>
          <a className="building-link" href={'#' + module + '/' + survey.buildingId + '?review=' + encodeURIComponent(survey.id)}>Open survey review <ArrowUpRight size={13}/></a>
        </div>
        <small>{survey.baselineDate ? 'Baseline ' + dateLabel(survey.baselineDate) + ' · ' : ''}Capture {dateLabel(survey.captureDate)}</small>
        {survey.mediaType === 'height' ? <>
          <p>Calculated height: {survey.reportedHeight} m{survey.uncertainty != null ? ' (±' + survey.uncertainty + ' m)' : ''}</p>
          <p>Roof or top slab: {survey.topElevation} m · Ground: {survey.groundElevation} m</p>
          <p>{survey.referencePoint} · {survey.datum}</p>
        </> : survey.reportedHeight != null && <p>Height from survey report: {survey.reportedHeight} m</p>}
        {survey.activityFinding && <Badge>{survey.activityFinding}</Badge>}
        {survey.footprint && <p>Recorded area outside approval: {survey.footprint.outsideArea.toFixed(1)} m²</p>}
        {survey.notes && <p className="survey-review-notes">{survey.notes}</p>}
        {photos.length > 0 && <EvidenceFiles files={photos}/>}
        {links.length > 0 && <EvidenceFiles files={links} compact/>}
      </section>
    })}
  </div>
}

export function InspectionFindings({ visit, files, detailsOnly = false, report = false }) {
  return <div className="visit-checklist">
    {Object.entries(visit.checklist).map(([item, outcome]) => {
      const note = visit.checklistNotes?.[item]
      const photos = files.filter(file => file.checklistItem === item)
      if (detailsOnly && !note && !photos.length) return null
      return <section key={item} className="visit-finding">
        <div><strong>{item}</strong><Badge>{outcome === 'N/A' ? 'Not applicable' : outcome}</Badge></div>
        {note && <p className="survey-review-notes">{note}</p>}
        {photos.length > 0 && <EvidenceFiles files={photos} compact={!report}/>}
      </section>
    })}
  </div>
}

export function generalInspectionEvidence(visit, files) {
  return files.filter(file => !Object.hasOwn(visit.checklist, file.checklistItem))
}

export function InspectionApprovalBadge({ visit }) {
  return <Badge>{approvalStatus(visit)}</Badge>
}

function RecordEditor({ module, dossier, record, stage, onClose, onInspectionSaved }) {
  const { config, user } = useApp()
  const { save } = useMutation()
  const { building } = dossier
  const table = module === 'compliance' ? 'cases' : module
  const values = { date: today(), inspector: building.inspector, stage, ...record }
  const [outcome, setOutcome] = useState(values.status || 'Pending')
  const stageOptions = [...new Set([...(values.stage ? [values.stage] : []), ...stages(building.approvedFloors), completionStage])]
  const [inspectionStage, setInspectionStage] = useState(stageOptions[0])
  const legacy = record && record.stage === inspectionStage && !record.checklistVersion &&
    Object.values(record.checklist).some(value => value !== 'Not assessed')
  const checklistItems = legacy ? legacyChecklist : checklistForStage(inspectionStage)
  const [reinspection, setReinspection] = useState(values.reinspection || 'Not scheduled')
  const inspectorAccounts = config.inspectorAccounts || []
  const matchingInspectors = inspectorAccounts.filter(account => account.name === values.inspector)
  const assignedId = values.inspectorId || (matchingInspectors.length === 1 ? matchingInspectors[0].id : '')
  return <Editor title={record ? 'Edit ' + (module === 'compliance' ? 'compliance case' : module === 'progress' ? 'progress update' : module === 'inspections' ? 'inspection' : module === 'plans' ? 'plan' : 'permit') : info[module][2]} onClose={onClose} onSave={async fields => {
    const body = Object.fromEntries(fields)
    const attachments = fields.getAll('files').filter(file => file.size > 0).map(file => ({ file, item: null }))
    delete body.files
    if (module === 'inspections') {
      body.checklist = Object.fromEntries(checklistItems.map((item,i) => [item, fields.get('check' + i)]))
      body.checklistNotes = Object.fromEntries(checklistItems.map((item,i) => [item, fields.get('check-note-' + i)]))
      if (!legacy) body.checklistVersion = checklistVersion
      checklistItems.forEach((item, index) => {
        const name = 'check-photos-' + index
        for (const file of fields.getAll(name).filter(file => file.size > 0)) attachments.push({ file, item })
        delete body[name]
        delete body['check' + index]
        delete body['check-note-' + index]
      })
      if (attachments.length > 6) throw new Error('Attach up to 6 files per save, including checklist photos.')
      if (attachments.some(({ item }) => item)) body.checklistPhotoItems = attachments.map(({ item }) => item)
      body.surveyIds = fields.getAll('surveyIds')
    }
    const path = record ? '/records/' + table + '/' + record.id : '/buildings/' + building.id + '/records/' + table
    let payload = body
    if (attachments.length) {
      const form = new FormData()
      form.append('record', JSON.stringify(body))
      if (body.title) form.append('title', body.title)
      attachments.forEach(({ file }) => form.append('files', file))
      payload = form
    }
    const saved = await save(path, record ? 'PUT' : 'POST', payload)
    if (module === 'inspections') onInspectionSaved(saved)
  }}>
    {module === 'inspections' && <>
      <SelectField name="stage" label="Construction stage" value={inspectionStage} defaultValue={undefined}
        onChange={event => setInspectionStage(event.target.value)} options={stageOptions}/>
      <SelectField name="status" label="Inspection outcome" options={config.inspectionStatuses} value={outcome} onChange={event => setOutcome(event.target.value)} defaultValue={undefined}/>
      {user?.role === 'Administrator'
        ? <SelectField name="inspectorId" label="Assigned inspector" record={{ inspectorId: assignedId }} required options={[
          ['', 'Select an inspector'], ...inspectorAccounts.map(account => [account.id, account.name + ' · ' + account.email])
        ]}/>
        : <TextField name="inspector" label="Inspector" record={{ inspector: user?.name || values.inspector }} readOnly/>}
      <TextField name="date" label="Inspection date" record={values} type="date"/>
      <fieldset className="wide stage-checklist" key={inspectionStage}>
        <legend>{inspectionStage} checklist</legend>
        <small>Up to 6 attachments per save, including checklist photos and general attachments.</small>
        {checklistItems.map((item, index) => <ChecklistItemEditor key={item} item={item} index={index} outcome={outcome} legacy={legacy}
          value={record?.checklist?.[item]} note={record?.checklistNotes?.[item]}
          photos={dossier.evidence.filter(file => file.parentType === 'inspections' && file.parentId === record?.id && file.checklistItem === item)}/>)}
      </fieldset>
      <NotesField name="observations" label="Inspector observations" record={values}/>
      <fieldset className="wide survey-evidence-options">
        <legend>Link existing survey evidence</legend>
        {dossier.analyses.some(item => item.simulated === false)
          ? dossier.analyses.filter(item => item.simulated === false).map(survey => <label key={survey.id}>
            <input type="checkbox" name="surveyIds" value={survey.id} defaultChecked={values.surveyIds?.includes(survey.id)}/>
            <span>{surveyName(survey)} · {survey.source}<small>{dateLabel(survey.captureDate)}</small></span>
          </label>)
          : <small>Saved remote sensing and drone reviews for this building will appear here.</small>}
      </fieldset>
      <FileInput label="General photos and videos" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime"/>
    </>}
    {module === 'compliance' && <>
      <SelectField name="category" label="Violation category" record={values} options={config.categories}/>
      <SelectField name="status" label="Case status" record={values} options={record ? config.caseTransitions[record.status] : ['Potential deviation']}/>
      <SelectField name="inspection" label="Inspection status" record={values} options={config.reviewStatuses}/>
      <SelectField name="reinspection" label="Reinspection status" options={config.reinspectionStatuses} value={reinspection} onChange={event => setReinspection(event.target.value)} defaultValue={undefined}/>
      <TextField name="owner" label="Case owner" record={{owner:building.inspector, ...values}}/>
      <TextField name="dueDate" label="Corrective action due date" record={values} type="date" required={false}/>
      <SelectField name="verificationId" label="Field verification visit" record={values} options={visitOptions(dossier.inspections.filter(item => approvedInspection(item) || item.id === values.verificationId))}/>
      <SelectField name="reinspectionId" label="Follow-up visit" record={values} options={visitOptions(dossier.inspections.filter(item => reinspection !== 'Completed' || approvedInspection(item) || item.id === values.reinspectionId))}/>
      <div className="wide notice">Choose an administrator-approved visit for field verification or completed follow-up. Confirmation requires a recorded concern. Resolution requires a separate approved visit with a passed outcome. <a className="building-link" href={'#inspections/' + building.id} onClick={onClose}>Open inspections</a></div>
      <NotesField name="evidence" label="Supporting evidence and references" record={values} required/>
      <NotesField name="action" label="Corrective action" record={values}/>
    </>}
    {module === 'permits' && <><TextField name="number" label="Permit number" record={{ number: building.permitNumber, ...values }}/><TextField name="date" label="Permit date" record={values} type="date"/><SelectField name="status" label="Permit status" record={values} options={config.permitStatuses}/><NotesField record={values}/></>}
    {module === 'plans' && <><TextField name="title" label="Plan title" record={values}/><TextField name="revision" label="Revision" record={values}/><TextField name="date" label="Approval date" record={values} type="date"/><NotesField record={values}/>{!record && <FileInput label="Approved drawings" accept="application/pdf,image/jpeg,image/png,image/webp"/>}</>}
    {module === 'progress' && <><TextField name="date" label="Update date" record={values} type="date"/><TextField name="percent" label="Progress (%)" record={values} type="number" min="0" max="100" step="any"/><NotesField record={values}/></>}
  </Editor>
}

function ChecklistItemEditor({ item, index, outcome, legacy, value, note, photos }) {
  const [result, setResult] = useState(value || '')
  const pending = outcome === 'Pending'
  const choices = [pending ? ['Not assessed', 'Not assessed'] : ['', 'Select outcome'], 'Pass', 'Concern', ['N/A', 'Not applicable']]
  const reasonRequired = !legacy && ['Concern','N/A'].includes(result)
  return <div className="stage-check">
    <SelectField name={'check' + index} label={item} options={choices}
      value={['', 'Not assessed'].includes(result) ? (pending ? 'Not assessed' : '') : result}
      defaultValue={undefined} onChange={event => setResult(event.target.value)} required/>
    <TextField name={'check-note-' + index} label={item + (reasonRequired ? ' — reason' : ' — note (optional)')}
      record={{ ['check-note-' + index]: note }} required={reasonRequired} maxLength={1000}/>
    <Field label={item + ' — attach photos'} wide>
      <input type="file" name={'check-photos-' + index} accept="image/jpeg,image/png,image/webp" multiple/>
    </Field>
    {photos.length > 0 && <EvidenceFiles files={photos} compact/>}
  </div>
}

const visitOptions = visits => [['', 'Select a visit'], ...visits.map(visit => [
  visit.id, [dateLabel(visit.date), visit.stage, visit.status, approvalStatus(visit)].join(' · ')
])]

function VisitLink({ visit }) {
  if (!visit) return null
  return <a className="building-link" href={'#inspections/' + visit.buildingId + '/' + visit.id}>{dateLabel(visit.date)} <ArrowUpRight size={13}/></a>
}

function VisitApproval({ visit }) {
  const { user } = useApp()
  const { save } = useMutation()
  const [action, setAction] = useState(null)
  const status = approvalStatus(visit)
  const canSubmit = user?.role === 'Inspector' && visit.assignedToMe && editableInspection(visit) && visit.status !== 'Pending'
  const canReview = user?.role === 'Administrator' && status === 'Submitted' && visit.approval.submittedById !== user.id
  const events = user?.role === 'Administrator' || (user?.role === 'Inspector' && visit.assignedToMe)
    ? visit.approval?.events || [] : []

  return <div className="inspection-approval">
    <div className="inspection-approval-head">
      <div><h4>RAJUK review</h4><InspectionApprovalBadge visit={visit}/></div>
      {canSubmit && <button type="button" className="button primary small" onClick={() => setAction({ name: 'Submit for approval' })}>
        <ClipboardCheck size={15}/> {status === 'Changes requested' ? 'Resubmit for approval' : 'Submit for approval'}
      </button>}
      {canReview && <div className="filters">
        <button type="button" className="button small" onClick={() => setAction({ name: 'Request changes', decision: 'Changes requested', submissionId: visit.approval.submissionId })}>Request changes</button>
        <button type="button" className="button primary small" onClick={() => setAction({ name: 'Approve inspection', decision: 'Approved', submissionId: visit.approval.submissionId })}><Check size={15}/> Approve inspection</button>
      </div>}
    </div>
    {events.length > 0 && <ol className="inspection-approval-history" aria-label="Approval history">{[...events].reverse().map((event, index) => <li key={index}>
      <div><strong>{event.status}</strong><small>{event.actor} · {dateLabel(event.date)}</small></div>
      {event.note && <p>{event.note}</p>}
    </li>)}</ol>}
    {action && <Editor title={action.name} label={action.name} onClose={() => setAction(null)} onSave={fields => {
      const path = '/records/inspections/' + visit.id
      return action.decision
        ? save(path + '/review', 'POST', { decision: action.decision, submissionId: action.submissionId, note: fields.get('note') }, action.decision === 'Approved' ? 'Inspection approved' : 'Inspection returned to the assigned inspector')
        : save(path + '/submit', 'POST', {}, 'Inspection submitted for approval')
    }}>
      {action.decision
        ? <NotesField name="note" label={action.decision === 'Changes requested' ? 'Changes required' : 'Review note (optional)'} required={action.decision === 'Changes requested'}/>
        : <p className="wide notice">Your visit report and attachments will be available to the RAJUK administrator for review. You can edit the submitted visit if the administrator returns it.</p>}
    </Editor>}
  </div>
}

function InspectionReview({ visit, dossier, files }) {
  const { building, plans, analyses, evidence } = dossier
  const submissions = visit.approval?.submissions || []
  const submitted = submissions.find(item => item.submissionId === visit.approval.submissionId)
  const reviewingEdits = visit.approval?.status === 'Changes requested'
  const current = reviewingEdits ? visit : submitted || visit
  const earlier = submissions.filter(item => item !== submitted || reviewingEdits).reverse()
  const [comparisonId, setComparisonId] = useState('')
  const previous = earlier.find(item => item.submissionId === comparisonId) || earlier[0]
  const plan = submitted ? submitted.plan : [...plans].filter(item => item.date <= visit.date).sort((a, b) => b.date.localeCompare(a.date))[0]
  const planFiles = plan?.fileIds ? evidence.filter(file => plan.fileIds.includes(file.id)) : evidence.filter(file => file.parentType === 'plans' && file.parentId === plan?.id)
  const evidenceFor = ids => evidence.filter(file => ids.includes(file.id))
  const currentFiles = current.fileIds ? evidenceFor(current.fileIds) : files
  const previousFiles = previous ? evidenceFor(previous.fileIds) : []
  const currentGeneral = generalInspectionEvidence(current, currentFiles)
  const previousGeneral = previous ? generalInspectionEvidence(previous, previousFiles) : []
  const fields = [
    ['Stage', previous?.stage, current.stage],
    ['Visit date', dateLabel(previous?.visitDate), dateLabel(current.visitDate || visit.date)],
    ['Outcome', previous?.status, current.status],
    ['Observations', previous?.observations, current.observations],
    ...Object.keys({ ...previous?.checklist, ...current.checklist }).flatMap(key => [
      [key, previous?.checklist?.[key], current.checklist?.[key]],
      [key + ' · Note', previous?.checklistNotes?.[key], current.checklistNotes?.[key]]
    ])
  ]
  const previousNote = (visit.approval?.events || []).find(event => event.status === 'Changes requested' && event.submissionId === previous?.submissionId)?.note
  return <>
    <div className="review-comparison">
      <section className="review-panel" aria-label="Approved plan">
        <h4>Approved plan</h4>
        <p>{submitted ? 'Approval details at submission' : 'Approval details from the building record'}</p>
        <dl className="details">
          <div><dt>Approved height</dt><dd>{format(submitted?.approvedHeight ?? building.approvedHeight, 3)} m</dd></div>
          <div><dt>Approved floors</dt><dd>{submitted?.approvedFloors ?? building.approvedFloors}</dd></div>
          <div><dt>Drawing revision</dt><dd>{plan ? plan.title + ' · ' + plan.revision + ' · ' + dateLabel(plan.date) : 'No plan revision recorded by the visit date'}</dd></div>
        </dl>
        {planFiles.length > 0 && <EvidenceFiles files={planFiles} compact/>}
        <a className="building-link" href={'#deviation/' + building.id}>View site footprints <ArrowUpRight size={13}/></a>
      </section>
      <section className="review-panel" aria-label="Inspector findings">
        <h4>Inspector findings</h4>
        <p className="survey-review-notes">{current.observations || 'No observations recorded.'}</p>
        <InspectionFindings visit={current} files={currentFiles}/>
        {(!currentFiles.length || currentGeneral.length > 0) && <EvidenceFiles files={currentGeneral} compact/>}
        <InspectionSurveyEvidence visit={current} analyses={analyses} evidence={evidence}/>
      </section>
    </div>
    {previous && <Card className="section-gap" title={reviewingEdits ? 'Compare draft with returned submission' : 'Compare with earlier submission'}
      action={<Select aria-label="Earlier submission" value={previous.submissionId} onChange={event => setComparisonId(event.target.value)}
        options={earlier.map(item => [item.submissionId, dateLabel(item.date) + ' · Version ' + (submissions.indexOf(item) + 1)])}/>}>
      {previousNote && <div className="pad"><strong>Requested correction</strong><p className="survey-review-notes">{previousNote}</p></div>}
      <Table rows={fields.filter(([, before, after]) => (before || '') !== (after || ''))} empty="No changes to the visit details or checklist." columns={[
        ['Field', ([label]) => label], ['Earlier', ([, before]) => before || '—'], [reviewingEdits ? 'Draft' : 'Current', ([,, after]) => after || '—']
      ]}/>
      <div className="pad review-comparison">
        <section><h4>Earlier evidence</h4><InspectionFindings visit={previous} files={previousFiles} detailsOnly/>{(!previousFiles.length || previousGeneral.length > 0) && <EvidenceFiles files={previousGeneral} compact/>}<InspectionSurveyEvidence visit={previous} analyses={analyses} evidence={evidence}/></section>
        <section><h4>{reviewingEdits ? 'Draft evidence' : 'Current evidence'}</h4><InspectionFindings visit={current} files={currentFiles} detailsOnly/>{(!currentFiles.length || currentGeneral.length > 0) && <EvidenceFiles files={currentGeneral} compact/>}<InspectionSurveyEvidence visit={current} analyses={analyses} evidence={evidence}/></section>
      </div>
    </Card>}
  </>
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
  const { user, version } = useApp()
  const { requireWrite } = useMutation()
  const [editor, setEditor] = useState(null)
  const [detail, setDetail] = useState(recordId || null)
  const [stageFilter, setStageFilter] = useState('')
  const visitPanel = useRef(null)
  const { building, evidence, audit } = dossier
  const { id } = building
  const table = module === 'compliance' ? 'cases' : module
  const items = dossier[table]
  if (module === 'evidence') return <EvidenceLibrary dossier={dossier}/>
  const [title, description, action] = info[module]
  const edit = (record = null, stage = '') => requireWrite(() => setEditor({ record, stage }))
  const files = record => evidence.filter(item => item.parentType === table && item.parentId === record.id)
  const rowAction = record => <button className="icon-button" aria-label="Edit record" onClick={() => edit(record)}><Pencil size={16}/></button>
  const canEditVisit = visit => editableInspection(visit) && (user?.role === 'Administrator' || (user?.role === 'Inspector' && visit.assignedToMe))
  const allStages = stages(building.approvedFloors)
  const recent = [...items].sort((a,b) => (b.date || '').localeCompare(a.date || ''))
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
    <ScopedHeading title={title} detail={description} id={id} module={module} action={<>
      {module === 'inspections' && user?.role === 'Administrator' && <a className="button" href="#inspection-approvals"><ShieldCheck size={16}/> Approval queue</a>}
      <button className="button primary" onClick={() => edit(module === 'permits' ? items[0] : null)}><Plus size={17}/> {action}</button>
    </>}/>
    <div className="record-context"><BuildingLink buildingId={id}>{building.name}</BuildingLink><span>{building.location} · {building.permitNumber}</span><Badge>{building.compliance}</Badge></div>
    {module === 'inspections' ? <div className={'inspection-grid ' + (recordId ? 'inspection-deep-link' : '')}>
      <FloorDiagram stages={allStages} visits={recent} selected={stageFilter} onSelect={selectFloor}/>
      <div className="visit-panel" ref={visitPanel}><Card title="Inspection Records" detail={stageFilter || 'All construction stages'} action={stageFilter && <div className="filters"><button className="button small" onClick={() => selectFloor(stageFilter)}>All levels</button><button className="button primary small" onClick={() => edit(null, stageFilter)}>Inspect this stage</button></div>}>
        {selectedVisit && <div className="record-detail visit-highlight" key={version}>
          <div className="record-detail-title"><div><h3>{selectedVisit.stage} · {dateLabel(selectedVisit.date)}</h3><Badge>{selectedVisit.status}</Badge></div>{canEditVisit(selectedVisit) && <button className="button small primary" onClick={() => edit(selectedVisit)}>{selectedVisit.status === 'Pending' ? 'Record visit result' : 'Edit visit'}</button>}</div>
          <InspectionReview key={selectedVisit.id} visit={selectedVisit} dossier={dossier} files={files(selectedVisit)}/>
          <VisitApproval key={selectedVisit.id} visit={selectedVisit}/>
        </div>}
        <Table rows={recent.filter(r => !stageFilter || stageFilter === r.stage)} empty={stageFilter ? 'No visits recorded for this level.' : 'No visits recorded.'} columns={[[ 'Stage', r => <button className="text-button" onClick={() => selectVisit(r.id)}>{r.stage}</button> ],[ 'Date', r => dateLabel(r.date) ],[ 'Inspector', r => r.inspector ],[ 'Outcome', r => <Badge>{r.status}</Badge> ],[ 'Approval', r => <InspectionApprovalBadge visit={r}/> ],[ 'Files', r => files(r).length ],[ 'Edit', r => canEditVisit(r) ? rowAction(r) : null ]]}/>
      </Card></div>
    </div> : <>
      {module === 'progress' && <ProgressOverview dossier={dossier} latest={recent[0]}/>}
      {module === 'plans' && <Card title="Approved Footprint" className="bottom-gap"><div className="pad"><div className="filters"><a className="button" href={'#deviation/' + id}>View approved geometry <ArrowUpRight size={15}/></a><a className="button" download={id + '-approved-plan.geojson'} href={'data:application/geo+json,' + encodeURIComponent(JSON.stringify({ type: 'FeatureCollection', features: [{ ...building.geometry.plot, properties: { layer: 'Plot boundary', buildingId: id } }, { ...building.geometry.approved, properties: { layer: 'Approved footprint', buildingId: id } }] }))}><Download size={15}/> Download site plan</a></div></div></Card>}
      <Card title={module === 'compliance' ? 'Case Register' : module === 'progress' ? 'Manual progress history' : title}>
        {module === 'compliance' && <div className="notice">Potential deviations require field verification. Confirmed violations and corrective actions are demonstration records.</div>}
        {module === 'compliance' ? <CaseCards cases={recent} dossier={dossier} edit={edit}/> : <Table rows={recent} columns={{
          permits: [[ 'Permit number', r => r.number ],[ 'Date', r => dateLabel(r.date) ],[ 'Status', r => <Badge>{r.status}</Badge> ],[ 'Notes', r => r.notes || '—' ],[ 'Edit', rowAction ]],
          plans: [[ 'Plan', r => r.title ],[ 'Revision', r => r.revision ],[ 'Date', r => dateLabel(r.date) ],[ 'Notes', r => r.notes || '—' ],[ 'Approved drawings', r => files(r).length ? <EvidenceFiles files={files(r)} compact/> : '—' ],[ 'Edit', rowAction ]],
          progress: [[ 'Date', r => dateLabel(r.date) ],[ 'Progress', r => r.percent + '%' ],[ 'Notes', r => r.notes || '—' ],[ 'Edit', rowAction ]],
        }[module]}/>}
      </Card>
      {module === 'compliance' && <Card title="Compliance History" className="section-gap"><Table rows={audit.filter(item => /cases/i.test(item.action) || (item.action === 'Building updated' && item.details))} columns={[[ 'Date', r => dateLabel(r.date) ],[ 'Event', r => r.action ],[ 'User', r => r.actor ],[ 'Details', r => r.details || '—' ]]}/></Card>}
    </>}
    {editor && <RecordEditor module={module} dossier={dossier} record={editor.record} stage={editor.stage} onClose={() => setEditor(null)} onInspectionSaved={visit => {
      if (stageFilter && stageFilter !== visit.stage) setStageFilter('')
      selectVisit(visit.id)
    }}/>}
  </>
}

function ProgressOverview({ dossier, latest }) {
  const { building, inspectionProgress } = dossier
  const { verified, total, stages: required } = inspectionProgress
  return <div className="progress-overview bottom-gap">
    <Card title="Reported construction progress" detail="Work completed, as estimated by the inspector.">
      <div className="pad">
        {latest ? <>
          <strong className="large-number">{latest.percent}%</strong>
          <progress className="construction-progress-meter" aria-label="Reported construction progress" value={latest.percent} max={100}/>
          <p>Reported {dateLabel(latest.date)}</p>
          {latest.notes && <p className="survey-review-notes">{latest.notes}</p>}
        </> : <p>No manual progress updates yet.</p>}
        <p>{building.actualFloors} of {building.approvedFloors} approved floors recorded · {building.construction}</p>
      </div>
    </Card>
    <Card title="Verified inspection progress" detail="Each required stage counts once after a passed inspection is approved."
      action={<a className="button small" href={'#inspections/' + building.id}>Open inspections</a>}>
      <div className="pad">
        <strong className="large-number">{verified} of {total} stages verified</strong>
        <progress className="construction-progress-meter" aria-label="Verified inspection stages" value={verified} max={total}/>
      </div>
      <Table rows={required.map(item => ({ ...item, id: item.stage }))} columns={[
        ['Required stage', item => item.stage],
        ['Verification', item => <Badge>{item.visitId ? 'Verified' : 'Awaiting verification'}</Badge>],
        ['Passed visit', item => item.visitId
          ? <a className="building-link" href={'#inspections/' + building.id + '/' + item.visitId}>{dateLabel(item.visitDate)} <ArrowUpRight size={13}/></a>
          : '—']
      ]}/>
    </Card>
  </div>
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
  const { buildings, config, user, version } = useApp()
  const [inspector, setInspector] = useState('')
  const [approval, setApproval] = useState('')
  const [view, setView] = useState(() => new URLSearchParams(query).get('view') || 'scheduled')
  const { data, error } = useLoad('/records/inspections', version)
  const todayDate = today()
  const overdue = item => item.status === 'Pending' && item.date < todayDate
  const records = (data || []).filter(item => {
    if (inspector === 'mine' ? !item.assignedToMe : inspector && item.inspector !== inspector) return false
    if (approval && approvalStatus(item) !== approval) return false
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
      <Select aria-label="Assigned inspector" value={inspector} onChange={event => setInspector(event.target.value)} options={[[ '', 'All inspectors' ], ...(user?.role === 'Inspector' ? [['mine','My visits']] : []), ...inspectors]}/>
      <Select aria-label="Review status" value={approval} onChange={event => { setApproval(event.target.value); if (event.target.value) setView('all') }} options={[[ '', 'All review statuses' ], ...approvalStatuses]}/>
    </div>}>
      {data ? <Table rows={records} columns={[
        ['Building', item => <BuildingLink buildingId={item.buildingId}>{buildings.find(building => building.id === item.buildingId)?.name}</BuildingLink>],
        ['Stage', item => item.stage], ['Visit date', item => dateLabel(item.date)], ['Inspector', item => item.inspector],
        ['Status', item => <Badge>{overdue(item) ? 'Overdue' : item.status === 'Pending' ? 'Scheduled' : item.status}</Badge>],
        ['Approval', item => <InspectionApprovalBadge visit={item}/>],
        ['Record', item => <a className="building-link" href={'#inspections/' + item.buildingId + '/' + item.id}>Open visit <ArrowUpRight size={13}/></a>]
      ]}/> : <Loading error={error}/>}
    </Card>
  </>
}

export function InspectionApprovals() {
  const { buildings, user, version, requireWrite, reload } = useApp()
  const admin = user?.role === 'Administrator'
  const { data, error } = useLoad(admin ? '/inspection-approvals' : null, version)
  const [status, setStatus] = useState('Submitted')
  const records = (data || []).filter(visit => approvalStatus(visit) === status)
    .sort((a, b) => a.approval.events.at(-1).date.localeCompare(b.approval.events.at(-1).date))
  return <>
    <PageHeading title="Inspection Approvals" detail="Review submitted visits, check their evidence, and approve the report or return it to the inspector."
      action={admin && <button type="button" className="button" onClick={reload}>Refresh approvals</button>}/>
    {!admin ? <div className="notice">Sign in as a RAJUK administrator to review submissions. {!user && <button className="button small" type="button" onClick={() => requireWrite(() => {}, true)}>Sign in</button>}</div> : <>
      {data && <StatusFilters label="Filter approval queue" current={status} onSelect={setStatus} options={[
        { value: 'Submitted', label: 'Awaiting review', icon: ClipboardCheck, tone: 'blue' },
        { value: 'Changes requested', label: 'Returned', icon: Pencil, tone: 'amber' },
        { value: 'Approved', label: 'Approved', icon: ShieldCheck }
      ].map(option => ({ ...option, count: data.filter(visit => approvalStatus(visit) === option.value).length }))}/>}
      <Card title={status === 'Submitted' ? 'Awaiting review' : status} detail={data ? records.length + ' visits' : undefined}>
        {data ? <Table rows={records} empty="No inspections in this queue." columns={[
          ['Building', visit => <BuildingLink buildingId={visit.buildingId}>{buildings.find(building => building.id === visit.buildingId)?.name}</BuildingLink>],
          ['Stage', visit => visit.stage], ['Inspector', visit => visit.inspector], ['Visit date', visit => dateLabel(visit.date)],
          ['Outcome', visit => <Badge>{visit.status}</Badge>],
          [status === 'Submitted' ? 'Submitted on' : 'Reviewed on', visit => dateLabel(visit.approval.events.at(-1).date)],
          ['Visit', visit => <a className="building-link" href={'#inspections/' + visit.buildingId + '/' + visit.id}>{status === 'Submitted' ? 'Review visit' : 'Open visit'} <ArrowUpRight size={13}/></a>]
        ]}/> : <Loading error={error}/>}
      </Card>
    </>}
  </>
}

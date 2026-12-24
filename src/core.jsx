import { useEffect, useState, createContext, useContext } from 'react'
import { ArrowUpRight, Building2, ChevronDown, CircleAlert, FileText, LoaderCircle, X } from 'lucide-react'

export const AppContext = createContext()
export const useApp = () => useContext(AppContext)
export const today = () => new Date().toISOString().slice(0, 10)
export const format = (value, digits = 1) => value == null ? '—' : Number(value).toLocaleString('en', { maximumFractionDigits: digits })
export const dateLabel = value => value ? new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—'
export const stages = floors => ['Foundation & plinth', 'Ground floor', ...Array.from({ length: floors - 1 }, (_, i) => 'Floor ' + (i + 1))]
export const colors = { 'Compliant': '#079e74', 'Needs review': '#e6a329', 'Confirmed violation': '#e36964', 'Pending review': '#8496ab' }

export async function api(path, { method = 'GET', body } = {}) {
  const payload = body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body)
  const response = await fetch('/api' + path, { method, body: payload, headers: payload && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {} })
  const data = await response.json().catch(() => null)
  if (response.status === 401 && path !== '/login') window.dispatchEvent(new Event('sbcms-session-expired'))
  if (!response.ok || data === null && path !== '/session' && path.indexOf('/deviation') < 0) throw new Error(data?.error || 'Request failed. Check the local server.')
  return data
}

export function useLoad(path, version = 0) {
  const [result, set] = useState({ path: null })
  useEffect(() => {
    if (!path) return
    let current = true
    api(path).then(data => { if (current) set({ path, data }) }, error => { if (current) set({ path, error: error.message }) })
    return () => { current = false }
  }, [path, version])
  return { data: path === result.path ? result.data : undefined, error: path === result.path ? result.error : undefined }
}

export function PageHeading({ title, detail, action, eyebrow = 'MONITORING WORKSPACE' }) {
  return <div className="page-heading"><div><p className="eyebrow">{eyebrow}</p><h1>{title}</h1><p className="page-detail">{detail}</p></div>{action && <div className="heading-actions">{action}</div>}</div>
}

export function Card({ title, detail, action, className = '', children }) {
  return <section className={'card ' + className}>{title && <div className="card-head"><div><h2>{title}</h2>{detail && <p>{detail}</p>}</div>{action}</div>}{children}</section>
}

export function Badge({ children }) {
  const value = String(children || '')
  const tone = /violation|failed|concern/i.test(value) ? 'red' : /review|potential|scheduled|draft|pending|overdue|submitted|changes requested/i.test(value) ? 'amber' : /approved|compliant|passed|issued|completed|resolved|active|verified|cleared|pass$/i.test(value) && !/inactive/i.test(value) ? 'green' : 'neutral'
  return <span className={'badge ' + (value === 'Overdue' ? 'red' : value === 'Pending review' ? 'neutral' : tone)}><i />{value || '—'}</span>
}

export const roleLabel = role => role === 'Administrator' ? 'RAJUK Administrator' : role

export function Loading({ error }) {
  return <div className="empty">{error ? <CircleAlert size={19} /> : <LoaderCircle size={19} className="spin" />}{error || 'Loading records…'}</div>
}

export function Empty({ children }) {
  return <div className="empty"><FileText size={22}/>{children}</div>
}

export function Table({ columns, rows, empty = 'No matching records.' }) {
  if (!rows.length) return <Empty>{empty}</Empty>
  return <div className="table-wrap"><table><thead><tr>{columns.map(([label]) => <th key={label}>{label}</th>)}</tr></thead><tbody>{rows.map((row, i) => <tr key={row.id || i}>{columns.map(([label, value]) => <td key={label}>{value(row)}</td>)}</tr>)}</tbody></table></div>
}

export function Field({ label, children, wide }) {
  return <label className={'field ' + (wide ? 'wide' : '')}><span>{label}</span>{children}</label>
}
export function Select({ options, ...props }) {
  return <span className="select-wrap"><select {...props}>{options.map(option => {
    const [value, label] = Array.isArray(option) ? option : [option, option]
    return <option key={value} value={value}>{label}</option>
  })}</select><ChevronDown size={15}/></span>
}
export function BuildingSelect({ value, onChange }) {
  const { buildings } = useApp()
  return <label className="building-select"><Building2 size={17}/><Select aria-label="Select building" value={value} onChange={event => onChange(event.target.value)} options={buildings.map(b => [b.id, b.id + ' · ' + b.name])}/></label>
}

export function BuildingLink({ buildingId, children }) {
  return <a className="building-link" href={'#registry/' + buildingId}>{children || buildingId}<ArrowUpRight size={13}/></a>
}

export function Editor({ title, children, onClose, onSave, label = 'Save record' }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const handle = event => { if (event.key === 'Escape' && !busy) onClose() }
    document.addEventListener('keydown', handle)
    return () => document.removeEventListener('keydown', handle)
  }, [busy, onClose])
  return <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget && !busy) onClose() }}><section role="dialog" aria-modal="true" aria-label={title} className="modal"><div className="modal-head"><h2>{title}</h2><button type="button" className="icon-button" aria-label="Close dialog" disabled={busy} onClick={onClose}><X size={19}/></button></div><form onSubmit={async event => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try { await onSave(new FormData(event.currentTarget)); onClose() }
    catch (failure) { setError(failure.message) }
    finally { setBusy(false) }
  }}><div className="form-grid">{children}</div>{error && <p role="alert" className="error">{error}</p>}<div className="modal-actions"><button type="button" className="button" onClick={onClose} disabled={busy}>Cancel</button><button className="button primary" disabled={busy}>{busy ? 'Saving…' : label}</button></div></form></section></div>
}

export function TextField({ name, label, record, type = 'text', required = true, wide, ...props }) {
  return <Field label={label} wide={wide}><input name={name} type={type} required={required} defaultValue={record?.[name] ?? ''} {...props}/></Field>
}
export function SelectField({ name, label, record, options, ...props }) {
  return <Field label={label}><Select name={name} defaultValue={record?.[name] ?? options[0]} options={options} {...props}/></Field>
}
export function NotesField({ name = 'notes', label = 'Notes', record, required = false }) {
  return <Field label={label} wide><textarea name={name} rows={3} required={required} defaultValue={record?.[name] || ''}/></Field>
}

export function useMutation() {
  const { reload, notify, requireWrite } = useApp()
  return { requireWrite, async save(path, method, body, message = 'Record saved') {
    const result = await api(path, { method, body })
    reload()
    notify(message)
    return result
  } }
}

export function FileInput({ label = 'Attach files', accept = 'image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime,application/pdf', required }) {
  return <Field label={label} wide><input name="files" type="file" multiple accept={accept} required={required}/><small>Up to 6 files, 30 MB each.</small></Field>
}

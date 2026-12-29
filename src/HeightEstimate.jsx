import { useEffect, useState } from 'react'
import { api, Card, Field, format, Select, Table, today } from './core'
import { lookupMapping, shadowHeight } from './heightSources'
import { findArchiveScenes } from './sentinelArchive'

const metres = value => value == null ? '—' : format(value) + ' m'
const years = Array.from({ length: 8 }, (_, i) => 2023 - i)

export default function HeightEstimate({ building, onCalendar }) {
  const [year, setYear] = useState(2023)
  const [history, setHistory] = useState({})
  const [mapping, setMapping] = useState(null)
  const [scene, setScene] = useState('')
  const [length, setLength] = useState('')
  const [angle, setAngle] = useState('')
  const [storey, setStorey] = useState('3.2')
  const [attempt, setAttempt] = useState(0)
  const shadow = shadowHeight(length, angle)
  const approved = building.approvedHeight
  const selected = history[year]
  const busy = Object.values(history).some(item => item.pending)
  useEffect(() => {
    if (!attempt) return
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)])
    const from = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10)
    lookupMapping(building, signal).then(result => setMapping(result || { reason: 'No unique footprint at the site pin.' }))
      .catch(() => setMapping({ reason: 'Map unavailable.', failed: true }))
    findArchiveScenes(building, { from, to: today() }, signal).then(([latest]) =>
      setScene(latest ? latest.date + (latest.cloud == null ? '' : ' · ' + format(latest.cloud) + '% scene cloud') : 'No captures in the past 30 days.')
    ).catch(() => setScene('Catalog unavailable.'))
    return () => controller.abort()
  }, [attempt, building])

  async function measure() {
    if (!attempt || mapping?.failed || scene === 'Catalog unavailable.') {
      setMapping(null)
      setScene('')
      setAttempt(n => n + 1)
    }
    const update = item => setHistory(old => ({ ...old, [year]: item }))
    update({ pending: true })
    try {
      update(await api('/buildings/' + building.id + '/satellite-height?year=' + year))
    } catch (error) {
      update({ reason: error.message })
    }
  }

  const rows = years.filter(y => history[y]).map(y => {
    const result = history[y]
    return { source: 'Google · ' + y, height: result.height, note: result.pending ? 'Reading archive…' :
      result.reason || format(result.coverage * 100) + '% of footprint passed the signal filter' }
  })
  if (mapping) rows.push({ source: mapping.id ? <a className="building-link" href={'https://www.openstreetmap.org/way/' + mapping.id} target="_blank" rel="noreferrer">OpenStreetMap ↗</a> : 'OpenStreetMap',
    height: mapping.height ?? (mapping.levels && storey > 0 ? mapping.levels * storey : null),
    note: mapping.reason || (mapping.height ? 'Mapped height · date unknown' : mapping.levels ? mapping.levels + ' mapped levels × assumed floor height' : 'No mapped height or levels') })
  if (shadow != null) rows.push({ source: 'Shadow', height: shadow, note: length + ' m shadow · ' + angle + '° sun elevation' })

  return <Card title="Estimate building height" detail={'Approved height ' + metres(approved) + ' · Sampling the ' + (building.geometry.observed ? 'observed' : 'approved') + ' footprint'}>
    <div className="pad">
      <div className="filters">
        <Select aria-label="Open Buildings year" options={years} value={year} onChange={e => setYear(Number(e.target.value))}/>
        <button className="button primary" disabled={busy} onClick={measure}>{busy ? 'Checking archive…' : selected ? 'Check again' : 'Measure height'}</button>
        <button className="button" onClick={onCalendar}>Compare satellite images</button>
      </div>
      <p className="method">Choose additional years to compare estimates. The lookup shares site coordinates with OpenStreetMap Overpass and Earth Search.</p>
      <div className="notice">Historical estimates may reflect earlier buildings or adjacent roofs. Verify any excess by survey. These results do not change compliance or survey records.</div>
    </div>
    {rows.length > 0 && <Table rows={rows} columns={[
      ['Source', row => row.source], ['Height', row => metres(row.height)],
      ['Above / below approval', row => row.height == null ? '—' : (row.height > approved ? '+' : '') + metres(row.height - approved)],
      ['Approx. floors', row => row.height && storey > 0 ? Math.round(row.height / storey) : '—'],
      ['Basis', row => row.note]
    ]}/>}
    <div className="pad">
      {attempt > 0 && <p>Latest Sentinel-2 capture · {scene || 'Checking…'} · Visual context only</p>}
      <div className="filters height-inputs">
        {[[ 'Assumed floor height (m)', storey, setStorey ], ['Shadow length (m)', length, setLength], ['Sun elevation (°)', angle, setAngle]].map(([label, value, set]) =>
          <Field key={label} label={label}><input type="number" min="0" step="any" value={value} onChange={e => set(e.target.value)}/></Field>)}
      </div>
      <p className="method">For a shadow estimate, use a clear, measured shadow on level ground and the sun elevation at capture, between 0° and 90°. Sentinel-2 is too coarse for most individual roofs.</p>
      <p className="method"><a href="https://sites.research.google/gr/open-buildings/temporal/">Google Open Buildings 2.5D</a> (CC BY 4.0) · Median of positive heights with presence score ≥ 0.5 across at least half the footprint. © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> · Copernicus Sentinel-2 via Earth Search.</p>
    </div>
  </Card>
}

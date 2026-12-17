import { useState } from 'react'
import { Activity, ArrowRight, ArrowUpRight, Building2, CalendarDays, ClipboardCheck, Clock3, Construction, MapPin, ScanLine, ShieldAlert, ShieldCheck } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Badge, Card, colors, dateLabel, Loading, PageHeading, Select, today, useApp, useLoad } from './core'
import BuildingMap, { MapLegend } from './Map'
import { ActionGrid } from './VisualActions'

export default function Dashboard() {
  const { buildings, config, version } = useApp()
  const inspections = useLoad('/records/inspections', version)
  const cases = useLoad('/records/cases', version)
  const [period, setPeriod] = useState('6')
  if (!inspections.data || !cases.data) return <Loading error={inspections.error || cases.error}/>
  const pending = inspections.data.filter(item => item.status === 'Pending').length
  const overdueVisits = inspections.data.filter(item => item.status === 'Pending' && item.date < today()).length
  const overdueCases = cases.data.filter(item => !['Cleared','Resolved'].includes(item.status) && item.dueDate && item.dueDate < today()).length
  const total = buildings.length
  const compliant = buildings.filter(item => item.compliance === 'Compliant').length
  const rate = total ? Math.round(compliant / total * 100) : 0
  const stats = [
    ['Registered buildings', total, 'Across Dhaka', Building2, 'green', 'registry'],
    ['Under construction', buildings.filter(b => b.construction === 'Under construction').length, 'Active construction sites', Construction, 'blue', 'registry?construction=Under%20construction'],
    ['Completed inspections', inspections.data.length - pending, 'Inspection visits recorded', ClipboardCheck, 'green', 'inspections?view=completed'],
    ['Pending inspections', pending, (overdueVisits ? overdueVisits + ' overdue' : 'Awaiting a site visit'), Clock3, 'amber', 'inspections'],
    ['Potential deviations', cases.data.filter(c => c.status === 'Potential deviation').length, (overdueCases ? overdueCases + ' corrective deadlines overdue' : 'Require field verification'), ShieldAlert, 'red', 'compliance?status=Potential%20deviation'],
    ['Compliance rate', rate + '%', compliant + ' of ' + total + ' buildings', ShieldCheck, 'green', 'registry?status=Compliant']
  ]
  const distribution = Object.entries(colors).map(([name, color]) => ({ name, color, count: buildings.filter(b => b.compliance === name).length }))
  const activity = inspections.data.filter(item => item.status !== 'Pending').sort((a,b) => b.date.localeCompare(a.date)).slice(0, 5)
  const months = [...new Set(inspections.data.map(item => item.date.slice(0,7)))].sort().slice(-Number(period))
  const data = months.map(value => {
    const items = inspections.data.filter(item => item.date.startsWith(value))
    return { name: new Date(value + '-02').toLocaleDateString('en', { month: 'short', year: '2-digit', timeZone: 'UTC' }), Completed: items.filter(item => item.status !== 'Pending').length, Pending: items.filter(item => item.status === 'Pending').length }
  })
  return <>
    <PageHeading eyebrow="OPERATIONS OVERVIEW" title="Monitoring Dashboard" detail="Track construction, inspections and building compliance across Dhaka." action={<><span className="workspace-label"><CalendarDays size={16}/>{config.settings.workspace}</span><a className="button primary" href="#gis"><MapPin size={17}/> Open GIS Map</a></>}/>
    <section className="dashboard-launch" aria-labelledby="dashboard-launch-heading">
      <div className="launch-heading"><h2 id="dashboard-launch-heading">Start a task</h2><span><MapPin size={14}/> Dhaka building operations</span></div>
      <ActionGrid label="Common building monitoring tasks" actions={[
        { href:'#registry', icon:Building2, label:'Find a building', description:'Permits, plans and site records', tone:'green' },
        { href:'#inspections' + (overdueVisits ? '?view=overdue' : ''), icon:ClipboardCheck, label:'Review inspections', description:overdueVisits ? overdueVisits + ' overdue · ' + pending + ' scheduled' : pending + ' scheduled visits', tone:'blue' },
        { href:'#deviation', icon:ScanLine, label:'Compare footprints', description:'Approved plans and observed construction', tone:'violet' },
        { href:'#compliance', icon:ShieldCheck, label:'Review compliance', description:overdueCases ? overdueCases + ' overdue corrective deadlines' : 'Field findings and corrective actions', tone:'amber' }
      ]}/>
    </section>
    <div className="metrics">{stats.map(([label, value, detail, Icon, tone, link]) => <a className="card metric" key={label} href={'#' + link}><div className="metric-top"><span className={'metric-icon ' + tone}><Icon size={19}/></span><ArrowUpRight size={15} className="metric-arrow"/></div><div className="metric-label">{label}</div><strong>{value}</strong><div className="metric-detail">{detail}</div></a>)}</div>
    <div className="dashboard-grid">
      <Card title="Dhaka Building Monitor" detail="Registered sites by compliance status" action={<a className="button small" href="#gis">View map <ArrowRight size={15}/></a>}>
        <BuildingMap buildings={buildings} compact/><MapLegend/>
      </Card>
      <Card title="Compliance Overview" detail="Status of all registered buildings">
        <div className="donut"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={distribution} dataKey="count" nameKey="name" startAngle={90} endAngle={-270} innerRadius={55} outerRadius={75} paddingAngle={3} stroke="none">{distribution.map(item => <Cell key={item.name} fill={item.color}/>)}</Pie><Tooltip/></PieChart></ResponsiveContainer><div className="donut-label"><strong>{total}</strong><span>Total buildings</span></div></div>
        <div className="distribution">{distribution.map(item => <div key={item.name}><i style={{background:item.color}}/><span>{item.name}</span><b>{item.count}</b></div>)}</div>
      </Card>
      <Card title="Inspection Progress" detail="Completed and pending visits by inspection month" action={<Select aria-label="Inspection chart range" value={period} onChange={event => setPeriod(event.target.value)} options={[[6,'Last 6 recorded months'],[3,'Last 3 recorded months']]}/>}>
        <div className="chart-key"><span><i/> Completed</span><span><i/> Pending</span></div>
        <div className="trend"><ResponsiveContainer width="100%" height="100%"><BarChart data={data} margin={{ left: -20, right: 12, top: 10 }} barGap={5}><CartesianGrid strokeDasharray="4 4" vertical={false} stroke="#e3eae8"/><XAxis dataKey="name" tickLine={false} axisLine={false} tick={{fontSize:11,fill:'#637571'}}/><YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{fontSize:11,fill:'#637571'}}/><Tooltip/><Bar dataKey="Completed" fill="#159779" radius={[5,5,0,0]} maxBarSize={27}/><Bar dataKey="Pending" fill="#a9dacb" radius={[5,5,0,0]} maxBarSize={27}/></BarChart></ResponsiveContainer></div>
      </Card>
      <Card title="Recent Inspection Activity" detail="Latest visits in the inspection log" action={<a className="icon-button" href="#inspections" aria-label="Open inspections"><ArrowRight size={18}/></a>}>
        <div className="activity-list">{activity.map(item => <div className="activity-row" key={item.id}><span className="activity-icon"><Activity size={17}/></span><div><a className="building-link" href={'#inspections/' + item.buildingId + '/' + item.id}>{buildings.find(b => b.id === item.buildingId)?.name}<ArrowUpRight size={13}/></a><small>{item.stage} · {dateLabel(item.date)}</small></div><Badge>{item.status}</Badge></div>)}</div>
      </Card>
    </div>
  </>
}

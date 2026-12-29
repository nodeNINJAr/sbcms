import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Activity, Bell, Box, Building2, ChevronDown, ChevronRight, CircleAlert, ClipboardCheck, FileCheck2, Files, FileText, FolderOpen, History, Layers3, LayoutDashboard, LogIn, Map, Menu, Plug, Radar, ScanLine, Search, Settings as SettingsIcon, ShieldCheck, Sparkles, Users as UsersIcon, X } from 'lucide-react'
import { AppContext, Editor, Loading, TextField, api, roleLabel, useApp, useLoad } from './core'
import Dashboard from './Dashboard'
import { GIS, Registry } from './Buildings'
import Records, { ComplianceOverview, InspectionApprovals, InspectionQueue } from './Records'
import { AnalysisService, Deviation } from './Analysis'
import { Integrations, Reports, Settings, Users } from './Admin'
import { ExceptionQueue, ProjectTimeline } from './Monitoring'
import './style.css'

const Model = lazy(() => import('./Model'))

const groups = [
  ['WORKSPACE', [['dashboard','Dashboard',LayoutDashboard],['gis','GIS Monitoring',Map],['registry','Building Registry',Building2],['timeline','Project Timeline',History],['inspections','Inspections',ClipboardCheck],['exceptions','Exception Queue',CircleAlert]]],
  ['ANALYSIS', [['remote','Remote Sensing',Radar],['deviation','Deviation Analysis',ScanLine],['compliance','Compliance',ShieldCheck],['reports','Reports',FileText]]],
  ['BUILDING RECORDS', [['permits','Permits',FileCheck2],['plans','Approved Plans',Files],['progress','Construction Progress',Activity],['evidence','Evidence Library',FolderOpen]]],
  ['SIMULATION & 3D', [['drone','Drone Analysis',Layers3],['ai','AI Detection',Sparkles],['model','3D Visualization',Box]]],
  ['ADMINISTRATION', [['inspection-approvals','Inspection Approvals',ShieldCheck],['integrations','Integrations',Plug],['users','User Management',UsersIcon],['settings','Settings',SettingsIcon]]]
]
const paths = groups.flatMap(([, list]) => list)
const contextual = new Set(['gis','inspections','remote','deviation','compliance','reports','permits','plans','progress','evidence','drone','ai','model','integrations','timeline'])
const routes = Object.fromEntries(paths.map(([path,label]) => [path,label]))
const readRoute = () => {
  const [route, query] = (location.hash.slice(1) || 'dashboard').split('?')
  const [path, buildingId, recordId] = route.split('/')
  return [path, buildingId, recordId, query || '']
}

function Login({ onClose, onLogin }) {
  return <Editor title="Sign in to Smart Structure" onClose={onClose} label="Sign in" onSave={async fields => onLogin(await api('/login',{ method:'POST', body:Object.fromEntries(fields) }))}>
    <TextField name="email" label="Email" type="email" autoComplete="username" wide/>
    <TextField name="password" label="Password" type="password" autoComplete="current-password" wide/>
  </Editor>
}

function Body({ module, id, recordId, query }) {
  const { version, buildings } = useApp()
  const selected = id || buildings[0]?.id
  const scoped = contextual.has(module) && module !== 'gis' && (!['compliance','inspections'].includes(module) || Boolean(id))
  const record = useLoad(scoped && selected ? '/buildings/' + selected : null, version)
  if (module === 'dashboard') return <Dashboard/>
  if (module === 'registry') return <Registry id={id} query={query}/>
  if (module === 'gis') return <GIS id={id}/>
  if (module === 'compliance' && !id) return <ComplianceOverview query={query}/>
  if (module === 'inspections' && !id) return <InspectionQueue query={query}/>
  if (module === 'inspection-approvals') return <InspectionApprovals/>
  if (module === 'exceptions') return <ExceptionQueue/>
  if (module === 'users') return <Users/>
  if (module === 'settings') return <Settings/>
  if (!record.data) return <Loading error={record.error || (!selected ? 'Register a building first.' : null)}/>
  const dossier = record.data
  if (module === 'timeline') return <ProjectTimeline dossier={dossier}/>
  if (module === 'deviation') return <Deviation dossier={dossier}/>
  if (['remote','drone','ai'].includes(module)) return <AnalysisService key={module} module={module} dossier={dossier} query={query}/>
  if (module === 'model') return <Suspense fallback={<Loading/>}><Model dossier={dossier}/></Suspense>
  if (module === 'reports') return <Reports dossier={dossier}/>
  if (module === 'integrations') return <Integrations dossier={dossier}/>
  return <Records key={module + selected} module={module} dossier={dossier} recordId={recordId}/>
}

function App() {
  const [user,setUser] = useState(undefined)
  const [login,setLogin] = useState(false)
  const [sessionError,setSessionError] = useState('')
  useEffect(() => {
    let active = true
    api('/session').then(profile => { if (active) setUser(profile) }, error => {
      if (active) { setSessionError(error.message); setUser(null) }
    })
    const expire = () => setUser(null)
    window.addEventListener('sbcms-session-expired', expire)
    return () => {
      active = false
      window.removeEventListener('sbcms-session-expired', expire)
    }
  }, [])

  if (user === undefined) return <Loading/>
  if (user) return <Workspace key={user.id} user={user} onLogout={() => setUser(null)}/>
  return <main className="workspace-entry">
    <section className="card">
      <Building2 size={26}/>
      <h1>Smart Structure</h1>
      <p>Sign in to access the building inspection workspace.</p>
      {sessionError && <p className="error" role="alert">{sessionError}</p>}
      <button type="button" className="button primary" onClick={() => setLogin(true)}><LogIn size={16}/> Sign in</button>
    </section>
    {login && <Login onClose={() => setLogin(false)} onLogin={profile => { setSessionError(''); setUser(profile) }}/>}
  </main>
}

function Workspace({ user, onLogout }) {
  const [[path,id,recordId,query],setRoute] = useState(readRoute)
  const [version,setVersion] = useState(0)
  const [toast,setToast] = useState('')
  const [sidebar,setSidebar] = useState(false)
  const [search,setSearch] = useState('')
  const [profile,setProfile] = useState(false)
  const [alerts,setAlerts] = useState(false)
  const [buildingContext,setBuildingContext] = useState(id || '')
  const buildings = useLoad('/buildings',version)
  const config = useLoad('/config',version)
  const module = routes[path] ? path : 'dashboard'
  useEffect(() => {
    const handle = () => {
      const route = readRoute()
      setRoute(route)
      if (route[1]) setBuildingContext(route[1])
      setSidebar(false)
      setSearch('')
      setAlerts(false)
      setProfile(false)
      window.scrollTo(0,0)
    }
    window.addEventListener('hashchange',handle)
    return () => window.removeEventListener('hashchange',handle)
  },[])
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(''),3600)
    return () => clearTimeout(timer)
  },[toast])
  const reload = useCallback(() => setVersion(value => value + 1),[])
  const requireWrite = (callback, admin = false) => {
    if (user.role === 'Viewer' || (admin && user.role !== 'Administrator')) { setToast('Your account does not have permission for this action.'); return }
    callback()
  }
  const selectedId = contextual.has(module) && !['gis','compliance','inspections'].includes(module) ? (id || (buildings.data?.some(b => b.id === buildingContext) ? buildingContext : undefined)) : id
  const hrefFor = item => '#' + item + (contextual.has(item) && !['inspections','compliance'].includes(item) && buildingContext ? '/' + buildingContext : '')
  const matches = search.trim() ? (buildings.data || []).filter(b => [b.name,b.id,b.location,b.permitNumber].join(' ').toLowerCase().includes(search.trim().toLowerCase())).slice(0,6) : []
  const initials = user.name.split(' ').slice(0,2).map(word => word[0]).join('')
  return <AppContext.Provider value={{buildings:buildings.data || [],config:config.data,version,user,reload,notify:setToast,requireWrite}}>
    <div className="shell">
      {sidebar && <button className="sidebar-backdrop" aria-label="Close navigation" onClick={() => setSidebar(false)}/>}
      <aside className={'sidebar ' + (sidebar ? 'open' : '')}>
        <a className="brand" href="#dashboard"><span className="brand-mark"><Building2 size={24}/></span><div><strong>Smart Structure</strong><span>Building Monitoring &amp; Compliance</span></div></a>
        <nav aria-label="Main navigation">{groups.map(([label,list]) => <div className="nav-group" key={label}><p>{label}</p>{list.filter(([item]) => item !== 'inspection-approvals' || user?.role === 'Administrator').map(([item,title,Icon]) => <a key={item} href={hrefFor(item)} className={module === item ? 'active' : ''} aria-current={module === item ? 'page' : undefined}><Icon size={17}/><span>{title}</span>{module === item && <ChevronRight size={14}/>}</a>)}</div>)}</nav>
        <div className="sidebar-footer"><span className="srcl-mark">SRCL</span><div><strong>Developed by SRCL</strong><small>{config.data?.serviceMode ? 'Service workspace' : 'Demonstration workspace'}</small></div></div>
      </aside>
      <div className="workspace">
        <header className="topbar"><button className="icon-button mobile-menu" aria-label="Open navigation" onClick={() => setSidebar(true)}><Menu size={23}/></button><div className="breadcrumbs"><a href="#dashboard">Workspace</a><ChevronRight size={14}/><strong>{routes[module]}</strong></div>
        <div className="top-actions">
          <div className="global-search"><label className="search"><Search size={17}/><input aria-label="Search all buildings" value={search} onChange={e => { setSearch(e.target.value); setProfile(false); setAlerts(false) }} placeholder="Search buildings…" onKeyDown={e => { if(e.key === 'Escape') setSearch(''); if(e.key === 'Enter' && matches[0]) location.hash = 'registry/' + matches[0].id }}/></label>
          {search && <div className="dropdown search-results">{matches.length ? matches.map(b => <a href={'#registry/' + b.id} key={b.id}><strong>{b.name}</strong><small>{b.id} · {b.location}</small></a>) : <p>No matching buildings</p>}</div>}</div>
          <span className="prototype-tag"><i/> {config.data?.serviceMode ? 'SERVICE' : 'PROTOTYPE'}</span>
          <div className="top-popover"><button className="icon-button notification" aria-expanded={alerts} aria-label="Compliance notifications" onClick={() => { setAlerts(!alerts); setProfile(false); setSearch('') }}><Bell size={19}/></button>{alerts && <div className="dropdown profile-menu"><p>Compliance notifications</p><a href="#compliance"><ShieldCheck size={16}/> Review building cases</a></div>}</div>
          <div className="top-popover"><button className="account" onClick={() => { setProfile(!profile); setAlerts(false); setSearch('') }} aria-expanded={profile}><span className="avatar">{initials}</span><span className="account-label"><strong>{user.name}</strong><small>{roleLabel(user.role)}</small></span><ChevronDown size={15}/></button>
          {profile && <div className="dropdown profile-menu"><button onClick={async () => { try { await api('/logout',{method:'POST'});onLogout() } catch (error) { setToast(error.message) } }}>Sign out</button></div>}</div>
        </div></header>
        <main className="content" id="main-content">{buildings.data && config.data ? <Body key={module + ':' + (id || '') + ':' + (recordId || '') + ':' + query} query={query} module={module} id={selectedId} recordId={recordId}/> : <Loading error={buildings.error || config.error}/>}</main>
        <footer className="footer"><span>Sustainable Research &amp; Consultancy Limited (SRCL)</span><span>{config.data?.serviceMode ? 'Private service workspace' : 'Demonstration prototype · No official RAJUK affiliation'}</span></footer>
      </div>
    </div>
    {toast && <div className="toast" role="status">{toast}<button className="icon-button" aria-label="Dismiss message" onClick={() => setToast('')}><X size={17}/></button></div>}
  </AppContext.Provider>
}

function EmbedApp() {
  // Public read-only iframe view: no session/config/buildings/evidence requests.
  // The only data fetch is /api/public/map inside <GIS embed/>.
  const embedContext = { buildings: [], config: undefined, version: 0, user: null, reload: () => {}, notify: () => {}, requireWrite: () => {} }
  return <AppContext.Provider value={embedContext}>
    <div className="embed-shell">
      <header className="embed-topbar"><span className="embed-brand"><Building2 size={18}/> Smart Structure <small>Public Map</small></span><span>Demonstration prototype · No official RAJUK affiliation</span></header>
      <main className="embed-content"><GIS embed/></main>
    </div>
  </AppContext.Provider>
}

function Root() {
  const [embed, setEmbed] = useState(() => readRoute()[0] === 'embed')
  useEffect(() => {
    const onHash = () => setEmbed(readRoute()[0] === 'embed')
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  return embed ? <EmbedApp/> : <App/>
}

createRoot(document.getElementById('root')).render(<Root/>)

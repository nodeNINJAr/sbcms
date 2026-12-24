import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import { area, length, lineString, polygon } from '@turf/turf'
import { Crosshair, ExternalLink, Layers3, Map as MapIcon, RotateCcw, Ruler } from 'lucide-react'
import { colors, format, Select } from './core'
import { RAJUK_LAYERS, RAJUK_MASTERPLAN_URL } from './layers'
import 'leaflet/dist/leaflet.css'

const center = [23.78, 90.396]
const districts = [
  ['UTTARA',23.867,90.400], ['MIRPUR',23.812,90.348], ['GULSHAN',23.797,90.426],
  ['MOHAMMADPUR',23.757,90.347], ['DHANMONDI',23.743,90.363], ['TEJGAON',23.771,90.402],
  ['MOTIJHEEL',23.731,90.432], ['DHAKA',23.725,90.396], ['BADDA',23.778,90.443], ['KURIL',23.823,90.422]
]
const tones = { approved: '#008d69', observed: '#7258d3', plot: '#52697c', outside: '#e58b24', encroachment: '#dc4545' }
const defaultRajuk = () => Object.fromEntries(RAJUK_LAYERS.map(layer => [layer.key, false]))

export function MapLegend({ technical = false }) {
  return <div className="map-legend">{Object.entries(technical ? { 'Approved footprint': tones.approved, 'Observed footprint': tones.observed, 'Plot boundary': tones.plot, 'Outside approved': tones.outside, 'Outside plot': tones.encroachment } : colors).map(([label, color]) => <span key={label}><i style={{ backgroundColor: color }}/>{label}</span>)}</div>
}

export default function BuildingMap({
  buildings = [], selected, technical = false, analysis, compact = false, controls = false,
  plots = [], selectedPlotId = '', onSelectPlot, boundaryFeature = null, inspectPoint = null,
  onInspectPoint, fitPlotsKey = '', rajukRequest = null
}) {
  const element = useRef(null)
  const map = useRef(null)
  const layers = useRef(null)
  const plotGroup = useRef(null)
  const boundaryGroup = useRef(null)
  const rajukGroup = useRef(null)
  const rajukTileRefs = useRef({})
  const plotsRef = useRef(plots)
  plotsRef.current = plots
  const [tileError, setTileError] = useState(false)
  const [rajukErrors, setRajukErrors] = useState({})
  const [zoom, setZoom] = useState(12)
  const [measure, setMeasure] = useState('')
  const [inspecting, setInspecting] = useState(false)
  const [points, setPoints] = useState([])
  const [show, setShow] = useState({ markers: !technical, plot: true, approved: true, observed: true, outside: true, encroachment: true })
  const [rajuk, setRajuk] = useState(defaultRajuk)
  const [rajukOpacity, setRajukOpacity] = useState(0.65)
  const [layerOpen, setLayerOpen] = useState(false)

  useEffect(() => {
    const instance = L.map(element.current, { zoomControl: false, scrollWheelZoom: false, preferCanvas: true, zoomSnap: .5, zoomAnimation: false, fadeAnimation: false, markerZoomAnimation: false }).setView(center, 12)
    map.current = instance
    L.control.zoom({ position: 'topright' }).addTo(instance)
    L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(instance)
    instance.createPane('offline')
    instance.getPane('offline').style.zIndex = 180
    // Render RAJUK cached raster overlays above OSM base tiles (200) and below vector footprints (400) / markers (600).
    instance.createPane('rajuk')
    instance.getPane('rajuk').style.zIndex = 250
    districts.forEach(([label, lat, lng]) => L.marker([lat, lng], {
      pane: 'offline', interactive: false, icon: L.divIcon({ className: 'district', html: label, iconSize: [120, 14], iconAnchor: [60, 7] })
    }).addTo(instance))
    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxNativeZoom: 19, maxZoom: 22, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).on('tileerror', () => setTileError(true)).on('tileload', () => setTileError(false)).addTo(instance)
    rajukGroup.current = L.layerGroup().addTo(instance)
    boundaryGroup.current = L.layerGroup().addTo(instance)
    plotGroup.current = L.layerGroup().addTo(instance)
    layers.current = L.layerGroup().addTo(instance)
    const onZoom = () => setZoom(Math.round(instance.getZoom() * 10) / 10)
    instance.on('zoomend', onZoom)
    onZoom()
    const observer = new ResizeObserver(() => instance.invalidateSize({ pan: false, animate: false }))
    observer.observe(element.current)
    return () => { observer.disconnect(); instance.off('zoomend', onZoom); tiles.off(); instance.remove() }
  }, [])

  const positions = buildings.map(({ lat, lng }) => lat + ',' + lng).join(';')
  useEffect(() => {
    if (selected) map.current.setView([selected.lat, selected.lng], technical ? 19 : 17, { animate: false })
    else if (positions) {
      const coords = positions.split(';').map(pair => pair.split(',').map(Number))
      map.current.fitBounds(coords, { padding: [24, 21], maxZoom: 12, animate: false })
    } else map.current.setView(center, 12, { animate: false })
  }, [selected?.id, selected?.lat, selected?.lng, technical, positions])

  useEffect(() => {
    const group = layers.current.clearLayers()
    const visible = technical && selected ? [selected] : buildings
    visible.forEach(building => {
      const color = colors[building.compliance] || '#73889a'
      const popup = () => {
        const container = document.createElement('div')
        const name = document.createElement('strong')
        name.textContent = building.name
        const line = document.createElement('p')
        line.textContent = [building.id, building.location, building.compliance].join(' · ')
        const link = document.createElement('a')
        link.href = '#registry/' + building.id
        link.textContent = 'Open building dossier ↗'
        container.append(name, line, link)
        return container
      }
      if (show.markers) L.marker([building.lat, building.lng], {
        title: building.name, icon: L.divIcon({ className: 'building-marker', html: '<span style="background:' + color + '"></span>', iconSize: [22, 22], iconAnchor: [11, 11] })
      }).bindPopup(popup).addTo(group)
      if (!compact) Object.entries({ ...building.geometry, outside: technical ? analysis?.outside : null, encroachment: technical ? analysis?.encroachment : null }).forEach(([key, geometry]) => {
        if (!show[key] || !geometry) return
        const stroke = technical || key === 'plot' ? tones[key] : color
        L.geoJSON(geometry, { style: { color: stroke, weight: key === 'plot' ? 2 : 2.5, dashArray: key === 'plot' ? '6 4' : undefined, fillOpacity: key === 'plot' ? .03 : key === 'outside' || key === 'encroachment' ? .55 : .22 } }).bindPopup(popup).addTo(group)
      })
    })
  }, [buildings, selected, show, technical, analysis, compact])

  // Sync optional RAJUK Masterplan / DAP cached tile overlays.
  useEffect(() => {
    const group = rajukGroup.current
    if (!group) return
    const refs = rajukTileRefs.current
    RAJUK_LAYERS.forEach((layer, index) => {
      const enabled = Boolean(rajuk[layer.key])
      if (enabled && !refs[layer.key]) {
        const tile = L.tileLayer(layer.url, {
          pane: 'rajuk',
          zIndex: index + 1,
          minZoom: layer.minZoom,
          maxNativeZoom: layer.maxNativeZoom,
          maxZoom: 22,
          opacity: rajukOpacity,
          attribution: '<a href="' + RAJUK_MASTERPLAN_URL + '" target="_blank" rel="noreferrer">RAJUK Masterplan / DAP</a>'
        })
        tile.on('tileerror', () => setRajukErrors(prev => prev[layer.key] ? prev : { ...prev, [layer.key]: true }))
        tile.on('tileload', () => setRajukErrors(prev => prev[layer.key] ? { ...prev, [layer.key]: false } : prev))
        refs[layer.key] = tile
        tile.addTo(group)
      } else if (!enabled && refs[layer.key]) {
        refs[layer.key].off()
        group.removeLayer(refs[layer.key])
        delete refs[layer.key]
        setRajukErrors(prev => prev[layer.key] ? { ...prev, [layer.key]: false } : prev)
      }
    })
  }, [rajuk])

  useEffect(() => {
    Object.values(rajukTileRefs.current).forEach(tile => tile.setOpacity(rajukOpacity))
  }, [rajukOpacity])

  // Render live RAJUK administrative boundary polygon when queried.
  useEffect(() => {
    const group = boundaryGroup.current
    if (!group) return
    group.clearLayers()
    if (!boundaryFeature) return
    L.geoJSON(boundaryFeature, {
      interactive: false,
      style: { color: '#3b4ec9', weight: 2.5, dashArray: '8 5', fillColor: '#4c63e0', fillOpacity: 0.08 }
    }).addTo(group)
  }, [boundaryFeature])

  // Render selectable Mouza / Plot polygons (demo or imported GeoJSON).
  useEffect(() => {
    const group = plotGroup.current
    if (!group) return
    group.clearLayers()
    if (!plots.length || compact) return
    plots.forEach(plot => {
      const active = plot.id === selectedPlotId
      const isImported = plot.source === 'imported'
      const layer = L.geoJSON(plot.feature, {
        style: active
          ? { color: '#d97706', weight: 3.5, fillColor: '#f59e0b', fillOpacity: 0.32 }
          : { color: isImported ? '#0f766e' : '#4a6b78', weight: 1.5, dashArray: isImported ? undefined : '4 3', fillColor: isImported ? '#14b8a6' : '#64748b', fillOpacity: 0.1 }
      })
      layer.bindTooltip(plot.plotNo + ' · ' + plot.mouza, { sticky: true, direction: 'top' })
      if (onSelectPlot) {
        layer.on('click', event => {
          L.DomEvent.stopPropagation(event)
          onSelectPlot(plot)
        })
      }
      layer.addTo(group)
    })
  }, [plots, selectedPlotId, onSelectPlot, compact])

  // Zoom smoothly to selected plot bounds when picked from the Mouza/Plot panel.
  useEffect(() => {
    if (!selectedPlotId || !map.current) return
    const plot = plotsRef.current.find(item => item.id === selectedPlotId)
    if (!plot) return
    const bounds = L.geoJSON(plot.feature).getBounds()
    if (bounds.isValid()) map.current.fitBounds(bounds, { padding: [48, 48], maxZoom: 18, animate: false })
  }, [selectedPlotId])

  // Refit map when user switches selected Mouza filter.
  useEffect(() => {
    if (!fitPlotsKey || !plotsRef.current.length || !map.current) return
    const group = L.featureGroup(plotsRef.current.map(plot => L.geoJSON(plot.feature)))
    const bounds = group.getBounds()
    if (bounds.isValid()) map.current.fitBounds(bounds, { padding: [40, 40], maxZoom: 17, animate: false })
  }, [fitPlotsKey])

  // Allow parent views (e.g. Plot Inspector) to enable a RAJUK overlay and zoom to its minimum scale.
  useEffect(() => {
    if (!rajukRequest?.key) return
    const def = RAJUK_LAYERS.find(item => item.key === rajukRequest.key)
    setRajuk(prev => ({ ...prev, [rajukRequest.key]: true }))
    if (def && map.current && map.current.getZoom() < def.minZoom) {
      const target = rajukRequest.center ? [rajukRequest.center.lat, rajukRequest.center.lng] : map.current.getCenter()
      map.current.setView(target, def.minZoom, { animate: false })
    }
  }, [rajukRequest?.seq])

  // Inspect-mode pin marker
  useEffect(() => {
    const instance = map.current
    if (!instance || !inspectPoint) return
    const marker = L.circleMarker([inspectPoint.lat, inspectPoint.lng], {
      radius: 7, color: '#3b4ec9', weight: 2.5, fillColor: '#fff', fillOpacity: 0.95
    }).addTo(instance)
    return () => marker.remove()
  }, [inspectPoint])

  useEffect(() => {
    const instance = map.current
    const onClick = event => {
      if (measure) setPoints(previous => [...previous, [event.latlng.lng, event.latlng.lat]])
      else if (inspecting && onInspectPoint) onInspectPoint(event.latlng.lat, event.latlng.lng)
    }
    if (measure || inspecting) instance.on('click', onClick)
    return () => instance.off('click', onClick)
  }, [measure, inspecting, onInspectPoint])

  useEffect(() => {
    const group = L.layerGroup().addTo(map.current)
    const coordinates = points.map(([lng, lat]) => [lat, lng])
    if (points.length > 1) (measure === 'area' && points.length > 2 ? L.polygon(coordinates, { color: '#173d96' }) : L.polyline(coordinates, { color: '#173d96' })).addTo(group)
    coordinates.forEach(point => L.circleMarker(point, { radius: 4, color: '#173d96', fillOpacity: 1 }).addTo(group))
    return () => group.remove()
  }, [measure, points])

  const activeRajuk = RAJUK_LAYERS.filter(layer => rajuk[layer.key])
  const failedRajuk = activeRajuk.filter(layer => rajukErrors[layer.key])
  const zoomBlocked = activeRajuk.filter(layer => zoom < layer.minZoom)
  const toggleRajuk = key => setRajuk(prev => ({ ...prev, [key]: !prev[key] }))
  const zoomToLayer = minZoom => {
    if (!map.current) return
    const target = selected ? [selected.lat, selected.lng] : map.current.getCenter()
    map.current.setView(target, minZoom, { animate: false })
  }

  const result = measure === 'area' && points.length >= 3 ? format(area(polygon([[...points, points[0]]]))) + ' m²'
    : measure === 'distance' && points.length >= 2 ? format(length(lineString(points), { units: 'meters' })) + ' m' : 'Click the map to add points'

  const statusMessages = [
    tileError && 'OpenStreetMap unavailable · locality labels only',
    failedRajuk.length > 0 && 'RAJUK layer unavailable: ' + failedRajuk.map(l => l.shortLabel).join(', ')
  ].filter(Boolean)

  return <div className={compact ? 'map-frame compact-map' : 'map-frame'}>
    <div ref={element} className={'map-canvas ' + (measure || inspecting ? 'measuring' : '')} aria-label="Interactive Dhaka map"/>
    {statusMessages.length > 0 && <span className="map-offline" role="status">{statusMessages.join(' · ')}</span>}
    {activeRajuk.length > 0 && controls && <span className="map-active-source">RAJUK: {activeRajuk.map(l => l.shortLabel).join(', ')}</span>}
    {zoomBlocked.length > 0 && controls && <button type="button" className={'map-zoom-hint ' + (measure ? 'above-measure' : '')} onClick={() => zoomToLayer(Math.max(...zoomBlocked.map(l => l.minZoom)))}>
      Zoom in to z{Math.max(...zoomBlocked.map(l => l.minZoom))}+ for {zoomBlocked.map(l => l.shortLabel).join(', ')} (now z{zoom})
    </button>}
    {controls && <div className="map-tools">
      <button type="button" className="button" onClick={() => setLayerOpen(!layerOpen)} aria-expanded={layerOpen}>
        <Layers3 size={15}/> Layers{activeRajuk.length > 0 && <span className="layer-count">{activeRajuk.length}</span>}
      </button>
      <button type="button" className={'button ' + (rajuk.dapLanduse ? 'active-toggle' : '')} aria-pressed={rajuk.dapLanduse} onClick={() => toggleRajuk('dapLanduse')} title="Toggle RAJUK DAP proposed landuse overlay">
        <MapIcon size={15}/> DAP
      </button>
      {onInspectPoint && <button type="button" className={'button ' + (inspecting ? 'active-toggle' : '')} aria-pressed={inspecting} onClick={() => { setInspecting(!inspecting); if (!inspecting) { setMeasure(''); setPoints([]) } }} title="Click anywhere on the map to query live RAJUK ward / thana boundary data">
        <Crosshair size={15}/> Inspect
      </button>}
      <label className="measure-tool"><Ruler size={16}/><Select aria-label="Measurement mode" value={measure} onChange={event => { setMeasure(event.target.value); setPoints([]); if (event.target.value) setInspecting(false) }} options={[[ '', 'Measure' ],[ 'distance', 'Distance' ],[ 'area', 'Area' ]]}/></label>
      {layerOpen && <div className="layer-panel" role="group" aria-label="Map layers">
        <p className="layer-group-title">Site layers</p>
        {Object.entries(show).filter(([key]) => technical || !['outside','encroachment'].includes(key)).map(([key, value]) => <label key={key}><input type="checkbox" checked={value} onChange={event => setShow({ ...show, [key]: event.target.checked })}/> {key[0].toUpperCase() + key.slice(1)}</label>)}
        <div className="layer-divider"/>
        <div className="layer-group-head"><p className="layer-group-title">RAJUK Masterplan / DAP</p><span className="zoom-pill">z{zoom}</span></div>
        {RAJUK_LAYERS.map(layer => <label key={layer.key} className="rajuk-layer-option">
          <input type="checkbox" checked={rajuk[layer.key]} onChange={() => toggleRajuk(layer.key)}/>
          <span>{layer.label}<small>{layer.hint}{rajuk[layer.key] && zoom < layer.minZoom ? ' · zoom in' : ''}</small></span>
        </label>)}
        {activeRajuk.length > 0 && <label className="layer-opacity">
          <span>Overlay opacity <b>{Math.round(rajukOpacity * 100)}%</b></span>
          <input type="range" min="0.15" max="1" step="0.05" value={rajukOpacity} onChange={event => setRajukOpacity(Number(event.target.value))} aria-label="RAJUK overlay opacity"/>
        </label>}
        <a className="layer-portal-link" href={RAJUK_MASTERPLAN_URL} target="_blank" rel="noreferrer"><ExternalLink size={12}/> Open RAJUK portal</a>
        <small className="layer-note">Public display-only tiles (no parcel query). Unofficial prototype view.</small>
      </div>}
    </div>}
    {measure && <div className="measure-result"><span>{result}</span><button type="button" className="icon-button" onClick={() => setPoints([])} aria-label="Clear measurement"><RotateCcw size={15}/></button></div>}
  </div>
}

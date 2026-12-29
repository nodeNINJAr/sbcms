import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import { area, length, lineString, polygon } from '@turf/turf'
import { Crosshair, ExternalLink, Grid2X2, Layers3, Map as MapIcon, Maximize2, Minimize2, RotateCcw, Ruler } from 'lucide-react'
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
const rsMauzaLayer = RAJUK_LAYERS.find(layer => layer.key === 'rsMauza')
const streetTiles = {
  url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  maxNativeZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
}
const aerialTiles = {
  url: 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  maxNativeZoom: 19,
  attribution: '<a href="https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9">Esri World Imagery</a> · Esri, Vantor, Earthstar Geographics, and the GIS User Community'
}

export function MapLegend({ technical = false, footprintsOnly = false }) {
  const footprints = { 'Approved footprint': tones.approved, 'Observed footprint': tones.observed, 'Plot boundary': tones.plot }
  const entries = technical
    ? { ...footprints, ...(!footprintsOnly && { 'Outside approved': tones.outside, 'Outside plot': tones.encroachment }) }
    : colors
  return <div className="map-legend">{Object.entries(entries).map(([label, color]) => <span key={label}><i style={{ backgroundColor: color }}/>{label}</span>)}</div>
}

export default function BuildingMap({
  buildings = [], selected, technical = false, analysis, compact = false, controls = false,
  plots = [], selectedPlotId = '', boundaryFeature = null, inspectPoint = null,
  onInspectPoint, onRsPlotPoint, fitPlotsKey = '', rajukRequest = null, showDossierLinks = true,
  onRajukPlotPoint, rajukPlotPoint, rajukPlotViewer, surveyImage, expanded = false, onExpandedChange, expandedDetails,
  aerial = false, showFootprints = true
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
  const [surveyImageError, setSurveyImageError] = useState(false)
  const [rajukErrors, setRajukErrors] = useState({})
  const [zoom, setZoom] = useState(12)
  const [measure, setMeasure] = useState('')
  const [inspecting, setInspecting] = useState(false)
  const [rsInspecting, setRsInspecting] = useState(false)
  const [points, setPoints] = useState([])
  const [show, setShow] = useState({ markers: aerial || !technical, plot: true, approved: true, observed: true, outside: true, encroachment: true })
  const [rajuk, setRajuk] = useState(defaultRajuk)
  const [rajukOpacity, setRajukOpacity] = useState(0.65)
  const [rajukRsView, setRajukRsView] = useState(false)
  const [layerOpen, setLayerOpen] = useState(false)
  const selectingRajukPlot = Boolean(onRajukPlotPoint && (rajukRsView || rajuk.rsMauza || rajuk.dapLanduse))
  const mapToolActive = Boolean(measure || inspecting || rsInspecting || selectingRajukPlot)

  useEffect(() => {
    if (!expanded) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = event => { if (event.key === 'Escape') onExpandedChange(false) }
    window.addEventListener('keydown', onKeyDown)
    return () => { document.body.style.overflow = previous; window.removeEventListener('keydown', onKeyDown) }
  }, [expanded, onExpandedChange])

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
    instance.createPane('surveyImagery')
    instance.getPane('surveyImagery').style.zIndex = 245
    instance.createPane('parcels')
    instance.getPane('parcels').style.zIndex = 410
    districts.forEach(([label, lat, lng]) => L.marker([lat, lng], {
      pane: 'offline', interactive: false, icon: L.divIcon({ className: 'district', html: label, iconSize: [120, 14], iconAnchor: [60, 7] })
    }).addTo(instance))
    rajukGroup.current = L.layerGroup().addTo(instance)
    boundaryGroup.current = L.layerGroup().addTo(instance)
    plotGroup.current = L.layerGroup().addTo(instance)
    layers.current = L.layerGroup().addTo(instance)
    const onZoom = () => setZoom(Math.round(instance.getZoom() * 10) / 10)
    instance.on('zoomend', onZoom)
    onZoom()
    const observer = new ResizeObserver(() => instance.invalidateSize({ animate: false }))
    observer.observe(element.current)
    return () => { observer.disconnect(); instance.off('zoomend', onZoom); instance.remove() }
  }, [])

  useEffect(() => {
    const { url, ...options } = aerial ? aerialTiles : streetTiles
    setTileError(false)
    let loaded = 0
    let failed = 0
    const tiles = L.tileLayer(url, { ...options, maxZoom: 22 })
    if (aerial) {
      tiles.on('loading', () => { loaded = 0; failed = 0 })
        .on('tileerror', () => { failed++ })
        .on('tileload', () => { loaded++ })
        .on('load', () => setTileError(failed > 0 && loaded === 0))
    } else {
      tiles.on('tileerror', () => setTileError(true)).on('tileload', () => setTileError(false))
    }
    tiles.addTo(map.current)
    return () => tiles.off().remove()
  }, [aerial])

  const positions = buildings.map(({ lat, lng }) => lat + ',' + lng).join(';')
  useEffect(() => {
    if (selected) map.current.setView([selected.lat, selected.lng], technical ? 19 : 17, { animate: false })
    else if (positions) {
      const coords = positions.split(';').map(pair => pair.split(',').map(Number))
      map.current.fitBounds(coords, { padding: [24, 21], maxZoom: 12, animate: false })
    } else map.current.setView(center, 12, { animate: false })
  }, [selected?.id, selected?.lat, selected?.lng, technical, positions])

  useEffect(() => {
    setSurveyImageError(false)
    if (!surveyImage) return
    const instance = map.current
    const { west, south, east, north } = surveyImage.extent
    const bounds = [[south, west], [north, east]]
    const overlay = L.imageOverlay(surveyImage.url, bounds, {
      pane: 'surveyImagery', opacity: 0.74, alt: 'Uploaded current survey image'
    }).on('error', () => setSurveyImageError(true)).addTo(instance)
    instance.fitBounds(bounds, { padding: [30, 30], maxZoom: 21, animate: false })
    return () => overlay.remove().off()
  }, [surveyImage])

  useEffect(() => {
    const group = layers.current.clearLayers()
    if (rajukRsView) return
    const visible = technical && selected ? [selected] : buildings
    visible.forEach(building => {
      const color = colors[building.compliance] || '#73889a'
      const popup = () => {
        const container = document.createElement('div')
        const name = document.createElement('strong')
        name.textContent = building.name
        const line = document.createElement('p')
        line.textContent = [building.id, building.location, building.compliance].join(' · ')
        container.append(name, line)
        if (showDossierLinks) {
          const link = document.createElement('a')
          link.href = '#registry/' + building.id
          link.textContent = 'Open building dossier ↗'
          container.append(link)
        }
        return container
      }
      if (show.markers) {
        const marker = L.marker([building.lat, building.lng], {
          interactive: !mapToolActive, keyboard: !mapToolActive,
          title: building.name, icon: L.divIcon({ className: 'building-marker', html: '<span style="background:' + color + '"></span>', iconSize: [22, 22], iconAnchor: [11, 11] })
        }).bindPopup(popup).addTo(group)
        if (aerial && building.id === selected?.id) {
          const label = document.createElement('span')
          label.textContent = 'Building ' + building.id
          marker.bindTooltip(label, { permanent: true, direction: 'top', offset: [0, -10] })
        }
      }
      if (!compact && showFootprints) Object.entries({ ...building.geometry, outside: technical ? analysis?.outside : null, encroachment: technical ? analysis?.encroachment : null }).forEach(([key, geometry]) => {
        if (!show[key] || !geometry) return
        const stroke = technical || key === 'plot' ? tones[key] : color
        L.geoJSON(geometry, { interactive: !mapToolActive, style: { color: stroke, weight: key === 'plot' ? 2 : 2.5, dashArray: key === 'plot' ? '6 4' : undefined, fillOpacity: key === 'plot' ? .03 : key === 'outside' || key === 'encroachment' ? .55 : .22 } }).bindPopup(popup).addTo(group)
      })
    })
  }, [buildings, selected, show, technical, analysis, compact, mapToolActive, showDossierLinks, rajukRsView, showFootprints, aerial])

  // Sync optional RAJUK Masterplan / DAP cached tile overlays.
  useEffect(() => {
    const group = rajukGroup.current
    if (!group) return
    const refs = rajukTileRefs.current
    RAJUK_LAYERS.forEach((layer, index) => {
      const enabled = rajukRsView ? layer.key === rsMauzaLayer.key : Boolean(rajuk[layer.key])
      if (enabled && !refs[layer.key]) {
        const tile = L.tileLayer(layer.url, {
          pane: 'rajuk',
          zIndex: index + 1,
          minZoom: layer.minZoom,
          maxNativeZoom: layer.maxNativeZoom,
          maxZoom: 22,
          opacity: rajukRsView ? 1 : rajukOpacity,
          attribution: '<a href="' + RAJUK_MASTERPLAN_URL + '" target="_blank" rel="noreferrer">RAJUK Masterplan / DAP</a>'
        })
        tile.on('tileerror', () => setRajukErrors(prev => prev[layer.key] ? prev : { ...prev, [layer.key]: true }))
        tile.on('tileload', () => setRajukErrors(prev => prev[layer.key] ? { ...prev, [layer.key]: false } : prev))
        refs[layer.key] = tile
        tile.addTo(group)
      } else if (!enabled && refs[layer.key]) {
        const tile = refs[layer.key]
        group.removeLayer(tile)
        tile.off()
        delete refs[layer.key]
        setRajukErrors(prev => prev[layer.key] ? { ...prev, [layer.key]: false } : prev)
      }
    })
  }, [rajuk, rajukRsView])

  useEffect(() => {
    Object.values(rajukTileRefs.current).forEach(tile => tile.setOpacity(rajukRsView ? 1 : rajukOpacity))
  }, [rajukOpacity, rajukRsView])

  // Render live RAJUK administrative boundary polygon when queried.
  useEffect(() => {
    const group = boundaryGroup.current
    if (!group) return
    group.clearLayers()
    if (!boundaryFeature || rajukRsView) return
    L.geoJSON(boundaryFeature, {
      interactive: false,
      style: { color: '#3b4ec9', weight: 2.5, dashArray: '8 5', fillColor: '#4c63e0', fillOpacity: 0.08 }
    }).addTo(group)
  }, [boundaryFeature, rajukRsView])

  // Render selectable Mouza / Plot polygons (demo or imported GeoJSON).
  useEffect(() => {
    const group = plotGroup.current
    if (!group) return
    group.clearLayers()
    if (!plots.length || compact || rajukRsView) return
    const orderedPlots = [...plots.filter(plot => plot.source !== 'imported'), ...plots.filter(plot => plot.source === 'imported').reverse()]
    orderedPlots.forEach(plot => {
      const active = plot.id === selectedPlotId
      const isImported = plot.source === 'imported'
      const layer = L.geoJSON(plot.feature, {
        pane: 'parcels',
        style: active
          ? { color: '#d97706', weight: 3.5, fillColor: '#f59e0b', fillOpacity: 0.32 }
          : { color: isImported ? '#0f766e' : '#4a6b78', weight: 1.5, dashArray: isImported ? undefined : '4 3', fillColor: isImported ? '#14b8a6' : '#64748b', fillOpacity: 0.1 }
      })
      layer.bindTooltip(plot.plotNo + ' · ' + plot.mouza, { sticky: true, direction: 'top' })
      if (onRsPlotPoint && !mapToolActive) {
        layer.on('click', event => {
          L.DomEvent.stopPropagation(event)
          onRsPlotPoint(event.latlng.lat, event.latlng.lng, plot)
        })
      }
      layer.addTo(group)
    })
  }, [plots, selectedPlotId, onRsPlotPoint, compact, mapToolActive, rajukRsView])

  // Zoom smoothly to selected plot bounds when picked from the Mouza/Plot panel.
  useEffect(() => {
    if (!selectedPlotId || !map.current) return
    const plot = plotsRef.current.find(item => item.id === selectedPlotId)
    if (!plot) return
    map.current.invalidateSize({ animate: false })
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
    if (!instance || !inspectPoint || rajukRsView) return
    const marker = L.circleMarker([inspectPoint.lat, inspectPoint.lng], {
      radius: 7, color: '#3b4ec9', weight: 2.5, fillColor: '#fff', fillOpacity: 0.95, interactive: false
    }).addTo(instance)
    return () => marker.remove()
  }, [inspectPoint, rajukRsView])

  useEffect(() => {
    if (!rajukPlotPoint) return
    const marker = L.circleMarker([rajukPlotPoint.lat, rajukPlotPoint.lng], {
      radius: 7, color: '#087d62', weight: 3, fillColor: '#fff', fillOpacity: 1, interactive: false
    }).addTo(map.current)
    return () => marker.remove()
  }, [rajukPlotPoint])

  // Leaflet owns the container's class list (leaflet-container, leaflet-grab, ...).
  // Never bind a dynamic React className to it, or React wipes Leaflet's classes
  // and the map tiles collapse to zero size.
  useEffect(() => {
    element.current?.classList.toggle('measuring', mapToolActive)
  }, [mapToolActive])

  useEffect(() => {
    const instance = map.current
    const onClick = event => {
      const { lat, lng } = event.latlng
      if (measure) setPoints(previous => [...previous, [lng, lat]])
      else if (inspecting && onInspectPoint) onInspectPoint(lat, lng)
      else if (rsInspecting) {
        onRsPlotPoint?.(lat, lng)
        onRajukPlotPoint?.(lat, lng)
      } else if (selectingRajukPlot) onRajukPlotPoint(lat, lng)
    }
    if (mapToolActive) instance.on('click', onClick)
    return () => instance.off('click', onClick)
  }, [measure, inspecting, rsInspecting, mapToolActive, selectingRajukPlot, onInspectPoint, onRsPlotPoint, onRajukPlotPoint])

  useEffect(() => {
    const group = L.layerGroup().addTo(map.current)
    const coordinates = points.map(([lng, lat]) => [lat, lng])
    if (points.length > 1) (measure === 'area' && points.length > 2 ? L.polygon(coordinates, { color: '#173d96' }) : L.polyline(coordinates, { color: '#173d96' })).addTo(group)
    coordinates.forEach(point => L.circleMarker(point, { radius: 4, color: '#173d96', fillOpacity: 1 }).addTo(group))
    return () => group.remove()
  }, [measure, points])

  const activeRajuk = rajukRsView ? [rsMauzaLayer] : RAJUK_LAYERS.filter(layer => rajuk[layer.key])
  const failedRajuk = activeRajuk.filter(layer => rajukErrors[layer.key])
  const zoomBlocked = activeRajuk.filter(layer => zoom < layer.minZoom)
  const toggleRajuk = key => setRajuk(prev => ({ ...prev, [key]: !prev[key] }))
  const zoomToLayer = minZoom => {
    if (!map.current) return
    const target = selected && !rajukRsView ? [selected.lat, selected.lng] : map.current.getCenter()
    map.current.setView(target, minZoom, { animate: false })
  }
  const toggleRajukRsView = () => {
    setRajukRsView(!rajukRsView)
    if (rajukRsView) return
    setInspecting(false)
    setRsInspecting(false)
    setMeasure('')
    setPoints([])
    setLayerOpen(false)
    const instance = map.current
    if (instance && instance.getZoom() < rsMauzaLayer.minZoom) {
      instance.setZoom(rsMauzaLayer.minZoom, { animate: false })
    }
  }

  const result = measure === 'area' && points.length >= 3 ? format(area(polygon([[...points, points[0]]]))) + ' m²'
    : measure === 'distance' && points.length >= 2 ? format(length(lineString(points), { units: 'meters' })) + ' m' : 'Click the map to add points'

  const statusMessages = [
    tileError && (aerial ? 'Aerial tiles are unavailable here. Try zooming out.' : 'OpenStreetMap unavailable · locality labels only'),
    surveyImageError && 'Uploaded image unavailable on the map',
    failedRajuk.length > 0 && 'RAJUK layer unavailable: ' + failedRajuk.map(l => l.shortLabel).join(', ')
  ].filter(Boolean)

  return <div className={(compact ? 'map-frame compact-map' : 'map-frame') + (expanded ? ' map-fullscreen' : '')}>
    {expanded && <div className="map-fullscreen-head">
      <div className="map-fullscreen-bar"><strong>Dhaka Site Map</strong><button type="button" className="button small" onClick={() => onExpandedChange(false)} aria-label="Exit full screen"><Minimize2 size={15}/> Exit full screen (Esc)</button></div>
      <MapLegend/>
    </div>}
    <div className={rajukPlotViewer ? "map-body map-body-with-parcel" : "map-body"}>
      <div className="map-viewport">
        <div ref={element} className="map-canvas" aria-label={aerial ? 'Detailed aerial map of the project' : 'Interactive Dhaka map'}/>
        {statusMessages.length > 0 && <span className="map-offline" role="status">{statusMessages.join(' · ')}</span>}
        {activeRajuk.length > 0 && controls && <span className="map-active-source">RAJUK: {activeRajuk.map(l => l.shortLabel).join(', ')}</span>}
        {zoomBlocked.length > 0 && controls && <button type="button" className={'map-zoom-hint ' + (measure ? 'above-measure' : '')} onClick={() => zoomToLayer(Math.max(...zoomBlocked.map(l => l.minZoom)))}>
          Zoom in to z{Math.max(...zoomBlocked.map(l => l.minZoom))}+ for {zoomBlocked.map(l => l.shortLabel).join(', ')} (now z{zoom})
        </button>}
        {controls && <div className="map-tools">
          {!rajukRsView && <button type="button" className="button" onClick={() => setLayerOpen(!layerOpen)} aria-expanded={layerOpen}>
            <Layers3 size={15}/> Layers{activeRajuk.length > 0 && <span className="layer-count">{activeRajuk.length}</span>}
          </button>}
          {onRsPlotPoint && <button type="button" className={'button ' + (rajukRsView ? 'active-toggle' : '')} aria-pressed={rajukRsView} onClick={toggleRajukRsView} title="View published RS Mauza plots and click a location to open its official details">
            <MapIcon size={15}/> RAJUK RS Mauza
          </button>}
          {!rajukRsView && <button type="button" className={'button ' + (rajuk.dapLanduse ? 'active-toggle' : '')} aria-pressed={rajuk.dapLanduse} onClick={() => toggleRajuk('dapLanduse')} title="Toggle RAJUK DAP proposed landuse overlay">
            <MapIcon size={15}/> DAP
          </button>}
          {!rajukRsView && onInspectPoint && <button type="button" className={'button ' + (inspecting ? 'active-toggle' : '')} aria-pressed={inspecting} onClick={() => { const next = !inspecting; setInspecting(next); if (next) { setMeasure(''); setPoints([]); setRsInspecting(false) } }} title="Click anywhere on the map to query live RAJUK ward / thana boundary data">
            <Crosshair size={15}/> Inspect
          </button>}
          {!rajukRsView && onRsPlotPoint && <button type="button" className={'button ' + (rsInspecting ? 'active-toggle' : '')} aria-pressed={rsInspecting} onClick={() => { const next = !rsInspecting; setRsInspecting(next); if (next) { setMeasure(''); setPoints([]); setInspecting(false) } }} title="Click a location to open the official RAJUK plot viewer">
            <Grid2X2 size={15}/> RS Plot
          </button>}
          <label className="measure-tool"><Ruler size={16}/><Select aria-label="Measurement mode" value={measure} onChange={event => { setMeasure(event.target.value); setPoints([]); if (event.target.value) { setInspecting(false); setRsInspecting(false) } }} options={[[ '', 'Measure' ],[ 'distance', 'Distance' ],[ 'area', 'Area' ]]}/></label>
          {onExpandedChange && <button type="button" className={'button ' + (expanded ? 'active-toggle' : '')} aria-pressed={expanded} onClick={() => onExpandedChange(!expanded)} title={expanded ? 'Exit full screen (Esc)' : 'Expand map to full screen'}>
            {expanded ? <Minimize2 size={15}/> : <Maximize2 size={15}/>} {expanded ? 'Exit' : 'Full screen'}
          </button>}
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
            <small className="layer-note">{onRajukPlotPoint
              ? 'Enable DAP proposed landuse or RS Mauza plots, then click the map to open the official parcel viewer.'
              : 'Public RAJUK map overlays.'}</small>
          </div>}
        </div>}
        {measure && <div className="measure-result"><span>{result}</span><button type="button" className="icon-button" onClick={() => setPoints([])} aria-label="Clear measurement"><RotateCcw size={15}/></button></div>}
      </div>
      {rajukPlotViewer}
    </div>
    {expanded && !rajukRsView && expandedDetails && <div className="map-fullscreen-details">{expandedDetails}</div>}
  </div>
}

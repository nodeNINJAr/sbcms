import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import { area, length, lineString, polygon } from '@turf/turf'
import { Layers3, Ruler, RotateCcw } from 'lucide-react'
import { colors, format, Select } from './core'
import 'leaflet/dist/leaflet.css'

const center = [23.78, 90.396]
const districts = [
  ['UTTARA',23.867,90.400], ['MIRPUR',23.812,90.348], ['GULSHAN',23.797,90.426],
  ['MOHAMMADPUR',23.757,90.347], ['DHANMONDI',23.743,90.363], ['TEJGAON',23.771,90.402],
  ['MOTIJHEEL',23.731,90.432], ['DHAKA',23.725,90.396], ['BADDA',23.778,90.443], ['KURIL',23.823,90.422]
]
const tones = { approved: '#008d69', observed: '#7258d3', plot: '#52697c', outside: '#e58b24', encroachment: '#dc4545' }

export function MapLegend({ technical = false }) {
  return <div className="map-legend">{Object.entries(technical ? { 'Approved footprint': tones.approved, 'Observed footprint': tones.observed, 'Plot boundary': tones.plot, 'Outside approved': tones.outside, 'Outside plot': tones.encroachment } : colors).map(([label, color]) => <span key={label}><i style={{ backgroundColor: color }}/>{label}</span>)}</div>
}

export default function BuildingMap({ buildings = [], selected, technical = false, analysis, compact = false, controls = false }) {
  const element = useRef(null)
  const map = useRef(null)
  const layers = useRef(null)
  const [tileError, setTileError] = useState(false)
  const [measure, setMeasure] = useState('')
  const [points, setPoints] = useState([])
  const [show, setShow] = useState({ markers: !technical, plot: true, approved: true, observed: true, outside: true, encroachment: true })
  const [layerOpen, setLayerOpen] = useState(false)

  useEffect(() => {
    const instance = L.map(element.current, { zoomControl: false, scrollWheelZoom: false, preferCanvas: true, zoomSnap: .5, zoomAnimation: false, fadeAnimation: false, markerZoomAnimation: false }).setView(center, 12)
    map.current = instance
    L.control.zoom({ position: 'topright' }).addTo(instance)
    L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(instance)
    instance.createPane('offline')
    instance.getPane('offline').style.zIndex = 180
    districts.forEach(([label, lat, lng]) => L.marker([lat, lng], {
      pane: 'offline', interactive: false, icon: L.divIcon({ className: 'district', html: label, iconSize: [120, 14], iconAnchor: [60, 7] })
    }).addTo(instance))
    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxNativeZoom: 19, maxZoom: 22, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).on('tileerror', () => setTileError(true)).on('tileload', () => setTileError(false)).addTo(instance)
    layers.current = L.layerGroup().addTo(instance)
    const observer = new ResizeObserver(() => instance.invalidateSize({ pan: false, animate: false }))
    observer.observe(element.current)
    return () => { observer.disconnect(); tiles.off(); instance.remove() }
  }, [])

  const positions = buildings.map(({ lat, lng }) => lat + ',' + lng).join(';')
  useEffect(() => {
    if (selected) map.current.setView([selected.lat, selected.lng], technical ? 19 : 17, { animate: false })
    else if (positions) {
      const points = positions.split(';').map(pair => pair.split(',').map(Number))
      map.current.fitBounds(points, { padding: [24, 21], maxZoom: 12, animate: false })
    } else map.current.setView(center,12,{ animate: false })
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

  useEffect(() => {
    const instance = map.current
    const onClick = event => setPoints(previous => [...previous, [event.latlng.lng, event.latlng.lat]])
    if (measure) instance.on('click', onClick)
    return () => instance.off('click', onClick)
  }, [measure])

  useEffect(() => {
    const group = L.layerGroup().addTo(map.current)
    const coordinates = points.map(([lng, lat]) => [lat, lng])
    if (points.length > 1) (measure === 'area' && points.length > 2 ? L.polygon(coordinates, { color: '#173d96' }) : L.polyline(coordinates, { color: '#173d96' })).addTo(group)
    coordinates.forEach(point => L.circleMarker(point, { radius: 4, color: '#173d96', fillOpacity: 1 }).addTo(group))
    return () => group.remove()
  }, [measure, points])

  const result = measure === 'area' && points.length >= 3 ? format(area(polygon([[...points, points[0]]]))) + ' m²'
    : measure === 'distance' && points.length >= 2 ? format(length(lineString(points), { units: 'meters' })) + ' m' : 'Click the map to add points'

  return <div className={compact ? 'map-frame compact-map' : 'map-frame'}>
    <div ref={element} className={'map-canvas ' + (measure ? 'measuring' : '')} aria-label="Interactive Dhaka map"/>
    {tileError && <span className="map-offline">OpenStreetMap unavailable · locality labels only</span>}
    {controls && <div className="map-tools"><button className="button" onClick={() => setLayerOpen(!layerOpen)} aria-expanded={layerOpen}><Layers3 size={15}/> Layers</button><label className="measure-tool"><Ruler size={16}/><Select aria-label="Measurement mode" value={measure} onChange={event => { setMeasure(event.target.value); setPoints([]) }} options={[[ '', 'Measure' ],[ 'distance', 'Distance' ],[ 'area', 'Area' ]]}/></label>
      {layerOpen && <div className="layer-panel">{Object.entries(show).filter(([key]) => technical || !['outside','encroachment'].includes(key)).map(([key, value]) => <label key={key}><input type="checkbox" checked={value} onChange={event => setShow({ ...show, [key]: event.target.checked })}/> {key[0].toUpperCase() + key.slice(1)}</label>)}</div>}
    </div>}
    {measure && <div className="measure-result"><span>{result}</span><button className="icon-button" onClick={() => setPoints([])} aria-label="Clear measurement"><RotateCcw size={15}/></button></div>}
  </div>
}

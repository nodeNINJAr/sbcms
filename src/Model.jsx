import { useEffect, useRef, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { Card, Empty, Select, format } from './core'
import { ScopedHeading } from './Buildings'

function makeModel(group, feature, building, height, floors, color, wireframe) {
  if (!feature || !height) return
  const geometry = feature.geometry
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
  const project = ([lng,lat]) => [(lng-building.lng)*111320*Math.cos(building.lat*Math.PI/180), (lat-building.lat)*110574]
  polygons.forEach(([outer,...holes]) => {
    const draw = (shape, ring) => {
      ring.forEach((point,i) => shape[i ? 'lineTo' : 'moveTo'](...project(point)))
      shape.closePath()
      return shape
    }
    const shape = draw(new THREE.Shape(), outer)
    shape.holes = holes.map(ring => draw(new THREE.Path(),ring))
    const volume = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false })
    volume.rotateX(-Math.PI/2)
    const material = new THREE.MeshStandardMaterial({ color, transparent: wireframe, opacity: wireframe ? .18 : 1 })
    group.add(new THREE.Mesh(volume, material))
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(volume), new THREE.LineBasicMaterial({ color: wireframe ? 0x6b59b3 : 0x1d6254 }))
    group.add(edges)
    for (let i=1; i<floors; i++) {
      const floor = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(outer.map(point => {
        const [x,y] = project(point)
        return new THREE.Vector3(x, height * i / floors, -y)
      })), new THREE.LineBasicMaterial({ color: wireframe ? 0x8578b6 : 0x174a41 }))
      group.add(floor)
    }
  })
}

export default function Model({ dossier }) {
  const { building } = dossier
  const root = useRef(null)
  const [mode, setMode] = useState('both')
  const [reset, setReset] = useState(0)
  const [error, setError] = useState('')
  useEffect(() => {
    const element = root.current
    let renderer
    try { renderer = new THREE.WebGLRenderer({ antialias:true }) } catch { setError('WebGL is unavailable in this browser. The building measurements are listed below.'); return }
    setError('')
    renderer.setPixelRatio(Math.min(devicePixelRatio,2))
    element.append(renderer.domElement)
    renderer.domElement.setAttribute('aria-label','Interactive building massing model')
    const scene = new THREE.Scene()
    scene.background = new THREE.Color('#edf5f2')
    const camera = new THREE.PerspectiveCamera(44,1,.2,20000)
    const orbit = new OrbitControls(camera, renderer.domElement)
    const group = new THREE.Group()
    scene.add(group)
    if (mode !== 'observed') makeModel(group, building.geometry.approved, building, building.approvedHeight, building.approvedFloors, 0x836dc8, mode === 'both')
    if (mode !== 'approved') makeModel(group, building.geometry.observed, building, building.actualHeight, building.actualFloors, 0x43a28a, false)
    const bounds = new THREE.Box3().setFromObject(group)
    const size = bounds.isEmpty() ? 30 : Math.max(...bounds.getSize(new THREE.Vector3()).toArray(), 10)
    const target = bounds.isEmpty() ? new THREE.Vector3() : bounds.getCenter(new THREE.Vector3())
    orbit.target.copy(target)
    camera.position.copy(target).add(new THREE.Vector3(size, size*.75, size*1.1))
    orbit.update()
    const grid = new THREE.GridHelper(size*4, 28, 0x9ab6ae, 0xcadbd5)
    grid.position.set(target.x,-.05,target.z)
    scene.add(grid, new THREE.HemisphereLight(0xffffff,0xb6ccc4,2))
    const sun = new THREE.DirectionalLight(0xffffff,2)
    sun.position.set(35,50,22)
    scene.add(sun)
    const draw = () => renderer.render(scene,camera)
    orbit.addEventListener('change',draw)
    const resize = () => {
      const {clientWidth,clientHeight} = element
      if (!clientWidth || !clientHeight) return
      camera.aspect = clientWidth/clientHeight
      camera.updateProjectionMatrix()
      renderer.setSize(clientWidth,clientHeight)
      draw()
    }
    const observer = new ResizeObserver(resize)
    observer.observe(element)
    resize()
    return () => {
      observer.disconnect()
      orbit.dispose()
      scene.traverse(item => { item.geometry?.dispose(); item.material?.dispose() })
      renderer.dispose()
      renderer.domElement.remove()
    }
  }, [building, mode, reset])
  return <>
    <ScopedHeading module="model" id={building.id} title="3D Building Visualization" detail="Explore a massing model generated from stored footprints, heights and floor counts."/>
    <Card title={building.name} detail="Drag to orbit · Scroll to zoom · Right-drag to pan" action={<div className="filters"><Select aria-label="Model layers" options={[[ 'both','Both models' ],[ 'approved','Approved only' ],[ 'observed','Observed only' ]]} value={mode} onChange={e => setMode(e.target.value)}/><button className="icon-button" onClick={() => setReset(reset + 1)} aria-label="Reset camera"><RotateCcw size={17}/></button></div>}>
      <div ref={root} className="model-view">{error && <Empty>{error}</Empty>}</div>
      <div className="notice">Approved: {format(building.approvedHeight)} m / {building.approvedFloors} floors · Observed: {building.geometry.observed ? format(building.actualHeight) + ' m / ' + building.actualFloors + ' floors' : 'Footprint unavailable'}. Illustrative massing.</div>
    </Card>
  </>
}

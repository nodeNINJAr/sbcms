import { useEffect, useRef, useState } from 'react'
import { Box, Download, Layers3, Map as MapIcon, Maximize2, Minimize2, RotateCcw, Sun, Trash2, Upload } from 'lucide-react'
import { area } from '@turf/turf'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Card, Editor, Empty, Field, Select, TextField, format, useMutation } from './core'
import { ScopedHeading } from './Buildings'
import {
  addDeviationOverlay,
  addPlotContext,
  addProceduralBuilding,
  applySunState,
  createGroundMapPlane,
  disposeObject,
  modelViewports
} from './modelScene'

const defaultAlign = { scale: 1, rotateY: 0, offsetX: 0, offsetZ: 0 }
const cameraViews = [
  ['Isometric', [0.95, 0.68, 1.15]],
  ['Top', [0, 1, 0.001]],
  ['North', [0, 0.04, -1]],
  ['East', [1, 0.04, 0]]
]

function formatHour(hour) {
  const h = Math.floor(hour)
  const m = Math.round((hour - h) * 60)
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0')
}

function formatBytes(bytes) {
  if (!bytes) return ''
  return bytes < 1024 * 1024 ? Math.max(1, Math.round(bytes / 1024)) + ' KB' : (bytes / (1024 * 1024)).toFixed(1) + ' MB'
}

function placeCamera(state, direction, immediate = false) {
  const { camera, orbit, target, radius, viewports } = state
  const aspect = Math.min(...viewports.map(([, , w, h]) => w / h))
  const verticalFov = THREE.MathUtils.degToRad(camera.fov / 2)
  const halfFov = Math.min(verticalFov, Math.atan(Math.tan(verticalFov) * aspect))
  const distance = radius / Math.sin(halfFov) * 1.12
  orbit.minDistance = Math.min(8, radius * 0.35)
  orbit.maxDistance = Math.max(420, distance * 3)
  camera.far = Math.max(2000, distance * 6)
  camera.updateProjectionMatrix()
  const position = new THREE.Vector3(...direction).normalize().multiplyScalar(distance).add(target)
  if (immediate || state.reduceMotion) {
    state.cameraGoal = null
    camera.position.copy(position)
    orbit.target.copy(target)
    orbit.update()
  } else {
    state.cameraGoal = { position, target: target.clone() }
  }
  state.invalidate()
}

function alignModel(wrapper, align) {
  wrapper.scale.setScalar(align.scale)
  wrapper.rotation.y = THREE.MathUtils.degToRad(align.rotateY)
  wrapper.position.set(align.offsetX, 0, align.offsetZ)
}

function ModelUploadDialog({ building, onClose, onUploaded }) {
  const { save } = useMutation()
  return <Editor title={'Upload 3D model · ' + building.id} label="Upload model" onClose={onClose} onSave={async fields => {
    const file = fields.get('model')
    if (!file || !file.size) throw new Error('Select a .glb 3D model file.')
    if (!/\.glb$/i.test(file.name)) throw new Error('Use a binary glTF (.glb) file.')
    if (file.size > 60 * 1024 * 1024) throw new Error('Keep the .glb file under 60 MB.')
    const form = new FormData()
    const title = String(fields.get('title') || '').trim()
    if (title) form.append('title', title)
    form.append('model', file)
    const saved = await save('/buildings/' + building.id + '/models', 'POST', form, '3D model uploaded')
    onUploaded(saved)
  }}>
    <div className="wide notice">Export self-contained <strong>.glb</strong> (glTF 2.0 binary) files from Blender, SketchUp, Revit/ArchiCAD (via glTF plugin), or drone photogrammetry (WebODM, Pix4D, Metashape).</div>
    <TextField name="title" label="Model title (optional)" wide required={false} placeholder="e.g. Drone mesh — May 2026"/>
    <Field label="3D model file (.glb)" wide>
      <input name="model" type="file" accept=".glb,model/gltf-binary" required/>
      <small>Maximum 1 file, up to 60 MB. File header is verified on upload.</small>
    </Field>
  </Editor>
}

export default function Model({ dossier }) {
  const { building, analysis, evidence = [] } = dossier
  const { requireWrite, save } = useMutation()
  const models = evidence.filter(item => item.kind === 'Model')

  const root = useRef(null)
  const engine = useRef(null)
  const loadedModelRef = useRef({ id: null, wrapper: null })
  const alignRef = useRef(defaultAlign)

  const [mode, setMode] = useState('both')
  const [selectedModelId, setSelectedModelId] = useState(models[0]?.id || '')
  const [hour, setHour] = useState(10.5)
  const [showDeviations, setShowDeviations] = useState(true)
  const [showGroundMap, setShowGroundMap] = useState(false)
  const [align, setAlign] = useState(defaultAlign)
  const [uploadOpen, setUploadOpen] = useState(false)
  const [modelStatus, setModelStatus] = useState({ loading: false, error: '' })
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [expanded, setExpanded] = useState(false)
  alignRef.current = align

  useEffect(() => {
    if (!expanded) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = event => { if (event.key === 'Escape') setExpanded(false) }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [expanded])

  // Keep selected model in sync if list changes
  useEffect(() => {
    if (!models.length) {
      setSelectedModelId('')
      if (mode === 'uploaded' || mode === 'compare') setMode('both')
    } else if (!models.some(item => item.id === selectedModelId)) {
      setSelectedModelId(models[0].id)
    }
  }, [models, selectedModelId, mode])

  const activeModel = models.find(item => item.id === selectedModelId) || null
  const usesUploaded = (mode === 'uploaded' || mode === 'compare') && Boolean(activeModel)

  // Initialize Three.js renderer, scene, camera, environment, and lighting once per building mount.
  useEffect(() => {
    const element = root.current
    let renderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    } catch {
      setError('WebGL is unavailable in this browser. The building measurements are listed below.')
      return
    }
    setError('')
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.06
    renderer.outputColorSpace = THREE.SRGBColorSpace
    element.append(renderer.domElement)
    renderer.domElement.setAttribute('aria-label', 'Interactive 3D building visualization')

    const scene = new THREE.Scene()
    scene.background = new THREE.Color('#dce9f0')
    scene.fog = new THREE.Fog('#dce9f0', 110, 320)

    const pmrem = new THREE.PMREMGenerator(renderer)
    const room = new RoomEnvironment()
    const environment = pmrem.fromScene(room, 0.04)
    room.dispose()
    pmrem.dispose()
    scene.environment = environment.texture

    const camera = new THREE.PerspectiveCamera(42, 1, 0.2, 2000)
    const orbit = new OrbitControls(camera, renderer.domElement)
    orbit.enableDamping = true
    orbit.dampingFactor = 0.08
    orbit.maxPolarAngle = Math.PI / 2
    orbit.minDistance = 8
    orbit.maxDistance = 420

    // Ground plane receiving cast shadows
    const groundGeo = new THREE.PlaneGeometry(520, 520)
    const groundMat = new THREE.MeshStandardMaterial({ color: 0xe7eeea, roughness: 0.96, metalness: 0 })
    const ground = new THREE.Mesh(groundGeo, groundMat)
    ground.rotation.x = -Math.PI / 2
    ground.position.y = -0.06
    ground.receiveShadow = true
    scene.add(ground)

    const grid = new THREE.GridHelper(240, 48, 0x9cb4ad, 0xcfdcd7)
    grid.position.y = -0.045
    scene.add(grid)

    // Lighting
    const hemi = new THREE.HemisphereLight(0xf3f9ff, 0xa8bcb4, 0.95)
    scene.add(hemi)

    const sun = new THREE.DirectionalLight(0xfff8ec, 2.5)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    sun.shadow.bias = -0.0005
    sun.shadow.normalBias = 0.04
    scene.add(sun, sun.target)

    const contentGroup = new THREE.Group()
    const plotGroup = new THREE.Group()
    const approvedGroup = new THREE.Group()
    const observedGroup = new THREE.Group()
    const deviationGroup = new THREE.Group()
    const mapGroup = new THREE.Group()
    const uploadedGroup = new THREE.Group()
    contentGroup.add(plotGroup, approvedGroup, observedGroup, deviationGroup)
    scene.add(mapGroup, contentGroup, uploadedGroup)

    const state = {
      renderer, scene, camera, orbit, hemi, sun,
      contentGroup, plotGroup, approvedGroup, observedGroup, deviationGroup, mapGroup, uploadedGroup,
      cameraGoal: null, radius: 18, target: new THREE.Vector3(0, 8, 0), sceneSize: 40,
      hour, split: false, viewports: [[0, 0, 1, 1]],
      reduceMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      disposed: false
    }
    engine.current = state

    const fitShadowCamera = (target, size) => {
      const half = Math.max(size * 1.4, 35)
      sun.shadow.camera.left = -half
      sun.shadow.camera.right = half
      sun.shadow.camera.top = half
      sun.shadow.camera.bottom = -half
      sun.shadow.camera.near = 5
      sun.shadow.camera.far = Math.max(half * 7, 260)
      sun.shadow.camera.updateProjectionMatrix()
      scene.fog.near = Math.max(half * 3.2, 110)
      scene.fog.far = Math.max(half * 8.5, 320)
      applySunState(sun, scene, hemi, state.hour, target, size)
    }
    state.updateBounds = () => {
      const bounds = new THREE.Box3().setFromObject(contentGroup)
      if (uploadedGroup.visible) bounds.union(new THREE.Box3().setFromObject(uploadedGroup))
      const sphere = bounds.getBoundingSphere(new THREE.Sphere())
      const size = bounds.getSize(new THREE.Vector3())
      state.radius = Math.max(sphere.radius, 9)
      state.target.copy(bounds.isEmpty() ? new THREE.Vector3(0, 6, 0) : sphere.center)
      state.sceneSize = Math.max(size.x, size.y, size.z, 18)
      fitShadowCamera(state.target, state.sceneSize)
    }

    const resize = () => {
      const { clientWidth, clientHeight } = element
      if (!clientWidth || !clientHeight) return
      const wasStacked = element.dataset.comparisonLayout === 'stacked'
      const stacked = clientWidth <= 600
      element.dataset.comparisonLayout = stacked ? 'stacked' : 'side-by-side'
      renderer.setSize(clientWidth, clientHeight)
      state.viewports = modelViewports(clientWidth, clientHeight, state.split)
      if (state.split && state.framedOnce && wasStacked !== stacked) {
        const direction = camera.position.clone().sub(orbit.target).toArray()
        placeCamera(state, direction, true)
      }
      state.invalidate()
    }
    state.resize = resize
    const observer = new ResizeObserver(resize)

    // Stop camera lerp if user starts dragging
    const onStart = () => { state.cameraGoal = null }
    orbit.addEventListener('start', onStart)

    let rafId = 0
    const render = () => {
      rafId = 0
      if (state.disposed) return
      if (state.cameraGoal) {
        camera.position.lerp(state.cameraGoal.position, 0.14)
        orbit.target.lerp(state.cameraGoal.target, 0.14)
        if (camera.position.distanceTo(state.cameraGoal.position) < 0.15 && orbit.target.distanceTo(state.cameraGoal.target) < 0.15) {
          camera.position.copy(state.cameraGoal.position)
          orbit.target.copy(state.cameraGoal.target)
          state.cameraGoal = null
        } else {
          state.invalidate()
        }
      }
      orbit.update()
      renderer.setScissorTest(state.split)
      state.viewports.forEach(([x, y, width, height], index) => {
        renderer.setViewport(x, y, width, height)
        if (state.split) {
          renderer.setScissor(x, y, width, height)
          approvedGroup.visible = index === 0
          observedGroup.visible = index === 1
          deviationGroup.visible = index === 1
        }
        camera.aspect = width / height
        camera.updateProjectionMatrix()
        renderer.render(scene, camera)
      })
      approvedGroup.visible = observedGroup.visible = deviationGroup.visible = true
    }
    state.invalidate = () => {
      if (!state.disposed && !rafId) rafId = requestAnimationFrame(render)
    }
    orbit.addEventListener('change', state.invalidate)
    observer.observe(element)
    resize()

    return () => {
      state.disposed = true
      cancelAnimationFrame(rafId)
      observer.disconnect()
      orbit.removeEventListener('start', onStart)
      orbit.removeEventListener('change', state.invalidate)
      orbit.dispose()
      disposeObject(contentGroup)
      disposeObject(mapGroup)
      disposeObject(uploadedGroup)
      groundGeo.dispose()
      groundMat.dispose()
      grid.geometry?.dispose()
      grid.material?.dispose()
      environment.dispose()
      sun.dispose()
      renderer.dispose()
      renderer.domElement.remove()
      engine.current = null
      loadedModelRef.current = { id: null, wrapper: null }
    }
  }, [building.id])

  // Rebuild procedural scene & framing when mode / building / deviation toggle changes.
  useEffect(() => {
    const state = engine.current
    if (!state) return
    const { contentGroup, plotGroup, approvedGroup, observedGroup, deviationGroup, uploadedGroup } = state
    const split = mode === 'split'
    const splitChanged = state.split !== split
    state.split = split
    disposeObject(contentGroup)
    for (const group of [plotGroup, approvedGroup, observedGroup, deviationGroup]) group.clear()

    addPlotContext(plotGroup, building)
    const showApproved = split || mode === 'both' || mode === 'approved' || mode === 'compare'
    const showObserved = split || mode === 'both' || mode === 'observed'
    if (showApproved) {
      addProceduralBuilding(approvedGroup, building.geometry.approved, building, building.approvedHeight, building.approvedFloors, {
        envelope: mode === 'both' || mode === 'compare',
        tint: 'approved',
        roofDetails: !split
      })
    }
    if (showObserved) {
      addProceduralBuilding(observedGroup, building.geometry.observed, building, building.actualHeight, building.actualFloors, {
        roofDetails: !split
      })
    }
    if (showDeviations && mode !== 'approved' && mode !== 'uploaded') {
      addDeviationOverlay(deviationGroup, analysis, building)
    }

    uploadedGroup.visible = usesUploaded && loadedModelRef.current.id === activeModel.id
    state.updateBounds()
    state.resize()
    if (!state.framedOnce || splitChanged) {
      const direction = state.framedOnce
        ? state.camera.position.clone().sub(state.orbit.target).toArray()
        : cameraViews[0][1]
      state.framedOnce = true
      placeCamera(state, direction, true)
    }
  }, [building, analysis, mode, showDeviations, usesUploaded, activeModel?.id])

  // Update sun / sky / shadows cleanly without rebuilding geometries.
  useEffect(() => {
    const state = engine.current
    if (!state) return
    state.hour = hour
    applySunState(state.sun, state.scene, state.hemi, hour, state.target, state.sceneSize)
    state.invalidate()
  }, [hour])

  // Toggle optional OSM ground map tile under the plot.
  useEffect(() => {
    const state = engine.current
    if (!state) return
    disposeObject(state.mapGroup)
    state.mapGroup.clear()
    if (showGroundMap) {
      state.mapGroup.add(createGroundMapPlane(building, state.invalidate))
    }
    state.invalidate()
  }, [showGroundMap, building])

  // Load selected uploaded .glb model when in uploaded/compare mode.
  useEffect(() => {
    const state = engine.current
    if (!state) return
    if (!usesUploaded || !activeModel) {
      setModelStatus({ loading: false, error: '' })
      return
    }
    if (loadedModelRef.current.id === activeModel.id && loadedModelRef.current.wrapper) {
      state.uploadedGroup.visible = true
      state.updateBounds()
      state.invalidate()
      setModelStatus({ loading: false, error: '' })
      return
    }

    let cancelled = false
    setModelStatus({ loading: true, error: '' })
    const loader = new GLTFLoader()
    loader.load(
      '/api/evidence/' + activeModel.id,
      gltf => {
        if (cancelled || state.disposed) {
          disposeObject(gltf.scene)
          return
        }
        disposeObject(state.uploadedGroup)
        state.uploadedGroup.clear()

        // Normalize pivot: center X/Z and snap bottom to ground (y = 0)
        const raw = gltf.scene
        raw.traverse(obj => {
          if (obj.isMesh) {
            obj.castShadow = true
            obj.receiveShadow = true
          }
        })
        const box = new THREE.Box3().setFromObject(raw)
        if (!box.isEmpty()) {
          const center = box.getCenter(new THREE.Vector3())
          raw.position.x -= center.x
          raw.position.y -= box.min.y
          raw.position.z -= center.z
        }
        const wrapper = new THREE.Group()
        wrapper.add(raw)
        alignModel(wrapper, alignRef.current)
        state.uploadedGroup.add(wrapper)
        state.uploadedGroup.visible = true
        loadedModelRef.current = { id: activeModel.id, wrapper }

        state.updateBounds()
        placeCamera(state, cameraViews[0][1])
        setModelStatus({ loading: false, error: '' })
      },
      undefined,
      () => {
        if (!cancelled) setModelStatus({ loading: false, error: 'Could not load this .glb file. Make sure it is a valid glTF 2.0 binary model.' })
      }
    )
    return () => { cancelled = true }
  }, [usesUploaded, activeModel?.id])

  // Apply alignment changes live without reloading the .glb file.
  useEffect(() => {
    const state = engine.current
    const wrapper = loadedModelRef.current.wrapper
    if (!state || !wrapper) return
    alignModel(wrapper, align)
    state.updateBounds()
    state.invalidate()
  }, [align])

  const setCameraView = direction => {
    const state = engine.current
    if (state) placeCamera(state, direction)
  }
  const fitCurrentView = () => {
    const state = engine.current
    if (state) placeCamera(state, state.camera.position.clone().sub(state.orbit.target).toArray())
  }

  const removeModel = () => requireWrite(async () => {
    if (!activeModel || !window.confirm('Remove "' + activeModel.title + '" from this building?')) return
    setDeleting(true)
    try {
      await save('/models/' + activeModel.id, 'DELETE', undefined, '3D model removed')
      if (engine.current) {
        disposeObject(engine.current.uploadedGroup)
        engine.current.uploadedGroup.clear()
        engine.current.invalidate()
      }
      loadedModelRef.current = { id: null, wrapper: null }
    } catch (failure) {
      setModelStatus({ loading: false, error: failure.message })
    } finally {
      setDeleting(false)
    }
  })

  const modeOptions = [
    ['both', 'Approved + Observed'],
    ['split', 'Split comparison'],
    ['approved', 'Approved only'],
    ['observed', 'Observed only'],
    ...(models.length ? [['uploaded', 'Uploaded 3D (.glb)'], ['compare', 'Uploaded + Approved']] : [])
  ]

  const hasExcessHeight = building.actualHeight > building.approvedHeight + 0.05
  const hasOutside = analysis?.outsideArea > 0.5
  const hasEncroachment = analysis?.encroachmentArea > 0.5
  const comparison = mode === 'split'
  const hasObserved = Boolean(building.geometry.observed)
  const measurements = [
    { label: 'Height', approved: building.approvedHeight, observed: hasObserved ? building.actualHeight : null, unit: 'm' },
    { label: 'Floors', approved: building.approvedFloors, observed: hasObserved ? building.actualFloors : null, unit: '' },
    { label: 'Footprint', approved: analysis?.approvedArea ?? area(building.geometry.approved), observed: analysis?.observedArea, unit: 'm²' }
  ]
  const measurement = (value, unit) => value == null ? '—' : [format(value), unit].filter(Boolean).join(' ')

  return <>
    <ScopedHeading
      module="model"
      id={building.id}
      title="3D Building Visualization"
      detail="Compare approved and observed construction, inspect deviations, or view an uploaded .glb model."
      action={<button className="button primary" onClick={() => requireWrite(() => setUploadOpen(true))}><Upload size={16}/> Upload .glb</button>}
    />
    <div className={expanded ? 'model-fullscreen' : undefined}>
    <Card
      title={building.name}
      detail="Drag to orbit · Scroll to zoom · Right-drag to pan"
      action={<div className="filters">
        <Select aria-label="Model layers" options={modeOptions} value={mode} onChange={e => setMode(e.target.value)}/>
        <button type="button" className={'button small ' + (showDeviations ? 'active-toggle' : '')} aria-pressed={showDeviations} onClick={() => setShowDeviations(!showDeviations)} title="Highlight footprint expansion, encroachment and excess height">
          <Layers3 size={14}/> Deviations
        </button>
        <button type="button" className={'button small ' + (showGroundMap ? 'active-toggle' : '')} aria-pressed={showGroundMap} onClick={() => setShowGroundMap(!showGroundMap)} title="Drape OpenStreetMap tile beneath the plot">
          <MapIcon size={14}/> Map ground
        </button>
      </div>}
    >
      <div className="model-controls">
        <label className="sun-control">
          <Sun size={15}/>
          <span>Daylight <b>{formatHour(hour)}</b></span>
          <input type="range" min="6.5" max="17.5" step="0.25" value={hour} onChange={e => setHour(Number(e.target.value))} aria-label="Time of day sunlight angle"/>
        </label>
        {models.length > 0 && <div className="model-picker">
          <Box size={15}/>
          <Select aria-label="Uploaded 3D model" value={selectedModelId} onChange={e => { setSelectedModelId(e.target.value); if (!usesUploaded) setMode('compare') }} options={models.map(item => [item.id, item.title + (item.size ? ' (' + formatBytes(item.size) + ')' : '')])}/>
          {activeModel && <>
            <a className="icon-button" href={'/api/evidence/' + activeModel.id + '?download=1'} aria-label="Download 3D model" title="Download .glb"><Download size={16}/></a>
            <button type="button" className="icon-button" disabled={deleting} onClick={removeModel} aria-label="Remove 3D model" title="Delete uploaded model"><Trash2 size={16}/></button>
          </>}
        </div>}
      </div>

      {usesUploaded && <div className="align-bar" role="group" aria-label="Uploaded model alignment">
        <label>Scale <b>{align.scale.toFixed(2)}×</b><input type="range" min="0.1" max="5" step="0.05" value={align.scale} onChange={e => setAlign({ ...align, scale: Number(e.target.value) })}/></label>
        <label>Rotate <b>{align.rotateY}°</b><input type="range" min="0" max="360" step="5" value={align.rotateY} onChange={e => setAlign({ ...align, rotateY: Number(e.target.value) })}/></label>
        <label>East/West <b>{align.offsetX} m</b><input type="range" min="-25" max="25" step="0.5" value={align.offsetX} onChange={e => setAlign({ ...align, offsetX: Number(e.target.value) })}/></label>
        <label>North/South <b>{align.offsetZ} m</b><input type="range" min="-25" max="25" step="0.5" value={align.offsetZ} onChange={e => setAlign({ ...align, offsetZ: Number(e.target.value) })}/></label>
        <button type="button" className="button small" onClick={() => setAlign(defaultAlign)}>Reset align</button>
      </div>}

      <div className="model-camera-controls">
        <div className="filters" role="group" aria-label="Camera views">
          {cameraViews.map(([label, direction]) => <button key={label} type="button" className="button small" onClick={() => setCameraView(direction)} disabled={Boolean(error)}>{label}</button>)}
          <button type="button" className="icon-button" onClick={fitCurrentView} aria-label="Fit building in view" title="Fit building in view" disabled={Boolean(error)}><RotateCcw size={16}/></button>
        </div>
        <button type="button" className="button small" onClick={() => setExpanded(!expanded)}>
          {expanded ? <Minimize2 size={15}/> : <Maximize2 size={15}/>} {expanded ? 'Exit full screen' : 'Full screen'}
        </button>
      </div>

      <div className="model-stage">
        <div ref={root} className={'model-view' + (comparison ? ' is-comparison' : '')}>{error && <Empty>{error}</Empty>}</div>
        {comparison && !error && <div className="model-comparison-labels">
          <span>Approved</span>
          <span>{hasObserved ? 'Observed' : 'Observed footprint unavailable'}</span>
        </div>}
        {modelStatus.loading && <div className="model-overlay-status" role="status">Loading 3D model…</div>}
        {modelStatus.error && <div className="model-overlay-status is-error" role="alert">{modelStatus.error}</div>}
      </div>

      <div className="map-legend model-legend">
        {mode !== 'observed' && mode !== 'uploaded' && <span><i style={{ backgroundColor: '#7c62d9' }}/>Approved {mode === 'both' || mode === 'compare' ? 'envelope' : 'massing'}</span>}
        {hasObserved && (mode === 'both' || mode === 'observed' || comparison) && <span><i style={{ backgroundColor: '#4c7972' }}/>Observed massing</span>}
        {usesUploaded && <span><i style={{ backgroundColor: '#586c7d' }}/>Uploaded model</span>}
        <span><i style={{ backgroundColor: '#456070' }}/>Plot boundary</span>
        {showDeviations && mode !== 'approved' && mode !== 'uploaded' && <>
          {hasOutside && <span><i style={{ backgroundColor: '#e58b24' }}/>Outside approved ({format(analysis.outsideArea)} m²)</span>}
          {hasEncroachment && <span><i style={{ backgroundColor: '#dc4545' }}/>Outside plot ({format(analysis.encroachmentArea)} m²)</span>}
          {hasObserved && hasExcessHeight && <span><i style={{ backgroundColor: '#dc4545' }}/>Excess height (+{format(building.actualHeight - building.approvedHeight)} m)</span>}
        </>}
      </div>

      <dl className="model-measurements" aria-label="Approved and observed measurements">
        {measurements.map(({ label, approved, observed, unit }) => <div key={label}>
          <dt>{label}</dt>
          <dd><span>Approved</span><strong>{measurement(approved, unit)}</strong></dd>
          <dd><span>Observed</span><strong>{measurement(observed, unit)}</strong></dd>
        </div>)}
      </dl>
    </Card>
    </div>
    {uploadOpen && <ModelUploadDialog building={building} onClose={() => setUploadOpen(false)} onUploaded={saved => { setSelectedModelId(saved.id); setMode('compare'); setAlign(defaultAlign) }}/>}
  </>
}

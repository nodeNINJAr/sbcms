import { useEffect, useRef, useState } from 'react'
import { Box, Download, Layers3, Map as MapIcon, RotateCcw, Sun, Trash2, Upload } from 'lucide-react'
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
  disposeObject
} from './modelScene'

const defaultAlign = { scale: 1, rotateY: 0, offsetX: 0, offsetZ: 0 }

function formatHour(hour) {
  const h = Math.floor(hour)
  const m = Math.round((hour - h) * 60)
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0')
}

function formatBytes(bytes) {
  if (!bytes) return ''
  return bytes < 1024 * 1024 ? Math.max(1, Math.round(bytes / 1024)) + ' KB' : (bytes / (1024 * 1024)).toFixed(1) + ' MB'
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
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environment = envTex

    const camera = new THREE.PerspectiveCamera(42, 1, 0.2, 2000)
    const orbit = new OrbitControls(camera, renderer.domElement)
    orbit.enableDamping = true
    orbit.dampingFactor = 0.08
    orbit.maxPolarAngle = Math.PI / 2 - 0.03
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
    const mapGroup = new THREE.Group()
    const uploadedGroup = new THREE.Group()
    scene.add(mapGroup, contentGroup, uploadedGroup)

    const state = {
      renderer, scene, camera, orbit, hemi, sun,
      contentGroup, mapGroup, uploadedGroup,
      cameraGoal: null, defaultCam: { pos: new THREE.Vector3(45, 34, 48), target: new THREE.Vector3(0, 8, 0) },
      sceneSize: 40, sceneTarget: new THREE.Vector3(0, 8, 0),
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
      applySunState(sun, scene, hemi, hour, target, size)
    }
    state.fitShadowCamera = fitShadowCamera

    const resize = () => {
      const { clientWidth, clientHeight } = element
      if (!clientWidth || !clientHeight) return
      camera.aspect = clientWidth / clientHeight
      camera.updateProjectionMatrix()
      renderer.setSize(clientWidth, clientHeight)
    }
    const observer = new ResizeObserver(resize)
    observer.observe(element)
    resize()

    // Stop camera lerp if user starts dragging
    const onStart = () => { state.cameraGoal = null }
    orbit.addEventListener('start', onStart)

    let rafId = 0
    const animate = () => {
      if (state.disposed) return
      rafId = requestAnimationFrame(animate)
      if (state.cameraGoal) {
        camera.position.lerp(state.cameraGoal.pos, 0.14)
        orbit.target.lerp(state.cameraGoal.target, 0.14)
        if (camera.position.distanceTo(state.cameraGoal.pos) < 0.15 && orbit.target.distanceTo(state.cameraGoal.target) < 0.15) {
          camera.position.copy(state.cameraGoal.pos)
          orbit.target.copy(state.cameraGoal.target)
          state.cameraGoal = null
        }
      }
      orbit.update()
      renderer.render(scene, camera)
    }
    animate()

    return () => {
      state.disposed = true
      cancelAnimationFrame(rafId)
      observer.disconnect()
      orbit.removeEventListener('start', onStart)
      orbit.dispose()
      disposeObject(contentGroup)
      disposeObject(mapGroup)
      disposeObject(uploadedGroup)
      groundGeo.dispose()
      groundMat.dispose()
      grid.geometry?.dispose()
      grid.material?.dispose()
      envTex.dispose()
      pmrem.dispose()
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
    const { contentGroup, uploadedGroup, camera, orbit } = state
    disposeObject(contentGroup)
    contentGroup.clear()

    addPlotContext(contentGroup, building)
    const showApproved = mode === 'both' || mode === 'approved' || mode === 'compare'
    const showObserved = mode === 'both' || mode === 'observed'
    if (showApproved) {
      addProceduralBuilding(contentGroup, building.geometry.approved, building, building.approvedHeight, building.approvedFloors, {
        envelope: mode === 'both' || mode === 'compare',
        tint: 'approved'
      })
    }
    if (showObserved) {
      addProceduralBuilding(contentGroup, building.geometry.observed, building, building.actualHeight, building.actualFloors, {
        envelope: false,
        tint: 'observed'
      })
    }
    if (showDeviations && mode !== 'approved' && mode !== 'uploaded') {
      addDeviationOverlay(contentGroup, analysis, building)
    }

    uploadedGroup.visible = usesUploaded

    const bounds = new THREE.Box3().setFromObject(contentGroup)
    if (usesUploaded && loadedModelRef.current.wrapper) {
      bounds.union(new THREE.Box3().setFromObject(uploadedGroup))
    }
    const sizeVec = bounds.isEmpty() ? new THREE.Vector3(30, 18, 30) : bounds.getSize(new THREE.Vector3())
    const size = Math.max(sizeVec.x, sizeVec.y, sizeVec.z, 18)
    const target = bounds.isEmpty() ? new THREE.Vector3(0, 6, 0) : bounds.getCenter(new THREE.Vector3())
    target.y = Math.max(target.y * 0.72, 2)

    const defaultPos = target.clone().add(new THREE.Vector3(size * 0.95, size * 0.68, size * 1.15))
    state.sceneSize = size
    state.sceneTarget = target
    state.defaultCam = { pos: defaultPos, target: target.clone() }
    state.fitShadowCamera(target, size)

    if (!state.framedOnce) {
      state.framedOnce = true
      camera.position.copy(defaultPos)
      orbit.target.copy(target)
      orbit.update()
    }
  }, [building, analysis, mode, showDeviations, usesUploaded])

  // Update sun / sky / shadows cleanly without rebuilding geometries.
  useEffect(() => {
    const state = engine.current
    if (!state) return
    applySunState(state.sun, state.scene, state.hemi, hour, state.sceneTarget, state.sceneSize)
  }, [hour])

  // Toggle optional OSM ground map tile under the plot.
  useEffect(() => {
    const state = engine.current
    if (!state) return
    disposeObject(state.mapGroup)
    state.mapGroup.clear()
    if (showGroundMap) {
      state.mapGroup.add(createGroundMapPlane(building))
    }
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
          raw.position.set(-center.x, -box.min.y, -center.z)
        }
        const wrapper = new THREE.Group()
        wrapper.add(raw)
        wrapper.scale.setScalar(align.scale)
        wrapper.rotation.y = align.rotateY * Math.PI / 180
        wrapper.position.set(align.offsetX, 0, align.offsetZ)
        state.uploadedGroup.add(wrapper)
        state.uploadedGroup.visible = true
        loadedModelRef.current = { id: activeModel.id, wrapper }

        const fullBounds = new THREE.Box3().setFromObject(state.uploadedGroup)
        if (!fullBounds.isEmpty()) {
          const sizeVec = fullBounds.getSize(new THREE.Vector3())
          const size = Math.max(sizeVec.x, sizeVec.y, sizeVec.z, state.sceneSize)
          const target = fullBounds.getCenter(new THREE.Vector3())
          state.defaultCam = {
            pos: target.clone().add(new THREE.Vector3(size * 0.95, size * 0.68, size * 1.15)),
            target
          }
          state.cameraGoal = state.defaultCam
          state.fitShadowCamera(target, size)
        }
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
    const wrapper = loadedModelRef.current.wrapper
    if (!wrapper) return
    wrapper.scale.setScalar(align.scale)
    wrapper.rotation.y = align.rotateY * Math.PI / 180
    wrapper.position.set(align.offsetX, 0, align.offsetZ)
  }, [align])

  const resetCamera = () => {
    const state = engine.current
    if (!state) return
    state.cameraGoal = { pos: state.defaultCam.pos.clone(), target: state.defaultCam.target.clone() }
  }

  const removeModel = () => requireWrite(async () => {
    if (!activeModel || !window.confirm('Remove "' + activeModel.title + '" from this building?')) return
    setDeleting(true)
    try {
      await save('/models/' + activeModel.id, 'DELETE', undefined, '3D model removed')
      if (engine.current) {
        disposeObject(engine.current.uploadedGroup)
        engine.current.uploadedGroup.clear()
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
    ['approved', 'Approved only'],
    ['observed', 'Observed only'],
    ...(models.length ? [['uploaded', 'Uploaded 3D (.glb)'], ['compare', 'Uploaded + Approved']] : [])
  ]

  const hasExcessHeight = building.actualHeight > building.approvedHeight + 0.05
  const hasOutside = analysis?.outsideArea > 0.5
  const hasEncroachment = analysis?.encroachmentArea > 0.5

  return <>
    <ScopedHeading
      module="model"
      id={building.id}
      title="3D Building Visualization"
      detail="Explore realistic massing, daylight shadows, compliance deviations, or upload your own .glb model."
      action={<button className="button primary" onClick={() => requireWrite(() => setUploadOpen(true))}><Upload size={16}/> Upload .glb</button>}
    />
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
        <button type="button" className="icon-button" onClick={resetCamera} aria-label="Reset camera" title="Smoothly reset camera"><RotateCcw size={17}/></button>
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

      <div className="model-stage">
        <div ref={root} className="model-view">{error && <Empty>{error}</Empty>}</div>
        {modelStatus.loading && <div className="model-overlay-status" role="status">Loading 3D model…</div>}
        {modelStatus.error && <div className="model-overlay-status is-error" role="alert">{modelStatus.error}</div>}
      </div>

      <div className="map-legend model-legend">
        <span><i style={{ backgroundColor: '#7c62d9' }}/>Approved envelope</span>
        <span><i style={{ backgroundColor: '#4c7972' }}/>Observed massing</span>
        <span><i style={{ backgroundColor: '#456070' }}/>Plot boundary</span>
        {hasOutside && <span><i style={{ backgroundColor: '#e58b24' }}/>Outside approved ({format(analysis.outsideArea)} m²)</span>}
        {(hasEncroachment || hasExcessHeight) && <span><i style={{ backgroundColor: '#dc4545' }}/>{hasEncroachment && hasExcessHeight ? 'Encroachment / excess height' : hasEncroachment ? 'Outside plot (' + format(analysis.encroachmentArea) + ' m²)' : 'Excess height (+' + format(building.actualHeight - building.approvedHeight) + ' m)'}</span>}
      </div>

      <div className="notice">
        Approved: {format(building.approvedHeight)} m / {building.approvedFloors} floors · Observed: {building.geometry.observed ? format(building.actualHeight) + ' m / ' + building.actualFloors + ' floors' : 'Footprint unavailable'}
        {models.length > 0 ? ' · ' + models.length + ' uploaded .glb ' + (models.length === 1 ? 'model' : 'models') : ' · Upload a .glb model from Blender, SketchUp, Revit or WebODM to view it here.'}
      </div>
    </Card>
    {uploadOpen && <ModelUploadDialog building={building} onClose={() => setUploadOpen(false)} onUploaded={saved => { setSelectedModelId(saved.id); setMode('compare'); setAlign(defaultAlign) }}/>}
  </>
}

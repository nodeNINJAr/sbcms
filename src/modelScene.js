import * as THREE from 'three'

export function modelViewports(width, height, split) {
  if (!split) return [[0, 0, width, height]]
  if (width <= 600) {
    const lowerHeight = Math.floor(height / 2)
    return [[0, lowerHeight, width, height - lowerHeight], [0, 0, width, lowerHeight]]
  }
  const leftWidth = Math.floor(width / 2)
  return [[0, 0, leftWidth, height], [leftWidth, 0, width - leftWidth, height]]
}

export function projectPoint([lng, lat], building) {
  return [
    (lng - building.lng) * 111320 * Math.cos(building.lat * Math.PI / 180),
    (lat - building.lat) * 110574
  ]
}

function drawRing(target, ring, building) {
  ring.forEach((point, i) => {
    const [x, y] = projectPoint(point, building)
    target[i ? 'lineTo' : 'moveTo'](x, y)
  })
  target.closePath()
  return target
}

function polygonFeatures(feature) {
  if (!feature?.geometry) return []
  return feature.geometry.type === 'Polygon'
    ? [feature.geometry.coordinates]
    : feature.geometry.coordinates
}

export function createFacadeTextures(floorHeight = 3.2, tint = 'observed') {
  const size = 512
  const colorCanvas = document.createElement('canvas')
  const roughCanvas = document.createElement('canvas')
  const bumpCanvas = document.createElement('canvas')
  colorCanvas.width = roughCanvas.width = bumpCanvas.width = size
  colorCanvas.height = roughCanvas.height = bumpCanvas.height = size

  const c = colorCanvas.getContext('2d')
  const r = roughCanvas.getContext('2d')
  const b = bumpCanvas.getContext('2d')

  // Concrete base
  const wallBase = tint === 'observed' ? '#e7ece8' : '#dcd8ea'
  const spandrel = tint === 'observed' ? '#cbd8d2' : '#c4bddb'
  c.fillStyle = wallBase
  c.fillRect(0, 0, size, size)
  r.fillStyle = '#d4d4d4' // matte concrete
  r.fillRect(0, 0, size, size)
  b.fillStyle = '#c8c8c8'
  b.fillRect(0, 0, size, size)

  // Subtle architectural plaster variation
  for (let i = 0; i < 650; i++) {
    const x = (i * 73) % size
    const y = (i * 199) % size
    const shade = i % 2 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(20,38,34,0.05)'
    c.fillStyle = shade
    c.fillRect(x, y, 16, 4)
  }

  // 2 floors vertically × 4 window bays horizontally
  const floors = 2
  const bays = 4
  const fh = size / floors
  const bw = size / bays

  for (let fy = 0; fy < floors; fy++) {
    const y0 = fy * fh
    // Slab / spandrel band
    c.fillStyle = spandrel
    c.fillRect(0, y0, size, 28)
    c.fillStyle = '#9ab0a8'
    c.fillRect(0, y0 + 28, size, 4)
    b.fillStyle = '#f0f0f0'
    b.fillRect(0, y0, size, 30)

    for (let bx = 0; bx < bays; bx++) {
      const x0 = bx * bw
      const wx = x0 + 18
      const wy = y0 + 54
      const ww = bw - 36
      const wh = fh - 86

      // Window recess frame
      c.fillStyle = '#5f7270'
      c.fillRect(wx - 4, wy - 4, ww + 8, wh + 8)
      b.fillStyle = '#555555'
      b.fillRect(wx, wy, ww, wh)

      // Glass gradient (sky reflection + interior depth)
      const grad = c.createLinearGradient(wx, wy, wx, wy + wh)
      const alt = (fy * 5 + bx * 3) % 4
      if (alt === 0) {
        grad.addColorStop(0, '#5a8fa0')
        grad.addColorStop(0.55, '#355f70')
        grad.addColorStop(1, '#26414f')
      } else if (alt === 1) {
        grad.addColorStop(0, '#6ba0af')
        grad.addColorStop(0.6, '#406a7a')
        grad.addColorStop(1, '#2f505e')
      } else {
        grad.addColorStop(0, '#4f7f91')
        grad.addColorStop(0.5, '#2f5363')
        grad.addColorStop(1, '#1e3642')
      }
      c.fillStyle = grad
      c.fillRect(wx, wy, ww, wh)

      // Soft diagonal glass sheen
      c.fillStyle = 'rgba(255,255,255,0.14)'
      c.beginPath()
      c.moveTo(wx, wy)
      c.lineTo(wx + ww * 0.48, wy)
      c.lineTo(wx + ww * 0.18, wy + wh)
      c.lineTo(wx, wy + wh)
      c.closePath()
      c.fill()

      // Smooth reflective glass in roughness map
      r.fillStyle = '#222222'
      r.fillRect(wx, wy, ww, wh)

      // Mullion + transom
      c.fillStyle = '#4c6260'
      c.fillRect(wx + ww / 2 - 2, wy, 4, wh)
      c.fillRect(wx, wy + wh * 0.62, ww, 3)
      r.fillStyle = '#999999'
      r.fillRect(wx + ww / 2 - 2, wy, 4, wh)

      // Concrete sill
      c.fillStyle = '#b4c2bc'
      c.fillRect(wx - 6, wy + wh + 2, ww + 12, 8)
      b.fillStyle = '#ffffff'
      b.fillRect(wx - 6, wy + wh + 2, ww + 12, 8)
    }
  }

  const setup = (canvas, isColor) => {
    const tex = new THREE.CanvasTexture(canvas)
    tex.wrapS = THREE.RepeatWrapping
    tex.wrapT = THREE.RepeatWrapping
    // ExtrudeGeometry side UVs are in meters: 1 repeat = 12 m wide × 2 floors tall.
    tex.repeat.set(1 / 12, 1 / Math.max(floorHeight * 2, 2))
    tex.anisotropy = 4
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace
    return tex
  }
  return {
    map: setup(colorCanvas, true),
    roughnessMap: setup(roughCanvas, false),
    bumpMap: setup(bumpCanvas, false)
  }
}

export function createRoofTexture() {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#c5cdc8'
  ctx.fillRect(0, 0, size, size)
  ctx.strokeStyle = 'rgba(72,88,82,0.22)'
  ctx.lineWidth = 2
  for (let i = 0; i <= size; i += 64) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, size); ctx.stroke()
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(size, i); ctx.stroke()
  }
  for (let i = 0; i < 400; i++) {
    ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.06)' : 'rgba(50,62,58,0.05)'
    ctx.fillRect((i * 47) % size, (i * 89) % size, 6, 6)
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(1 / 10, 1 / 10)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function addFloorLines(group, rings, building, height, floors, color, opacity = 0.45) {
  if (floors <= 1) return
  const lineMat = new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity })
  for (const ring of rings) {
    for (let i = 1; i < floors; i++) {
      const pts = ring.map(point => {
        const [x, y] = projectPoint(point, building)
        return new THREE.Vector3(x, height * i / floors, -y)
      })
      group.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), lineMat))
    }
  }
}

function addRooftopDetails(group, outer, building, height) {
  const parapetH = 0.95
  const parapetT = 0.28
  const parapetMat = new THREE.MeshStandardMaterial({ color: 0xb7c2bc, roughness: 0.85, metalness: 0.05 })
  const capMat = new THREE.MeshStandardMaterial({ color: 0x8d9b95, roughness: 0.78 })

  const pts = outer.slice(0, -1).map(p => {
    const [x, y] = projectPoint(p, building)
    return new THREE.Vector2(x, -y)
  })
  if (pts.length < 3) return

  // Parapet walls along outer edges
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % pts.length]
    const dx = b.x - a.x
    const dz = b.y - a.y
    const len = Math.hypot(dx, dz)
    if (len < 0.5) continue
    const wall = new THREE.Mesh(new THREE.BoxGeometry(len, parapetH, parapetT), parapetMat)
    wall.position.set((a.x + b.x) / 2, height + parapetH / 2, (a.y + b.y) / 2)
    wall.rotation.y = -Math.atan2(dz, dx)
    wall.castShadow = true
    wall.receiveShadow = true
    group.add(wall)
  }

  // Lift / stair core penthouse + water tank positioned inside footprint bounds
  const xs = pts.map(p => p.x)
  const zs = pts.map(p => p.y)
  const minX = Math.min(...xs), maxX = Math.max(...xs)
  const minZ = Math.min(...zs), maxZ = Math.max(...zs)
  const spanX = maxX - minX
  const spanZ = maxZ - minZ
  if (spanX < 6 || spanZ < 6) return

  const cx = (minX + maxX) / 2
  const cz = (minZ + maxZ) / 2
  const coreW = Math.min(Math.max(spanX * 0.24, 3.2), 7.2)
  const coreD = Math.min(Math.max(spanZ * 0.22, 3.2), 6.5)
  const coreH = 2.7
  const core = new THREE.Mesh(new THREE.BoxGeometry(coreW, coreH, coreD), parapetMat)
  core.position.set(cx - spanX * 0.12, height + coreH / 2, cz - spanZ * 0.1)
  core.castShadow = true
  core.receiveShadow = true
  group.add(core)

  const coreDoor = new THREE.Mesh(
    new THREE.BoxGeometry(0.15, 2.0, 1.05),
    new THREE.MeshStandardMaterial({ color: 0x3b4e4c, roughness: 0.6 })
  )
  coreDoor.position.set(core.position.x + coreW / 2 + 0.04, height + 1.0, core.position.z)
  group.add(coreDoor)

  // Overhead concrete water tank (common Dhaka rooftop element)
  const tankR = Math.min(Math.max(Math.min(spanX, spanZ) * 0.075, 0.9), 1.8)
  const tankH = 1.9
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(tankR, tankR, tankH, 18), capMat)
  tank.position.set(cx + spanX * 0.16, height + tankH / 2 + 0.45, cz + spanZ * 0.12)
  tank.castShadow = true
  tank.receiveShadow = true
  group.add(tank)

  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(tankR * 0.82, tankR * 0.82, 0.45, 16), parapetMat)
  plinth.position.set(tank.position.x, height + 0.225, tank.position.z)
  plinth.castShadow = true
  group.add(plinth)
}

export function addProceduralBuilding(group, feature, building, height, floors, { envelope = false, tint = 'observed', roofDetails = true } = {}) {
  const polys = polygonFeatures(feature)
  if (!polys.length || !height) return
  const floorHeight = floors > 0 ? height / floors : 3.2
  const facade = envelope ? null : createFacadeTextures(floorHeight, tint)
  const roofTex = envelope ? null : createRoofTexture()

  polys.forEach(([outer, ...holes]) => {
    const shape = drawRing(new THREE.Shape(), outer, building)
    shape.holes = holes.map(ring => drawRing(new THREE.Path(), ring, building))
    const volume = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false })
    volume.rotateX(-Math.PI / 2)

    let material
    if (envelope) {
      material = new THREE.MeshPhysicalMaterial({
        color: 0x7c62d9,
        transparent: true,
        opacity: 0.18,
        roughness: 0.25,
        metalness: 0.05,
        depthWrite: false
      })
    } else {
      const roofMat = new THREE.MeshStandardMaterial({
        map: roofTex,
        color: 0xd5dcd8,
        roughness: 0.86,
        metalness: 0.04
      })
      const wallMat = new THREE.MeshStandardMaterial({
        map: facade.map,
        roughnessMap: facade.roughnessMap,
        bumpMap: facade.bumpMap,
        bumpScale: 0.06,
        roughness: 0.85,
        metalness: 0.18
      })
      material = [roofMat, wallMat]
    }

    const mesh = new THREE.Mesh(volume, material)
    mesh.castShadow = !envelope
    mesh.receiveShadow = !envelope
    group.add(mesh)

    const approved = tint === 'approved'
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(volume, 22),
      new THREE.LineBasicMaterial({ color: approved ? 0x624bc2 : 0x2f4d47, transparent: true, opacity: envelope ? 0.72 : 0.4 })
    )
    group.add(edges)

    addFloorLines(group, [outer, ...holes], building, height, floors, approved ? 0x7b66cc : 0x26453f, envelope ? 0.38 : 0.32)
    if (!envelope && roofDetails && height >= 3) addRooftopDetails(group, outer, building, height)
  })
}

export function addDeviationOverlay(group, analysis, building) {
  if (!analysis) return
  const actualH = building.actualHeight || 0
  const approvedH = building.approvedHeight || 0

  const extrudeZone = (feature, height, color, opacity, yOffset = 0) => {
    const polys = polygonFeatures(feature)
    if (!polys.length || height <= 0) return
    polys.forEach(([outer, ...holes]) => {
      const shape = drawRing(new THREE.Shape(), outer, building)
      shape.holes = holes.map(ring => drawRing(new THREE.Path(), ring, building))
      const geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false })
      geo.rotateX(-Math.PI / 2)
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
        color, transparent: true, opacity, roughness: 0.4, depthWrite: false
      }))
      mesh.position.y = yOffset
      group.add(mesh)
      const edge = new THREE.LineSegments(
        new THREE.EdgesGeometry(geo),
        new THREE.LineBasicMaterial({ color })
      )
      edge.position.y = yOffset
      group.add(edge)
    })
  }

  if (analysis.outsideArea > 0.5) {
    extrudeZone(analysis.outside, Math.max(actualH, 0.35), 0xe58b24, 0.32, 0.04)
  }
  if (analysis.encroachmentArea > 0.5) {
    extrudeZone(analysis.encroachment, Math.max(actualH, 0.45), 0xdc4545, 0.45, 0.06)
  }
  if (actualH > approvedH + 0.05 && building.geometry.observed) {
    extrudeZone(building.geometry.observed, actualH - approvedH, 0xdc4545, 0.38, approvedH)
  }
}

export function addPlotContext(group, building) {
  const polys = polygonFeatures(building.geometry?.plot)
  if (!polys.length) return
  let maxX = -Infinity, maxZ = -Infinity, minZ = Infinity
  polys.forEach(([outer, ...holes]) => {
    const shape = drawRing(new THREE.Shape(), outer, building)
    shape.holes = holes.map(ring => drawRing(new THREE.Path(), ring, building))
    const pad = new THREE.ExtrudeGeometry(shape, { depth: 0.08, bevelEnabled: false })
    pad.rotateX(-Math.PI / 2)
    const mesh = new THREE.Mesh(pad, new THREE.MeshStandardMaterial({
      color: 0xdce4df, roughness: 0.94, metalness: 0.02
    }))
    mesh.position.y = -0.04
    mesh.receiveShadow = true
    group.add(mesh)

    const borderPts = outer.map(p => {
      const [x, y] = projectPoint(p, building)
      if (x > maxX) maxX = x
      if (-y > maxZ) maxZ = -y
      if (-y < minZ) minZ = -y
      return new THREE.Vector3(x, 0.06, -y)
    })
    const line = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(borderPts),
      new THREE.LineBasicMaterial({ color: 0x456070 })
    )
    group.add(line)
  })

  // North compass indicator outside the northeast plot corner
  const arrowGroup = new THREE.Group()
  const nx = (Number.isFinite(maxX) ? maxX : 12) + 5
  const nz = (Number.isFinite(minZ) ? minZ : -12) + 2
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(1.7, 2.0, 28),
    new THREE.MeshBasicMaterial({ color: 0x3b5852, side: THREE.DoubleSide })
  )
  ring.rotation.x = -Math.PI / 2
  const needle = new THREE.Mesh(
    new THREE.ConeGeometry(0.65, 2.2, 4),
    new THREE.MeshBasicMaterial({ color: 0x0b7b60 })
  )
  needle.rotation.x = -Math.PI / 2
  needle.position.z = -0.55
  const labelCanvas = document.createElement('canvas')
  labelCanvas.width = labelCanvas.height = 64
  const lctx = labelCanvas.getContext('2d')
  lctx.fillStyle = '#0b5c49'
  lctx.font = 'bold 42px Inter, Arial, sans-serif'
  lctx.textAlign = 'center'
  lctx.textBaseline = 'middle'
  lctx.fillText('N', 32, 34)
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: new THREE.CanvasTexture(labelCanvas),
    transparent: true
  }))
  sprite.scale.set(2.4, 2.4, 1)
  sprite.position.set(0, 0.4, -3.1)
  arrowGroup.add(ring, needle, sprite)
  arrowGroup.position.set(nx, 0.08, nz)
  group.add(arrowGroup)
}

export function createGroundMapPlane(building, onChange, radius = 90) {
  const z = 18
  const lat = building.lat
  const lng = building.lng
  const n = Math.pow(2, z)
  const tx = Math.floor((lng + 180) / 360 * n)
  const r = lat * Math.PI / 180
  const ty = Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n)
  const url = `https://tile.openstreetmap.org/${z}/${tx}/${ty}.png`

  // Compute exact world meters spanned by this tile at the building's latitude.
  const tileLng0 = tx / n * 360 - 180
  const tileLng1 = (tx + 1) / n * 360 - 180
  const toLat = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) * 180 / Math.PI
  const tileLat0 = toLat(ty + 1)
  const tileLat1 = toLat(ty)
  const [x0, y0] = projectPoint([tileLng0, tileLat0], building)
  const [x1, y1] = projectPoint([tileLng1, tileLat1], building)
  const width = Math.abs(x1 - x0)
  const depth = Math.abs(y1 - y0)
  const cx = (x0 + x1) / 2
  const cz = -((y0 + y1) / 2)

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.98, metalness: 0, transparent: true, opacity: 0.82
  })
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(Math.max(width, radius * 0.6), Math.max(depth, radius * 0.6)), mat)
  plane.rotation.x = -Math.PI / 2
  plane.position.set(cx, 0.01, cz)
  plane.receiveShadow = true

  const loader = new THREE.TextureLoader()
  loader.setCrossOrigin('anonymous')
  loader.load(
    url,
    tex => {
      if (!plane.parent) {
        tex.dispose()
        return
      }
      tex.colorSpace = THREE.SRGBColorSpace
      tex.anisotropy = 4
      mat.map = tex
      mat.needsUpdate = true
      onChange()
    },
    undefined,
    () => { plane.visible = false; onChange() }
  )
  return plane
}

export function applySunState(sun, scene, hemi, hour, target, size) {
  const t = Math.max(0, Math.min(1, (hour - 6.5) / 11)) // 6:30 → 17:30
  const elevation = Math.sin(t * Math.PI) * 1.1 + 0.18 // radians
  const azimuth = (t - 0.5) * Math.PI * 1.05 + 0.45
  const dist = Math.max(size * 2.4, 55)
  sun.position.set(
    target.x + Math.sin(azimuth) * Math.cos(elevation) * dist,
    target.y + Math.sin(elevation) * dist,
    target.z + Math.cos(azimuth) * Math.cos(elevation) * dist
  )
  sun.target.position.copy(target)
  sun.target.updateMatrixWorld()

  // Warmth & sky shift toward morning/late-afternoon golden light
  const warmth = 1 - Math.sin(t * Math.PI)
  const sunColor = new THREE.Color().lerpColors(new THREE.Color('#fff9ef'), new THREE.Color('#ffbe7d'), warmth * 0.85)
  sun.color.copy(sunColor)
  sun.intensity = 1.9 + Math.sin(t * Math.PI) * 0.9

  const skyColor = new THREE.Color().lerpColors(new THREE.Color('#dce9f0'), new THREE.Color('#e8ddd4'), warmth * 0.55)
  scene.background = skyColor
  if (scene.fog) scene.fog.color.copy(skyColor)
  hemi.intensity = 0.72 + Math.sin(t * Math.PI) * 0.28
}

export function disposeObject(root) {
  const geometries = new Set()
  const materials = new Set()
  const textures = new Set()
  root.traverse(obj => {
    if (obj.geometry) geometries.add(obj.geometry)
    if (obj.material) {
      const list = Array.isArray(obj.material) ? obj.material : [obj.material]
      list.forEach(mat => {
        materials.add(mat)
        for (const key of ['map','roughnessMap','bumpMap','normalMap','metalnessMap','emissiveMap']) {
          if (mat[key]) textures.add(mat[key])
        }
      })
    }
  })
  geometries.forEach(g => g.dispose())
  textures.forEach(t => t.dispose())
  materials.forEach(m => m.dispose())
}

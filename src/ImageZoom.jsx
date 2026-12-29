import { useRef, useState } from 'react'
import { LocateFixed, ZoomIn, ZoomOut } from 'lucide-react'

const scales = [1, 1.5, 2, 3, 4, 6, 8]
const initialCamera = { step: 0, x: 0, y: 0 }
const directions = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }

function clampOffset(offset, scale) {
  const limit = (scale - 1) / 2
  return Math.max(-limit, Math.min(limit, offset))
}

export function useImageZoom() {
  const [camera, setCamera] = useState(initialCamera)
  const drag = useRef(null)
  const scale = scales[camera.step]
  const changeZoom = direction => setCamera(previous => {
    const step = Math.max(0, Math.min(scales.length - 1, previous.step + direction))
    const factor = scales[step] / scales[previous.step]
    return { step, x: clampOffset(previous.x * factor, scales[step]), y: clampOffset(previous.y * factor, scales[step]) }
  })
  const panTo = (x, y) => setCamera(previous => ({
    ...previous, x: clampOffset(x, scales[previous.step]), y: clampOffset(y, scales[previous.step])
  }))
  const stopDrag = event => {
    if (drag.current?.pointerId === event.pointerId) drag.current = null
  }
  const viewport = scale > 1 ? {
    tabIndex: 0, role: 'region', 'aria-label': 'Zoomed imagery. Use arrow keys to pan.',
    onKeyDown: event => {
      if (event.target !== event.currentTarget || !Object.hasOwn(directions, event.key)) return
      event.preventDefault()
      const [x, y] = directions[event.key]
      panTo(camera.x + x * 0.1, camera.y + y * 0.1)
    },
    onPointerDown: event => {
      if (!event.isPrimary || event.button !== 0) return
      const { width, height } = event.currentTarget.getBoundingClientRect()
      drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, width, height, startX: camera.x, startY: camera.y }
      event.currentTarget.setPointerCapture(event.pointerId)
    },
    onPointerMove: event => {
      const start = drag.current
      if (start?.pointerId !== event.pointerId) return
      panTo(start.startX + (event.clientX - start.x) / start.width, start.startY + (event.clientY - start.y) / start.height)
    },
    onPointerUp: stopDrag,
    onLostPointerCapture: stopDrag
  } : {}

  return {
    scale, changeZoom, canZoomIn: camera.step < scales.length - 1, reset: () => setCamera(initialCamera),
    viewport,
    style: {
      transform: `translate(${camera.x * 100}%, ${camera.y * 100}%) scale(${scale})`,
      '--inverse-image-zoom': 1 / scale
    }
  }
}

export function ImageZoomControls({ zoom }) {
  return <div className="image-zoom-controls" role="group" aria-label="Image zoom">
    <button type="button" className="button small" aria-label="Zoom out" disabled={zoom.scale === 1} onClick={() => zoom.changeZoom(-1)}><ZoomOut size={16}/></button>
    <output aria-live="polite">{zoom.scale}×</output>
    <button type="button" className="button small" aria-label="Zoom in" disabled={!zoom.canZoomIn} onClick={() => zoom.changeZoom(1)}><ZoomIn size={16}/></button>
    <button type="button" className="button small" disabled={zoom.scale === 1} onClick={zoom.reset}><LocateFixed size={15}/> Reset view</button>
    {zoom.scale > 1 && <small>Drag or use arrow keys to pan.</small>}
  </div>
}

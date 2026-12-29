import { siteOverlaySize } from './satelliteGrid'

export default function SatelliteSiteOverlay({ drawing, label, scale, style }) {
  const { point, outlines } = drawing
  return <div className="imagery-layer satellite-site-overlay" style={style}>
    <svg viewBox={`0 0 ${siteOverlaySize} ${siteOverlaySize}`} role="img" aria-label={label}>
      {outlines.map(({ kind, path }) => <g key={kind}>
        <path className="satellite-outline-halo" d={path} vectorEffect="non-scaling-stroke"/>
        <path className={'satellite-outline ' + kind} d={path} vectorEffect="non-scaling-stroke"/>
      </g>)}
      {point && <g transform={`translate(${point[0]} ${point[1]})`}>
        <g transform={`scale(${1 / scale})`}>
          <path className="satellite-site-leader" d="M0 -9V-55"/>
          <circle className="satellite-site-pin" r="10"/>
          <text className="satellite-site-label" x="0" y="-68" textAnchor="middle">{label}</text>
        </g>
      </g>}
    </svg>
  </div>
}

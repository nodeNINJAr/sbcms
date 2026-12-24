export const RAJUK_MASTERPLAN_URL = 'https://masterplan.rajuk.gov.bd/'
export const RAJUK_SERVICES_BASE = 'https://masterplan.rajuk.gov.bd/server/rest/services/Hosted'

export function rajukPlotUrl({ lat, lng }) {
  const url = new URL(RAJUK_MASTERPLAN_URL)
  url.searchParams.set('longlat', `${lng},${lat}`)
  return url.href
}

/**
 * Public, unauthenticated Web Mercator (EPSG:3857) cached tile layers
 * exposed by RAJUK's ArcGIS Enterprise server.
 *
 * Notes:
 * - ArcGIS cached tiles use /{z}/{y}/{x} order (not OSM's /{z}/{x}/{y}).
 * - All four endpoints are TilesOnly/Tilemap (display only; no feature queries).
 * - Obtain formal authorization from RAJUK before production/commercial use.
 */
export const RAJUK_LAYERS = [
  {
    key: 'dapLanduse',
    label: 'DAP proposed landuse',
    shortLabel: 'DAP landuse',
    service: 'DAP_proposed_landuse',
    url: `${RAJUK_SERVICES_BASE}/DAP_proposed_landuse/MapServer/tile/{z}/{y}/{x}`,
    minZoom: 9,
    maxNativeZoom: 23,
    defaultOpacity: 0.6,
    hint: 'Zoning · z9+'
  },
  {
    key: 'overlayBoundary',
    label: 'Overlay boundaries',
    shortLabel: 'Boundaries',
    service: 'Overlay_Boundary_Tiles',
    url: `${RAJUK_SERVICES_BASE}/Overlay_Boundary_Tiles/MapServer/tile/{z}/{y}/{x}`,
    minZoom: 9,
    maxNativeZoom: 23,
    defaultOpacity: 0.85,
    hint: 'Admin / zones · z9+'
  },
  {
    key: 'transportNetwork',
    label: 'Transport network',
    shortLabel: 'Roads',
    service: 'Transport_Network_Tiles',
    url: `${RAJUK_SERVICES_BASE}/Transport_Network_Tiles/MapServer/tile/{z}/{y}/{x}`,
    minZoom: 13,
    maxNativeZoom: 23,
    defaultOpacity: 0.85,
    hint: 'Roads · z13+'
  },
  {
    key: 'rsMauza',
    label: 'RS Mauza plots',
    shortLabel: 'RS Mauza',
    service: 'RS_Mauza_Tiles_Final',
    url: `${RAJUK_SERVICES_BASE}/RS_Mauza_Tiles_Final/MapServer/tile/{z}/{y}/{x}`,
    minZoom: 16,
    maxNativeZoom: 23,
    defaultOpacity: 0.9,
    hint: 'Plot lines · z16+'
  }
]

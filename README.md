# SBCMS

**Smart Building Monitoring & Compliance System**  
Developed by Sustainable Research & Consultancy Limited (SRCL).

A local demonstration of building monitoring under Rule 28 of the Dhaka Metropolitan Building Rules, 2025. SBCMS uses fictional building and inspection records and has no official RAJUK affiliation. The demonstration checklist covers foundation and plinth, the ground floor, and subsequent approved floors. See the [RAJUK rules and regulations](https://rajuk.portal.gov.bd/pages/static-pages/6922e0df933eb65569e28f3e) and the [Rule 28 reference](https://rmgcode.com/safety/dhaka-imarot-bidhimala-2025/bidhi-28/).

## Run locally

Use Node.js 24 or later. From this folder:

```sh
npm ci
npm run build
npm start
```

Open **http://localhost:4174**. The database and uploads are stored in `data/`, which is created and seeded on first start. Set `SBCMS_DATA` to use a separate data directory, or `PORT` to change the server port. For development run `npm run api` and `npm run dev` in separate terminals, then open the Vite URL. The Vite proxy uses port 4174.

Browse as a guest or choose **Sign in** from the account menu. The sign-in dialog prefills the administrator credentials. Five demonstration inspectors can sign in as `inspector1@sbcms.demo` through `inspector5@sbcms.demo`.

| Demo account | Email | Password |
| --- | --- | --- |
| Administrator | admin@sbcms.demo | SBCMS2025! |
| Inspector 1 | inspector1@sbcms.demo | SBCMS2025! |

Administrators can manage users, workspace settings and simulated government checks. Inspectors can manage building records and evidence. Viewers and guests can browse the demonstration data. The default listener is loopback and the included credentials and public demo reads are intended for local use.

## Walk through a field case

Run `npm run build` followed by `npm run demo` to open a separate demo at **http://localhost:4175**. It seeds `data/demo/` on first launch. The standard workspace at `data/` keeps its existing records.

1. Open **Inspections** and filter by **Overdue** or assigned inspector.
2. Find **BW-011 · Civic Square** in **Compliance**. Its field visit supports a confirmed demonstration case with an overdue corrective deadline and a linked follow-up.
3. Open the follow-up from the case, record a passed visit with observations and photos, then complete the reinspection and resolve the case. The case retains the links to both visits and appears in the printable report.
4. To exercise a suspected case, open **BW-003** in **Deviation Analysis**, create a potential case, and link a completed visit that recorded a finding to confirm it. Record corrective action and its due date when confirming.

## Modules

| Workspace | Analysis and reporting | Building records | Simulation and administration |
| --- | --- | --- | --- |
| Dashboard | Remote Sensing | Permits | Drone Analysis |
| GIS Monitoring | Deviation Analysis | Approved Plans | AI Detection |
| Building Registry | Compliance | Construction Progress | 3D Visualization |
| Floor-wise Inspections | Reports | Evidence Library | Integrations |
| | | | User Management |
| | | | Settings |

The initial dataset contains 30 Dhaka buildings, five inspectors, 60 inspection records, 10 potential deviations and three separately labeled confirmed demonstration violations. Open a building dossier to navigate to its records. Use GIS layers to see plot boundaries and footprints, and choose Distance or Area to measure by clicking points. Open `BW-003` in Deviation Analysis to see a sample plot encroachment. The report print dialog supports printing and saving to PDF.

OpenStreetMap tiles and optional RAJUK Masterplan / DAP overlays require internet access. Map markers, geometry, area and distance calculations are local. In **GIS Monitoring** and **Deviation Analysis**, open **Layers** (or click **DAP**) to toggle four public, display-only ArcGIS cached tile services from [masterplan.rajuk.gov.bd](https://masterplan.rajuk.gov.bd/) (`/{z}/{y}/{x}`, `EPSG:3857`): `DAP_proposed_landuse` (z9+), `Overlay_Boundary_Tiles` (z9+), `Transport_Network_Tiles` (z13+) and `RS_Mauza_Tiles_Final` (z16+). All overlays default to off, render beneath building footprints and markers, and fall back gracefully if unavailable. In **GIS Monitoring**, click **Inspect** on the map to query live public RAJUK administrative boundaries (`Hosted/dhaka_geoPoly_3857/FeatureServer/0`: division, district, city corporation, upazila/thana, ward and geocodes). Click **RS Plot** (or any plot polygon) to resolve the RS boundary at that point and view Plot No, RS Dag, Khatian, JL No, Sheet No, land use, FAR, road width, area (`m²` / katha / decimal) and all raw attributes. The **Mouza & Plot** tab includes clearly-labeled fictional demo RS plots and accepts an imported authorized cadastral GeoJSON file, which takes precedence over demo plots. The public `RS_Mauza_Tiles_Final` overlay is a display-only raster cache with no clickable attributes; live `rajuk_db` plot queries require an authorized RAJUK token. Obtain formal RAJUK permission before production use. The remote sensing comparison uses paired illustrative images shared across sites. Satellite, drone, AI and government workflows use local simulation adapters. 3D visualization uses a WebGL-capable browser.

In **GIS Monitoring**, click a location with **RAJUK RS Mauza**, **DAP**, or **RS Plot** active. The **DAP proposed landuse** and **RS Mauza plots** checkboxes in **Layers** also enable click-to-open. When RAJUK finds a parcel, its viewer opens the official popup beside the map. Expand **DAP Landuse Information** to view the parcel's land-use details.

## Code structure and API

- `src/` contains the React, Tailwind, Leaflet, Recharts and Three.js interface.
- `server/store.js` owns SQLite records, users and sessions. Building records share a central building ID.
- `server/spatial.js` calculates footprint areas, overlap, expansion and encroachment using Turf.js. Reported setback distances are demonstration measurements.
- `server/services.js` defines the simulation adapters and their persisted response shape.
- `server/index.js` exposes REST endpoints for buildings, scoped records, inspection evidence, analyses, integrations, session and user management. `server/validation.js` validates data and case transitions.

Key endpoints include `GET /api/buildings`, `GET /api/buildings/:id` for a dossier, `GET /api/buildings/:id/deviation`, `POST /api/buildings/:id/records/:table`, `POST /api/buildings/:id/models`, `DELETE /api/models/:id`, and `POST /api/buildings/:id/analyses/:type`. Create or update inspection and plan attachments with multipart form data with a JSON `record` field and up to six `files` of 30 MB each. Upload a binary glTF 2.0 (`.glb`, up to 60 MB) 3D model using multipart field `model` and optional `title`. Stored files are served through `GET /api/evidence/:id`.

Run `npm test` for geometry and end-to-end API tests using a temporary SQLite database.

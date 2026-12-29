# Smart Structure

**Building Monitoring & Compliance**
Developed by Sustainable Research & Consultancy Limited (SRCL).

A local demonstration of building monitoring under Rule 28 of the Dhaka Metropolitan Building Rules, 2025. Smart Structure uses fictional building and inspection records and has no official RAJUK affiliation. The demonstration checklist covers foundation and plinth, the ground floor, and subsequent approved floors. See the [RAJUK rules and regulations](https://rajuk.portal.gov.bd/pages/static-pages/6922e0df933eb65569e28f3e) and the [Rule 28 reference](https://rmgcode.com/safety/dhaka-imarot-bidhimala-2025/bidhi-28/).

## Run locally

Use Node.js 24 or later. From this folder:

```sh
npm ci
npm run build
npm start
```

Open **http://localhost:4174**. The database and uploads are stored in `data/`, which is created and seeded on first start. Set `SBCMS_DATA` to use a separate data directory, or `PORT` to change the server port. For development run `npm run api` and `npm run dev` in separate terminals, then open the Vite URL. The Vite proxy uses port 4174.

Sign in to open the workspace. Five demonstration inspectors can sign in as `inspector1@sbcms.demo` through `inspector5@sbcms.demo`.

| Demo account | Email | Password |
| --- | --- | --- |
| Administrator | admin@sbcms.demo | SBCMS2025! |
| Inspector 1 | inspector1@sbcms.demo | SBCMS2025! |

Administrators can manage users, workspace settings and simulated government checks. Inspectors can manage building records and evidence. Signed-in viewers have read-only access. The default listener is loopback and the credentials above are for the local demo. The separate demo map at `/#embed` serves a limited public feed.

### Private service workspace

Start with `SBCMS_SERVICE_MODE=1` and point `SBCMS_DATA` to a separate directory. For the first start, set `SBCMS_ADMIN_EMAIL` and `SBCMS_ADMIN_PASSWORD` with a password of at least 12 characters. The service workspace starts with that administrator account and an empty building registry. It requires sign-in for building records, evidence, reports, and maps. Keep service mode enabled when reopening its database. Use service mode when serving a workspace on a non-loopback address. To publish the demo workspace instead, set `SBCMS_PUBLIC_DEMO=1` and leave service mode off; anyone with the URL can then sign in with the demo accounts above.

## Submit and approve an inspection

1. Sign in as an **Inspector**, open **Inspections**, and record the visit outcome, checklist, observations, and any attachments. Use **Link existing survey evidence** to include saved remote sensing images or drone reviews from the building. Open the saved visit and choose **Submit for approval**.
2. Sign in as the demo **RAJUK Administrator** and open **Inspection Approvals**. Choose **Review visit** to check the report and its evidence.
3. Choose **Approve inspection** or **Request changes** with a note. The assigned inspector can edit and resubmit a returned report. Submitted and approved visits are read-only, including their survey links.
4. In **Reports**, print the approved visits and their linked evidence. A compliance decision appears in the final report once its required visits are approved.

## Walk through a field case

Run `npm run build` followed by `npm run demo` to open a separate demo at **http://localhost:4175**. It seeds `data/demo/` on first launch. The standard workspace at `data/` keeps its existing records.

1. Open **Inspections** and filter by **Overdue** or assigned inspector.
2. Find **BW-011 · Civic Square** in **Compliance**. Its field visit supports a confirmed demonstration case with an overdue corrective deadline and a linked follow-up.
3. Have the assigned inspector submit the linked verification visit for administrator approval. Record and approve a separate passed follow-up visit before resolving the case. Both visits appear in the printable report.
4. To exercise a suspected case, open **BW-003** in **Deviation Analysis**, create a potential case, and link an administrator-approved visit that recorded a finding to confirm it. Record corrective action and its due date when confirming.

## Review remote sensing and drone imagery

Sign in as an inspector or administrator. In **Remote Sensing**, add dated baseline and current images. In **Drone Analysis**, upload a current orthomosaic with an optional baseline and height from the survey report. Reopen any saved review from **Review History**. Add a WGS84 extent for a north-up current image to place it beneath the recorded site footprints on the map. Uploaded imagery is visible to signed-in workspace accounts.

In **Drone Analysis**, choose **Add video comparison** for two dated MP4 or WebM clips up to 120 MB each. Use the shared playback and timeline to compare the flights. Saved comparisons appear in **Review History**.

In **Drone Analysis**, choose **Record height measurement** and enter drone or field survey elevations for the ground and the roof or top slab using the same vertical datum. The workspace calculates the height above ground and compares it with the previous dated reading at the same reference point and datum. When both readings include uncertainty, the measured difference must exceed their combined uncertainty to flag a height change. Link saved readings to inspections as survey evidence.

In **Remote Sensing**, choose **Satellite calendar** to browse available Copernicus Sentinel-2 captures over the project. Pick a baseline and a later capture, then save a visual assessment of **Possible construction activity**, **No visible change**, or **Inconclusive**. The archive provides 10 m imagery through Element 84 Earth Search for site-level screening.

To end satellite monitoring, submit a passed **Final completion** inspection for RAJUK administrator approval. In **Building Registry**, set the construction status to **Completed** and select the approved inspection. The calendar ends on the recorded completion date, which defaults to the inspection date.

## Follow up on project records

**Construction Progress** shows the latest manual estimate and the number of verified inspection stages. Use **Log progress** to save a dated estimate and notes. A required stage, including **Final completion**, counts once when a passed inspection for that stage receives administrator approval.

Open **Project Timeline** from a building dossier to browse dated permits, plans, progress, inspections, and survey evidence. Each event links to its source workspace. The **Exception Queue** flags overdue visits, submissions awaiting approval, and the latest survey reading above the current approved height at each measurement point and datum. Administrators can assign follow-up. Assignees can update its status and record a resolution note.

An inspection submission saves a version of the outcome, checklist, observations, evidence links, and approved plan details. Review the approved plan beside the findings. After a correction request, compare the resubmission with an earlier version. Version comparison is available for submissions recorded after this feature was enabled.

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

OpenStreetMap tiles and optional RAJUK Masterplan / DAP overlays require internet access. Map markers, geometry, area and distance calculations are local. In **GIS Monitoring** and **Deviation Analysis**, open **Layers** (or click **DAP**) to toggle four public, display-only ArcGIS cached tile services from [masterplan.rajuk.gov.bd](https://masterplan.rajuk.gov.bd/) (`/{z}/{y}/{x}`, `EPSG:3857`): `DAP_proposed_landuse` (z9+), `Overlay_Boundary_Tiles` (z9+), `Transport_Network_Tiles` (z13+) and `RS_Mauza_Tiles_Final` (z16+). All overlays default to off, render beneath building footprints and markers, and fall back gracefully if unavailable. In **GIS Monitoring**, click **Inspect** on the map to query live public RAJUK administrative boundaries (`Hosted/dhaka_geoPoly_3857/FeatureServer/0`: division, district, city corporation, upazila/thana, ward and geocodes). Click **RS Plot** (or any plot polygon) to resolve the RS boundary at that point and view Plot No, RS Dag, Khatian, JL No, Sheet No, land use, FAR, road width, area (`m²` / katha / decimal) and all raw attributes. The **Mouza & Plot** tab includes clearly-labeled fictional demo RS plots and accepts an imported authorized cadastral GeoJSON file, which takes precedence over demo plots. The public `RS_Mauza_Tiles_Final` overlay is a display-only raster cache with no clickable attributes; live `rajuk_db` plot queries require an authorized RAJUK token. Obtain formal RAJUK permission before production use. The imagery workspaces include a shared sample pair and accept site-specific uploads. Satellite, drone, AI and government simulations use local adapters. 3D visualization uses a WebGL-capable browser.

In **GIS Monitoring**, click a location with **RAJUK RS Mauza**, **DAP**, or **RS Plot** active. The **DAP proposed landuse** and **RS Mauza plots** checkboxes in **Layers** also enable click-to-open. When RAJUK finds a parcel, its viewer opens the official popup beside the map. Expand **DAP Landuse Information** to view the parcel's land-use details.

## Code structure and API

- `src/` contains the React, Tailwind, Leaflet, Recharts and Three.js interface.
- `server/store.js` owns SQLite records, users and sessions. Building records share a central building ID.
- `server/spatial.js` calculates footprint areas, overlap, expansion and encroachment using Turf.js. Reported setback distances are demonstration measurements.
- `server/services.js` defines the simulation adapters and their persisted response shape.
- `server/index.js` exposes REST endpoints for buildings, scoped records, inspection evidence, analyses, integrations, session and user management. `server/validation.js` validates data and case transitions.

Key endpoints include `GET /api/buildings`, `GET /api/buildings/:id` for a dossier, `GET /api/buildings/:id/deviation`, `POST /api/buildings/:id/records/:table`, `POST /api/buildings/:id/models`, `DELETE /api/models/:id`, and `POST /api/buildings/:id/analyses/:type`. Create or update inspection and plan attachments with multipart form data with a JSON `record` field and up to six `files` of 30 MB each. Upload a binary glTF 2.0 (`.glb`, up to 60 MB) 3D model using multipart field `model` and optional `title`. Stored files are served through `GET /api/evidence/:id`.

Run `npm test` for geometry and end-to-end API tests using a temporary SQLite database.

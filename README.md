# vaporwave

A one-page, lite version of my portfolio with a vaporwave look. No case study pages: the full portfolio is at https://igneousid.github.io/IanSmith_Portfolio/.

Live: https://igneousid.github.io/vaporwave/

Static site, no build step. GitHub Pages serves the files as they are. three.js 0.170.0 loads from jsDelivr through the `importmap` in `index.html`.

| File | What it does |
| --- | --- |
| `index.html` | All the text. Edit copy here. |
| `css/style.css` | Colours (variables at the top), type and layout. |
| `js/scene.js` | The 3D stage: grid floor, striped sun, wireframe mountains, marble column, holographic crystal, and one orbiting object per project. |
| `js/app.js` | Intro wording per resume, and the link between the project cards and the 3D scene. |
| `resume.pdf` | Resume linked from the page. |
| `img/og.png` | Link preview image. |

## Interaction

- Drag the scene to spin the orbit. Scrolling the page speeds up the grid like a warp.
- Click an orbiting object or its tag to bring that project forward and highlight its card.
- Click the crystal to jump to the next project. Press and hold it to charge it, then let go: it bursts into shards that spring back, with a shockwave across the floor.
- Scroll the cards: the card in the middle of the screen turns the orbit to its project. Back at the top, the orbit drifts again.
- Click a card to turn the orbit to it. With a mouse, cards tilt toward the cursor with a holographic sheen.
- With a mouse, drag any window by its title bar. Double-click the bar to send it home.
- Secret: type "aesthetic" (or triple-click/tap the name) for ａｅｓｔｈｅｔｉｃ mode. Do it again to leave.
- Respects reduced motion (no tilt, no idle motion). Without WebGL the page is text only.

Files: `js/fx.js` holds the window drag, card tilt and aesthetic mode.

## Links from each resume

Add `?from=ps` (default), `?from=ux` or `?from=pm` to change the role line and headline.

## Topo Drive (`topo/`)

Drive a 4x4 over real topographic maps. The car cuts the ground flat; contours bunch up beside the lane. Live at https://igneousid.github.io/vaporwave/topo/.

| Control | Keyboard | Gamepad | Touch / mouse |
| --- | --- | --- | --- |
| Drive and steer | WASD or arrows | Triggers, left stick | Drag anywhere |
| Drift | Space | A | Drift button (touch) |
| Boost | Shift | B or RB | Boost button (touch) |
| Change view: map, relief, chase | V | Y | View |
| Change ink: survey, vaporwave | C | X | Ink |
| Choose car and color | G | | Car |
| Restore the land | R | Start | Restore land |
| Next sheet | M | Back | Sheet names |
| Zoom | | | Mouse wheel |

Cars: a generic 4x4, a Mazda5 (second generation, starts white) and a Mazda3 hatchback (fourth generation, starts black). Each keeps its own color, saved in the browser.

**My maps** adds a map of any place between 80° S and 80° N. Search or type a latitude and longitude, move the frame, name it, and build. It takes about 10 to 60 seconds. Maps are saved in that browser only (IndexedDB). The page address of a saved map is a link: anyone who opens it gets the same map built in their own browser. If the OpenStreetMap servers are busy, the map is saved with contours only, and **Get details** in the list tries again.

Link to a sheet with `#teton`, `#yosemite`, `#chisos` or `#sthelens`.

| File | What it does |
| --- | --- |
| `js/main.js` | Views, ink colours, collar, frame loop. |
| `js/terrain.js` | Contour shader and the mask the car stamps flat. `CUT` sets lane and shoulder width. |
| `js/car.js` | Driving physics. |
| `js/models.js` | The 4x4, Mazda5 and Mazda3. `CARS` sets each default color and how it drives. |
| `js/letters.js` | Map lettering; each character can be knocked loose. |
| `js/input.js` | Keyboard, gamepad and drag stick. |
| `js/data.js` | Loads map packs; UTM and lat/long. |
| `js/maps.js` | The My maps window: search, frame picker, saved list, shared links. |
| `js/survey.js` | Builds a map in the browser from elevation tiles and OpenStreetMap. |
| `js/store.js` | Saves maps in IndexedDB. |
| `data/` | One height file (`.bin`) and one vector file (`.json`) per map. |
| `tools/build_maps.py` | Rebuilds `data/` from USGS sources. Add a map in `MAPS`, then add its id to `SHEETS` in `js/main.js` and a button in `topo/index.html`. |

Built maps: elevation from AWS Terrain Tiles, search from Nominatim, map data from Overpass, © OpenStreetMap contributors.

Printed sheets: USGS 7.5-minute topo vector sheets, USGS GNIS names, and USGS 3DEP elevation through AWS Terrain Tiles. The large area titles are placed by hand.

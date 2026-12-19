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

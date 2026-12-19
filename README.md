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

- Drag the scene to spin the orbit.
- Click an orbiting object or its tag to bring that project forward and highlight its card.
- Click the crystal to jump to the next project.
- Click a card to turn the orbit to it.
- Respects reduced motion. Without WebGL the page is text only.

## Links from each resume

Add `?from=ps` (default), `?from=ux` or `?from=pm` to change the role line and headline.

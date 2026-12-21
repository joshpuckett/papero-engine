# Papero Engine

The TypeScript behind [Papero](https://papero.dev). It takes a scan or a photo of a page and returns a new canvas with straighter text, more even margins and fewer shadows. It runs in your browser, with no network calls or machine learning models.

**[Try the demo](https://papero.dev/engine)** · [Download the source](https://github.com/joshpuckett/papero-engine/archive/refs/heads/main.zip) · [Read the entry point](src/index.ts)

| Original | Restored |
| :--: | :--: |
| ![Violet flowers on a page surrounded by the dark scanner bed](examples/floral.webp) | ![The same flowers centered on the original cream paper](examples/floral-restored.webp) |
| ![A tilted plate of butterflies inside an open book](examples/vivarium.webp) | ![The plate isolated from its surroundings with its caption intact](examples/vivarium-restored.webp) |

Both examples use the defaults. The paper keeps its color. You can turn up contrast or reduce yellowing separately.

## Try it locally

Download and unzip the repository. Open [index.html](index.html) in a browser, choose **Open image**, and drag the divider. You can disconnect from the internet first. When opened directly from disk, the two built-in examples use saved results because browsers restrict reading neighboring files. Images you choose always run through the engine.

## Restore a page

Copy [src](src) into a TypeScript project with a bundler. Start with a readable, opaque 2D canvas. The original stays intact.

```ts
import { restorePage } from './src/index'

const restored = restorePage(original)
document.body.append(restored)
```

For a plain HTML page, load the included [engine.js](engine.js) with a script tag and call `Papero.restorePage(original)`. There are no runtime dependencies.

```ts
// Tone controls use a 0–100 scale. These are optional.
const brighter = restorePage(original, { contrast: 30, deyellow: 45 })

// A manual correction replaces the measured angle and horizontal shift.
// Positive angles rotate clockwise. Positive shifts move the print right.
const adjusted = restorePage(original, {}, { angle: -0.8, shift: 2 })
```

See [defaults](src/defaults.ts) for the complete settings. Angles are in degrees and shifts use a percentage of the page width.

## Match margins across pages

A title page and a page of running text need different treatment. Measure each scan first so the engine can group similar pages and pick a common layout.

```ts
import { analyzePage, defaults, register, restore } from './src/index'

// pages is an array of HTMLCanvasElements.
const measurements = pages.map(analyzePage)
const sizes = pages.map(({ width, height }) => ({ width, height }))
const layouts = register(measurements, sizes)

const results = pages.map((page, i) =>
  restore(page, measurements[i], defaults, {}, layouts[i])
)
```

For large jobs, keep the measurements and reload one original at a time for rendering. These calls are synchronous. The demo limits its working canvas to 2,048 pixels on the long edge.

## How it works

1. **Find the paper.** [Paper sampling](src/paper.ts) estimates the color, texture and lighting of the sheet. On a desk photo, [sheet detection](src/sheet.ts) looks for the four edges.
2. **Find level.** [Alignment](src/alignment.ts) tries small rotations on a copy up to 1,440 pixels wide or tall. Edges along rows of type line up most strongly near the correct angle. [Printed rules](src/rules.ts) and [illustration frames](src/plate.ts) provide other clues.
3. **Set the margins.** [Registration](src/registration.ts) compares pages with similar proportions and print areas. It uses the middle measurements of each group and reserves room for marks outside the main text block.
4. **Render from the original.** [Restoration](src/restoration.ts) places the page. [Projection](src/projection.ts) corrects perspective, [cleanup](src/clean.ts) softens shadows and [tone controls](src/tone.ts) adjust the ink and paper.

The engine works best on one flat page at a time. A cropped edge, a curved spread or a full-bleed illustration can leave too few clues. Check the `review` flag returned by `analyzePage` when deciding which results to inspect. Keep the originals. Cropping is not redaction.

## Scope and source

This repository covers page restoration. [Papero](https://papero.dev) also handles PDF decoding, worker scheduling, the editor and PDF export. To use the engine with a PDF, render each page to a canvas first.

Please [open an issue](https://github.com/joshpuckett/papero-engine/issues) with a description of any problem. Only attach pages you have permission to share.

To rebuild the optional browser script from source with esbuild installed, run

```sh
esbuild src/index.ts --bundle --format=iife --global-name=Papero --target=es2022 --outfile=engine.js
```

## Credits

Code © 2026 Josh Puckett, released under the [MIT license](LICENSE).

The examples use public domain scans from Wellcome Collection, [The Floral Album](https://wellcomecollection.org/works/gy2sk9rb) by Benjamin Maund and [The Butterfly Vivarium](https://wellcomecollection.org/works/hmxtudqh) by Henry Noel Humphreys. Each pair shows a resized scan and the engine’s output.

# holst-export

[Русская версия](README.ru.md)

Export a public [Holst](https://app.holst.so) whiteboard to formats where links are clickable and text can be selected and searched.
Holst renders boards with WASM on a `<canvas>`, so nothing on the page can be copied. This tool fetches the board data
and rebuilds the board as plain HTML.

## Output

Everything goes to `out/<board-name>/`:

- `index.html` - interactive viewer: pan and zoom (mouse wheel, pinch, buttons), a list of frames (click to fly to a frame),
  text search with highlighting and jump-to-match, and a "Links" panel. Text is real text, links are `<a href target="_blank" rel="noopener">`.
- `pdf/NN-<frame>.pdf` - one PDF per top-level frame, with clickable links.
- `board.pdf` - all frames in one file, one page per frame (several pages for very tall frames).
- `links.md` - all links grouped by frame.
- `assets/` - images and fonts (with `--single-file` they are embedded into `index.html` instead).

## Installation

Requires Node.js 18+ and Google Chrome (or Chromium: `npx playwright-core install chromium`).

```
git clone https://github.com/AndreyQuantum/holst-export.git
cd holst-export
npm install
```

## Usage

```
npx holst-export https://app.holst.so/share/b/<uuid> [-o out] [--single-file] [--no-pdf] [--from-bin file.bin] [--title "Title"]
```

- `-o`, `--out` - output folder, `./out` by default.
- `--single-file` - a single portable `index.html` with images and fonts inlined as data URIs.
- `--no-pdf` - only HTML and `links.md`.
- `--from-bin` - read the board data from a saved file (a Yjs snapshot) instead of fetching it from Holst. Images are still downloaded.
  The title comes from `--title` or from the root frame.
- `--title` - board title, used with `--from-bin`.

Exit codes: `0` - done; `1` - error; `2` - done, but some images could not be downloaded (after retries).
In that case the export links those images to the Holst storage instead, so they show up only when online, and the tool lists them. Run the export again.

Tests: `npm test` (no network needed).

CLI messages are in Russian.

## How it works

A headless browser opens the board link, and the tool intercepts the single binary response `/gapi/hud/download/...`.
It is a Yjs update (V2 encoding) with two maps, `objects` and `documents`. Rich text is stored as nested `Y.XmlText` nodes,
and links are nodes with `type: link`. Plain URLs in text are turned into links automatically.

Board coordinates and sizes are used as CSS pixels. Font size is `fontSize` in board units for `shape`
and `14 * textScale` for `simple-text`, with a line height of 1.47. These values were checked against screenshots of a real board:
line widths differ by less than 1%.

PDF: the page size equals the frame size in pixels at scale 1, plus a header with the frame title. Frames wider than 18,000 px
are scaled down to fit. Frames taller than 17,780 px (the Chromium limit of 200 inches) are split into several pages
along the gaps between objects.

## Limitations

- The board must be available via a public share link. Boards that require sign-in are not supported.
- Only frames, shapes, text, images and arrows are supported. Other object types (sticky notes, task cards, drawings, etc.) are skipped.
- Arrows are approximate (Bezier curves through the control points), and arrow labels are not rendered.
- Holst may shrink text to fit inside fixed-size shapes. Here such text can overflow, and the shape clips it at its border.
- Object rotation is assumed to be in radians. It is untested, because all objects on the reference board have zero rotation.
- Images are used as is, without cropping (`cropTransform` is not applied).
- Bold text is synthesized by the browser, because Holst does not ship separate bold font files.
- The data format is undocumented and may change.

// SPDX-License-Identifier: AGPL-3.0-only
// The sheets of a project as a picture: drawn by the same code as in the editor (frontend/src/features/project/sheetDrawing.jsx, built into
// server/drawing by `npm run build` of the frontend) and made into a PNG with resvg, with the font of the PDF.
import {existsSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {Resvg} from '@resvg/resvg-js'

const BUNDLE = new URL('../../drawing/sheetDrawing.js', import.meta.url),
    FONTS = ['Regular', 'Bold', 'Italic', 'BoldItalic'].map((style) => fileURLToPath(new URL(`../../../frontend/src/fonts/Arimo-${style}.ttf`, import.meta.url)))
/** {drawingOf} of the bundle, or null when the frontend is not built yet. */
export const drawing = existsSync(BUNDLE) ? await import(BUNDLE) : null

/** A drawing (SVG text) as PNG bytes, `width` pixels wide on white paper. */
export const pngOf = (svg, width) =>
    new Resvg(svg, {background: '#fff', fitTo: {mode: 'width', value: width}, font: {fontFiles: FONTS, loadSystemFonts: false, defaultFontFamily: 'Arimo', sansSerifFamily: 'Arimo'}}).render().asPng()

/** The drawing with only a part of the sheet (mm) in view. */
export const partOf = (svg, {x, y, width, height}) => svg.replace(/viewBox="[^"]*"/, `viewBox="${x} ${y} ${width} ${height}"`)

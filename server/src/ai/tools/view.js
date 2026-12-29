// SPDX-License-Identifier: AGPL-3.0-only
// The tool that shows a sheet as it is printed: an assistant sees what the user sees, and can check what it drew.
import {drawing, partOf, pngOf} from '../drawing.js'
import {Refused} from '../work.js'
import {PROJECT, READ, text} from './circuits.js'

const SCHEMAS = {een: 'one_wire', sit: 'plan', wire: 'wiring', legend: 'legend'}

export const viewTools = [
    {
        name: 'view_sheet',
        title: 'Look at a printed sheet',
        description: 'A picture of a sheet as it is printed and as the inspector gets it: eendraadschema, situatieschema, bedradingsschema or legend. Look at it after drawing or changing something, and correct what is on top of each other or in the wrong place. Without a sheet: the list of the sheets. part: only a piece of the sheet, larger ({x, y, width, height} in mm from the top left; an A4 sheet is 297 x 210). format svg: the drawing as text, for a file.',
        input: {
            properties: {
                ...PROJECT,
                sheet: {type: ['integer', 'string'], description: 'The number of the sheet, or the name or id of a page (its first sheet)'},
                part: {type: 'object', properties: {x: {type: 'number', minimum: 0, maximum: 420}, y: {type: 'number', minimum: 0, maximum: 297}, width: {type: 'number', minimum: 10, maximum: 420}, height: {type: 'number', minimum: 10, maximum: 297}}, required: ['x', 'y', 'width', 'height'], additionalProperties: false},
                pixels: {type: 'integer', minimum: 400, maximum: 3000, default: 1500, description: 'The width of the picture'},
                format: {type: 'string', enum: ['png', 'svg'], default: 'png'},
            },
            required: ['project_id'],
        },
        annotations: READ,
        run({project_id: id, sheet, part, pixels = 1500, format = 'png'}, work) {
            if (!drawing) throw new Refused('this installation cannot draw sheets: the frontend was not built (npm run build)')
            const {document, version} = work.project(id),
                {sheets, svg} = drawing.drawingOf({project: document, symbols: work.symbolsOf(work.user), language: work.language}),
                list = sheets.map(({number, schema, name}) => ({number, schema: SCHEMAS[schema], name}))
            if (sheet === undefined) return {version, sheets: list}
            const wanted = text(sheet).toLowerCase(),
                pages = [...document.een, ...document.sit, ...(document.wire || [])],
                page = pages.find((candidate) => candidate.id === text(sheet) || text(candidate.name).toLowerCase() === wanted),
                index = sheets.findIndex((candidate) => String(candidate.number) === wanted || (page && candidate.page === page.id) || candidate.name.toLowerCase() === wanted)
            if (index < 0) throw new Refused(`no sheet "${sheet}". There is: ${list.map(({number, name}) => number + ' ' + name).join(', ')}`)
            const whole = svg(index),
                shown = part ? partOf(whole, part) : whole,
                info = {version, ...list[index], width_mm: sheets[index].width, height_mm: sheets[index].height}
            if (format === 'svg') return {...info, svg: shown}
            return {content: [{type: 'image', data: pngOf(shown, pixels).toString('base64'), mimeType: 'image/png'}, {type: 'text', text: JSON.stringify(info)}], structuredContent: info, isError: false}
        },
    },
]

// SPDX-License-Identifier: AGPL-3.0-only
// A board on paper, to hang in its door: the front with every device on its place, and beside it what every output of the modules switches. An A4 sheet
// on its side, A3 for a board with more than 24 modules on a row. Not part of the file for the inspection.
import {t} from '../../i18n/translate.js'
import {cabinetsOf, countedPlace, devicesOf, modelOf, modulesOf} from '../../model/cabinets.js'
import {CABINET_COLOURS, cabinetWorld, describeLoads, deviceView, legendOf} from '../../model/cabinetView.js'
import {sheetSizeOf} from '../../model/planPaper.js'
import CabinetDrawing, {drawingSize, wrapped} from './CabinetDrawing.jsx'

const EDGE = 8,
    HEAD = 17,
    LIST = {a4: 76, a3: 118}
/** The text of a colour in the legend. */
export const legendText = (entry, mode) => entry.label || (mode === 'phase' ? entry.key : t(`cabinets.legend.${mode}.${entry.key}`))

/** Every output of a board that is in use: [{module, place, code, text}], in the order of the rails. */
const outputLines = (world, cabinet) =>
    devicesOf(cabinet).flatMap((device) => {
        const view = deviceView(world, cabinet, device),
            {row, place} = countedPlace(device)
        return view.outputs
            .filter((output) => !output.free)
            .map((output, index) => ({first: index === 0, module: view.name || device.type || '', place: row ? `${row}.${place}` : '–', code: output.code, colour: output.colour, text: (describeLoads(output.loads, 3) || output.name) + (output.unsure && !output.name.includes('?') ? ' ?' : '')}))
    })

export default function CabinetSheet({project, cabinet, mode = 'kind', world = cabinetWorld(project)}) {
    const paper = modulesOf(cabinet) > 24 ? 'a3' : 'a4',
        {width, height} = sheetSizeOf(paper),
        lines = outputLines(world, cabinet),
        beside = lines.length ? LIST[paper] : 0,
        front = drawingSize(cabinet),
        scale = Math.min((width - 2 * EDGE - beside) / front.width, (height - HEAD - 2 * EDGE - 8) / front.height),
        model = modelOf(cabinet),
        legend = legendOf(world, cabinet, mode),
        left = EDGE + front.width * scale + 5,
        // as many columns as fit beside the drawing, and lines as high as there is room for
        room = height - HEAD - EDGE - 6,
        columns = Math.max(1, Math.min(2, Math.floor((width - EDGE - left) / 58))),
        perColumn = Math.ceil(lines.length / columns),
        step = Math.min(4.6, room / Math.max(1, perColumn)),
        column = (width - EDGE - left) / columns,
        font = Math.min(2.9, step * 0.72)
    let legendAt = EDGE
    return (
        <svg className="sheet cabinet-sheet" viewBox={`0 0 ${width} ${height}`} fontFamily="Arimo, Helvetica, Arial, sans-serif" fontWeight="400">
            <rect width={width} height={height} fill="#fff" />
            <text x={EDGE} y={EDGE + 5} fontSize="6" fontWeight="700" fill="#1c2430">
                {cabinet.name}
            </text>
            <text x={width - EDGE} y={EDGE + 5} fontSize="3.2" textAnchor="end" fill="#5b6b80">
                {[project.name, cabinet.place, model && `${model.brand} ${model.name}`, t('cabinets.layout', {rows: cabinet.rows, modules: cabinet.fields.join(' + ')})].filter(Boolean).join(' · ')}
            </text>
            {legend.map((entry) => {
                const text = legendText(entry, mode),
                    x = legendAt
                legendAt += text.length * 1.75 + 9
                return (
                    <g key={entry.key}>
                        <rect x={x} y={EDGE + 9} width="3.2" height="3.2" rx=".6" fill={entry.colour} />
                        <text x={x + 4.6} y={EDGE + 11.7} fontSize="3" fill="#1c2430">
                            {text}
                        </text>
                    </g>
                )
            })}
            <g transform={`translate(${EDGE} ${HEAD + 6}) scale(${scale})`}>
                <CabinetDrawing world={world} cabinet={cabinet} mode={mode} />
            </g>
            {lines.map((line, index) => {
                const at = Math.floor(index / perColumn),
                    x = left + at * column,
                    y = HEAD + 9 + (index % perColumn) * step
                return (
                    <g key={index} fontSize={font} fill="#1c2430">
                        {line.first && <path d={`M${x} ${y - step * 0.72}H${x + column - 3}`} stroke="#c5ccd6" strokeWidth=".2" />}
                        {(line.first || index % perColumn === 0) && (
                            <text x={x} y={y} fontWeight="700">
                                {wrapped(line.module, 11, 1)[0]}
                            </text>
                        )}
                        <text x={x + 18.5} y={y} fontWeight="700" fill={CABINET_COLOURS[line.colour]}>
                            {line.code}
                        </text>
                        <text x={x + 26} y={y}>
                            {wrapped(line.text, Math.floor((column - 28) / (font * 0.52)), 1)[0]}
                        </text>
                    </g>
                )
            })}
        </svg>
    )
}

/** Every board of a project on a sheet of its own (`only`: the id of one of them), to print or to make a PDF of. */
export function CabinetSheets({project, only = null, mode, className = 'export'}) {
    const world = cabinetWorld(project)
    return (
        <div className={className}>
            {cabinetsOf(project)
                .filter((cabinet) => !only || cabinet.id === only)
                .map((cabinet) => (
                    <CabinetSheet key={cabinet.id} project={project} cabinet={cabinet} mode={mode} world={world} />
                ))}
        </div>
    )
}

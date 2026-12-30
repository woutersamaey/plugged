// SPDX-License-Identifier: AGPL-3.0-only
// The sheets of a project as SVG drawings without a browser: the server shows them to an AI assistant. Built on its own (npm run build, into
// server/drawing) with its own copy of the symbols and the language, which are therefore given with every call.
import {renderToStaticMarkup} from 'react-dom/server'
import {loadAllLanguages, setLanguage} from '../../i18n/translate.js'
import {sheetPlan} from '../../model/boardLayout.js'
import {sheetSizeOf} from '../../model/planPaper.js'
import {cabinetWorld} from '../../model/cabinetView.js'
import {setLibrary} from '../../symbols/symbolLibrary.js'
import CabinetSheet from '../cabinets/CabinetSheet.jsx'
import {DeviceDiagramPicture} from '../cabinets/DeviceDiagram.jsx'
import {PrintedSheet} from './AllSheets.jsx'
import {sheetFileNames} from './pagesExport.js'

await loadAllLanguages()

const standalone = (element) => renderToStaticMarkup(element).replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"')

/** The printed sheets of a project: [{number, schema, page (id), name, width, height (mm)}]; `svg(index)` draws one of them. */
export const drawingOf = ({project, symbols, language}) => {
    setLibrary(symbols)
    setLanguage(language)
    const plan = sheetPlan(project).filter((sheet) => sheet.kind !== 'blank'),
        names = sheetFileNames(project, 'svg')
    return {
        sheets: plan.map((sheet, index) => {
            const {width, height} = sheetSizeOf(sheet.paper)
            return {number: sheet.number, schema: sheet.kind, page: sheet.page?.id, name: names[index].replace(/^\d+ |\.svg$/g, ''), width, height}
        }),
        svg: (index) => standalone(<PrintedSheet project={project} sheet={plan[index]} />),
    }
}

/** A board (project.cabinets) as it is printed, or only the diagram of one device in it: {svg, width, height (mm, of the sheet)}. */
export const cabinetDrawing = ({project, symbols, language, cabinet: id, device: deviceId, colours}) => {
    setLibrary(symbols)
    setLanguage(language)
    const world = cabinetWorld(project),
        cabinet = project.cabinets.find((candidate) => candidate.id === id),
        device = deviceId && cabinet.devices.find((candidate) => candidate.id === deviceId),
        svg = standalone(device ? <DeviceDiagramPicture world={world} cabinet={cabinet} device={device} /> : <CabinetSheet project={project} cabinet={cabinet} mode={colours} world={world} />),
        [, , width, height] = /viewBox="([^"]*)"/.exec(svg)[1].split(' ').map(Number)
    return {svg, ...(device ? {} : {width, height})}
}

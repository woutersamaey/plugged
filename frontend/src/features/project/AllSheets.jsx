// Copyright 2026 Pleysier Jeroen
// SPDX-License-Identifier: AGPL-3.0-only
// The sheets of a project as they are printed: every page of its schemas and the legend, numbered continuously (model/boardLayout.js sheetPlan).
import {BoardSheet} from '../oneWire/BoardSheet.jsx'
import {SituationSheet} from '../situation/SituationSheet.jsx'
import {LegendSheet} from './LegendSheet.jsx'
import {sheetPlan} from '../../model/boardLayout.js'

/** One sheet of the plan of a project (an entry of sheetPlan). */
export function PrintedSheet({project, sheet}) {
    const {kind, page, number, total} = sheet
    if (kind === 'blank')
        return (
            <svg className="sheet sheet-blank" viewBox="0 0 297 210" aria-hidden="true">
                <rect width="297" height="210" fill="#fff" />
            </svg>
        )
    if (kind === 'een') return <BoardSheet project={project} page={page} board={sheet.board} slice={sheet.slice} number={number} total={total} />
    if (kind === 'legend') return <LegendSheet project={project} entries={sheet.entries} number={number} total={total} />
    if (kind === 'sit') return <SituationSheet project={project} page={page} paper={sheet.paper} kinds={sheet.kinds} title={sheet.title} number={number} total={total} />
    return <SituationSheet project={project} page={page} number={number} total={total} />
}

/** All sheets of the project, rendered for the PDF and for printing (see styles/print.css). `className`: where they are (off screen by default). */
export const AllSheets = ({project, className = 'export'}) => (
    <div className={className}>
        {sheetPlan(project).map((sheet, index) => (
            <PrintedSheet key={sheet.kind === 'blank' ? 'blank-' + index : sheet.number} project={project} sheet={sheet} />
        ))}
    </div>
)

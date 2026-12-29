// SPDX-License-Identifier: AGPL-3.0-only
// Drawing primitives of a symbol: line, circle, rect, arc, path and text. Every shape may carry sw (line weight relative to the drawing);
// circle, rect and path may carry f (1 = filled in drawing colour, 2 = paper colour); text may carry fs (font size) and b (bold).
export const KINDS = ['line', 'circle', 'rect', 'arc', 'text', 'path']
export const LIMIT = 1000
export const PATH_MAX = 1200
export const PATH_DATA = /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,+\s-]+$/
export const WEIGHT_MAX = 10
export const TEXT_MAX = 60

const NUMBERS = {
    line: ['x1', 'y1', 'x2', 'y2'],
    circle: ['cx', 'cy', 'r'],
    rect: ['x', 'y', 'w', 'h'],
    arc: ['cx', 'cy', 'r', 'a1', 'a2'],
    text: ['x', 'y'],
    path: [],
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const isFlag = (value) => (typeof value === 'number' ? Number.isFinite(value) && value !== 0 : value === true)

/** Required numeric fields per kind of shape. */
export const numbers = (kind) => NUMBERS[kind] || []

/** What is wrong with a shape as a nested message ({key, values}) for Problem, or null when valid. */
export const shapeProblem = (shape) => {
    if (!isObject(shape)) return {key: 'shape.empty', values: []}
    const kind = shape.t
    if (typeof kind !== 'string' || !KINDS.includes(kind)) return {key: 'shape.unknownKind', values: [String(kind ?? null)]}
    for (const field of numbers(kind)) {
        const value = shape[field]
        if (typeof value !== 'number') return {key: 'shape.missingNumber', values: [kind, field]}
        if (!Number.isFinite(value) || Math.abs(value) > LIMIT) return {key: 'shape.invalidNumber', values: [kind, field]}
    }
    if ((kind === 'circle' || kind === 'arc') && shape.r <= 0) return {key: 'shape.radius', values: [kind]}
    if (kind === 'rect' && (shape.w < 0 || shape.h < 0)) return {key: 'shape.negativeSize', values: []}
    if (kind === 'path' && !(typeof shape.d === 'string' && shape.d.trim().length > 0 && shape.d.length <= PATH_MAX && PATH_DATA.test(shape.d)))
        return {key: 'shape.invalidPath', values: []}
    if (shape.sw != null && !(typeof shape.sw === 'number' && Number.isFinite(shape.sw) && shape.sw > 0 && shape.sw <= WEIGHT_MAX))
        return {key: 'shape.invalidWeight', values: [kind]}
    if (kind === 'text') {
        if (!(typeof shape.s === 'string' && shape.s.length > 0 && shape.s.length <= TEXT_MAX)) return {key: 'shape.invalidText', values: []}
        if (shape.fs != null && !(typeof shape.fs === 'number' && Number.isFinite(shape.fs) && shape.fs > 0 && shape.fs <= LIMIT))
            return {key: 'shape.invalidFontSize', values: []}
    }
    return null
}

/** A valid shape normalized to its canonical fields and key order, so stored copies and the catalog compare equal. */
export const normalizeShape = (shape) => {
    const fill = (value) => (value === 2 ? {f: 2} : isFlag(value) ? {f: 1} : {})
    const weight = typeof shape.sw === 'number' ? {sw: shape.sw} : {}
    switch (shape.t) {
        case 'line':
            return {t: 'line', x1: shape.x1, y1: shape.y1, x2: shape.x2, y2: shape.y2, ...weight}
        case 'circle':
            return {t: 'circle', cx: shape.cx, cy: shape.cy, r: shape.r, ...fill(shape.f), ...weight}
        case 'rect':
            return {t: 'rect', x: shape.x, y: shape.y, w: shape.w, h: shape.h, ...fill(shape.f), ...weight}
        case 'arc':
            return {t: 'arc', cx: shape.cx, cy: shape.cy, r: shape.r, a1: shape.a1, a2: shape.a2, ...weight}
        case 'path':
            return {t: 'path', d: shape.d, ...fill(shape.f), ...weight}
        default:
            return {
                t: 'text',
                x: shape.x,
                y: shape.y,
                s: shape.s,
                ...(typeof shape.fs === 'number' ? {fs: shape.fs} : {}),
                ...(isFlag(shape.b) ? {b: 1} : {}),
                ...weight,
            }
    }
}

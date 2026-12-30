// SPDX-License-Identifier: AGPL-3.0-only
// The checks on a project document before it is stored. The editor owns the format; the server makes sure that what it hands to the others is a
// project the editor can open: a JSON object whose parts have the right kind. Older formats (one `tree` and one `plan`) pass: the editor converts them.
import {Problem} from '../problems.js'

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value),
    isListOfObjects = (value) => Array.isArray(value) && value.every(isObject)
const PARTS = {een: isListOfObjects, sit: isListOfObjects, wire: isListOfObjects, custom: isListOfObjects, symbols: isListOfObjects, footer: isObject, plan: isObject, checks: isObject, cabinets: isListOfObjects, tree: Array.isArray, name: (value) => typeof value === 'string'}
const LISTS = {een: ['tree'], sit: ['walls', 'items'], wire: ['walls', 'items', 'wires', 'boxes']}
const CHECK_STATUSES = ['tested', 'assumed', 'unknown']

/** The parsed document; refuses (400) what is not a project. */
export const checkedDocument = (text) => {
    let document
    try {
        document = JSON.parse(text || '')
    } catch {
        throw new Problem(400, 'project.invalidJson')
    }
    const invalid = (where) => new Problem(400, 'project.invalidStructure', where)
    if (!isObject(document)) throw invalid('(document)')
    for (const [part, isValid] of Object.entries(PARTS)) if (document[part] != null && !isValid(document[part])) throw invalid(part)
    for (const [part, lists] of Object.entries(LISTS))
        document[part]?.forEach((page, index) => lists.forEach((list) => page[list] != null && !Array.isArray(page[list]) && (() => { throw invalid(part + '[' + index + '].' + list) })()))
    // what is known about the circuits (project.checks): a status that does not exist would be counted as something it is not
    for (const [id, check] of Object.entries(document.checks || {}))
        if (!isObject(check) || (check.status != null && !CHECK_STATUSES.includes(check.status)) || ['off', 'on', 'known'].some((list) => check[list] != null && !Array.isArray(check[list]))) throw invalid('checks.' + id)
    // the boards (project.cabinets): the pages count on their lists and numbers
    for (const [index, cabinet] of (document.cabinets || []).entries()) {
        const where = 'cabinets[' + index + ']',
            sound = (device) => isObject(device) && typeof device.id === 'string' && (device.loose === true || (Number.isInteger(device.row) && Number.isFinite(device.mod))) && (device.outputs == null || isListOfObjects(device.outputs))
        if (typeof cabinet.id !== 'string' || !(Number.isInteger(cabinet.rows) && cabinet.rows > 0 && cabinet.rows <= 24)) throw invalid(where)
        if (!Array.isArray(cabinet.fields) || !cabinet.fields.length || !cabinet.fields.every((field) => Number.isFinite(field) && field > 0 && field <= 100)) throw invalid(where + '.fields')
        if (!Array.isArray(cabinet.devices) || !cabinet.devices.every(sound)) throw invalid(where + '.devices')
    }
    return document
}

/** Does the document hold no work yet: no circuit anywhere, nothing drawn on a plan, and no board? The same test as isProjectEmpty of the editor. */
export const isEmptyDocument = (value) => {
    if (Array.isArray(value)) return value.every(isEmptyDocument)
    if (!isObject(value)) return true
    if (value.type === 'kring' || ['walls', 'items', 'wires', 'boxes', 'cabinets'].some((list) => value[list]?.length)) return false
    return Object.values(value).every(isEmptyDocument)
}

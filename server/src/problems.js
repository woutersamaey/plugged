// SPDX-License-Identifier: AGPL-3.0-only
// An error answer in the language of the request: {status, title, detail, messageKey} (RFC 9457). The texts are in messages/<language>.json.
import {readFileSync} from 'node:fs'

const MESSAGES = Object.fromEntries(['nl', 'fr', 'en'].map((language) => [language, JSON.parse(readFileSync(new URL('./messages/' + language + '.json', import.meta.url), 'utf8'))]))
const TITLES = {400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 409: 'Conflict', 410: 'Gone', 413: 'Content Too Large', 423: 'Locked', 428: 'Precondition Required', 429: 'Too Many Requests', 500: 'Internal Server Error'}

/** A refused request: the status and the key of its message with the values in it. A value can be a message itself ({key, values}). */
export class Problem extends Error {
    constructor(status, key, ...values) {
        super(key + (values.length ? ' ' + JSON.stringify(values) : ''))
        Object.assign(this, {status, key, values})
    }
}

/** The language of an Accept-Language header: the first one Plugged speaks, English when there is none. */
export const languageOf = (header) =>
    (header || '')
        .split(',')
        .map((part) => part.split(';'))
        .map(([tag, ...rest], index) => ({language: tag.trim().slice(0, 2).toLowerCase(), weight: Number(/q=([\d.]+)/.exec(rest.join(';'))?.[1] ?? 1), index}))
        .filter(({language, weight}) => MESSAGES[language] && weight > 0)
        .sort((a, b) => b.weight - a.weight || a.index - b.index)[0]?.language || 'en'

/** The text of a message; the key itself when there is none. */
export const message = (language, key, values = []) =>
    (MESSAGES[language]?.[key] ?? MESSAGES.en[key] ?? key).replace(/\{(\d+)\}/g, (_, index) => {
        const value = values[index]
        return value && typeof value === 'object' ? message(language, value.key, value.values) : String(value ?? '')
    })

/** The body of the answer for a problem. */
export const problemBody = (problem, language) => ({status: problem.status, title: TITLES[problem.status] || 'Error', detail: message(language, problem.key, problem.values), messageKey: problem.key})

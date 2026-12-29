// SPDX-License-Identifier: AGPL-3.0-only
// What the server writes in its log: one line per message. Never a password, a key or a project document.
const LEVELS = ['DEBUG', 'INFO', 'WARN', 'ERROR', 'OFF']

/** {debug, info, warn, error}: writes the messages from `level` up. */
export const createLog = (level = 'INFO', write = (line) => console.log(line)) => {
    const from = Math.max(0, LEVELS.indexOf(level)),
        at = (name) => (LEVELS.indexOf(name) < from ? () => {} : (...parts) => write([new Date().toISOString(), name.padEnd(5), ...parts].join(' ')))
    return {debug: at('DEBUG'), info: at('INFO'), warn: at('WARN'), error: at('ERROR')}
}
/** Text that somebody typed, safe in a log line: no line breaks that could fake a line, and not endlessly long. */
export const forLog = (text) => String(text ?? '').replace(/\p{Cc}/gu, '_').slice(0, 254)

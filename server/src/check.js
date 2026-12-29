// SPDX-License-Identifier: AGPL-3.0-only
// The checks of what a request sends: `checked(body, rules)` answers the clean values or refuses with the message of the first field that is wrong.
import {Problem} from './problems.js'

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
export const MAX_EMAIL_LENGTH = 254
/** Trimmed and in lower case, as the addresses are stored. */
export const normalizeEmail = (email) => String(email ?? '').trim().toLowerCase()
export const isEmail = (email) => email.length <= MAX_EMAIL_LENGTH && EMAIL.test(email)

const refuse = (key, ...values) => {
    throw new Problem(400, key, ...values)
}
/** A name of a person: not empty, at most 100 characters. */
export const nameRule = (required) => (value) => {
    const name = String(value ?? '').trim()
    if (!name) refuse(required)
    if (name.length > 100) refuse('auth.nameTooLong', 100)
    return name
}
export const emailRule = (value) => {
    const email = normalizeEmail(value)
    return isEmail(email) ? email : refuse('auth.invalidEmail')
}
/** At least 8 characters; bcrypt only looks at the first 72 bytes, so a longer one is refused instead of being cut silently. */
export const passwordRule = (value) => {
    if (typeof value !== 'string' || value.length < 8) refuse('auth.passwordTooShort', 8)
    if (Buffer.byteLength(value) > 72) refuse('auth.passwordTooLong', 72)
    return value
}
export const checked = (body, rules) => Object.fromEntries(Object.entries(rules).map(([field, rule]) => [field, rule(body?.[field])]))

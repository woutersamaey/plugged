// SPDX-License-Identifier: AGPL-3.0-only
// Random secrets, and how they are stored and compared.
import {createHash, randomBytes, randomInt, timingSafeEqual} from 'node:crypto'
import bcrypt from 'bcryptjs'

/** `bytes` random bytes as URL-safe text. */
export const randomText = (bytes = 32) => randomBytes(bytes).toString('base64url')
/** `length` random characters of an alphabet without look-alikes, in groups of four. */
export const readableText = (alphabet, length) => Array.from({length}, (_, index) => (index && index % 4 === 0 ? '-' : '') + alphabet[randomInt(alphabet.length)]).join('')
export const sha256 = (text) => createHash('sha256').update(text).digest('hex')
/** Compares in constant time, so the time of the answer tells nothing. */
export const sameSecret = (a, b) => {
    const [first, second] = [a, b].map((text) => createHash('sha256').update(String(text ?? '')).digest())
    return a != null && b != null && timingSafeEqual(first, second)
}

// stored as {bcrypt}..., so the algorithm can change later while the passwords that are there stay valid
const PREFIX = '{bcrypt}'
export const hashPassword = async (password) => PREFIX + (await bcrypt.hash(password, 10))
export const passwordMatches = async (password, stored) => (stored?.startsWith(PREFIX) ? bcrypt.compare(String(password ?? ''), stored.slice(PREFIX.length)) : false)

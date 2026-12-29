// SPDX-License-Identifier: AGPL-3.0-only
// Brakes on guessing passwords and on mass registration, kept in memory (a restart forgets them; the lockout of an account is stored with it):
//  - per network address: at most ipMaxAttempts failed sign-ins, first starts and registrations per ipWindow, then 429 until it has passed;
//  - per address without an account: the same lockout as for an account, so the answers do not tell which addresses have one.
import {Problem} from '../problems.js'

const MAX_TRACKED = 10_000

export const createThrottle = ({ipMaxAttempts, ipWindow, maxFailedLogins, lockout}, now = Date.now) => {
    const attempts = new Map(),
        unknown = new Map()
    const minutesLeft = (until) => Math.max(1, Math.ceil((until - now()) / 60_000)),
        recent = (address) => (attempts.get(address) || []).filter((moment) => moment > now() - ipWindow),
        cleanUp = () => {
            if (attempts.size > MAX_TRACKED) for (const address of attempts.keys()) if (!recent(address).length) attempts.delete(address)
            if (unknown.size > MAX_TRACKED) for (const [email, entry] of unknown) if (!(entry.lockedUntil > now())) unknown.delete(email)
        }
    const locked = (until) => new Problem(423, 'auth.accountLocked', minutesLeft(until))
    return {
        maxFailedLogins,
        lockout,
        now,
        locked,
        /** Refuses (429) an address that made too many attempts within the window. */
        checkAddress(address) {
            const moments = recent(address)
            if (moments.length >= ipMaxAttempts) throw new Problem(429, 'auth.tooManyAttempts', minutesLeft(moments[0] + ipWindow))
        },
        recordAddress(address) {
            cleanUp()
            attempts.set(address, [...recent(address), now()])
        },
        checkUnknown(email) {
            const until = unknown.get(email)?.lockedUntil
            if (until > now()) throw locked(until)
        },
        /** A wrong attempt for an address without an account; refuses (423) when this one locked it. */
        recordUnknown(email) {
            cleanUp()
            const entry = unknown.get(email),
                failures = (entry && !entry.lockedUntil ? entry.failures : 0) + 1
            if (failures < maxFailedLogins) return void unknown.set(email, {failures})
            const lockedUntil = now() + lockout
            unknown.set(email, {failures: 0, lockedUntil})
            throw locked(lockedUntil)
        },
    }
}

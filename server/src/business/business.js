// SPDX-License-Identifier: AGPL-3.0-only
// The professional features of a user: clients, issued invoices and credit notes (gapless numbering per kind and year, in date order; never
// altered once issued, only marked paid), and offertes sent to sign by link (publicly readable and signed once with a PNG signature).
import {Problem} from '../problems.js'
import {randomText} from '../secrets.js'

const DAY = 86_400_000,
    MAX_CUSTOMERS = 5_000,
    MAX_CUSTOMER_BYTES = 20_000,
    MAX_DOCUMENT_BYTES = 2_000_000,
    MAX_SIGNATURE_LENGTH = 300_000,
    MAX_OPEN_SIGN_REQUESTS = 200,
    SIGN_DAYS = 30,
    MAX_NAME = 100

const TOTAL_PATTERN = /^-?\d{1,12}(\.\d{1,2})?$/,
    SIGNATURE_PATTERN = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/,
    DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

/** Strict ISO local date (yyyy-MM-dd) without JavaScript's Date rollover. */
const parseDate = (text, key) => {
    const clean = typeof text === 'string' ? text.trim() : '',
        match = DATE_PATTERN.exec(clean)
    if (!match) throw new Problem(400, key)
    const year = Number(match[1]),
        month = Number(match[2]),
        day = Number(match[3]),
        date = new Date(Date.UTC(year, month - 1, day))
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) throw new Problem(400, key)
    return {year, text: clean}
}

const numberOf = (kind, year, sequence) => (kind === 'credit' ? 'C' : 'F') + year + '-' + String(sequence).padStart(4, '0')

export const createBusiness = ({db, log, now = Date.now}) => {
    const iso = (moment = now()) => new Date(moment).toISOString(),
        requireProfessional = (user) => {
            if (!user.professional) throw new Problem(403, 'business.notProfessional')
        },
        // --- clients ---
        customerOf = (row) => ({id: row.id, name: row.name, updated: row.updated, document: JSON.parse(row.document)}),
        ownCustomer = (user, id) => {
            const row = db.get('select * from customers where id = ? and owner_id = ?', id, user.id)
            if (!row) throw new Problem(404, 'customer.notFound')
            return row
        },
        checkedCustomer = (save) => {
            if (!isObject(save?.document)) throw new Problem(400, 'customer.invalid')
            const name = typeof save.document.name === 'string' ? save.document.name.trim() : ''
            if (!name || name.length > 200) throw new Problem(400, 'customer.nameRequired')
            const json = JSON.stringify(save.document)
            if (Buffer.byteLength(json) > MAX_CUSTOMER_BYTES) throw new Problem(400, 'customer.invalid')
            return {name, json}
        },
        // --- invoices ---
        invoiceSummaryOf = (row) => ({
            id: row.id,
            kind: row.kind,
            number: row.number,
            date: row.date,
            total: row.total,
            clientName: row.client_name,
            projectId: row.project_id,
            creditFor: row.credit_for,
            paid: row.paid,
            created: row.created,
        }),
        invoiceOf = (row) => ({...invoiceSummaryOf(row), document: JSON.parse(row.document)}),
        ownInvoice = (user, id) => {
            const row = db.get('select * from invoices where id = ? and owner_id = ?', id, user.id)
            if (!row) throw new Problem(404, 'invoice.notFound')
            return row
        },
        // --- signing ---
        signRequestOf = (row) => ({
            id: row.id,
            token: row.token,
            projectId: row.project_id,
            created: row.created,
            expires: row.expires,
            signedAt: row.signed_at,
            signerName: row.signer_name,
            signature: row.signature,
        }),
        publicOf = (row) => ({
            document: JSON.parse(row.document),
            created: row.created,
            expires: row.expires,
            signedAt: row.signed_at,
            signerName: row.signer_name,
            signature: row.signature,
        }),
        byToken = (token) => {
            const row = typeof token === 'string' && token.length > 0 && token.length <= 64 ? db.get('select * from sign_requests where token = ?', token) : null
            if (!row) throw new Problem(404, 'signing.notFound')
            if (row.signed_at == null && Date.parse(row.expires) < now()) throw new Problem(410, 'signing.expired')
            return row
        }

    return {
        // --- clients ---
        customers: (user) => db.all('select * from customers where owner_id = ? order by name', user.id).map(customerOf),
        createCustomer(user, save) {
            requireProfessional(user)
            const {name, json} = checkedCustomer(save)
            return db.transaction(() => {
                if (db.get('select count(*) as count from customers where owner_id = ?', user.id).count >= MAX_CUSTOMERS)
                    throw new Problem(409, 'customer.tooMany', MAX_CUSTOMERS)
                const id = Number(db.run('insert into customers (owner_id, name, document, updated) values (?, ?, ?, ?)', user.id, name, json, iso()).lastInsertRowid)
                log.info('User ' + user.id + ' added client ' + id)
                return customerOf(db.get('select * from customers where id = ?', id))
            })
        },
        saveCustomer(user, id, save) {
            requireProfessional(user)
            ownCustomer(user, id)
            const {name, json} = checkedCustomer(save)
            db.run('update customers set name = ?, document = ?, updated = ? where id = ?', name, json, iso(), id)
            log.info('User ' + user.id + ' changed client ' + id)
            return customerOf(db.get('select * from customers where id = ?', id))
        },
        deleteCustomer(user, id) {
            ownCustomer(user, id)
            db.run('delete from customers where id = ?', id)
            log.info('User ' + user.id + ' removed client ' + id)
        },

        // --- invoices ---
        invoices: (user, projectId = null) =>
            (projectId == null
                ? db.all('select id, kind, number, date, total, client_name, project_id, credit_for, paid, created from invoices where owner_id = ? order by year desc, kind asc, sequence desc', user.id)
                : db.all('select id, kind, number, date, total, client_name, project_id, credit_for, paid, created from invoices where owner_id = ? and project_id = ? order by id asc', user.id, projectId)
            ).map(invoiceSummaryOf),
        invoice: (user, id) => invoiceOf(ownInvoice(user, id)),
        issue(user, issue) {
            return db.transaction(() => {
                requireProfessional(user)
                if (!isObject(issue) || !isObject(issue.document)) throw new Problem(400, 'invoice.invalid')
                const kind = issue.kind === 'credit' ? 'credit' : issue.kind === 'invoice' ? 'invoice' : null
                if (!kind) throw new Problem(400, 'invoice.invalid')
                const {year, text: date} = parseDate(issue.date, 'invoice.invalidDate'),
                    total = typeof issue.total === 'string' ? issue.total.trim() : ''
                if (!TOTAL_PATTERN.test(total)) throw new Problem(400, 'invoice.invalid')
                let creditFor = null
                if (kind === 'credit') {
                    if (!Number.isInteger(issue.creditFor)) throw new Problem(400, 'invoice.creditWithoutInvoice')
                    const original = ownInvoice(user, issue.creditFor)
                    if (original.kind !== 'invoice') throw new Problem(400, 'invoice.creditWithoutInvoice')
                    creditFor = original.id
                }
                if (issue.projectId != null && !Number.isInteger(issue.projectId)) throw new Problem(400, 'invoice.invalid')
                if (issue.clientName != null && typeof issue.clientName !== 'string') throw new Problem(400, 'invoice.invalid')
                const json = JSON.stringify(issue.document)
                if (Buffer.byteLength(json) > MAX_DOCUMENT_BYTES) throw new Problem(413, 'invoice.tooLarge')
                const clientName = issue.clientName == null ? null : issue.clientName.trim().slice(0, 200),
                    last = db.get('select sequence, number, date from invoices where owner_id = ? and kind = ? and year = ? order by sequence desc limit 1', user.id, kind, year)
                if (last && date < last.date) throw new Problem(409, 'invoice.dateBeforeLast', last.number, last.date)
                const sequence = last ? last.sequence + 1 : 1,
                    number = numberOf(kind, year, sequence),
                    id = Number(
                        db.run(
                            'insert into invoices (owner_id, kind, year, sequence, number, date, total, client_name, project_id, credit_for, created, document) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                            user.id,
                            kind,
                            year,
                            sequence,
                            number,
                            date,
                            total,
                            clientName,
                            issue.projectId ?? null,
                            creditFor,
                            iso(),
                            json,
                        ).lastInsertRowid,
                    )
                log.info('User ' + user.id + ' issued ' + kind + ' ' + number)
                return invoiceOf(db.get('select * from invoices where id = ?', id))
            })
        },
        setPaid(user, id, paid) {
            ownInvoice(user, id)
            const date = paid == null || (typeof paid === 'string' && !paid.trim()) ? null : parseDate(paid, 'invoice.invalidDate').text
            db.run('update invoices set paid = ? where id = ?', date, id)
            return invoiceSummaryOf(db.get('select id, kind, number, date, total, client_name, project_id, credit_for, paid, created from invoices where id = ?', id))
        },

        // --- signing ---
        signRequests: (user, projectId) =>
            db
                .all('select id, token, project_id, created, expires, signed_at, signer_name, signature from sign_requests where owner_id = ? and project_id = ? order by id desc', user.id, projectId)
                .map(signRequestOf),
        createSignRequest(user, create) {
            return db.transaction(() => {
                requireProfessional(user)
                if (!isObject(create) || !Number.isInteger(create.projectId) || !isObject(create.document)) throw new Problem(400, 'signing.invalid')
                const json = JSON.stringify(create.document)
                if (Buffer.byteLength(json) > MAX_DOCUMENT_BYTES) throw new Problem(413, 'signing.tooLarge')
                if (db.get('select count(*) as count from sign_requests where owner_id = ? and signed_at is null', user.id).count >= MAX_OPEN_SIGN_REQUESTS)
                    throw new Problem(409, 'signing.tooMany', MAX_OPEN_SIGN_REQUESTS)
                const moment = now(),
                    token = randomText(24),
                    id = Number(
                        db.run(
                            'insert into sign_requests (token, owner_id, project_id, document, created, expires) values (?, ?, ?, ?, ?, ?)',
                            token,
                            user.id,
                            create.projectId,
                            json,
                            iso(moment),
                            iso(moment + SIGN_DAYS * DAY),
                        ).lastInsertRowid,
                    )
                log.info('User ' + user.id + ' sent the offerte of project ' + create.projectId + ' to sign (' + id + ')')
                return signRequestOf(db.get('select * from sign_requests where id = ?', id))
            })
        },
        deleteSignRequest(user, id) {
            const row = db.get('select id from sign_requests where id = ? and owner_id = ?', id, user.id)
            if (!row) throw new Problem(404, 'signing.notFound')
            db.run('delete from sign_requests where id = ?', id)
            log.info('User ' + user.id + ' withdrew sign request ' + id)
        },
        publicSignRequest: (token) => publicOf(byToken(token)),
        sign(token, signing) {
            return db.transaction(() => {
                const row = byToken(token)
                if (row.signed_at != null) throw new Problem(409, 'signing.alreadySigned')
                const name = typeof signing?.name === 'string' ? signing.name.trim() : ''
                if (!name || name.length > MAX_NAME) throw new Problem(400, 'signing.nameRequired')
                const signature = typeof signing?.signature === 'string' ? signing.signature : ''
                if (!SIGNATURE_PATTERN.test(signature) || signature.length > MAX_SIGNATURE_LENGTH) throw new Problem(400, 'signing.invalidSignature')
                const {changes} = db.run('update sign_requests set signer_name = ?, signature = ?, signed_at = ? where id = ? and signed_at is null', name, signature, iso(), row.id)
                if (!changes) throw new Problem(409, 'signing.alreadySigned')
                log.info('Sign request ' + row.id + ' was signed')
                return publicOf(db.get('select * from sign_requests where id = ?', row.id))
            })
        },

        /** Clients, invoices and sign requests of a user, for account export. */
        exportOwnedBy: (userId) => ({
            customers: db.all('select document from customers where owner_id = ? order by name', userId).map((row) => JSON.parse(row.document)),
            invoices: db.all('select * from invoices where owner_id = ? order by year desc, kind asc, sequence desc', userId).map(invoiceOf),
            signRequests: db.all('select project_id, created, signed_at, signer_name from sign_requests where owner_id = ? order by id', userId).map((row) => ({
                project: row.project_id,
                created: row.created,
                signedAt: row.signed_at,
                signerName: row.signer_name,
            })),
        }),
    }
}

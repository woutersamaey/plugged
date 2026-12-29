// SPDX-License-Identifier: AGPL-3.0-only
// The MCP endpoint (Model Context Protocol): an AI assistant of the user (Claude, ChatGPT, ...) calls the tools here, as that user and with exactly
// his rights. The official package speaks the protocol: the stateless revision 2026-07-28, and next to it the older ones with a handshake.
// Plugged has no AI itself.
import {readFileSync} from 'node:fs'
import {createMcpHandler, fromJsonSchema, McpServer} from '@modelcontextprotocol/server'
import {forLog} from '../log.js'
import {message, Problem} from '../problems.js'
import {TOOLS} from './tools/index.js'
import {createWork, Refused} from './work.js'

const INSTRUCTIONS = readFileSync(new URL('./instructions.md', import.meta.url), 'utf8'),
    DAY = 86_400_000
const SCHEMAS = new Map(TOOLS.map((tool) => [tool.name, fromJsonSchema({type: 'object', additionalProperties: false, ...tool.input})]))

const answer = (result) => {
    if (result?.content) return result
    if (typeof result === 'string') return {content: [{type: 'text', text: result}]}
    return {content: [{type: 'text', text: JSON.stringify(result)}], structuredContent: result}
}

/** Runs one tool for a user: what it answers, or why it does not (isError, with a message in English the assistant can act on). */
export const createToolRunner = ({accounts, projects, log, now, ...parts}) => (user, name, args = {}, {base = ''} = {}) => {
    const tool = TOOLS.find((candidate) => candidate.name === name)
    if (!tool) throw new Error('unknown tool ' + name)
    if (accounts.isRestricted(user)) return {...answer('This account is in educational mode: the teacher does not allow an AI assistant to work in it.'), isError: true}
    try {
        const work = createWork({user, projects, symbolsOf: parts.symbolsOf, now})
        work.prepare()
        const result = tool.run(args, {...work, ...parts, accounts, base, link: (id) => base + '/?project=' + id})
        log.info('AI assistant of user ' + user.id + ' used ' + name)
        return answer(result)
    } catch (error) {
        if (error instanceof Refused) return {...answer(error.message), isError: true}
        if (error instanceof Problem) return {...answer(message('en', error.key, error.values)), isError: true}
        log.error('Tool ' + name + ' failed for user ' + user.id + ': ' + (error.stack || error))
        return {...answer('Something went wrong in Plugged: nothing was changed.'), isError: true}
    }
}

/** `fetch(request, user, base)`: answers one request to the endpoint for a user who proved himself. */
export const createMcp = ({version, ...parts}) => {
    const run = createToolRunner(parts)
    const handler = createMcpHandler(
        ({authInfo}) => {
            const {user, base} = authInfo.extra,
                server = new McpServer(
                    {name: 'plugged', title: 'Plugged', version, websiteUrl: base},
                    // the list of tools is the same for everybody and changes with a new version only
                    {instructions: INSTRUCTIONS, cacheHints: {'tools/list': {ttlMs: DAY / 24, cacheScope: 'public'}, 'server/discover': {ttlMs: DAY / 24, cacheScope: 'private'}}},
                )
            for (const tool of TOOLS)
                server.registerTool(tool.name, {title: tool.title, description: tool.description, inputSchema: SCHEMAS.get(tool.name), annotations: tool.annotations}, (args) => run(user, tool.name, args, {base}))
            return server
        },
        {legacy: 'stateless', responseMode: 'json', maxRequestBodySize: parts.settings.maxRequestSize, onerror: (error) => parts.log.debug('MCP: ' + forLog(error.message))},
    )
    return {
        run,
        fetch: (request, user, base) => handler.fetch(request, {authInfo: {token: '', clientId: 'user-' + user.id, scopes: ['plugged'], extra: {user, base}}}),
        close: () => handler.close(),
    }
}

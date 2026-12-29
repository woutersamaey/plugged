// SPDX-License-Identifier: AGPL-3.0-only
import {serve} from '@hono/node-server'
import {createApp} from './app.js'
import {readSettings} from './settings.js'

const settings = readSettings(),
    plugged = createApp(settings)
plugged.start()
const server = serve({fetch: plugged.app.fetch, port: settings.port, hostname: settings.host}, ({port}) => plugged.log.info('Plugged listens on port ' + port))
// (a request that is being answered is finished first)
const stop = () => server.close(() => (plugged.close(), process.exit(0)))
process.on('SIGTERM', stop)
process.on('SIGINT', stop)

// SPDX-License-Identifier: AGPL-3.0-only
// Every tool of the MCP server, in the order in which an assistant sees them (always the same, so a client can keep the list).
// A tool: {name, title, description, input ({properties, required} of its JSON schema), annotations, run(args, work)}. `work`: see ../work.js; what
// `run` throws as Refused tells the assistant what to do instead.
import {cabinetTools} from './cabinets.js'
import {circuitTools} from './circuits.js'
import {planTools} from './plan.js'
import {projectTools} from './projects.js'
import {schemaTools} from './schema.js'
import {viewTools} from './view.js'
import {wiringTools} from './wiring.js'

export const TOOLS = [...projectTools, ...circuitTools, ...cabinetTools, ...schemaTools, ...planTools, ...wiringTools, ...viewTools]

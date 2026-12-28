// Copyright 2026 Pleysier Jeroen
// SPDX-License-Identifier: AGPL-3.0-only
// The symbols on a plan and what they are.
import {allTypes, typeOf} from '../symbols/symbolLibrary.js'
import {placeableNodes} from './project.js'
import {kindOfType} from './planKinds.js'

/** The symbol type of a symbol item: the one of its element of the eendraadschema, or its own (a loose symbol); null when it is gone. */
export const itemTypeOf = (project, item, nodes = placeableNodes(project)) => {
    if (item.kind !== 'sym') return null
    const node = item.node ? nodes.find((candidate) => candidate.id === item.node) : null
    return node ? typeOf(project, node.type) : (item.type && allTypes(project).find((symbolType) => symbolType.k === item.type)) || null
}

/** The kind of a symbol on a plan (model/planKinds.js): 'socket', 'light', ...; null for a door, a window or a text. */
export const itemKindOf = (project, item, nodes = placeableNodes(project)) => (item.kind === 'sym' ? kindOfType(itemTypeOf(project, item, nodes)) : null)

/**
 * The items that are drawn when only some `kinds` are asked for (null or [] = everything). The building and its furnishing always are, and so are
 * the items with an id in `keep` (what is selected does not disappear).
 */
export const itemsOfKinds = (project, items, kinds, nodes = placeableNodes(project), keep = []) =>
    !kinds?.length ? items : items.filter((item) => keep.includes(item.id) || [null, 'furnishing', ...kinds].includes(itemKindOf(project, item, nodes)))

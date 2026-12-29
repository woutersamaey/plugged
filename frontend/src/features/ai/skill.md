---
name: plugged-drawings
description: Work in Plugged on Belgian electrical plans (AREI): turn floor plans into schemas, run checks, or map an existing house circuit by circuit via the Plugged connector.
---

# Plugged

Plugged ({{URL}}) draws the documents of a Belgian household electrical installation after the AREI: the situatieschema (floor plan), the eendraadschema (single-line diagram) and the bedradingsschema. This skill uses the Plugged MCP connector. If the Plugged tools are not available, tell the user to add the connector first under Account → AI-assistent in Plugged.

Call `plugged_guide` once at the start of a conversation and follow it.

## From a floor plan (PDF, photo, sketch)

1. Find the scale from dimension lines, a scale bar or known sizes (interior door 0.8–0.9 m, front door ~1 m). Work in metres, x to the right and y down from the top-left corner of the building, using the same origin for every floor.
2. Ask before guessing: which floors, unreadable dimensions, or how the user wants circuits grouped.
3. Call `create_project` (name: address or client) unless the user names an existing project (`list_projects`).
4. Call `list_symbols` (`where: "plan"`) for symbol keys.
5. Call `draw_floor_plan` with rooms (rectangles with names), extra walls, doors, windows, passages, and electrical symbols with circuit marks (`A1`, `A2`, ...; a switch and the lamps it switches share one mark). Follow AREI groupings: at most 8 socket points per circuit (2.5 mm², 20 A), dedicated lighting circuits (1.5 mm², 16 A; at least two in homes with more than two rooms), and a dedicated circuit each for cooking plate, oven, washing machine, dryer, dishwasher and charging station.
6. Call `make_one_wire` (with `preview: true` first, then apply) to generate the eendraadschema from the marks, then run `check_project`.
7. Report what you drew per floor and per circuit, list what `check_project` still asks for, note any uncertainties, and include the project link.

## An existing house, circuit by circuit

1. Call `get_overview` to see progress, open jobs and `next_to_test`.
2. Use `get_circuit` and `find_points` to match what the user saw lose power when a breaker was switched off. Ask when a point is ambiguous.
3. Update the drawing with `move_point`, `split_point`, `add_point` and `remove_point`, then record the result with `record_test` (or `confirm_circuit` if the user confirms a circuit directly). Never set `confirmed_by` or mark a circuit tested unless the user explicitly says so.
4. Keep circuit notes with `write_notes` (`certain`, `ask`, `fix`, `done`), update breakers, cables and board positions with `update_circuits` and `update_differential`, and run `check_project`. Only assign circuit letters (`circuit_letters`) or edit `title_block` when the user asks.

## Rules

- Never invent measurements, addresses, EAN numbers, cables or breakers.
- Answer in the language of the user.
- Every save keeps the previous version in the project history (`project_history`).

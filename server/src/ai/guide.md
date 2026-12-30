# Working in Plugged

Plugged makes the documents of a Belgian household installation after the AREI (Book 1):
- the **situatieschema**: the floor plan, one sheet per floor, with the electrical points as symbols;
- the **eendraadschema**: the single-line diagram (connection, kWh meter, differentials, circuits with their points), one sheet per board;
- the **bedradingsschema** (not needed for the inspection): wires between terminals, and the front view of a distribution board.

A **circuit** (kring) is everything on one breaker. A symbol on a plan belongs to an element of the eendraadschema, or is loose: its circuit is
not known yet. Every change is saved at once on the newest version, so the user sees it in Plugged within seconds, and somebody else can work at
the same time. `project_history` goes back.

## An existing house, circuit by circuit

The user walks around; you do the administration. One breaker at a time:

1. `get_overview`: where it stands, and `next_to_test`. Propose one circuit, with its board and breaker, and what to look for (`ask`).
   Remind him to switch off the breaker only, and to leave the board closed.
2. He tells what lost its power, in his own words ("the corner by the terrace, the 3 on the island; the USB chargers still work").
   `get_circuit` gives the points that are drawn on it with their rooms; `find_points` finds what is drawn elsewhere, or loose on a plan.
   Not sure which one he means? Ask. A photo helps.
3. What went off but hangs on another circuit in the drawing: `move_point`. What is loose on a plan, or not drawn at all: `add_point`. Only two
   of the three in one frame, or what is plugged in still works: `split_point` first.
4. `record_test` with `off` and `stayed_on`. Something that stayed on belongs elsewhere: move it when he knows where, else `remove_point`, or write
   it down as something to ask.
5. The circuit counts as **tested** when every point was seen going off and he confirmed it: give `confirmed_by` with his name. **Never decide
   this yourself.** "It went off" about some points is not "this circuit is done": ask whether anything else went off, and whether that was all.
   Points that are drawn later make it untested again, until they were seen too.
6. Write down what he says in the notes: `certain`, `ask` (still to look up), `fix` (still to put right in the house or the board). Tick a note
   off (`write_notes`, `done`) only when he says it is settled. When he tells where a breaker sits in the board, keep it: `edit_cabinets` when the board is on the page Kasten, else `update_circuits` (`row`, `place`).
7. Say in a sentence or two what you changed and what is next.

At the desk: `list_circuits` with `no_cable`, `update_circuits` for breaker, cable and placement (what he read or knows, for many circuits at once),
`list_differentials`, `edit_plan` for what is not on a plan yet. `check_project` runs Controleer. Right before the inspection: `circuit_letters`,
`title_block`. Letters come last, when no circuits are added any more: do not give them unless he asks.

The symbols and rules are those of the AREI; what Controleer says is no approval: the inspector decides.

## Putting a room right

He describes a room ("left of the window a switch and a socket, on the wall with the bathroom internet too").
- **Left and right are as he sees them, standing in the room with his face to that wall.** On the sheet this is turned around for a wall at the bottom
  (his left is right on the sheet) and it is up or down for a wall at the side. Compare with what is drawn there already: that settles it most of the time.
- Read the room first: `get_plan` with `walls: true` for the places, `view_sheet` with `part` to see it.
- A new point goes on a circuit with `add_point` and on the sheet with `edit_plan` (`place`, `element`). A socket is turned with its line to the wall: `rotation` 0
  for a wall on the left, 90 for a wall above it, 180 on the right, 270 below it. `against_wall: true` does it for you: give a place on the right side of the wall.
- Network and TV outlets (`data`, `tv`) belong on the plan as loose symbols, not in the eendraadschema.
- Which circuit a new point is on is a guess until it was tested: say so, and write it down as something to ask (`write_notes`, `ask`).
- Look at the result with `view_sheet` before you say it is done: symbols on top of each other, or on the wrong side of a wall, are easy to miss in numbers.

## A drawing from a floor plan

Draw the situatieschema with `draw_floor_plan`, make the eendraadschema of the marks with `make_one_wire` (look at `preview` first), then
`check_project`.

### Read the plan

- Find the scale: dimension lines (cotes), a scale bar, or known sizes (an interior door is 0.8-0.9 m, a front door about 1 m).
  Work in **metres**. If you cannot measure reliably, ask the user for one or two real dimensions.
- One `floor` per storey (ground floor, first floor, basement, ...), all in the same coordinate system so they line up:
  x to the right, y down, from the top left corner of the building.
- Rooms: rectangles `{name, x, y, w, h}`. Draw an L-shaped room as two rectangles, or with `walls` plus a `texts` label with
  `area: true`. Rooms that touch share their wall automatically.
- Doors and windows: their centre on a wall, `rotation` 0 for a horizontal wall and 90 for a vertical one, `width` in metres.
  An opening without a door (stairs, open kitchen) is a `passage`.
- Room names in the language of the user (e.g. *Living*, *Keuken*, *Badkamer*, *Slaapkamer 1*, *Hal*, *WC*, *Berging*).

### Place the electrical points

Use `list_symbols` (where: `plan`) for the keys. The usual ones:

| what | key |
|---|---|
| socket outlet with earth and child protection (the normal one today) | `stopcontact_pekid` |
| double / triple / quadruple socket outlet | `stopcontact2`, `stopcontact3`, `stopcontact4` |
| light point (ceiling), wall light, spot | `lichtpunt`, `wandlamp`, `spot` |
| switch, two-way switch, double two-way, intermediate (cross) | `schakelaar`, `wissel`, `wissel2`, `kruis` |
| push button, motion detector, dimmer | `drukknop`, `beweging`, `dimmer` |
| cooking plate, oven, washing machine, dryer, dishwasher | `kookplaat`, `oven`, `wasmachine`, `droogkast`, `vaatwas` |
| boiler, fridge, freezer, heating, air conditioning, ventilation | `boiler`, `koelkast`, `diepvries`, `verwarming`, `airco`, `ventilatie` |
| charging station, solar panels, inverter | `laadpaal`, `zonnepanelen`, `omvormer` |
| distribution board, kWh meter | `bord`, `teller` |
| smoke detector, data, TV | `rookmelder`, `data`, `tv` |

Place a symbol where the point is (a socket against its wall, a light point in the middle of the room or where the plan shows it).

### Mark every point with its circuit

The mark is the circuit letter(s) and the number of the point: `A1`, `A2`, ..., `B1`, ... (AREI 3.1.2.1: circuits are capital letters).
- **Everything with the same mark is one point**: a switch and the lamp(s) it switches share a mark (`B4` on the switch and on the
  lamp); two two-way switches and their lamp all get `B4`.
- Group sensibly, as an electrician would, and follow the AREI (Plugged checks it):
  - at most **8 socket outlets** per circuit (a double or triple socket counts as one; a fixed appliance or a group of lamps behind
    one switch also counts as one point) — 2.5 mm², 20 A;
  - lighting on its own circuits (16 A, 1.5 mm²); a home with more than two rooms has at least **two lighting circuits**;
  - **a circuit of its own** for the cooking plate, the oven, the washing machine, the dryer, the dishwasher and a charging station;
    also for a boiler, heating, air conditioning or microwave of 2600 W or more;
  - bathrooms, kitchen and outside sockets are best on circuits of their own rooms, not mixed with the living areas.
- Leave the mark out of the board (`bord`) and the meter.

### The plan of the architect behind the drawing

`plan_background` puts a picture of the plan behind a sheet (a JPEG or PNG of at most 800 kB: make one of the PDF page first). Bring it to size with
`measured`: two places on the sheet and how far apart they really are. Turn it off for printing with `printed: false` when the drawing is done.

### After drawing

- Look at every sheet with `view_sheet`, and put right what is on top of each other.

- Say what you drew (floors, rooms, number of points per circuit) and what you were unsure about, and give the link.
- What `check_project` still asks (measurements, title block, protections) is for the user.

## The boards on the wall (page Kasten)

What is clipped where in the real distribution boards, and what every output of a relay, dimmer or shutter module switches. `get_cabinets` lists the
boards; with `cabinet` one of them row by row; with `find` it answers "where is the breaker (or the relay) of the dining table?" with the place and the
way of the current to it; `view_cabinet` shows the front, or the diagram of one device.

- A board: `edit_cabinets`, `add_cabinet` with the model he bought (or its rows and the modules of each field), and the sheets of the eendraadschema in it.
- A device: `place` with its `element` (the id of the circuit, differential, connection or relay). Its name, rating, rooms and status then come from
  there; do not write them a second time. Only what has no element gets a `name` and `spec` of its own. Rows and places count from 1, from the top left.
  Between two fields is the plastic of the cover plates: a device lies within one field, and a comb busbar stops there too. A device that a photo shows
  across it has to move before the covers fit: put it on the nearest place and say so in its `note`.
- A relay module: `place` with `kind: module` and its `type`; then per output what it switches: the `element` behind it (the relay, dimmer or shutter of the
  eendraadschema), or the `contactor` in the board when it only drives that one. Place the contactors first, so the outputs can point at them.
- From a photo: count the modules from the left (a breaker of two poles is two wide, a compact one takes one), and look at the result beside the photo with
  `view_cabinet`. What you cannot read or only suppose gets `unsure: true` and a `note` that says why. **Never invent what an output switches.**
- `unplaced: true` tells which circuits of its sheets have no place yet, and which relays no output yet.

## The bedradingsschema and the board

`edit_pages` (schema `wiring`) makes a sheet, `edit_wiring` draws on it in millimetres: symbols with wires from terminal to terminal, or a board with rows
of DIN rail, its devices, comb busbars and the wires between them. Give what you make a `ref`, so the next steps can use it. `get_wiring` without a
page lists the devices and their poles. This is a drawing of its own, not linked to the circuits: the real boards are on the page Kasten.

## The project document (only for get_project / save_project)

JSON, owned by the editor: keep what you do not understand exactly as it is.
- `footer`: the title block (`straat`, `nr`, `postcode`, `gemeente`, `eigenaar`, `ean`, `tekenaar`, `datum`, `schaal` like `1:50`,
  `rev`, `dossier`, `stelsel` like `230V TT`, measurements `aardingsweerstand`, `isolatieweerstand`, `meetdatum`).
- `een`: pages of the eendraadschema `{id, name, tree}`; `tree` is nested `{id, type, label, info, p: {...}, children}`.
  A circuit has `type: "kring"` and `p: {polen, amp, curve, kabel, kortsl, tekst, lengte}`.
- `sit`: pages of the situatieschema `{id, name, walls: [{id, x1, y1, x2, y2, b}], items: [...]}` in **mm on an A4 sheet**; `b` (optional)
  makes a wall curved: the arc through both ends whose middle lies `b` mm from the straight line, along its left normal `(-dy, dx)`. A door
  or window on a curved wall has `k`, the curvature there
  (297 x 210, drawing area above the title block); real size = mm x scale / 1000. The scale is that of the page (`schaal`, like `1:100`,
  optional) or else `footer.schaal`. Items: `{kind: "sym", type, x, y, r, s, mark, node}`,
  `{kind: "text", txt, x, y, s, r, area}`, `{kind: "door" | "window", x, y, r, w, f, m}`. `node` links a symbol to an element of the
  eendraadschema. A page may have `symScale` (default 1.5): the plan draws its symbols at `s` times that, so keep `s` at 7.
- `planStyle`: how the plans are drawn, `{colours: false}` = all symbols black (default: a colour per kind); `paper` =
  `duplex` (A4, sockets and appliances on the front, lighting and controls on the back) or `a3` (default: A4). Only for printing.
- `checks`: what is known about the circuits, by the id of the circuit: `{status: tested | assumed | unknown, date, by, sure, notes, off,
  on, known, empty}` (`off` / `on`: the ids of the points that lost or kept their power; `known`: the ids that were on the circuit when the
  user said it is right). Do not write it by hand: record_test, confirm_circuit and write_notes do.
- `cabinets`: the boards on the wall (`get_cabinets` and `edit_cabinets` read and change them): `{id, name, place, model, rows, fields, sheets, note,
  devices: [{id, kind, row, mod, w, node, name, spec, type, outputs: [{id, code, name, node, device}], ...}]}`; `row` and `mod` count from 0 here.
- `wire`: pages of the bedradingsschema (`get_wiring` and `edit_wiring` read and change them).

# Demo storyboard (tomorrow's build) — contract between A1 Content and A4 App

Flow (reuse Plants flow, routes in js/router.js): Loading → Start → short tour (reuse) → S1 → S2 → S3 → S4 → S5 → S6 quiz → score → summary.
Stepper sections (5 dots): `module`, `sun`, `shade`, `fix`, `quiz`. Languages for the demo: en + gu (other 5 keep English fallback).
Voice: en + gu clips generated later by the orchestrator from strings (key = manifest key). App must run silent if a clip is missing
(the template already falls back to browser TTS / silence).

## S1 · Mission (hook, side card)  key prefix `s1`
Camera flies the rooftop (overview → array → inverter). Card: "This ITI rooftop system should give about X kWh today, but it is
giving much less. You are the solar technician. Find out why." One tap to start. Inverter display shows live AC power.

## S2 · Inside a module (`module`)  key prefix `s2`
Switch to module_hero.glb on a clean stage; it explodes into layers. Tap a layer label → zoom + card (what it is, why it matters).
Layers: glass, EVA, cells, backsheet, frame, junction box + 3 bypass diodes, cables + MC4. Next unlocks after all 7 seen (gentle, as Plants).
Check question (MCQ): "Why does a module have bypass diodes?" → "So a shaded group of cells does not block the whole module."

## S3 · Sun, tilt & direction (`sun`)  key prefix `s3`
Real sun over Ahmedabad. Controls: date (presets: 21 Mar, 21 Jun, 21 Dec) + time slider 06:00–19:00, tilt dial 0–60°, direction
dial (N/E/S/W, 0–360°). Live: sun in sky + real shadows, panel POA W/m², array DC W, AC W on inverter, "today's energy" kWh.
Predict task: "Set the tilt and direction that give the MOST energy in a year." Feedback compares to best (south, ~ latitude tilt 20–25°).
Check: "In Gujarat, which way should fixed panels face?" → South.

## S4 · Shading lab (`shade`)  key prefix `s4`
Camera close on the array. Draggable shade objects: leaf, bird dropping, a paper sheet; plus "move the sun to the morning" to see
the water-tank shadow fall on the array. Live I-V and P-V chart (one module and the whole array toggle), Isc/Voc/Pmp readouts,
the 3 bypass-diode indicators light when a diode conducts. Show "the curve gets a step" message.
Tasks: (1) Shade ONE cell → predict power drop (small / about one-third / almost all) → see it. (2) Shade a full column pair → diode on.
Check: "One leaf covers one cell. Why does power fall a lot more than 1/144?" → "Cells are in series; the weakest cell limits the current until the bypass diode turns on."

## S5 · Troubleshoot (`fix`)  key prefix `s5`
Hidden fault, randomly one of: `soiling` (dust on S1, −25%), `crack` (cracked cell → hotspot in M06), `fuse` (S2 string fuse blown → S2 = 0 A),
`mc4` (loose MC4 on S1 + → hot connector, extra series resistance, −8%). Tools (buttons in the card):
- Inverter screen (fault code / string currents S1 S2 / today kWh)
- Clamp meter on S1 / S2 (reads engine current)
- Thermal camera (false-colour view of array & connectors; cell temps from engine cellPower)
- Visual inspection (close-up camera)
Student collects ≥2 pieces of evidence (evidence list fills up), then picks the cause from 4 options and an action
(clean / report cracked module for replacement / check & replace fuse after isolation by a qualified person / re-crimp connector after isolation).
Right → fix animation + power back to normal. Wrong → hint pointing to unused evidence. Safety note: real DC work only after isolation by trained staff.

## S6 · Quiz (5 MCQ, reuse Plants choose()) + score + summary  key prefix `q`, `sum`

# Reference flow: "Swiftee Solar PV Lab" prototype (derived 2026-12-22)

The manager asked that Solar PV Lab follow the flow of this reference prototype. This file records that flow completely, so the
reference folders (`solar-pv-lab/` source, `dist/` build) can be deleted. Its full text (English + draft Gujarati, 650 keys) is in
`strings-reference.json`; screenshots of every screen are in `shots/`. How our app compares: `gap-analysis.md`.

Source: `solar-pv-lab` v0.1.0 (Vite + three.js 0.170), built from *Swiftee-Solar-PV-Lab-Project-Brief.html* v1.0 (the brief itself
was not in the folder). Its README calls itself a "working prototype" with procedural placeholder geometry; physics, safety text
and Gujarati are marked as drafts needing SME sign-off.

## 1. Shell (same ConveGenius 3D-sim playbook as ours)

Loader (room-grid SVG, progress bar, 45 s stall watchdog with localized Retry) → start screen (logo card, title, tagline,
English / ગુજરાતી toggle, theme button, yellow "Let's start") → first-launch tour (8 spotlight steps: welcome, turn & zoom
gestures, task card, readings column, dock, views, language, full screen; remembered in localStorage) → lesson → score →
"What you learned" → (optional) trainer report.

## 2. The lesson: 15 steps in 6 phases

The stepper shows the **6 phases** as dots (Install · Explore · Experiment · Configure · Diagnose · Assess) plus "Step n of 15".
Each step has: a title (shown in the header), one instruction (task card), a task checklist (acceptance conditions), the
step's own controls and live readings (right column), and 0–2 checks for understanding (CFUs) asked when the learner presses Next.

| Step | Phase | Title | What the learner does (tasks = acceptance conditions) | CFU after it |
|---|---|---|---|---|
| s00 | Install | Install the system | Guided build, 9 steps in ITI order (see §3). One target at a time glows as a ghost in place; tap installs it | 00 polarity |
| s01 | Explore | Our rooftop solar plant | Sunrise flythrough to the running system; "Can sunlight run our training centre?" → button **Explore system** | — |
| s02 | Explore | Safety inspection | Find the **5 hazards** on the roof (red markers, or the list): unprotected roof edge, open electrical cabinet, damaged cable insulation, panel in sunlight, trip hazard in walkway. PPE object explains PPE + harness | 01 live DC (critical) |
| s03 | Explore | Know the system parts | Tap all **9 components** in 3D or in the list, in energy order: PV module, mounting structure, array junction box (AJB), DC cable, DCDB, inverter, ACDB, net meter, earthing | 02 pick the inverter |
| s04 | Explore | Building blocks of a solar array | Tap each level: **cell → module → string → array** (camera moves per level) | 03 order the 4 levels |
| s05 | Explore | Inside a solar module | Explode slider; tap ≥ 3 of 7 layers (front glass, front EVA, cells, rear EVA, backsheet, frame, junction box + bypass diodes); zoom into one cell (cross-section) | 04 pick the cell layer |
| s06 | Experiment | Sunlight, heat and power | **Predict first** (power increases / decreases / same), then change irradiance (clear / hazy / cloudy / overcast slider) and cell temperature, one at a time; live **I–V curve** with Isc, Voc, MPP, V×I rectangle, STC reference | 05 half the light |
| s07 | Experiment | Direction and tilt | Starts at a poor position (5°, 240° SW, 09:30). **Two goals**: (1) point the panel at the sun now (≥ 97 % of best), (2) best fixed position for the whole day (≥ 98 %). Tilt, azimuth, hour sliders; compass + sun path | 06 south ~23° |
| s08 | Configure | Series and parallel connections | On a **training bench**: wire 2 modules in series, read the meter; then in parallel, compare (virtual terminals A+ A− B+ B− IN+ IN−) | 07 task: make ~60 V; 08 which gives more power (both equal) |
| s09 | Configure | Build the four-panel array | Wire **2 strings of 2 in series, both strings in parallel** to the AJB (2S2P); inverter must run. Shorts blocked; topology validated | 09p all 4 in series → 120 V |
| s10 | Experiment | Shadow on the panels | Move the sun into the afternoon → water-tank shadow; **X-ray** shows which cell group/bypass diode is hit; shade cases (noon none, 14:30 small, 15:15 large, cloud); try **site B** (open roof) | 09 why a small shadow costs a lot |
| s11 | Experiment | Temperature and hotspots | Raise cell temperature, watch power (power-vs-temperature graph); switch on the **thermal camera** and tap the hot cell (M2) | 10 25→65 °C gives ~840 W |
| s12 | Experiment | Follow the electricity | Tap the **6 stages**: PV array (DC) → DCDB → inverter DC→AC → ACDB → training-room loads → net meter & grid; DC vs AC **waveforms**; 96 % efficiency, loss shown | 11 numeric: 800 W × 0.96 = 768 |
| s13 | Diagnose | Find the fault | Output below rating. **8 tools** → evidence → **diagnosis** (8 options) → **remedy** (8 options) → before/after output. Diagnosis refused until a tool that shows that fault's evidence was used | 12 isolate first (critical) |
| s14 | Assess | Final practical assessment | **2 new faults** (not the one from s13), fewer hints, same tools; then Finish | — |

Then: **score** → **What you learned** (7 tiles: Safety, Install, Parts, Wiring, Sun and heat, Shadow, Faults) with buttons
*Retake assessment* (back to s14), *Play again* (clears progress, s00), *Trainer report*.

Gating: **Next is disabled** until the step's tasks are done; then it reads **Check** while a CFU is pending, and **Finish** on the
last step. Trainer role (`?trainer=1`) and demo mode skip the gate. Previous is always allowed. A language switch keeps all state.

## 3. s00 guided installation (DGT Solar Technician CTS practicals 123–148; Rooftop Solar PV 60 h practicals 15–20)

The right column lists the 9 steps; the current one is highlighted. Power stays off until step 9.

1. Wear PPE (helmet, gloves, safety shoes)
2. Place the ballast base
3. Fix the mounting structure (faces south) → choose the tilt for Gujarat (10° / **23°** / 45°)
4. Mount panels 1–4
5. Earthing first (frames + structure to the DC earth pit), then the lightning arrester with its own earth pit
6. Join string 1 and string 2 with MC4 ("push until it clicks"), fit the AJB
7. DC cable + DCDB → inverter (not switched on) → ACDB (MCB, AC SPD) with its own AC earth → net meter (fitted by the DISCOM)
8. Pre-commissioning tests with the DC isolator OFF: Voc and polarity of each string, earth resistance (< 5 Ω), insulation resistance (> 1 MΩ)
9. Switch on in the safe order: **ACDB MCB → DC isolator → inverter** (a wrong-order tap explains why). "Done. Solar power now runs the training room."

## 4. Checks for understanding (CFUs)

Feedback that teaches: a wrong first try shows a hint for that option (option crossed out) and allows a second try; a second wrong
try reveals the answer with its explanation. *Task* CFUs (do it in 3D) are never revealed. Wrong answers to **critical** CFUs set a
safety flag on the report. Types: choice (tap answers immediately, no Submit), pick (tap the part in 3D or the list), order,
numeric, task.

| CFU | Type | Question | Answer | Competency |
|---|---|---|---|---|
| 00 | choice, critical | String 1 reads +75 V, string 2 reads −75 V. What do you do? | Correct the + and − of string 2, then measure again | safety |
| 01 | choice, critical | Noon; AC MCB and DC isolator OFF. Is the panel→DCDB cable safe to touch? | No — panels in light keep it live | safety |
| 02 | pick | Tap the part that changes DC into AC | inverter | identification |
| 03 | order | Arrange from smallest to largest | cell → module → string → array | identification |
| 04 | pick | Tap the layer that turns light into electricity | cells | identification |
| 05 | choice | 1,000 W/m² gives 1,000 W; a cloud cuts it to 500 W/m², same temperature. Power is about… | 500 W | measurement |
| 06 | choice | Fixed rooftop array in Gujarat: most energy over the year? | Facing south, tilt about 23° | measurement |
| 07 | task | Connect the two bench modules to get about 60 V | series, 60 V | configuration |
| 08 | choice | Two modules: which connection gives more power? | Both give the same | configuration |
| 09p | choice | If all 4 modules were in one series string, the array would give… | 120 V · 8.33 A · 1,000 W | configuration |
| 09 | choice | A shadow covers only a few cells but power drops much more. Why? | Cells are in series — a shaded cell limits its whole group | explanation |
| 10 | choice | Same sunlight; cell temperature 25 → 65 °C. The 1,000 W array now gives about… | 840 W | measurement |
| 11 | numeric | Inverter gets 800 W DC at 96 % efficiency. Watts AC? | 768 (±1) | measurement |
| 12 | choice, critical | Before re-joining a loose MC4 connector at noon, what do you do first? | AC MCB off, then DC isolator off | safety |

## 5. Troubleshooting (s13) and assessment (s14)

Tools: monitoring dashboard · irradiance meter · DC clamp meter · thermal camera · temperature sensor · visual check · inverter
display · tilt meter + compass. Evidence lines are generated from live readings; the fault's identity is never shown.

| Fault | Diagnosis | Remedy | Evidence tools |
|---|---|---|---|
| cloud (environmental) | Cloud cover — not a fault | No repair — output matches expected for the weather | irradiance, dashboard, clamp |
| tankShade | Partial shading | Shift the array to the shadow-free site B | visual, clamp, irradiance |
| dust | Soiled module | Clean with water and a soft cloth, morning or evening | visual, clamp |
| openString | Open string | Switch off AC, then DC isolator, then re-join the MC4 | clamp, visual |
| highTemp (environmental) | High cell temperature — expected loss | No repair — explain heat loss | temperature, thermal |
| inverter | Inverter not feeding AC | Check grid + ACDB MCB; else call inverter service | inverter, dashboard |
| hotspot | Abnormal hotspot | Clean and recheck; if still hot, send for inspection | thermal |
| orientation | Wrong direction or tilt | Re-set: face south, tilt about 23° | angle, irradiance |

s13 picks 1 fault (seeded, replayable; trainer can force one); s14 picks 2 compatible new ones. Before/after output is shown.

## 6. Scoring and trainer report

Score screen: 3 stars from the rubric total (≥ 85 / 60 / 30 %), ring = % of CFUs right first time, counts "correct" and "needed
another try". CFU score: 1 first try, 0.6 after hints, 0 revealed/not done.

Trainer report ("Performance summary", printable to PDF): 6 competencies with weights — Safety awareness 20 %, Component
identification 10 %, System configuration 20 %, Measurement interpretation 20 %, Fault diagnosis 20 %, Explanation of corrective
action 10 %; each with level 1–3; safety flag if a critical CFU was missed; first-try count, hints, evidence count; faults
diagnosed; before/after output; "needs practice" list and follow-up text. Safety also credits hazards found (of 5),
identification credits components explored (of 9), measurement credits the s07 goal, diagnosis/explanation come from s13 + s14.

## 7. Modes

* **Classroom** (default): s00–s14 as above.
* **Stall demo** `?mode=demo` — the Vibrant Gujarat booth route, ~4 minutes, opens in Gujarati, guarded navigation, one-tap
  restart, **auto-restart after 75 s idle with a 15 s warning**, HUD scaled 1.22× on ≥ 1920×1080:
  d0 3-tap install (panels · board · switch on AC→DC→inverter) → d1 Ask Swiftee (assistant explains solar in Gujarati) →
  d2 inside a module → d3 tilt and direction → d4 afternoon tank shadow → d5 X-ray: bypass diode → d6 find the fault (open
  string) → d7 power restored. No CFUs, Next always enabled.
* **Trainer** `?trainer=1`: all steps unlocked, fault identity visible. Fault/seed via URL only (no on-screen settings).

## 8. Reference system and physics (for comparison only)

1 kW array: 4 × 250 W 60-cell modules, **2S2P**, illustrative module Voc 37.5 V, Isc 8.9 A, MPP 30 V / 8.33 A; inverter fixed
96 %, MPPT window 45–100 V; PVWatts-style point model with a simplified equinox sun path; bounded substring/bypass mismatch model
(not a full I–V solver). Settings needing SME approval are listed in its README.

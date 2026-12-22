# Solar PV Lab — content spec (A1 · learning content & localisation)

Owner: A1. Files: `docs/content-spec.md` (this) and `docs/strings-content.json` (`{ "en": {…}, "gu": {…} }`).
Totals: **315 keys** (en = gu, same order), **6 scenes** (S1–S5 + S6 quiz/score/summary). Other 5 languages: fall back to `en`.
The orchestrator merges `strings-content.json` into `assets/text/strings.json` (replace `en` and `gu`; keep `languages`, `aliases`).

## 0. Wiring notes for A4 (read first)

- **Conventions.** `*D` = description for a label/card. `*o` = MCQ options (array). `*h` = per-option hint array, aligned with `*o`, with `""` at the
  correct index. `*ok` / `*no` = explanation after a right / wrong answer (same pattern as Plants `q1ok` / `q1no`).
  `*_vo` = voice-over script for that scene (no numbers inside VO, so pre-recorded clips never go stale).
- **Correct indices** (app keeps these in code, as Plants `QZ`): `s2_qo` → 0 · `s3_qo` → 0 · `s4_qo` → 0 · `s4_predictO` → 1 (but show the engine's real
  `{pct}` via `s4_predictRes`) · quiz `q1o` → 1 · `q2o` → 1 · `q3o` → 0 · `q4o` → 1 · `q5o` → 2. Shuffle is fine; the hint arrays move with options.
- **Router plug-ins for `choose()`**: Plants passes `hints: [...]` per option — pass `t(prefix+'h')` directly (empty string at the correct index).
- **S5 cause/action**: `s5_causeO[i]` and `s5_actionO[i]` share index i with `s5_causeIds[i]` = engine fault id (`soiling`, `crack`, `fuse`, `mc4`).
  Correct = both indices equal the hidden fault. Cause right + action wrong → `s5_pairWrong`. Cause wrong → `s5_wrong` + `s5_fault_<id>_hint`
  (or `s5_hintUnused` with `{tool}` = the label of a tool not yet used). Right → `s5_fault_<id>_ok` + `s5_fixed`.
- **Evidence list entries**: inverter → `s5_evInv` (numbers from engine) + `s5_fault_<id>_inv`; clamp → `s5_evClamp` + `s5_fault_<id>_clamp`;
  thermal → `s5_fault_<id>_thermal`; visual → `s5_fault_<id>_visual`. Show `s5_safetyT` + `s5_safety1–4` when S5 opens and `s5_safetySim` on fix.
- **Stepper labels**: router calls `t(mode)` → keys `module`, `sun`, `shade`, `fix`, `quiz` are included.
- **Placeholders** (app fills, never hard-code): `{exp}`, `{now}` kWh (dailyEnergy without/with fault), `{w}` W AC, `{deg}` sun elevation,
  `{pct}`, `{n}`, `{t}`, `{s1}`, `{s2}`, `{a}` A, `{s}` string name, `{kwh}`, `{tool}`, `{lang}`.
- **Plants keys dropped** (plant content, not used): tree*/shrub*/herb*/climber*/creeper*, ex_*, ap_*, apply*, sort*, opt*, lbl*, sfS, sfCExpl,
  tryB1–3, tryM1–3, tryChalQ, tryChalSub, tryRespNo, tryRespYes, tryKey, ageLbl, yrs, selectPlant, chooseChars, q1–q5 plant versions.
  If js still calls one of these during the transition it will show the key name — remove the call.

## 1. Key index

Counts by prefix: chrome 93 · s1 14 · s2 26 · s3 34 · s4 39 ·
s5 76 · q 25 · sum 8.

### Chrome (re-themed from Plants; same keys, same behaviour)
| Key | Type | Placeholders | English |
|---|---|---|---|
| `title` | string |  | Solar PV Lab |
| `tagline` | string |  | See how a rooftop solar plant works. Then find its fault. |
| `start` | string |  | Let's Start |
| `loading` | string |  | Loading… |
| `previous` | string |  | Previous |
| `next` | string |  | Next |
| `langTitle` | string |  | Choose your language |
| `cancel` | string |  | Cancel |
| `langApply` | string |  | Apply |
| `langDoneT` | string |  | Language selected! |
| `langDoneB` | string | {lang} | Now in {lang}. |
| `theme` | string |  | Change theme |
| `btnLang` | string |  | Language |
| `btnTheme` | string |  | Theme |
| `btnFullscreen` | string |  | Full screen |
| `btnFullscreenExit` | string |  | Normal screen |
| `btnReplay` | string |  | Replay |
| `labels` | string |  | Labels |
| `activity` | string |  | Activity |
| `quiz` | string |  | Quiz |
| `cont` | string |  | Continue |
| `labelsHint` | string |  | Click a label. |
| `labelsHintT` | string |  | Tap a label. |
| `labelsBack` | string |  | Tap the highlighted label again to see all the labels. |
| `question` | string |  | Question |
| `submit` | string |  | Submit |
| `correct` | string |  | Correct! |
| `incorrect` | string |  | Incorrect! |
| `tryAgain` | string |  | Try again |
| `tExplore` | string |  | Turn and zoom |
| `tLang` | string |  | Language |
| `tTheme` | string |  | Light or dark |
| `tFs` | string |  | Full screen |
| `tReplay` | string |  | Start again |
| `tReplayB` | string |  | Play the lesson again. |
| `tWelcome` | string |  | Welcome, technician! |
| `tWelcomeB` | string |  | Let's look at the buttons. |
| `tLangB` | string |  | Change the language. |
| `tThemeB` | string |  | Change the colours. |
| `tFsB` | string |  | Make it bigger. |
| `tFsExitB` | string |  | Go back to normal size. |
| `tNext` | string |  | Next |
| `tDone` | string |  | Done |
| `tSkip` | string |  | Skip |
| `tBack` | string |  | Back |
| `tNormal` | string |  | Normal screen |
| `qzSummary` | string |  | Your score |
| `qzCorrect` | string |  | Correct |
| `qzIncorrect` | string |  | Incorrect |
| `qzAccuracy` | string |  | Accuracy |
| `topicSummary` | string |  | You have completed the Solar PV Lab. You saw the layers inside a module. You set the best tilt and direction. You saw how a small shadow cuts power. You found a fault using evidence. And you learned to stay safe with DC. |
| `hintOrbit` | string |  | Drag to turn |
| `retry` | string |  | Retry |
| `errLoad` | string |  | Could not load the simulation. Please check your internet connection and try again. |
| `errWebGL` | string |  | This device or browser cannot show 3D graphics (WebGL is off or not supported). Please try another browser, such as Chrome. |
| `playAgain` | string |  | Play again |
| `retakeQuiz` | string |  | Retake quiz |
| `learned` | string |  | What you learned |
| `watch` | string |  | Watch |
| `explored` | string | {n} {t} | {n}/{t} |
| `exploreAll` | string |  | Explore all seven parts to continue. |
| `nextSkip` | string |  | Not done yet? You can still go to the next part if you want. |
| `stepOf` | string | {n} {s} {t} | Step {n} of {t}: {s} |
| `a11yCanvas` | string |  | 3D rooftop with a solar PV array, inverter and cables |
| `a11ySettings` | string |  | Settings |
| `a11yNav` | string |  | Section navigation |
| `ctrlMouse` | string |  | Mouse Controls |
| `ctrlTouch` | string |  | Touch Controls |
| `ctrlRotate` | string |  | To rotate |
| `ctrlTap` | string |  | To interact |
| `ctrlZoom` | string |  | To zoom |
| `ctrlMouseRotate` | string |  | Hold left click to rotate |
| `ctrlMouseTap` | string |  | Select labels and objects |
| `ctrlMouseZoom` | string |  | Use scroll wheel to zoom |
| `ctrlTouchRotate` | string |  | Touch and move to rotate |
| `ctrlTouchTap` | string |  | Touch labels and objects |
| `ctrlTouchZoom` | string |  | Pinch to zoom |
| `rotateTitle` | string |  | Please rotate your device |
| `langSub` | string |  | Select the language you would like to learn in. |
| `predictYes` | string |  | Yes! |
| `predictNotQuite` | string |  | Not quite. |
| `predictWatch` | string |  | Now watch. |
| `fsTipIOS` | string |  | For full screen on iPhone: tap Share, then "Add to Home Screen". Open the lab from there. |
| `fsTip` | string |  | Full screen is not available in this browser. Try Chrome. |
| `keepTrying` | string |  | Keep trying! You can do better! |
| `choose` | string |  | Choose |
| `activityDone` | string |  | Well done! The activity is complete. |
| `tryTitle` | string |  | Your mission |
| `tryLead` | string |  | This rooftop solar plant is giving less energy than it should. Find out why. |
| `module` | string |  | Module |
| `sun` | string |  | Sun & tilt |
| `shade` | string |  | Shading |
| `fix` | string |  | Troubleshoot |

### S1 · Mission
| Key | Type | Placeholders | English |
|---|---|---|---|
| `s1_title` | string |  | Your mission |
| `s1_body` | string | {exp} {now} | This ITI rooftop system should give about {exp} kWh today. But it is on track for only {now} kWh. You are the solar technician. Find out why. |
| `s1_inv` | string | {w} | Inverter: {w} W AC now |
| `s1_start` | string |  | Start the job |
| `s1_plan` | string |  | Today's plan: 1. Inside a module. 2. Sun and tilt. 3. Shading. 4. Find the fault. 5. Quiz. |
| `s1_vo` | string |  | Welcome to the ITI rooftop. This solar plant is giving less energy than it should. You are the solar technician. First, let's see how it works. Then we will find the fault. |
| `s1_lblArray` | string |  | Solar array: 8 modules, 2 strings |
| `s1_lblInverter` | string |  | Inverter: changes DC to AC |
| `s1_lblDcdb` | string |  | DC box (DCDB): fuses and DC switch |
| `s1_lblAcdb` | string |  | AC box (ACDB) |
| `s1_lblMeter` | string |  | Net meter |
| `s1_lblEarth` | string |  | Earthing |
| `s1_lblTank` | string |  | Water tank |
| `s1_lblMc4` | string |  | MC4 connectors |

### S2 · Inside a module
| Key | Type | Placeholders | English |
|---|---|---|---|
| `s2_title` | string |  | Inside a module |
| `s2_lead` | string |  | A module is made of layers, like a sandwich. Tap each label to see what it does. |
| `s2_vo` | string |  | This is one solar module. It is made of layers, like a sandwich. Tap each label to see what each layer does. |
| `s2_hint` | string |  | Tap each label. |
| `s2_spec` | string |  | Rated: 540 Wp · Vmp 41.6 V · Imp 13.0 A · Voc 49.6 V · Isc 13.9 A |
| `s2_glass` | string |  | Glass |
| `s2_glassD` | string |  | Strong tempered glass, about 3.2 mm thick, protects the cells. It lets sunlight in. Dust on the glass blocks light. |
| `s2_eva` | string |  | EVA |
| `s2_evaD` | string |  | EVA is a clear plastic layer. It glues the cells to the glass and the backsheet. It keeps out water and air. |
| `s2_cells` | string |  | Cells |
| `s2_cellsD` | string |  | This module has 144 half-cut silicon cells. Sunlight on a cell makes DC electricity. The cells are joined in series, in 3 groups. |
| `s2_backsheet` | string |  | Backsheet |
| `s2_backsheetD` | string |  | The backsheet is the white plastic sheet at the back. It protects the cells from water. It is an insulator, so it keeps the current safely inside. |
| `s2_frame` | string |  | Frame |
| `s2_frameD` | string |  | The aluminium frame makes the module strong. Clamps hold the frame to the mounting structure. The frame is earthed for safety. |
| `s2_jbox` | string |  | Junction box & bypass diodes |
| `s2_jboxD` | string |  | The junction box is on the back. Inside are 3 bypass diodes, one for each group of 48 cells. If a group is shaded, its diode carries the current around it. |
| `s2_cables` | string |  | Cables & MC4 |
| `s2_cablesD` | string |  | Two solar cables come out: plus (+) and minus (−). MC4 connectors join modules quickly and keep water out. Never pull MC4s apart while current flows. |
| `s2_layers` | array[7] |  | [0] Glass / [1] EVA / [2] Cells / [3] Backsheet / [4] Frame / [5] Junction box & bypass diodes / [6] Cables & MC4 |
| `s2_layerIds` | array[7] |  | [0] glass / [1] eva / [2] cells / [3] backsheet / [4] frame / [5] jbox / [6] cables |
| `s2_q` | string |  | Why does a module have bypass diodes? |
| `s2_qo` | array[4] |  | [0] So a shaded group of cells does not block the whole module / [1] To change DC into AC / [2] To keep the module dry / [3] To make the module stronger |
| `s2_qh` | array[4] |  | [0] — / [1] The inverter changes DC into AC, not the diode. / [2] The glass, EVA and backsheet keep water out. / [3] The frame makes the module strong. |
| `s2_qok` | string |  | Correct! Cells are in series. One shaded group could block the current. Its bypass diode lets the current go around it. |
| `s2_qno` | string |  | Not quite. Cells are in series, so one shaded group can block the current. The bypass diode lets the current go around that group. |

### S3 · Sun, tilt & direction
| Key | Type | Placeholders | English |
|---|---|---|---|
| `s3_title` | string |  | Sun, tilt and direction |
| `s3_lead` | string |  | Change the date and time to move the sun. Then turn and tilt the panels. Watch the power. |
| `s3_vo` | string |  | This is the real sun over Ahmedabad. Change the date and the time. See how the sun moves across the sky. Now change the tilt and the direction of the panels. Watch the power and today's energy. |
| `s3_date` | string |  | Date |
| `s3_dates` | array[3] |  | [0] 21 March / [1] 21 June / [2] 21 December |
| `s3_time` | string |  | Time |
| `s3_tilt` | string |  | Tilt |
| `s3_dir` | string |  | Direction |
| `s3_dirs` | array[4] |  | [0] N / [1] E / [2] S / [3] W |
| `s3_dirNames` | array[4] |  | [0] North / [1] East / [2] South / [3] West |
| `s3_poa` | string |  | Sunlight on panel |
| `s3_dc` | string |  | Array DC power |
| `s3_ac` | string |  | Inverter AC power |
| `s3_energy` | string |  | Today's energy |
| `s3_sunH` | string | {deg} | Sun height: {deg}° |
| `s3_night` | string |  | The sun has set. No power now. |
| `s3_noteMar` | string |  | In March, the sun rises in the east and sets in the west. |
| `s3_noteJun` | string |  | In June, the noon sun is almost overhead in Ahmedabad. |
| `s3_noteDec` | string |  | In December, the sun stays low in the south. Shadows are long. |
| `s3_predictQ` | string |  | Task: set the tilt and direction that give the MOST energy in a year. |
| `s3_predictHint` | string |  | Tip: try all three dates. A good setting works well in every season. |
| `s3_check` | string |  | Check my setting |
| `s3_fbScore` | string | {pct} | Your setting gives {pct}% of the best yearly energy. |
| `s3_fbBest` | string |  | Excellent! Facing south, tilted about 20–25°. This is very close to the best for Ahmedabad. |
| `s3_fbDir` | string |  | Turn the panels to face south. In Gujarat, the sun is in the southern sky for most of the year. |
| `s3_fbFlat` | string |  | Tilt the panels a little more. Try about 20–25°, close to Ahmedabad's latitude of 23°. |
| `s3_fbSteep` | string |  | That is too steep for the whole year. Try about 20–25°. |
| `s3_fbDust` | string |  | A small tilt also helps rain wash dust off the glass. |
| `s3_rule` | string |  | Rule of thumb: face south, and tilt about equal to the latitude. |
| `s3_q` | string |  | In Gujarat, which way should fixed panels face? |
| `s3_qo` | array[4] |  | [0] South / [1] North / [2] East / [3] West |
| `s3_qh` | array[4] |  | [0] — / [1] Gujarat is north of the equator, so the sun is mostly in the south. North-facing panels get less light. / [2] East-facing panels get good sun only in the morning. / [3] West-facing panels get good sun only in the evening. |
| `s3_qok` | string |  | Correct! Gujarat is north of the equator. The sun is in the southern sky for most of the year. So fixed panels face south. |
| `s3_qno` | string |  | Not quite. Gujarat is north of the equator. The sun is in the southern sky for most of the year. So fixed panels face south. |

### S4 · Shading lab
| Key | Type | Placeholders | English |
|---|---|---|---|
| `s4_title` | string |  | Shading lab |
| `s4_lead` | string |  | Drag a leaf, a bird dropping or paper onto the panels. Watch the curves. |
| `s4_vo` | string |  | Even a small shadow can cut a lot of power. Put a leaf on one cell. Watch the I-V curve and the power. |
| `s4_leaf` | string |  | Leaf |
| `s4_dropping` | string |  | Bird dropping |
| `s4_paper` | string |  | Paper sheet |
| `s4_tankShadow` | string |  | Move the sun to morning |
| `s4_clear` | string |  | Remove all shade |
| `s4_viewModule` | string |  | One module |
| `s4_viewArray` | string |  | Whole array |
| `s4_chartIV` | string |  | I-V curve |
| `s4_chartPV` | string |  | P-V curve |
| `s4_axisV` | string |  | Voltage (V) |
| `s4_axisI` | string |  | Current (A) |
| `s4_axisP` | string |  | Power (W) |
| `s4_isc` | string |  | Isc |
| `s4_voc` | string |  | Voc |
| `s4_pmp` | string |  | Pmax |
| `s4_iscD` | string |  | Short-circuit current |
| `s4_vocD` | string |  | Open-circuit voltage |
| `s4_pmpD` | string |  | Maximum power |
| `s4_diode` | string | {n} | Bypass diode {n} |
| `s4_diodeOn` | string |  | ON – carrying current around the shaded cells |
| `s4_diodeOff` | string |  | OFF |
| `s4_step` | string |  | The curve gets a step. A bypass diode is now carrying the current. |
| `s4_task1` | string |  | Task 1: Put the leaf on ONE cell. First, predict. |
| `s4_predictQ` | string |  | A leaf covers one cell of this module. How much power will the module lose? |
| `s4_predictO` | array[3] |  | [0] Very little (less than 1%) / [1] About one-third / [2] Almost all |
| `s4_predictRes` | string | {pct} | The module lost {pct}% of its power. |
| `s4_predictExpl` | string |  | One cell is only 1/144 of the module. But it limits the current of its whole group of 48 cells. So the bypass diode turns on, and that group is skipped. |
| `s4_task2` | string |  | Task 2: Cover two full columns of cells with the paper. Watch the bypass diode. |
| `s4_task2Done` | string | {n} | Diode {n} is ON. That cell group is skipped, so the module gives about two-thirds of its power. |
| `s4_tankMsg` | string |  | In the morning, the water tank's shadow falls on the array. Always check for shadows before you install. |
| `s4_hotspot` | string |  | A shaded cell can heat up. This is called a hot spot. Bypass diodes help to prevent it. |
| `s4_q` | string |  | One leaf covers one cell. Why does power fall a lot more than 1/144? |
| `s4_qo` | array[4] |  | [0] Cells are in series; the weakest cell limits the current until the bypass diode turns on / [1] The leaf makes the whole module cold / [2] The inverter switches off when it sees a leaf / [3] The leaf blocks light on all 144 cells |
| `s4_qh` | array[4] |  | [0] — / [1] Temperature is not the reason. Look at the current. / [2] The inverter keeps running. Look at the module curve. / [3] The leaf covers only one cell. But that cell is in series with the others. |
| `s4_qok` | string |  | Correct! Cells in series carry the same current. The weakest cell pulls the current down. Then the bypass diode turns on. |
| `s4_qno` | string |  | Not quite. Cells in series carry the same current. The weakest cell pulls the current down. Then the bypass diode turns on. |

### S5 · Troubleshoot
| Key | Type | Placeholders | English |
|---|---|---|---|
| `s5_title` | string |  | Troubleshoot the plant |
| `s5_lead` | string |  | The plant is giving less energy. Use the tools. Collect at least 2 clues. Then choose the cause and the action. |
| `s5_vo` | string |  | Now you are the technician. Use the tools to collect clues. Look at the inverter screen. Measure each string with the clamp meter. Use the thermal camera. Look closely at the modules. Then choose the cause and the fix. |
| `s5_tools` | string |  | Tools |
| `s5_toolInv` | string |  | Inverter screen |
| `s5_toolClampS1` | string |  | Clamp meter on S1 |
| `s5_toolClampS2` | string |  | Clamp meter on S2 |
| `s5_toolThermal` | string |  | Thermal camera |
| `s5_toolVisual` | string |  | Look closely |
| `s5_evidence` | string |  | Clues (evidence) |
| `s5_evNone` | string |  | No clues yet. Use a tool. |
| `s5_evNeed` | string |  | Collect at least 2 clues to continue. |
| `s5_evCount` | string | {n} | {n} clues |
| `s5_invStatus` | string |  | Status |
| `s5_invRunning` | string |  | Running |
| `s5_invNoCode` | string |  | No fault code |
| `s5_invS1` | string |  | String S1 |
| `s5_invS2` | string |  | String S2 |
| `s5_invToday` | string |  | Today |
| `s5_invAc` | string |  | AC power |
| `s5_evInv` | string | {kwh} {s1} {s2} | Inverter: S1 {s1} A, S2 {s2} A. Today {kwh} kWh. |
| `s5_evClamp` | string | {a} {s} | Clamp meter: {s} = {a} A |
| `s5_clampNote` | string |  | A clamp meter measures DC current without touching the wire. |
| `s5_thermalNote` | string |  | Hot parts look yellow and white. Cool parts look purple. |
| `s5_causeQ` | string |  | What is the cause? |
| `s5_causeO` | array[4] |  | [0] Dust on the modules (soiling) / [1] A cracked cell in one module / [2] A blown string fuse / [3] A loose MC4 connector |
| `s5_causeIds` | array[4] |  | [0] soiling / [1] crack / [2] fuse / [3] mc4 |
| `s5_actionQ` | string |  | What should be done? |
| `s5_actionO` | array[4] |  | [0] Clean the modules with water and a soft brush / [1] Report the cracked module for replacement / [2] After isolation by a qualified person, check and replace the fuse / [3] After isolation by a qualified person, re-crimp or replace the MC4 connector |
| `s5_wrong` | string |  | Not quite. Look at the clues again. |
| `s5_pairWrong` | string |  | The cause is right, but the action is not. What fixes this fault? |
| `s5_hintUnused` | string | {tool} | Try the {tool}. You have not used it yet. |
| `s5_choose` | string |  | Choose cause and action |
| `s5_fixed` | string |  | Fixed! The power is back to normal. |
| `s5_safetyT` | string |  | Safety first |
| `s5_safety1` | string |  | DC is live whenever light falls on the modules. You cannot switch the modules off. |
| `s5_safety2` | string |  | Only trained, authorised staff isolate the system, with lock and tag. |
| `s5_safety3` | string |  | Never work on live circuits. Never pull an MC4 apart under load: it can make a DC arc. |
| `s5_safety4` | string |  | Wear insulated gloves and safety shoes. Use a meter rated for PV DC. |
| `s5_safetySim` | string |  | In this lab you can fix it safely with one tap. On a real roof, follow the safety steps. |
| `s5_fault_soiling_name` | string |  | Dust (soiling) |
| `s5_fault_soiling_inv` | string |  | No fault code. S1 current is lower than S2. Today's energy is low. |
| `s5_fault_soiling_clamp` | string |  | S1 reads about one-quarter less current than S2. |
| `s5_fault_soiling_thermal` | string |  | No hot spots. The modules look even. |
| `s5_fault_soiling_visual` | string |  | A layer of dust covers modules M01 to M04 (string S1). |
| `s5_fault_soiling_cause` | string |  | Dust blocks sunlight, so the cells of S1 make less current. |
| `s5_fault_soiling_action` | string |  | Clean the modules with water and a soft brush, early in the morning. Do not use hard brushes or soap powder. |
| `s5_fault_soiling_ok` | string |  | Well done! Dust cut the current of S1. Regular cleaning keeps the plant healthy. |
| `s5_fault_soiling_hint` | string |  | Compare the S1 and S2 currents. Then look closely at the S1 modules. |
| `s5_fault_crack_name` | string |  | Cracked cell |
| `s5_fault_crack_inv` | string |  | No fault code. S2 current is lower than S1. |
| `s5_fault_crack_clamp` | string |  | S2 reads less current than S1. |
| `s5_fault_crack_thermal` | string |  | One cell in module M06 is much hotter than the others. This is a hot spot. |
| `s5_fault_crack_visual` | string |  | Module M06 has thin crack lines across one cell. |
| `s5_fault_crack_cause` | string |  | A cracked cell makes less current. It holds back its cell group and heats up. |
| `s5_fault_crack_action` | string |  | Do not open or repair the module. Report it for replacement under warranty. |
| `s5_fault_crack_ok` | string |  | Well done! The thermal camera found the hot spot. A cracked module must be replaced. |
| `s5_fault_crack_hint` | string |  | Use the thermal camera. Is one small spot much hotter? |
| `s5_fault_fuse_name` | string |  | Blown string fuse |
| `s5_fault_fuse_inv` | string |  | S2 shows 0.0 A. S1 is normal. Today's energy is about half. |
| `s5_fault_fuse_clamp` | string |  | S2 reads 0 A. No current flows in S2. |
| `s5_fault_fuse_thermal` | string |  | No hot spot on the modules. S2 may look a little warmer, because it sends no power out. |
| `s5_fault_fuse_visual` | string |  | The modules look clean and undamaged. |
| `s5_fault_fuse_cause` | string |  | The S2 string fuse in the DC box has blown. The S2 circuit is open, so no current flows. |
| `s5_fault_fuse_action` | string |  | A qualified person isolates the system first. Then they test the fuse, find why it blew, and fit one of the same rating. |
| `s5_fault_fuse_ok` | string |  | Well done! 0 A in one string means an open circuit. Always find out why a fuse blew. |
| `s5_fault_fuse_hint` | string |  | Measure both strings with the clamp meter. Is one string at zero? |
| `s5_fault_mc4_name` | string |  | Loose MC4 connector |
| `s5_fault_mc4_inv` | string |  | No fault code. S1 current is a little lower than S2. |
| `s5_fault_mc4_clamp` | string |  | S1 reads a little less current than S2. |
| `s5_fault_mc4_thermal` | string |  | The MC4 connector at the S1 plus (+) end is very hot. The modules look normal. |
| `s5_fault_mc4_visual` | string |  | The S1 plus (+) MC4 connector is not fully pushed in. Its plastic has turned brown. |
| `s5_fault_mc4_cause` | string |  | A loose MC4 has high resistance. It heats up, wastes power and can start a fire. |
| `s5_fault_mc4_action` | string |  | A qualified person isolates the string first. Then they re-crimp or replace it with a matching MC4 pair. |
| `s5_fault_mc4_ok` | string |  | Well done! A hot connector is a fire risk. Never pull an MC4 apart while current flows. |
| `s5_fault_mc4_hint` | string |  | Point the thermal camera at the cables and connectors, not just the modules. |

### S6 · Quiz
| Key | Type | Placeholders | English |
|---|---|---|---|
| `q1` | string |  | A fixed array in Ahmedabad must give the most energy in a year. Which setting is best? |
| `q1o` | array[4] |  | [0] Face north, tilt about 20–25° / [1] Face south, tilt about 20–25° / [2] Face east, tilt 60° / [3] Flat, tilt 0° |
| `q1h` | array[4] |  | [0] North-facing panels in Gujarat miss most of the sun. / [1] — / [2] East-facing panels miss the afternoon sun. And 60° is too steep. / [3] Flat panels lose some energy and collect more dust. |
| `q1ok` | string |  | Correct! Face south and tilt about equal to the latitude. Ahmedabad is at about 23° N. |
| `q1no` | string |  | Not quite. In Ahmedabad, face south and tilt about 20–25°. That is close to the latitude of 23° N. |
| `q2` | string |  | Paper covers many cells in one cell group of a module. What lets the current flow around them? |
| `q2o` | array[4] |  | [0] The string fuse / [1] The bypass diode of that group / [2] The MC4 connector / [3] The inverter |
| `q2h` | array[4] |  | [0] The fuse protects the string from too much current. It does not carry current around cells. / [1] — / [2] The MC4 only joins the cables. / [3] The inverter is far away. It changes DC into AC. |
| `q2ok` | string |  | Correct! The bypass diode carries the current around the shaded group. The I-V curve gets a step. |
| `q2no` | string |  | Not quite. The bypass diode carries the current around the shaded group. The I-V curve gets a step. |
| `q3` | string |  | One string has 4 modules in series. Each module gives 41.6 V and 13 A. What does the string give? |
| `q3o` | array[4] |  | [0] About 166 V and 13 A / [1] About 41.6 V and 52 A / [2] About 166 V and 52 A / [3] About 41.6 V and 13 A |
| `q3h` | array[4] |  | [0] — / [1] That is parallel: currents add, and the voltage stays the same. / [2] In series only the voltage adds. The current stays the same. / [3] In series the voltages add up: 4 × 41.6 V. |
| `q3ok` | string |  | Correct! In series, voltages add: 4 × 41.6 ≈ 166 V. The current stays 13 A. In parallel, currents add. |
| `q3no` | string |  | Not quite. In series, voltages add: 4 × 41.6 ≈ 166 V. The current stays 13 A. In parallel, currents add. |
| `q4` | string |  | Clamp meter: S1 = 11 A, S2 = 0 A. The modules are clean. There is no hot spot. What is the most likely cause? |
| `q4o` | array[4] |  | [0] Dust on string S1 / [1] A blown fuse in string S2 / [2] A cracked cell in S1 / [3] A loose MC4 on S1 |
| `q4h` | array[4] |  | [0] Dust lowers current a little. It does not make it zero. And the modules are clean. / [1] — / [2] A cracked cell shows a hot spot. There is none here. / [3] A loose MC4 on S1 would lower S1. It would not make S2 zero. |
| `q4ok` | string |  | Correct! Zero current in one string means an open circuit. A blown string fuse is the most likely cause. |
| `q4no` | string |  | Not quite. Zero current in one string means an open circuit. A blown string fuse is the most likely cause. |
| `q5` | string |  | When is the DC side of a solar plant dangerous? |
| `q5o` | array[4] |  | [0] Only when the inverter is on / [1] Only at noon / [2] Whenever light falls on the modules, even with the inverter off / [3] Never. DC is always safe. |
| `q5h` | array[4] |  | [0] Modules make voltage even when the inverter is off. / [1] Morning and evening light also makes high voltage. / [2] — / [3] The DC from one string can be over 150 V. It can cause shocks and arcs. |
| `q5ok` | string |  | Correct! Modules make voltage whenever light falls on them. Only trained staff isolate the system. Never work live. |
| `q5no` | string |  | Not quite. Modules make voltage whenever light falls on them. Only trained staff isolate the system. Never work live. |

### Summary
| Key | Type | Placeholders | English |
|---|---|---|---|
| `sum_title` | string |  | What you learned |
| `sum_1` | string |  | A module is a sandwich: glass, EVA, cells, backsheet, frame, junction box, and cables with MC4. |
| `sum_2` | string |  | In Gujarat, fixed panels face south, tilted about 20–25°. |
| `sum_3` | string |  | Cells are in series. A small shadow can cut a lot of power. Bypass diodes help. |
| `sum_4` | string |  | In series, voltages add. In parallel, currents add. |
| `sum_5` | string |  | Find faults with evidence: inverter screen, clamp meter, thermal camera and your eyes. |
| `sum_6` | string |  | DC is live whenever light falls on the modules. Work only after isolation by trained staff. |
| `sum_vo` | string |  | A module is a sandwich: glass, EVA, cells, backsheet, frame, junction box, and cables with MC4. In Gujarat, fixed panels face south, tilted about 20–25°. Cells are in series. A small shadow can cut a lot of power. Bypass diodes help. In series, voltages add. In parallel, currents add. Find faults with evidence: inverter screen, clamp meter, thermal camera and your eyes. DC is live whenever light falls on the modules. Work only after isolation by trained staff. |

## 2. Scenes

Curriculum references: **DGT CTS Solar Technician (Electrical), CTS 2.0, NSQF 3.5** (1 year; LO 1–18, syllabus items 1–176) — "ST-CTS";
**DGT Rooftop Solar PV (Installation & Maintenance)**, 60 h, NSQF 3.0, LO 1–5 (QPs PSS/N9477–N9481) — "RTS". Also fits the
Electrician CTS module on solar/renewable power.

### S1 · Mission (hook)
- **Learning outcome:** Name the parts of a grid-tied rooftop PV system (array, strings, DCDB, inverter, ACDB, net meter, earthing) and state the job: find why
  energy is low. *Maps to:* ST-CTS LO 14 (assist installation & commissioning; site survey items 123–148), RTS LO 4 (install, connect, test, commission).
- **On-screen:** `s1_title`, `s1_body` ({exp}/{now} from `dailyEnergy` with and without the hidden fault), `s1_inv`, `s1_plan`, button `s1_start`.
  Camera labels: `s1_lblArray`, `s1_lblInverter`, `s1_lblDcdb`, `s1_lblAcdb`, `s1_lblMeter`, `s1_lblEarth`, `s1_lblTank`, `s1_lblMc4`.
- **Voice-over (`s1_vo`):** Welcome to the ITI rooftop. This solar plant is giving less energy than it should. You are the solar technician. First, let's see how it works. Then we will find the fault.
- Note: the MC4 fault costs only ~8 %, so the text says "less", not "much less".

### S2 · Inside a module
- **Learning outcome:** Identify the 7 parts of a crystalline module and say what each does; explain why bypass diodes exist.
  *Maps to:* ST-CTS LO 16 (module manufacturing, items 164–169: cell strings, framing, sealing), item 119 (bypass diode test); RTS LO 2
  (characteristics of PV cells and modules; terminal box and connectors).
- **On-screen:** `s2_title`, `s2_lead`, `s2_hint`, `s2_spec`, 7 label/description pairs (`s2_layers` order = `s2_layerIds`):
  glass, eva, cells, backsheet, frame, jbox, cables → `s2_<id>` + `s2_<id>D`. Next unlocks after all 7 (`exploreAll`, `nextSkip`).
- **Voice-over (`s2_vo`):** This is one solar module. It is made of layers, like a sandwich. Tap each label to see what each layer does. (Each `s2_<id>D` can also be read aloud as the card opens.)
- **Facts used:** 540 Wp, 144 half-cut cells, 3 bypass diodes (one per 48-cell group, per scene-manifest), Vmp 41.6 V, Imp 12.99 A, Voc 49.6 V, Isc 13.86 A
  (engine `MODULE`). 3.2 mm tempered glass is the common thickness for standard modules.

**Check question** — `s2_q`: Why does a module have bypass diodes?

| # | Option (`s2_qo`) | Correct? | Hint if chosen (`s2_qh`) |
|---|---|---|---|
| 0 | So a shaded group of cells does not block the whole module | ✅ | — |
| 1 | To change DC into AC |  | The inverter changes DC into AC, not the diode. |
| 2 | To keep the module dry |  | The glass, EVA and backsheet keep water out. |
| 3 | To make the module stronger |  | The frame makes the module strong. |

- Explanation if right (`s2_qok`): Correct! Cells are in series. One shaded group could block the current. Its bypass diode lets the current go around it.
- Explanation if wrong (`s2_qno`): Not quite. Cells are in series, so one shaded group can block the current. The bypass diode lets the current go around that group.


### S3 · Sun, tilt & direction
- **Learning outcome:** Describe the sun's path over Ahmedabad by season; set a fixed array for maximum yearly energy (face south, tilt ≈ latitude,
  20–25°). *Maps to:* ST-CTS LO 7 ("verify natural planetary movements and sunlight's path"; item 47 sun chart), item 131 (angle of inclination for
  various cities), "solar panel facing direction"; RTS LO 1 (irradiance) and LO 2 (cell at different inclinations and directions).
- **On-screen:** `s3_title`, `s3_lead`; controls `s3_date` + `s3_dates`, `s3_time`, `s3_tilt`, `s3_dir` + `s3_dirs`/`s3_dirNames`; readouts `s3_poa` (W/m²),
  `s3_dc`, `s3_ac`, `s3_energy` (kWh), `s3_sunH`; `s3_night` when elevation ≤ 0; date notes `s3_noteMar`/`s3_noteJun`/`s3_noteDec`.
- **Predict task:** `s3_predictQ`, `s3_predictHint`, button `s3_check`. Feedback (A4 logic): always `s3_fbScore` ({pct} = user yearly kWh ÷ best yearly
  kWh, from `dailyEnergy` over the 3 preset dates or a full year); then the first that applies: azimuth more than ±30° from 180° → `s3_fbDir`;
  tilt < 15° → `s3_fbFlat` (+ `s3_fbDust`); tilt > 30° → `s3_fbSteep`; else `s3_fbBest`. End with `s3_rule`.
- **Voice-over (`s3_vo`):** This is the real sun over Ahmedabad. Change the date and the time. See how the sun moves across the sky. Now change the tilt and the direction of the panels. Watch the power and today's energy.
- **Facts:** Ahmedabad ≈ 23.0° N; reference sites give ~21° south as the year-round optimum, i.e. close to latitude. On 21 June the noon sun is ~89.6°
  high (declination 23.44° vs latitude 23.03°) — "almost overhead" is exact enough; on 21 December ~43.5° in the south; equinox: rises due east.

**Check question** — `s3_q`: In Gujarat, which way should fixed panels face?

| # | Option (`s3_qo`) | Correct? | Hint if chosen (`s3_qh`) |
|---|---|---|---|
| 0 | South | ✅ | — |
| 1 | North |  | Gujarat is north of the equator, so the sun is mostly in the south. North-facing panels get less light. |
| 2 | East |  | East-facing panels get good sun only in the morning. |
| 3 | West |  | West-facing panels get good sun only in the evening. |

- Explanation if right (`s3_qok`): Correct! Gujarat is north of the equator. The sun is in the southern sky for most of the year. So fixed panels face south.
- Explanation if wrong (`s3_qno`): Not quite. Gujarat is north of the equator. The sun is in the southern sky for most of the year. So fixed panels face south.


### S4 · Shading lab
- **Learning outcome:** Explain why partial shading of one cell cuts module power far more than its area share; read Isc, Voc, Pmax on an I-V / P-V
  curve; recognise the step made by a conducting bypass diode; recognise site shadows (water tank). *Maps to:* ST-CTS item 126 (shadow analysis on a 1 kW
  rooftop), item 119 (bypass diode), item 122 / "hot spot on modules and method to detect them"; RTS LO 2 (plot I-V curves at varying illumination).
- **On-screen:** `s4_title`, `s4_lead`; draggables `s4_leaf`, `s4_dropping`, `s4_paper`; buttons `s4_tankShadow`, `s4_clear`; toggle `s4_viewModule` /
  `s4_viewArray`; chart `s4_chartIV`, `s4_chartPV`, axes `s4_axisV/I/P`; readouts `s4_isc/voc/pmp` + long names `s4_iscD/vocD/pmpD`;
  diode indicators `s4_diode` ({n} = 1..3) + `s4_diodeOn`/`s4_diodeOff`; message `s4_step` when any `diodeOn` becomes true; `s4_tankMsg` when the tank
  shadow reaches the array; `s4_hotspot` when a shaded cell's `cellPower` > 0 (dissipating).
- **Task 1:** `s4_task1` → predict `s4_predictQ` / `s4_predictO` (expected answer [1] "About one-third") → app shows `s4_predictRes` with the
  engine's real {pct} (= 1 − pmp_shaded / pmp_clean) + `predictYes`/`predictNotQuite` + `s4_predictExpl`. If the engine gives a value far from
  ⅓ (e.g. leaf too transparent), still show the real number — never the text "one-third" as a result.
- **Task 2:** `s4_task2` → when `diodeOn[k]` → `s4_task2Done` ({n} = k+1).
- **Voice-over (`s4_vo`):** Even a small shadow can cut a lot of power. Put a leaf on one cell. Watch the I-V curve and the power.

**Check question** — `s4_q`: One leaf covers one cell. Why does power fall a lot more than 1/144?

| # | Option (`s4_qo`) | Correct? | Hint if chosen (`s4_qh`) |
|---|---|---|---|
| 0 | Cells are in series; the weakest cell limits the current until the bypass diode turns on | ✅ | — |
| 1 | The leaf makes the whole module cold |  | Temperature is not the reason. Look at the current. |
| 2 | The inverter switches off when it sees a leaf |  | The inverter keeps running. Look at the module curve. |
| 3 | The leaf blocks light on all 144 cells |  | The leaf covers only one cell. But that cell is in series with the others. |

- Explanation if right (`s4_qok`): Correct! Cells in series carry the same current. The weakest cell pulls the current down. Then the bypass diode turns on.
- Explanation if wrong (`s4_qno`): Not quite. Cells in series carry the same current. The weakest cell pulls the current down. Then the bypass diode turns on.


### S5 · Troubleshoot
- **Learning outcome:** Diagnose a low-yield fault from ≥ 2 pieces of evidence (inverter data, string current, thermal image, visual check), choose the
  cause and the right, safe action. *Maps to:* ST-CTS LO 15 (O&M with best practices; item 160 inverter / junction box fault indications, item 161
  panel cleaning and DC array inspection), item 122 hot spots, items 97/102 MC4 and array junction box protection (DC fuse, DC MCB, SPD); RTS LO 5
  (troubleshoot and maintain rooftop projects), RTS safety (IEC 61730, PPE, rooftop safety).
- **On-screen:** `s5_title`, `s5_lead`; tools `s5_tools`, `s5_toolInv`, `s5_toolClampS1`, `s5_toolClampS2`, `s5_toolThermal`, `s5_toolVisual`;
  evidence list `s5_evidence`, `s5_evNone`, `s5_evNeed`, `s5_evCount`; inverter canvas labels `s5_invStatus`, `s5_invRunning`, `s5_invNoCode`,
  `s5_invS1`, `s5_invS2`, `s5_invToday`, `s5_invAc`; notes `s5_clampNote`, `s5_thermalNote`; decision `s5_choose`, `s5_causeQ`/`s5_causeO`,
  `s5_actionQ`/`s5_actionO`; result `s5_fixed`, `s5_wrong`, `s5_pairWrong`, `s5_hintUnused`.
- **Voice-over (`s5_vo`):** Now you are the technician. Use the tools to collect clues. Look at the inverter screen. Measure each string with the clamp meter. Use the thermal camera. Look closely at the modules. Then choose the cause and the fix.

**Evidence table (expected readings in words; the numbers always come from the engine):**

| Fault (engine id) | Inverter screen | Clamp meter S1 / S2 | Thermal camera | Visual (close-up) | Correct cause → action | Hint if wrong |
|---|---|---|---|---|---|---|
| **Dust (soiling)** (`soiling`) | No fault code. S1 current is lower than S2. Today's energy is low. | S1 reads about one-quarter less current than S2. | No hot spots. The modules look even. | A layer of dust covers modules M01 to M04 (string S1). | cause [0] Dust on the modules (soiling) → action [0] Clean the modules with water and a soft brush. Dust blocks sunlight, so the cells of S1 make less current. | Compare the S1 and S2 currents. Then look closely at the S1 modules. |
| **Cracked cell** (`crack`) | No fault code. S2 current is lower than S1. | S2 reads less current than S1. | One cell in module M06 is much hotter than the others. This is a hot spot. | Module M06 has thin crack lines across one cell. | cause [1] A cracked cell in one module → action [1] Report the cracked module for replacement. A cracked cell makes less current. It holds back its cell group and heats up. | Use the thermal camera. Is one small spot much hotter? |
| **Blown string fuse** (`fuse`) | S2 shows 0.0 A. S1 is normal. Today's energy is about half. | S2 reads 0 A. No current flows in S2. | No hot spot on the modules. S2 may look a little warmer, because it sends no power out. | The modules look clean and undamaged. | cause [2] A blown string fuse → action [2] After isolation by a qualified person, check and replace the fuse. The S2 string fuse in the DC box has blown. The S2 circuit is open, so no current flows. | Measure both strings with the clamp meter. Is one string at zero? |
| **Loose MC4 connector** (`mc4`) | No fault code. S1 current is a little lower than S2. | S1 reads a little less current than S2. | The MC4 connector at the S1 plus (+) end is very hot. The modules look normal. | The S1 plus (+) MC4 connector is not fully pushed in. Its plastic has turned brown. | cause [3] A loose MC4 connector → action [3] After isolation by a qualified person, re-crimp or replace the MC4 connector. A loose MC4 has high resistance. It heats up, wastes power and can start a fire. | Point the thermal camera at the cables and connectors, not just the modules. |

Reading guide for A4 / A3 (what each tool must show so the words above stay true):
- Inverter: the engine's `inverter().status` stays `ok` for all four faults (no fault code). Show S1 / S2 currents from the two string curves at the
  inverter operating voltage. Typical clear-sky noon: ~10–12 A per healthy string.
- Clamp meter: reads that same engine string current. Soiling ≈ 25 % lower on S1; MC4 a few % lower on S1; crack: S2 lower; fuse: S2 = 0.
- Thermal: from `cellPower` (crack → one bright cell on M06). MC4 → bright connector `bos.mc4.S1.pos`, modules normal. Soiling → even. Fuse → even
  (S2 slightly warmer, optional).
- Visual: soiling → dust texture on M01–M04; crack → crack lines on one M06 cell; MC4 → connector not fully seated, brown plastic; fuse → modules
  clean (the fuse is inside the DCDB, which the student must not open).

**Safety block (shown in S5, repeated in summary and quiz Q5):**
- Safety first: DC is live whenever light falls on the modules. You cannot switch the modules off. Only trained, authorised staff isolate the system, with lock and tag. Never work on live circuits. Never pull an MC4 apart under load: it can make a DC arc. Wear insulated gloves and safety shoes. Use a meter rated for PV DC.
- After the fix: In this lab you can fix it safely with one tap. On a real roof, follow the safety steps.
- Trainer note (not on screen): shutdown order follows the inverter/plant procedure (normally AC breaker off first, then the DC isolator); test for
  absence of voltage before touching; the array itself still has DC voltage in daylight, so cover modules or work at the string isolation point.

### S6 · Final quiz (5 MCQ) + score + summary
- **Learning outcome:** Recall and apply the five big ideas: orientation, bypass diodes, series/parallel, evidence-based diagnosis, DC safety.
- Score screen reuses chrome `qzSummary`, `qzCorrect`, `qzIncorrect`, `qzAccuracy`, `cont`, `retakeQuiz`. Summary: `learned`/`sum_title`, `sum_1`–`sum_6`,
  `topicSummary` (text), `sum_vo` (voice).

**Q1 · Sun & tilt** — `q1`: A fixed array in Ahmedabad must give the most energy in a year. Which setting is best?

| # | Option (`q1o`) | Correct? | Hint if chosen (`q1h`) |
|---|---|---|---|
| 0 | Face north, tilt about 20–25° |  | North-facing panels in Gujarat miss most of the sun. |
| 1 | Face south, tilt about 20–25° | ✅ | — |
| 2 | Face east, tilt 60° |  | East-facing panels miss the afternoon sun. And 60° is too steep. |
| 3 | Flat, tilt 0° |  | Flat panels lose some energy and collect more dust. |

- Explanation if right (`q1ok`): Correct! Face south and tilt about equal to the latitude. Ahmedabad is at about 23° N.
- Explanation if wrong (`q1no`): Not quite. In Ahmedabad, face south and tilt about 20–25°. That is close to the latitude of 23° N.

**Q2 · Shading / bypass diode** — `q2`: Paper covers many cells in one cell group of a module. What lets the current flow around them?

| # | Option (`q2o`) | Correct? | Hint if chosen (`q2h`) |
|---|---|---|---|
| 0 | The string fuse |  | The fuse protects the string from too much current. It does not carry current around cells. |
| 1 | The bypass diode of that group | ✅ | — |
| 2 | The MC4 connector |  | The MC4 only joins the cables. |
| 3 | The inverter |  | The inverter is far away. It changes DC into AC. |

- Explanation if right (`q2ok`): Correct! The bypass diode carries the current around the shaded group. The I-V curve gets a step.
- Explanation if wrong (`q2no`): Not quite. The bypass diode carries the current around the shaded group. The I-V curve gets a step.

**Q3 · Series / parallel** — `q3`: One string has 4 modules in series. Each module gives 41.6 V and 13 A. What does the string give?

| # | Option (`q3o`) | Correct? | Hint if chosen (`q3h`) |
|---|---|---|---|
| 0 | About 166 V and 13 A | ✅ | — |
| 1 | About 41.6 V and 52 A |  | That is parallel: currents add, and the voltage stays the same. |
| 2 | About 166 V and 52 A |  | In series only the voltage adds. The current stays the same. |
| 3 | About 41.6 V and 13 A |  | In series the voltages add up: 4 × 41.6 V. |

- Explanation if right (`q3ok`): Correct! In series, voltages add: 4 × 41.6 ≈ 166 V. The current stays 13 A. In parallel, currents add.
- Explanation if wrong (`q3no`): Not quite. In series, voltages add: 4 × 41.6 ≈ 166 V. The current stays 13 A. In parallel, currents add.

**Q4 · Fault diagnosis** — `q4`: Clamp meter: S1 = 11 A, S2 = 0 A. The modules are clean. There is no hot spot. What is the most likely cause?

| # | Option (`q4o`) | Correct? | Hint if chosen (`q4h`) |
|---|---|---|---|
| 0 | Dust on string S1 |  | Dust lowers current a little. It does not make it zero. And the modules are clean. |
| 1 | A blown fuse in string S2 | ✅ | — |
| 2 | A cracked cell in S1 |  | A cracked cell shows a hot spot. There is none here. |
| 3 | A loose MC4 on S1 |  | A loose MC4 on S1 would lower S1. It would not make S2 zero. |

- Explanation if right (`q4ok`): Correct! Zero current in one string means an open circuit. A blown string fuse is the most likely cause.
- Explanation if wrong (`q4no`): Not quite. Zero current in one string means an open circuit. A blown string fuse is the most likely cause.

**Q5 · Safety** — `q5`: When is the DC side of a solar plant dangerous?

| # | Option (`q5o`) | Correct? | Hint if chosen (`q5h`) |
|---|---|---|---|
| 0 | Only when the inverter is on |  | Modules make voltage even when the inverter is off. |
| 1 | Only at noon |  | Morning and evening light also makes high voltage. |
| 2 | Whenever light falls on the modules, even with the inverter off | ✅ | — |
| 3 | Never. DC is always safe. |  | The DC from one string can be over 150 V. It can cause shocks and arcs. |

- Explanation if right (`q5ok`): Correct! Modules make voltage whenever light falls on them. Only trained staff isolate the system. Never work live.
- Explanation if wrong (`q5no`): Not quite. Modules make voltage whenever light falls on them. Only trained staff isolate the system. Never work live.


## 3. Language

- English: short sentences (≤ 18 words, checked by script; only `s2_spec` is a data line), Class 8 level, technical words kept.
- Gujarati: spoken trainer style; English technical words in Gujarati script (મોડ્યુલ, સેલ, ઇન્વર્ટર, બાયપાસ ડાયોડ, સ્ટ્રિંગ, ફ્યૂઝ, કરંટ, વોલ્ટેજ,
  સીરીઝ, પેરેલલ, કર્વ, ક્લેમ્પ મીટર, થર્મલ કેમેરા); symbols and codes stay Latin (MC4, DC, AC, I-V, Isc, Voc, Pmax, S1, S2, M06, kWh, W).
  "Stop / block" uses રોકે / અટકાવે / બંધ — never રોકાણ (= investment).

### gu-review (please ask a Gujarati ITI trainer to confirm)
| Term used | Meaning | Doubt / alternative |
|---|---|---|
| પક્ષીની ચરક | bird dropping | ચરક is the common word; some say પક્ષીની હગાર — check what trainers prefer on screen |
| ટિલ્ટ (ઢાળ) | tilt | trainers may just say ટિલ્ટ; ઢાળ kept once as a gloss in `s3_tilt` |
| બેકશીટ | backsheet | transliteration only |
| આઇસોલેટ / આઇસોલેશન | isolate / isolation | alternative: વીજ પુરવઠો અલગ કરવો |
| લાઇવ | live (energised) | alternative: કરંટવાળું / ચાલુ |
| ફરી ક્રિમ્પ કરવું | re-crimp | transliteration; check trainers' usage |
| ઊડી ગયેલો ફ્યૂઝ | blown fuse | colloquial "ફ્યૂઝ ઊડી ગયો"; formal alternative: બળી ગયેલો ફ્યૂઝ |
| હૉટ સ્પૉટ | hot spot | transliteration; ગરમ ડાઘ is an alternative |
| ક્રૅક થયેલો સેલ / તિરાડ | cracked cell / crack | mixed on purpose (ક્રૅક for the fault name, તિરાડ for what you see) |
| સોઇલિંગ | soiling | used only in brackets after ધૂળ |
| કર્વમાં પગથિયું | step in the curve | check that "પગથિયું" reads naturally for a graph |
| DC આર્ક (તણખો) | DC arc | તણખો = spark; check if trainers say આર્કિંગ |
| ઇન્સ્યુલેટર, રેઝિસ્ટન્સ | insulator, resistance | transliteration; વિદ્યુત અવરોધક / અવરોધ are formal alternatives |
| અક્ષાંશ, વિષુવવૃત્ત | latitude, equator | correct textbook words; check they are not too formal for ITI students |
| બે-તૃતીયાંશ | two-thirds | could be simpler: "લગભગ 2/3" |
| ઉ / પૂ / દ / પ | N / E / S / W dial letters | check if the dial should keep N/E/S/W in English |
| છાંયો vs પડછાયો | shade vs shadow | છાંયો for shading on cells, પડછાયો for the tank's shadow |
| ટેમ્પર્ડ કાચ | tempered glass | alternative: કડક (ટફન) કાચ |
| લૉક અને ટૅગ | lock-out / tag-out | transliteration |

## 4. Sources (checked 21 Dec 2026)
- DGT, CTS Solar Technician (Electrical), CTS 2.0, NSQF 3.5 — https://www.dgt.gov.in/sites/default/files/2025-01/Solar%20Technician%20%28Electrical%29_CTS2.0_NSQF-3.5.pdf
  (LO 7 sun path; items 47, 68, 97, 102, 119, 122, 126, 131; LO 14, 15, 16; Annexure I AJB with DC fuse, DC MCB, SPD)
- DGT, Rooftop Solar PV (Installation & Maintenance), 60 h, NSQF 3.0 — https://www.dgt.gov.in/sites/default/files/2024-08/Rooftop_solar_0.pdf (LO 1–5, PSS/N9477–N9481)
- DGT Rooftop solar book — https://www.dgt.gov.in/sites/default/files/2024-08/Rooftop_book.pdf ; NIMI Rooftop Solar PV Trainer NSQF 4.0 — https://nimi.gov.in/pmsuryaghar/RooftopSolarPVTrainerNSQF4.0.pdf
- Penn State AE 868, "Wiring within a PV module and the shading effect" (weakest cell limits current; bypass diode per cell group; 3 diodes typical) —
  https://courses.ems.psu.edu/ae868/book/export/html/875
- Profile Solar, Ahmedabad (lat ≈ 23.02° N; year-round fixed tilt ≈ 21° facing south) — https://profilesolar.com/locations/India/Ahmedabad/
- Fluke, "Lockout/tagout for solar power systems" (PV modules always have voltage in light; cannot be fully de-energised) —
  https://www.fluke.com/en-us/learn/blog/renewable-energy/solar-panel-safety-lockout-tagout
- Fluke, "Troubleshooting common solar power equipment problems" (check/replace blown fuses, measure string currents, loose connections, dust/shade
  reduce output, CAT III 1500 V meters) — https://www.fluke.com/en-us/learn/blog/hvac/troubleshooting-photovoltaic-systems-three-typical-problems
- Engine numbers: contracts/engine-api.md (`MODULE` 540 Wp, 144 cells, 3 substrings; faults: soiling −25 % S1, crack M06, S2 fuse 0 A, MC4 −8 %).

# Solar PV Lab vs the reference flow: gap analysis (2026-12-22)

Compares our app (`site/`, v2 lesson S1–S6) with the reference prototype recorded in `reference-flow.md`. Screenshots of both
side by side: `shots/`. Verdict first, details after.

## Status (end of 22 Dec 2026): flow gap closed

Following Prady's decision (match the reference flow exactly, keep our physics, ignore the design-system differences), the app now
runs the reference's 15 steps in 6 phases with tasks, checks for understanding and Next → Check → Finish gating, the score /
"What you learned" / trainer-report end screens, the 8-step stall demo with idle restart, and the Swiftee drawer
(`site/js/flow.js`, `cfu.js`, `build.js`, `mission.js`, `widgets.js`, `extras.js`, `swiftee.js`). Every number comes from our engine.
One deliberate difference: the water tank was moved east of the array so that its shadow can physically reach the panels
(details in `HANDOFF-PROMPT.md`). The analysis below is kept as written before the work.

## Verdict

* **Design system: mostly adheres.** Both apps use the same ConveGenius 3D-sim playbook: same tokens (navy/cyan dark theme,
  Poppins, glass cards, pill buttons), loader with stall watchdog, start screen, spotlight tour, theme toggle, full screen, dock
  with dots + Prev/Next, toasts. The differences are layout and a few tokens (table B), all small CSS/markup changes.
* **Flow: does not adhere.** We have 5 sections + quiz built around one troubleshooting story; the reference has **15 steps in
  6 phases** (Install → Explore → Experiment → Configure → Diagnose → Assess) with a check for understanding after most steps
  and a rubric report. About 4 of its 15 steps exist in ours; 11 are missing (table A).
* **Physics: ours is stronger and can carry the whole reference flow.** Our engine (pvlib port, single-diode with bypass diodes,
  real sun position, 1304 tests passing) already computes everything the reference's experiments need (irradiance and
  temperature sweeps, I–V curve, shade per cell group, inverter efficiency, faults). The reference itself uses a simplified
  model and says its numbers need SME sign-off. Its CFU numbers are for a 1 kW / 4 × 250 W / 2S2P system; **ours is 4.32 kWp,
  8 × 540 W, 2 strings of 4, 4 kW inverter**, so every numeric question must be re-authored with our values, not copied.

## A. Flow, step by step

| Ref step | Phase | Ours today | Status | What adopting it needs |
|---|---|---|---|---|
| s00 Install the system (9-step guided build) | Install | — | **Missing** | Biggest new piece: ghost-target build sequence (PPE, base, structure + tilt choice, 8 modules, earthing/LA, MC4 + AJB, DCDB/inverter/ACDB/meter, pre-commissioning tests, switch-on order). Needs props for PPE, ballast, AJB, DCDB, ACDB, LA, earth pits, meter |
| s01 Our rooftop solar plant | Explore | S1 Mission (intro film → rooftop, mission brief) | **Have, differently** | Ours opens on the fault mission. Reference opens on "can sunlight run our training centre?" and saves the fault for s13. Keep the film; re-word the brief |
| s02 Safety inspection (5 hazards) | Explore | — | **Missing** | 5 hazard props + markers on our roof (edge, open cabinet, damaged cable, panel in sun, trip hazard); CFU 01 |
| s03 Know the system parts (9 parts) | Explore | partly (labels in S1/S5) | **Partial** | Tap-to-identify list of 9 components with detail card; we lack AJB, DCDB, ACDB, LA, net meter, earth pit as distinct objects |
| s04 Building blocks cell → array | Explore | partly inside S2 | **Partial** | Add a 4-level tap sequence + order CFU (needs an "order" question type) |
| s05 Inside a solar module | Explore | S2 Inside a module | **Have** | Check: explode slider, ≥ 3 layers tapped, cell zoom, "pick the cell layer" CFU (needs "pick" type) |
| s06 Sunlight, heat and power (predict, I–V) | Experiment | partly (S3 shows power; no I–V) | **Partial** | Engine has `moduleIV`; add predict-first prompt, irradiance + temperature sliders, I–V chart (we have `chart.js`) |
| s07 Direction and tilt (2 goals) | Experiment | S3 Sun, tilt and direction | **Have** | Re-frame as the two goals (point at the sun now ≥ 97 %; best fixed position for the day ≥ 98 %). Our S3 answer (23° south) already matches CFU 06 |
| s08 Series and parallel (bench) | Configure | — | **Missing** | Bench with 2 modules + virtual terminals + meter; CFU 07 task + CFU 08 |
| s09 Build the array (2S2P to AJB) | Configure | — | **Missing** | For us: wire 2 strings of 4 to the inverter; topology check; CFU re-authored for our numbers |
| s10 Shadow on the panels (X-ray, site B) | Experiment | S4 Shading lab | **Have** | Ours is the strongest part (per-cell shading, bypass diodes). Add the hour slider framing + X-ray naming, and CFU 09 |
| s11 Temperature and hotspots (thermal) | Experiment | partly (thermal camera is a S5 tool) | **Partial** | Temperature slider + power-vs-temperature graph + tap the hot cell; CFU 10 with our numbers |
| s12 Follow the electricity (6 stages) | Experiment | partly (inverter screen) | **Missing** | 6-stage route through DCDB/inverter/ACDB/loads/meter, DC vs AC waveform, efficiency; numeric CFU |
| s13 Find the fault (tools → evidence → diagnosis → remedy) | Diagnose | S5 Troubleshoot | **Have, smaller** | Ours: 4 hidden faults (soiling, crack, fuse, mc4). Reference: 8 faults incl. 2 environmental "not a fault" cases, 8 tools, evidence gate, separate remedy step, before/after |
| s14 Final practical assessment (2 new faults) | Assess | S6 Quiz (MCQs) | **Different** | Reference assesses by doing (2 new faults, fewer hints), not by a quiz. Our quiz questions could move into the per-step CFUs |
| Score → What you learned (7) → Trainer report | — | Score (5 stars) → Summary (6) | **Partial** | 3 stars from rubric; first-try ring; 7 recap tiles; Retake / Play again / Trainer report; rubric with 6 weighted competencies + safety flag |
| Stall demo `?mode=demo` (d0–d7, 75 s idle restart) | — | — | **Missing** | Only if the booth use is in our scope |

## B. Design system and HUD

| Area | Reference | Ours | Adheres? |
|---|---|---|---|
| Tokens, font, glass cards, buttons | playbook tokens | same playbook tokens | ✔ (minor: light bg `#eef4ff` vs our cream `#fffdde`; light accent `#0b8fa6` vs `#087789`; `--blur` 12 vs 22 px; they add `--warn`/`--warn-soft`, `--left-w 344`, `--right-w 316`, `--top`, `--dock`) |
| Identity (top-left) | logo + "SOLAR PV LAB" eyebrow + **step title** as h1 | plain title; logo bottom-right | ✘ small change |
| Toolbar (top-right) | language · **narration on/off** · theme · full screen · **restart step** | language · theme · full screen | ✘ add 2 buttons |
| Left card | phase eyebrow · one instruction · **task checklist with ticks** · object detail · CFU inside card · action button | one card holding instruction, controls and readouts; banner top-centre | ✘ restructure |
| Right column | live readings + step controls as widgets ("More below") | none (readouts live in the left card) | ✘ new column |
| Dock | Prev · **6 phase dots** · "**Step n of 15**" · Next → **Check** → Finish; Next **disabled** until tasks done | Prev · 5 section dots + label · Next; Next stays enabled and warns "Not done yet? You can still go…" | ✘ gating rule differs |
| CFU card | choice / pick / order / numeric / task; hint on first wrong try, **reveal after second**; critical flag | MCQ only (`choose.js`): hint + second try, then shows right answer — same feedback idea | ~ ✔ feedback; ✘ types |
| Score | 3 stars + first-try ring + counts | 5 stars | ✘ |
| Tour | 8 steps (incl. readings column, views, language, full screen) | ours (start, gestures, card, dock …) | ~ add steps for new UI |
| 3D look | navy void, grid floor, procedural placeholders | photoreal rooftop, sky, city, intro film | Ours is ahead; keep it (the reference README calls its geometry placeholder) |
| Languages | EN + ગુજરાતી (draft) | 7 languages | Ours is a superset |
| Integration | `window.SolarLab` API, events | xAPI (`xapi.js`) | Different; check what the platform needs |

## C. Recommended plan (each step shippable on its own)

1. **HUD alignment (small, low risk):** identity block with step title, narration + restart buttons, phase dots + "Step n of N",
   task checklist in the left card, right readings column, warn tokens, Next disabled until tasks done (Check/Finish labels).
2. **CFU engine:** extend `choose.js` to pick / order / numeric / task with first-try scoring, reveal-after-two, critical flag;
   move our S6 quiz questions into the steps where they belong.
3. **Re-order existing content into the 6 phases** (s01, s05, s07, s10, s13 already exist).
4. **New Explore/Experiment steps reusing the engine:** s04 building blocks, s06 sun & heat + I–V, s11 temperature & hotspots,
   s12 follow the electricity.
5. **Configure:** s08 bench and s09 array wiring.
6. **Install + Safety:** s00 guided build and s02 hazards (most new props).
7. **Diagnose/Assess + report:** grow faults to 8 (add cloud, high-temp, inverter, orientation, tank shade), evidence gate,
   remedy step, s14 two-fault assessment, rubric trainer report.
8. Demo mode only if the booth is in scope.

All numbers in re-authored CFUs come from our engine (e.g. CFU 05, 10, 11, 09p) and are checked by a test, as the current S3
answer is.

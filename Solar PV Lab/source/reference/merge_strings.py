# Merge the reference flow's text into site/assets/text/strings.json (run once; re-running is safe: existing keys are kept unless in OVERRIDE).
# English: the reference text, with every line that describes the reference's 1 kW / 4 x 250 W system rewritten for ours (8 x 540 W,
# two strings of 4, 4 kW inverter at 97 %), numbers from our engine (source/reference/gap-analysis.md). Gujarati: the reference's
# draft Gujarati only for lines whose English did not change (an SME must still approve it). Other languages fall back to English.
import json, os
here = os.path.dirname(os.path.abspath(__file__))
R = json.load(open(os.path.join(here, 'strings-reference.json')))['strings']
P = os.path.join(here, '..', '..', 'site', 'assets', 'text', 'strings.json')
S = json.load(open(P))
OVERRIDE = {
 's00.instr': 'Build the 4.32 kW rooftop system step by step.',
 'b.mod': 'Tap the glowing slot to mount panel {n} of 8.',
 'b.meas.val': 'String {n}: Voc {v} V (4 modules in series) · polarity OK',
 'cfu.00.q': 'String 1 reads +198 V. String 2 reads −198 V. What do you do?',
 'opt.b.on': 'Switch on — both show 198 V',
 'cfu.00.explain': '−198 V means string 2 is reversed. Fix the polarity before switch-on, or the inverter can be damaged.',
 'c.shade.local': '{time}: small shadow',
 'c.shade.substring': '{time}: larger shadow',
 'c.shadedCells': 'Shaded cells: {n} of 1,152 ({pct}% of area)',
 'route.array.f': 'Eight modules in two strings make DC: {v} V and {i} A right now.',
 'h.cell.f': 'One solar cell (here a half-cut cell): about 0.6 V. The basic light-to-electricity device.',
 'h.module.f': '144 half-cut cells in one sealed module: 540 W. Working voltage (Vmp) 41.6 V; no-load voltage (Voc) 49.6 V.',
 'h.string.f': 'Modules connected in series: here 4 modules → about 166 V (Vmp).',
 'h.array.f': 'All strings together: 2 strings in parallel → 4,320 W (8 × 540 W).',
 's09.title': 'Build the eight-panel array',
 's09.instr': 'Build two strings of 4 modules in series. Then connect both strings in parallel to the AJB input (IN + / IN −).',
 's10.instr': 'Move the sun into the morning and watch the tank shadow. Turn on X-ray to see which cell group is hit. Then try site B.',
 's11.found': 'Hotspot on module M6. A shaded, dirty or cracked cell heats up. Clean it; if it stays hot, get the module checked.',
 's13.instr': 'Output is below what this sunlight should give. Use the tools to find out why. Then diagnose and choose a remedy.',
 'cfu.05.q': 'Full sun (1,000 W/m²) at 25 °C gives about 4,320 W. A cloud cuts sunlight to 500 W/m², same temperature. Power is about…',
 'cfu.05.explain': 'About 2,150 W. Current, and so power, falls in step with sunlight.',
 'cfu.07.q': 'Connect the two bench modules to get about 83 V.',
 'cfu.07.hint': 'Each module gives about 41.6 V. Which connection adds voltages together?',
 'cfu.07.explain': 'Series: 41.6 V + 41.6 V ≈ 83 V, current stays about 13 A.',
 'cfu.08.explain': 'Both give about 1,080 W. Series adds voltage; parallel adds current.',
 'cfu.09p.q': 'If all 8 modules were in one series string, the array would give…',
 'cfu.09p.explain': '8 × 41.6 V ≈ 333 V at 13 A. Still 4,320 W: wiring changes volts and amps, not power. Its Voc (8 × 49.6 ≈ 397 V) stays under the inverter’s 600 V limit.',
 'cfu.09p.needArray': 'First build the 2 × 4 array so that the inverter starts.',
 'cfu.10.q': 'Same sunlight (1,000 W/m²). Cell temperature rises from 25 °C to 65 °C. The 4,320 W array now gives about…',
 'cfu.10.explain': 'About 3,710 W. Power falls about 0.35% per °C above 25 °C: 40 × 0.35% ≈ 14% less.',
 'cfu.11.q': 'The inverter gets 3,000 W DC. Its efficiency is 97%. How many watts of AC does it give?',
 'cfu.11.explain': '2,910 W AC (3,000 × 0.97). The other 90 W becomes heat.',
 'ev.irradianceShade': ' In the shadow on {m}: ≈ {low} W/m².',
 'ev.clamp': 'String 1 (M1–M4): {i1} A · String 2 (M5–M8): {i2} A.',
 'ev.thermalHot': 'Thermal image: a local hot area on M6, about {t} °C above its neighbours.',
 'ev.visualDust': 'Heavy dust layer on modules M1–M4 (string 1).',
 'ev.visualShadow': 'A shadow from the water tank falls across the array.',
 'ev.visualConnector': 'A connector on string 2 (M5 +) is pulled apart.',
 'ev.inverterFault': 'Inverter display: FAULT — grid / AC side. DC available ≈ {pv} W but no AC delivered.',
 'hint.tankShade': 'Only some modules behave differently. What is between them and the sun at this time?',
 'hint.dust': 'Sunlight at the meter is normal, but string 1 carries less current. What could block light on those modules?',
 'sw.r.series': 'Opening the two-module training bench. In series, voltages add (41.6 V + 41.6 V ≈ 83 V) and current stays about 13 A. In parallel, currents add (about 26 A) at 41.6 V. Both give about 1,080 W.',
 'sw.r.shade': 'Loading the tank-shadow case: in the morning the shadow covers part of the array. Output is {dc} W instead of {exp} W. Turn on X-ray to see which cell group is bypassed.',
 'sw.r.reading': 'Right now the array receives {poa} W/m² at {t} °C. It produces {v} V × {i} A = {dc} W DC. The inverter delivers {ac} W AC (97% efficiency). {extra}',
 'sw.r.readingLow': 'That is {pct}% of the 4,320 W rating.',
 'demo.4': 'Move the sun into the morning. Watch the water-tank shadow reach the panels.',
 'demo.t4': 'Morning shadow',
 'tour.welcomeB': 'You will build a rooftop solar system, run experiments, wire panels and find faults.',
}
NEW = {
 'opt.p1080': '1,080 W', 'opt.p2150': '2,150 W', 'opt.p4320': '4,320 W', 'opt.p3710': '3,710 W', 'opt.p4930': '4,930 W',
 'opt.s8a': '333 V · 13 A · 4,320 W', 'opt.s8b': '166 V · 26 A · 4,320 W', 'opt.s8c': '333 V · 26 A · 8,640 W',
 'inv.off': 'Switched off', 'inv.night': 'No DC input', 'inv.low_voltage': 'DC voltage too low to start', 'inv.grid_fault': 'Fault — not delivering',
 'r.mppAvail': 'Array maximum power',
 'c.siteMove': 'Site B is the open south part of the roof, away from the tank shadow.',
 'c.predictOpt': 'Your prediction',
 'xs.title': 'Inside one cell',
 'b.meas.need': 'Measure both strings, then test earthing and insulation.',
 'm.pickTool': 'Use a tool to gather evidence.',
 'cfu.pickList': 'Or choose from the list:',
 'side.readings': 'Live readings',
 'tour.toolbar': 'Settings',
 'tour.toolbarB': 'Language, narration, light or dark theme, full screen and restart this step.',
 'app.eyebrow': 'Solar PV Lab',
 'bench.title': 'Training bench',
 'bench.meter': 'Bench meter (full sun, 25 °C)',
 'c.inverterWindowOurs': 'Inverter MPPT window: {min}–{max} V DC, maximum 600 V.',
 'route.flowNote': 'Energy flows from the array to the grid: tap each stage.',
}
add_en = add_gu = changed = 0
for k, v in R.items():
    en = OVERRIDE.get(k, v[0])
    if k not in S['en'] or k in OVERRIDE:
        if S['en'].get(k) != en: changed += 1
        S['en'][k] = en; add_en += 1
    if k not in OVERRIDE and len(v) > 1 and v[1] and k not in S['gu']:
        S['gu'][k] = v[1]; add_gu += 1
for k, v in {**OVERRIDE, **NEW}.items():
    if k not in R: S['en'][k] = v; add_en += 1
json.dump(S, open(P, 'w'), ensure_ascii=False, indent=1)
print('en keys', len(S['en']), 'gu keys', len(S['gu']), 'added en', add_en, 'gu', add_gu)

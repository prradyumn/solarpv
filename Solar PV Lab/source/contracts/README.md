# Solar PV Lab — shared contracts (FROZEN for the demo build)

Repo: /home/claude/solar-pv-lab  (forked from the ConveGenius "Types of Plants" app: same design system, preloader,
i18n, cards, labels, xAPI, SwiftPAL bridge). Demo deadline: tomorrow. Desktop/smartboard landscape 1920x1080 first.

Agents never edit each other's folders. Talk only through these contracts.

| Agent | Owns (write) | Reads |
|---|---|---|
| A1 Content | docs/content-spec.md, assets/text/strings.json | contracts/* |
| A2 Physics | engine/physics/**, tests/golden/**, tests/physics.test.mjs | contracts/engine-api.md |
| A3 3D | blender/**, assets/models/** , docs/renders/** | contracts/scene-manifest.md |
| A4 App | js/**, css/**, index.html, engine/sim/** | all contracts, engine/physics (when ready), assets/models (when ready) |
| Orchestrator | contracts/**, assets/img/nb/** (Nano Banana textures), integration, QA | everything |

Units: metres, seconds, volts, amps, watts, W/m², °C. Coordinates (three.js / glTF): +Y up, +X east, −Z north, +Z south.
Site: fictional ITI rooftop, Ahmedabad, Gujarat — lat 23.03, lon 72.58, tz +05:30.

Design system = the Plants app: dark navy #030c29 bg + blue grid floor, cyan accent #0dd3ef, yellow pill buttons, Poppins +
Noto Sans Gujarati, glass cards left, top-right pill icons, bottom dock (Previous · stepper · Next). Natural, realistic grade.
No brand names or logos anywhere (generic equipment).

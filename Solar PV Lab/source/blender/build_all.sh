#!/usr/bin/env bash
# Full rebuild: textures -> site.glb (AO) -> module_hero.glb -> validate -> review renders.  ~12 min on 2 cores.
set -euo pipefail
PY=${PY:-/home/claude/bpyenv/bin/python}
B="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$B/out"
cd /tmp
$PY "$B/textures.py"
$PY "$B/site.py" --ao --blend "$B/out/site.blend"
$PY "$B/hero.py" --blend "$B/out/hero.blend"
node "$B/validate.mjs"
[ "${NORENDER:-}" = "1" ] || $PY "$B/render.py" --spp 24

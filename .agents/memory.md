# Memory

## Facts
- Run tests: `npm test` (Node 20 or newer, no dependencies, no `npm install`). Evidence: package.json, README.md.
- The site is static ES modules with no build step. Use relative paths only, because GitHub Pages serves it from a sub-path. Evidence: README.md, index.html.
- The CSP in `index.html` allows no inline script or style. Build UI with CSSOM and `textContent`. Do not add `onclick` or `style=""`. Evidence: index.html, js/ui.js.
- three.js r187 is vendored unmodified in `vendor/three/`. There is no CDN. For an upgrade, compare the hash with npm and run an OSV check. Evidence: README.md, vendor/three/.
- Tuning numbers are at the top of `js/rules.js` (`PHYS`, `FIGHT`, `RIVAL_SKILLS`). Swing sensitivity is in `StrokeDetector` in `js/input.js`. Evidence: README.md.
- iOS needs `DeviceMotionEvent.requestPermission()` in the tap handler. Ask only on touch devices (`coarse`). Evidence: js/input.js, js/main.js.
- Records use the localStorage key `rowing.v1`. Evidence: js/main.js.
- Pages serves the default branch `claude/adoring-maxwell-r70mp0` at `/ (root)`. Evidence: README.md.
## Decisions
- "Two people per boat" means two seats (the player and an NPC partner). It does not mean online play. Why: scope of the first version. Evidence: README.md, 2f69225.
- A long paddle is strong and slow: `k = (cm / 110) ** 1.5`. Why: the paddle length must trade speed for power. Evidence: js/rules.js.
- NPC rivals use a rubber-band pace (`rubberPace`). Why: the races stay close, so collisions happen. Evidence: js/rules.js.
## Pitfalls
- Desktop Chromium returns `prompt` from `requestPermission`. An ask on a non-touch device showed a false "denied" alert. Evidence: js/main.js.
- `node --test tests/` fails on Node 22. Use `node --test`. Evidence: package.json.
- Rebuilding the course leaked `InstancedMesh` buffers. `disposeTree` must call `dispose()` on them. Evidence: e6eecd9.
## Gaps
- No test on a real phone or on iOS Safari (sensor permission, swing feel, speed). Evidence: README.md.
- Speed, NPC strength, and damage are tuned by simulation, not by people. Evidence: js/rules.js.
- No online play between two phones. Evidence: README.md.
- No CI: no SAST, no gitleaks, no daily OSV check. Evidence: no `.github/` folder.
- No base skill for three.js, WebGL, or the DeviceMotion API. Evidence: js/scene.js, js/input.js.

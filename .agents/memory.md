# Memory

## Facts
- Run tests: `npm test` (Node 20 or newer, no dependencies, no `npm install`). Evidence: package.json, README.md.
- The site is static ES modules with no build step. Use relative paths only, because GitHub Pages serves it from a sub-path. Evidence: README.md, index.html.
- The CSP in `index.html` allows no inline script or style. Build UI with CSSOM and `textContent`. Do not add `onclick` or `style=""`. Evidence: index.html, js/ui.js.
- three.js r187 is vendored unmodified in `vendor/three/`. There is no CDN. For an upgrade, compare the hash with npm and run an OSV check. Evidence: README.md, vendor/three/.
- Tuning numbers are at the top of `js/rules.js` (`PHYS`, `FIGHT`, `RIVAL_SKILLS`). Swing sensitivity is in `StrokeDetector` in `js/input.js`. Evidence: README.md.
- iOS needs `DeviceMotionEvent.requestPermission()` in the tap handler. Ask only on touch devices (`coarse`). Evidence: js/input.js, js/main.js.
- Records use the localStorage key `rowing.v1`. Evidence: js/main.js.
- Phone sensors need https. On an http address the game shows a message that names the cause, and the stroke button appears. Evidence: js/main.js.
- Controls have two modes: `settings.control` is `motion` or `buttons`. The button mode removes the `devicemotion` listener (`disableMotion`) and never asks for permission. Only touch devices see the choice. Evidence: js/main.js, js/input.js.
- The texts about controls (countdown, fight hint, menu note) come from `hints()` and `showControlNote()` in `js/main.js`. Change them there. Evidence: js/main.js.
- A rower pivots the paddle around the lower hand. A two-bone solver (`solveArm`) puts both hands on the paddle. Left paddle: left hand low, right hand on the top grip. The right paddle is the reverse. Evidence: js/boat.js.
- Static rower parts are merged into a few meshes (`merge`). A new part should go into that merge, not into a new mesh. Evidence: js/boat.js.
- Water ends at x=12.6. The sand strip is x=12.6 to 14.2. The wall is x=11.5, and a boat reaches x=12.45. Put new scenery outside x=12.7. Evidence: js/scene.js, js/rules.js.
- The HUD track sits under the gauge. Its top follows `--gauge-w` (the gauge viewBox is 200 x 136). Change the gauge size only through that variable. Evidence: css/style.css.
- Pages deploys with GitHub Actions (`Settings > Pages > Source: GitHub Actions`). The workflow runs `npm test`, then publishes only `index.html`, `css/`, `js/`, and `vendor/`. Add a new top-level folder to the copy step in the workflow. Evidence: .github/workflows/pages.yml.
## Decisions
- "Two people per boat" means two seats (the player and an NPC partner). It does not mean online play. Why: scope of the first version. Evidence: README.md, 2f69225.
- A long paddle is strong and slow: `k = (cm / 110) ** 1.5`. Why: the paddle length must trade speed for power. Evidence: js/rules.js.
- NPC rivals use a rubber-band pace (`rubberPace`). Why: the races stay close, so collisions happen. Evidence: js/rules.js.
## Pitfalls
- Desktop Chromium returns `prompt` from `requestPermission`. An ask on a non-touch device showed a false "denied" alert. Only an answer of `denied` is a denial. Evidence: js/main.js, js/input.js.
- `node --test tests/` fails on Node 22. Use `node --test`. Evidence: package.json.
- Rebuilding the course leaked `InstancedMesh` buffers. `disposeTree` must call `dispose()` on them. Evidence: e6eecd9.
- The chase camera went outside the wall when the boat turned away from the bank. It passed through the distance boards. The camera x is now clamped, and the boards stand at x=13.8. Evidence: js/race.js, js/scene.js.
## Gaps
- No test on a real phone or on iOS Safari (sensor permission, swing feel, speed). Evidence: README.md.
- Speed, NPC strength, and damage are tuned by simulation, not by people. Evidence: js/rules.js.
- No online play between two phones. Evidence: README.md.
- CI only deploys. It has no SAST, no gitleaks, and no daily OSV check. The actions use version tags, not commit SHAs. Evidence: .github/workflows/pages.yml.
- No base skill for three.js, WebGL, or the DeviceMotion API. Evidence: js/scene.js, js/input.js.

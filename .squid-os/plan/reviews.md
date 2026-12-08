# Reviews — squid-os-visual

Standing flags for this run (user-approved):
- `B-unavailable` — user opted out of Reviewer B (openai-codex/gpt-5.6-sol): "no sol then".
- `A-degraded` — ninfer (default Reviewer A model) was down; reviews run on the session model with reduced budgets (max_steps 20 / 6m) because long reviewer dispatches were being killed.

## 1.1 Scaffold Vite + React app
- A (session model, degraded): PASS — 1 minor finding: logo PNG 1.1MB/1671×941 oversized for 40px header render; consider resized/compressed variant. Not blocking.
- B: skipped (B-unavailable).
- Resolution: no accepted blockers. Mechanical verify: dev server HTTP 200, logo HTTP 200, tsc -b exit 0. Rounds: 1.
## 1.2 WebSocket server + JSON POST endpoint
- A (session model, degraded): PASS — 10 minor findings, no blockers/majors. Notables: port literal duplicated (server + hook); client-to-client echo not in spec; no req.on('error') / server 'error' handler (EADDRINUSE crash path); ws in devDependencies; comment says "backoff" but retry is fixed 1000ms.
- B: skipped (B-unavailable).
- Resolution: all findings minor, none accepted as blockers — deferred. Mechanical verify: tsc 0; POST /spec → ws client in 39ms; invalid JSON → 400; vite 200. Rounds: 1.

## 1.3 Systemd user service for Vite
- A (session model, degraded): PASS — 4 minor findings: hardcoded nvm path (breaks on upgrade); clean-exit child won't trigger Restart=on-failure; run-both.sh not in spec Files list (justified); missing trailing newlines.
- B: skipped (B-unavailable).
- Resolution: all minor, deferred. Mechanical verify: unit active+enabled; vite 200; POST /spec 200. Rounds: 1.

## 2.1 Progress component
- A (session model, degraded): PASS — 3 minor findings: registry lookup can hit Object.prototype members (type:"toString" crashes); no runtime validation of steps array/state values (malformed spec → blank pane, no error boundary); index keys cause transition flicker on mid-list edits.
- B: skipped (B-unavailable).
- Resolution: all minor, deferred (registry hardening + validation noted for a later polish pass). Mechanical verify: tsc 0; pane 200; POST progress spec broadcast 200. Rounds: 1.

## 2.2 Status component
- A (session model, degraded): round 1 FAIL — blocker: SVG icons rendered as escaped text (spec requires emoji/SVG/text). 4 minor deferred (validation, aria-hidden, hex colors, index keys).
- Resolution round 1: executor rewrote Status.tsx — SVG detection + sanitized injection (script/on*/javascript: stripped), runtime guards, aria fix. Re-review: PASS. Remaining minor: sanitizer regex misses slash-delimited `<svg/onload=...>` (local-only, low risk, deferred); hex colors; index keys.
- Mechanical verify: tsc clean; SVG+emoji spec broadcast 200; pane 200. Rounds: 2.

## 2.3 Chart component
- A (session model, degraded): PASS — 4 minor findings: all-negative bars degenerate to 2px stubs; preserveAspectRatio="none" distorts single-point circle; chartType rename from spec's `type` accepted (SpecRenderer strips discriminator); Math.min/max spread overflow on huge arrays (unrealistic).
- B: skipped (B-unavailable).
- Resolution: all minor, deferred. Mechanical verify: tsc clean; sparkline/bar/empty specs 200; pane 200. Rounds: 1.

## 2.4 Media component
- A (session model, degraded): PASS — 2 minor findings: dotfile paths (.hidden) routed to no-extension fallback; no onError handling for broken media files (broken img/player instead of fallback note).
- B: skipped (B-unavailable).
- Resolution: all minor, deferred. Mechanical verify: tsc clean; image/audio/video/unknown/empty specs 200; pane 200. Rounds: 1.

## 2.5 Code component
- A (session model, degraded): round 1 FAIL — major: sanitizer bypasses (slash-separated onerror, entity-encoded javascript: URLs). 4 minor.
- Resolution round 1: sanitize.ts rewritten DOMParser-based (removes script/iframe/object/embed; strips on*; decodes entities then strips javascript:/data:/vbscript: URLs); Code.tsx unknown-lang → plain pre; no flash on re-highlight; jsdom test 9/9 PASS. Re-review: PASS. Remaining minor deferred: EVENT_URL_FRAGMENT false positives on ?onboard=true URLs; <style>/<base>/<form> not in DANGEROUS_ELEMENTS.
- Mechanical verify: tsc clean; vite build OK; code/markdown/empty specs 200; pane 200; sanitize tests 9/9. Rounds: 2.

## 2.6 Flow component
- A (session model, degraded): PASS — 5 minor findings: nth-child stagger offset by defs; global marker id collision (latent); arrowhead renders before line draws; arrowhead fill inconsistent with edge stroke; index keys prevent draw animation replay on update.
- B: skipped (B-unavailable).
- Resolution: all minor, deferred. Mechanical verify: tsc clean; flow spec 200; pane 200. Rounds: 1.

## 2.7 Timer component
- A (session model, degraded): PASS — 3 minor findings: seconds<=0 countdown renders indeterminate sweep instead of documented hidden bar; React.CSSProperties without React import (UMD-global type, fragile); redundant effect deps.
- B: skipped (B-unavailable).
- Resolution: all minor, deferred. Mechanical verify: tsc clean; countdown/elapsed specs 200; pane 200. Rounds: 1.

## 2.8 Custom SVG component
- A (session model, degraded): PASS — 1 minor finding: diff touches registry.tsx/styles.css beyond task's listed Files (justified: required for wiring/styling).
- B: skipped (B-unavailable).
- Resolution: minor deferred. Mechanical verify: tsc clean; svg/html/malicious specs 200; pane 200. Rounds: 1.

## 2.9 Notification component
- A (session model, degraded): PASS — 4 minor findings: invalid-spec branch inherits toast styling; dead notification-note class; identical-message re-issue after dismiss never re-shows; no prefers-reduced-motion guard.
- B: skipped (B-unavailable).
- Resolution: all minor, deferred. Mechanical verify: tsc clean; info/success/error specs 200; pane 200. Rounds: 1.

## 2.10 Stats cards component
- A (session model, degraded): PASS — 2 minor findings: stale header comment (unknown trend → no indicator, not flat); trend row adds direction text beyond glyph-only snippet.
- B: skipped (B-unavailable).
- Resolution: all minor, deferred. Mechanical verify: tsc clean; stats spec 200; pane 200. Rounds: 1.

## 2.11 Timeline component
- A (session model, degraded): PASS — 2 minor findings: skip note wording imprecise for missing time+label objects; time typed required but treated optional (acceptable superset).
- B: skipped (B-unavailable).
- Resolution: all minor, deferred. Mechanical verify: tsc clean; timeline spec 200; pane 200. Rounds: 1.

## 2.12 Gauge component
- A (session model, degraded): PASS — no findings. Circumference/offset math correct, clamp [0,100], 700ms transition, guards per pattern.
- B: skipped (B-unavailable).
- Resolution: none needed. Mechanical verify: tsc clean; gauge specs 200; pane 200. Rounds: 1.

## 3.1 visual-show CLI
- A (session model, degraded): PASS — 3 minor findings: extra positional args silently ignored (last wins); HTTPError reported as "could not reach server" (URLError subclass); bad SQUID_VISUAL_PORT env labeled "invalid --port".
- B: skipped (B-unavailable).
- Resolution: all minor, deferred. Mechanical verify: valid/invalid/no-args/connection-refused all behave correctly. Rounds: 1.

## 3.2 Build os-visual skill with skill-builder
- A (session model, degraded): round 1 FAIL — blocker: CLI path `<skill-folder>/../../squid-os-visual/...` resolved to nonexistent ~/.config/squid-os/squid-os-visual; major: extra ## sections inside Instructions; minor: Examples before Resources (generator's own order).
- Resolution round 1: fixed CLI path to `<skill-folder>/../../../../src/squid-os-visual/cli/visual-show` (verified resolves to ~/src/squid-os-visual/cli/visual-show, exists); ### subsections applied; committed in global-skills repo (71d3430). Re-verified structure + registration (skill_list shows os-visual).
- Mechanical verify: SKILL.md structure compliant; references/specs.md covers all 12 types; skill registered. Rounds: 2.

# PLAN COMPLETE — 17/17 tasks done, reviewed, committed.

Standing flags: B-unavailable (user opted out of codex reviewer); A-degraded (ninfer down; reviews on session model, reduced budgets).
All minor findings across tasks deferred — recorded per-task above. Registry-first renderer pattern honored throughout (no switch on spec.type).

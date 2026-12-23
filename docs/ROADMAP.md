# Hospital Sarathi — Roadmap & Decisions

Single source of truth for planned work. Update the status column as things ship.
Status: ✅ done · 🚧 in progress · ⬜ planned · ❓ needs hospital input

## Product direction
Sarathi (charioteer = guide) should guide the **whole visit** (register → doctor → test → pharmacy → exit),
not only answer "where is X?". **Voice-first**: every feature has a spoken command and a spoken answer;
the screen confirms. Mobile-first PWA that also works on desktop/kiosk.

## Decisions made
| Decision | Why |
|---|---|
| No LLM for routing/context; deterministic state machine + existing matcher + on-device semantic fallback | Predictable, offline, free, testable, safe for patients |
| LLM (if ever) may only phrase/explain or return valid destination IDs; never decides routes, symptom→department, emergencies | Safety |
| Drop "favourite destinations" (hospital is not a ride app; privacy on shared phones). Keep a session-scoped "Go back to last destination" chip | Privacy / relevance |
| Visit session expires after a few hours; always shows which context is in use; "start over / cancel plan" always available | Prevent stale-context drift |
| Mic stays closed while the app speaks (never hears its own TTS); voice barge-in removed | Bug fix, PR #5 |
| Emergency + restricted policies never depend on session context | Safety |
| Real hospital layout: use public plans only as structural reference, redraw our own; prefer the actual hospital's plan | Copyright / accuracy |
| Prototype symptom→department KB needs clinical validation before real use | Safety |

## Roadmap
### Phase 1b — Honest location & clearer map (done)
| # | Item | Status |
|---|---|---|
| 1b.1 | Present location changes only when the user confirms arrival ("I've arrived" button or voice) or finishes a plan stop; screen shows "Going to <destination>" meanwhile | ✅ |
| 1b.2 | Route-focused map (zoom to route, larger labels, faded off-route rooms, floor label, you-are-here dot) | ✅ |
| 1b.3 | Phones: query area collapses to one row after a route, result auto-scrolls into view, Previous/Next sticky (all sizes) | ✅ |
| 1b.4 | One clear action per step ("Walk to X" heading), written directions collapsed by default | ✅ |
| 1b.5 | Arrival moment (check animation, "You are at X", then What-next chips) | ✅ |

### Phase 1 — Visit companion (voice-first)
| # | Item | Status |
|---|---|---|
| 1.1 | Rename "Starting from" → "Present location" (en/te/hi) | ✅ |
| 1.2 | Visit session store (state machine: stops, current, done/skipped, expiry) — `src/services/visitSession.js`, wired into the hook, tab-scoped (sessionStorage), expires after 4 h | ✅ |
| 1.3 | Multi-stop plan parsing ("cardiology then blood test then pharmacy", te/hi connectors) — wired into `runQuery` (blocked/unclear parts fall back to the normal flow) | ✅ |
| 1.4 | Voice session commands: next / done / skip / repeat / where am I / cancel plan (en/te/hi) — wired (voice + typed); NOT yet verified through a real browser mic | ✅ code / ⬜ mic test |
| 1.5 | UI: plan strip (`VisitPlan.jsx`) + "What next?" chips (Blood test, X-ray, Pharmacy, Registration); chips now appear only after the user confirms arrival (or the plan is complete) | ✅ |
| 1.6 | "Back to <last destination>" chip (memory only, cleared on reload) | ✅ |
| 1.7 | Spoken confirmation of context in use — currently shown on screen only (plan strip + notice); spoken line still to do | 🚧 |

### Phase 2 — Look & feel (no heavy dependencies)
| # | Item | Status |
|---|---|---|
| 2.1 | Intro splash (logo draw-in, once per tab, skipped for reduced-motion) — `index.html` + `public/splash.css`; not yet visually reviewed | ✅ code |
| 2.2 | Transitions: result card / plan strip / option chips rise-in via CSS (View Transitions API not used yet) | 🚧 |
| 2.3 | Voice waveform driven by real mic level | ⬜ |
| 2.4 | Map: route draws itself; pulsing "you are here" dot; map zooms to the route, off-route rooms fade, floor name shown — reviewed in headless Edge screenshots (desktop 1366×768, mobile 390×844) | ✅ |
| 2.5 | Mobile bottom-sheet for directions (CSS scroll-snap, no library) | ⬜ |
| 2.6 | Skeleton loaders, haptics, dark mode, reduced-motion respect | ⬜ |
| 2.7 | Calm/elder mode: huge mic, pictograms, Telugu-first, auto-read, "Sarathi" guide character | ⬜ |
| 2.8 | PWA: manifest, service worker (`public/sw.js`, never caches /api/), SVG icon — PNG 192/512 icons still needed for installability on some browsers; Google Fonts are still loaded from the CDN (not available offline) | 🚧 |
| 2.9 | Font subsetting (Telugu/Devanagari), lazy-load map/voice code, Lighthouse budget | ⬜ |

### Phase 3 — Realistic hospital + richer guidance
| # | Item | Status |
|---|---|---|
| 3.1 | Obtain real layout from New Age Hospitals (or model a comparable multi-wing hospital) | ❓ |
| 3.2 | Layout data format (nodes/edges/coords) + validator (every dept reachable, lift pairs) | ⬜ |
| 3.3 | Generate floor schematics from data instead of hand-drawn per floor | ⬜ |
| 3.4 | Landmark-based directions ("turn right after the Pharmacy counter") | ⬜ |
| 3.5 | Accessible route (lifts/ramps only) toggle | ⬜ |
| 3.6 | Multiple entrances (OPD / Emergency / Visitor) | ⬜ |
| 3.7 | "I'm lost" button → nearest help desk / staff point | ⬜ |
| 3.8 | QR codes at key spots for exact "you are here" | ⬜ |

### Phase 4 — Needs hospital data/content
| # | Item | Status |
|---|---|---|
| 4.1 | Waiting companion (token, estimate, "cafeteria is 2 min away") | ❓ |
| 4.2 | Test preparation cards (fasting, what to expect) — hospital-approved text | ❓ |
| 4.3 | Department info: OPD hours, "open now" | ❓ |
| 4.4 | Queue/appointment integration | ❓ |
| 4.5 | Family follow-me link ("Reached Cardiology, waiting") | ⬜ |
| 4.6 | Remember my parking spot (floor + photo, local only) | ⬜ |
| 4.7 | Staff admin page (edit depts/hours/KB without code) | ⬜ |
| 4.8 | Failed-query analytics (privacy-safe) to improve the KB | ⬜ |
| 4.9 | Feedback 👍/👎 on answers | ⬜ |
| 4.10 | Optional free/on-device AI explainer (rephrase/explain only; consent; no health data to third parties) | ⬜ |

## Quality & ops
| Item | Status |
|---|---|
| Playwright end-to-end tests, CI running tests + build | ⬜ |
| Clinical validation of symptom→department KB | ❓ |
| Calibrate semantic thresholds with real queries | ⬜ |
| Verify voice on real browser mic: en/te/hi, incl. mic-closed-during-TTS (PR #5) | ⬜ |
| README note: KB is a prototype | ⬜ |
| `docker compose up --build` bake error on Windows — document `docker build` + `--no-build` workaround | ⬜ |

## Known limitations (keep visible)
- Browser speech recognition: best in Chrome/Edge, needs internet, Telugu accuracy varies, no wake word in a web app → every voice action needs a big-button fallback.
- Voice barge-in ("stop" over TTS) removed; Stop button / mic tap still interrupt.
- Hindi/Telugu figurative "heart" idioms are not guarded (English only).

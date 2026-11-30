# MIRS Slipstream – PRD

Nov 29, 2026 · @Andre

## Overview

Slipstream is a seat-module game for MIRS. The player steers a small red tugboat north through a frozen strait by leaning. To get through, they line the boat up with channels of open water between the ice floes. Each channel is narrower and comes faster than the last, so the player must make finer, quicker weight shifts as the run goes on.

MIRS (Modular Interactive Rehabilitation System) is the EG6166 group proof of concept. It has a seat module and a grip module, each with 4 FSRs and an ESP32 Feather V2. This PRD covers Slipstream on the seat module only. The 1D version must be demo-ready for the presentation on Tue 1 Dec 2026 and must produce data for the report's Results section.

**Rehab goals**

- **Primary:** dynamic sitting balance (move accurately, then correct) and range of movement in each direction.
- **Secondary:** static balance, through lighthouse docking.
- **Both:** engagement, so people repeat the exercises.

**Users:** wheelchair users with SCI who have some trunk control. For this proof of concept, only team members will test it.

**Design principles**

- Adapt to the player: every player calibrates to their own range.
- One input only: weight shift through the seat. No hands are needed.
- Short runs (3 minutes or less) to avoid fatigue.
- Every run gives a number the player or a clinician can track.

## Hardware and input model

The game is driven by a centre-of-pressure (CoP) point from 4 FSRs, normalised to the player's calibrated range. The 1D mode uses only CoP x. The 2D mode uses x and y.

**Sensor layout:** 4 FSRs in quadrants under the seat cushion: front-left (FL), front-right (FR), back-left (BL), back-right (BR). They are read by the seat Feather. The current Pong prototype uses only A2 and A3, so two more analogue pins are needed for 2D mode. 1D mode can run on 2 FSRs (left and right) if needed for the demo.

**Derived signals**

```latex
x = \frac{(FR + BR) - (FL + BL)}{FL + FR + BL + BR} \qquad y = \frac{(FL + FR) - (BL + BR)}{FL + FR + BL + BR}
```

- **CoP x, y:** from -1 to 1. x is left/right lean and y is forward/back lean.
- **Total load:** the sum of all 4 FSRs. It tells "seated" apart from "lifting" or "empty seat".

**Signal handling**

1. Sample each FSR at about 50 Hz or faster.
2. Smooth with a moving average or a low-pass filter. The filter must not add more than about 100 ms of lag, because this game is time-critical.
3. If total load drops below the seated threshold, pause, so the CoP does not spike when someone leaves the seat.
4. Update the game at 30 Hz or faster (60 Hz rendering preferred).

**Calibration (before every session, about 30 s)**

1. Sit upright and still for 3 s. This sets the neutral point and the baseline total load.
2. Lean as far as is comfortable left and right (plus forward and back for 2D), holding each for 2 s.
3. Map the reachable range to the play area, so 100% of the player's own range reaches the edge of the lane.

## Gameplay

**Theme**

The player is a small red tugboat sailing north through a frozen strait, guided by a seagull in a captain's hat. Every game element maps to a rehab action.

| Game element | What it is | Rehab action |
| --- | --- | --- |
| Ice channels | Rows of floes with one channel of open water to steer through | Lateral weight shifts, accuracy |
| Icebreaker wake (the slipstream) | A white water trail behind a lead ship; staying in it doubles distance scored | Smooth, steady control |
| Lighthouse docking | Every 10 rows, hold the boat in a mooring ring for 5 s | Sustained hold (pressure-relief lean) |
| Cargo crates | 3 crates; bumping a floe spills one | Gentle failure, no crashes |
| Voyage chart | After each run, the gull marks how far north you got | Progress over sessions |

**Modes**

- **1D (build first):** the boat moves left/right only (CoP x) along a row near the bottom of the screen. Ice rows drift top to bottom. This reuses the Pong paddle logic.
- **2D (stretch):** forward lean also speeds the boat up and back lean slows it down, so the player controls timing as well as position.

**Core loop**

1. A row of ice floes spawns at the top with one channel of open water, at a random position inside the player's calibrated range.
2. The row drifts down at the current speed.
3. When the row reaches the boat: if the boat is fully inside the channel, it is a **pass**. Otherwise it is a **bump**.
4. A pass adds 1 to the distance and raises the level. A bump wobbles the boat and spills 1 of 3 crates (see adaptive difficulty).
5. The icebreaker sails ahead and leaves a wake: a smooth white trail through the channel centres. While the boat's centre is in the wake, distance counts double and the boat shows a spray effect.
6. Every 10 rows, a lighthouse appears and the ice stops. A mooring ring appears beside the lighthouse, and the player holds the boat inside it for 5 s to dock. Then the voyage continues.
7. The run ends when all 3 crates are lost or after 3 minutes, whichever comes first.

**Requirements**

| ID | Requirement | Priority |
| --- | --- | --- |
| GR-1 | Boat x follows calibrated CoP x in real time (end-to-end lag under 150 ms) | Must |
| GR-2 | Ice rows spawn with a random channel position that never falls outside the calibrated range | Must |
| GR-3 | Channel width shrinks and row interval shortens with level, down to a minimum width and interval | Must |
| GR-4 | Channel jump distance (change in channel centre between rows) grows with level | Must |
| GR-5 | Pass/bump detection uses the boat's full width, not its centre point | Must |
| GR-6 | 3 crates; a bump wobbles the boat and spills a crate, with a splash sound | Must |
| GR-7 | Icebreaker wake drawn through the channel centres; distance counts double while the boat's centre is in it | Should |
| GR-8 | Lighthouse docking hold every 10 rows | Should |
| GR-9 | Drifting floes from level 15: the channel moves sideways as the row approaches | Should |
| GR-10 | Voyage chart end screen: distance north, narrowest channel passed, bumps left vs right, % of time in the wake | Should |
| GR-11 | 2D mode: forward/back lean controls boat speed | Could |

**Difficulty ramp (defaults)**

Widths are a percentage of the play area (the player's calibrated range = 100%).

| Parameter | Start | Change per pass | Limit |
| --- | --- | --- | --- |
| Channel width | 40% | -1.5% | 12% minimum |
| Row interval | 3.0 s | -0.05 s | 1.2 s minimum |
| Max channel jump | 20% | +2% | 80% maximum |
| Floe drift (from level 15) | 0% per s | +1% per s | 10% per s maximum |
| Boat width | 8% | fixed | fixed |
| Wake width | 10% | fixed | fixed |
| Docking ring radius / hold | 15% / 5 s | fixed | fixed |

The channel must always be wider than the boat. At the 12% minimum this leaves 4% of margin.

## Art direction

The look is cosy, hand-drawn and top-down, based on the team's reference images.

- **Camera:** straight top-down, with long soft shadows under floes, boats and the lighthouse.
- **Palette:** 2 to 3 icy blues, white, ink black, and one accent red for the player's boat and the lighthouses. No other colours.
- **Linework:** thick ink outlines, simple shapes, and sparse texture marks (dashes for ripples, short strokes on the ice).
- **Water and ice:** flat blue sea with dashed ripple lines; floes as white shapes with ink outlines; the wake as a soft white trail.
- **Characters:** the red tugboat (player), a dark icebreaker ahead, and a seagull in a captain's hat on the start, docking and voyage-chart screens.
- **UI:** chunky cream labels with dark outlines. Distance goes top centre, crates ("2/3") in a bottom-centre panel, and level top left. Icon buttons for home, restart and pause show their keyboard key.
- **Feedback:** a whoosh and white spray in the wake, a wobble and splash on a bump, and a horn toot on docking.
- **Assets for the demo:** simple vector shapes drawn in code are enough. Hand-drawn art can come later for the poster.

## Build spec

**Data from the Feather**

The seat Feather streams one line per sample over USB serial (115200 baud) or BLE. It sends raw values and the game computes CoP, so calibration and filtering can change without reflashing the board.

```csv
t_ms,fl,fr,bl,br
10234,812,790,1405,1388
10254,830,801,1390,1371
```

- `t_ms`: Feather millis(). `fl` to `br`: raw ADC readings (ESP32: 0 to 4095).
- If the game is browser-based, it receives on Web Serial (Chrome).

**Game states**

1. `CONNECT`: wait for a serial stream.
2. `CALIBRATE`: neutral point, then the leans.
3. `READY`: the gull says "Sit upright to set sail". This waits until CoP is near neutral, then counts down 3 s.
4. `SAILING`: ice rows spawn and drift.
5. `DOCKING`: the ice stops and the mooring ring is shown.
6. `PAUSED`: entered automatically if total load falls below 50% of baseline. The game resumes after 1 s back above it, with a 3 s countdown.
7. `VOYAGE_END`: the voyage chart and summary are shown, then the log is saved.

**Channel and wake generation**

1. Each channel's centre is the previous centre plus a random offset within plus or minus the current max channel jump.
2. Clamp the centre so the whole channel stays inside the play area (from channel width / 2 to 100% minus channel width / 2).
3. The first row after docking or a pause is always centred, so no one is caught out.
4. The wake path is a smooth curve (e.g. Catmull-Rom spline) through the upcoming channel centres, drawn ahead of the boat.

**Pass/bump and wake test (1D)**

A pass needs the boat's left edge at or right of the channel's left edge, and its right edge at or left of the channel's right edge. Test this on the frame the ice row crosses the boat's row. The boat is in the wake on any frame where its centre is within half the wake width of the wake path at the boat's row.

**Adaptive difficulty**

- A single `level` value drives the ramp table: parameter = start + level × change, clamped at the limit.
- Pass: `level += 1`.
- Bump: lose 1 crate. After 3 bumps in a row, `level -= 3` (never below 0) and the gull drops 1 crate back on board, so struggling players can keep going.
- The next session starts at the player's last best level minus 3.

**Session log (one JSON file per run)**

| Field | Type | Example |
| --- | --- | --- |
| player\_id | string | "andre" |
| game | string | "slipstream\_1d" |
| started\_at | ISO time | "2026-11-30T14:05:00Z" |
| calibration | object | neutral x/y, reach in each direction, baseline load |
| events | array | one per ice row: t\_ms, level, channel\_centre, channel\_width, boat\_x at crossing, error (distance from channel centre), result (pass or bump), side of bump, in\_wake |
| docks | array | one per lighthouse: hold\_ms, wobble (CoP SD) |
| summary | object | distance (rows passed), max level, narrowest channel passed, bumps left vs right, mean error, % of time in the wake |

Also export it as CSV for the report's Results charts.

**Safety and comfort**

- No time pressure during calibration, and no gap outside the calibrated range.
- Runs are capped at 3 minutes, with a "take a break" screen after 3 runs.
- The space bar stops the game in every state.

## Build order

GR-1 to GR-6 (1D mode) need to work for the presentation on Tue 1 Dec. Everything else can follow for the poster (15 Dec) and the report (18 Dec).

- [ ] Stream `t_ms,fl,fr,bl,br` from the seat Feather (2 FSRs are enough for 1D)
- [ ] Input pipeline: serial in, smoothing, CoP x, total load, auto-pause
- [ ] Calibration screen
- [ ] 1D core loop with placeholder shapes: boat, ice rows, channel generation, pass/bump, crates (GR-1 to GR-6)
- [ ] Difficulty ramp and adaptive level
- [ ] Session log to JSON/CSV
- [ ] Icebreaker wake, lighthouse docking, drifting floes and voyage chart (GR-7 to GR-10)
- [ ] Art pass in the reference style
- [ ] Team test sessions to collect Results data
- [ ] 2D mode (GR-11, stretch)

**Out of scope:** Target Hold (separate PRD; lighthouse docking reuses its hold logic), grip-module games, multiplayer, clinical testing with SCI users, and any medical or diagnostic claims.

**Open questions**

- Browser (Web Serial) or Python (pygame)? Use the same stack as the current Pong prototype.
- USB serial or BLE for the demo? USB is more reliable on the day.
- Is end-to-end lag low enough for the faster levels? Measure it before tuning the ramp.
- Where exactly do the FSRs sit under the cushion, and does the cushion spread the load too much to get a clean CoP?

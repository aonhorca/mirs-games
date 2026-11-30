# MIRS Beacon – PRD

Nov 29, 2026 · @Andre

## Overview

Beacon is a seat-module game for MIRS. The player is a lighthouse keeper on a foggy night, and boats are lost all around the island. Leaning swings the lighthouse beam onto a boat, and holding the beam steady guides that boat into harbour. It trains sustained, controlled leans, which are the same movement as a pressure-relief shift.

MIRS (Modular Interactive Rehabilitation System) is the EG6166 group proof of concept. It has a seat module and a grip module, each with 4 FSRs and an ESP32 Feather V2. This PRD covers Beacon on the seat module only. It must be demo-ready for the presentation on Tue 1 Dec 2026 and must produce data for the report's Results section.

**Rehab goals**

- **Primary:** pressure-relief leans (a sustained shift off the sitting bones) and static sitting balance.
- **Secondary:** range of movement in each direction.
- **Both:** engagement, so people repeat the exercises.

**Users:** wheelchair users with SCI who have some trunk control. For this proof of concept, only team members will test it.

**Design principles**

- Adapt to the player: every player calibrates to their own range.
- One input only: weight shift through the seat. No hands are needed.
- Short rounds (2 to 3 minutes) to avoid fatigue.
- Every round gives a number the player or a clinician can track.

## Hardware and input model

The game is driven by a centre-of-pressure (CoP) point from 4 FSRs, normalised to the player's calibrated range.

**Sensor layout:** 4 FSRs in quadrants under the seat cushion: front-left (FL), front-right (FR), back-left (BL), back-right (BR). They are read by the seat Feather. The current Pong prototype uses only A2 and A3, so two more analogue pins are needed.

**Derived signals**

```latex
x = \frac{(FR + BR) - (FL + BL)}{FL + FR + BL + BR} \qquad y = \frac{(FL + FR) - (BL + BR)}{FL + FR + BL + BR}
```

- **CoP x, y:** from -1 to 1. x is left/right lean and y is forward/back lean.
- **Total load:** the sum of all 4 FSRs. It tells "seated" apart from "lifting" or "empty seat".
- **Hold time:** how long CoP stays on the boat (inside its ring).

**Signal handling**

1. Sample each FSR at about 50 Hz or faster.
2. Smooth with a moving average or a low-pass filter. The filter must not add more than about 100 ms of lag.
3. If total load drops below the seated threshold, pause, so the CoP does not spike when someone leaves the seat.
4. Update the game at 30 Hz or faster.

**Calibration (before every session, about 30 s)**

1. Sit upright and still for 3 s. This sets the neutral point and the baseline total load.
2. Lean as far as is comfortable forward, back, left and right, holding each for 2 s. This sets the edge of the reachable range in each direction.
3. Map the reachable range to the play area, so 100% of the player's own range reaches the edge.
4. Diagonal reach is taken from the two neighbouring directions: for example, NE uses the forward and right reach.

## Gameplay

**Theme**

The player keeps a lighthouse on a small icy island in the same frozen sea as Slipstream, with the same seagull as a companion. Every game element maps to a rehab action.

| Game element | What it is | Rehab action |
| --- | --- | --- |
| Lighthouse beam | Swings with the player's lean; its end point is the cursor | Controlled weight shift in any direction |
| Lost boats | Appear in the fog at the 8 compass points, near or far | Reach in each direction (depth = distance) |
| Guiding a boat in | A ring around the boat fills while the beam stays on it; the boat brightens out of the fog | Sustained hold |
| Drifting back | If the beam slips off, the boat fades back into the fog (slow drain) | Gentle failure, rewards recovery |
| Beam flicker | The beam flickers when the lean wobbles | Visible feedback on steadiness |
| Storm Night | One big ship far out in a storm, held for a long countdown | Pressure-relief lean |
| Harbour chart | The gull draws the night's rescues on a compass rose | Reach and steadiness by direction |

**Core loop**

1. A foghorn sounds and a boat appears in the fog at one of 8 compass points (N, NE, E, SE, S, SW, W, NW), at the current distance as a percentage of the player's range. The edge of the fog is the edge of the calibrated range.
2. The player leans to swing the lighthouse beam. The beam's end point is the cursor.
3. While the beam's end point is inside the ring around the boat, the ring fills and the boat brightens. If the beam leaves, the ring stops and slowly drains, and the boat fades back into the fog. It does not reset at once.
4. When the ring is full, the boat is guided in: it sails to the harbour at the island's foot. The beam swings back as the player returns to neutral, then the next foghorn sounds.
5. A round (one night) is 8 boats, one per direction, in random order.

**Modes**

- **Night Watch (training, default):** 8 boats per round, short holds, getting harder with each boat guided in.
- **Storm Night (pressure-relief):** a few long holds on one big ship (the icebreaker from Slipstream) at a fixed, comfortable distance, with a visible countdown.

**Requirements**

| ID | Requirement | Priority |
| --- | --- | --- |
| TH-1 | Beam end point follows calibrated CoP in real time (end-to-end lag under 150 ms) | Must |
| TH-2 | Boats appear at 8 compass points, never beyond the fog edge (calibrated range) | Must |
| TH-3 | Configurable hold time; Storm Night allows long holds (e.g. 30 s or more) | Must |
| TH-4 | Ring drains slowly and the boat fades back when the beam leaves, so a small wobble is not punished | Must |
| TH-5 | Return to neutral (beam end point within 10% of centre) before the next foghorn | Must |
| TH-6 | Score per boat from time-to-reach and steadiness (CoP wobble while on the boat) | Should |
| TH-7 | Beam flickers in proportion to wobble, so steadiness is visible | Should |
| TH-8 | Harbour chart end screen: a compass rose with one boat icon per direction, sized by steadiness | Should |
| TH-9 | Storm Night mode with a countdown and the ship slowly sailing in | Should |
| TH-10 | Foghorn when a boat appears, a bell when it is guided in, and a tick during long holds | Could |

**Difficulty ramp (training mode)**

Sizes and depths are a percentage of the player's calibrated range (100% = the edge).

| Parameter | Start | Change per boat guided in | Limit |
| --- | --- | --- | --- |
| Boat ring radius | 15% | -0.5% | 6% minimum |
| Boat distance | 40% | +2% | 90% maximum |
| Hold time | 2.0 s | +0.25 s | 5.0 s maximum |
| Ring drain rate (beam off the boat) | 25% of the ring per s | +5% per s | 100% per s maximum |
| Beam end point radius | 3% | fixed | fixed |

**Storm Night defaults:** 3 holds, distance 60%, ring radius 15%, hold 30 s (configurable), and no drain for the first 1 s after the beam leaves the ship.

## Art direction

Beacon shares Slipstream's look, so the two games read as one world: Slipstream is the voyage north, and Beacon is coming home.

- **Camera:** straight top-down. The island and lighthouse sit in the centre, and the sea fills the screen around it.
- **Palette:** the same as Slipstream: 2 to 3 icy blues, white, ink black, and one accent red for the lighthouse and the player's tugboat. Fog is a soft grey-white wash that thins toward the island.
- **Linework:** thick ink outlines, simple shapes, and sparse texture marks (dashes for ripples, short strokes on the ice).
- **Beam:** a soft pale-yellow cone from the lighthouse, the only warm colour on screen apart from the red. It flickers when the lean wobbles.
- **Boats:** small ink-outlined fishing boats and the red tugboat from Slipstream; the icebreaker appears in Storm Night. Lost boats are greyed by fog and gain colour as the ring fills.
- **Characters:** the seagull in a captain's hat appears on the start, Storm Night and harbour-chart screens.
- **UI:** the same chunky cream labels as Slipstream: boats guided in ("3/8") in a bottom-centre panel and level top left. Icon buttons for home, restart and pause show their keyboard key.
- **Assets for the demo:** simple vector shapes drawn in code are enough, and they can share Slipstream's boat and gull sprites. Hand-drawn art can come later for the poster.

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
2. `CALIBRATE`: neutral point, then the 4 leans.
3. `READY`: the gull says "Sit upright to light the lamp". This waits until CoP is near neutral.
4. `BOAT_ACTIVE`: a boat is in the fog, and the ring fills or drains.
5. `RETURN_TO_NEUTRAL`: the boat sails into harbour while the player returns to centre.
6. `PAUSED`: entered automatically if total load falls below 50% of baseline. The game resumes after 1 s back above it.
7. `HARBOUR_CHART`: the compass-rose summary is shown, then the log is saved.

**Adaptive difficulty**

- A single `level` value drives the ramp table: parameter = start + level × change, clamped at the limit.
- Boat guided in within 10 s: `level += 1`.
- 3 boats in a row not guided in within 15 s: `level -= 3` (never below 0). Each boat that times out sails off into the fog, and the next boat appears.
- The next session starts at the player's last level minus 2.

**Session log (one JSON file per round)**

| Field | Type | Example |
| --- | --- | --- |
| player\_id | string | "andre" |
| game | string | "beacon" |
| mode | string | "night\_watch" or "storm\_night" |
| started\_at | ISO time | "2026-11-30T14:05:00Z" |
| calibration | object | neutral x/y, reach in each direction, baseline load |
| events | array | one per boat: direction, distance, ring radius, level, time\_to\_reach\_ms, hold\_ms, exits, wobble (CoP SD while on the boat), guided\_in |
| summary | object | boats guided in, mean time to reach, reach and steadiness by direction, max level |

Also export it as CSV for the report's Results charts.

**Safety and comfort**

- No time pressure during calibration, and no boat beyond the fog edge (the calibrated range).
- Rounds are capped at 3 minutes, with a "take a break" screen after 3 rounds.
- The space bar stops the game in every state.

## Build order

TH-1 to TH-5 need to work for the presentation on Tue 1 Dec. Everything else can follow for the poster (15 Dec) and the report (18 Dec).

- [ ] Wire FSRs 3 and 4 to the seat Feather and stream `t_ms,fl,fr,bl,br`
- [ ] Input pipeline: serial in, smoothing, CoP x/y, total load, auto-pause
- [ ] Calibration screen
- [ ] Core loop with placeholder shapes: beam, boats, ring fill and drain, return to neutral (TH-1 to TH-5)
- [ ] Difficulty ramp and adaptive level
- [ ] Session log to JSON/CSV
- [ ] Scoring, beam flicker, harbour chart and Storm Night (TH-6 to TH-9)
- [ ] Art pass in the shared Slipstream style
- [ ] Team test sessions to collect Results data

**Out of scope:** Slipstream (separate PRD), grip-module games, multiplayer, clinical testing with SCI users, and any medical or diagnostic claims.

**Open questions**

- Browser (Web Serial) or Python (pygame)? Use the same stack as the current Pong prototype.
- USB serial or BLE for the demo? USB is more reliable on the day.
- Where exactly do the FSRs sit under the cushion, and does the cushion spread the load too much to get a clean CoP?
- What hold time should Storm Night default to? We need a clinical reference for the report.

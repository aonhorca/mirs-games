import { randomFrom, TAU } from "../../shared/sea-art.mjs";

export const SAMPLE_MS = 1000 / 30;
export const ROUND_MS = 180_000;
export const CATCH_LIMIT = 6;
const FIGHT_CAP_MS = 15_000;
const SETTLE_MS = 1500;
const STAMINA_SHARE = .67;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const roundTo = (value, places = 1) => Number(value.toFixed(places));
const average = numbers => numbers.length ? numbers.reduce((sum, value) => sum + value, 0) / numbers.length : null;

export const FISH = {
  sprat: { name: "Sprat", color: "#bacdcd", low: 15, high: 25, center: 20, seconds: 8, swing: 1, speed: 1, second: 0 },
  cod: { name: "Cod", color: "#d8ba87", low: 20, high: 40, center: 30, seconds: 12, swing: 1, speed: 1, second: .3 },
  eel: { name: "Eel", color: "#a7b785", low: 15, high: 30, center: 22.5, seconds: 10, swing: .8, speed: 1.35, second: .4 },
  halibut: { name: "Halibut", color: "#a6aec7", low: 25, high: 50, center: 37.5, seconds: 15, swing: 1, speed: .85, second: .3 },
  boot: { name: "Old boot", color: "#bc9879", low: 15, high: 15, center: 15, seconds: 6, swing: 0, speed: 0, second: 0 },
};

export function difficulty(level) {
  return {
    width: Math.max(10, 30 - level * 1.5),
    swing: Math.min(15, 5 + level),
    speed: Math.min(.30, .10 + level * .01),
    ceiling: Math.min(50, 25 + level * 2.5),
    graceMs: Math.max(400, 1000 - level * 50),
    fightSeconds: Math.min(15, 8 + level * .5),
  };
}

const seedFor = (seed, attempt) => {
  let mixed = (seed + Math.imul(attempt + 1, 0x9e3779b9)) >>> 0;
  mixed = Math.imul(mixed ^ (mixed >>> 16), 0x21f0aaad);
  mixed = Math.imul(mixed ^ (mixed >>> 15), 0x735a2d97);
  return (mixed ^ (mixed >>> 15)) >>> 0;
};

export function fishFor({ seed, mode, attempt, level, landed }) {
  const fishSeed = seedFor(seed, attempt);
  const random = randomFrom(fishSeed);
  const pass = mode === "pass_the_rod";
  // Team turns share the pull and bite sequence, with personal grip tolerance.
  const personal = difficulty(pass ? level / 2 : level);
  const pattern = pass ? difficulty(attempt / 2) : personal;
  const selection = random();
  const advanced = (pass ? attempt : landed) >= 3;
  const advancedShare = advanced ? Math.min(.5, .25 + Math.max(0, (pass ? attempt / 2 : level) - 3) * .025) : 0;
  const type = selection < advancedShare * .5 ? "eel"
    : selection < advancedShare ? "halibut"
      : selection < advancedShare + .12 ? "boot"
        : selection < advancedShare + .34 ? "cod" : "sprat";
  const kind = FISH[type];
  const high = Math.min(pattern.ceiling, kind.high);
  const low = Math.min(kind.low, high);
  const swing = kind.swing * pattern.swing;
  const span = high - low;
  const center = clamp(kind.center, low + span * .25, high - span * .35);
  const duration = Math.min(FIGHT_CAP_MS, (kind.seconds + pattern.fightSeconds - 8) * 1000);
  const phase = random() * TAU;
  const wait = 3000 + random() * 3000;
  const run = type === "halibut"
    ? { at: 3000 + random() * (duration - 5500), duration: 1000 + random() * 1000, rise: 5 + random() * 5 }
    : null;
  return {
    type, seed: fishSeed, phase, wait, run, center, low, high, duration,
    swing, speed: Math.min(.30, pattern.speed * kind.speed),
    width: personal.width, grace: personal.graceMs, second: kind.second,
  };
}

export function targetAt(fish, timeMs) {
  if (timeMs <= SETTLE_MS || !fish.swing) return fish.center;
  const t = (timeMs - SETTLE_MS) / 1000;
  const angle = TAU * fish.speed * t;
  const first = (1 - fish.second) * Math.sin(angle);
  // Fade in the second wave so the band stays continuous after the flat start.
  const second = fish.second * Math.min(1, t / .5) * Math.sin(angle * 1.618 + fish.phase);
  const run = fish.run && timeMs >= fish.run.at && timeMs < fish.run.at + fish.run.duration ? fish.run.rise : 0;
  return clamp(fish.center + fish.swing * (first + second) + run, fish.low, fish.high);
}

export function bandAt(center, width, color) {
  return { center, low: Math.max(0, center - width / 2), high: Math.min(50, center + width / 2), color };
}

export function practiceBand(timeMs) {
  const center = 15 + 15 * (1 - Math.cos(TAU * clamp(timeMs / 6000, 0, 1))) / 2;
  return bandAt(center, 20, "#bacdcd");
}

export function trackingLag(samples) {
  // Positive lag means grip follows the target. Flat traces have no measurable lag.
  if (samples.length < 60) return null;
  let best = { correlation: -Infinity, shift: 0 };
  for (let shift = -30; shift <= 30; shift++) {
    const start = Math.max(0, -shift);
    const end = Math.min(samples.length, samples.length - shift);
    let g = 0, t = 0, gg = 0, tt = 0, gt = 0;
    for (let index = start; index < end; index++) {
      const grip = samples[index + shift][0];
      const target = samples[index][1];
      g += grip;
      t += target;
      gg += grip * grip;
      tt += target * target;
      gt += grip * target;
    }
    const n = end - start;
    const gripVariance = gg - g * g / n;
    const targetVariance = tt - t * t / n;
    if (gripVariance / n < .04 || targetVariance / n < .04) continue;
    const correlation = (gt - g * t / n) / Math.sqrt(gripVariance * targetVariance);
    if (correlation > best.correlation + 1e-8 || (
      Math.abs(correlation - best.correlation) <= 1e-8 && Math.abs(shift) < Math.abs(best.shift)
    )) best = { correlation, shift };
  }
  return best.correlation >= .25 ? Math.round(best.shift * SAMPLE_MS) : null;
}

function fishScore(inBand, rmse, lag) {
  const tracking = 60 * inBand / 100 + 25 * (1 - clamp(rmse / 25, 0, 1));
  if (lag === null) return Math.round(tracking / .85);
  return Math.round(tracking + 15 * (1 - clamp(Math.abs(lag) / 1000, 0, 1)));
}

export class HaulRound {
  state = "READY";
  stateMs = 0;
  elapsed = 0;
  events = [];
  traces = [];
  landed = 0;
  escapeStreak = 0;
  fish = null;
  attempt = null;
  lastOutcome = null;

  constructor({ player, mode, seed, level, release, autoLand, source, calibration, startedAt = new Date().toISOString() }) {
    Object.assign(this, { player, mode, seed, level, release, autoLand, source, calibration, startedAt });
    this.maxLevel = level;
  }

  enter(state) {
    this.state = state;
    this.stateMs = 0;
  }

  get target() {
    if (this.state === "LAND") return bandAt(this.release / 2, this.release, "#a7b785");
    if (!["BITE", "FIGHT"].includes(this.state)) return null;
    const center = targetAt(this.fish, this.state === "FIGHT" ? this.stateMs : 0);
    const band = bandAt(center, this.fish.width, FISH[this.fish.type].color);
    band.low = Math.max(1, band.low);
    return band;
  }

  get stamina() {
    if (this.state === "BITE") return 1;
    if (this.state === "FIGHT") return Math.max(0, 1 - this.attempt.inMs / this.attempt.staminaMs);
    return 0;
  }

  get frays() { return this.attempt?.frays ?? this.lastOutcome?.frays ?? 0; }
  get slack() { return this.state === "FIGHT" && this.attempt.slackMs > 0; }

  step(ms, force) {
    if (this.state === "CATCH_BOARD" || ms <= 0) return;
    const dt = Math.min(ms, ROUND_MS - this.elapsed);
    this.elapsed += dt;
    this.stateMs += dt;

    switch (this.state) {
      case "READY":
        if (force < this.release) {
          this.fish ??= fishFor({
            seed: this.seed, mode: this.mode, attempt: this.events.length,
            level: this.level, landed: this.landed,
          });
          this.enter("WAIT");
        }
        break;
      case "WAIT":
        if (force >= this.release) this.enter("READY");
        else if (this.stateMs >= this.fish.wait) this.bite();
        break;
      case "BITE": {
        const band = this.target;
        if (force >= Math.max(band.low, this.release) && force <= band.high && this.stateMs <= 2000) {
          this.attempt.reaction = this.stateMs;
          this.enter("FIGHT");
          this.trace(force, band.center, 0);
        } else if (this.stateMs >= 2000) this.resolve("missed_bite");
        break;
      }
      case "FIGHT":
        this.fight(dt, force);
        break;
      case "LAND":
        if (force < this.release && this.stateMs <= 3000) this.resolve("landed");
        else if (this.stateMs >= 3000) this.resolve(this.autoLand ? "auto_landed" : "missed_release");
        break;
      case "LANDED":
      case "ESCAPED":
        if (this.stateMs >= 1300) {
          this.lastOutcome = null;
          this.enter("READY");
        }
        break;
    }
    if (this.elapsed >= ROUND_MS) this.finish("time_limit");
    else if (this.landed >= CATCH_LIMIT) this.finish("catch_limit");
  }

  bite() {
    this.attempt = {
      level: this.level, reaction: null, fightMs: 0, inMs: 0, squaredError: 0, overMs: 0,
      slips: 0, frays: 0, slackMs: 0, lastFray: -Infinity, samples: [],
      staminaMs: this.fish.duration * STAMINA_SHARE,
    };
    this.enter("BITE");
  }

  trace(force, center, elapsed) {
    const samples = this.attempt.samples;
    // Samples are evenly spaced in active fight time, including time zero.
    while (samples.length * SAMPLE_MS <= elapsed + 1e-7) {
      samples.push([roundTo(force, 2), roundTo(center, 2)]);
      center = targetAt(this.fish, samples.length * SAMPLE_MS);
    }
  }

  fight(ms, force) {
    const attempt = this.attempt;
    const dt = Math.min(ms, this.fish.duration - attempt.fightMs);
    attempt.fightMs += dt;
    const { center, low, high } = this.target;
    const above = force > high;
    const below = force < low;
    attempt.squaredError += (force - center) ** 2 * dt;
    if (below && attempt.slackMs === 0) attempt.slips++;
    attempt.slackMs = below ? attempt.slackMs + dt : 0;
    if (above) {
      attempt.overMs += dt;
      if (attempt.fightMs - attempt.lastFray >= 1000) {
        attempt.frays++;
        attempt.lastFray = attempt.fightMs;
      }
    }
    if (!above && !below) attempt.inMs += dt;
    this.trace(force, targetAt(this.fish, attempt.samples.length * SAMPLE_MS), attempt.fightMs);
    if (attempt.frays >= 3) this.resolve("snapped");
    else if (attempt.slackMs >= this.fish.grace) this.resolve("slipped");
    else if (attempt.inMs >= attempt.staminaMs) this.enter("LAND");
    else if (attempt.fightMs >= this.fish.duration) this.resolve("fight_limit");
  }

  resolve(outcome) {
    const fish = this.fish;
    const attempt = this.attempt;
    const caught = outcome === "landed" || outcome === "auto_landed";
    const inBand = attempt.fightMs ? 100 * attempt.inMs / attempt.fightMs : null;
    const rmse = attempt.fightMs ? Math.sqrt(attempt.squaredError / attempt.fightMs) : null;
    const lag = trackingLag(attempt.samples.slice(Math.ceil(SETTLE_MS / SAMPLE_MS)));
    const event = {
      type: fish.type, seed: fish.seed, level: attempt.level,
      band_width_pct: roundTo(fish.width, 2), swing_pct: roundTo(fish.swing, 2), f1_hz: roundTo(fish.speed, 3),
      reaction_ms: attempt.reaction === null ? null : Math.round(attempt.reaction), fight_ms: Math.round(attempt.fightMs),
      pct_in_band: inBand === null ? null : roundTo(inBand), rmse_pct: rmse === null ? null : roundTo(rmse),
      lag_ms: lag, over_band_ms: Math.round(attempt.overMs), slips: attempt.slips, frays: attempt.frays,
      release_ms: this.state === "LAND" ? Math.min(3000, Math.round(this.stateMs)) : null,
      outcome, score: caught ? fishScore(inBand, rmse, lag) : 0,
    };
    this.events.push(event);
    if (attempt.samples.length) this.traces.push({ fish_number: this.events.length, rate_hz: 30, samples: attempt.samples });
    this.lastOutcome = event;
    this.fish = null;
    this.attempt = null;

    if (caught) {
      this.landed++;
      this.escapeStreak = 0;
      if (inBand >= 70) this.level++;
      this.maxLevel = Math.max(this.maxLevel, this.level);
    } else if (outcome !== "time_limit" && outcome !== "stopped") {
      this.escapeStreak++;
      if (this.escapeStreak === 3) {
        this.level = Math.max(0, this.level - 3);
        this.escapeStreak = 0;
      }
    }
    this.enter(caught ? "LANDED" : "ESCAPED");
  }

  finish(reason) {
    if (this.state === "CATCH_BOARD") return;
    if (this.attempt) this.resolve(reason);
    this.reason = reason;
    this.enter("CATCH_BOARD");
  }

  log() {
    const mean = key => {
      const value = average(this.events.map(event => event[key]).filter(Number.isFinite));
      return value === null ? null : roundTo(value);
    };
    const errors = this.events.map(event => event.rmse_pct).filter(Number.isFinite);
    const half = Math.floor(errors.length / 2);
    const early = average(errors.slice(0, half));
    const late = half ? average(errors.slice(-half)) : null;
    return {
      player_id: this.player, game: "haul", mode: this.mode, input: this.source, seed: this.seed,
      started_at: this.startedAt, duration_ms: Math.round(this.elapsed), end_reason: this.reason,
      release_threshold_pct: this.release, auto_land: this.autoLand, calibration: this.calibration,
      events: this.events, traces: this.traces,
      summary: {
        fish_landed: this.landed,
        score: this.events.reduce((total, event) => total + event.score, 0),
        mean_pct_in_band: mean("pct_in_band"), mean_rmse_pct: mean("rmse_pct"), mean_lag_ms: mean("lag_ms"),
        max_level: this.maxLevel, last_level: this.level,
        suggest_rest: half > 0 && late > early * 1.5,
      },
    };
  }
}

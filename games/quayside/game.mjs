import { CENTER, DIRECTIONS, NEUTRAL_RADIUS, ROUND_SECONDS, clamp } from "../beacon/game.mjs";

export const CRATES = {
  fish: { name: "Fish box", center: 20, color: "#ddbe8c", mark: "fish box" },
  coal: { name: "Coal sack", center: 35, color: "#aab9ba", mark: "coal sack" },
  chain: { name: "Anchor chain", center: 50, color: "#d79174", mark: "anchor chain" },
  lanterns: { name: "Lanterns", center: 25, color: "#f7da86", mark: "lanterns", fragile: true },
};
export const TOTAL_CRATES = DIRECTIONS.length;
export const LIFT_MS = 500;
export const CRATE_MS = 25000;
export const HEAVY_CARRY_MS = 10000;
const PICKUP_RADIUS = .14;
const AUTO_RELEASE_MS = 2000;
const FAR_DISTANCE = .70;

export function difficulty(level, mode) {
  const step = mode === "crew" ? level / 2 : level;
  return {
    width: Math.max(10, 30 - 1.5 * step),
    heaviest: Math.min(50, 20 + 2.5 * step),
    grace: Math.max(mode === "crew" ? 500 : 300, 750 - 50 * step),
    radius: Math.max(.06, .15 - .005 * step),
    distance: Math.min(.90, .40 + .02 * step),
    fragileShare: Math.min(.5, .25 + .025 * Math.max(0, step - 3)),
  };
}

function shuffledDirections(random) {
  const order = [...DIRECTIONS];
  for (let index = order.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [order[index], order[other]] = [order[other], order[index]];
  }
  return order;
}

function chooseCrate(settings, index, random) {
  if (index >= 3 && settings.heaviest >= CRATES.lanterns.center && random() < settings.fragileShare) {
    return "lanterns";
  }
  const types = ["fish", "fish"];
  if (settings.heaviest >= CRATES.coal.center) types.push("coal", "coal");
  if (settings.heaviest >= CRATES.chain.center) types.push("chain");
  return types[Math.floor(random() * types.length)];
}

const rounded = (number, digits = 2) => Number(number.toFixed(digits));
const average = values => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;

function carryStats() {
  return { ms: 0, inBand: 0, force: 0, forceSquared: 0, over: 0, wobbleSquared: 0, peakSwing: 0 };
}

export class QuaysideRound {
  constructor({ player, mode, roles, calibration, release, autoRelease, level = 0, random = Math.random }) {
    Object.assign(this, { player, mode, roles, calibration, release, autoRelease, level, random });
    this.order = shuffledDirections(random);
    this.maxLevel = level;
    this.state = "ready";
    this.started = null;
    this.events = [];
    this.placed = 0;
    this.consecutiveTimeouts = 0;
    this.crate = null;
  }

  deadline(now) {
    if (this.started !== null && this.state !== "manifest" && now - this.started >= ROUND_SECONDS * 1000) {
      return this.finish("time_limit", now);
    }
  }

  callCrate() {
    const settings = difficulty(this.level, this.mode);
    const direction = this.order[this.events.length];
    const type = chooseCrate(settings, this.events.length, this.random);
    const { center, fragile } = CRATES[type];
    const distance = type === "chain" || fragile ? Math.min(settings.distance, FAR_DISTANCE) : settings.distance;
    this.crate = {
      type, direction, distance, radius: settings.radius, grace: settings.grace, level: this.level,
      target: { x: direction.x * distance, y: direction.y * distance },
      low: Math.max(this.release, center - settings.width / 2),
      high: Math.min(60, center + settings.width / 2),
      elapsed: 0, liftHold: 0, timeToLift: null, slips: 0, cracks: 0, reach: 0,
      carry: carryStats(), swing: { ...CENTER },
    };
    this.state = "reach";
    return "call";
  }

  step(dt, hook, grip, now) {
    if (this.state === "manifest") return;
    if (this.deadline(now)) return "manifest";
    const position = Math.hypot(hook.x, hook.y);
    if (this.state === "ready") {
      if (position <= NEUTRAL_RADIUS && grip < this.release) {
        this.started = now;
        return this.callCrate();
      }
      return;
    }
    if (this.state === "placed") {
      this.crate.returnWait -= dt;
      if (this.crate.returnWait <= 0) this.state = "return_to_neutral";
      return;
    }
    if (this.state === "return_to_neutral") {
      if (this.events.length === this.order.length) return this.finish("round_complete", now);
      if (position <= NEUTRAL_RADIUS) return this.callCrate();
      return;
    }

    const crate = this.crate;
    crate.elapsed += dt;
    if (crate.elapsed >= CRATE_MS) return this.completeCrate("timed_out");
    const inBand = grip >= crate.low && grip <= crate.high;
    if (this.state === "carry") return this.carry(dt, hook, grip, inBand);

    if (crate.waitForRelease) {
      if (grip >= this.release) return;
      crate.waitForRelease = false;
    }
    if (position > PICKUP_RADIUS) {
      this.state = "reach";
      crate.liftHold = 0;
      return;
    }
    this.state = "lift";
    crate.liftHold = inBand ? crate.liftHold + dt : 0;
    if (crate.liftHold + 1e-6 < LIFT_MS) return;
    crate.timeToLift ??= crate.elapsed;
    crate.currentCarry = 0;
    crate.slipTime = 0;
    crate.targetHold = 0;
    crate.wasAbove = false;
    this.resetMotion(hook);
    this.state = "carry";
    return "lift";
  }

  resetMotion(hook) {
    if (!this.crate) return;
    this.crate.lastHook = { ...hook };
    this.crate.velocity = { ...CENTER };
    this.crate.swing = { ...CENTER };
    this.crate.swingVelocity = { ...CENTER };
    this.crate.targetHold = 0;
  }

  sampleMotion(crate, dt, hook) {
    const seconds = dt / 1000;
    const smoothing = 1 - Math.exp(-seconds / .14);
    let wobbleSquared = 0;
    for (const axis of ["x", "y"]) {
      const instant = (hook[axis] - crate.lastHook[axis]) / seconds;
      const change = (instant - crate.velocity[axis]) * smoothing;
      crate.velocity[axis] += change;
      crate.swingVelocity[axis] += clamp(-change * .65, -2, 2)
        - (45 * crate.swing[axis] + 8 * crate.swingVelocity[axis]) * seconds;
      crate.swing[axis] = clamp(crate.swing[axis] + crate.swingVelocity[axis] * seconds, -.15, .15);
      wobbleSquared += ((instant - crate.velocity[axis]) * seconds) ** 2;
    }
    crate.lastHook = { ...hook };
    crate.carry.wobbleSquared += wobbleSquared * dt;
    crate.carry.peakSwing = Math.max(crate.carry.peakSwing, Math.hypot(crate.swing.x, crate.swing.y));
  }

  carry(dt, hook, grip, inBand) {
    const crate = this.crate;
    const error = Math.hypot(hook.x - crate.target.x, hook.y - crate.target.y);
    const inside = error <= crate.radius;
    if (grip < this.release) {
      return inside ? this.completeCrate("placed", error, hook) : this.drop("released");
    }
    if (crate.high > 40 && crate.currentCarry + dt >= HEAVY_CARRY_MS) {
      return this.drop("carry_limit");
    }

    crate.currentCarry += dt;
    crate.carry.ms += dt;
    crate.carry.force += grip * dt;
    crate.carry.forceSquared += grip ** 2 * dt;
    if (inBand) {
      crate.carry.inBand += dt;
      crate.inBandForce = (crate.inBandForce ?? 0) + grip * dt;
    }
    const above = grip > crate.high;
    if (above) crate.carry.over += dt;
    const cracked = CRATES[crate.type].fragile && above && !crate.wasAbove;
    crate.wasAbove = above;
    if (cracked && ++crate.cracks === 3) return this.completeCrate("broken");

    this.sampleMotion(crate, dt, hook);
    crate.reach = Math.max(crate.reach, hook.x * crate.direction.x + hook.y * crate.direction.y);
    const steady = Math.hypot(crate.velocity.x, crate.velocity.y) < .16;
    crate.targetHold = inside && inBand && steady ? crate.targetHold + dt : 0;
    if (this.autoRelease && crate.targetHold >= AUTO_RELEASE_MS) return this.completeCrate("placed", error, hook);

    if (grip >= crate.low) {
      crate.slipTime = 0;
      return cracked ? "crack" : undefined;
    }
    const beganSlipping = crate.slipTime === 0;
    crate.slipTime += dt;
    if (crate.slipTime >= crate.grace) return this.drop("slipped");
    return beganSlipping ? "creak" : undefined;
  }

  drop(reason) {
    this.crate.slips++;
    this.crate.liftHold = 0;
    this.crate.slipTime = 0;
    this.crate.notice = reason;
    this.crate.waitForRelease = reason === "carry_limit";
    this.state = "reach";
    return reason;
  }

  completeCrate(outcome, error = null, hook = null) {
    const crate = this.crate;
    const stats = crate.carry;
    const placed = outcome === "placed";
    const inBand = stats.ms ? stats.inBand / stats.ms : 0;
    const gripMean = stats.ms ? stats.force / stats.ms : 0;
    const gripSD = stats.ms ? Math.sqrt(Math.max(0, stats.forceSquared / stats.ms - gripMean ** 2)) : 0;
    const wobble = stats.ms ? Math.sqrt(stats.wobbleSquared / stats.ms) : 0;
    const score = placed ? Math.round(25 * (
      1 - error / crate.radius + inBand + 1 / (1 + gripSD / 5) + 1 / (1 + wobble / .008)
    )) : 0;
    this.events.push({
      type: crate.type, direction: crate.direction.name, distance: rounded(crate.distance, 4),
      x_radius: rounded(crate.radius, 4), band_low: crate.low, band_high: crate.high, level: crate.level,
      crate_ms: Math.round(crate.elapsed), time_to_lift_ms: crate.timeToLift === null ? null : Math.round(crate.timeToLift),
      carry_ms: Math.round(stats.ms), pct_in_band: rounded(inBand * 100), grip_sd: rounded(gripSD),
      mean_in_band_grip: stats.inBand ? rounded(crate.inBandForce / stats.inBand) : null,
      over_band_ms: Math.round(stats.over), slips: crate.slips, cracks: crate.cracks,
      cop_wobble: rounded(wobble, 5), peak_swing: rounded(stats.peakSwing, 4), reach: rounded(crate.reach, 4),
      placement_error: error === null ? null : rounded(error, 4),
      placement_x: hook ? rounded(hook.x, 4) : null, placement_y: hook ? rounded(hook.y, 4) : null,
      placed, score, outcome,
    });

    this.consecutiveTimeouts = outcome === "timed_out" ? this.consecutiveTimeouts + 1 : 0;
    if (this.consecutiveTimeouts === 3) {
      this.level = Math.max(0, this.level - 3);
      this.consecutiveTimeouts = 0;
    }
    if (placed) {
      this.placed++;
      if (crate.elapsed <= 15000 && !crate.slips) this.level++;
      this.maxLevel = Math.max(this.maxLevel, this.level);
    }
    crate.outcome = outcome;
    crate.returnWait = 450;
    this.state = "placed";
    return outcome;
  }

  finish(reason, now) {
    if (this.state === "manifest") return;
    if (["reach", "lift", "carry"].includes(this.state)) this.completeCrate(reason);
    this.state = "manifest";
    this.ended = now;
    this.reason = reason;
    return "manifest";
  }

  log() {
    const force = this.events.map(event => event.mean_in_band_grip).filter(value => value !== null);
    const half = Math.floor(force.length / 2);
    const first = average(force.slice(0, half));
    const last = average(force.slice(force.length - half));
    const meanBand = average(this.events.filter(event => event.carry_ms).map(event => event.pct_in_band));
    const meanTime = average(this.events.map(event => event.crate_ms));
    return {
      player_id: this.player, game: "quayside", mode: this.mode, roles: this.roles,
      started_at: new Date(this.started).toISOString(), ended_at: new Date(this.ended).toISOString(),
      duration_ms: this.ended - this.started, end_reason: this.reason,
      calibration: this.calibration, release_threshold: this.release, auto_release: this.autoRelease,
      events: this.events,
      summary: {
        crates_placed: this.placed, mean_time_per_crate_ms: meanTime === null ? null : Math.round(meanTime),
        mean_pct_in_band: meanBand === null ? null : rounded(meanBand),
        slips: this.events.reduce((sum, event) => sum + event.slips, 0),
        cracks: this.events.reduce((sum, event) => sum + event.cracks, 0),
        score: this.events.reduce((sum, event) => sum + event.score, 0),
        reach_by_direction: Object.fromEntries(this.events.map(event => [event.direction, event.reach])),
        max_level: this.maxLevel, last_level: this.level,
        suggest_rest: first !== null && last < first * .8,
      },
    };
  }
}

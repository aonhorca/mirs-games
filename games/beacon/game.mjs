export const DIRECTIONS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"].map((name, index) => {
  const angle = index * Math.PI / 4;
  return { name, x: Math.sin(angle), y: Math.cos(angle) };
});
export const DIRECTION_NAMES = {
  N: "North", NE: "North-east", E: "East", SE: "South-east",
  S: "South", SW: "South-west", W: "West", NW: "North-west",
};
export const ROUND_SECONDS = 180;
export const NEUTRAL_RADIUS = .10;
export const BEAM_RADIUS = .03;
export const STORM_HOLD = { min: 5, max: 120, default: 30 };
export const CENTER = { x: 0, y: 0 };
const RETURN_SECONDS = 1.4;

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
export function withinRange(x, y) {
  const distance = Math.max(1, Math.hypot(x, y));
  return { x: x / distance, y: y / distance };
}

export function difficulty(level) {
  return {
    radius: Math.max(.06, .15 - level * .005),
    distance: Math.min(.90, .40 + level * .02),
    hold: Math.min(5, 2 + level * .25),
    drain: Math.min(1, .25 + level * .05),
    grace: 0,
  };
}

function shuffle(items, random) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export class Night {
  constructor({ player, mode, input, calibration, level, stormHold, random = Math.random }) {
    this.player = player;
    this.mode = mode;
    this.input = input;
    this.calibration = calibration;
    this.storm = mode === "storm_night";
    this.stormHold = stormHold;
    this.level = this.storm ? 0 : level;
    this.maxLevel = this.level;
    this.misses = 0;
    this.guided = 0;
    this.events = [];
    const order = shuffle(DIRECTIONS, random);
    this.order = this.storm ? Array(3).fill(order.find(direction => ["E", "W"].includes(direction.name))) : order;
    this.state = "ready";
    this.activeSeconds = 0;
    this.boat = null;
  }

  launch() {
    const direction = this.order[this.events.length];
    const settings = this.storm
      ? { radius: .15, distance: .60, hold: this.stormHold, drain: .25, grace: 1 }
      : difficulty(this.level);
    this.boat = {
      ...settings, direction, level: this.level,
      x: direction.x * settings.distance, y: direction.y * settings.distance,
      elapsed: 0, progress: 0, holdSeconds: 0, offTime: 0, exits: 0, inside: false,
      firstReach: null, peakReach: 0, sampleCount: 0, meanX: 0, meanY: 0, squaredError: 0,
      variant: this.storm ? "icebreaker" : this.events.length % 3 === 1 ? "tug" : "fishing",
    };
    this.state = "boat_active";
  }

  step(dt, beam, cop, now = Date.now()) {
    const neutral = Math.hypot(beam.x, beam.y) <= NEUTRAL_RADIUS;
    if (this.state === "ended") return;
    if (this.started !== undefined && now - this.started >= ROUND_SECONDS * 1000) return this.end("time_limit", now);
    if (this.state === "ready") {
      this.neutralSeconds = neutral ? (this.neutralSeconds ?? 0) + dt : 0;
      if (this.neutralSeconds < .35) return;
      this.started = now;
      this.launch();
      return "foghorn";
    }

    this.activeSeconds += dt;
    const boat = this.boat;
    if (this.state === "return_to_neutral") {
      this.returnSeconds += dt;
      if (this.returnSeconds < RETURN_SECONDS) return;
      if (this.events.length === this.order.length) return this.end("round_complete", now);
      if (!neutral) return;
      this.launch();
      return "foghorn";
    }

    boat.elapsed += dt;
    const inside = Math.hypot(beam.x - boat.x, beam.y - boat.y) <= boat.radius;
    boat.peakReach = Math.max(boat.peakReach, beam.x * boat.direction.x + beam.y * boat.direction.y);
    if (inside) {
      boat.firstReach ??= boat.elapsed;
      boat.offTime = 0;
      boat.progress = Math.min(boat.hold, boat.progress + dt);
      boat.holdSeconds += dt;
      boat.sampleCount++;
      const dx = cop.x - boat.meanX;
      const dy = cop.y - boat.meanY;
      boat.meanX += dx / boat.sampleCount;
      boat.meanY += dy / boat.sampleCount;
      boat.squaredError += dx * (cop.x - boat.meanX) + dy * (cop.y - boat.meanY);
      if (boat.progress >= boat.hold) return this.resolveBoat(true);
    } else {
      if (boat.inside) boat.exits++;
      const timeAfterGrace = Math.max(0, boat.offTime + dt - boat.grace);
      boat.progress = Math.max(0, boat.progress - Math.min(dt, timeAfterGrace) * boat.drain * boat.hold);
      boat.offTime += dt;
    }
    boat.inside = inside;
    if (boat.elapsed >= (this.storm ? boat.hold + 15 : 15)) return this.resolveBoat(false);
  }

  recordBoat(guided, result) {
    const boat = this.boat;
    const wobble = boat.sampleCount ? Math.sqrt(Math.max(0, boat.squaredError / boat.sampleCount)) : null;
    const steadiness = wobble === null ? null : 100 * clamp(1 - wobble / .12, 0, 1);
    const reachSpeed = boat.firstReach === null ? 0 : 100 * clamp(1 - boat.firstReach / 15, 0, 1);
    this.events.push({
      direction: boat.direction.name, distance: boat.distance, ring_radius: boat.radius, level: boat.level,
      required_hold_ms: Math.round(boat.hold * 1000),
      time_to_reach_ms: boat.firstReach === null ? null : Math.round(boat.firstReach * 1000),
      hold_ms: Math.round(boat.holdSeconds * 1000), exits: boat.exits, wobble,
      peak_reach: boat.peakReach, steadiness, guided_in: guided,
      score: guided ? Math.round(reachSpeed * .4 + steadiness * .6) : 0,
      result,
    });
  }

  resolveBoat(guided) {
    this.recordBoat(guided, guided ? "guided_in" : "timed_out");
    this.boat.guided = guided;
    if (guided) this.guided++;
    if (!this.storm) {
      this.misses = guided ? 0 : this.misses + 1;
      if (guided && this.boat.elapsed <= 10) this.level++;
      if (this.misses === 3) {
        this.level = Math.max(0, this.level - 3);
        this.misses = 0;
      }
      this.maxLevel = Math.max(this.maxLevel, this.level);
    }
    this.returnSeconds = 0;
    this.state = "return_to_neutral";
    return guided ? "bell" : "missed";
  }

  end(reason, now = Date.now()) {
    if (this.state === "ended") return;
    if (this.state === "boat_active") this.recordBoat(false, reason);
    this.state = "ended";
    this.reason = reason;
    this.duration = this.started === undefined ? 0 : Math.min(ROUND_SECONDS * 1000, now - this.started);
    return "finished";
  }

  log() {
    const reached = this.events.filter(event => event.time_to_reach_ms !== null);
    const average = values => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
    const byDirection = Object.fromEntries(DIRECTIONS.map(({ name }) => {
      const events = this.events.filter(event => event.direction === name);
      if (!events.length) return [name, null];
      return [name, {
        attempts: events.length,
        guided_in: events.filter(event => event.guided_in).length,
        reach: Math.max(...events.map(event => event.peak_reach)),
        steadiness: average(events.map(event => event.steadiness).filter(value => value !== null)),
      }];
    }));
    return {
      player_id: this.player, game: "beacon", mode: this.mode, input_mode: this.input,
      started_at: new Date(this.started).toISOString(),
      calibration: this.calibration, events: this.events,
      summary: {
        boats_guided_in: this.storm ? Number(this.guided === this.order.length) : this.guided,
        holds_completed: this.guided,
        mean_time_to_reach_ms: average(reached.map(event => event.time_to_reach_ms)),
        by_direction: byDirection, max_level: this.maxLevel, last_level: this.level,
        score: this.events.reduce((total, event) => total + event.score, 0),
        active_ms: Math.round(this.activeSeconds * 1000), duration_ms: this.duration, end_reason: this.reason,
      },
    };
  }
}

const COLUMNS = [
  "record_type", "player_id", "game", "mode", "input_mode", "started_at",
  "neutral_x", "neutral_y", "baseline_load", "reach_forward", "reach_back", "reach_left", "reach_right",
  "direction", "distance", "ring_radius", "level", "required_hold_ms", "time_to_reach_ms",
  "hold_ms", "exits", "wobble", "peak_reach", "steadiness", "guided_in", "attempts", "result", "score",
  "boats_guided_in", "holds_completed", "mean_time_to_reach_ms", "max_level", "last_level",
  "active_ms", "duration_ms", "end_reason",
];

export function logAsCsv(log) {
  const { player_id, game, mode, input_mode, started_at } = log;
  const common = { player_id, game, mode, input_mode, started_at };
  const rows = [
    { ...common, record_type: "session", ...log.calibration, ...log.summary },
    ...log.events.map(event => ({ ...common, record_type: "boat", ...event })),
    ...Object.entries(log.summary.by_direction).filter(([, stats]) => stats).map(([direction, stats]) => ({
      ...common, record_type: "direction", direction, ...stats, peak_reach: stats.reach,
    })),
  ];
  const quote = value => {
    if (value == null) return "";
    if (typeof value !== "string") return String(value);
    const safe = /^[=+\-@\t\r\n]/.test(value) ? "'" + value : value;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  return [COLUMNS.join(","), ...rows.map(row => COLUMNS.map(column => quote(row[column])).join(","))].join("\r\n");
}

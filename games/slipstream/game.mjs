export const BOAT_Y = 0.79;
export const BOAT_WIDTH = 0.08;
export const WAKE_WIDTH = 0.10;
export const DOCK_RADIUS = 0.15;
export const DOCK_SECONDS = 5;
export const VOYAGE_SECONDS = 180;
export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const ENTRY_Y = -0.065;
const FIRST_ROW_Y = 0.14;
const ROW_SPEED = 0.225;
const ROW_CLEAR_Y = 1.13;

export function difficulty(level) {
  return {
    width: Math.max(0.12, 0.4 - 0.015 * level),
    interval: Math.max(1.2, 3 - 0.05 * level),
    jump: Math.min(0.8, 0.2 + 0.02 * level),
    drift: clamp((level - 14) * 0.01, 0, 0.10)
  };
}

export function fitsChannel(boat, centre, width) {
  return Math.abs(boat - centre) <= (width - BOAT_WIDTH) / 2 + Number.EPSILON;
}

export class Voyage {
  constructor({ player, mode, calibration, bestLevel = 0, random = Math.random, onEvent = () => {} }) {
    this.player = player;
    this.mode = mode;
    this.calibration = calibration;
    this.random = random;
    this.onEvent = onEvent;
    this.startedAt = new Date().toISOString();
    this.level = Math.max(0, bestLevel - 3);
    this.maxLevel = this.level;
    this.status = "sailing";
    this.x = 0.5;
    this.cargo = 3;
    this.distance = 0;
    this.passes = 0;
    this.streak = 0;
    this.elapsed = 0;
    this.wakeTime = 0;
    this.events = [];
    this.docks = [];
    this.rows = [];
    this.nextRowId = 0;
    this.dock = null;
    this.bump = null;
    this.lastCrossedCentre = 0.5;
    this.resetApproach();
  }

  resetApproach() {
    this.rows = [];
    this.previousCentre = 0.5;
    this.lastCrossedCentre = 0.5;
    this.spawnRow(true);
    const headStart = (FIRST_ROW_Y - ENTRY_Y) / ROW_SPEED;
    this.nextSpawn = difficulty(this.level).interval - headStart;
  }

  spawnRow(first = false) {
    const { width, jump, drift } = difficulty(this.level);
    const offset = first ? 0 : (this.random() * 2 - 1) * jump;
    const centre = clamp(this.previousCentre + offset, width / 2, 1 - width / 2);
    const row = {
      id: this.nextRowId++, centre, home: centre, width,
      y: first ? FIRST_ROW_Y : ENTRY_Y,
      velocity: first ? 0 : drift * (this.random() < 0.5 ? -1 : 1),
      crossed: false
    };
    this.previousCentre = centre;
    this.rows.push(row);
  }

  wakePoints() {
    const rows = this.rows.slice().reverse();
    const lead = rows[0];
    const headY = lead ? Math.min(0.16, lead.y - 0.14) : 0.12;
    return [
      { y: headY, centre: lead?.centre ?? this.lastCrossedCentre },
      ...rows,
      { y: 1.24, centre: rows.at(-1)?.centre ?? this.lastCrossedCentre }
    ];
  }

  get inWake() {
    return this.status === "sailing" &&
      Math.abs(this.x - wakeCentre(this.wakePoints(), BOAT_Y)) <= WAKE_WIDTH / 2;
  }

  tick(dt, position, cop = 2 * position - 1) {
    if (this.status === "ended") return;
    const step = Math.min(dt, VOYAGE_SECONDS - this.elapsed);
    this.x = clamp(position, 0, 1);
    this.elapsed += step;
    if (this.status === "docking") this.tickDock(step, cop);
    else this.tickIce(step);
    if (this.elapsed >= VOYAGE_SECONDS && this.status !== "ended") this.finish("time_limit");
  }

  tickIce(dt) {
    if (this.inWake) this.wakeTime += dt;
    this.nextSpawn -= dt;
    if (this.nextSpawn <= 0) {
      this.spawnRow();
      this.nextSpawn += difficulty(this.level).interval;
    }

    for (const row of this.rows) {
      const oldY = row.y;
      row.y += ROW_SPEED * dt;
      if (row.crossed) continue;

      if (row.velocity !== 0) {
        const half = row.width / 2;
        row.centre += row.velocity * dt;
        if (row.centre < half || row.centre > 1 - half) {
          row.centre = clamp(row.centre, half, 1 - half);
          row.velocity *= -1;
        }
      }

      if (oldY <= BOAT_Y && row.y >= BOAT_Y) {
        this.crossRow(row);
        if (this.status !== "sailing") break;
        this.nextSpawn = Math.min(this.nextSpawn, difficulty(this.level).interval);
      }
    }
    this.rows = this.rows.filter(row => row.y < ROW_CLEAR_Y);
  }

  crossRow(row) {
    row.crossed = true;
    this.lastCrossedCentre = row.centre;
    const pass = fitsChannel(this.x, row.centre, row.width);
    const inWake = Math.abs(this.x - row.centre) <= WAKE_WIDTH / 2;
    const side = pass ? null : this.x < row.centre ? "left" : "right";
    this.events.push({
      t_ms: Math.round(this.elapsed * 1000),
      level: this.level,
      channel_centre: row.centre,
      channel_width: row.width,
      boat_x: this.x,
      error: Math.abs(this.x - row.centre),
      result: pass ? "pass" : "bump",
      side,
      in_wake: inWake
    });
    if (pass) {
      this.passes++;
      this.distance += inWake ? 2 : 1;
      this.level++;
      this.maxLevel = Math.max(this.maxLevel, this.level);
      this.streak = 0;
      this.onEvent(inWake ? "double" : "pass");
    } else {
      this.cargo--;
      this.streak++;
      this.bump = { ageAt: this.elapsed, x: this.x, side };
      this.onEvent("bump");
      if (this.streak === 3) {
        this.level = Math.max(0, this.level - 3);
        this.cargo++;
        this.streak = 0;
        this.onEvent("rescue");
      }
    }
    if (this.cargo <= 0) this.finish("cargo_lost");
    else if (this.events.length % 10 === 0) this.startDock();
  }

  startDock() {
    const x = this.x < 0.5 ? 0.7 : 0.3;
    this.status = "docking";
    this.dock = { x, openedAt: this.elapsed, hold: 0, count: 0, mean: 0, deviation: 0, longest: 0, longestDeviation: 0 };
    this.onEvent("dock");
  }

  tickDock(dt, cop) {
    const dock = this.dock;
    if (Math.abs(this.x - dock.x) > DOCK_RADIUS - BOAT_WIDTH / 2 + Number.EPSILON) {
      this.resetDockHold();
      return;
    }

    dock.hold += dt;
    dock.count++;
    const offset = cop - dock.mean;
    dock.mean += offset / dock.count;
    dock.deviation += offset * (cop - dock.mean);
    if (dock.hold > dock.longest) {
      dock.longest = dock.hold;
      dock.longestDeviation = Math.sqrt(Math.max(0, dock.deviation / dock.count));
    }
    if (dock.hold >= DOCK_SECONDS) {
      this.recordDock(true);
      this.dock = null;
      this.status = "sailing";
      this.resetApproach();
      this.onEvent("docked");
    }
  }

  resetDockHold() {
    if (this.dock) Object.assign(this.dock, { hold: 0, count: 0, mean: 0, deviation: 0 });
  }

  recordDock(completed) {
    const dock = this.dock;
    this.docks.push({
      t_ms: Math.round(dock.openedAt * 1000),
      hold_ms: Math.round(Math.min(dock.longest, DOCK_SECONDS) * 1000),
      wobble: dock.longest > 0 ? dock.longestDeviation : null,
      completed
    });
  }

  finish(reason) {
    if (this.status === "ended") return;
    if (this.dock) this.recordDock(false);
    this.endReason = reason;
    this.status = "ended";
  }

  log() {
    const passes = this.events.filter(event => event.result === "pass");
    return {
      player_id: this.player,
      game: "slipstream_1d",
      input_mode: this.mode,
      started_at: this.startedAt,
      calibration: this.calibration,
      events: this.events,
      docks: this.docks,
      summary: {
        distance: this.distance,
        rows_passed: this.passes,
        max_level: this.maxLevel,
        narrowest_channel_passed: passes.length ? Math.min(...passes.map(event => event.channel_width)) : null,
        bumps_left: this.events.filter(event => event.side === "left").length,
        bumps_right: this.events.filter(event => event.side === "right").length,
        mean_error: this.events.length ? this.events.reduce((sum, event) => sum + event.error, 0) / this.events.length : null,
        wake_percent: this.elapsed ? 100 * this.wakeTime / this.elapsed : 0,
        duration_ms: Math.round(this.elapsed * 1000),
        cargo_remaining: this.cargo,
        end_reason: this.endReason
      }
    };
  }
}

export function wakeCentre(points, y) {
  const last = points.at(-1);
  if (y >= last.y) return last.centre;
  if (y <= points[0].y) return points[0].centre;
  const index = points.findIndex(point => point.y >= y);
  const a = points[index - 1];
  const b = points[index];
  const fraction = clamp((y - a.y) / (b.y - a.y), 0, 1);
  const curve = fraction * fraction * (3 - 2 * fraction);
  return a.centre + (b.centre - a.centre) * curve;
}

const CSV_COLUMNS = [
  "record_type", "player_id", "game", "input_mode", "started_at",
  "neutral_x", "neutral_y", "reach_left", "reach_right", "baseline_load", "orientation",
  "t_ms", "level", "channel_centre", "channel_width", "boat_x", "error", "result", "side", "in_wake",
  "hold_ms", "wobble", "completed", "distance", "rows_passed", "max_level", "narrowest_channel_passed",
  "bumps_left", "bumps_right", "mean_error", "wake_percent", "duration_ms", "cargo_remaining", "end_reason"
];

export function logAsCsv(log) {
  const common = { player_id: log.player_id, game: log.game, input_mode: log.input_mode, started_at: log.started_at };
  const rows = [
    { record_type: "session", ...common, ...log.calibration, ...log.summary },
    ...log.events.map(event => ({ record_type: "row", ...common, ...event })),
    ...log.docks.map(dock => ({ record_type: "dock", ...common, ...dock }))
  ];
  const quote = value => {
    if (value == null) return "";
    if (typeof value !== "string") return String(value);
    const safeValue = /^[=+\-@\t\r\n]/.test(value) ? "'" + value : value;
    return '"' + safeValue.replaceAll('"', '""') + '"';
  };
  return [CSV_COLUMNS.join(","), ...rows.map(row => CSV_COLUMNS.map(column => quote(row[column])).join(","))].join("\r\n");
}

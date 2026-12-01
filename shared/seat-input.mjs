const CHANNEL_PAIRS = [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]];
const CHANNEL_LAYOUTS = CHANNEL_PAIRS.flatMap(right =>
  CHANNEL_PAIRS.filter(front => front.filter(channel => right.includes(channel)).length === 1)
    .map(front => ({ right, front })));

const sum = values => values.reduce((total, value) => total + value, 0);

export class SeatSignal {
  latest = null;
  filtered = null;
  time = null;

  constructor({ freshMs = 220, filterMs = 32, maxFilterStep = freshMs } = {}) {
    this.freshMs = freshMs;
    this.filterMs = filterMs;
    this.maxFilterStep = maxFilterStep;
  }

  reset() {
    this.latest = null;
    this.filtered = null;
    this.time = null;
  }

  ingest({ time, channels }, receivedAt = performance.now()) {
    const step = (time - this.time) >>> 0;
    const fresh = this.latest && receivedAt - this.latest.receivedAt <= this.freshMs && step <= this.maxFilterStep;
    const alpha = fresh ? 1 - Math.exp(-Math.max(1, step) / this.filterMs) : 1;
    this.filtered = fresh
      ? channels.map((value, index) => this.filtered[index] + (value - this.filtered[index]) * alpha)
      : channels;
    this.time = time;
    const load = sum(this.filtered);
    const shares = this.filtered.map(value => load ? value / load : 0);
    this.latest = { channels, receivedAt, load, rawLoad: sum(channels), shares };
    return this.latest;
  }

  fresh(now = performance.now()) {
    return this.latest && now - this.latest.receivedAt <= this.freshMs ? this.latest : null;
  }
}

function pressureDistance(first, second) {
  return Math.hypot(...first.map((value, index) => value - second[index]));
}

function averagePressure(samples) {
  const count = samples.length;
  const shares = [0, 1, 2, 3].map(index => sum(samples.map(sample => sample.shares[index])) / count);
  const spread = Math.sqrt(sum(samples.map(sample => pressureDistance(sample.shares, shares) ** 2)) / count);
  return { shares, spread, load: sum(samples.map(sample => sample.load)) / count };
}

const axisPressure = (shares, positive) => 2 * (shares[positive[0]] + shares[positive[1]]) - sum(shares);

export function mappedPressure(shares, { front_left, front_right, back_right }) {
  return {
    x: axisPressure(shares, [front_right - 1, back_right - 1]),
    y: axisPressure(shares, [front_left - 1, front_right - 1]),
  };
}

const DIRECTIONS = [
  ["left", "right", -1], ["right", "right", 1],
  ["back", "front", -1], ["forward", "front", 1],
];

function seatLayouts({ neutral, ...poses }, minimumReach) {
  return CHANNEL_LAYOUTS.flatMap(layout => {
    const origin = {
      right: axisPressure(neutral.shares, layout.right),
      front: axisPressure(neutral.shares, layout.front),
    };
    const reaches = {};
    for (const [direction, axis, sign] of DIRECTIONS) {
      if (!poses[direction]) continue;
      const reach = sign * (axisPressure(poses[direction].shares, layout[axis]) - origin[axis]);
      if (reach < minimumReach) return [];
      reaches["reach_" + direction] = reach;
    }
    return [{ layout, reaches, score: sum(Object.values(reaches)) }];
  });
}

function inferSeatLayout(poses, minimumReach) {
  const candidates = seatLayouts(poses, minimumReach).sort((first, second) => second.score - first.score);
  const [best, second] = candidates;
  // A near tie leaves at least one physical channel assignment unresolved.
  if (!best || (second && best.score - second.score < Math.max(minimumReach / 2, best.score * .03))) return null;
  const { front, right } = best.layout;
  const front_right = front.find(channel => right.includes(channel)) + 1;
  const front_left = front.find(channel => !right.includes(channel)) + 1;
  const back_right = right.find(channel => !front.includes(channel)) + 1;
  const back_left = [1, 2, 3, 4].find(channel => ![front_left, front_right, back_right].includes(channel));
  const seat_channels = { front_left, front_right, back_left, back_right };
  const { x, y } = mappedPressure(poses.neutral.shares, seat_channels);
  return {
    seat_channels, neutral_x: x, neutral_y: y, baseline_load: poses.neutral.load,
    ...best.reaches,
  };
}

const MIN_LOAD = 30;
const MIN_REACH = .014;
const MAX_SAMPLE_GAP = 220;
const STABILITY_RADIUS = .028;
export const SEATED_FRACTION = .5;
export const SEAT_POSES = [
  { title: "Sit upright", direction: "neutral", duration: 3000 },
  { title: "Lean forward", direction: "forward", duration: 2000 },
  { title: "Lean back", direction: "back", duration: 2000 },
  { title: "Lean left", direction: "left", duration: 2000 },
  { title: "Lean right", direction: "right", duration: 2000 },
];

export const poseInstruction = pose => pose.direction === "neutral"
  ? "Sit still with your normal weight on the seat."
  : "Shift " + pose.direction + " within your comfortable range and hold still.";

export function seatSignalLabel({ channels }) {
  const readings = channels.map((value, index) => "CH" + (index + 1) + " " + value);
  const saturated = channels.flatMap((value, index) => value === 4095 ? ["CH" + (index + 1)] : []);
  return readings.join(" · ") + (saturated.length ? " · " + saturated.join(", ") + " at the sensor limit." : "");
}

export function seatLayoutLabel({ front_left, front_right, back_left, back_right }) {
  return "Front left CH" + front_left + " · Front right CH" + front_right +
    " · Back left CH" + back_left + " · Back right CH" + back_right;
}

export class SeatCalibration {
  index = 0;
  poses = {};
  warning = "";
  capturing = false;

  constructor() {
    this.resetCapture();
  }

  get pose() {
    return SEAT_POSES[this.index];
  }

  resetCapture() {
    this.samples = [];
    this.lastAt = null;
    this.progress = 0;
  }

  begin() {
    this.resetCapture();
    this.warning = "";
    this.capturing = true;
  }

  cancel() {
    this.resetCapture();
    this.capturing = false;
  }

  add(sample) {
    if (!this.capturing) return null;
    const { direction, duration } = this.pose;
    const neutral = this.poses.neutral;
    const minReach = Math.max(MIN_REACH, 3 * (neutral?.spread ?? 0));
    if (sample.rawLoad < Math.max(MIN_LOAD, (neutral?.load ?? 0) * SEATED_FRACTION)) {
      this.resetCapture();
      this.warning = "Settle back onto the seat to start the hold.";
      return null;
    }
    if (neutral && !seatLayouts({ ...this.poses, [direction]: sample }, minReach).length) {
      this.resetCapture();
      this.warning = poseInstruction(this.pose);
      return null;
    }

    this.warning = "";
    const first = this.samples[0];
    if (first && (sample.receivedAt - this.lastAt > MAX_SAMPLE_GAP ||
      2 * pressureDistance(sample.shares, first.shares) > STABILITY_RADIUS)) {
      this.resetCapture();
    }
    this.samples.push(sample);
    this.lastAt = sample.receivedAt;
    this.progress = Math.min(1, (this.lastAt - this.samples[0].receivedAt) / duration);
    if (this.progress < 1 || this.samples.length < 5) return null;

    this.poses[direction] = averagePressure(this.samples);
    this.index++;
    this.cancel();
    if (this.index < SEAT_POSES.length) return null;

    const orientation = inferSeatLayout(this.poses, minReach);
    if (orientation) return orientation;

    this.index = 0;
    this.poses = {};
    this.warning = "The holds didn’t distinguish all four channels. Try again with a clear shift in each direction.";
    return null;
  }
}

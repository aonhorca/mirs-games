import { withinRange } from "./game.mjs";

const FRESH_MS = 220;
const FILTER_MS = 32;
const MIN_LOAD = 30;
const MIN_REACH = .014;
const STABILITY_RADIUS = .028;
export const SEATED_FRACTION = .5;
export const POSES = [
  { title: "Sit upright", direction: "neutral", axis: "x", sign: 0, duration: 3000 },
  { title: "Lean forward", direction: "forward", axis: "y", sign: 1, duration: 2000 },
  { title: "Lean back", direction: "back", axis: "y", sign: -1, duration: 2000 },
  { title: "Lean left", direction: "left", axis: "x", sign: -1, duration: 2000 },
  { title: "Lean right", direction: "right", axis: "x", sign: 1, duration: 2000 },
];

export function parseSample(line) {
  const fields = line.trim().split(",").map(field => field.trim());
  if (fields[0] === "seat") fields.shift();
  if (fields.length !== 5 || fields.some(field => !/^\d+$/.test(field))) return null;
  const [time, ...quadrants] = fields.map(Number);
  if (time > 0xffffffff || quadrants.some(value => value > 4095)) return null;
  return { time, quadrants };
}

function pressure([fl, fr, bl, br]) {
  const load = fl + fr + bl + br;
  return { x: load ? (fr + br - fl - bl) / load : 0, y: load ? (fl + fr - bl - br) / load : 0, load };
}

export class SeatSignal {
  latest = null;
  channels = null;

  reset() {
    this.latest = null;
    this.channels = null;
  }

  ingest(frame, receivedAt = performance.now()) {
    const step = this.channels ? (frame.time - this.channels.time) >>> 0 : 0;
    const stale = !this.channels || receivedAt - this.latest.receivedAt > FRESH_MS || step > FRESH_MS;
    const alpha = stale ? 1 : 1 - Math.exp(-Math.max(1, step) / FILTER_MS);
    const quadrants = frame.quadrants.map((value, index) =>
      stale ? value : this.channels.quadrants[index] + (value - this.channels.quadrants[index]) * alpha);
    const raw = pressure(frame.quadrants);
    this.channels = { time: frame.time, quadrants };
    this.latest = { ...pressure(quadrants), rawLoad: raw.load, receivedAt, quadrants };
    return this.latest;
  }

  fresh(now = performance.now()) {
    return this.latest && now - this.latest.receivedAt <= FRESH_MS ? this.latest : null;
  }
}

export class Calibration {
  index = 0;
  neutral = null;
  result = null;

  constructor() {
    this.resetCapture();
  }

  get pose() {
    return POSES[this.index];
  }

  resetCapture() {
    this.first = null;
    this.lastAt = null;
    this.count = 0;
    this.sum = { x: 0, y: 0, load: 0 };
    this.progress = 0;
  }

  add(sample) {
    const { pose, neutral } = this;
    const valid = sample.rawLoad >= Math.max(MIN_LOAD, (neutral?.load ?? 0) * SEATED_FRACTION)
      && (!neutral || (sample[pose.axis] - neutral[pose.axis]) * pose.sign >= MIN_REACH);
    if (!valid) {
      this.resetCapture();
      return;
    }
    if (this.first && (sample.receivedAt - this.lastAt > FRESH_MS
      || Math.hypot(sample.x - this.first.x, sample.y - this.first.y) > STABILITY_RADIUS)) {
      this.resetCapture();
    }
    this.first ??= sample;
    this.lastAt = sample.receivedAt;
    this.count++;
    for (const key of Object.keys(this.sum)) this.sum[key] += sample[key];
    this.progress = Math.min(1, (this.lastAt - this.first.receivedAt) / pose.duration);
    if (this.progress < 1 || this.count < 5) return;
    const point = Object.fromEntries(Object.entries(this.sum).map(([key, sum]) => [key, sum / this.count]));
    if (neutral) {
      this.result["reach_" + pose.direction] = (point[pose.axis] - neutral[pose.axis]) * pose.sign;
    } else {
      this.neutral = point;
      this.result = { neutral_x: point.x, neutral_y: point.y, baseline_load: point.load };
    }
    this.index++;
    this.resetCapture();
    return this.index === POSES.length ? this.result : null;
  }
}

export function seated(sample, calibration) {
  return Boolean(sample && sample.rawLoad >= calibration.baseline_load * SEATED_FRACTION);
}

export function lean(sample, calibration) {
  const x = sample.x - calibration.neutral_x;
  const y = sample.y - calibration.neutral_y;
  return withinRange(
    x / (x < 0 ? calibration.reach_left : calibration.reach_right),
    y / (y < 0 ? calibration.reach_back : calibration.reach_forward),
  );
}

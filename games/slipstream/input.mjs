import { clamp } from "./game.mjs";

const FILTER_MS = 42;
const SIGNAL_TIMEOUT_MS = 450;
const MIN_LOAD = 30;
const MIN_SENSOR_LOAD = 15;
const SEATED_LOAD_FRACTION = 0.05;
const MIN_REACH = 0.018;
const CENTRE_STEERING_GAIN = 0.75;
const STEERING_DEADBAND = 0.006;
const FAST_STEERING_DISTANCE = 0.14;
const FINE_STEERING_SECONDS = 0.10;
const FAST_STEERING_SECONDS = 0.03;

export function parseSample(line) {
  const values = line.trim().split(",").map(value => value.trim());
  if (![2, 3, 5].includes(values.length) || values.some(value => !/^\d+$/.test(value))) return null;
  const numbers = values.map(Number);
  const time = values.length === 2 ? null : numbers.shift();
  const [fl, fr, bl = 0, br = 0] = numbers;
  if (time !== null && (!Number.isSafeInteger(time) || time > 0xffffffff)) return null;
  if ([fl, fr, bl, br].some(value => value > 4095)) return null;
  return { time, left: fl + bl, right: fr + br };
}

export class SeatSignal {
  reset() {
    this.latest = null;
    this.channels = null;
  }

  ingest(sample, receivedAt = performance.now()) {
    const previous = this.channels;
    const receiveStep = previous ? receivedAt - previous.receivedAt : 0;
    const step = previous && previous.time !== null && sample.time !== null
      ? sample.time - previous.time
      : receiveStep;
    const alpha = step >= 0 && step <= 250 && receiveStep <= SIGNAL_TIMEOUT_MS
      ? 1 - Math.exp(-Math.max(step, .5) / FILTER_MS)
      : 1;
    const left = previous ? previous.left + (sample.left - previous.left) * alpha : sample.left;
    const right = previous ? previous.right + (sample.right - previous.right) * alpha : sample.right;
    this.channels = { left, right, time: sample.time, receivedAt };
    const load = left + right;
    this.latest = {
      receivedAt, left, right, load,
      rawLeft: sample.left,
      rawRight: sample.right,
      rawLoad: sample.left + sample.right,
      cop: load > 0 ? (right - left) / load : 0
    };
    return this.latest;
  }

  fresh(now = performance.now()) {
    return this.latest && now - this.latest.receivedAt <= SIGNAL_TIMEOUT_MS ? this.latest : null;
  }
}

export function seated(sample, calibration) {
  if (!sample) return false;
  const neutralHalf = calibration.baseline_load / 2;
  const leftThreshold = Math.max(MIN_SENSOR_LOAD, neutralHalf * (1 - calibration.neutral_x) * SEATED_LOAD_FRACTION);
  const rightThreshold = Math.max(MIN_SENSOR_LOAD, neutralHalf * (1 + calibration.neutral_x) * SEATED_LOAD_FRACTION);
  return sample.rawLeft >= leftThreshold || sample.rawRight >= rightThreshold;
}

export function makeCalibration(neutral, left, right) {
  const a = left.cop - neutral.cop;
  const b = right.cop - neutral.cop;
  if (Math.abs(a) < MIN_REACH || Math.abs(b) < MIN_REACH || Math.sign(a) === Math.sign(b)) return null;
  return {
    neutral_x: neutral.cop, neutral_y: null,
    reach_left: Math.abs(a), reach_right: Math.abs(b),
    baseline_load: neutral.load, orientation: Math.sign(b)
  };
}

export function seatLean(sample, calibration) {
  const offset = (sample.cop - calibration.neutral_x) * calibration.orientation;
  const reach = offset < 0 ? calibration.reach_left : calibration.reach_right;
  return clamp(offset / reach, -1, 1);
}

export function seatPosition(sample, calibration) {
  const lean = seatLean(sample, calibration);
  const gain = CENTRE_STEERING_GAIN + (1 - CENTRE_STEERING_GAIN) * Math.abs(lean);
  return (lean * gain + 1) / 2;
}

export function smoothSeatPosition(current, target, dt) {
  const goal = Math.abs(target - .5) <= STEERING_DEADBAND ? .5 : target;
  const difference = goal - current;
  const distance = Math.abs(difference);
  if (distance <= STEERING_DEADBAND) {
    return goal === 0 || goal === .5 || goal === 1 ? goal : current;
  }
  const amount = Math.min(distance / FAST_STEERING_DISTANCE, 1);
  const responseTime = FINE_STEERING_SECONDS + (FAST_STEERING_SECONDS - FINE_STEERING_SECONDS) * amount;
  return current + difference * (1 - Math.exp(-dt / responseTime));
}

export class PoseCapture {
  constructor(duration) {
    this.duration = duration;
    this.reset();
  }

  reset() {
    this.firstAt = null;
    this.lastAt = null;
    this.progress = 0;
    this.samples = [];
  }

  add(sample) {
    if (sample.load < MIN_LOAD || sample.rawLoad < MIN_LOAD) {
      this.reset();
      return null;
    }
    if (this.lastAt !== null && sample.receivedAt - this.lastAt > 250) this.reset();
    this.firstAt ??= sample.receivedAt;
    this.lastAt = sample.receivedAt;
    const elapsed = this.lastAt - this.firstAt;
    this.progress = clamp(elapsed / this.duration, 0, 1);
    if (elapsed >= 200) this.samples.push(sample);
    if (this.progress < 1 || this.samples.length < 5) return null;
    return {
      cop: this.samples.reduce((sum, point) => sum + point.cop, 0) / this.samples.length,
      load: this.samples.reduce((sum, point) => sum + point.load, 0) / this.samples.length
    };
  }
}

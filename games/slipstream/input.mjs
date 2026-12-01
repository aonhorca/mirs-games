import { clamp } from "./game.mjs";

const FILTER_MS = 42;
const SIGNAL_TIMEOUT_MS = 450;
const MIN_LOAD = 30;
const MIN_SENSOR_LOAD = 15;
const SEATED_LOAD_FRACTION = 0.05;
const MIN_REACH = 0.008;
const CENTRE_STEERING_GAIN = 0.75;
const STEERING_DEADBAND = 0.006;
const FAST_STEERING_DISTANCE = 0.14;
const FINE_STEERING_SECONDS = 0.10;
const FAST_STEERING_SECONDS = 0.03;

export class SeatSignal {
  reset() {
    this.latest = null;
    this.channels = null;
  }

  ingest({ time, quadrants }, receivedAt = performance.now()) {
    const [fl, fr, bl, br] = quadrants;
    const rawLeft = fl + bl;
    const rawRight = fr + br;
    const previous = this.channels;
    const receiveStep = previous ? receivedAt - previous.receivedAt : 0;
    const step = previous ? (time - previous.time) >>> 0 : 0;
    const alpha = step <= 250 && receiveStep <= SIGNAL_TIMEOUT_MS
      ? 1 - Math.exp(-Math.max(step, .5) / FILTER_MS)
      : 1;
    const left = previous ? previous.left + (rawLeft - previous.left) * alpha : rawLeft;
    const right = previous ? previous.right + (rawRight - previous.right) * alpha : rawRight;
    this.channels = { left, right, time, receivedAt };
    const load = left + right;
    this.latest = {
      receivedAt, left, right, load, quadrants, rawLeft, rawRight,
      rawLoad: rawLeft + rawRight,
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

const minimumReach = neutral => Math.max(MIN_REACH, 3 * (neutral.spread ?? 0));

export function makeCalibration(neutral, left, right) {
  const a = left.cop - neutral.cop;
  const b = right.cop - neutral.cop;
  if (Math.min(Math.abs(a), Math.abs(b)) < minimumReach(neutral) || Math.sign(a) === Math.sign(b)) return null;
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
  constructor(duration, neutral, otherSide) {
    this.duration = duration;
    this.neutral = neutral;
    this.otherSide = otherSide;
    this.reset();
  }

  reset() {
    this.firstAt = null;
    this.lastAt = null;
    this.progress = 0;
    this.direction = 0;
    this.message = "";
    this.samples = [];
  }

  add(sample) {
    const offset = this.neutral ? sample.cop - this.neutral.cop : 0;
    const direction = Math.sign(offset);
    const expected = this.otherSide ? -Math.sign(this.otherSide.cop - this.neutral.cop) : this.direction;
    let message = "";
    if (sample.load < MIN_LOAD || sample.rawLoad < MIN_LOAD) {
      message = "Sit on the seat so the sensors can register your weight.";
    } else if (this.neutral && Math.abs(offset) < minimumReach(this.neutral)) {
      message = "Shift a little further to this side until the hold timer starts.";
    } else if (expected && direction !== expected) {
      message = this.otherSide ? "Shift to the other side of your upright position." : "Keep your weight on the same side for the hold.";
    }
    if (message) {
      this.reset();
      this.message = message;
      return null;
    }
    if (this.lastAt !== null && sample.receivedAt - this.lastAt > 250) this.reset();
    this.message = "";
    this.direction = direction;
    this.firstAt ??= sample.receivedAt;
    this.lastAt = sample.receivedAt;
    const elapsed = this.lastAt - this.firstAt;
    this.progress = clamp(elapsed / this.duration, 0, 1);
    if (elapsed >= 200) this.samples.push(sample);
    if (this.progress < 1 || this.samples.length < 5) return null;
    const count = this.samples.length;
    const cop = this.samples.reduce((sum, point) => sum + point.cop, 0) / count;
    return {
      cop,
      spread: Math.sqrt(this.samples.reduce((sum, point) => sum + (point.cop - cop) ** 2, 0) / count),
      load: this.samples.reduce((sum, point) => sum + point.load, 0) / count,
    };
  }
}

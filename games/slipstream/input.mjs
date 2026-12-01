import { mappedPressure } from "../../shared/seat-input.mjs";
import { clamp } from "./game.mjs";

const MIN_SENSOR_LOAD = 15;
const SEATED_LOAD_FRACTION = 0.05;
const CENTRE_STEERING_GAIN = 0.75;
const STEERING_DEADBAND = 0.006;
const FAST_STEERING_DISTANCE = 0.14;
const FINE_STEERING_SECONDS = 0.10;
const FAST_STEERING_SECONDS = 0.03;

export function seated(sample, calibration) {
  if (!sample) return false;
  const { front_left, front_right, back_left, back_right } = calibration.seat_channels;
  const loadLeft = sample.channels[front_left - 1] + sample.channels[back_left - 1];
  const loadRight = sample.channels[front_right - 1] + sample.channels[back_right - 1];
  const neutralHalf = calibration.baseline_load / 2;
  const leftThreshold = Math.max(MIN_SENSOR_LOAD, neutralHalf * (1 - calibration.neutral_x) * SEATED_LOAD_FRACTION);
  const rightThreshold = Math.max(MIN_SENSOR_LOAD, neutralHalf * (1 + calibration.neutral_x) * SEATED_LOAD_FRACTION);
  return loadLeft >= leftThreshold || loadRight >= rightThreshold;
}

export function seatPressure(sample, calibration) {
  return mappedPressure(sample.shares, calibration.seat_channels).x;
}

export function seatLean(sample, calibration) {
  const offset = seatPressure(sample, calibration) - calibration.neutral_x;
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

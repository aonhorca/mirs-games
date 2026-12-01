import { mappedPressure, SEATED_FRACTION } from "../../shared/seat-input.mjs";
import { withinRange } from "./game.mjs";

export function seated(sample, calibration) {
  return Boolean(sample && sample.rawLoad >= calibration.baseline_load * SEATED_FRACTION);
}

export function lean(sample, calibration) {
  const point = mappedPressure(sample.shares, calibration.seat_channels);
  const x = point.x - calibration.neutral_x;
  const y = point.y - calibration.neutral_y;
  return withinRange(
    x / (x < 0 ? calibration.reach_left : calibration.reach_right),
    y / (y < 0 ? calibration.reach_back : calibration.reach_forward),
  );
}

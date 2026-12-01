import { clamp, withinRange } from "../beacon/game.mjs";
import { lean, parseSample, SeatSignal, seated } from "../beacon/seat.mjs";
import { FeatherPort } from "../../shared/feather-port.mjs";

export const DROPOUT_MS = 500;
export const GRIP_FILTER_MS = 32;
const NUS_SERVICE = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
const NUS_TX = "6e400003-b5a3-f393-e0a9-e50e24dcca9e";

export function parseModuleSample(line, role, legacySeat = false) {
  const comma = line.indexOf(",");
  if (comma !== -1 && line.slice(0, comma).trim() === role) {
    const payload = line.slice(comma + 1).trimStart();
    return /^\d/.test(payload) ? parseSample(payload) : null;
  }
  return legacySeat && role === "seat" ? parseSample(line) : null;
}

class GripSignal {
  latest = null;

  reset() { this.latest = null; }

  ingest(frame, receivedAt) {
    const raw = frame.quadrants.reduce((sum, reading) => sum + reading, 0);
    const step = this.latest ? (frame.time - this.latest.time) >>> 0 : 0;
    const fresh = this.latest && receivedAt - this.latest.receivedAt <= DROPOUT_MS && step <= DROPOUT_MS;
    const sum = fresh ? raw + (this.latest.sum - raw) * Math.exp(-Math.max(1, step) / GRIP_FILTER_MS) : raw;
    this.latest = { sum, receivedAt, time: frame.time };
    return this.latest;
  }
}

class BluetoothFeather {
  device = null;
  characteristic = null;
  buffer = "";

  async connect(role, onSample, onClose) {
    if (!navigator.bluetooth) throw new Error("Open this page in desktop Chrome to use Bluetooth.");
    const name = role === "seat" ? "Waypoint Seat" : "Waypoint Grip";
    this.device = await navigator.bluetooth.requestDevice({
      filters: [{ name, services: [NUS_SERVICE] }],
    });
    this.decoder = new TextDecoder();
    this.onDisconnect = () => {
      this.clear();
      onClose();
    };
    this.onValue = ({ target }) => {
      this.buffer += this.decoder.decode(target.value, { stream: true });
      const lines = this.buffer.split("\n");
      this.buffer = lines.pop();
      if (this.buffer.length > 256) this.buffer = "";
      for (const line of lines) {
        const sample = line.length <= 256 && parseModuleSample(line, role);
        if (sample) onSample(sample);
      }
    };
    try {
      this.device.addEventListener("gattserverdisconnected", this.onDisconnect);
      const server = await this.device.gatt.connect();
      const service = await server.getPrimaryService(NUS_SERVICE);
      this.characteristic = await service.getCharacteristic(NUS_TX);
      this.characteristic.addEventListener("characteristicvaluechanged", this.onValue);
      await this.characteristic.startNotifications();
    } catch (error) {
      this.disconnect();
      throw error;
    }
  }

  clear() {
    this.device?.removeEventListener("gattserverdisconnected", this.onDisconnect);
    this.characteristic?.removeEventListener("characteristicvaluechanged", this.onValue);
    this.device = null;
    this.characteristic = null;
    this.buffer = "";
  }

  disconnect() {
    const gatt = this.device?.gatt;
    this.clear();
    if (gatt?.connected) gatt.disconnect();
  }
}

export class ModuleInput {
  constructor(role) {
    this.role = role;
    this.signal = role === "seat" ? new SeatSignal() : new GripSignal();
    this.samples = [];
    this.continuousSince = null;
    this.connection = null;
    this.source = "keyboard";
    this.busy = false;
  }

  get latest() { return this.signal.latest; }

  clear() {
    this.signal.reset();
    this.samples.length = 0;
    this.continuousSince = null;
  }

  async disconnect() {
    const connection = this.connection;
    this.connection = null;
    this.clear();
    if (connection) await connection.disconnect();
  }

  async connect() {
    this.busy = true;
    const onSample = frame => {
      const now = performance.now();
      if (this.latest && now - this.latest.receivedAt >= DROPOUT_MS) this.clear();
      this.continuousSince ??= now;
      this.samples.push(this.signal.ingest(frame, now));
      while (this.samples.length > 1 && this.samples[1].receivedAt < now - DROPOUT_MS) {
        this.samples.shift();
      }
    };
    const onClose = () => {
      this.connection = null;
      this.clear();
    };
    const connection = this.source === "usb"
      ? new FeatherPort(line => parseModuleSample(line, this.role, true))
      : new BluetoothFeather();
    this.connection = connection;
    try {
      if (this.source === "usb") await connection.connect(onSample, onClose);
      else await connection.connect(this.role, onSample, onClose);
    } catch (error) {
      onClose();
      throw error;
    } finally {
      this.busy = false;
    }
  }

  fresh(now) { return this.latest && now - this.latest.receivedAt <= DROPOUT_MS; }

  at(time) {
    // Use the last sample at or before the same host receive time on both streams.
    for (let index = this.samples.length - 1; index >= 0; index--) {
      if (this.samples[index].receivedAt <= time) return this.samples[index];
    }
    return null;
  }
}

export function pairedInputs(seat, grip, calibration, fallback) {
  const time = Math.min(
    seat.source === "keyboard" ? Infinity : seat.latest.receivedAt,
    grip.source === "keyboard" ? Infinity : grip.latest.receivedAt,
  );
  const seatSample = seat.at(time);
  const gripSample = grip.at(time);
  if ((seat.source !== "keyboard" && !seatSample) || (grip.source !== "keyboard" && !gripSample)) return null;
  return {
    hook: seat.source === "keyboard" ? fallback.hook : lean(seatSample, calibration.seat),
    grip: grip.source === "keyboard" ? fallback.grip : gripPercent(gripSample.sum, calibration.grip),
    time,
  };
}

export function moduleProblem(seat, grip, calibration, now) {
  if (seat.source !== "keyboard") {
    if (!seat.fresh(now)) return "Seat signal lost. Reconnect the seat Feather to continue.";
    if (calibration?.seat && !seated(seat.latest, calibration.seat)) {
      return "Seat load is low. Settle back into the seat to continue.";
    }
  }
  if (grip.source !== "keyboard" && !grip.fresh(now)) return "Grip signal lost. Reconnect the grip Feather to continue.";
  return "";
}

export function gripPercent(sum, calibration) {
  return clamp((sum - calibration.rest) / (calibration.max - calibration.rest) * 100, 0, 100);
}

const GRIP_POSES = [
  { title: "Relax your hand", copy: "Rest your hand naturally on the grip for 3 seconds.", duration: 3000, manual: true },
  { title: "Squeeze comfortably", copy: "Hold a comfortable squeeze for 3 seconds.", duration: 3000, manual: true },
  { title: "Rest your hand", copy: "Relax your grip for 5 seconds before the next squeeze.", duration: 5000 },
  { title: "Squeeze comfortably again", copy: "Hold a second comfortable squeeze for 3 seconds.", duration: 3000, manual: true },
  { title: "Find 30% grip", copy: "Keep the rope knot between 25% and 35% for 3 seconds.", duration: 3000 },
];

export class GripCalibration {
  index = 0;
  rest = null;
  maxima = [];
  result = null;
  capturing = false;
  warning = "";

  constructor({ staticCheck = true } = {}) {
    this.poseCount = staticCheck ? GRIP_POSES.length : GRIP_POSES.length - 1;
    this.resetCapture();
  }

  get pose() { return GRIP_POSES[this.index]; }

  resetCapture() {
    this.firstAt = null;
    this.lastAt = null;
    this.total = 0;
    this.count = 0;
    this.progress = 0;
  }

  begin() {
    this.resetCapture();
    this.capturing = true;
  }

  add(sample) {
    if (this.index >= this.poseCount) return this.result;
    if (this.pose.manual && !this.capturing) return;
    if (sample.receivedAt === this.lastAt) return;
    if (this.lastAt !== null && sample.receivedAt - this.lastAt > DROPOUT_MS) this.resetCapture();
    if (this.index === 4) {
      const force = gripPercent(sample.sum, this.result);
      if (force < 25 || force > 35) {
        this.resetCapture();
        return;
      }
    }
    this.firstAt ??= sample.receivedAt;
    this.lastAt = sample.receivedAt;
    this.total += sample.sum;
    this.count++;
    this.progress = Math.min(1, (this.lastAt - this.firstAt) / this.pose.duration);
    if (this.progress < 1 || this.count < 5) return;

    const mean = this.total / this.count;
    if (this.index === 0) this.rest = mean;
    if (this.index === 1 || this.index === 3) this.maxima.push(mean);
    if (this.index === 3) {
      const max = Math.max(...this.maxima);
      if (max - this.rest < 16) {
        this.warning = "The grip readings barely changed. Check the sensors and repeat calibration.";
        this.maxima = [];
        this.index = -1;
      } else {
        this.result = { rest: this.rest, max };
      }
    }
    this.index++;
    this.capturing = false;
    this.resetCapture();
    return this.index === this.poseCount ? this.result : null;
  }
}

export class KeyboardInput {
  keys = new Set();
  hook = { x: 0, y: 0 };
  grip = 0;
  pointer = null;

  clear() {
    this.keys.clear();
    this.pointer = null;
  }

  step(dt, crate) {
    const pressed = key => Number(this.keys.has(key));
    const x = pressed("ArrowRight") - pressed("ArrowLeft");
    const y = pressed("ArrowUp") - pressed("ArrowDown");
    const point = withinRange(x, y);
    const matchesTarget = crate && Math.hypot(point.x - crate.direction.x, point.y - crate.direction.y) < .01;
    const reach = matchesTarget ? crate.distance : .55;
    const target = this.pointer ?? { x: point.x * reach, y: point.y * reach };
    const alpha = 1 - Math.exp(-dt / 68);
    this.hook = {
      x: this.hook.x + (target.x - this.hook.x) * alpha,
      y: this.hook.y + (target.y - this.hook.y) * alpha,
    };
    this.grip = clamp(this.grip + (pressed("w") - pressed("s")) * dt * .045, 0, 100);
  }
}

export function parseFsrSample(line, { role = "seat", allowUntagged = true, allowRaw = allowUntagged } = {}) {
  const fields = line.trim().split(",").map(field => field.trim());
  const tagged = fields[0] === role;
  const raw = !tagged && allowRaw && fields.length === 4;
  if (tagged) fields.shift();
  else if (!raw && !allowUntagged) return null;

  if ((!raw && fields.length !== 5) || fields.some(field => !/^\d+$/.test(field))) return null;
  const quadrants = fields.map(Number);
  const time = raw ? Math.floor(performance.now()) >>> 0 : quadrants.shift();
  if (time > 0xffffffff || quadrants.some(value => value > 4095)) return null;
  return { time, quadrants };
}

const SERIAL_CONTEXT_HELP = "Open the game directly in desktop Chrome to connect the USB Feather.";

export function serialAccessProblem() {
  if (!navigator.serial || document.featurePolicy?.allowsFeature("serial") === false) return SERIAL_CONTEXT_HELP;
  return "";
}

export class FeatherPort {
  constructor(parseSample) {
    this.parseSample = parseSample;
  }

  port = null;
  reader = null;
  task = null;
  closing = false;

  async connect(onSample, onClose) {
    const problem = serialAccessProblem();
    if (problem) throw new Error(problem);
    if (this.task || this.port) return;

    let port;
    try {
      port = await navigator.serial.requestPort();
    } catch (error) {
      if (error.name === "SecurityError") throw new Error(SERIAL_CONTEXT_HELP);
      throw error;
    }
    try {
      await port.open({ baudRate: 115200, bufferSize: 4096 });
    } catch {
      throw new Error("Couldn’t open the USB port. Close the Arduino Serial Monitor or any other tab using the Feather, then reconnect.");
    }
    this.port = port;
    try {
      this.reader = port.readable.getReader();
      this.task = this.read(onSample, onClose);
    } catch (error) {
      this.port = null;
      await port.close();
      throw error;
    }
  }

  async read(onSample, onClose) {
    const reader = this.reader;
    const port = this.port;
    let buffer = "";
    const decoder = new TextDecoder();
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop();
        if (buffer.length > 256) buffer = "";
        for (const line of lines) {
          if (line.length > 256) continue;
          const sample = this.parseSample(line);
          if (sample) onSample(sample);
        }
      }
    } catch (error) {
      if (!this.closing) console.info("Feather serial stream closed.", error.message);
    } finally {
      reader.releaseLock();
      try {
        await port.close();
      } catch {
        // An unplugged port might already have closed.
      }
      const unexpected = !this.closing;
      this.port = null;
      this.reader = null;
      this.task = null;
      this.closing = false;
      if (unexpected) onClose();
    }
  }

  async disconnect() {
    if (!this.task || this.closing) return;
    this.closing = true;
    try {
      await this.reader.cancel();
    } catch {
      // A disconnected device can reject cancellation.
    }
    await this.task;
  }
}

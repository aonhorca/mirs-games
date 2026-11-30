export class FeatherPort {
  constructor(parseSample) {
    this.parseSample = parseSample;
  }

  port = null;
  reader = null;
  task = null;
  closing = false;

  async connect(onSample, onClose) {
    if (!navigator.serial) throw new Error("Open this page in desktop Chrome to use the Feather.");
    if (this.task || this.port) return;
    const port = await navigator.serial.requestPort();
    await port.open({ baudRate: 115200, bufferSize: 4096 });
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

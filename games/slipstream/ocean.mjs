import { BOAT_Y, BOAT_WIDTH, WAKE_WIDTH, DOCK_RADIUS, DOCK_SECONDS, clamp, wakeCentre } from "./game.mjs";

import { INK, FOAM, RED, TAU, randomFrom, polygon, line, iceFloe, drawShip, lighthouse } from "../../shared/sea-art.mjs";

const SEA = "#4c91ae";

function paintRow(ctx, row, width, height, at) {
  const y = height * row.y;
  const gapStart = at(row.centre - row.width / 2);
  const gapEnd = at(row.centre + row.width / 2);
  const h = clamp(height * .082, 32, 56);
  const random = randomFrom(row.id + 8044);

  for (const [start, end] of [[-18, gapStart], [gapEnd, width + 18]]) {
    const length = end - start;
    const count = Math.max(1, Math.round(length / clamp(width * .18, 59, 150)));
    let left = start;
    for (let index = 0; index < count; index++) {
      const right = index === count - 1 ? end : start + length * (index + 1) / count - (random() * 12 + 4);
      const depth = h * (.74 + random() * .29);
      iceFloe(ctx, left, y - depth / 2 + (random() - .5) * 8, right - left, depth, Math.floor(random() * 32000));
      left = right + 5;
    }
  }

  if (!row.crossed) {
    ctx.strokeStyle = "#e5f3edba";
    ctx.lineWidth = 1.3;
    ctx.setLineDash([3, 5]);
    ctx.beginPath();
    line(ctx, gapStart + 4, y, gapEnd - 4, y);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

export class Ocean {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    const random = randomFrom(517123);
    this.ripples = Array.from({ length: 147 }, () => ({
      x: random(), y: random(), length: 3 + random() * 19, pale: random() > .53
    }));

    const tile = document.createElement("canvas");
    tile.width = tile.height = 100;
    const texture = tile.getContext("2d");
    const grain = texture.createImageData(100, 100);
    for (let i = 0; i < grain.data.length; i += 4) {
      const light = random() > .53 ? 255 : 11;
      grain.data[i] = grain.data[i + 1] = grain.data[i + 2] = light;
      grain.data[i + 3] = Math.round(random() * 17);
    }
    texture.putImageData(grain, 0, 0);
    this.pattern = this.ctx.createPattern(tile, "repeat");

    this.measure();
    this.resizeObserver = new ResizeObserver(() => this.measure());
    this.resizeObserver.observe(canvas);
  }

  measure() {
    const rect = this.canvas.getBoundingClientRect();
    this.width = rect.width;
    this.height = rect.height;
    this.pixelRatio = Math.min(devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.round(this.width * this.pixelRatio));
    this.canvas.height = Math.max(1, Math.round(this.height * this.pixelRatio));
  }

  render(voyage, x = 0.5) {
    const { ctx, width, height } = this;
    if (!width || !height) return;
    const lane = width * .79;
    const at = value => width * .105 + value * lane;
    const clock = voyage?.elapsed ?? 0;
    const waterClock = voyage?.status === "docking" ? voyage.dock.openedAt : clock;
    const boatY = BOAT_Y * height;
    ctx.setTransform(this.pixelRatio, 0, 0, this.pixelRatio, 0, 0);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    ctx.fillStyle = SEA;
    ctx.fillRect(0, 0, width, height);
    this.water(ctx, width, height, waterClock);

    const bankOffset = height * .16 * waterClock;
    for (let i = -1; i <= 4; i++) {
      const cycle = height * 1.25;
      const y = ((height * i * .32 + bankOffset) % cycle + cycle) % cycle - height * .23;
      const seed = 111 + i * 721;
      iceFloe(ctx, -width * .12, y, width * (.156 + (i + 1) % 3 * .012), height * .215, seed, true);
      iceFloe(ctx, width * (.953 + (i + 1) % 2 * .018), y + height * .064, width * .14, height * .18, seed + 97, true);
    }

    if (voyage?.status === "docking") this.paintDock(ctx, voyage.dock, at, boatY, lane);
    else if (voyage) {
      const points = voyage.wakePoints();
      this.paintWake(ctx, points, at, height, lane, clock);
      for (const row of voyage.rows) paintRow(ctx, row, width, height, at);
      const leadY = Math.max(.1, points[0].y);
      const leadX = wakeCentre(points, leadY);
      drawShip(ctx, at(leadX), leadY * height, lane * .056, true);
    }

    const boost = voyage?.inWake ?? false;
    this.paintSpray(ctx, at(x), boatY, lane * BOAT_WIDTH, clock, boost);
    const bump = voyage?.bump;
    const age = bump ? clock - bump.ageAt : Infinity;
    const wobble = age < .58 ? Math.sin(age * 32) * (1 - age / .58) * .24 : 0;
    drawShip(ctx, at(x), boatY, lane * BOAT_WIDTH, false, wobble, voyage?.cargo ?? 3);
    if (age < .7) this.paintBump(ctx, at(bump.x), boatY, age, bump.side);

    ctx.fillStyle = this.pattern;
    ctx.fillRect(0, 0, width, height);
  }

  water(ctx, width, height, clock) {
    ctx.lineWidth = 1;
    for (const { x, y, length, pale } of this.ripples) {
      const left = x * width;
      const top = ((y + clock * .19) % 1) * height;
      ctx.strokeStyle = pale ? "#e8f7eb80" : "#24577276";
      ctx.beginPath();
      ctx.moveTo(left, top);
      ctx.quadraticCurveTo(left + length * .38, top - 2.7, left + length * .67, top - 1.2);
      ctx.quadraticCurveTo(left + length * .82, top, left + length, top - .3);
      ctx.stroke();
    }
  }

  paintWake(ctx, points, at, height, lane, clock) {
    const start = Math.max(0, points[0].y);
    ctx.beginPath();
    ctx.moveTo(at(wakeCentre(points, start)), start * height);
    for (let y = start + .018; y <= 1.04; y += .018) ctx.lineTo(at(wakeCentre(points, y)), y * height);
    ctx.strokeStyle = "#fffbef27";
    ctx.lineWidth = lane * WAKE_WIDTH;
    ctx.stroke();
    ctx.strokeStyle = "#f7faf06a";
    ctx.lineWidth = 1.3;
    ctx.setLineDash([6, 10]);
    ctx.lineDashOffset = -clock * 33;
    ctx.stroke();
    ctx.setLineDash([]);
    for (const side of [-1, 1]) {
      ctx.beginPath();
      for (let y = start; y <= 1.04; y += .018) {
        const flutter = Math.sin(y * 115 - clock * 4 + side) * lane * .003;
        ctx.lineTo(at(wakeCentre(points, y)) + lane * WAKE_WIDTH * .45 * side + flutter, y * height);
      }
      ctx.strokeStyle = "#eff9f1aa";
      ctx.setLineDash([5, 5, 12, 9]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  paintSpray(ctx, x, y, width, clock, boost) {
    const particleCount = boost ? 15 : 6;
    ctx.strokeStyle = boost ? "#fffaf0e6" : "#e6f8f2a1";
    ctx.lineWidth = boost ? 2 : 1.35;
    ctx.beginPath();
    for (let i = 0; i < particleCount; i++) {
      const phase = (clock * 1.7 + i / particleCount) % 1;
      const s = i % 2 ? -1 : 1;
      const px = x + (width * .44 + phase * (boost ? 28 : 17)) * s;
      const py = y + width * .47 + phase * (boost ? 53 : 36);
      line(ctx, px, py, px + 5 * s, py + 5);
    }
    ctx.stroke();
  }

  paintDock(ctx, dock, at, height, lane) {
    const x = at(dock.x);
    const radius = lane * DOCK_RADIUS;
    const side = dock.x > .5 ? 1 : -1;
    const lighthouseX = x + side * radius * 1.26;
    iceFloe(ctx, lighthouseX - radius * .4, height - radius * .7, radius * .88, radius * .8, 245, true);
    lighthouse(ctx, lighthouseX, height - radius * .23, clamp(radius / 84, .48, 1.05));
    ctx.beginPath();
    ctx.arc(x, height, radius, 0, TAU);
    ctx.fillStyle = "#e7f3e454";
    ctx.fill();
    ctx.strokeStyle = FOAM;
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 7]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(x, height, radius, -Math.PI / 2, -Math.PI / 2 + TAU * dock.hold / DOCK_SECONDS);
    ctx.strokeStyle = RED;
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.beginPath();
    line(ctx, x - 5, height, x + 5, height);
    line(ctx, x, height - 5, x, height + 5);
    ctx.strokeStyle = "#fff4dcba";
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  paintBump(ctx, x, y, age, side) {
    ctx.save();
    ctx.globalAlpha = 1 - age / .7;
    ctx.strokeStyle = FOAM;
    ctx.lineWidth = 2.5;
    const sign = side === "left" ? -1 : 1;
    const hit = x + 16 * sign;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const angle = i / 10 * TAU;
      const radius = 8 + age * 70;
      const px = hit + Math.cos(angle) * radius;
      const py = y + Math.sin(angle) * radius * .68;
      line(ctx, px, py, px + Math.cos(angle) * 6, py + Math.sin(angle) * 6);
    }
    ctx.stroke();
    ctx.translate(hit + sign * age * 38, y + age * 55);
    ctx.rotate(age * 4);
    ctx.strokeStyle = INK;
    ctx.fillStyle = "#e8d7b8";
    ctx.fillRect(-6, -6, 12, 12);
    ctx.strokeRect(-6, -6, 12, 12);
    ctx.beginPath();
    line(ctx, -5, -5, 5, 5);
    line(ctx, -5, 5, 5, -5);
    ctx.stroke();
    ctx.restore();
  }
}

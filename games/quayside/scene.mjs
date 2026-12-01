import { DIRECTIONS, withinRange } from "../beacon/game.mjs";
import { drawShip, FOAM, iceFloe, INK, line, polygon, randomFrom, RED, TAU } from "../../shared/sea-art.mjs";
import { CRATES } from "./game.mjs";

const POST = { x: .86, y: .61 };
const DEMO_HOOK = { x: -.47, y: .34 };
const CENTER = { x: 0, y: 0 };

function disk(ctx, x, y, radius, fill, stroke) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}

function outlinedLine(ctx, ax, ay, bx, by, width, color) {
  ctx.beginPath();
  line(ctx, ax, ay, bx, by);
  ctx.lineWidth = width + 4;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.stroke();
}

export class HarbourScene {
  constructor(canvas, variant = "game") {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.background = document.createElement("canvas");
    this.variant = variant;
  }

  resize() {
    const { clientWidth: width, clientHeight: height } = this.canvas;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    if (!width || !height) return false;
    if (this.width === width && this.height === height && this.ratio === ratio) return true;
    Object.assign(this, { width, height, ratio });
    this.canvas.width = this.background.width = Math.round(width * ratio);
    this.canvas.height = this.background.height = Math.round(height * ratio);
    const artHeight = this.variant === "poster" ? height : height - (width < 470 ? 115 : 144);
    this.reach = Math.min(width * .425, artHeight * (this.variant === "poster" ? .50 : .48));
    this.center = { x: width * .50, y: height * (this.variant === "poster" ? .5 : .47) };
    this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const bg = this.background.getContext("2d");
    bg.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.paintBackground(bg);
    return true;
  }

  point({ x, y }) {
    return [this.center.x + x * this.reach, this.center.y - y * this.reach];
  }

  aim(clientX, clientY) {
    const bounds = this.canvas.getBoundingClientRect();
    return withinRange((clientX - bounds.left - this.center.x) / this.reach,
      (this.center.y - (clientY - bounds.top)) / this.reach);
  }

  paintBackground(ctx) {
    const { width, height, reach, center } = this;
    const random = randomFrom(192);
    const water = ctx.createLinearGradient(0, 0, width * .8, height);
    water.addColorStop(0, "#a3c9ce");
    water.addColorStop(.45, "#679db0");
    water.addColorStop(1, "#3e768e");
    ctx.fillStyle = water;
    ctx.fillRect(0, 0, width, height);
    ctx.lineCap = "round";
    for (let index = 0; index < 92; index++) {
      const x = random() * width;
      const y = random() * height;
      const length = 3 + random() * 22;
      ctx.beginPath();
      line(ctx, x, y, x + length, y - length * .17);
      if (index % 3 === 0) line(ctx, x + 3, y + 5, x + length * .46, y + 4);
      ctx.lineWidth = 1;
      ctx.strokeStyle = index % 3 === 0 ? "#2e6b8360" : "#edf9ee73";
      ctx.stroke();
    }

    const ice = Math.max(33, reach * .36);
    for (const [x, y, scale] of [
      [-.05, .13, 1.7], [.065, .19, .55], [-.12, .76, 2.4], [.095, .88, .62],
      [.92, .06, 1.62], [.86, .15, .55], [.94, .69, 1.34], [.79, .92, .70], [.21, .06, .43],
    ]) {
      iceFloe(ctx, x * width, y * height, ice * scale, ice * scale * .46, Math.round((x + y) * 1000));
    }

    ctx.save();
    ctx.translate(center.x, center.y);
    ctx.lineWidth = 2;
    disk(ctx, 4, 9, reach * 1.065, "#214b6373");
    disk(ctx, 0, 0, reach * 1.055, "#8e715a", INK);
    disk(ctx, 0, -2, reach * 1.025, "#caad86", INK);
    disk(ctx, 0, 0, reach * .766, "#526f72", INK);
    disk(ctx, 0, 0, reach * .745, "#5790a4", INK);
    const basin = ctx.createRadialGradient(0, 0, 8, 0, 0, reach * .76);
    basin.addColorStop(0, "#47859b");
    basin.addColorStop(1, "#6eacba");
    disk(ctx, 0, 0, reach * .736, basin);

    ctx.lineWidth = 1;
    for (let index = 0; index < 80; index++) {
      const angle = index / 80 * TAU;
      const end = reach * (index % 4 === 0 ? 1.023 : 1.011);
      ctx.strokeStyle = index % 4 === 0 ? "#6d594c" : "#a68b6b";
      ctx.beginPath();
      line(ctx, Math.cos(angle) * reach * .77, Math.sin(angle) * reach * .77,
        Math.cos(angle) * end, Math.sin(angle) * end - 2);
      ctx.stroke();
    }
    ctx.strokeStyle = "#e8c9a1";
    ctx.beginPath();
    ctx.arc(0, -2, reach * .981, 0, TAU);
    ctx.stroke();

    ctx.strokeStyle = "#b7dfe2a8";
    ctx.lineWidth = 1.5;
    for (let index = 0; index < 16; index++) {
      const angle = index / 16 * TAU + .06;
      const distance = reach * (index % 2 ? .59 : .25);
      ctx.beginPath();
      ctx.arc(0, 0, distance, angle, angle + .10 + random() * .14);
      ctx.stroke();
    }
    for (const [index, direction] of DIRECTIONS.entries()) {
      ctx.save();
      ctx.rotate(index * Math.PI / 4);
      const half = reach * .145;
      const inner = reach * .312;
      const outer = reach * .78;
      const dock = [[-half, -outer], [half, -outer], [half, -inner - 5],
        [half - 5, -inner], [-half + 5, -inner], [-half, -inner - 5]];
      ctx.translate(2, 5);
      polygon(ctx, dock);
      ctx.fillStyle = "#234e626f";
      ctx.fill();
      ctx.translate(-2, -5);
      polygon(ctx, dock);
      ctx.fillStyle = index % 2 ? "#c2a47f" : "#d3b38a";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.lineWidth = 1;
      ctx.strokeStyle = "#9a7e63";
      ctx.beginPath();
      for (let step = .355; step < .76; step += .045) {
        line(ctx, -half + 1.5, -reach * step, half - 1.5, -reach * step);
      }
      ctx.stroke();
      for (const x of [-half + 5, half - 5]) {
        disk(ctx, x, -inner - 5, 2.4, "#536064");
        disk(ctx, x, -outer + 11, 2.4, "#536064");
      }
      ctx.restore();
      const x = direction.x * reach * .933;
      const y = -direction.y * reach * .933;
      ctx.fillStyle = "#594b41";
      ctx.font = `800 ${Math.max(8, reach * .05)}px system-ui`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      if (direction.name === "N") {
        polygon(ctx, [[x, y - 13], [x - 3, y - 8], [x + 3, y - 8]]);
        ctx.fill();
      }
      ctx.fillText(direction.name, x, y);
    }

    drawShip(ctx, reach * .014, -reach * .075, Math.max(23, reach * .24), false, -.18, 0);
    ctx.restore();
  }

  drawCrate(x, y, type, cracks = 0, scale = 1) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.8;
    ctx.fillStyle = CRATES[type].color;
    ctx.beginPath();
    ctx.roundRect(-9, -8, 18, 16, 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    if (type === "fish") {
      ctx.ellipse(-1, 0, 3.5, 2.1, 0, 0, TAU);
      ctx.moveTo(2.5, 0);
      ctx.lineTo(5.8, -2);
      ctx.lineTo(5.8, 2);
      ctx.closePath();
    } else if (type === "coal") {
      polygon(ctx, [[0, -4], [5, 2], [2, 4], [-4, 3], [-5, -1]]);
    } else if (type === "chain") {
      ctx.moveTo(-.2, .7);
      ctx.ellipse(-2.3, -.8, 3.2, 2.2, -.6, 0, TAU);
      ctx.moveTo(5.2, -.3);
      ctx.ellipse(2.5, .8, 3.2, 2.2, -.6, 0, TAU);
    } else {
      ctx.moveTo(0, -4.4);
      ctx.lineTo(4, 0);
      ctx.lineTo(0, 4.4);
      ctx.lineTo(-4, 0);
      ctx.closePath();
    }
    ctx.lineWidth = 1.15;
    ctx.stroke();
    if (cracks) {
      ctx.beginPath();
      ctx.moveTo(-6, -7);
      ctx.lineTo(-2, -2);
      ctx.lineTo(-5, 2);
      ctx.lineTo(cracks > 1 ? 6 : 0, cracks > 1 ? 6 : 5);
      ctx.strokeStyle = "#9b3f34";
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    ctx.restore();
  }

  chalk(target, radius) {
    const ctx = this.ctx;
    const [x, y] = this.point(target);
    const size = this.reach * radius;
    ctx.save();
    ctx.lineCap = "round";
    ctx.strokeStyle = FOAM;
    ctx.lineWidth = 1.6;
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.arc(x, y, size, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    line(ctx, x - size * .63, y - size * .62, x + size * .65, y + size * .65);
    line(ctx, x + size * .63, y - size * .62, x - size * .65, y + size * .65);
    ctx.strokeStyle = "#5e594d";
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = FOAM;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();
  }

  crane(hook, carrying) {
    const ctx = this.ctx;
    const [px, py] = this.point(POST);
    const [hx, hy] = this.point(hook);
    const size = Math.max(.8, this.reach / 202);
    const midX = px * .57 + hx * .43;
    const midY = py * .57 + hy * .43;
    ctx.lineCap = "round";
    outlinedLine(ctx, px, py, midX, midY, 13 * size, RED);
    outlinedLine(ctx, midX, midY, hx, hy, 7 * size, "#d06350");
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    line(ctx, px - 2, py - 3, midX - 2, midY - 3);
    ctx.strokeStyle = "#f0ab86";
    ctx.stroke();
    ctx.lineWidth = 2;
    disk(ctx, px + 3, py + 5, 13 * size, "#36536685");
    disk(ctx, px, py, 12 * size, "#b84f3d", INK);
    disk(ctx, px, py, 6.2 * size, "#f4d4ab", INK);
    disk(ctx, hx + 3, hy + 5, 8 * size, "#14334469");
    disk(ctx, hx, hy, 7.6 * size, carrying ? "#e7be71" : FOAM, INK);
    disk(ctx, hx, hy, 2.6 * size, INK);
  }

  paint({ hook = CENTER, crate = null, state = "setup", events = [], retreat = null } = {}) {
    if (!this.resize()) return;
    const ctx = this.ctx;
    ctx.drawImage(this.background, 0, 0, this.width, this.height);
    const size = Math.max(.8, this.reach / 180);
    if (state === "setup") {
      hook = DEMO_HOOK;
      this.chalk({ x: -.43, y: -.43 }, .105);
      this.drawCrate(...this.point({ x: .047, y: -.025 }), "fish", 0, size * .75);
      this.drawCrate(...this.point({ x: -.033, y: -.016 }), "coal", 0, size * .75);
    } else {
      for (const event of events) {
        if (!event.placed) continue;
        const direction = DIRECTIONS.find(point => point.name === event.direction);
        const placed = {
          x: event.placement_x ?? direction.x * event.distance,
          y: event.placement_y ?? direction.y * event.distance,
        };
        this.drawCrate(...this.point(placed), event.type, event.cracks, size);
      }
      if (crate && !crate.outcome) {
        this.chalk(crate.target, crate.radius);
        if (["reach", "lift"].includes(state) && !retreat) {
          ctx.lineWidth = 1.5;
          disk(ctx, ...this.point(CENTER), 15 * size, "#fcf3c555", FOAM);
          this.drawCrate(...this.point(CENTER), crate.type, crate.cracks, size);
        }
      }
    }

    const carrying = state === "carry" || state === "setup";
    this.crane(hook, carrying);
    if (carrying) {
      const [x, y] = this.point(hook);
      const swing = crate?.swing ?? CENTER;
      const offset = [swing.x * this.reach, -swing.y * this.reach + 11 * size];
      ctx.lineWidth = 1.75;
      ctx.beginPath();
      line(ctx, x, y + 4, x + offset[0], y + offset[1]);
      ctx.strokeStyle = INK;
      ctx.stroke();
      disk(ctx, x + offset[0] + 6, y + offset[1] + 10, 8 * size, "#193e586b");
      this.drawCrate(x + offset[0], y + offset[1], crate?.type ?? "fish", crate?.cracks ?? 0, size);
    }
    if (retreat) {
      const t = (1 - retreat.progress) ** 2;
      const point = { x: retreat.hook.x * t, y: retreat.hook.y * t };
      this.drawCrate(...this.point(point), retreat.type, retreat.cracks, size);
    }
  }
}

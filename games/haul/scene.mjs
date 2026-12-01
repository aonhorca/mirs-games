import { drawShip, FOAM, INK, line, polygon, randomFrom, RED, TAU } from "../../shared/sea-art.mjs";

const random = randomFrom(14029);
const scratches = Array.from({ length: 240 }, () => [random(), random(), random(), random()]);
const cracks = [
  [[-.87, -.34], [-1.17, -.57], [-1.44, -.44], [-1.80, -.66], [-2.26, -.51], [-2.82, -.69], [-3.4, -.55]],
  [[-1.8, -.66], [-1.94, -.93], [-2.32, -1.08], [-2.35, -1.41]],
  [[-.44, .81], [-.66, 1.06], [-1, 1.18], [-1.23, 1.57], [-1.72, 1.77], [-1.92, 2.19]],
  [[-.99, 1.18], [-1.30, 1.12], [-1.54, 1.26]],
  [[.82, .43], [1.28, .47], [1.52, .74], [1.94, .72], [2.37, .98], [2.76, .86], [3.4, 1.25]],
  [[1.94, .72], [1.98, .38], [2.21, .14]],
  [[.72, -.6], [1.08, -.91], [1.52, -.89], [1.81, -1.14], [2.18, -1.12], [2.66, -1.47], [3.36, -1.43]],
  [[1.51, -.89], [1.69, -.63], [2.03, -.54]],
];

function ellipse(ctx, x, y, rx, ry, fill, stroke, width = 1) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, TAU);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}

function crack(ctx, points, x, y, scale, color, thickness) {
  ctx.beginPath();
  for (const [index, [px, py]] of points.entries()) {
    ctx[index ? "lineTo" : "moveTo"](x + px * scale, y + py * scale);
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = thickness;
  ctx.stroke();
}

function fishShadow(ctx, x, y, scale, angle, alpha, type) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(scale, scale);
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = "#102c40";
  ctx.strokeStyle = "#dceee8";
  ctx.lineWidth = 1.3;
  if (type === "boot") {
    polygon(ctx, [[-21, -14], [-3, -17], [2, 0], [17, 2], [22, 8], [18, 13], [-21, 13]]);
  } else if (type === "eel") {
    ctx.beginPath();
    ctx.moveTo(-29, 0);
    ctx.bezierCurveTo(-12, -29, 6, 15, 26, -5);
    ctx.bezierCurveTo(25, 21, -5, 1, -15, 5);
    ctx.quadraticCurveTo(-26, 11, -29, 0);
  } else {
    ctx.beginPath();
    ctx.moveTo(-24, 0);
    ctx.bezierCurveTo(-17, -13, 5, -14, 17, -3);
    ctx.lineTo(29, -11);
    ctx.lineTo(27, 10);
    ctx.lineTo(17, 3);
    ctx.bezierCurveTo(4, 16, -17, 13, -24, 0);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

export class IceScene {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
  }

  paint({ state = "SETUP", poster = false, time = 0, stateMs = 0, stamina = 1, slack = false, type = "sprat" } = {}) {
    const { canvas, ctx } = this;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cover = state === "SETUP" && !poster;
    const t = time / 1000;
    const x = width * .5;
    const y = height * (cover ? .64 : poster ? .56 : .49);
    const radius = Math.min(width * .185, height * (poster ? .325 : .148), 132);
    const shipX = x - (cover || poster ? 0 : radius * (width <= 555 ? 1.35 : .96));
    const shipY = height * (cover ? .36 : poster ? .18 : width <= 555 ? .29 : .23);
    const shipWidth = cover || poster ? Math.min(radius * .83, (y - shipY - radius * .91) * .65) : radius * .76;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    const ice = ctx.createLinearGradient(0, 0, width * .82, height);
    ice.addColorStop(0, "#8fbac6");
    ice.addColorStop(.38, "#dcece7");
    ice.addColorStop(.68, "#e8f1e9");
    ice.addColorStop(1, "#a0c6cc");
    ctx.fillStyle = ice;
    ctx.fillRect(0, 0, width, height);
    polygon(ctx, [[0, height * .52], [width * .17, height * .46], [width * .33, height * .75], [width * .22, height * .90], [0, height * .87]]);
    ctx.fillStyle = "#f8f5e852";
    ctx.fill();
    polygon(ctx, [[width, height * .27], [width * .83, height * .33], [width * .7, height * .1], [width * .75, 0], [width, 0]]);
    ctx.fillStyle = "#628d9f47";
    ctx.fill();

    for (const [sx, sy, length, tone] of scratches) {
      const px = width * sx;
      const py = height * sy;
      ctx.beginPath();
      line(ctx, px, py, px + 2 + length * 10, py - 1 - length * 2);
      ctx.lineWidth = .8;
      ctx.strokeStyle = tone < .58 ? "#6b9eaf54" : "#fff9e6b2";
      ctx.stroke();
    }
    for (const shape of cracks) {
      crack(ctx, shape, x + 1.5, y + 1.5, radius, "#fff8de9e", 3);
      crack(ctx, shape, x, y, radius, "#51879a82", 1.35);
    }

    ellipse(ctx, x - 4, y + 8, radius + 13, radius * .89 + 8, "#6d9eb19c");
    ellipse(ctx, x, y, radius + 8, radius * .91 + 5, "#f1f2dd", "#57899b", 2);
    const water = ctx.createLinearGradient(x, y - radius, x, y + radius);
    water.addColorStop(0, "#21485e");
    water.addColorStop(1, "#305e71");
    ellipse(ctx, x, y, radius, radius * .89, water, INK, 3.5);
    ellipse(ctx, x, y + 4, radius * .90, radius * .76, null, "#79acba74", 1.3);
    ellipse(ctx, x + 1, y + 8, radius * .76, radius * .63, null, "#a4ccd23b", 1);
    ctx.beginPath();
    ctx.ellipse(x - 1, y - 3, radius * .96, radius * .82, 0, .13, 2.8);
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "#7eadba";
    ctx.stroke();

    if (["FIGHT", "LAND", "ESCAPED", "LANDED"].includes(state) || poster || cover) {
      const angle = t * .92 + .67;
      const retreat = state === "ESCAPED" ? Math.min(1, stateMs / 1300) : 0;
      const distance = radius * (.25 + stamina * .50 + (slack ? .55 : 0) + retreat * 1.5);
      const fx = x + Math.cos(angle) * distance;
      const fy = y + Math.sin(angle) * distance * .72;
      const visibility = cover || poster ? .67 : (1 - retreat) * (distance > radius ? .40 : .86);
      const outward = state === "ESCAPED" ? radius * 1.5 / 1.3 : 0;
      const tangent = distance * .92;
      const dx = Math.cos(angle) * outward - Math.sin(angle) * tangent;
      const dy = (Math.sin(angle) * outward + Math.cos(angle) * tangent) * .72;
      const heading = Math.atan2(dy, dx);
      fishShadow(ctx, fx, fy, radius / (type === "halibut" ? 58 : 74), heading + Math.PI, visibility, type);
    }

    const floats = ["SETUP", "WAIT", "BITE", "FIGHT", "LAND", "LANDED"].includes(state);
    if (floats) {
      const bob = state === "BITE" ? Math.min(15, stateMs / 6) - 3 : Math.sin(t * 2.6) * 3;
      const floatX = x + (state === "FIGHT" ? Math.sin(t * 2) * (slack ? 13 : 5) : 0);
      const floatY = y + radius * .06 + bob;
      const ripple = 1 + (Math.sin(t * 3) + 1) * .2;
      const size = Math.max(4, radius / 14);
      ellipse(ctx, floatX, floatY + 5, size * 2.1 * ripple, size * .68 * ripple, null, "#c9e5e4a0", 1.35);
      if (state === "BITE") ellipse(ctx, floatX, floatY + 4, size * 3.6, size * 1.3, null, "#bfe7e5a5", 1.1);

      ctx.beginPath();
      ctx.moveTo(shipX, shipY + shipWidth * .62);
      ctx.quadraticCurveTo((shipX + floatX) / 2 + (slack ? 48 : 9), (shipY + floatY) / 2, floatX, floatY);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.3;
      ctx.stroke();
      ctx.strokeStyle = "#a3b9ba";
      ctx.lineWidth = .75;
      ctx.stroke();
      ellipse(ctx, floatX, floatY, size, size * 1.27, RED, INK, 1.75);
      ctx.fillStyle = FOAM;
      ctx.fillRect(floatX - size * .78, floatY - 1, size * 1.56, 3);
      ctx.beginPath();
      line(ctx, floatX, floatY - size, floatX, floatY - size * 1.66);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }
    drawShip(ctx, shipX, shipY, shipWidth, false, Math.PI);
  }
}

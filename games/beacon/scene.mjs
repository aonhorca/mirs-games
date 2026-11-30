import { BEAM_RADIUS, DIRECTIONS, NEUTRAL_RADIUS } from "./game.mjs";
import { drawShip, FOAM, iceFloe, INK, line, polygon, randomFrom, RED, TAU } from "../../shared/sea-art.mjs";

function circle(ctx, x, y, radius) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
}

function paintTower(ctx, x, y, scale) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.lineWidth = 2;
  ctx.strokeStyle = INK;
  polygon(ctx, [[-10, -11], [12, 5], [-19, 33], [-36, 23]]);
  ctx.fillStyle = "#34596c88";
  ctx.fill();
  circle(ctx, 0, 0, 14);
  ctx.fillStyle = "#acc5c8";
  ctx.fill();
  ctx.stroke();
  circle(ctx, 0, 0, 11);
  ctx.fillStyle = FOAM;
  ctx.fill();
  ctx.stroke();
  polygon(ctx, [[0, -12], [9, -7], [12, 0], [9, 7], [0, 12], [-9, 7], [-12, 0], [-9, -7]]);
  ctx.fillStyle = RED;
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = "#eb9a80";
  ctx.lineWidth = 1;
  ctx.beginPath();
  line(ctx, -8, -4, 0, -10);
  line(ctx, 0, -10, 7, -6);
  ctx.stroke();
  circle(ctx, 0, 0, 3.5);
  ctx.fillStyle = "#fff1b6";
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.restore();
}

function paintIsland(ctx, x, y, scale) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  iceFloe(ctx, -42, -26, 77, 62, 124, true);
  iceFloe(ctx, 36, -13, 15, 10, 72);
  iceFloe(ctx, -54, 8, 11, 7, 34);
  ctx.strokeStyle = INK;
  ctx.fillStyle = "#ac907c";
  ctx.lineWidth = 1.8;
  polygon(ctx, [[9, 21], [18, 18], [32, 40], [26, 44], [18, 41]]);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  line(ctx, 13, 27, 21, 25);
  line(ctx, 16, 32, 25, 30);
  line(ctx, 21, 37, 28, 35);
  ctx.stroke();
  ctx.restore();
}

function fishingBoat(ctx, x, y, width, angle) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(width / 28, width / 28);
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = INK;
  polygon(ctx, [[3, -19], [14, -8], [17, 18], [-14, 27], [-17, 15], [-14, -8]]);
  ctx.fillStyle = "#15384d70";
  ctx.fill();
  polygon(ctx, [[0, -20], [9, -13], [13, -3], [12, 14], [7, 18], [-7, 18], [-12, 14], [-13, -3], [-9, -13]]);
  ctx.fillStyle = "#8db3bd";
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = FOAM;
  ctx.fillRect(-7, -9, 14, 11);
  ctx.strokeRect(-7, -9, 14, 11);
  ctx.fillStyle = "#386076";
  ctx.fillRect(-5, -7, 10, 3);
  ctx.fillStyle = "#c2a383";
  ctx.fillRect(-6, 6, 12, 8);
  ctx.strokeRect(-6, 6, 12, 8);
  ctx.beginPath();
  line(ctx, 0, -10, 0, -16);
  line(ctx, -4, -12, 4, -12);
  line(ctx, -5, 10, 5, 10);
  ctx.stroke();
  ctx.restore();
}

function wake(ctx, x, y, angle, size, opacity) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(size, size);
  ctx.globalAlpha = opacity;
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "#d2edf0";
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 11, 17);
    ctx.quadraticCurveTo(side * 11, 32, side * 23, 42);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(side * 9, 26);
    ctx.quadraticCurveTo(side * 12, 41, side * 16, 46);
    ctx.stroke();
  }
  ctx.restore();
}

function paintBeam(ctx, x, y, aimX, aimY, flicker) {
  const distance = Math.hypot(aimX - x, aimY - y);
  if (distance > 2) {
    const spread = 5 + distance * .115;
    const dx = (aimX - x) / distance;
    const dy = (aimY - y) / distance;
    const gradient = ctx.createLinearGradient(x, y, aimX + dx * 17, aimY + dy * 17);
    gradient.addColorStop(0, "#fff6bbeb");
    gradient.addColorStop(.36, "#ffeeac74");
    gradient.addColorStop(1, "#ffefb637");
    ctx.save();
    ctx.globalAlpha = flicker;
    polygon(ctx, [[x, y], [aimX + dx * 11 - dy * spread, aimY + dy * 11 + dx * spread],
      [aimX + dx * 13, aimY + dy * 13], [aimX + dx * 11 + dy * spread, aimY + dy * 11 - dx * spread]]);
    ctx.fillStyle = gradient;
    ctx.shadowColor = "#fff1ad80";
    ctx.shadowBlur = 14;
    ctx.fill();
    ctx.restore();
  }
}

function paintCursor(ctx, x, y, radius) {
  circle(ctx, x, y, radius * BEAM_RADIUS);
  ctx.lineWidth = 3.4;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.lineWidth = 1.55;
  ctx.strokeStyle = "#fff4bf";
  ctx.stroke();
  circle(ctx, x, y, 1.65);
  ctx.fillStyle = "#fff4bf";
  ctx.fill();
}

export class LighthouseScene {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.background = document.createElement("canvas");
  }

  get map() {
    return { x: this.width * .5, y: this.height * .502, radius: Math.min(this.width * .42, this.height * .369) };
  }

  resize() {
    const { width, height } = this.canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (this.width === width && this.height === height && this.dpr === dpr) return;
    this.width = width;
    this.height = height;
    this.dpr = dpr;
    this.canvas.width = this.background.width = Math.round(width * dpr);
    this.canvas.height = this.background.height = Math.round(height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (width && height) this.paintWater();
  }

  paintWater() {
    const { width, height } = this;
    const ctx = this.background.getContext("2d");
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const sea = ctx.createLinearGradient(0, 0, 0, height);
    sea.addColorStop(0, "#2f5d76");
    sea.addColorStop(.53, "#427c94");
    sea.addColorStop(1, "#386980");
    ctx.fillStyle = sea;
    ctx.fillRect(0, 0, width, height);
    const random = randomFrom(930421);
    ctx.lineCap = "round";
    for (let i = 0; i < width * height / 620; i++) {
      const x = random() * width;
      const y = random() * height;
      const length = 1.5 + random() * 9;
      ctx.beginPath();
      ctx.strokeStyle = i % 3 ? "#193e544a" : "#d2e1dd63";
      ctx.lineWidth = i % 7 === 0 ? 1.2 : .6;
      line(ctx, x, y, x + length, y - length * .26);
      if (i % 9 === 0) line(ctx, x - 3, y + 4, x + length * .45, y + 3);
      ctx.stroke();
    }

    const s = Math.min(width / 690, height / 500);
    const floes = [
      [-.07, .13, 178, 88], [.05, .255, 61, 32], [-.04, .61, 95, 58], [-.07, .78, 148, 93],
      [.14, .90, 96, 45], [.25, 1.01, 40, 24], [.90, .11, 156, 77], [.88, .29, 43, 25],
      [.96, .49, 100, 66], [.805, .80, 63, 34], [.94, .74, 95, 63], [.88, .94, 129, 75],
    ];
    for (const [index, [x, y, w, h]] of floes.entries()) {
      iceFloe(ctx, x * width, y * height - h * s / 2, w * s, h * s, 2171 + index * 57, w > 100);
    }
  }

  paint({ cover, storm, night, beam, wobble, now }) {
    this.resize();
    const { ctx, width, height } = this;
    if (!width || !height) return;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(this.background, 0, 0, width, height);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const { x, y, radius } = this.map;
    const cy = cover ? height * .611 : y;
    const s = Math.max(.58, radius / (cover ? 122 : 203));
    const fog = ctx.createRadialGradient(x, cy, radius * .16, x, cy, radius * 1.45);
    fog.addColorStop(0, "#cfdee200");
    fog.addColorStop(.57, storm ? "#b2cad347" : "#d7e7e624");
    fog.addColorStop(1, storm ? "#9db6cb99" : "#d4e4e397");
    ctx.fillStyle = fog;
    ctx.fillRect(0, 0, width, height);

    if (cover) {
      const hx = x + radius * .91;
      const hy = cy - radius * .22;
      paintIsland(ctx, x, cy, s);
      paintBeam(ctx, x, cy, hx, hy, .92);
      paintTower(ctx, x, cy, s * 1.18);
      wake(ctx, hx, hy, -.96, s, .78);
      drawShip(ctx, hx, hy, 23 * s, storm, -.96);
      fishingBoat(ctx, x - radius * .78, cy + radius * .42, 17 * s, 1.03);
      return;
    }

    ctx.setLineDash([3, 7]);
    circle(ctx, x, cy, radius);
    ctx.strokeStyle = "#dcecea9e";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = "700 11px Georgia, serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const direction of DIRECTIONS) {
      const lx = x + direction.x * radius;
      const ly = cy - direction.y * radius;
      ctx.beginPath();
      ctx.moveTo(lx - direction.x * 4, ly + direction.y * 4);
      ctx.lineTo(lx + direction.x * 4, ly - direction.y * 4);
      ctx.stroke();
      ctx.fillStyle = "#fff8e7";
      ctx.fillText(direction.name, lx + direction.x * 15, ly - direction.y * 14);
    }

    paintIsland(ctx, x, cy, s);
    circle(ctx, x, cy, radius * NEUTRAL_RADIUS);
    ctx.setLineDash([2, 4]);
    ctx.lineWidth = 1;
    ctx.strokeStyle = "#fff2bece";
    ctx.stroke();
    ctx.setLineDash([]);
    const fx = 1 - Math.min(.68, wobble * 8) * (.56 + .44 * Math.sin(now / 22));
    const beamX = x + beam.x * radius;
    const beamY = cy - beam.y * radius;
    paintBeam(ctx, x, cy, beamX, beamY, fx);
    paintTower(ctx, x, cy, s);

    const boat = night?.boat;
    if (boat && night.state !== "ended") {
      this.paintBoat(night, boat, x, cy, radius, s);
    }
    if (Math.hypot(beam.x, beam.y) > .025) paintCursor(ctx, beamX, beamY, radius);
    if (storm) {
      const drift = now / 17;
      ctx.strokeStyle = "#e9eff165";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i < 28; i++) {
        const px = (i * 137 + drift) % width;
        const py = (i * 79 + drift * 1.5) % height;
        line(ctx, px, py, px - 5, py - 11);
      }
      ctx.stroke();
    }
  }

  paintBoat(night, boat, x, cy, radius, s) {
    const { ctx } = this;
    const active = night.state === "boat_active";
    const moving = Math.min(1, (night.returnSeconds ?? 0) / 1.4);
    const eased = moving * moving * (3 - 2 * moving);
    const fill = boat.progress / boat.hold;
    const bx = x + boat.x * radius;
    const by = cy - boat.y * radius;
    const sailsIn = boat.guided && (!night.storm || night.guided === night.order.length);
    let sx = bx - (night.storm ? boat.direction.x * radius * fill * .035 : 0);
    let sy = by + (night.storm ? boat.direction.y * radius * fill * .035 : 0);
    let angle = Math.atan2(x - sx, sy - cy);
    if (!active && sailsIn) {
      const dockX = x + 29 * s;
      const dockY = cy + 44 * s;
      angle = Math.atan2(dockX - sx, sy - dockY);
      sx += (dockX - sx) * eased;
      sy += (dockY - sy) * eased;
      wake(ctx, sx, sy, angle, s * .76, .75 - moving * .39);
    } else if (!active && !boat.guided) {
      sx += boat.direction.x * radius * eased * .34;
      sy -= boat.direction.y * radius * eased * .34;
      angle += Math.PI;
    }
    if (active) {
      const ring = boat.radius * radius;
      circle(ctx, bx, by, ring);
      ctx.lineWidth = 5;
      ctx.strokeStyle = "#1b425aaa";
      ctx.stroke();
      ctx.lineWidth = 2;
      ctx.strokeStyle = boat.inside ? "#fff7e7" : "#dbe7e4d9";
      ctx.stroke();
      if (fill > 0) {
        ctx.beginPath();
        ctx.arc(bx, by, ring, -Math.PI / 2, -Math.PI / 2 + fill * TAU);
        ctx.strokeStyle = "#ffe5a0";
        ctx.lineWidth = 4;
        ctx.stroke();
      }
    }
    ctx.save();
    ctx.globalAlpha = active ? .46 + fill * .54 : boat.guided ? 1 : .42 * (1 - moving);
    if (active && fill < .99) ctx.filter = "saturate(" + (.15 + fill * .85) + ")";
    const shipSize = Math.min(boat.radius * radius * .96, (night.storm ? 28 : 22) * s);
    if (boat.variant === "fishing") fishingBoat(ctx, sx, sy, shipSize * 1.2, angle);
    else drawShip(ctx, sx, sy, shipSize, night.storm, angle);
    ctx.restore();
  }
}

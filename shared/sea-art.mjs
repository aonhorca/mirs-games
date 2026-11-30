export const INK = "#193b4c";
const ICE = "#eef3eb";
const ICE_SIDE = "#8bb5c5";
export const RED = "#b8483a";
export const FOAM = "#fff7e5";
export const TAU = Math.PI * 2;

export function randomFrom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function polygon(ctx, points) {
  ctx.beginPath();
  for (const [index, [x, y]] of points.entries()) {
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

export function line(ctx, x, y, endX, endY) {
  ctx.moveTo(x, y);
  ctx.lineTo(endX, endY);
}

export function iceFloe(ctx, x, y, width, height, seed, bank = false) {
  const random = randomFrom(seed);
  const shape = [
    [0, 0.1 + random() * .12], [.16 + random() * .13, 0], [.54 + random() * .1, .035],
    [.82, .09 + random() * .13], [1, .3 + random() * .16], [1, .72 + random() * .1],
    [.76 + random() * .09, .95], [.4 + random() * .12, 1], [.12, .85 + random() * .08], [0, .7]
  ];
  const points = shape.map(([px, py]) => [x + px * width, y + py * height]);
  const ridge = bank ? 9 : 6;
  ctx.lineWidth = bank ? 2 : 1.65;
  ctx.strokeStyle = INK;

  polygon(ctx, points.map(([px, py]) => [px - 8, py + ridge + 8]));
  ctx.fillStyle = "#1c4d6452";
  ctx.fill();
  polygon(ctx, points.map(([px, py]) => [px, py + ridge]));
  ctx.fillStyle = ICE_SIDE;
  ctx.fill();
  ctx.stroke();
  polygon(ctx, points);
  ctx.fillStyle = seed % 4 === 0 ? "#deeeeb" : ICE;
  ctx.fill();
  ctx.stroke();

  ctx.save();
  ctx.clip();
  ctx.strokeStyle = "#7aa3b48a";
  ctx.lineWidth = 1;
  ctx.beginPath();
  const strokes = Math.ceil(width / 15);
  for (let i = 0; i < strokes; i++) {
    const px = x + (0.08 + random() * 0.86) * width;
    const py = y + (0.2 + random() * 0.65) * height;
    const length = 2 + random() * 7;
    line(ctx, px, py, px + length, py - length * .52);
  }
  if (width > 57) {
    ctx.moveTo(x + width * .51, y + height * .12);
    ctx.lineTo(x + width * .57, y + height * .32);
    ctx.lineTo(x + width * .71, y + height * .37);
  }
  ctx.stroke();
  ctx.restore();
}

export function drawShip(ctx, x, y, width, lead = false, tilt = 0, cargo = 3) {
  const scale = width / 40;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);
  ctx.scale(scale, scale);
  ctx.lineWidth = 2.1;
  ctx.strokeStyle = INK;

  ctx.fillStyle = "#183e566b";
  polygon(ctx, [[2, -37], [24, -9], [17, 37], [-3, 62], [-32, 73], [-23, 32], [-25, -5]]);
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(0, -37);
  ctx.bezierCurveTo(12, -34, 19.5, -18, 19.5, -1);
  ctx.lineTo(19.5, 20);
  ctx.quadraticCurveTo(17, 33, 0, 33);
  ctx.quadraticCurveTo(-17, 33, -19.5, 20);
  ctx.lineTo(-19.5, -1);
  ctx.bezierCurveTo(-19.5, -18, -12, -34, 0, -37);
  ctx.closePath();
  ctx.fillStyle = lead ? "#21495c" : RED;
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-15, 16);
  ctx.quadraticCurveTo(-14, 28, 0, 28);
  ctx.quadraticCurveTo(14, 28, 15, 16);
  ctx.strokeStyle = lead ? "#8eb6c1" : "#f0a491";
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.65;
  ctx.beginPath();
  ctx.roundRect(-11.5, -17, 23, lead ? 38 : 25, 3);
  ctx.fillStyle = lead ? "#aac4c7" : FOAM;
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = INK;
  for (const wx of [-8.5, -2, 4.5]) ctx.fillRect(wx, -14, 4.5, 4.8);
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  line(ctx, -8, -5, 8, -5);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, lead ? 10 : 2, 3.6, 0, TAU);
  ctx.fillStyle = lead ? INK : RED;
  ctx.fill();
  ctx.stroke();

  if (!lead) {
    for (let i = 0; i < cargo; i++) {
      const cx = -12 + 8 * i;
      ctx.fillStyle = "#eddcc3";
      ctx.fillRect(cx, 12, 7, 9);
      ctx.strokeRect(cx, 12, 7, 9);
      ctx.beginPath();
      line(ctx, cx + 1.5, 14, cx + 5.5, 19);
      ctx.stroke();
    }
  }
  ctx.beginPath();
  line(ctx, 0, -17, 0, -27);
  line(ctx, -5, -24, 5, -24);
  ctx.stroke();
  ctx.restore();
}

export function lighthouse(ctx, x, y, size) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size, size);
  ctx.lineWidth = 2;
  ctx.strokeStyle = INK;
  ctx.fillStyle = "#2359757a";
  polygon(ctx, [[-8, -24], [6, -27], [17, 6], [-83, 65], [-53, 30]]);
  ctx.fill();
  ctx.fillStyle = "#a7c7d0";
  ctx.beginPath();
  ctx.ellipse(0, 4, 20, 10, 0, 0, TAU);
  ctx.fill();
  ctx.stroke();
  polygon(ctx, [[-13, 4], [-9, -25], [9, -25], [13, 4], [6, 8], [-6, 8]]);
  ctx.fillStyle = FOAM;
  ctx.fill();
  ctx.stroke();
  polygon(ctx, [[-12, -4], [-11, -11], [11, -11], [12, -4]]);
  ctx.fillStyle = RED;
  ctx.fill();
  polygon(ctx, [[-10, -18], [-9, -25], [9, -25], [10, -18]]);
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(-11, -31, 22, 12, 2);
  ctx.stroke();
  ctx.beginPath();
  line(ctx, -4, -30, -4, -20);
  line(ctx, 4, -30, 4, -20);
  ctx.stroke();
  polygon(ctx, [[-13, -31], [0, -42], [13, -31]]);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}


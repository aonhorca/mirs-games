import { CATCH_LIMIT, FISH, SAMPLE_MS } from "./game.mjs";

const ARCHIVE_KEY = "mirs-haul-rounds";
const LEVEL_KEY = "mirs-haul-levels";

export const OUTCOMES = {
  landed: "Landed", auto_landed: "Auto-landed", missed_bite: "Missed bite",
  missed_release: "Release timed out", slipped: "Slipped away", snapped: "Line snapped",
  fight_limit: "Fish swam away", time_limit: "Round time ended", stopped: "Round stopped",
};

function read(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

export function loadRounds() {
  const records = read(ARCHIVE_KEY, []);
  return Array.isArray(records) ? records : [];
}

export function saveRound(log) {
  const played = log.end_reason !== "stopped" || log.events.some(event => event.fight_ms > 0);
  const playerKey = JSON.stringify([log.player_id.toLowerCase(), log.mode, log.input === "keyboard"]);
  try {
    if (played) {
      const levels = read(LEVEL_KEY, {});
      levels[playerKey] = log.summary.last_level;
      localStorage.setItem(LEVEL_KEY, JSON.stringify(levels));
    }
    localStorage.setItem(ARCHIVE_KEY, JSON.stringify([log, ...loadRounds()].slice(0, 24)));
    return true;
  } catch {
    return false;
  }
}

export function startingLevel(player, mode, source) {
  const key = JSON.stringify([player.toLowerCase(), mode, source === "keyboard"]);
  return Math.max(0, (read(LEVEL_KEY, {})[key] ?? 0) - 2);
}

function csv(columns, rows) {
  const cell = value => {
    let text = String(value ?? "");
    if (typeof value === "string" && /^\s*[=+@-]/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  };
  return [columns, ...rows].map(row => row.map(cell).join(",")).join("\r\n");
}

export function roundCsv(log) {
  const { calibration, events, traces, summary, ...session } = log;
  const meta = {
    ...session, grip_rest: calibration.rest, grip_max: calibration.max, filter_ms: calibration.filter_ms,
    ...Object.fromEntries(Object.entries(summary).map(([key, value]) => ["round_" + key, value])),
  };
  const fields = [
    "type", "seed", "level", "band_width_pct", "swing_pct", "f1_hz", "reaction_ms", "fight_ms",
    "pct_in_band", "rmse_pct", "lag_ms", "over_band_ms", "slips", "frays", "release_ms", "outcome", "score",
  ];
  const values = Object.values(meta);
  // A round with no bites still exports its metadata and the same columns.
  const rows = events.length ? events.map((event, index) => [
    ...values, index + 1, ...fields.map(field => event[field]),
  ]) : [values.concat(Array(fields.length + 1).fill(null))];
  return csv([...Object.keys(meta), "fish_number", ...fields.map(field => field === "seed" ? "fish_seed" : field)], rows);
}

export function traceCsv(log) {
  const columns = ["player_id", "started_at", "fish_number", "type", "time_ms", "grip_pct", "target_pct"];
  const rows = log.traces.flatMap(({ fish_number, samples, rate_hz }) => samples.map(([grip, target], index) => [
    log.player_id, log.started_at, fish_number, log.events[fish_number - 1].type,
    Number((index * 1000 / rate_hz).toFixed(2)), grip, target,
  ]));
  return csv(columns, rows);
}

export function downloadRound(log, format) {
  const body = format === "json" ? JSON.stringify(log, null, 2) : format === "traces" ? traceCsv(log) : roundCsv(log);
  const type = format === "json" ? "application/json" : "text/csv";
  const suffix = format === "json" ? ".json" : format === "traces" ? "-traces.csv" : ".csv";
  downloadBlob(new Blob([body], { type: type + ";charset=utf-8" }), fileName(log) + suffix);
}

function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const fileName = log => "haul-" + log.started_at.replace(/[:.]/g, "-");

export function downloadPlot(canvas, log, number) {
  canvas.toBlob(blob => {
    if (blob) downloadBlob(blob, fileName(log) + "-fish-" + number + ".png");
  });
}

export function plotFight(canvas, log, trace) {
  const ctx = canvas.getContext("2d");
  const { width, height } = canvas;
  const { samples, rate_hz, fish_number } = trace;
  const seconds = Math.max(SAMPLE_MS / 1000, (samples.length - 1) / rate_hz);
  const end = Math.max(1, Math.ceil(seconds));
  const top = Math.min(100, Math.max(50, Math.ceil(Math.max(...samples.map(pair => Math.max(...pair))) / 10) * 10));
  const chart = { x: 85, y: 102, width: width - 141, height: height - 198 };
  const px = t => chart.x + t / end * chart.width;
  const py = value => chart.y + (1 - value / top) * chart.height;
  ctx.fillStyle = "#fffdf6";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "#202e30";
  ctx.textBaseline = "alphabetic";
  ctx.font = "bold 33px Georgia";
  ctx.fillText(FISH[log.events[fish_number - 1].type].name + " · Fight " + fish_number, chart.x, 42);
  ctx.font = "27px sans-serif";
  ctx.fillText("Force (% of maximum)", chart.x, 82);
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (let value = 0; value <= top; value += top <= 60 ? 10 : 20) {
    const y = py(value);
    ctx.strokeStyle = "#d9e2e1";
    ctx.beginPath();
    ctx.moveTo(chart.x, y);
    ctx.lineTo(chart.x + chart.width, y);
    ctx.stroke();
    ctx.fillText(value, chart.x - 10, y);
  }
  ctx.textAlign = "center";
  for (let time = 0; time <= end; time += end <= 8 ? 1 : 2) {
    ctx.fillText(time, px(time), chart.y + chart.height + 26);
  }
  ctx.fillText("Fight time (s)", chart.x + chart.width / 2, height - 25);

  for (const [index, label, color] of [[1, "Target", "#31778a"], [0, "Grip", "#a54133"]]) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.setLineDash(index === 1 ? [8, 5] : []);
    ctx.beginPath();
    for (const [i, pair] of samples.entries()) {
      if (i === 0) ctx.moveTo(px(0), py(pair[index]));
      else ctx.lineTo(px(i / rate_hz), py(pair[index]));
    }
    ctx.stroke();
    if (samples.length === 1) {
      ctx.beginPath();
      ctx.arc(px(0), py(samples[0][index]), 3, 0, Math.PI * 2);
      ctx.stroke();
    }
    const x = width - 328 + index * 135;
    ctx.beginPath();
    ctx.moveTo(x, 32);
    ctx.lineTo(x + 26, 32);
    ctx.stroke();
    ctx.fillStyle = "#202e30";
    ctx.textAlign = "left";
    ctx.fillText(label, x + 34, 32);
  }
  ctx.setLineDash([]);
  ctx.textBaseline = "alphabetic";
}

export function catchCount(log) {
  return log.summary.fish_landed + "/" + CATCH_LIMIT;
}

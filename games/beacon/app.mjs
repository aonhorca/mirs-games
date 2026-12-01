import { poseInstruction, SeatCalibration, seatLayoutLabel, seatSignalLabel, SeatSignal, SEAT_POSES } from "../../shared/seat-input.mjs";
import { FeatherPort, parseFsrSample } from "../../shared/feather-port.mjs";
import { CENTER, clamp, DIRECTIONS, DIRECTION_NAMES, logAsCsv, Night, ROUND_SECONDS, STORM_HOLD, withinRange } from "./game.mjs";
import { lean, seated } from "./seat.mjs";
import { LighthouseScene } from "./scene.mjs";

const ids = [
  "stage", "ocean", "cover", "playfield", "hud", "level", "time", "time-label", "count", "count-label", "play-bottom", "overlay",
  "setup", "setup-form", "player", "storm-setting", "storm-hold", "start", "disconnect", "session",
  "session-mode", "session-title", "session-copy", "target-detail", "target", "hold-detail", "hold-time",
  "hold-progress", "live-detail", "live-hint", "reconnect", "connection-note", "help", "help-dialog",
  "pause-icon", "sound", "sound-icon", "last-chart", "archive", "saved-round",
];
const ui = Object.fromEntries(ids.map(id => [id, document.getElementById(id)]));
const form = ui["setup-form"];
const asset = "../../shared/assets/icons.svg#";
const icon = name => '<svg aria-hidden="true"><use href="' + asset + "i-" + name + '"/></svg>';
const captain = '<svg class="stage-captain" aria-hidden="true"><use href="' + asset + 'captain"/></svg>';
const button = (label, action, style = "secondary", glyph = "") =>
  '<button type="button" class="' + style + '" data-action="' + action + '">' + (glyph ? icon(glyph) : "") + label + "</button>";
const modeName = mode => mode === "storm_night" ? "Storm Night" : "Night Watch";
const arrows = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);
const keys = new Set();
const scene = new LighthouseScene(ui.ocean);
const pauseControl = ui["pause-icon"].closest("button");
const restartControl = ui.playfield.querySelector('[data-action="restart"]');
const feather = new FeatherPort(parseFsrSample);
const signal = new SeatSignal();
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

function readLocal(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem("beacon:" + key)) ?? fallback;
  } catch {
    return fallback;
  }
}

function writeLocal(key, value) {
  try {
    localStorage.setItem("beacon:" + key, JSON.stringify(value));
  } catch {
    // Round exports remain available during this visit.
  }
}

let screen = "setup";
let input = "keyboard";
let mode = "night_watch";
let player = "guest";
let stormHold = STORM_HOLD.default;
let capture;
let night;
let savedNight;
let chart;
let history = readLocal("rounds", []);
let roundsSinceBreak = 0;
let breakDue = false;
let manualPause = false;
let seatHold = false;
let seatedSince = null;
let connecting = false;
let connection = "";
let beam = CENTER;
let aim = CENTER;
let pointerId = null;
let steadyBeam = CENTER;
let wobble = 0;
let muted = readLocal("muted", false);
let audio;
let lastTick;
let previous = performance.now();
let sceneTime = previous;
let displayKey = "";
let coverNeedsPaint = true;

function text(id, value) {
  if (ui[id].textContent !== value) ui[id].textContent = value;
}

function clearAim() {
  keys.clear();
  if (pointerId !== null && ui.playfield.hasPointerCapture(pointerId)) {
    ui.playfield.releasePointerCapture(pointerId);
  }
  pointerId = null;
  aim = CENTER;
}

function show(next) {
  screen = next;
  displayKey = "";
  coverNeedsPaint = true;
  const setup = next === "setup";
  ui.cover.hidden = ui.setup.hidden = !setup;
  ui.playfield.hidden = ui.session.hidden = setup;
  ui["last-chart"].hidden = !setup || !history.length;
  ui.playfield.classList.toggle("keyboard", input === "keyboard" && next === "night");
}

function setupChanged() {
  const storm = form.elements.mode.value === "storm_night";
  const seat = form.elements.input.value === "feather";
  ui["storm-setting"].hidden = ui["storm-hold"].disabled = !storm;
  ui.start.querySelector("span").textContent = seat && !feather.port ? "Connect Feather" : storm ? "Start Storm Night" : "Start watch";
  ui.disconnect.hidden = !feather.port;
  coverNeedsPaint = true;
}

function onSignal(raw) {
  const sample = signal.ingest(raw);
  if (screen !== "calibration" || manualPause) return;
  const calibration = capture.add(sample);
  if (calibration) beginNight(calibration);
}

async function connect() {
  if (connecting || feather.port) return;
  connecting = true;
  connection = "Select the Feather’s USB serial port.";
  try {
    await feather.connect(onSignal, () => {
      signal.reset();
      if (screen === "calibration") capture.cancel();
      connection = "The Feather disconnected. Reconnect over USB to continue.";
      setupChanged();
    });
    connection = "Waiting for four-sensor readings.";
  } catch (error) {
    connection = error.name === "NotFoundError"
      ? "No port selected. Connect the Feather to continue."
      : error.message || "The Feather could not be opened.";
  } finally {
    connecting = false;
    setupChanged();
  }
}

function beginNight(calibration) {
  const previousRound = history.find(log => log.player_id === player && log.mode === mode && log.input_mode === input);
  const level = Math.max(0, (previousRound?.summary.last_level ?? 0) - 2);
  night = new Night({ player, mode, input, calibration, level, stormHold });
  lastTick = null;
  show("night");
}

function restart() {
  if (screen === "break" || breakDue) {
    show("break");
    return;
  }
  finish("restarted");
  manualPause = false;
  seatHold = false;
  seatedSince = null;
  clearAim();
  beam = steadyBeam = CENTER;
  wobble = 0;
  if (input === "feather") {
    capture = new SeatCalibration();
    show("calibration");
  } else beginNight(null);
}

function finish(reason) {
  if (!night || night.started === undefined || night === savedNight) return;
  const alreadyEnded = night.state === "ended";
  if (!alreadyEnded) night.end(reason);
  const log = night.log();
  savedNight = night;
  history = [log, ...history].slice(0, 30);
  writeLocal("rounds", history);
  chart = log;
  if (alreadyEnded) {
    roundsSinceBreak++;
    breakDue = roundsSinceBreak >= 3;
    manualPause = false;
    seatHold = false;
    clearAim();
    show("chart");
  }
}

function home() {
  if (screen === "break") return;
  if (breakDue) {
    show("break");
    return;
  }
  finish("returned_to_harbour");
  night = null;
  manualPause = false;
  clearAim();
  show("setup");
  setupChanged();
}

function togglePause(force = false) {
  if (screen !== "night" && screen !== "calibration") return;
  manualPause = force || !manualPause;
  clearAim();
  if (screen === "calibration") capture.cancel();
}

function keyboardAim() {
  if (pointerId !== null) return aim;
  const x = Number(keys.has("ArrowRight")) - Number(keys.has("ArrowLeft"));
  const y = Number(keys.has("ArrowUp")) - Number(keys.has("ArrowDown"));
  const norm = Math.hypot(x, y) || 1;
  const depth = night.state === "boat_active" ? night.boat.distance : .40;
  return { x: x * depth / norm, y: y * depth / norm };
}

function monitorSeat(sample, now) {
  if (input !== "feather") return;
  if (!seated(sample, night.calibration)) {
    seatHold = true;
    seatedSince = null;
    beam = steadyBeam = CENTER;
    wobble = 0;
  } else if (seatHold) {
    seatedSince ??= now;
    if (now - seatedSince >= 1000) seatHold = false;
  }
}

function updateNight(dt, sample, now) {
  monitorSeat(sample, now);
  const wallTime = Date.now();
  if (night.started !== undefined && wallTime - night.started >= ROUND_SECONDS * 1000) {
    night.end("time_limit", wallTime);
    finish();
    return;
  }
  if (manualPause || seatHold) return;
  if (input === "feather") {
    beam = lean(sample, night.calibration);
  } else {
    const goal = keyboardAim();
    const amount = 1 - Math.exp(-dt / .045);
    beam = { x: beam.x + (goal.x - beam.x) * amount, y: beam.y + (goal.y - beam.y) * amount };
  }
  const settling = 1 - Math.exp(-dt / .17);
  steadyBeam = {
    x: steadyBeam.x + (beam.x - steadyBeam.x) * settling,
    y: steadyBeam.y + (beam.y - steadyBeam.y) * settling,
  };
  const variation = Math.hypot(beam.x - steadyBeam.x, beam.y - steadyBeam.y);
  wobble += (variation - wobble) * settling;
  const effect = night.step(dt, beam, input === "feather" ? sample : beam, wallTime);
  if (effect === "finished") {
    finish();
  } else if (effect) {
    lastTick = null;
    playSound(effect);
  }
  const boat = night.boat;
  if (night.storm && night.state === "boat_active" && boat.inside && boat.progress > 0) {
    const second = Math.ceil(boat.hold - boat.progress);
    if (lastTick !== second && second < boat.hold) playSound("tick");
    lastTick = second;
  }
  if (input === "keyboard" && Math.hypot(beam.x, beam.y) < .001) beam = CENTER;
}

function panel(markup, kind = "", transparent = false) {
  ui.overlay.classList.toggle("stage-clear", transparent);
  ui.overlay.hidden = !markup;
  ui.overlay.innerHTML = markup ? '<div class="stage-panel ' + kind + '">' + markup + "</div>" : "";
}

function sessionInfo(kicker, title, copy) {
  text("session-mode", kicker);
  text("session-title", title);
  text("session-copy", copy);
}

function signalLabel(sample) {
  return sample ? "Seat load " + Math.round(sample.rawLoad) + " · Four readings received" : "Waiting for the four-sensor stream";
}

function render(sample) {
  if (screen === "setup") return;
  const calibration = screen === "calibration";
  const activeNight = screen === "night";
  const status = activeNight ? night.state : screen;
  const paused = manualPause || (activeNight && seatHold);
  const activeBoat = activeNight && status === "boat_active";
  const boat = night?.boat;
  ui.hud.hidden = screen === "break";
  ui["play-bottom"].hidden = !activeNight;
  ui.time.parentElement.hidden = !activeNight;
  ui.level.parentElement.hidden = !activeNight || night.storm;
  pauseControl.hidden = restartControl.hidden = !calibration && !activeNight;
  const pauseIcon = asset + (paused ? "i-play" : "i-pause");
  if (ui["pause-icon"].getAttribute("href") !== pauseIcon) ui["pause-icon"].setAttribute("href", pauseIcon);
  ui["live-detail"].hidden = !activeBoat || paused;
  ui["target-detail"].hidden = ui["hold-detail"].hidden = !activeBoat;
  ui.reconnect.hidden = (!calibration && !activeNight) || input !== "feather" || Boolean(feather.port);
  ui.reconnect.disabled = connecting;
  ui["connection-note"].hidden = ui.reconnect.hidden || !connection;
  text("connection-note", connection);
  ui.archive.hidden = screen !== "chart" || history.length < 2;

  const key = [screen, status, manualPause, seatHold, capture?.index, capture?.capturing, capture?.warning, Boolean(sample), Boolean(feather.port),
    chart?.started_at, breakDue].join("|");
  if (key !== displayKey) {
    displayKey = key;
    if (paused) {
      const title = manualPause ? "Watch paused" : sample ? "Settle back into the seat" : "Waiting for the Feather";
      const copy = manualPause ? "Resume when you’re ready." : "The light returns after one second of seated pressure.";
      sessionInfo(modeName(mode), title, copy);
      panel("<h2>" + title + "</h2><p>" + copy + "</p><div class='stage-actions'>"
        + (manualPause ? button("Resume", "pause", "primary", "play") : "") + "</div>");
    } else if (calibration && !sample) {
      sessionInfo("Feather seat", "Connect the seat", "Use the four-sensor stream over USB.");
      panel(captain + "<h2>Waiting for the seat</h2><p>Connect the Feather to begin calibration.</p>");
    } else if (calibration) {
      const pose = capture.pose;
      const copy = capture.warning || poseInstruction(pose);
      const step = "Position " + (capture.index + 1) + " of " + SEAT_POSES.length;
      sessionInfo("Seat calibration", pose.title, copy);
      panel(captain + '<div class="eyebrow">Seat calibration</div><h2>' + pose.title + '</h2><p>' + copy
        + '</p><div class="calibration-step">' + step + " · Hold " + pose.duration / 1000 + ' seconds</div>'
        + '<progress id="pose-progress" max="1" value="0" aria-label="Calibration progress"></progress>'
        + '<div class="signal-note" id="signal-label"></div>'
        + (capture.capturing ? "" : '<div class="stage-actions">' + button("Begin hold", "seat-capture", "primary") + "</div>"));
    } else if (activeNight && status === "ready") {
      const copy = input === "feather" ? "Return to your calibrated centre." : "Release the controls to centre the beam.";
      const layout = night.calibration?.seat_channels;
      sessionInfo(modeName(mode), "Ready to light the lamp", layout ? copy + " " + seatLayoutLabel(layout) : copy);
      panel(captain + "<h2>" + (input === "feather" ? "Sit upright to light the lamp" : "Centre the beam to begin")
        + "</h2><p>" + copy + "</p>", "ready-panel", true);
    } else if (activeNight) {
      panel("");
    } else if (screen === "chart") {
      const mode = modeName(chart.mode);
      sessionInfo(mode, "The captain’s log", "Review the compass chart and download this round.");
      renderChart();
    } else if (screen === "break") {
      sessionInfo("Harbour", "Three nights complete", "Take a break before lighting the lamp again.");
      panel(captain + "<h2>Take a break</h2><p>You’ve finished three nights. Continue when you’re ready.</p>"
        + '<div class="stage-actions">' + button("Back to setup", "break-done", "primary", "home") + "</div>");
    }
  }

  if (calibration && !paused && sample) {
    const progress = document.getElementById("pose-progress");
    progress.value = capture.progress;
    const label = document.getElementById("signal-label");
    const readout = seatSignalLabel(sample);
    if (label.textContent !== readout) label.textContent = readout;
  }
  if (!activeNight) return;
  const remaining = Math.max(0, Math.ceil(ROUND_SECONDS - (night.started === undefined ? 0 : (Date.now() - night.started) / 1000)));
  const longHold = night.storm && activeBoat;
  const holdRemaining = activeBoat ? (Math.ceil((boat.hold - boat.progress) * 10) / 10).toFixed(1) + " s" : "";
  text("time-label", longHold ? "Hold left" : "Time left");
  text("time", longHold ? holdRemaining : Math.floor(remaining / 60) + ":" + String(remaining % 60).padStart(2, "0"));
  text("level", String(night.level));
  text("count-label", night.storm ? "Holds complete" : "Boats guided");
  text("count", night.guided + "/" + night.order.length);
  if (paused) return;
  if (activeBoat) {
    const copy = night.storm ? "Keep the light steady on the icebreaker." : "Sweep the light into the boat’s ring and hold.";
    sessionInfo(modeName(mode), night.storm ? "Guide the icebreaker" : "Boat in the fog", copy);
    text("target", DIRECTION_NAMES[boat.direction.name] + " · " + Math.round(boat.distance * 100) + "%");
    text("hold-time", holdRemaining);
    ui["hold-progress"].value = boat.progress / boat.hold;
    text("live-hint", input === "keyboard" ? "Hold the arrow keys for the bearing, or hold the beam on the ring with a pointer." : "");
  } else if (status === "return_to_neutral") {
    const last = night.events.at(-1);
    const icebreaker = night.storm && night.events.length === night.order.length && night.guided === night.order.length;
    sessionInfo(modeName(mode), last.guided_in ? (icebreaker || !night.storm ? "Guided in" : "Hold complete") : "Lost in the fog",
      night.events.length === night.order.length ? "Updating the harbour chart." : "Return to the lighthouse for the next foghorn.");
  }
}

function frame(now) {
  const dt = clamp((now - previous) / 1000, 0, .05);
  previous = now;
  const sample = signal.fresh(now);
  if (screen === "calibration" && !sample && capture.capturing) capture.cancel();
  if (screen === "night") updateNight(dt, sample, now);
  const paused = manualPause || seatHold;
  if (!paused && !reducedMotion.matches) sceneTime = now;
  if (screen !== "setup" || coverNeedsPaint) {
    const isChart = screen === "chart";
    scene.paint({
      cover: screen === "setup",
      storm: (screen === "setup" ? form.elements.mode.value : isChart ? chart.mode : mode) === "storm_night",
      night: screen === "night" ? night : null,
      beam: screen === "night" ? beam : CENTER,
      wobble: reducedMotion.matches ? 0 : wobble, now: sceneTime,
    });
    coverNeedsPaint = false;
  }
  render(sample);
  requestAnimationFrame(frame);
}

function compassChart(stats) {
  const rose = DIRECTIONS.map(({ name, x, y }) => {
    const px = x * 70;
    const py = -y * 70;
    const bearing = stats[name];
    const size = bearing ? .55 + .55 * (bearing.steadiness ?? 0) / 100 : 0;
    const color = bearing?.guided_in ? "#ae4034" : "#9ab9c4";
    const mark = bearing
      ? '<g transform="translate(' + x * 54 + " " + -y * 54 + ") scale(" + size + ')"><path d="M0-11 6-5v10L3 9h-6l-3-4V-5Z" fill="' + color + '" stroke="#254e62" stroke-width="1.5"/><path d="M-3-3h6v5h-6Z" fill="#fff7e5" stroke="#254e62" stroke-width="1"/></g>'
      : '<circle cx="' + x * 54 + '" cy="' + -y * 54 + '" r="2" fill="#88aab6"/>';
    return '<path d="M0 0 ' + px + ' ' + py + '" stroke="#9cbcc7" stroke-dasharray="2 3"/>' + mark
      + '<text x="' + x * 84 + '" y="' + -y * 85 + '">' + name + "</text>";
  });
  return '<svg class="compass-chart" viewBox="-120 -97 240 194" role="img" aria-label="Compass rose. Larger boats show steadier holds. Full bearing results follow.">'
    + '<path d="M-118 0H118M0-95V95" stroke="#c1d6de"/><circle r="70" fill="none" stroke="#aac6d0"/><circle r="32" fill="none" stroke="#b5cdd5"/>'
    + rose.join("") + '<path d="m0-14 3 11 11 3-11 3-3 11-3-11-11-3 11-3Z" fill="#fff6df" stroke="#254e62" stroke-width="1.25"/></svg>';
}

function renderChart() {
  const { summary, mode: chartMode } = chart;
  const storm = chartMode === "storm_night";
  const stats = [
    [storm ? "Holds complete" : "Boats guided", summary.holds_completed + "/" + (storm ? 3 : 8)],
    ["Mean time to reach", summary.mean_time_to_reach_ms === null ? "—" : (summary.mean_time_to_reach_ms / 1000).toFixed(1) + " s"],
    ["Score", String(summary.score)],
  ];
  const reason = {
    time_limit: "The fog has closed in for the night.",
    restarted: "This night ended when the watch restarted.",
    returned_to_harbour: "This night ended when you returned to harbour.",
    round_complete: "The watch is over.",
  }[summary.end_reason];
  const items = Object.entries(summary.by_direction).filter(([, bearing]) => bearing);
  const detail = items.length ? '<details><summary>Results by bearing</summary><table><thead><tr><th scope="col">Bearing</th><th scope="col">Reach</th><th scope="col">Steadiness</th><th scope="col">Held</th></tr></thead><tbody>'
    + items.map(([name, bearing]) => '<tr><th scope="row">' + name + "</th><td>" + Math.round(bearing.reach * 100) + "%</td><td>"
      + (bearing.steadiness === null ? "—" : Math.round(bearing.steadiness) + "%") + "</td><td>" + bearing.guided_in + "/" + bearing.attempts + "</td></tr>").join("")
    + "</tbody></table></details>" : "";
  const actions = '<div class="stage-actions chart-actions">'
    + (breakDue ? button("Take a break", "break", "primary") : button("Back to setup", "home", "primary", "home"))
    + button("JSON", "json", "secondary", "download") + button("CSV", "csv", "secondary", "download") + "</div>";
  panel(captain + "<h2>Harbour chart</h2><p>" + reason + "</p>" + compassChart(summary.by_direction)
    + '<div class="chart-key"><span><i class="guided"></i> ' + (storm ? "Hold completed" : "Guided in")
    + '</span><span><i></i> Attempted</span><span>Larger boats held steadier</span></div>'
    + '<dl class="result-stats">' + stats.map(([name, value]) => "<div><dt>" + name + "</dt><dd>" + value + "</dd></div>").join("")
    + "</dl>" + actions + detail, "beacon-chart");
  ui["saved-round"].replaceChildren(...history.map((log, index) => {
    const label = new Date(log.started_at).toLocaleString([], { dateStyle: "short", timeStyle: "medium" });
    const option = new Option(modeName(log.mode) + " · " + label + " · " + log.player_id, String(index));
    option.selected = log === chart;
    return option;
  }));
}

function download(type) {
  if (!chart) return;
  const content = type === "json" ? JSON.stringify(chart, null, 2) : logAsCsv(chart);
  const url = URL.createObjectURL(new Blob([content], { type: type === "json" ? "application/json" : "text/csv" }));
  const link = document.createElement("a");
  const safePlayer = chart.player_id.replace(/[^a-z0-9_-]/gi, "_") || "guest";
  link.href = url;
  link.download = "beacon_" + safePlayer + "_" + chart.started_at.replace(/[:.]/g, "-") + "." + type;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function unlockAudio() {
  if (muted || !window.AudioContext) return;
  audio ??= new AudioContext();
  if (audio.state === "suspended") audio.resume().catch(() => {});
}

function paintSound() {
  const label = muted ? "Unmute sound" : "Mute sound";
  ui.sound.setAttribute("aria-pressed", muted);
  ui.sound.setAttribute("aria-label", label);
  ui.sound.title = label;
  ui["sound-icon"].setAttribute("href", asset + (muted ? "i-muted" : "i-sound"));
}

function playSound(effect) {
  if (!audio || audio.state !== "running" || muted) return;
  const voice = (frequency, duration, volume, type, delay = 0) => {
    const start = audio.currentTime + delay;
    const oscillator = audio.createOscillator();
    const envelope = audio.createGain();
    oscillator.type = type;
    oscillator.frequency.value = frequency;
    envelope.gain.setValueAtTime(.001, start);
    envelope.gain.exponentialRampToValueAtTime(volume, start + .015);
    envelope.gain.exponentialRampToValueAtTime(.001, start + duration);
    oscillator.connect(envelope).connect(audio.destination);
    oscillator.start(start);
    oscillator.stop(start + duration);
  };
  if (effect === "foghorn") {
    voice(110, .69, .15, "triangle");
    voice(164.8, .58, .06, "sine", .04);
  } else if (effect === "bell") {
    voice(587, .45, .10, "sine");
    voice(880, .62, .07, "sine", .06);
  } else if (effect === "tick") voice(510, .085, .035, "sine");
}

function pointerAim(event) {
  const { left, top } = ui.playfield.getBoundingClientRect();
  const map = scene.map;
  aim = withinRange((event.clientX - left - map.x) / map.radius, (top + map.y - event.clientY) / map.radius);
}

form.addEventListener("change", setupChanged);
form.addEventListener("submit", event => {
  event.preventDefault();
  unlockAudio();
  input = form.elements.input.value;
  mode = form.elements.mode.value;
  stormHold = clamp(ui["storm-hold"].valueAsNumber || STORM_HOLD.default, STORM_HOLD.min, STORM_HOLD.max);
  player = ui.player.value.trim() || "guest";
  writeLocal("player", ui.player.value.trim());
  night = null;
  restart();
  ui.stage.focus({ preventScroll: true });
  if (matchMedia("(max-width: 830px)").matches) ui.stage.scrollIntoView({ block: "start" });
  if (input === "feather") connect();
});

ui.disconnect.addEventListener("click", async () => {
  ui.disconnect.disabled = true;
  await feather.disconnect();
  signal.reset();
  ui.disconnect.disabled = false;
  setupChanged();
});
ui.sound.addEventListener("click", () => {
  muted = !muted;
  if (!muted) unlockAudio();
  writeLocal("muted", muted);
  paintSound();
});
ui.help.addEventListener("click", () => {
  togglePause(true);
  ui["help-dialog"].showModal();
});
for (const control of ui["help-dialog"].querySelectorAll("button")) {
  control.addEventListener("click", () => ui["help-dialog"].close());
}

const actions = {
  home, restart, pause: () => togglePause(), connect,
  "seat-capture": () => {
    if (screen === "calibration" && !manualPause && signal.fresh()) capture.begin();
  },
  json: () => download("json"), csv: () => download("csv"),
  "last-chart": () => { chart = history[0]; show("chart"); },
  break: () => show("break"),
  "break-done": () => {
    roundsSinceBreak = 0;
    breakDue = false;
    night = null;
    manualPause = false;
    seatHold = false;
    show("setup");
    setupChanged();
  },
};
document.addEventListener("click", event => {
  const action = event.target.closest("[data-action]")?.dataset.action;
  actions[action]?.();
});
ui["saved-round"].addEventListener("change", () => {
  chart = history[Number(ui["saved-round"].value)];
  renderChart();
});

document.addEventListener("keydown", event => {
  if (ui["help-dialog"].open || screen === "setup" || screen === "break") return;
  if (event.target.matches("input, select, textarea")) return;
  if (input === "keyboard" && screen === "night" && !manualPause && arrows.has(event.key)) {
    event.preventDefault();
    keys.add(event.key);
  } else if (event.code === "Space" && (screen === "night" || screen === "calibration")) {
    event.preventDefault();
    if (!event.repeat) togglePause();
  } else if (!event.repeat && event.key === "Escape") {
    event.preventDefault();
    home();
  } else if (!event.repeat && event.key.toLowerCase() === "r" && (screen === "night" || screen === "calibration")) {
    event.preventDefault();
    restart();
  }
});
document.addEventListener("keyup", event => keys.delete(event.key));
window.addEventListener("blur", clearAim);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) togglePause(true);
});
ui.playfield.addEventListener("pointerdown", event => {
  if (screen !== "night" || input !== "keyboard" || pointerId !== null || manualPause
      || night.state === "ready" || event.button !== 0 || event.target.closest("button, .stage-panel")) return;
  pointerId = event.pointerId;
  ui.playfield.setPointerCapture(pointerId);
  pointerAim(event);
});
ui.playfield.addEventListener("pointermove", event => {
  if (event.pointerId === pointerId) pointerAim(event);
});
for (const eventName of ["pointerup", "pointercancel", "lostpointercapture"]) {
  ui.playfield.addEventListener(eventName, event => {
    if (event.pointerId === pointerId) {
      pointerId = null;
      aim = CENTER;
    }
  });
}

ui.player.value = readLocal("player", "");
ui["last-chart"].hidden = !history.length;
new ResizeObserver(() => { coverNeedsPaint = true; }).observe(ui.ocean);
setupChanged();
paintSound();
requestAnimationFrame(frame);

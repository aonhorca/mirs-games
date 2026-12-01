import { Voyage, VOYAGE_SECONDS, DOCK_SECONDS, clamp, logAsCsv } from "./game.mjs";
import { SeatSignal, PoseCapture, makeCalibration, seatLean, seatPosition, seated, smoothSeatPosition } from "./input.mjs";
import { FeatherPort, parseFsrSample, serialAccessProblem } from "../../shared/feather-port.mjs";
import { Ocean } from "./ocean.mjs";

const byId = id => document.getElementById(id);
const icon = name => '<svg aria-hidden="true"><use href="../../shared/assets/icons.svg#i-' + name + '"/></svg>';
const captain = '<svg class="stage-captain" aria-hidden="true"><use href="../../shared/assets/icons.svg#captain"/></svg>';
const button = (label, action, style = "secondary", glyph = "") =>
  '<button type="button" class="' + style + '" data-action="' + action + '">' + (glyph ? icon(glyph) : "") + label + "</button>";

const ui = Object.fromEntries([
  "cover", "playfield", "ocean", "stage-overlay", "hud-level", "hud-distance", "hud-cargo", "pause-icon",
  "touch-left", "touch-right", "setup-card", "setup-form", "session-card", "session-eyebrow", "session-heading",
  "session-copy", "session-detail", "player", "start-button", "connection-msg", "help-button", "help-dialog",
  "sound-button", "sound-icon", "log-button", "brand-home", "break-note", "disconnect-button"
].map(id => [id.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase()), byId(id)]));

const quadrants = ["FL", "FR", "BL", "BR"];
const ocean = new Ocean(ui.ocean);
const pauseControl = ui.pauseIcon.closest("button");
const restartControl = ui.playfield.querySelector('[data-action="restart"]');
const signal = new SeatSignal();
const feather = new FeatherPort(parseFsrSample);
const keys = new Set();
const touches = new Map();
const poses = [
  { title: "Sit upright", copy: "Sit still with your normal weight on the seat.", seconds: 3 },
  { title: "Lean left", copy: "Shift as far left as feels comfortable, then hold there.", seconds: 2 },
  { title: "Lean right", copy: "Shift as far right as feels comfortable, then hold there.", seconds: 2 }
];

function readLocal(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem("slipstream:" + key)) ?? fallback;
  } catch {
    return fallback;
  }
}

function writeLocal(key, value) {
  try {
    localStorage.setItem("slipstream:" + key, JSON.stringify(value));
  } catch {
    // The current voyage and its exports still work with storage disabled.
  }
}

let phase = "home";
let mode = ui.setupForm.elements.mode.value;
let player = "guest";
let keyboardX = 0.5;
let seatX = 0.5;
let voyage = null;
let calibration = null;
let poseIndex = 0;
let poseResults = [];
let capture = null;
let calibrationError = "";
let readySince = null;
let pause = null;
let chart = null;
let completedRuns = 0;
let lastRun = readLocal("last", null);
let connecting = false;
let connectionMessage = "";
let muted = readLocal("muted", false);
let audio = null;
let wasInWake = false;
let lastWakeSound = -Infinity;
let displayKey = "";
let previousFrame = performance.now();

ui.player.value = readLocal("player", "");
ui.logButton.hidden = !lastRun;
paintSound();
updateStart();

function setPhase(next) {
  phase = next;
  displayKey = "";
  const home = phase === "home";
  ui.cover.hidden = !home;
  ui.playfield.hidden = home;
  ui.setupCard.hidden = !home;
  ui.sessionCard.hidden = home;
  ui.logButton.hidden = !home || !lastRun;
  pauseControl.hidden = phase === "results";
  restartControl.hidden = phase === "results" && (!voyage || completedRuns >= 3);
  ui.touchLeft.hidden = ui.touchRight.hidden = mode !== "keyboard" || !["sailing", "docking"].includes(phase);
  if (home) updateStart();
  else {
    if (!ocean.width) ocean.measure();
    if (phase === "results") ocean.render(voyage, voyage?.x ?? .5);
    renderInterface(performance.now());
  }
}

function updateStart() {
  ui.startButton.disabled = connecting;
  const label = ui.startButton.querySelector("span");
  if (mode === "keyboard") label.textContent = "Start voyage";
  else if (connecting) label.textContent = "Connecting…";
  else label.textContent = feather.port ? "Calibrate seat" : "Connect Feather";
  ui.breakNote.hidden = completedRuns < 3;
  ui.disconnectButton.hidden = mode !== "seat" || !feather.port || connecting;
  ui.connectionMsg.hidden = mode !== "seat" || !connectionMessage;
  ui.connectionMsg.textContent = connectionMessage;
}

function selectMode() {
  mode = ui.setupForm.elements.mode.value;
  connectionMessage = mode === "seat" ? serialAccessProblem() : "";
  updateStart();
}

async function connectFeather(reconnect = false) {
  if (connecting) return false;
  connecting = true;
  connectionMessage = "";
  displayKey = "";
  updateStart();
  try {
    if (reconnect && feather.port) {
      await feather.disconnect();
      signal.reset();
    }
    await feather.connect(
      sample => onSeatSignal(signal.ingest(sample)),
      () => {
        signal.reset();
        connectionMessage = "The Feather disconnected. Attach it and reconnect to continue.";
        displayKey = "";
        updateStart();
      }
    );
    return Boolean(feather.port);
  } catch (error) {
    connectionMessage = error.name === "NotFoundError"
      ? "No port selected. Connect the Feather with a USB data cable and select its serial port."
      : error.message;
    return false;
  } finally {
    connecting = false;
    displayKey = "";
    updateStart();
  }
}

async function start(event) {
  event.preventDefault();
  if (phase !== "home" || connecting) return;
  unlockAudio();
  player = ui.player.value.trim() || "guest";
  writeLocal("player", ui.player.value.trim());
  if (mode === "seat") {
    const connected = feather.port || await connectFeather();
    if (!connected || phase !== "home" || mode !== "seat") return;
  }
  startSession();
}

function startSession() {
  if (completedRuns >= 3) completedRuns = 0;
  keys.clear();
  touches.clear();
  chart = null;
  voyage = null;
  pause = null;
  calibration = null;
  keyboardX = .5;
  seatX = .5;
  wasInWake = false;
  lastWakeSound = -Infinity;
  connectionMessage = "";
  if (mode === "seat") {
    resetPoses();
    setPhase("calibrate");
  } else enterReady();
  if (ui.playfield.getBoundingClientRect().top < 0) {
    ui.playfield.scrollIntoView({ block: "start", behavior: "instant" });
  }
  const captureButton = ui.stageOverlay.querySelector('[data-action="capture"]');
  captureButton?.focus({ preventScroll: true });
}

function resetPoses() {
  poseIndex = 0;
  poseResults = [];
  capture = null;
  calibrationError = "";
}

function enterReady() {
  readySince = null;
  setPhase("ready");
}

function onSeatSignal(sample) {
  if (phase !== "calibrate" || !capture) return;
  const result = capture.add(sample);
  if (!result) return;
  capture = null;
  poseResults.push(result);
  if (poseIndex < poses.length - 1) {
    poseIndex++;
    displayKey = "";
    return;
  }

  calibration = makeCalibration(...poseResults);
  if (calibration) enterReady();
  else {
    resetPoses();
    calibrationError = "Use a distinct lean on each side of your upright position. Try the three holds again.";
    displayKey = "";
  }
}

function beginVoyage() {
  const bestLevel = readLocal("best", []).find(record => record.player === player && record.mode === mode)?.level ?? 0;
  voyage = new Voyage({ player, mode, calibration, bestLevel, onEvent: playSound });
  setPhase("sailing");
  playSound("depart");
}

function goHome() {
  if (phase === "home") return;
  if (voyage && voyage.status !== "ended") saveVoyage("returned_to_harbour");
  keys.clear();
  touches.clear();
  pause = null;
  voyage = null;
  chart = null;
  setPhase("home");
  ui.startButton.focus({ preventScroll: true });
}

function restart() {
  if (phase === "home") return;
  if (phase === "results" && (!voyage || completedRuns >= 3)) {
    goHome();
    return;
  }
  if (voyage && voyage.status !== "ended") saveVoyage("restarted");
  if (completedRuns >= 3 && chart === null) {
    chart = lastRun;
    setPhase("results");
    return;
  }
  startSession();
}

function saveVoyage(reason) {
  voyage.finish(reason);
  const log = voyage.log();
  const scores = readLocal("best", []);
  const previous = scores.find(record => record.player === player && record.mode === mode);
  const record = { player, mode, level: Math.max(previous?.level ?? 0, log.summary.max_level) };
  writeLocal("best", [record, ...scores.filter(score => score !== previous)].slice(0, 32));
  lastRun = log;
  writeLocal("last", log);
  completedRuns++;
  return log;
}

function finishVoyage() {
  chart = saveVoyage(voyage.endReason);
  setPhase("results");
}

function position(now, dt = 0) {
  if (mode === "seat") {
    const sample = signal.fresh(now);
    if (dt > 0 && calibration && seated(sample, calibration)) {
      seatX = smoothSeatPosition(seatX, seatPosition(sample, calibration), dt);
    }
    return seatX;
  }
  const steering = Number(keys.has("ArrowRight") || [...touches.values()].includes(1)) -
    Number(keys.has("ArrowLeft") || [...touches.values()].includes(-1));
  keyboardX = clamp(keyboardX + steering * dt * .62, 0, 1);
  return keyboardX;
}

function pauseGame(manual = true) {
  if (!["sailing", "docking", "ready", "calibrate"].includes(phase)) return;
  pause = { previous: phase, manual, goodSince: null };
  if (capture) capture.reset();
  voyage?.resetDockHold();
  keys.clear();
  touches.clear();
  setPhase("paused");
}

function pauseToggle() {
  if (phase === "paused") {
    if (!pause.manual) {
      pause.manual = true;
      pause.goodSince = null;
      displayKey = "";
      return;
    }
    if (pause.previous === "calibrate") {
      capture = null;
      setPhase("calibrate");
    } else if (pause.previous === "ready") enterReady();
    else {
      pause.manual = false;
      pause.goodSince = null;
      displayKey = "";
    }
  } else pauseGame();
}

function frame(now) {
  const dt = Math.min(.05, Math.max(0, (now - previousFrame) / 1000));
  previousFrame = now;
  const sample = signal.fresh(now);
  const hasSeat = mode === "keyboard" || (calibration && seated(sample, calibration));
  let displayX = voyage?.x ?? .5;

  if (phase === "calibrate") {
    if (capture && !sample && capture.progress) capture.reset();
  } else if (phase === "ready") {
    displayX = position(now, dt);
    const ready = mode === "keyboard" || (hasSeat && Math.abs(seatLean(sample, calibration)) < .15);
    if (ready) readySince ??= now;
    else readySince = null;
    if (readySince !== null && now - readySince >= 3000) beginVoyage();
  } else if (phase === "sailing" || phase === "docking") {
    if (!hasSeat) pauseGame(false);
    else {
      displayX = position(now, dt);
      voyage.tick(dt, displayX, mode === "seat" ? sample.cop : 2 * displayX - 1);
      if (voyage.status === "ended") finishVoyage();
      else if (phase !== voyage.status) setPhase(voyage.status);
      if (voyage.inWake && !wasInWake && now - lastWakeSound > 1350) {
        playSound("wake");
        lastWakeSound = now;
      }
      wasInWake = voyage.inWake;
    }
  } else if (phase === "paused" && !pause.manual && !ui.helpDialog.open) {
    if (hasSeat) pause.goodSince ??= now;
    else pause.goodSince = null;
    const wait = mode === "seat" ? 4000 : 3000;
    if (pause.goodSince !== null && now - pause.goodSince >= wait) {
      if (pause.previous === "sailing") voyage.resetApproach();
      const next = pause.previous;
      pause = null;
      setPhase(next);
    }
  }

  if (phase !== "home") {
    if (phase !== "results" || displayKey === "") ocean.render(voyage, displayX);
    renderInterface(now);
  }
  requestAnimationFrame(frame);
}

function statusPanel(eyebrow, heading, copy, detail = "") {
  ui.sessionEyebrow.textContent = eyebrow;
  ui.sessionHeading.textContent = heading;
  ui.sessionCopy.textContent = copy;
  ui.sessionDetail.innerHTML = detail;
}

function overlay(content, { clear = false, kind = "" } = {}) {
  ui.stageOverlay.hidden = !content;
  ui.stageOverlay.classList.toggle("stage-clear", clear);
  ui.stageOverlay.innerHTML = content ? '<div class="stage-panel ' + kind + '">' + content + "</div>" : "";
}

function progressMeter() {
  return '<div><div class="field-label">Steering position</div><div class="meter" role="meter" aria-label="Steering position" aria-valuemin="0" aria-valuemax="100" aria-valuenow="50"><div class="meter-dot"></div></div><div class="meter-labels"><span>Left</span><span>Centre</span><span>Right</span></div></div>';
}

function setMeter(x) {
  const meter = ui.sessionDetail.querySelector(".meter");
  if (!meter) return;
  const value = Math.round(x * 100);
  meter.firstElementChild.style.left = value + "%";
  meter.setAttribute("aria-valuenow", value);
}

function renderInterface(now) {
  const sample = signal.fresh(now);
  const noSignal = !sample && mode === "seat";
  const countdown = readySince === null ? 0 : Math.max(1, 3 - Math.floor((now - readySince) / 1000));
  const restoreWait = mode === "seat" ? 1000 : 0;
  const resumeAfter = pause?.goodSince == null ? -1 : now - pause.goodSince - restoreWait;
  const resumeCount = resumeAfter < 0 ? 0 : Math.max(1, 3 - Math.floor(resumeAfter / 1000));
  const key = [phase, poseIndex, Boolean(capture), capture?.message, calibrationError, noSignal, countdown, pause?.manual, resumeCount, connecting, Boolean(feather.port), connectionMessage].join("|");
  if (key !== displayKey) {
    displayKey = key;
    ui.pauseIcon.setAttribute("href", phase === "paused" ? "../../shared/assets/icons.svg#i-play" : "../../shared/assets/icons.svg#i-pause");
    if (phase === "calibrate") {
      const pose = poses[poseIndex];
      const active = capture ? '<progress id="pose-progress" max="1" value="0" aria-label="Hold progress"></progress>' : "";
      const action = noSignal
        ? button(connecting ? "Connecting…" : "Reconnect Feather", "reconnect", "primary", "usb")
        : capture ? "" : button("Start " + pose.seconds + "-second hold", "capture", "primary");
      const copy = noSignal
        ? feather.port ? "USB port open. Waiting for four seat readings at 115200 baud." : "Connect the four-sensor seat Feather."
        : calibrationError || capture?.message || pose.copy + (capture ? " Keep holding." : "");
      overlay(captain + '<div class="eyebrow">Calibrate the seat · ' + (poseIndex + 1) + '/3</div><h2>' + pose.title +
        '</h2><p>' + copy + "</p>" + active + '<div class="stage-actions">' + action + "</div>");
      statusPanel("Feather seat", "Seat calibration", "Choose a comfortable range. Start each timed hold when you are in position.",
        '<div class="session-info"><div><div class="field-label">Signal</div><div id="signal-status" class="session-note"></div></div>' +
        (capture ? button("Reset calibration", "reset-poses") : "") + "</div>");
    } else if (phase === "ready") {
      overlay(captain + '<div class="eyebrow">Ready to depart</div><h2>' + (countdown ? "Set sail!" : "Sit upright to set sail") +
        '</h2>' + (countdown ? '<div class="stage-timer" aria-label="' + countdown + '">' + countdown + "</div>" : '<p>' +
          (noSignal ? "Waiting for the Feather." : "Return to your neutral position to start the countdown.") + "</p>") +
        (!feather.port && noSignal ? '<div class="stage-actions">' + button("Reconnect Feather", "reconnect", "primary", "usb") + "</div>" : ""), { kind: "countdown-panel" });
      statusPanel("Ready to depart", mode === "seat" ? "Feather seat" : "Keyboard", mode === "seat"
        ? "Stay upright through the three-second countdown." : "Use the arrow keys or the steer buttons once the voyage begins.", progressMeter());
    } else if (phase === "sailing" || phase === "docking") {
      const dock = phase === "docking";
      overlay(dock ? captain + '<div class="eyebrow">Lighthouse stop</div><h2>Time to moor</h2><p>Hold inside the ring.</p><progress id="dock-progress" max="' +
        DOCK_SECONDS + '" value="0" aria-label="Docking hold"></progress>' : "", { clear: dock, kind: dock ? "compact" : "" });
      statusPanel(dock ? "Lighthouse stop" : "On the water", dock ? "Hold steady" : "Underway",
        dock ? "Keep the tugboat inside the mooring ring for five continuous seconds." : "Line up the tugboat with the next open channel.",
        '<div class="session-info"><div><div class="field-label">Time remaining</div><div class="time-display" id="session-time"></div></div>' + progressMeter() +
        '<div class="session-note" id="sailing-note"></div></div>');
    } else if (phase === "paused") {
      const title = pause.manual ? "Voyage paused" : resumeCount ? "Back aboard" : noSignal ? "Feather signal lost" : "Return to the seat";
      const text = pause.manual ? "Continue when you’re ready." : resumeCount ? "Hold steady while we get underway." :
        noSignal ? "Check the USB connection and sensor stream." : "Settle back onto the seat to start the countdown.";
      const actions = [
        pause.manual ? button("Resume", "pause", "primary", "play") : "",
        !feather.port && noSignal ? button(connecting ? "Connecting…" : "Reconnect Feather", "reconnect", "secondary", "usb") : "",
        button("Harbour", "home", "secondary", "home")
      ];
      overlay('<div class="eyebrow">On hold</div><h2>' + title + '</h2><p>' + text + "</p>" +
        (resumeCount ? '<div class="stage-timer" aria-label="' + resumeCount + '">' + resumeCount + "</div>" : "") +
        '<div class="stage-actions">' + actions.join("") + "</div>");
      statusPanel("On hold", "Paused", pause.manual ? "Press Space or Resume to continue." : text,
        noSignal && connectionMessage ? '<div class="session-note" id="pause-note"></div>' : "");
      const note = byId("pause-note");
      if (note) note.textContent = connectionMessage;
    } else if (phase === "results") {
      const reason = chart.summary.end_reason;
      const descriptions = {
        cargo_lost: "The last crate slipped overboard.",
        time_limit: "Your three-minute voyage has ended.",
        restarted: "This voyage ended when you restarted.",
        returned_to_harbour: "You returned to the harbour."
      };
      overlay(captain + '<div class="eyebrow">The captain’s log</div><h2>Voyage chart</h2><p>' +
        (descriptions[reason] ?? "Your voyage is complete.") + "</p>" + chartMarkup(chart) +
        (completedRuns >= 3 ? '<p class="result-break">Take a break before your next voyage.</p>' : "") +
        '<div class="stage-actions chart-actions">' +
        (completedRuns < 3 && voyage ? button("Sail again", "restart", "primary", "anchor") : button("Harbour", "home", "primary", "home")) +
        button("JSON", "json", "secondary", "download") + button("CSV", "csv", "secondary", "download") + "</div>", { kind: "voyage-chart" });
      statusPanel("Back in harbour", "Run recorded", "Download the row crossings, docking holds, and summary for your results.",
        '<div class="session-info"><div class="session-note" id="result-player"></div>' + button("Return to harbour", "home", "secondary", "home") + "</div>");
      byId("result-player").textContent = "Player: " + chart.player_id;
    }
  }

  const cargo = voyage?.cargo ?? 3;
  setText(ui.hudLevel, voyage?.level ?? 0);
  setText(ui.hudDistance, voyage?.distance ?? 0);
  setText(ui.hudCargo, cargo + "/3");
  for (const [index, crate] of [...ui.hudCargo.parentElement.querySelectorAll("svg")].entries()) {
    crate.classList.toggle("lost", index >= cargo);
  }

  const poseProgress = byId("pose-progress");
  if (poseProgress) poseProgress.value = capture?.progress ?? 0;
  const signalStatus = byId("signal-status");
  if (signalStatus && sample) {
    const readings = quadrants.map((name, index) => name + " " + sample.quadrants[index]);
    const saturated = quadrants.filter((name, index) => sample.quadrants[index] === 4095);
    setText(signalStatus, readings.join(" · ") + (saturated.length ? " · " + saturated.join(", ") + " at the sensor limit." : ""));
  } else if (signalStatus) {
    setText(signalStatus, connectionMessage || (feather.port ? "USB connected · Waiting for four channels" : "USB serial · 115200 baud"));
  }
  const sessionTime = byId("session-time");
  if (sessionTime) {
    const remaining = Math.max(0, Math.ceil(VOYAGE_SECONDS - voyage.elapsed));
    setText(sessionTime, Math.floor(remaining / 60) + ":" + String(remaining % 60).padStart(2, "0"));
    const note = byId("sailing-note");
    setText(note, phase === "docking" ? Math.min(DOCK_SECONDS, voyage.dock.hold).toFixed(1) + " / 5.0 seconds held"
      : voyage.inWake ? "In the wake · 2× distance" : "The next lighthouse opens every 10 rows.");
  }
  const dockProgress = byId("dock-progress");
  if (dockProgress) dockProgress.value = voyage.dock.hold;
  setMeter(phase === "ready" ? position(now) : voyage?.x ?? .5);
}

function setText(element, value) {
  const text = String(value);
  if (element.textContent !== text) element.textContent = text;
}

function chartMarkup(log) {
  const stats = log.summary;
  const closes = log.events.slice(-25);
  const route = [{ boat_x: .5 }, ...closes].map((event, index) => {
    const y = 73 - (index / Math.max(1, closes.length)) * 60;
    return (41 + event.boat_x * 256).toFixed(1) + "," + y.toFixed(1);
  });
  const stop = route.at(-1).split(",");
  const percent = fraction => fraction == null ? "—" : Math.round(fraction * 100) + "%";
  const items = [
    ["Distance north", stats.distance], ["Narrowest gap", percent(stats.narrowest_channel_passed)], ["Time in wake", Math.round(stats.wake_percent) + "%"],
    ["Bumps left", stats.bumps_left], ["Bumps right", stats.bumps_right], ["Rows passed", stats.rows_passed]
  ];
  return '<div class="chart-map"><svg viewBox="0 0 344 87" role="img" aria-label="Your route north">' +
    '<path d="M55 0v87m58-87v87m58-87v87m58-87v87m58-87v87M0 22h344M0 43h344M0 65h344" stroke="#a5c2cc" stroke-width=".7" stroke-dasharray="2 4"/>' +
    '<path d="M0 0h44l7 9-3 14 15 7-7 15-15 2-10 16-16 4L0 62Zm344 0h-57l-8 16 6 9 15 5 5 14-12 13 8 16 24 4 19-10Z" fill="#f5f4e6" stroke="#89adb9"/>' +
    '<polyline points="' + route.join(" ") + '" fill="none" stroke="#a14136" stroke-width="2.2" stroke-dasharray="3 4" stroke-linecap="round"/>' +
    '<circle cx="' + stop[0] + '" cy="' + stop[1] + '" r="4.5" fill="#a14136" stroke="#fff7e5" stroke-width="1.5"/></svg><span>Frozen strait</span></div>' +
    '<dl class="result-stats">' + items.map(([name, item]) => '<div><dt>' + name + '</dt><dd>' + item + '</dd></div>').join("") + "</dl>";
}

function download(type) {
  if (!chart) return;
  const content = type === "json" ? JSON.stringify(chart, null, 2) : logAsCsv(chart);
  const mime = type === "json" ? "application/json" : "text/csv";
  const url = URL.createObjectURL(new Blob([content], { type: mime + ";charset=utf-8" }));
  const link = document.createElement("a");
  const safePlayer = chart.player_id.replace(/[^a-z0-9_-]/gi, "_") || "guest";
  link.href = url;
  link.download = "slipstream_" + safePlayer + "_" + chart.started_at.replace(/[:.]/g, "-") + "." + type;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function paintSound() {
  ui.soundButton.setAttribute("aria-pressed", muted);
  const label = muted ? "Unmute sound" : "Mute sound";
  ui.soundButton.title = label;
  ui.soundButton.setAttribute("aria-label", label);
  ui.soundIcon.setAttribute("href", muted ? "../../shared/assets/icons.svg#i-muted" : "../../shared/assets/icons.svg#i-sound");
}

function unlockAudio() {
  if (muted || !window.AudioContext) return;
  audio ??= new AudioContext();
  if (audio.state === "suspended") audio.resume().catch(() => {});
}

function playSound(event) {
  if (!audio || audio.state !== "running" || muted) return;
  const now = audio.currentTime;
  const voice = (start, end, duration, volume, type = "sine") => {
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(start, now);
    oscillator.frequency.exponentialRampToValueAtTime(end, now + duration);
    gain.gain.setValueAtTime(.001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + .04);
    gain.gain.exponentialRampToValueAtTime(.001, now + duration);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(now);
    oscillator.stop(now + duration);
  };
  if (event === "bump" || event === "wake") {
    const duration = event === "bump" ? .31 : .24;
    const buffer = audio.createBuffer(1, Math.floor(duration * audio.sampleRate), audio.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const noise = audio.createBufferSource();
    const filter = audio.createBiquadFilter();
    const gain = audio.createGain();
    noise.buffer = buffer;
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(event === "bump" ? 1450 : 650, now);
    filter.frequency.exponentialRampToValueAtTime(190, now + duration);
    gain.gain.setValueAtTime(event === "bump" ? .19 : .08, now);
    gain.gain.exponentialRampToValueAtTime(.001, now + duration);
    noise.connect(filter).connect(gain).connect(audio.destination);
    noise.start(now);
  } else if (event === "dock" || event === "docked" || event === "depart") {
    voice(event === "docked" ? 247 : 196, 192, .46, .12, "triangle");
    voice(295, 283, .38, .07, "triangle");
  } else if (event === "double" || event === "rescue") voice(500, 655, .19, .045);
  else if (event === "pass") voice(390, 465, .14, .035);
}

ui.setupForm.addEventListener("submit", start);
ui.setupForm.addEventListener("change", event => {
  if (event.target.name === "mode") selectMode();
});
ui.disconnectButton.addEventListener("click", async () => {
  ui.disconnectButton.disabled = true;
  await feather.disconnect();
  signal.reset();
  connectionMessage = "";
  ui.disconnectButton.disabled = false;
  updateStart();
});
ui.brandHome.addEventListener("click", goHome);
ui.logButton.addEventListener("click", () => {
  if (!lastRun) return;
  if (voyage && voyage.status !== "ended") saveVoyage("returned_to_harbour");
  voyage = null;
  chart = lastRun;
  setPhase("results");
});
ui.soundButton.addEventListener("click", () => {
  muted = !muted;
  writeLocal("muted", muted);
  if (!muted) unlockAudio();
  paintSound();
});
ui.helpButton.addEventListener("click", () => {
  if (phase === "paused" && !pause.manual) pauseToggle();
  else pauseGame();
  ui.helpDialog.querySelector(".dialog-done").textContent = phase === "home" ? "Back to harbour" : "Back to voyage";
  ui.helpDialog.showModal();
});
for (const control of ui.helpDialog.querySelectorAll("button")) control.addEventListener("click", () => ui.helpDialog.close());

document.addEventListener("click", event => {
  const control = event.target.closest("[data-action]");
  if (!control) return;
  unlockAudio();
  const action = control.dataset.action;
  if (action === "home") goHome();
  else if (action === "restart") restart();
  else if (action === "pause") pauseToggle();
  else if (action === "json" || action === "csv") download(action);
  else if (action === "reconnect") connectFeather(true);
  else if (action === "capture" && phase === "calibrate" && signal.fresh()) {
    capture = new PoseCapture(poses[poseIndex].seconds * 1000, poseResults[0], poseResults[1]);
    calibrationError = "";
    displayKey = "";
  } else if (action === "reset-poses") {
    resetPoses();
    displayKey = "";
  }
});

document.addEventListener("keydown", event => {
  if (phase === "home" || ui.helpDialog.open || event.target.closest("input, textarea, [contenteditable]")) return;
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
    if (mode === "keyboard" && ["docking", "sailing"].includes(phase)) {
      event.preventDefault();
      keys.add(event.key);
    }
    return;
  }
  if (event.repeat) return;
  if (event.code === "Space" && phase !== "results") {
    event.preventDefault();
    pauseToggle();
  } else if (event.key === "Escape") goHome();
  else if (event.key.toLowerCase() === "r" && phase !== "calibrate") restart();
});
document.addEventListener("keyup", event => keys.delete(event.key));
window.addEventListener("blur", () => {
  keys.clear();
  touches.clear();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) pauseGame();
});
for (const control of document.querySelectorAll("[data-steer]")) {
  control.addEventListener("pointerdown", event => {
    if (!["sailing", "docking"].includes(phase)) return;
    const direction = Number(control.dataset.steer);
    control.setPointerCapture(event.pointerId);
    touches.set(event.pointerId, direction);
    keyboardX = clamp(keyboardX + direction * .025, 0, 1);
  });
  for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) {
    control.addEventListener(event, pointer => touches.delete(pointer.pointerId));
  }
  control.addEventListener("click", event => {
    if (event.detail === 0 && mode === "keyboard" && ["sailing", "docking"].includes(phase)) {
      keyboardX = clamp(keyboardX + Number(control.dataset.steer) * .04, 0, 1);
    }
  });
}
requestAnimationFrame(frame);

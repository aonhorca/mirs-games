import {
  DROPOUT_MS, GRIP_FILTER_MS, GripCalibration, ModuleInput, gripPercent,
} from "../quayside/input.mjs";
import { recentGripCalibration, saveGripCalibration } from "../../shared/grip-profile.mjs";
import { CATCH_LIMIT, FISH, HaulRound, ROUND_MS, practiceBand } from "./game.mjs";
import { IceScene } from "./scene.mjs";
import {
  OUTCOMES, catchCount, downloadPlot, downloadRound, loadRounds, plotFight, saveRound, startingLevel,
} from "./results.mjs";

const $ = id => document.getElementById(id);
const stage = $("stage");
const fullscreen = stage.querySelector(".fullscreen-button");
const form = $("setup-form");
const help = $("help-dialog");
const scene = new IceScene($("ice"));
const grip = new ModuleInput("grip");
const stackedLayout = matchMedia("(max-width: 830px)");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const keyboardCalibration = { rest: 0, max: 100, filter_ms: 0, calibrated_at: null };
const controlLabels = { usb: "USB", ble: "Bluetooth", keyboard: "Keyboard" };
const arrows = new Set(["ArrowUp", "ArrowDown"]);
const keys = new Set();
const touchKeys = new Map();
const frayMarks = [...$("pulley").querySelectorAll(".fray")];

let phase = "SETUP";
let config;
let turnIndex = 0;
let turnLogs = [];
let roundsSinceBreak = 0;
let breakNext;
let calibration = null;
let capture = null;
let captureFrom = 0;
let practiceMs = 0;
let cachedCalibration = false;
let round = null;
let result = null;
let resultArchived = false;
let resultStored = true;
let archive = [];
let lastEventCount = 0;
let force = 0;
let previousFrame = performance.now();
let sceneTime = 0;
let manualPause = false;
let streamPause = false;
let previousStream = null;
let connecting = false;
let muted = false;
let audio;
let lastReel = -Infinity;
const player = () => config?.players[turnIndex];
const active = () => ["CONNECT", "CALIBRATE", "PLAY"].includes(phase);
const paused = () => manualPause || streamPause;
const streaming = now => grip.latest && now - grip.latest.receivedAt < DROPOUT_MS;

function show(id, visible) { $(id).hidden = !visible; }

function text(id, value) {
  const element = $(id);
  const next = String(value);
  if (element.textContent !== next) element.textContent = next;
}

function focusStage() {
  stage.focus({ preventScroll: true });
  if (stackedLayout.matches) stage.scrollIntoView({ block: "start" });
}

function clearKeys() {
  keys.clear();
  touchKeys.clear();
}

function unlockSound() {
  if (muted || !window.AudioContext) return;
  try {
    audio ??= new AudioContext();
    audio.resume().catch(() => {});
  } catch {
    // Sound is optional.
  }
}

function tone(frequency, duration, volume, sweep = 1, delay = 0) {
  const at = audio.currentTime + delay;
  const note = audio.createOscillator();
  const gain = audio.createGain();
  note.type = "triangle";
  note.frequency.setValueAtTime(frequency, at);
  note.frequency.exponentialRampToValueAtTime(frequency * sweep, at + duration);
  gain.gain.setValueAtTime(.001, at);
  gain.gain.exponentialRampToValueAtTime(volume, at + Math.min(.014, duration / 3));
  gain.gain.exponentialRampToValueAtTime(.001, at + duration);
  note.connect(gain).connect(audio.destination);
  note.start(at);
  note.stop(at + duration);
}

function sound(event) {
  if (muted || audio?.state !== "running") return;
  if (event === "bite") {
    const duration = .21;
    const noise = audio.createBuffer(1, Math.ceil(audio.sampleRate * duration), audio.sampleRate);
    const values = noise.getChannelData(0);
    for (let i = 0; i < values.length; i++) {
      values[i] = (Math.random() * 2 - 1) * .45 * (1 - i / values.length) ** 2;
    }
    const splash = audio.createBufferSource();
    const filter = audio.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 1300;
    splash.buffer = noise;
    splash.connect(filter).connect(audio.destination);
    splash.start();
    tone(290, .14, .13, .53);
  } else if (event === "bell") {
    tone(740, .26, .08);
    tone(987, .28, .07, 1, .09);
  } else if (event === "creak") {
    tone(108, .23, .07, .61);
  } else if (event === "reel") tone(265, .045, .027, .55);
}

function updatePlayers() {
  const pass = form.elements.mode.value === "pass_the_rod";
  const count = pass ? Number($("player-count").value) : 1;
  const previous = [...$("players").children];
  const rows = Array.from({ length: count }, (_, index) => {
    const row = previous[index] ?? $("player-template").content.firstElementChild.cloneNode(true);
    row.querySelector("label > span").textContent = pass ? "Player " + (index + 1) + " ID" : "Player ID";
    row.querySelector("[data-player]").placeholder = pass ? "Guest " + (index + 1) : "Guest";
    return row;
  });
  if (count !== previous.length) $("players").replaceChildren(...rows);
  show("crew-size", pass);
  text("start-label", pass ? "Start turns" : "Start round");
  show("setup-error", false);
}

function newParty(event) {
  event.preventDefault();
  const mode = form.elements.mode.value;
  const players = [...$("players").children].map((row, index) => ({
    id: row.querySelector("[data-player]").value.trim() || (mode === "solo" ? "Guest" : "Guest " + (index + 1)),
    source: row.querySelector("[data-source]").value,
  }));
  if (new Set(players.map(entry => entry.id.toLowerCase())).size !== players.length) {
    text("setup-error", "Use a different player ID for each turn.");
    show("setup-error", true);
    return;
  }
  unlockSound();
  config = {
    mode, players, seed: crypto.getRandomValues(new Uint32Array(1))[0],
    release: Number($("release").value), autoLand: $("auto-land").checked,
  };
  turnIndex = 0;
  turnLogs = [];
  if (roundsSinceBreak >= 3) showBreak(beginTurn);
  else beginTurn();
}

function beginTurn() {
  calibration = null;
  capture = null;
  practiceMs = 0;
  cachedCalibration = false;
  round = null;
  result = null;
  resultArchived = false;
  lastEventCount = 0;
  force = 0;
  manualPause = false;
  streamPause = false;
  previousStream = grip.continuousSince;
  clearKeys();
  $("live-catches").replaceChildren();
  show("connection-error", false);
  show("calibration-warning", false);
  if (player().source === "keyboard") {
    calibration = keyboardCalibration;
    openRound();
  } else {
    phase = "CONNECT";
    stage.focus({ preventScroll: true });
    render();
  }
}

async function connectGrip() {
  if (connecting || !player() || player().source === "keyboard") return;
  connecting = true;
  show("connection-error", false);
  render();
  try {
    if (grip.connection) await grip.disconnect();
    grip.source = player().source;
    await grip.connect();
  } catch (error) {
    text("connection-error", error.name === "NotFoundError" ? "No grip Feather selected." : error.message);
    show("connection-error", true);
  } finally {
    connecting = false;
    render();
  }
}

function beginCalibration() {
  phase = "CALIBRATE";
  capture = new GripCalibration({ staticCheck: false });
  captureFrom = performance.now();
  practiceMs = 0;
  round = null;
  calibration = null;
  cachedCalibration = false;
  show("calibration-warning", false);
}

function startCapture() {
  if (phase !== "CALIBRATE" || paused() || !capture?.pose.manual) return;
  capture.warning = "";
  captureFrom = performance.now();
  capture.begin();
}

function updateCalibration(now, dt) {
  if (capture) {
    for (const sample of grip.samples) {
      if (sample.receivedAt < captureFrom || sample.receivedAt <= (capture.lastAt ?? -Infinity)) continue;
      const index = capture.index;
      const range = capture.add(sample);
      if (capture.index !== index) captureFrom = now;
      if (range) {
        calibration = range;
        capture = null;
        focusStage();
        break;
      }
    }
    return;
  }
  practiceMs += dt;
  if (practiceMs >= 6000) {
    calibration = saveGripCalibration(player().id, calibration, GRIP_FILTER_MS);
    openRound();
  }
}

function openRound() {
  const { id, source } = player();
  const { mode, seed, release, autoLand } = config;
  round = new HaulRound({
    player: id, mode, seed, release, autoLand, source, calibration, level: startingLevel(id, mode, source),
  });
  phase = "PLAY";
  lastReel = -Infinity;
  focusStage();
  render();
}

function resetCapture(now) {
  if (phase !== "CALIBRATE" || !capture) return;
  capture.resetCapture();
  capture.capturing = false;
  captureFrom = now;
}

function setPause(value) {
  if (!active()) return;
  manualPause = value;
  clearKeys();
  resetCapture(performance.now());
  render();
}

function keepGripCurrent(now) {
  if (!active() || player().source === "keyboard") return;
  const fresh = streaming(now) && player().source === grip.source;
  if (phase === "CONNECT") {
    if (fresh && !manualPause) {
      previousStream = grip.continuousSince;
      calibration = recentGripCalibration(player().id, GRIP_FILTER_MS);
      cachedCalibration = Boolean(calibration);
      if (calibration) openRound();
      else beginCalibration();
    }
    return;
  }
  const interrupted = !fresh || previousStream !== grip.continuousSince;
  if (interrupted) {
    if (!streamPause) {
      clearKeys();
      resetCapture(now);
    }
    streamPause = true;
  }
  if (fresh) {
    previousStream = grip.continuousSince;
    if (now - previousStream >= 1000) streamPause = false;
  }
}

function showBreak(next) {
  phase = "BREAK";
  breakNext = next;
  render();
  $("resume").focus({ preventScroll: true });
}

function handoff() {
  phase = "HANDOFF";
  render();
  $("resume").focus({ preventScroll: true });
}

function refreshArchive() {
  archive = loadRounds();
  const select = $("saved-round");
  select.replaceChildren(new Option("Choose a round", ""));
  for (const [index, log] of archive.entries()) {
    select.add(new Option(log.player_id + " · " + new Date(log.started_at).toLocaleString(), String(index)));
  }
  show("archive", archive.length > 0);
}

function finishRound() {
  result = round.log();
  resultStored = saveRound(result);
  turnLogs.push(result);
  if (result.end_reason !== "stopped" || result.events.some(event => event.fight_ms > 0)) roundsSinceBreak++;
  manualPause = false;
  streamPause = false;
  clearKeys();
  phase = "CATCH_BOARD";
  refreshArchive();
  renderResult();
  render();
  $("next").focus({ preventScroll: !stackedLayout.matches });
}

function stopRound() {
  if (phase !== "PLAY") return;
  round.finish("stopped");
  finishRound();
}

function goSetup() {
  if (connecting) return;
  if (phase === "PLAY") stopRound();
  phase = "SETUP";
  round = null;
  result = null;
  manualPause = false;
  streamPause = false;
  clearKeys();
  $("saved-round").value = "";
  render();
}

function nextScreen() {
  if (resultArchived) {
    goSetup();
    return;
  }
  if (config.mode === "pass_the_rod" && turnIndex + 1 < config.players.length) {
    turnIndex++;
    if (roundsSinceBreak >= 3) showBreak(handoff);
    else handoff();
  } else if (roundsSinceBreak >= 3) showBreak(goSetup);
  else goSetup();
}

function row(first, second) {
  const li = document.createElement("li");
  const name = document.createElement("span");
  const detail = document.createElement("span");
  name.textContent = first;
  detail.textContent = second;
  li.append(name, detail);
  return li;
}

const caught = event => ["landed", "auto_landed"].includes(event.outcome);
const eventName = event => FISH[event.type].name;

const metric = (value, unit) => value === null ? "—" : value + unit;

function updatePlot() {
  const trace = result.traces[Number($("trace-select").value)];
  if (!trace) return;
  const event = result.events[trace.fish_number - 1];
  plotFight($("trace-plot"), result, trace);
  text("trace-metrics", metric(event.pct_in_band, "%") + " in band · " + metric(event.rmse_pct, "%") +
    " RMS error · " + metric(event.lag_ms, " ms") + " lag");
  $("trace-plot").setAttribute("aria-label", eventName(event) + " · grip force and target by fight time");
}

function renderResult() {
  const summary = result.summary;
  text("result-label", result.player_id + (result.mode === "pass_the_rod" ? " · Pass the rod" : " · Solo"));
  const notes = [catchCount(result) + " landed."];
  if (summary.suggest_rest) notes.push("Tracking error rose over this round. Consider taking a rest.");
  if (roundsSinceBreak >= 3 && !resultArchived) notes.push("Take a break before the next round.");
  if (!resultStored) notes.push("Browser storage is unavailable. Download this round to keep it.");
  text("result-note", notes.join(" "));
  $("result-stats").replaceChildren(...[
    ["Score", summary.score], ["In band", metric(summary.mean_pct_in_band, "%")],
    ["Tracking error", metric(summary.mean_rmse_pct, "%")], ["Mean lag", metric(summary.mean_lag_ms, " ms")],
  ].map(([label, value]) => {
    const group = document.createElement("div");
    const term = document.createElement("dt");
    const detail = document.createElement("dd");
    term.textContent = label;
    detail.textContent = value;
    group.append(term, detail);
    return group;
  }));

  $("catch-list").replaceChildren(...result.events.map(event =>
    row(eventName(event), caught(event) ? event.score + " pts" : OUTCOMES[event.outcome]),
  ));
  show("turn-results", !resultArchived && config.mode === "pass_the_rod");
  if (!resultArchived && config.mode === "pass_the_rod") {
    const comparison = [...turnLogs].sort((a, b) => b.summary.score - a.summary.score);
    $("comparison").replaceChildren(...comparison.map(log =>
      row(log.player_id, catchCount(log) + " · " + log.summary.score + " pts"),
    ));
  }
  const hasTraces = result.traces.length > 0;
  show("trace-csv", hasTraces);
  show("trace-section", hasTraces);
  $("trace-section").open = false;
  $("trace-select").replaceChildren(...result.traces.map((trace, index) =>
    new Option("Fish " + trace.fish_number + " · " + eventName(result.events[trace.fish_number - 1]), String(index)),
  ));
  if (hasTraces) updatePlot();
  const moreTurns = !resultArchived && config.mode === "pass_the_rod" && turnIndex + 1 < config.players.length;
  text("next", resultArchived ? "Back to setup" : roundsSinceBreak >= 3 ? "Take a break" : moreTurns ? "Pass the rod" : "New round");
}

function updateGame(dt) {
  const state = round.state;
  const wasSlack = round.slack;
  const target = round.target;
  round.step(dt, force);
  if (round.state === "BITE" && state !== "BITE") sound("bite");
  if (round.slack && !wasSlack) sound("creak");
  if (round.state === "FIGHT" && (state !== "FIGHT" || (
    force >= target.low && force <= target.high && round.elapsed - lastReel >= 440
  ))) {
    sound("reel");
    lastReel = round.elapsed;
  }

  if (round.events.length !== lastEventCount) {
    lastEventCount = round.events.length;
    const event = round.events.at(-1);
    if (caught(event)) {
      sound("bell");
      $("live-catches").append(row(eventName(event), event.score + " pts"));
    }
  }
  if (round.state === "CATCH_BOARD") finishRound();
}

function gauge() {
  const target = phase === "CALIBRATE" ? practiceBand(practiceMs) : round.target;
  const pulley = $("pulley");
  pulley.style.setProperty("--force", force + "%");
  show("band", Boolean(target));
  if (target) {
    pulley.style.setProperty("--band-low", target.low + "%");
    pulley.style.setProperty("--band-height", target.high - target.low + "%");
    pulley.style.setProperty("--band-color", target.color);
  }
  pulley.dataset.inBand = Boolean(target && force >= target.low && force <= target.high);
  pulley.dataset.over = Boolean(target && force > target.high);
  text("force", Math.round(force) + "%");
  text("band-label", target ? Math.round(target.low) + "–" + Math.round(target.high) + "% band" : "Relax grip");
  const frays = round?.frays ?? 0;
  for (const [index, mark] of frayMarks.entries()) mark.hidden = index >= frays;
  text("line-status", round?.slack ? "Slack line" : frays ? frays + "/3 frays" : "");
  const showStamina = round && ["BITE", "FIGHT", "LAND"].includes(round.state);
  show("stamina-display", Boolean(showStamina));
  if (showStamina) {
    $("stamina-fill").setAttribute("width", String(round.stamina * 99));
    $("stamina").setAttribute("aria-valuenow", Math.round(round.stamina * 100));
  }
  text("count", (round?.landed ?? 0) + "/" + CATCH_LIMIT);
}

function cues() {
  const fish = round.fish ? FISH[round.fish.type].name : "";
  const release = config.autoLand ? "Relax your grip or wait for auto-land." : "Relax below " + config.release + "% within 3 seconds.";
  switch (round.state) {
    case "READY": return ["Relax your hand", "Let the knot drop below " + config.release + "%."];
    case "WAIT": return ["Watch the float", "Keep your hand relaxed until the bite."];
    case "BITE": return ["Bite!", "Squeeze into the band within 2 seconds."];
    case "FIGHT": return [fish, round.slack ? "Slack line · ease the knot up." : "Keep the knot inside the moving band."];
    case "LAND": return ["Land it!", release];
    case "LANDED": return [eventName(round.lastOutcome) + " landed!", "Chalked up " + round.lastOutcome.score + " points."];
    case "ESCAPED": return [OUTCOMES[round.lastOutcome.outcome], "Relax your grip for another bite."];
    default: return ["", ""];
  }
}

function render() {
  const playing = phase === "PLAY";
  const calibrating = phase === "CALIBRATE";
  const practice = calibrating && !capture;
  const setup = phase === "SETUP";
  const results = phase === "CATCH_BOARD";
  const intermission = ["HANDOFF", "BREAK"].includes(phase);
  const bottom = (playing || practice) && !paused();
  const showCall = bottom;
  const showConnect = phase === "CONNECT" || streamPause;
  const fresh = streaming(performance.now()) && grip.source === player()?.source;
  show("setup", setup);
  show("cover", setup);
  show("playfield", !setup);
  show("results", results);
  show("session", !setup && !results && !intermission);
  show("bottom", bottom);
  show("call", showCall);
  show("pause", active());
  show("time-tile", playing);
  show("turn-tag", playing && config.mode === "pass_the_rod");
  show("level-tile", playing);
  show("stop", playing);
  show("live-board", playing && round.landed > 0);
  fullscreen.hidden = !playing;
  $("saved-round").disabled = active() || intermission || (!resultArchived && phase === "CATCH_BOARD" && config.mode === "pass_the_rod" && turnIndex + 1 < config.players.length);
  $("setup-return").disabled = connecting;
  show("touch-grip", bottom && player().source === "keyboard");
  $("pause").setAttribute("aria-label", manualPause ? "Resume" : "Pause");
  $("pause").title = manualPause ? "Resume (Space)" : "Pause (Space)";
  $("pause").querySelector("use").setAttribute("href", "../../shared/assets/icons.svg#" + (manualPause ? "i-play" : "i-pause"));

  show("overlay", intermission || paused());
  show("resume", manualPause || intermission);
  show("overlay-connect", streamPause && !fresh);
  $("overlay-connect").disabled = connecting;
  if (intermission) {
    const rest = phase === "BREAK";
    text("overlay-title", rest ? "Take a break" : "Pass the rod");
    text("overlay-copy", rest ? "Rest your hand before starting the next round." : "Next up · " + player().id);
    text("resume", rest ? "Continue after a break" : "Start " + player().id + "’s turn");
  } else if (paused()) {
    text("overlay-title", manualPause ? "Paused" : "Grip signal paused");
    text("overlay-copy", streamPause
      ? fresh ? "Grip signal restored. Waiting for one second of data." : "Check the grip connection. The round will resume when the signal returns."
      : "Rest your hand until you’re ready.");
    text("resume", "Resume");
  }

  show("connect", showConnect);
  $("connect").disabled = connecting || Boolean(fresh);
  text("connect", fresh ? "✓ Grip connected" : connecting ? "Connecting…" : grip.connection ? "Reconnect grip" : "Connect grip");
  show("grip-ready", calibrating && Boolean(fresh) && !streamPause);
  show("calibration-progress", calibrating);
  if (calibrating) $("calibration-progress").value = capture?.progress ?? practiceMs / 6000;
  show("capture", calibrating && Boolean(capture?.pose?.manual) && !capture.capturing);
  $("capture").disabled = paused();
  show("recalibrate", playing && cachedCalibration && round.events.length === 0 && ["READY", "WAIT"].includes(round.state));
  show("calibration-warning", calibrating && Boolean(capture?.warning));
  if (capture?.warning) text("calibration-warning", capture.warning);

  if (active()) {
    text("session-mode", config.mode === "solo" ? "Solo · " + player().id
      : "Turn " + (turnIndex + 1) + "/" + config.players.length + " · " + player().id);
    const [title, copy] = playing ? [
      player().source === "keyboard" ? "Keyboard grip" : "Grip connected ✓",
      player().source === "keyboard" ? "Hold ↑ to squeeze or ↓ to relax."
        : cachedCalibration ? "Using this player’s recent grip calibration." : "Follow the band with your grip.",
    ] : phase === "CONNECT" ? ["Connect the grip", "Choose your Waypoint grip Feather over " + controlLabels[player().source] + "."]
      : capture ? [capture.pose.title, capture.pose.copy]
        : ["Tracking check", "Follow the band as it rises from 15% to 30% and back."];
    text("session-title", title);
    text("session-copy", copy);
  }
  if (playing) {
    const seconds = Math.ceil((ROUND_MS - round.elapsed) / 1000);
    if (config.mode === "pass_the_rod") {
      text("turn-tag", player().id);
      $("turn-tag").title = player().id;
    }
    text("time", Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0"));
    text("level", round.level);
  }
  if (showCall) {
    const [title, copy] = practice ? ["Tracking check", "Move your grip to follow the band."] : cues();
    $("call").dataset.state = practice ? "CALIBRATE" : round.state;
    text("call-title", title);
    text("call-copy", copy);
    gauge();
  }
}

function frame(now) {
  const dt = Math.min(40, Math.max(0, now - previousFrame));
  previousFrame = now;
  keepGripCurrent(now);
  if (!paused()) {
    sceneTime += dt;
    if (active() && calibration) {
      if (player().source === "keyboard") {
        const down = key => Number(keys.has(key) || [...touchKeys.values()].includes(key));
        force = Math.max(0, Math.min(100, force + (down("ArrowUp") - down("ArrowDown")) * dt * .045));
      } else if (streaming(now)) force = gripPercent(grip.latest.sum, calibration);
    }
    if (phase === "CALIBRATE") updateCalibration(now, dt);
    else if (phase === "PLAY") updateGame(dt);
  }

  const game = phase === "PLAY" ? round : null;
  scene.paint({
    state: game?.state ?? phase, stateMs: game?.stateMs ?? 0,
    time: reducedMotion.matches ? 0 : sceneTime,
    stamina: game?.stamina ?? 1, slack: game?.slack ?? false,
    type: game?.fish?.type ?? game?.lastOutcome?.type ?? "sprat",
  });
  render();
  requestAnimationFrame(frame);
}

form.addEventListener("submit", newParty);
form.addEventListener("change", event => {
  if (event.target.name === "mode" || event.target.id === "player-count") updatePlayers();
  else if (event.target.matches("[data-player]")) show("setup-error", false);
});
$("connect").addEventListener("click", connectGrip);
$("overlay-connect").addEventListener("click", connectGrip);
$("capture").addEventListener("click", startCapture);
$("recalibrate").addEventListener("click", beginCalibration);
$("pause").addEventListener("click", () => setPause(!manualPause));
$("stop").addEventListener("click", stopRound);
$("setup-return").addEventListener("click", goSetup);
$("resume").addEventListener("click", () => {
  if (phase === "BREAK") {
    roundsSinceBreak = 0;
    breakNext();
  } else if (phase === "HANDOFF") {
    unlockSound();
    beginTurn();
  } else setPause(false);
});
$("next").addEventListener("click", nextScreen);
$("help").addEventListener("click", () => {
  if (active() && !manualPause) setPause(true);
  help.showModal();
});
$("sound").addEventListener("click", () => {
  muted = !muted;
  $("sound").setAttribute("aria-pressed", String(muted));
  $("sound").setAttribute("aria-label", muted ? "Unmute sound" : "Mute sound");
  $("sound").querySelector("use").setAttribute("href", "../../shared/assets/icons.svg#" + (muted ? "i-muted" : "i-sound"));
  if (!muted) unlockSound();
});
$("saved-round").addEventListener("change", event => {
  if (event.target.value === "") return;
  result = archive[Number(event.target.value)];
  resultArchived = true;
  resultStored = true;
  phase = "CATCH_BOARD";
  renderResult();
  render();
});

for (const [id, type] of [["json", "json"], ["csv", "csv"], ["trace-csv", "traces"]]) {
  $(id).addEventListener("click", () => downloadRound(result, type));
}
$("trace-select").addEventListener("change", updatePlot);
$("plot-download").addEventListener("click", () => {
  const trace = result.traces[Number($("trace-select").value)];
  if (trace) downloadPlot($("trace-plot"), result, trace.fish_number);
});

window.addEventListener("keydown", event => {
  if (help.open || !active()) return;
  if (event.code === "Space") {
    event.preventDefault();
    if (!event.repeat) setPause(!manualPause);
  } else if (phase === "PLAY" && player().source === "keyboard" && arrows.has(event.key)) {
    event.preventDefault();
    if (!paused()) keys.add(event.key);
  }
});
window.addEventListener("keyup", event => keys.delete(event.key));
window.addEventListener("blur", clearKeys);
document.addEventListener("visibilitychange", () => {
  if (document.hidden && active()) setPause(true);
});
for (const button of $("touch-grip").querySelectorAll("button")) {
  button.addEventListener("pointerdown", event => {
    if (paused()) return;
    button.setPointerCapture(event.pointerId);
    touchKeys.set(event.pointerId, button.dataset.key);
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    button.addEventListener(type, event => touchKeys.delete(event.pointerId));
  }
  button.addEventListener("click", event => {
    if (event.detail === 0 && !paused()) {
      force = Math.max(0, Math.min(100, force + (button.dataset.key === "ArrowUp" ? 3 : -3)));
    }
  });
}

refreshArchive();
updatePlayers();
requestAnimationFrame(frame);

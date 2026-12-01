import { CENTER, DIRECTION_NAMES, ROUND_SECONDS, clamp } from "../beacon/game.mjs";
import { poseInstruction, SeatCalibration, seatLayoutLabel, seatSignalLabel } from "../../shared/seat-input.mjs";
import { CRATES, LIFT_MS, QuaysideRound, TOTAL_CRATES } from "./game.mjs";
import { GRIP_FILTER_MS, GripCalibration, KeyboardInput, ModuleInput, gripPercent, moduleProblem, pairedInputs } from "./input.mjs";
import { download, loadRounds, saveRound, startingLevel } from "./results.mjs";
import { HarbourScene } from "./scene.mjs";
import { saveGripCalibration } from "../../shared/grip-profile.mjs";

const $ = id => document.getElementById(id);
const stage = $("stage");
const fullscreen = stage.querySelector(".fullscreen-button");
const scene = new HarbourScene($("harbour"));
const keyboard = new KeyboardInput();
const seat = new ModuleInput("seat");
const grip = new ModuleInput("grip");
const modules = [seat, grip];
const releaseInput = $("release");
const help = $("help-dialog");
const setupForm = $("setup-form");
const controls = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "w", "s"]);
const friendly = { seat: "Seat", grip: "Grip" };
const typeLabel = { keyboard: "Keyboard", usb: "USB", ble: "Bluetooth" };
const outcomeLabel = {
  placed: "Placed", timed_out: "Timed out", broken: "Lanterns broke",
  time_limit: "Round ended", left_session: "Round stopped",
};
const audioNotes = {
  lift: [[142, 0, .14]], creak: [[98, 0, .22], [83, .11, .20]],
  placed: [[660, 0, .30], [903, .055, .32]], crack: [[180, 0, .11]],
  slipped: [[116, 0, .20]], released: [[116, 0, .20]], carry_limit: [[116, 0, .20]],
};

let phase = "setup";
let config;
let round = null;
let log = null;
let calibration;
let seatCapture;
let gripCapture;
let manualPause = false;
let automaticPause = false;
let resumeSince = null;
let lastAligned = null;
let playedInput = { hook: CENTER, grip: 0 };
let previousFrame = performance.now();
let roundsSinceBreak = 0;
let retreat = null;
let pointerId = null;
let muted = false;
let audio = null;

function text(id, value) {
  const element = $(id);
  const message = String(value);
  if (element.textContent !== message) element.textContent = message;
}

function audioReady() {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (muted || !Audio) return;
  try {
    audio ??= new Audio();
    audio.resume().catch(() => {});
  } catch {
    // Sound is optional.
  }
}

function playSound(event) {
  if (muted || audio?.state !== "running") return;
  for (const [frequency, delay, duration] of audioNotes[event] ?? []) {
    const start = audio.currentTime + delay;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = event === "placed" ? "sine" : "triangle";
    oscillator.frequency.setValueAtTime(frequency, start);
    if (event !== "placed") oscillator.frequency.exponentialRampToValueAtTime(frequency * .56, start + duration);
    gain.gain.setValueAtTime(.001, start);
    gain.gain.exponentialRampToValueAtTime(.085, start + .018);
    gain.gain.exponentialRampToValueAtTime(.001, start + duration);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(start);
    oscillator.stop(start + duration);
  }
}

function updateCrew() {
  const crew = new FormData(setupForm).get("mode") === "crew";
  $("crew-player").hidden = !crew;
  text("player-label", crew ? "Seat player ID" : "Player ID");
}

function readConfig() {
  const mode = new FormData(setupForm).get("mode");
  const player = $("player").value.trim() || "guest";
  const gripPlayer = mode === "crew" ? $("grip-player").value.trim() || "guest-2" : player;
  return {
    mode, player: mode === "crew" ? player + "+" + gripPlayer : player,
    roles: {
      seat: { player, input: seat.source },
      grip: { player: gripPlayer, input: grip.source },
    },
    release: Number(releaseInput.value),
    autoRelease: $("auto-release").checked,
  };
}

function clearConnectionError() {
  $("connection-error").hidden = true;
  text("connection-error", "");
}

function renderConnections(now = performance.now()) {
  const inSetup = phase === "setup";
  const busy = modules.some(input => input.busy);
  $("start").disabled = busy;
  for (const module of modules) $(module.role + "-source").disabled = busy;
  const visible = (inSetup || phase === "connect" || automaticPause) && modules.some(module => module.source !== "keyboard");
  $("connections").hidden = !visible;
  if (!visible) return;
  for (const module of modules) {
    const role = module.role;
    const title = friendly[role];
    const streaming = module.fresh(now);
    $(role + "-connection").hidden = module.source === "keyboard";
    text(role + "-status", title + (streaming ? " ✓ Connected" : module.busy ? " · Connecting…" : " · Waiting for data"));
    const action = streaming && inSetup ? "Disconnect" : module.connection && !streaming ? "Reconnect" : "Connect";
    text(role + "-connect", action + " " + title.toLowerCase());
    $(role + "-connect").disabled = busy || (streaming && !inSetup);
  }
}

function resetKeys() {
  keyboard.clear();
  pointerId = null;
}

function renderShell() {
  const inSetup = phase === "setup";
  const inManifest = phase === "manifest";
  $("cover").hidden = !inSetup;
  $("playfield").hidden = inSetup;
  $("setup").hidden = !inSetup;
  $("session").hidden = inSetup || inManifest;
  $("manifest").hidden = !inManifest;
  $("briefing").hidden = !inSetup;
  $("bottom").hidden = inManifest || phase === "break" || phase === "connect";
  $("level-counter").hidden = inManifest;
  $("time-counter").hidden = inManifest;
  const playing = phase === "play" && !manualPause && !automaticPause;
  fullscreen.hidden = phase !== "play";
  $("touch-grip").hidden = !playing || grip.source !== "keyboard";
  stage.classList.toggle("pointer-aim", playing && seat.source === "keyboard");
  const dock = $(inSetup ? "setup-connections" : "session-connections");
  if ($("connections").parentElement !== dock) dock.append($("connections"));
  $("pause").hidden = inManifest || phase === "break";
  const paused = manualPause || automaticPause;
  $("pause").setAttribute("aria-label", manualPause ? "Resume" : "Pause");
  $("pause").firstElementChild.firstElementChild.setAttribute("href", "../../shared/assets/icons.svg#" + (manualPause ? "i-play" : "i-pause"));
  $("overlay").hidden = !paused && phase !== "break";
  $("resume").hidden = !manualPause && phase !== "break";
  $("crew-tags").hidden = !config || config.mode !== "crew";
  if (config?.mode === "crew") {
    for (const module of modules) {
      const { player, input } = config.roles[module.role];
      text(module.role + "-role", friendly[module.role] + " · " + player + " · " + typeLabel[input]);
    }
  }
}

async function setSource(module) {
  const source = $(module.role + "-source").value;
  if (source === module.source) return;
  clearConnectionError();
  module.source = source;
  module.busy = true;
  renderConnections();
  try {
    await module.disconnect();
  } finally {
    module.busy = false;
  }
  renderConnections();
}

async function connectModule(module) {
  if (modules.some(input => input.busy)) return;
  clearConnectionError();
  const wasConnected = module.fresh(performance.now());
  try {
    if (module.connection) await module.disconnect();
    if (wasConnected && phase === "setup") return;
    const connection = module.connect();
    renderConnections();
    await connection;
  } catch (error) {
    text("connection-error", error.name === "NotFoundError"
      ? "No " + friendly[module.role].toLowerCase() + " Feather selected."
      : error.message);
    $("connection-error").hidden = false;
  } finally {
    renderConnections();
  }
}

function begin(newConfig) {
  resetKeys();
  keyboard.hook = CENTER;
  keyboard.grip = 0;
  playedInput = { hook: CENTER, grip: 0 };
  config = newConfig;
  round = null;
  log = null;
  retreat = null;
  manualPause = false;
  automaticPause = false;
  resumeSince = null;
  lastAligned = null;
  clearConnectionError();
  calibration = { seat: null, grip: null };
  seatCapture = seat.source === "keyboard" ? null : new SeatCalibration();
  gripCapture = grip.source === "keyboard" ? null : new GripCalibration();
  text("session-mode", config.mode === "crew" ? "Crew round" : "Solo round");
  if (roundsSinceBreak >= 3) {
    phase = "break";
  } else if (seatCapture || gripCapture) {
    phase = "connect";
  } else {
    openRound();
  }
  stage.focus({ preventScroll: true });
  renderShell();
}

function openRound() {
  phase = "play";
  round = new QuaysideRound({ ...config, calibration, level: startingLevel(config) });
  renderShell();
}

function returnToSetup() {
  if (round && round.started !== null && round.state !== "manifest") finishRound("left_session");
  phase = "setup";
  round = null;
  log = null;
  retreat = null;
  manualPause = false;
  automaticPause = false;
  clearConnectionError();
  resetKeys();
  renderShell();
  $("start").focus({ preventScroll: true });
  paintScene();
}

function togglePause() {
  if (!["connect", "calibrate", "play"].includes(phase)) return;
  manualPause = !manualPause;
  resetKeys();
  if (manualPause) resetAfterPause();
  renderShell();
}

function resetAfterPause() {
  seatCapture?.cancel();
  gripCapture?.resetCapture();
  if (round?.crate) {
    round.crate.liftHold = 0;
    if (round.state === "carry") round.crate.motionReady = false;
  }
  lastAligned = null;
}

function pauseForModules(problem, now) {
  if (problem) {
    if (!automaticPause) {
      automaticPause = true;
      resetKeys();
      resetAfterPause();
      renderShell();
    }
    resumeSince = null;
    return problem;
  }
  if (!automaticPause) return "";
  resumeSince ??= now;
  if (now - resumeSince < 1000) return "Signals restored. Hold steady for one second.";
  automaticPause = false;
  resumeSince = null;
  renderShell();
  return "";
}

function updateCalibration() {
  if (!calibration.seat && seatCapture) {
    if (seat.latest.receivedAt === seatCapture.lastAt) return;
    const result = seatCapture.add(seat.latest);
    if (result) calibration.seat = result;
    return;
  }
  if (!calibration.grip && gripCapture) {
    const result = gripCapture.add(grip.latest);
    if (!result) return;
    calibration.grip = result;
    saveGripCalibration(config.roles.grip.player, result, GRIP_FILTER_MS);
  }
  openRound();
}

function updateRound(dt, now, epoch) {
  keyboard.step(dt, round.crate);
  const pair = pairedInputs(seat, grip, calibration, keyboard);
  if (!pair || pair.time === lastAligned) return;
  const step = Number.isFinite(pair.time) && Number.isFinite(lastAligned)
    ? clamp(pair.time - lastAligned, 0, 55) : dt;
  lastAligned = pair.time === Infinity ? null : pair.time;
  playedInput = pair;
  if (!step) return;
  if (round.state === "carry" && !round.crate.motionReady) {
    round.resetMotion(pair.hook);
    round.crate.motionReady = true;
  }
  const sound = round.step(step, pair.hook, pair.grip, epoch);
  if (sound === "lift") round.crate.motionReady = true;
  if (["slipped", "released", "carry_limit"].includes(sound)) {
    retreat = { type: round.crate.type, cracks: round.crate.cracks, hook: pair.hook, started: now };
  } else if (sound === "call" || sound === "lift") {
    retreat = null;
  }
  playSound(sound);
  if (round.state === "manifest") finishRound();
}

function finishRound(reason) {
  if (reason) round.finish(reason, Date.now());
  log = round.log();
  saveRound(log);
  if (reason !== "left_session") roundsSinceBreak++;
  refreshArchive();
  showManifest();
}

function refreshArchive() {
  const rounds = loadRounds();
  const select = $("saved-round");
  select.replaceChildren(new Option("Choose a round", ""));
  for (const [index, record] of rounds.entries()) {
    const date = new Date(record.started_at).toLocaleString();
    select.add(new Option(record.player_id + " · " + date, String(index)));
  }
  $("archive").hidden = !rounds.length;
}

function showManifest(archived = false) {
  phase = "manifest";
  manualPause = false;
  automaticPause = false;
  resetKeys();
  const summary = log.summary;
  const rest = roundsSinceBreak >= 3 ? "Take a break before starting another round."
    : summary.suggest_rest ? "Average in-band grip fell during the round. Consider resting before the next round." : "";
  text("result-note", summary.crates_placed + " of " + TOTAL_CRATES + " crates unloaded." + (rest ? " " + rest : ""));
  const stats = [
    ["Score", summary.score], ["In band", summary.mean_pct_in_band === null ? "—" : summary.mean_pct_in_band + "%"],
    ["Slips", summary.slips],
  ];
  $("result-stats").replaceChildren(...stats.map(([label, value]) => {
    const group = document.createElement("div");
    const term = document.createElement("dt");
    const detail = document.createElement("dd");
    term.textContent = label;
    detail.textContent = value;
    group.append(term, detail);
    return group;
  }));
  $("manifest-list").replaceChildren(...log.events.map(event => {
    const row = document.createElement("li");
    const direction = document.createElement("strong");
    const cargo = document.createElement("span");
    const status = document.createElement("span");
    direction.textContent = event.direction;
    cargo.textContent = CRATES[event.type].name;
    status.textContent = event.placed ? "✓ " + event.score + " pts" : outcomeLabel[event.outcome];
    row.append(direction, cargo, status);
    return row;
  }));
  $("next").hidden = archived;
  text("next", roundsSinceBreak >= 3 ? "Take a break" : "New round");
  renderShell();
}

function setGauge(value, target) {
  const pulley = $("pulley");
  pulley.style.setProperty("--force", value + "%");
  if (target) {
    pulley.style.setProperty("--band-low", target.low + "%");
    pulley.style.setProperty("--band-height", target.high - target.low + "%");
    pulley.style.setProperty("--band-color", target.color);
  }
  $("band").hidden = !target;
  pulley.dataset.inBand = Boolean(target && value >= target.low && value <= target.high);
  pulley.dataset.over = Boolean(target?.fragile && value > target.high);
  text("force", Math.round(value) + "%");
  text("band-label", target ? Math.round(target.low) + "–" + Math.round(target.high) + "% band" : "");
}

function sessionMessage(title, copy, short = "") {
  text("session-title", title);
  text("session-copy", copy);
  text("stage-call", short);
}

function setProgress(value) {
  $("progress").hidden = value === null;
  if (value !== null) $("progress").value = clamp(value, 0, 1);
}

function renderCalibration() {
  const waitingOnSeat = seatCapture && !calibration.seat;
  const capture = waitingOnSeat ? seatCapture : gripCapture;
  const pose = capture?.pose;
  if (!pose) return;
  const copy = waitingOnSeat ? poseInstruction(pose) + " Hold for " + pose.duration / 1000 + " seconds." : pose.copy;
  sessionMessage(pose.title, copy, waitingOnSeat ? "Seat calibration" : "Grip calibration");
  $("capture").hidden = !(waitingOnSeat || pose.manual) || capture.capturing || manualPause || automaticPause;
  text("capture", waitingOnSeat ? "Begin hold" : "Begin 3-second capture");
  $("session-info").hidden = false;
  $("provision").hidden = true;
  const note = capture.warning || (waitingOnSeat && seat.latest ? seatSignalLabel(seat.latest) : "");
  $("session-note").hidden = !note;
  text("session-note", note);
  setProgress(capture.progress);
  const check = !waitingOnSeat && capture.result;
  setGauge(check && grip.latest ? gripPercent(grip.latest.sum, check) : 0,
    check ? { low: 25, high: 35, color: CRATES.lanterns.color } : null);
}

function renderRound() {
  const { crate, state } = round;
  const type = crate ? CRATES[crate.type] : null;
  const band = crate && !crate.outcome ? { low: crate.low, high: crate.high, color: type.color, fragile: type.fragile } : null;
  setGauge(playedInput.grip, band);
  text("count", round.placed + "/" + TOTAL_CRATES);
  const onTarget = crate && Math.hypot(playedInput.hook.x - crate.target.x, playedInput.hook.y - crate.target.y) <= crate.radius;
  let message;
  let note = "";
  let progress = null;
  switch (state) {
    case "ready":
      message = ["Ready at the deck", "Bring the hook to centre and relax your grip.", "Centre the hook · Relax grip"];
      if (calibration.seat) note = seatLayoutLabel(calibration.seat.seat_channels);
      break;
    case "reach": {
      const notices = {
        slipped: "The crate slipped back to the deck. Return to centre to lift it.",
        released: "The crate went back to the deck. Release inside the X to set it down.",
        carry_limit: "The carry limit was reached. Relax your grip before trying again.",
      };
      message = ["Hook over the deck", notices[crate.notice] ?? "Bring the hook to the crate at the centre.", "Return to the deck"];
      break;
    }
    case "lift":
      message = ["Lift the " + type.mark, "Hold the knot inside the coloured band for half a second.", "Lift · " + type.name];
      progress = crate.liftHold / LIFT_MS;
      break;
    case "carry":
      message = onTarget
        ? ["Set the crate down", config.autoRelease ? "Relax your grip or hold the hook steady over the X for two seconds." : "Relax your grip while the hook is inside the chalk X.", "Over the X · Release grip"]
        : ["Carry to " + DIRECTION_NAMES[crate.direction.name], "Keep your grip in the band as you steer to the chalk X.", "Carry · " + crate.direction.name];
      if (crate.slipTime) {
        note = "Grip is low. Return to the band.";
        message[2] = "Grip low · Return to the band";
        progress = 1 - crate.slipTime / crate.grace;
      } else {
        if (type.fragile) note = "Lantern cracks " + crate.cracks + "/3";
        if (onTarget && config.autoRelease) progress = crate.targetHold / 2000;
      }
      break;
    case "placed":
      message = crate.outcome === "placed"
        ? ["Crate on the quay", "Bring the hook back over the boat.", "Placed · Return to centre"]
        : [outcomeLabel[crate.outcome], "Bring the hook back for the next crate.", "Return to centre"];
      break;
    default:
      message = ["Back to the boat", "Bring the hook to centre for the next crate.", "Return to centre"];
  }
  sessionMessage(...message);
  $("session-info").hidden = !crate && !note;
  $("provision").hidden = !crate;
  $("session-note").hidden = !note;
  text("session-note", note);
  setProgress(progress);
  if (crate) {
    $("cargo-swatch").style.background = type.color;
    text("cargo-name", type.name);
    text("bearing", DIRECTION_NAMES[crate.direction.name] + " · " + Math.round(crate.distance * 100) + "%");
  }
}

function renderSession(epoch, problem) {
  if (phase !== "calibrate") $("capture").hidden = true;
  const level = round?.level ?? 0;
  const seconds = round?.started != null
    ? ROUND_SECONDS - (Math.min(epoch, round.ended ?? epoch) - round.started) / 1000 : ROUND_SECONDS;
  const remaining = Math.max(0, Math.ceil(seconds));
  text("level", level);
  text("time", Math.floor(remaining / 60) + ":" + String(remaining % 60).padStart(2, "0"));
  if (phase === "connect") {
    sessionMessage("Connect the controls", "Connect each selected Feather. Calibration begins when its readings arrive.", "Waiting for Feathers");
    $("session-info").hidden = true;
  } else if (phase === "calibrate") {
    renderCalibration();
  } else if (phase === "play") {
    renderRound();
  } else if (phase === "break") {
    sessionMessage("Take a break", "You’ve finished three rounds. Start again when you’re ready.");
    $("session-info").hidden = true;
  } else if (phase === "manifest") {
    text("stage-call", "Round complete");
  }
  if (phase === "break") {
    text("overlay-title", "Take a break");
    text("overlay-copy", "You’ve completed three rounds.");
    text("resume", "Start after break");
  } else if (manualPause || automaticPause) {
    text("overlay-title", "Paused");
    text("overlay-copy", problem || "Press Space or select Resume when ready.");
    text("resume", "Resume");
  }
}

function paintScene(now = performance.now()) {
  const progress = retreat ? (now - retreat.started) / 380 : 1;
  if (progress >= 1) retreat = null;
  scene.paint({
    hook: playedInput.hook, crate: round?.crate, state: phase === "setup" ? "setup" : round?.state ?? phase,
    events: round?.events ?? log?.events ?? [], retreat: retreat ? { ...retreat, progress } : null,
  });
}

function frame(now) {
  const dt = clamp(now - previousFrame, 0, 50);
  const epoch = Date.now();
  previousFrame = now;
  let problem = "";
  if (phase === "connect" && !manualPause && !moduleProblem(seat, grip, null, now)) {
    phase = "calibrate";
    renderShell();
  }
  if (phase === "calibrate" || phase === "play") {
    problem = pauseForModules(moduleProblem(seat, grip, calibration, now), now);
    if (round?.deadline(epoch)) finishRound();
    else if (!problem && !manualPause) {
      if (phase === "calibrate") updateCalibration();
      else if (dt > 0) updateRound(dt, now, epoch);
    }
  }
  renderConnections(now);
  if (phase !== "setup") {
    renderSession(epoch, problem);
    paintScene(now);
  }
  requestAnimationFrame(frame);
}

setupForm.addEventListener("change", updateCrew);
for (const module of modules) {
  $(module.role + "-source").addEventListener("change", () => setSource(module));
  $(module.role + "-connect").addEventListener("click", () => connectModule(module));
}
setupForm.addEventListener("submit", event => {
  event.preventDefault();
  if (modules.some(module => module.busy)) return;
  audioReady();
  begin(readConfig());
});

$("capture").addEventListener("click", () => {
  if (phase !== "calibrate" || manualPause || automaticPause) return;
  const capture = !calibration.seat && seatCapture ? seatCapture : gripCapture;
  if (!capture) return;
  capture.warning = "";
  capture.begin();
});
$("help").addEventListener("click", () => {
  if (!manualPause && ["connect", "calibrate", "play"].includes(phase)) togglePause();
  help.showModal();
});
$("sound").addEventListener("click", () => {
  muted = !muted;
  if (!muted) audioReady();
  $("sound").setAttribute("aria-pressed", String(muted));
  $("sound").setAttribute("aria-label", muted ? "Unmute sound" : "Mute sound");
  $("sound").firstElementChild.firstElementChild.setAttribute("href", "../../shared/assets/icons.svg#" + (muted ? "i-muted" : "i-sound"));
});
$("pause").addEventListener("click", togglePause);
$("resume").addEventListener("click", () => {
  if (phase === "break") {
    roundsSinceBreak = 0;
    begin(config);
  } else if (manualPause) {
    togglePause();
  }
});
$("setup-return").addEventListener("click", returnToSetup);
$("next").addEventListener("click", () => {
  audioReady();
  begin(config);
});
for (const format of ["json", "csv"]) $(format).addEventListener("click", () => download(log, format));
$("saved-round").addEventListener("change", event => {
  if (!event.target.value) return;
  const archivedLog = loadRounds()[Number(event.target.value)];
  if (!archivedLog) return;
  if (round && round.started !== null && round.state !== "manifest") finishRound("left_session");
  round = null;
  log = archivedLog;
  showManifest(true);
  event.target.value = "";
});

function keyName(event) { return event.key.length === 1 ? event.key.toLowerCase() : event.key; }

document.addEventListener("keydown", event => {
  if (help.open) return;
  if (event.code === "Space" && ["connect", "calibrate", "play"].includes(phase)) {
    event.preventDefault();
    if (!event.repeat) togglePause();
    return;
  }
  if (event.key === "Escape" && phase !== "setup") {
    event.preventDefault();
    if (!event.repeat) returnToSetup();
    return;
  }
  const key = keyName(event);
  if (phase !== "play" || manualPause || automaticPause || !controls.has(key)) return;
  event.preventDefault();
  keyboard.keys.add(key);
});
document.addEventListener("keyup", event => keyboard.keys.delete(keyName(event)));
window.addEventListener("blur", resetKeys);

const playfield = $("playfield");
playfield.addEventListener("pointerdown", event => {
  if (event.target.closest("button, #overlay") || !stage.classList.contains("pointer-aim") || pointerId !== null) return;
  pointerId = event.pointerId;
  playfield.setPointerCapture(pointerId);
  keyboard.pointer = scene.aim(event.clientX, event.clientY);
});
playfield.addEventListener("pointermove", event => {
  if (pointerId === event.pointerId) keyboard.pointer = scene.aim(event.clientX, event.clientY);
});
for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) {
  playfield.addEventListener(name, event => {
    if (pointerId !== event.pointerId) return;
    pointerId = null;
    keyboard.pointer = null;
  });
}
for (const button of $("touch-grip").querySelectorAll("button")) {
  const key = button.dataset.key;
  button.addEventListener("pointerdown", event => {
    button.setPointerCapture(event.pointerId);
    keyboard.keys.add(key);
  });
  for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) {
    button.addEventListener(name, () => keyboard.keys.delete(key));
  }
  button.addEventListener("click", event => {
    if (!event.detail) keyboard.grip = clamp(keyboard.grip + (key === "w" ? 3 : -3), 0, 100);
  });
}

updateCrew();
refreshArchive();
renderShell();
new ResizeObserver(() => paintScene()).observe(stage);
requestAnimationFrame(frame);

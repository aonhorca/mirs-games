const ARCHIVE_KEY = "mirs-quayside-rounds";

export function loadRounds() {
  try {
    const stored = JSON.parse(localStorage.getItem(ARCHIVE_KEY));
    return Array.isArray(stored) ? stored : [];
  } catch {
    return [];
  }
}

export function saveRound(log) {
  try {
    localStorage.setItem(ARCHIVE_KEY, JSON.stringify([log, ...loadRounds()].slice(0, 30)));
  } catch {
    // Downloads remain available when local storage is disabled or full.
  }
}

export function startingLevel(config) {
  const earlier = loadRounds().find(log => log.player_id === config.player && log.mode === config.mode
    && ["seat", "grip"].every(role => log.roles[role].input === config.roles[role].input));
  return Math.max(0, (earlier?.summary.last_level ?? 0) - 2);
}

export function roundCsv(log) {
  const { roles, calibration, events, summary, ...session } = log;
  const { reach_by_direction: reach, ...totals } = summary;
  const meta = {
    ...session,
    seat_player: roles.seat.player, seat_input: roles.seat.input,
    grip_player: roles.grip.player, grip_input: roles.grip.input,
    seat_neutral_x: calibration.seat?.neutral_x, seat_neutral_y: calibration.seat?.neutral_y,
    seat_baseline_load: calibration.seat?.baseline_load,
    seat_reach_forward: calibration.seat?.reach_forward, seat_reach_back: calibration.seat?.reach_back,
    seat_reach_left: calibration.seat?.reach_left, seat_reach_right: calibration.seat?.reach_right,
    grip_rest: calibration.grip?.rest, grip_max: calibration.grip?.max,
    ...Object.fromEntries(Object.entries(totals).map(([key, value]) => ["round_" + key, value])),
  };
  const rows = events.map((event, index) => ({
    ...meta, crate_number: index + 1, ...event, reach: reach[event.direction],
  }));
  const cell = value => {
    let string = String(value ?? "");
    if (typeof value === "string" && /^[\s]*[=+@-]/.test(value)) string = "'" + string;
    return '"' + string.replaceAll('"', '""') + '"';
  };
  return [Object.keys(rows[0] ?? meta), ...rows.map(Object.values)].map(row => row.map(cell).join(",")).join("\r\n");
}

export function download(log, format) {
  const body = format === "json" ? JSON.stringify(log, null, 2) : roundCsv(log);
  const type = format === "json" ? "application/json" : "text/csv";
  const url = URL.createObjectURL(new Blob([body], { type: type + ";charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "quayside-" + log.started_at.replace(/[:.]/g, "-") + "." + format;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

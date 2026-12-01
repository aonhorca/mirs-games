const RECENT_MS = 30 * 60 * 1000;
const keyFor = player => "waypoint-grip-calibration:" + player.trim().toLowerCase();

export function recentGripCalibration(player, filterMs, now = Date.now()) {
  try {
    const profile = JSON.parse(localStorage.getItem(keyFor(player)));
    if (profile && profile.filter_ms === filterMs && now >= profile.calibrated_at
      && now - profile.calibrated_at < RECENT_MS && Number.isFinite(profile.rest)
      && Number.isFinite(profile.max) && profile.rest >= 0 && profile.max <= 4 * 4095
      && profile.max - profile.rest >= 16) return profile;
  } catch {
    // A fresh capture is available when browser storage is disabled.
  }
  return null;
}

export function saveGripCalibration(player, calibration, filterMs) {
  const profile = { ...calibration, filter_ms: filterMs, calibrated_at: Date.now() };
  try {
    localStorage.setItem(keyFor(player), JSON.stringify(profile));
  } catch {
    // The running session can still use its capture.
  }
  return profile;
}

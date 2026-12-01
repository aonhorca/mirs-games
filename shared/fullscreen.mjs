const stage = document.querySelector(".deck > .viewport");
const button = stage.querySelector(".fullscreen-button");
const root = document.documentElement;
const icon = button.querySelector("use");
const iconPath = icon.getAttribute("href").split("#")[0];
let expanded = false;
let changing = false;

function isFullscreen() {
  return document.fullscreenElement === stage;
}

function render() {
  const active = expanded || isFullscreen();
  const name = active ? "Exit full screen" : "Full screen";
  root.classList.toggle("game-fullscreen", active);
  button.setAttribute("aria-label", name);
  button.title = name;
  icon.setAttribute("href", iconPath + "#" + (active ? "i-exit-fullscreen" : "i-fullscreen"));
}

async function exit() {
  expanded = false;
  if (isFullscreen()) await document.exitFullscreen();
}

async function toggle() {
  if (changing) return;
  changing = true;
  try {
    if (expanded || isFullscreen()) {
      await exit();
    } else {
      if (document.fullscreenEnabled && stage.requestFullscreen) {
        try {
          await stage.requestFullscreen();
        } catch {
          expanded = true;
        }
      } else {
        expanded = true;
      }
      if (button.closest("[hidden]")) await exit();
    }
  } finally {
    changing = false;
    render();
  }
}

button.addEventListener("click", toggle);
document.addEventListener("fullscreenchange", render);
window.addEventListener("keydown", event => {
  if (event.key !== "Escape" || (!expanded && !isFullscreen())) return;
  // Exit fullscreen before the game can handle Escape as a return to setup.
  event.preventDefault();
  event.stopImmediatePropagation();
  if (!event.repeat) toggle();
}, { capture: true });

// Returning to setup can hide the fullscreen control with the rest of the HUD.
const watchVisibility = new MutationObserver(() => {
  if ((expanded || isFullscreen()) && button.closest("[hidden]")) toggle();
});
for (let element = button; element !== stage; element = element.parentElement) {
  watchVisibility.observe(element, { attributeFilter: ["hidden"] });
}
render();

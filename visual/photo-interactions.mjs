// Native dialogs keep focus and keyboard handling. A photo can travel between its
// thumbnail and the viewer without blocking the next click.
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const sheets = new WeakMap();
const easeOut = "cubic-bezier(.2,.78,.25,1)";

function canMove() {
  return !reduced.matches && typeof Element.prototype.animate === "function";
}

export function settleSheet(dialog) {
  const state = sheets.get(dialog);
  if (!state || state.closing) return;
  for (const animation of state.animations) animation.cancel();
  state.animations = [];
  state.clearPhoto?.();
}

export function returnTo(dialog, button) {
  const state = sheets.get(dialog);
  if (state && button) state.opener = button;
}

function animateSheet(dialog, state, closing) {
  const shell = dialog.querySelector(".viewer-sheet") || dialog;
  const photo = dialog.querySelector("#picks .photo");
  const liveFrame = photo?.closest(".review-frame");
  const thumbnail = state.opener?.querySelector("img");
  const frame = thumbnail?.closest(".thumb-frame") || thumbnail;
  const large = (liveFrame || photo)?.getBoundingClientRect(), small = frame?.getBoundingClientRect();
  const source = photo?.getAttribute("src") || (thumbnail?.style.position !== "absolute" && thumbnail?.currentSrc);
  const travel = (liveFrame ? liveFrame.querySelector(".review-proof") || photo?.naturalWidth : source) &&
    large?.height > 0 && large.width > 0 && small?.width > 0 && small.top >= 0 && small.bottom <= innerHeight;
  const drawer=dialog.id==="taste-dialog",tray=dialog.id==="basket-dialog";
  const sheetOffset=tray||drawer&&matchMedia("(max-width:700px)").matches?"translateY(100%)":"translateX(100%)";
  const duration = drawer||tray ? (closing?205:320) : liveFrame ? (closing?145:175) : (closing?165:225);
  const options = {duration, easing: easeOut, direction: closing ? "reverse" : "normal"};
  const frames = drawer||tray ? [{transform:sheetOffset},{transform:"none"}] : travel
    ? [{opacity: liveFrame&&!closing ? .65 : 0}, {opacity: 1}]
    : [{opacity: 0, transform: "translateY(7px) scale(.985)"}, {opacity: 1, transform: "none"}];
  const animations = [shell.animate(frames, options)];
  if (travel) {
    // A review frame carries its preview and original through one transform.
    // Other sheets still need a floating copy to leave their clipped panels.
    let surface=liveFrame;
    if (!surface) {
      const copy = new Image();
      copy.className = "travelling-photo";
      copy.alt = "";
      copy.src = source;
      Object.assign(copy.style, {
        left:large.left+"px",top:large.top+"px",width:large.width+"px",height:large.height+"px"
      });
      dialog.append(copy);surface=copy;
      photo.style.visibility = "hidden";
      state.clearPhoto = () => {copy.remove(); photo.style.visibility = ""; state.clearPhoto = null;};
    }
    const from = "translate(" + (small.left - large.left) + "px," + (small.top - large.top) +
      "px) scale(" + small.width / large.width + "," + small.height / large.height + ")";
    animations.push(surface.animate([{transform:from,transformOrigin:"0 0"},{transform:"none",transformOrigin:"0 0"}],options));
  }
  state.animations = animations;
  return Promise.allSettled(animations.map(animation => animation.finished));
}

export function openSheet(dialog, opener = document.activeElement) {
  if (dialog.open) return;
  const state = {opener, animations: [], closing: false};
  sheets.set(dialog, state);
  delete dialog.dataset.closing;
  dialog.showModal();
  if (canMove()) animateSheet(dialog, state, false).then(() => {
    if (sheets.get(dialog) === state && !state.closing) state.clearPhoto?.();
  });
}

function dismiss(dialog) {
  const state = sheets.get(dialog);
  if (!state || !canMove()) {dialog.close(); return;}
  if (state.closing) return;
  settleSheet(dialog);
  state.closing = true;
  dialog.dataset.closing = "";
  animateSheet(dialog, state, true).then(() => {
    if (sheets.get(dialog) === state && dialog.open) dialog.close();
  });
}

for (const dialog of document.querySelectorAll("dialog")) {
  dialog.addEventListener("submit", event => {
    if (event.target.method !== "dialog") return;
    event.preventDefault();
    dismiss(dialog);
  });
  dialog.addEventListener("cancel", event => {event.preventDefault(); dismiss(dialog);});
  const outside = event => {
    if (event.target !== dialog) return false;
    if (dialog.id === "photo-preview") return true;
    const r = dialog.getBoundingClientRect();
    return event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom;
  };
  let beganOutside = false;
  dialog.addEventListener("pointerdown", event => {beganOutside = outside(event);});
  dialog.addEventListener("click", event => {if (beganOutside && outside(event)) dismiss(dialog);});
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    const state = sheets.get(dialog);
    if (!state) return;
    for (const animation of state.animations) animation.cancel();
    state.clearPhoto?.();
    sheets.delete(dialog);
    delete dialog.dataset.closing;
    if (state.opener?.isConnected && !state.opener.closest("[hidden]") &&
        ![...document.querySelectorAll("dialog[open]")].some(sheet => !sheet.contains(state.opener))) {
      state.opener.focus({preventScroll:true});
    }
  });
}

// The active segment follows the actual control, including on narrow screens,
// after a new platform replaces the ratios, or when a dialog becomes visible.
const groups = [...document.querySelectorAll("#formats, #genre, #album-tabs, #ret-groups")];
let pending = 0;
export function refreshSegments() {
  if (pending) return;
  pending = requestAnimationFrame(() => {
    pending = 0;
    for (const group of groups) {
      const item = group.querySelector('label:has(input:checked), button[aria-pressed="true"]');
      if (!item?.getClientRects().length) {delete group.dataset.indicator; continue;}
      const g = group.getBoundingClientRect(), r = item.getBoundingClientRect();
      group.style.setProperty("--segment-x", r.left - g.left + group.scrollLeft - group.clientLeft + "px");
      group.style.setProperty("--segment-y", r.top - g.top + group.scrollTop - group.clientTop + "px");
      group.style.setProperty("--segment-w", r.width + "px");
      group.style.setProperty("--segment-h", r.height + "px");
      group.dataset.indicator = "";
    }
  });
}
const observer = new MutationObserver(refreshSegments);
const sizeObserver = new ResizeObserver(refreshSegments);
for (const group of groups) {
  observer.observe(group, {childList:true, subtree:true, attributes:true, attributeFilter:["aria-pressed"]});
  sizeObserver.observe(group);
  group.addEventListener("change", refreshSegments);
}
document.fonts?.ready.then(refreshSegments);
refreshSegments();

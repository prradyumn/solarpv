// Full screen with the prefixed WebKit API as a fallback (older Safari / iPad). iPhone Safari has no full screen for pages at all:
// there the game can only run full screen when it is opened from the home screen (manifest.webmanifest, display: fullscreen),
// so the button shows a short "Add to Home Screen" tip instead.
const d = document, el = d.documentElement;
export const fsSupported = () => !!(d.fullscreenEnabled || d.webkitFullscreenEnabled);
export const docFullscreen = () => !!(d.fullscreenElement || d.webkitFullscreenElement);
export const isFullscreen = () => docFullscreen() || standalone();
// Chrome / Android also match "display-mode: fullscreen" while the PAGE is full screen (Fullscreen API), so that alone does not mean
// "opened from the home screen": only count it when no element is full screen, otherwise the button could never exit.
export const standalone = () => !docFullscreen() && (matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches || navigator.standalone === true);
export const isIOS = () => /iP(hone|od|ad)/.test(navigator.platform) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export function enterFullscreen() {
  try {
    const p = el.requestFullscreen ? el.requestFullscreen({ navigationUI: 'hide' }) : el.webkitRequestFullscreen ? el.webkitRequestFullscreen() : null;
    Promise.resolve(p).then(() => { if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {}); }).catch(() => {});
  } catch (e) {}
}
export function exitFullscreen() {
  try { if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); } catch (e) {}
  try { Promise.resolve((d.exitFullscreen || d.webkitExitFullscreen).call(d)).catch(() => {}); } catch (e) {}
}
export const onFullscreenChange = fn => ['fullscreenchange', 'webkitfullscreenchange'].forEach(ev => d.addEventListener(ev, fn));

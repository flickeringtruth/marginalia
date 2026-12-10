/* Keep the screen on. On by default; Settings > Interface > "Screen always on" turns it off.
   Two layers, because phones are inconsistent: the Screen Wake Lock API, plus a tiny silent looping video
   (the "NoSleep" trick) that keeps iOS and some Android browsers awake when the lock is refused or dropped.
   Both are released when the tab is hidden, so they are re-engaged when it is visible again.
   Flipping the Settings toggle on shows a toast with what actually happened (lock / video), for troubleshooting. */

import { showToast } from './components.js';

const KEY = 'marginalia.keepAwake';
// 64x64 black, 2 s, no audio track, H.264 baseline
const VIDEO = 'data:video/mp4;base64,AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAANKbW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAB9AAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAnR0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAB9AAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAEAAAABAAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAAfQAAAAAAABAAAAAAHsbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAAAoAAAAUABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABl21pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAVdzdGJsAAAAt3N0c2QAAAAAAAAAAQAAAKdhdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAEAAQABIAAAASAAAAAAAAAABFUxhdmM2MC4zMS4xMDIgbGlieDI2NAAAAAAAAAAAAAAAGP//AAAALWF2Y0MBQsAK/+EAFmdCwAraEJsBEAAAAwAQAAADAKDxImoBAARozjyAAAAAEHBhc3AAAAABAAAAAQAAABRidHJ0AAAAAAAAC9gAAAvYAAAAGHN0dHMAAAAAAAAAAQAAAAoAAAgAAAAAFHN0c3MAAAAAAAAAAQAAAAEAAAAcc3RzYwAAAAAAAAABAAAAAQAAAAoAAAABAAAAPHN0c3oAAAAAAAAAAAAAAAoAAAKcAAAACgAAAAoAAAAKAAAACgAAAAoAAAAKAAAACgAAAAoAAAAKAAAAFHN0Y28AAAAAAAAAAQAAA3oAAABidWR0YQAAAFptZXRhAAAAAAAAACFoZGxyAAAAAAAAAABtZGlyYXBwbAAAAAAAAAAAAAAAAC1pbHN0AAAAJal0b28AAAAdZGF0YQAAAAEAAAAATGF2ZjYwLjE2LjEwMAAAAAhmcmVlAAAC/m1kYXQAAAJ6BgX//3bcRem95tlIt5Ys2CDZI+7veDI2NCAtIGNvcmUgMTY0IHIzMTA4IDMxZTE5ZjkgLSBILjI2NC9NUEVHLTQgQVZDIGNvZGVjIC0gQ29weWxlZnQgMjAwMy0yMDIzIC0gaHR0cDovL3d3dy52aWRlb2xhbi5vcmcveDI2NC5odG1sIC0gb3B0aW9uczogY2FiYWM9MCByZWY9MSBkZWJsb2NrPTE6MDowIGFuYWx5c2U9MHgxOjB4MSBtZT1oZXggc3VibWU9MiBwc3k9MSBwc3lfcmQ9MS4wMDowLjAwIG1peGVkX3JlZj0wIG1lX3JhbmdlPTE2IGNocm9tYV9tZT0xIHRyZWxsaXM9MCA4eDhkY3Q9MCBjcW09MCBkZWFkem9uZT0yMSwxMSBmYXN0X3Bza2lwPTEgY2hyb21hX3FwX29mZnNldD0wIHRocmVhZHM9MSBsb29rYWhlYWRfdGhyZWFkcz0xIHNsaWNlZF90aHJlYWRzPTAgbnI9MCBkZWNpbWF0ZT0xIGludGVybGFjZWQ9MCBibHVyYXlfY29tcGF0PTAgc3RpdGNoYWJsZT0xIGNvbnN0cmFpbmVkX2ludHJhPTAgYmZyYW1lcz0wIHdlaWdodHA9MCBrZXlpbnQ9MjUwIGtleWludF9taW49NSBzY2VuZWN1dD00MCBpbnRyYV9yZWZyZXNoPTAgcmNfbG9va2FoZWFkPTEwIHJjPWNyZiBtYnRyZWU9MSBjcmY9MjMuMCBxY29tcD0wLjYwIHFwbWluPTAgcXBtYXg9NjkgcXBzdGVwPTQgaXBfcmF0aW89MS40MCBhcT0xOjEuMDAAgAAAABpliIQFP///D0UAASq/JycnXXXXXXXXXXXXgAAAAAZBmiAU8IwAAAAGQZpAFPCMAAAABkGaYBTwjAAAAAZBmoAU8IwAAAAGQZqgFPCMAAAABkGawBTwjAAAAAZBmuAU8IwAAAAGQZsAE/CMAAAABkGbIBLwjA==';

interface Sentinel { released: boolean; release(): Promise<void>; addEventListener(type: 'release', cb: () => void): void }

let lock: Sentinel | null = null;
let busy = false;
let installed = false;
let video: HTMLVideoElement | null = null;
let lastErr = '';

/** Always true: the video fallback works where the Wake Lock API does not. */
export function keepAwakeSupported(): boolean { return true; }

export function keepAwakeEnabled(): boolean {
  try { return localStorage.getItem(KEY) !== '0'; } catch { return true; }
}

function describe(): string {
  const wl = !!(lock && !lock.released);
  const vid = !!(video && !video.paused);
  const why = wl ? '' : ('wakeLock' in navigator ? (lastErr ? ' (' + lastErr + ')' : '') : ' (unsupported)');
  return 'Screen-on: lock ' + (wl ? 'yes' : 'no' + why) + ', video ' + (vid ? 'yes' : 'no');
}

export function setKeepAwake(on: boolean): void {
  try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* storage blocked */ }
  engage();
  if (on) setTimeout(() => showToast(describe()), 800);
}

function ensureVideo(): HTMLVideoElement {
  if (video) return video;
  const v = document.createElement('video');
  v.setAttribute('playsinline', ''); v.setAttribute('webkit-playsinline', '');
  v.setAttribute('aria-hidden', 'true'); v.setAttribute('tabindex', '-1');
  v.muted = true; v.loop = true; v.defaultMuted = true; v.preload = 'auto';
  v.src = VIDEO;
  v.style.cssText = 'position:fixed;left:0;bottom:0;width:2px;height:2px;opacity:.01;pointer-events:none;z-index:-1';
  document.body.appendChild(v);
  video = v;
  return v;
}

function playVideo(): void {
  const v = ensureVideo();
  if (!v.paused) return;
  const p = v.play();
  if (p) p.catch(() => { /* needs a tap first; retried on the next one */ });
}

async function sync(): Promise<void> {
  const want = keepAwakeEnabled() && document.visibilityState === 'visible';
  if (!want) {
    video?.pause();
    const l = lock; lock = null;
    if (l && !l.released) { try { await l.release(); } catch { /* already released */ } }
    return;
  }
  playVideo();
  if (!('wakeLock' in navigator) || (lock && !lock.released) || busy) return;
  busy = true;
  try {
    const s = await (navigator as any).wakeLock.request('screen') as Sentinel;
    lock = s; lastErr = '';
    // The browser or OS can drop the lock on its own: take it again straight away.
    s.addEventListener('release', () => { if (lock === s) { lock = null; setTimeout(engage, 300); } });
  } catch (e) { lastErr = (e as { name?: string })?.name || 'error'; /* refused (e.g. battery saver); the video fallback and the next tap retry */ }
  finally { busy = false; }
}

function engage(): void { void sync(); }

export function installKeepAwake(): void {
  if (installed) return;
  installed = true;
  document.addEventListener('visibilitychange', engage);
  // iOS only allows playback and some locks after a tap, so keep trying on interaction.
  for (const ev of ['pointerdown', 'touchend', 'click', 'keydown'])
    document.addEventListener(ev, engage, { passive: true, capture: true });
  engage();
}

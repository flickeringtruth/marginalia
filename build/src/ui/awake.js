/* Keep the screen on (Screen Wake Lock API). On by default; Settings > Interface > "Screen always on" turns it off.
   The lock is released by the browser whenever the tab is hidden, so it is re-requested when the tab is visible again. */
const KEY = 'marginalia.keepAwake';
let lock = null;
let busy = false;
let installed = false;
export function keepAwakeSupported() { return 'wakeLock' in navigator; }
export function keepAwakeEnabled() {
    try {
        return localStorage.getItem(KEY) !== '0';
    }
    catch {
        return true;
    }
}
export function setKeepAwake(on) {
    try {
        localStorage.setItem(KEY, on ? '1' : '0');
    }
    catch { /* storage blocked */ }
    void sync();
}
async function sync() {
    if (!keepAwakeSupported())
        return;
    const want = keepAwakeEnabled() && document.visibilityState === 'visible';
    if (!want) {
        const l = lock;
        lock = null;
        if (l && !l.released) {
            try {
                await l.release();
            }
            catch { /* already released */ }
        }
        return;
    }
    if ((lock && !lock.released) || busy)
        return;
    busy = true;
    try {
        const s = await navigator.wakeLock.request('screen');
        lock = s;
        s.addEventListener('release', () => { if (lock === s)
            lock = null; });
    }
    catch { /* denied (e.g. low battery); retried on the next tap */ }
    finally {
        busy = false;
    }
}
export function installKeepAwake() {
    if (installed)
        return;
    installed = true;
    document.addEventListener('visibilitychange', () => void sync());
    // Some browsers only grant the lock after a tap, so retry on interaction while it is missing.
    document.addEventListener('pointerdown', () => { if (!lock && keepAwakeEnabled())
        void sync(); }, { passive: true });
    void sync();
}

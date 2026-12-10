/* OPERA FIX (experimental). Opera on Android does not reliably keep the screen on with the Wake Lock API or the
   tiny hidden video. In Opera only, this makes that video bigger (still almost invisible, like a real playing
   video) and restarts it on every tap and every 2 s if the browser pauses it.
   To remove: delete this file (and build/src/ui/opera-fix.js) and the two lines marked "OPERA FIX" in shell.ts / shell.js.
   No imports on purpose. Does nothing in other browsers. */
export function installOperaFix() {
    if (!/\b(OPR|Opera)\b/.test(navigator.userAgent))
        return;
    const enabled = () => { try {
        return localStorage.getItem('marginalia.keepAwake') !== '0';
    }
    catch {
        return true;
    } };
    const kick = () => {
        const v = document.querySelector('video[tabindex="-1"][aria-hidden="true"]');
        if (!v)
            return;
        if (!enabled() || document.visibilityState !== 'visible') {
            v.pause();
            return;
        }
        v.style.cssText = 'position:fixed;left:0;bottom:0;width:48px;height:48px;opacity:.06;pointer-events:none;z-index:1';
        v.muted = true;
        v.loop = true;
        if (v.paused) {
            const p = v.play();
            if (p)
                p.catch(() => { });
        }
    };
    for (const ev of ['touchstart', 'touchend', 'pointerdown', 'click'])
        document.addEventListener(ev, kick, { passive: true, capture: true });
    document.addEventListener('visibilitychange', kick);
    setInterval(kick, 2000);
}

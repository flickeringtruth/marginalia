/* PDF SELECT + PDF BACKGROUND + PDF DICTIONARY BUTTON (experimental).

   PDF SELECT: PDF pages are pictures, so there was no text to select. This adds an invisible text layer (from PDF.js)
   to every page and plugs it into the reader's own selection engine, so selecting works exactly like in EPUBs:
   press and hold, drag the handles, the same menu (colours, Note, Look up, Ask AI, Copy, Share), and highlights
   are saved and drawn again when the page reloads. It works in paged and scroll mode.

   PDF BACKGROUND: Settings > Appearance > Interface > "Remove PDF background" (PDFs only). Makes the white page
   transparent and redraws black text in the current theme's text colour. Best for text PDFs; photos in grey
   tones are affected too. Coloured content is left as it is.

   PDF DICTIONARY BUTTON: the floating dictionary button (shown when the bars are hidden) now also appears in PDFs,
   with its "Keep dictionary button visible when bars are hidden" switch in Settings > Interface.

   To remove: delete this file (and build/src/ui/pdf-select.js) and the two lines marked "PDF SELECT" in v2.ts / v2.js. */
import { reader } from './dom.js';
const CSS = `
.pdf-text{position:absolute;inset:0;overflow:hidden;line-height:1;--scale-factor:1;-webkit-text-size-adjust:none;text-size-adjust:none;
  -webkit-user-select:text;user-select:text}
.pdf-text span,.pdf-text br{color:transparent;position:absolute;white-space:pre;cursor:text;transform-origin:0 0;-webkit-user-select:text;user-select:text}
html.pdf-clear .pdf-page,html.pdf-clear .pdf-slot{background:transparent!important;box-shadow:none!important}
body.is-pdf.dict-float:not(.chrome-on) #dictFloat{display:flex!important}
`;
const CLEAR_KEY = 'marginalia.pdfClear';
const clearOn = () => { try {
    return localStorage.getItem(CLEAR_KEY) === '1';
}
catch {
    return false;
} };
const setClear = (v) => { try {
    localStorage.setItem(CLEAR_KEY, v ? '1' : '0');
}
catch { /* ignore */ } };
/* ---------- text layer + highlights ---------- */
function wrap(root, s, e, make) {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    let pos = 0, n;
    while ((n = w.nextNode())) {
        nodes.push({ n, start: pos });
        pos += n.data.length;
    }
    for (const { n: t, start } of nodes) {
        const a = Math.max(0, s - start), b = Math.min(t.data.length, e - start);
        if (b <= a)
            continue;
        const r = document.createRange();
        r.setStart(t, a);
        r.setEnd(t, b);
        r.surroundContents(make());
    }
}
function paint(root, ch) {
    const list = reader().HL?.list || [];
    const total = (root.textContent || '').length;
    for (const h of list) {
        if (h.ch !== ch || h.end > total)
            continue;
        wrap(root, h.start, h.end, () => { const m = document.createElement('mark'); m.className = 'hl'; m.setAttribute('data-id', h.id); m.setAttribute('data-color', h.color); return m; });
    }
}
async function addTextLayer(book, i, host) {
    const lib = window.pdfjsLib;
    if (!lib || !lib.renderTextLayer || !host || host.querySelector('.pdf-text'))
        return;
    const page = await book.pdf.getPage(i + 1);
    const cssW = parseFloat(host.style.width) || host.clientWidth;
    const scale = cssW / page.getViewport({ scale: 1 }).width;
    const viewport = page.getViewport({ scale });
    const layer = document.createElement('div');
    layer.className = 'chap pdf-text'; // "chap" + data-ch make it a text root for the reader's selection and highlights
    layer.setAttribute('data-ch', String(i));
    layer.style.setProperty('--scale-factor', String(scale));
    host.insertBefore(layer, host.querySelector('.pdf-links')); // links stay on top
    const content = await page.getTextContent();
    await lib.renderTextLayer({ textContentSource: content, container: layer, viewport, textDivs: [] }).promise;
    paint(layer, i);
}
/* ---------- background removal ---------- */
function fgColor() {
    const v = getComputedStyle(document.documentElement).getPropertyValue('--fg').trim();
    if (v[0] === '#' && v.length >= 7)
        return [parseInt(v.slice(1, 3), 16), parseInt(v.slice(3, 5), 16), parseInt(v.slice(5, 7), 16)];
    const m = v.match(/[\d.]+/g);
    return m && m.length >= 3 ? [+m[0], +m[1], +m[2]] : [0, 0, 0];
}
function applyClear(c, on, fg) {
    const ctx = c.getContext && c.getContext('2d');
    if (!ctx || !c.width)
        return;
    if (!c._src) {
        if (!on)
            return;
        try {
            c._src = ctx.getImageData(0, 0, c.width, c.height);
        }
        catch {
            return;
        }
    }
    const src = c._src;
    if (!on) {
        if (c._clr) {
            ctx.putImageData(src, 0, 0);
            c._clr = null;
        }
        return;
    }
    const key = fg.join(',');
    if (c._clr === key)
        return;
    if (c._light === undefined) {
        let sum = 0, n = 0;
        const d = src.data;
        for (let i = 0; i < d.length; i += 388) {
            sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
            n++;
        }
        c._light = n > 0 && sum / n > 150;
    }
    if (!c._light)
        return; // dark PDFs are left alone
    const out = new ImageData(new Uint8ClampedArray(src.data), src.width, src.height), d = out.data;
    for (let i = 0; i < d.length; i += 4) {
        const r = d[i], g = d[i + 1], b = d[i + 2];
        if (Math.max(r, g, b) - Math.min(r, g, b) > 48)
            continue; // coloured pixels stay as they are
        const L = 0.299 * r + 0.587 * g + 0.114 * b;
        d[i] = fg[0];
        d[i + 1] = fg[1];
        d[i + 2] = fg[2];
        d[i + 3] = L >= 246 ? 0 : 255 - L;
    }
    ctx.putImageData(out, 0, 0);
    c._clr = key;
}
/* ---------- mount ---------- */
export function mountPdfSelect() {
    const R = reader();
    const App = R.App;
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    // Every PDF page gets a text layer, and the background option, as soon as it is drawn.
    const hookBook = (b) => {
        if (!b || b.__pdfSel || b.type !== 'pdf' || !b.renderPageWrap)
            return;
        b.__pdfSel = true;
        const orig = b.renderPageWrap.bind(b);
        b.renderPageWrap = async (i, ...rest) => {
            const host = await orig(i, ...rest);
            try {
                const c = host.querySelector('canvas');
                if (c && clearOn())
                    applyClear(c, true, fgColor());
            }
            catch { /* optional */ }
            addTextLayer(b, i, host).catch(() => { });
            return host;
        };
    };
    // The reader's selection asks the renderer which text root is under the finger.
    const rootAt = (x, y) => {
        const e = document.elementFromPoint(x, y);
        return (e && e.closest && e.closest('.pdf-text')) || document.querySelector('.pdf-text');
    };
    const track = (key, fn) => {
        let cur = App[key];
        try {
            Object.defineProperty(App, key, { configurable: true, enumerable: true, get: () => cur, set: (v) => { cur = v; fn(v); } });
        }
        catch { /* keep going */ }
        fn(cur);
    };
    track('book', hookBook);
    track('r', v => { if (v && App.book && App.book.__pdfSel)
        v.rootAt = rootAt; });
    // The reader turns press-and-hold selection off for PDFs. For one touch on PDF text, tell it this is not a PDF.
    let spoof = null;
    const restore = () => { if (!spoof)
        return; spoof.b.type = 'pdf'; R.S.highlightMode = spoof.hm; spoof = null; };
    window.addEventListener('pointerdown', (e) => {
        const b = App.book;
        if (!b || !b.__pdfSel || !e.target?.closest?.('.pdf-text'))
            return;
        restore();
        spoof = { b, hm: R.S.highlightMode };
        b.type = 'pdf-text';
        R.S.highlightMode = true;
    }, { capture: true, passive: true });
    for (const t of ['pointerup', 'pointercancel'])
        window.addEventListener(t, () => { setTimeout(restore, 0); }, { capture: true });
    // Background removal follows the option and the theme colour.
    let lastOn = null, lastFg = '';
    setInterval(() => {
        const on = clearOn(), fg = fgColor(), key = fg.join(',');
        document.documentElement.classList.toggle('pdf-clear', on);
        if (on === lastOn && key === lastFg && !on)
            return;
        lastOn = on;
        lastFg = key;
        document.querySelectorAll('canvas.pdf-page').forEach(c => { try {
            applyClear(c, on, fg);
        }
        catch { /* ignore */ } });
    }, 500);
    // Settings > Appearance > Interface gets these options while a PDF is open.
    const addSwitch = (grp, attr, text, get, set, hintText) => {
        if (grp.querySelector('[' + attr + ']'))
            return;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'v2-toggle';
        btn.setAttribute('role', 'switch');
        btn.setAttribute(attr, '');
        btn.setAttribute('aria-checked', String(get()));
        const label = document.createElement('span');
        label.textContent = text;
        const tr = document.createElement('span');
        tr.className = 'track';
        tr.setAttribute('aria-hidden', 'true');
        const thumb = document.createElement('span');
        thumb.className = 'thumb';
        tr.appendChild(thumb);
        btn.append(label, tr);
        btn.addEventListener('click', () => { set(!get()); btn.setAttribute('aria-checked', String(get())); });
        const nodes = [btn];
        if (hintText) {
            const p = document.createElement('p');
            p.className = 'v2-hint';
            p.textContent = hintText;
            nodes.push(p);
        }
        const h3 = grp.querySelector('h3');
        const ref = h3 ? h3.nextSibling : grp.firstChild;
        for (const n of nodes)
            grp.insertBefore(n, ref);
    };
    const inject = () => {
        const grp = document.querySelector('.v2-settings section.grp[aria-label="Interface"]');
        if (!grp || !App.book || !App.book.__pdfSel)
            return;
        addSwitch(grp, 'data-pdf-dict', 'Keep dictionary button visible when bars are hidden', () => !!R.S.dictFloat, v => { void R.setSetting('dictFloat', v); }, null);
        addSwitch(grp, 'data-pdf-clear', 'Remove PDF background', clearOn, setClear, 'Makes the white page transparent and shows the text in your theme\u2019s text colour. Works best with text PDFs.');
    };
    new MutationObserver(inject).observe(document.body, { childList: true, subtree: true });
}

/* PDF SELECT (experimental): selectable text in PDFs.
   PDF pages are drawn as pictures, so there was no text to select. This adds an invisible text layer (from PDF.js)
   on top of each page, plus a touch gesture: press and hold a word to select it, drag to extend, then tap Copy.
   The reader's own press-and-hold is off for PDFs, so the two never fight.
   To remove: delete this file (and build/src/ui/pdf-select.js) and the two lines marked "PDF SELECT" in v2.ts / v2.js. */
import { reader } from './dom.js';
const CSS = `
.pdf-text{position:absolute;inset:0;overflow:hidden;line-height:1;--scale-factor:1;-webkit-text-size-adjust:none;text-size-adjust:none;
  -webkit-user-select:text;user-select:text}
.pdf-text span,.pdf-text br{color:transparent;position:absolute;white-space:pre;cursor:text;transform-origin:0 0;-webkit-user-select:text;user-select:text}
.pdf-text ::selection{background:rgba(0,120,255,.35);color:transparent}
.pdf-sel-bar{position:fixed;z-index:2147483000;display:flex;gap:2px;padding:4px;border-radius:10px;background:rgba(28,28,30,.96);box-shadow:0 4px 16px rgba(0,0,0,.35)}
.pdf-sel-bar button{min-height:36px;padding:0 14px;border:0;border-radius:8px;background:none;color:#fff;font:600 14px/1 system-ui,sans-serif;cursor:pointer}
.pdf-sel-bar button:active{background:rgba(255,255,255,.15)}
`;
async function addTextLayer(book, i, wrap) {
    const lib = window.pdfjsLib;
    if (!lib || !lib.renderTextLayer || !wrap || wrap.querySelector('.pdf-text'))
        return;
    const page = await book.pdf.getPage(i + 1);
    const cssW = parseFloat(wrap.style.width) || wrap.clientWidth;
    const scale = cssW / page.getViewport({ scale: 1 }).width;
    const viewport = page.getViewport({ scale });
    const layer = document.createElement('div');
    layer.className = 'pdf-text';
    layer.style.setProperty('--scale-factor', String(scale));
    wrap.insertBefore(layer, wrap.querySelector('.pdf-links')); // links stay on top
    const content = await page.getTextContent();
    await lib.renderTextLayer({ textContentSource: content, container: layer, viewport, textDivs: [] }).promise;
}
function caretAt(x, y) {
    const d = document;
    let r = null;
    if (d.caretPositionFromPoint) {
        const p = d.caretPositionFromPoint(x, y);
        if (p) {
            r = document.createRange();
            r.setStart(p.offsetNode, p.offset);
            r.collapse(true);
        }
    }
    else if (d.caretRangeFromPoint)
        r = d.caretRangeFromPoint(x, y);
    if (!r || r.startContainer.nodeType !== 3 || !r.startContainer.parentElement?.closest('.pdf-text'))
        return null;
    return r;
}
function wordAt(c) {
    const node = c.startContainer, text = node.data, w = /[\p{L}\p{N}'\u2019-]/u;
    let i = c.startOffset, j = i;
    if (!w.test(text[i] || '') && w.test(text[i - 1] || '')) {
        i--;
        j--;
    }
    while (i > 0 && w.test(text[i - 1]))
        i--;
    while (j < text.length && w.test(text[j]))
        j++;
    if (j <= i)
        return null;
    const r = document.createRange();
    r.setStart(node, i);
    r.setEnd(node, j);
    return r;
}
export function mountPdfSelect() {
    const App = reader().App;
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    // Add the text layer to every PDF page as soon as a PDF book is set.
    const hook = (b) => {
        if (!b || b.type !== 'pdf' || b.__pdfSel || !b.renderPageWrap)
            return;
        b.__pdfSel = true;
        const orig = b.renderPageWrap.bind(b);
        b.renderPageWrap = async (i, ...rest) => {
            const wrap = await orig(i, ...rest);
            addTextLayer(b, i, wrap).catch(() => { });
            return wrap;
        };
    };
    let cur = App.book;
    try {
        Object.defineProperty(App, 'book', { configurable: true, enumerable: true, get: () => cur, set: (v) => { cur = v; hook(v); } });
    }
    catch { /* keep going without the hook */ }
    hook(cur);
    // Press-and-hold selection.
    let timer = 0, down = null;
    let active = false, anchor = null, synth = false;
    let bar = null;
    const sel = () => window.getSelection();
    const clearBar = () => { bar?.remove(); bar = null; };
    const showBar = () => {
        const s = sel();
        if (!s.rangeCount || s.isCollapsed)
            return;
        const rect = s.getRangeAt(0).getBoundingClientRect();
        clearBar();
        const copy = document.createElement('button');
        copy.type = 'button';
        copy.textContent = 'Copy';
        const b = document.createElement('div');
        b.className = 'pdf-sel-bar';
        b.appendChild(copy);
        document.body.appendChild(b);
        bar = b;
        const w = b.offsetWidth, top = rect.top - 52 < 8 ? rect.bottom + 10 : rect.top - 52;
        b.style.left = Math.max(8, Math.min(innerWidth - w - 8, rect.left + rect.width / 2 - w / 2)) + 'px';
        b.style.top = top + 'px';
        copy.addEventListener('click', () => {
            const text = sel().toString();
            const done = () => { copy.textContent = 'Copied'; setTimeout(() => { clearBar(); sel().removeAllRanges(); }, 700); };
            if (navigator.clipboard && navigator.clipboard.writeText)
                navigator.clipboard.writeText(text).then(done, () => { document.execCommand('copy'); done(); });
            else {
                document.execCommand('copy');
                done();
            }
        });
    };
    const extend = (x, y) => {
        const c = caretAt(x, y);
        if (!c || !anchor)
            return;
        const rng = document.createRange();
        if (c.compareBoundaryPoints(Range.START_TO_START, anchor) < 0) {
            rng.setStart(c.startContainer, c.startOffset);
            rng.setEnd(anchor.endContainer, anchor.endOffset);
        }
        else {
            rng.setStart(anchor.startContainer, anchor.startOffset);
            rng.setEnd(c.startContainer, c.startOffset);
        }
        sel().removeAllRanges();
        sel().addRange(rng);
    };
    const start = () => {
        if (!down)
            return;
        const c = caretAt(down.x, down.y), w = c && wordAt(c);
        if (!w)
            return;
        active = true;
        anchor = w;
        sel().removeAllRanges();
        sel().addRange(w);
        if (navigator.vibrate) {
            try {
                navigator.vibrate(8);
            }
            catch { /* ignore */ }
        }
        // Tell the reader this touch is neither a tap nor a swipe, so lifting the finger does nothing else.
        const stage = document.getElementById('stage');
        if (stage) {
            synth = true;
            try {
                stage.dispatchEvent(new PointerEvent('pointermove', { pointerId: down.id, pointerType: down.type, clientX: down.x, clientY: down.y + 11, bubbles: true }));
            }
            catch { /* ignore */ }
            synth = false;
        }
    };
    window.addEventListener('pointerdown', (e) => {
        if (bar && !bar.contains(e.target))
            clearBar();
        active = false;
        clearTimeout(timer);
        down = null;
        if (e.pointerType === 'mouse' || !e.target?.closest?.('.pdf-text'))
            return;
        down = { id: e.pointerId, x: e.clientX, y: e.clientY, type: e.pointerType };
        timer = window.setTimeout(start, 430);
    }, { capture: true, passive: true });
    window.addEventListener('pointermove', (e) => {
        if (!down || e.pointerId !== down.id || synth)
            return;
        if (!active) {
            if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) {
                clearTimeout(timer);
                down = null;
            }
            return;
        }
        e.stopImmediatePropagation();
        extend(e.clientX, e.clientY);
    }, { capture: true });
    const end = (e) => {
        if (!down || e.pointerId !== down.id)
            return;
        clearTimeout(timer);
        const was = active;
        active = false;
        down = null;
        if (was)
            showBar();
    };
    window.addEventListener('pointerup', end, { capture: true });
    window.addEventListener('pointercancel', end, { capture: true });
}

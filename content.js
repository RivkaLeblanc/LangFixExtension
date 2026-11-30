// content.js
// 1. Ctrl+Shift+C: ממיר את הטקסט המסומן (או את המילה האחרונה) לפי מפת המקלדת.
// 2. אחרי רווח: אם המילה האחרונה נראית כמו שפה שגויה, מוצגת בועה "האם התכוונת…?" ו-Tab מאשר.
// אין החלפה אוטומטית.

const WORD_RE = /^[a-zA-Zא-ת,.;/']+$/;
const SPACE_RE = /[\s ]/;
const TEXT_INPUT_TYPES = new Set(['text', 'search', 'url', 'tel', '']);

// ---------- עזרים ----------
function isTextField(el) {
    return el instanceof Element && !el.readOnly && !el.disabled &&
        (el.tagName === 'TEXTAREA' ||
            (el.tagName === 'INPUT' && TEXT_INPUT_TYPES.has((el.type || '').toLowerCase())));
}

function send(message) {
    return new Promise((resolve) => {
        try {
            chrome.runtime.sendMessage(message, (response) => {
                if (chrome.runtime.lastError) return resolve(null);
                resolve(response || null);
            });
        } catch (e) {
            resolve(null); // התוסף עודכן/נטען מחדש
        }
    });
}

// המילה האחרונה לפני הסמן (אחרי רווח סיום שהוקלד)
function lastWordBefore(text, caret) {
    let wordEnd = caret;
    while (wordEnd > 0 && SPACE_RE.test(text[wordEnd - 1])) wordEnd--;
    if (wordEnd === caret) return null;
    let start = wordEnd;
    while (start > 0 && !SPACE_RE.test(text[start - 1])) start--;
    const word = text.slice(start, wordEnd);
    if (!word || !WORD_RE.test(word)) return null;
    return { word, start, wordEnd, end: caret };
}

// מחליף טקסט בשדה input/textarea תוך עדכון המצב של אתרי React/Vue
function setFieldRange(target, start, end, replacement) {
    const newValue = target.value.slice(0, start) + replacement + target.value.slice(end);
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(target), 'value')?.set;
    if (setter) setter.call(target, newValue); else target.value = newValue;
    const caret = start + replacement.length;
    target.setSelectionRange(caret, caret);
    target.dispatchEvent(new Event('input', { bubbles: true }));
}

// ---------- בועת הצעה ----------
let bubble = null;
let pending = null; // {apply: fn, valid: fn}

function hideBubble() {
    if (bubble) { bubble.remove(); bubble = null; }
    pending = null;
}

function showBubble(anchorRect, suggestion, apply, valid) {
    hideBubble();
    bubble = document.createElement('div');
    bubble.setAttribute('dir', 'auto');
    bubble.textContent = `האם התכוונת: ${suggestion} ?   (Tab)`;
    bubble.style.cssText = [
        'all:initial', 'position:fixed', 'z-index:2147483647', 'background:#1f2937', 'color:#fff',
        'font:13px/1.4 Arial,sans-serif', 'padding:5px 10px', 'border-radius:6px',
        'box-shadow:0 2px 8px rgba(0,0,0,.3)', 'pointer-events:none', 'direction:rtl',
    ].join(';');
    document.documentElement.appendChild(bubble);
    const top = Math.min(anchorRect.bottom + 6, window.innerHeight - 40);
    const left = Math.max(4, Math.min(anchorRect.left, window.innerWidth - bubble.offsetWidth - 4));
    bubble.style.top = `${top}px`;
    bubble.style.left = `${left}px`;
    pending = { apply, valid };
    setTimeout(() => { if (pending && pending.apply === apply) hideBubble(); }, 8000);
}

// ---------- בדיקה אחרי רווח ----------
async function checkAfterSpace(target) {
    if (isTextField(target)) {
        if (target.selectionStart == null || target.selectionStart !== target.selectionEnd) return;
        const caret = target.selectionStart;
        const found = lastWordBefore(target.value, caret);
        if (!found) return;
        const snapshot = target.value.slice(found.start, found.end);
        const res = await send({ type: 'CHECK_WORD', word: found.word });
        if (!res || !res.suggestion) return;
        const suggestion = res.suggestion;
        const spaces = snapshot.slice(found.word.length);
        const valid = () => target.value.slice(found.start, found.end) === snapshot && target.selectionStart === caret;
        if (!valid()) return;
        showBubble(target.getBoundingClientRect(), suggestion, () => {
            setFieldRange(target, found.start, found.end, suggestion + spaces);
        }, valid);
    } else if (target.isContentEditable) {
        const sel = window.getSelection();
        if (!sel || !sel.rangeCount || !sel.isCollapsed) return;
        const range = sel.getRangeAt(0);
        const node = range.startContainer;
        if (node.nodeType !== Node.TEXT_NODE) return;
        const caret = range.startOffset;
        const found = lastWordBefore(node.textContent, caret);
        if (!found) return;
        const snapshot = node.textContent.slice(found.start, found.end);
        const res = await send({ type: 'CHECK_WORD', word: found.word });
        if (!res || !res.suggestion) return;
        const suggestion = res.suggestion;
        const spaces = snapshot.slice(found.word.length);
        const valid = () => {
            const s = window.getSelection();
            return node.isConnected && node.textContent.slice(found.start, found.end) === snapshot &&
                s.rangeCount && s.anchorNode === node && s.anchorOffset === caret;
        };
        if (!valid()) return;
        let rect = range.getBoundingClientRect();
        if (!rect || (!rect.width && !rect.height && !rect.top)) rect = target.getBoundingClientRect();
        showBubble(rect, suggestion, () => {
            const r = document.createRange();
            r.setStart(node, found.start);
            r.setEnd(node, found.end);
            const s = window.getSelection();
            s.removeAllRanges();
            s.addRange(r);
            document.execCommand('insertText', false, suggestion + spaces);
        }, valid);
    }
}

// ---------- המרה ידנית: Ctrl+Shift+C ----------
async function convertSelection(target) {
    if (isTextField(target)) {
        let start = target.selectionStart, end = target.selectionEnd;
        if (start == null) return;
        if (start === end) { // אין סימון: המילה האחרונה לפני הסמן
            const text = target.value;
            end = start;
            while (end > 0 && SPACE_RE.test(text[end - 1])) end--;
            start = end;
            while (start > 0 && !SPACE_RE.test(text[start - 1])) start--;
            if (start === end) return;
        }
        const original = target.value.slice(start, end);
        const res = await send({ type: 'CONVERT_TEXT', text: original });
        if (!res || res.text === original || target.value.slice(start, end) !== original) return;
        setFieldRange(target, start, end, res.text);
        target.setSelectionRange(start, start + res.text.length);
    } else if (target.isContentEditable) {
        const sel = window.getSelection();
        if (!sel || !sel.rangeCount) return;
        if (sel.isCollapsed) { // אין סימון: מרחיבים אחורה למילה האחרונה
            const node = sel.anchorNode;
            if (!node || node.nodeType !== Node.TEXT_NODE) return;
            const text = node.textContent;
            let end = sel.anchorOffset;
            while (end > 0 && SPACE_RE.test(text[end - 1])) end--;
            let start = end;
            while (start > 0 && !SPACE_RE.test(text[start - 1])) start--;
            if (start === end) return;
            sel.setBaseAndExtent(node, start, node, end);
        }
        const original = sel.toString();
        if (!original) return;
        const res = await send({ type: 'CONVERT_TEXT', text: original });
        if (!res || res.text === original) return;
        document.execCommand('insertText', false, res.text);
    }
}

// ---------- מאזינים ----------
document.addEventListener('keydown', (event) => {
    const target = event.target;

    // קיצור המרה (event.code לא תלוי בפריסת המקלדת הפעילה)
    if (event.ctrlKey && event.shiftKey && !event.altKey && event.code === 'KeyC') {
        if (isTextField(target) || (target instanceof Element && target.isContentEditable)) {
            event.preventDefault();
            event.stopPropagation();
            hideBubble();
            convertSelection(target);
        }
        return; // מחוץ לשדות הקלדה הקיצור נשאר של Chrome (Inspect)
    }

    // Tab מאשר את ההצעה שמוצגת
    if (pending && event.key === 'Tab' && !event.ctrlKey && !event.altKey && !event.shiftKey) {
        if (pending.valid()) {
            event.preventDefault();
            event.stopPropagation();
            const apply = pending.apply;
            hideBubble();
            apply();
            return;
        }
    }

    // כל מקש אחר סוגר את הבועה (מקשי מודיפיירים לא)
    if (pending && !['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) hideBubble();
}, true);

document.addEventListener('keyup', (event) => {
    if (event.code !== 'Space' || event.isComposing) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    checkAfterSpace(target);
}, true);

document.addEventListener('mousedown', hideBubble, true);
window.addEventListener('blur', hideBubble);

// content.js
const LOG_PREFIX = '%c[LangFix:Content]';
const LOG_STYLE = 'color: #00bcd4; font-weight: bold;';
const SUCCESS_STYLE = 'color: #4CAF50; font-weight: bold; font-size: 13px;';
const WARN_STYLE = 'color: #ff9800; font-weight: bold;';

console.log(`${LOG_PREFIX} Extension injected and ready.`, LOG_STYLE);

document.addEventListener('keyup', (event) => {
    if (event.code !== 'Space') return;

    const target = event.target;
    const isInput = target.tagName === 'INPUT' && target.type !== 'password';
    const isTextarea = target.tagName === 'TEXTAREA';
    const isEditableDiv = target.isContentEditable || target.getAttribute('contenteditable') === 'true';

    if (!isInput && !isTextarea && !isEditableDiv) return;

    console.groupCollapsed(`${LOG_PREFIX} Space detected on: <${target.tagName.toLowerCase()}>`, LOG_STYLE);

    // ==========================================
    // מסלול א': טיפול ב-INPUT ו-TEXTAREA (הקוד המוכר שלנו)
    // ==========================================
    if (isInput || isTextarea) {
        const caretPos = target.selectionStart;
        const textUpToCaret = target.value.substring(0, caretPos);
        const trimmedText = textUpToCaret.trimRight();
        const lastWordStart = trimmedText.lastIndexOf(' ') + 1;
        const lastWord = trimmedText.substring(lastWordStart);

        if (!lastWord ||!/^[a-zA-Zא-ת,.;/']+$/.test(lastWord)) {
            console.groupEnd();
            return;
        }

        chrome.runtime.sendMessage({ type: "CHECK_WORD", word: lastWord }, (response) => {
            if (response && response.suggestion) {
                console.log(`%c🎯 MATCH (Input)! Replaced with: "${response.suggestion}"`, SUCCESS_STYLE);
                const beforeWord = target.value.substring(0, lastWordStart);
                const afterWord = target.value.substring(caretPos);
                const newValue = beforeWord + response.suggestion + ' ' + afterWord;

                const prototype = Object.getPrototypeOf(target);
                const valueSetter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
                if (valueSetter) valueSetter.call(target, newValue);
                else target.value = newValue;

                target.dispatchEvent(new Event('input', { bubbles: true }));
                const newCaretPos = lastWordStart + response.suggestion.length + 1;
                target.setSelectionRange(newCaretPos, newCaretPos);
            }
        });
    }

    // ==========================================
    // מסלול ב': טיפול ב-ContentEditable (החלק החדש!)
    // ==========================================
    if (isEditableDiv) {
        // 1. מקבלים את אובייקט הבחירה/סמן של הדפדפן
        const selection = window.getSelection();
        if (!selection.rangeCount) { console.groupEnd(); return; }

        // 2. מקבלים את ה-Range (המיקום המדויק שבו נמצא הסמן בתוך ה-HTML)
        const range = selection.getRangeAt(0);
        const textNode = range.startContainer; // האלמנט שמחזיק את הטקסט עצמו

        // הגנה: מוודאים שאנחנו אכן נמצאים בתוך אלמנט טקסט
        if (textNode.nodeType !== Node.TEXT_NODE) { console.groupEnd(); return; }

        const fullText = textNode.textContent;
        const caretPos = range.startOffset; // מיקום הסמן בתוך מחרוזת הטקסט הזו

        // 3. חילוץ המילה האחרונה לפני הסמן (בדיוק כמו באינפוט)
        const textUpToCaret = fullText.substring(0, caretPos);
        const trimmedText = textUpToCaret.trimRight();
        const lastWordStart = trimmedText.lastIndexOf(' ') + 1;
        const lastWord = trimmedText.substring(lastWordStart);

        if (!lastWord || !/^[a-zA-Zא-ת,.;/']+$/.test(lastWord)) {
            console.groupEnd();
            return;
        }

        console.log(`[ContentEditable] Target word: "${lastWord}"`);

        // 4. שליחה ל-Background לבדיקה
        console.log("Sending to background:", lastWord);

chrome.runtime.sendMessage({ type: "CHECK_WORD", word: lastWord }, (response) => {
    // לוג חדש - לבדוק מה בכלל חוזר מהצד השני
    console.log("Response received from Background:", response); 

    if (chrome.runtime.lastError) {
        console.error("Communication error:", chrome.runtime.lastError.message);
        return;
    }
            if (response && response.suggestion) {
    console.log(`%c🎯 MATCH! Replacing...`, 'color: green;');

    // 1. הגדרת ה-Range על המילה השגויה
    range.setStart(textNode, lastWordStart);
    range.setEnd(textNode, caretPos);

    // 2. סימון ה-Range כבחירה הנוכחית של המשתמש
    selection.removeAllRanges();
    selection.addRange(range);

    // 3. שימוש ב-execCommand כדי "להקליד" את המילה החדשה
    // הפקודה 'insertText' גורמת לעורך של ג'ימייל להבין שהטקסט השתנה
    document.execCommand('insertText', false, response.suggestion + ' ');

    // 4. שיגור אירוע input כדי לעדכן את המערכת של האתר (React/Vue/Angular)
    target.dispatchEvent(new Event('input', { bubbles: true }));
}
        });
    }

    console.groupEnd();
}, true);
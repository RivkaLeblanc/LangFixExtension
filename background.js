// background.js — מזהה מילים שהוקלדו בפריסת מקלדת שגויה (עברית <-> אנגלית)

// ==========================================
// 1. מילונים (נטענים מקבצים בתיקיית dict/)
// ==========================================
// he.txt: רשימת מילים של Hspell (AGPL-3.0). en.txt: Hunspell en_US מורחב (wooorm/dictionaries).
// הקבצים נוצרו מקבצי .dic/.aff; ראו dict/README.md.

// תוספות ידניות למילים נפוצות שאולי חסרות במילונים
const EXTRA_HEBREW = ['מייל', 'תוסף', 'אשמח', 'ניפגש', 'סבבה', 'אלן', 'הלן'];
const EXTRA_ENGLISH = ['ok', 'okay', 'hi', 'email', 'thanks', 'hello', 'bye', 'yes', 'no', 'the', 'a', 'i'];

const HEBREW_PREFIXES = ['ו', 'ש', 'מ', 'ב', 'כ', 'ל', 'ה'];
const MIN_SUGGESTION_LENGTH = 3; // מילים קצרות מדי נותנות יותר מדי התאמות מקריות

let hebrewWords = new Set(EXTRA_HEBREW);
let englishWords = new Set(EXTRA_ENGLISH);

async function loadList(file, target) {
    const res = await fetch(chrome.runtime.getURL(file));
    const text = await res.text();
    for (const w of text.split(/\r?\n/)) if (w) target.add(w);
}

// נטען פעם אחת בכל הפעלה של ה-service worker
const dictionariesReady = Promise.all([
    loadList('dict/he.txt', hebrewWords),
    loadList('dict/en.txt', englishWords),
]).catch((e) => console.error('[LangFix] Failed to load dictionaries:', e));

// ==========================================
// 2. מפת מקלדת (פריסה עברית סטנדרטית)
// ==========================================
const KEYBOARD_MAP = {
    'q': '/', 'w': "'", 'e': 'ק', 'r': 'ר', 't': 'א', 'y': 'ט', 'u': 'ו', 'i': 'ן', 'o': 'ם', 'p': 'פ',
    'a': 'ש', 's': 'ד', 'd': 'ג', 'f': 'כ', 'g': 'ע', 'h': 'י', 'j': 'ח', 'k': 'ל', 'l': 'ך', ';': 'ף', "'": ',',
    'z': 'ז', 'x': 'ס', 'c': 'ב', 'v': 'ה', 'b': 'נ', 'n': 'מ', 'm': 'צ', ',': 'ת', '.': 'ץ', '/': '.'
};
const REVERSE_KEYBOARD_MAP = Object.fromEntries(
    Object.entries(KEYBOARD_MAP).map(([key, value]) => [value, key])
);

// ==========================================
// 3. לוגיקה
// ==========================================
function translateWord(word, map) {
    let out = '';
    for (const char of word.toLowerCase()) out += map[char] || char;
    return out;
}

function isValidHebrewWord(word, depth = 0) {
    if (hebrewWords.has(word)) return true;
    if (depth >= 2) return false;
    // אות שימוש בראש המילה; מה שנשאר חייב להיות באורך סביר
    if (HEBREW_PREFIXES.includes(word[0]) && word.length - 1 >= MIN_SUGGESTION_LENGTH) {
        return isValidHebrewWord(word.slice(1), depth + 1);
    }
    return false;
}

function isValidEnglishWord(word) {
    return englishWords.has(word.toLowerCase());
}

// מקבל מילה ומחזיר הצעת תיקון (או null)
function getSuggestion(word) {
    if (typeof word !== 'string' || !word) return null;
    const lower = word.toLowerCase();

    // הוקלד באנגלית (על המקלדת) -> אולי התכוונו לעברית
    if (/^[a-z,.;']+$/.test(lower) && /[a-z]/.test(lower)) {
        if (isValidEnglishWord(lower)) return null; // מילה אנגלית תקינה, לא נוגעים
        const hebrew = translateWord(lower, KEYBOARD_MAP);
        if (hebrew.length < MIN_SUGGESTION_LENGTH) return null;
        return isValidHebrewWord(hebrew) ? hebrew : null;
    }

    // הוקלד בעברית -> אולי התכוונו לאנגלית
    if (/^[א-ת,.;/']+$/.test(word) && /[א-ת]/.test(word)) {
        if (isValidHebrewWord(word)) return null; // מילה עברית תקינה, לא נוגעים
        const english = translateWord(word, REVERSE_KEYBOARD_MAP);
        if (english.length < MIN_SUGGESTION_LENGTH) return null;
        return isValidEnglishWord(english) ? english : null;
    }

    return null;
}

// מילים אנגליות קצרות (1-2 אותיות) שנחשבות תקינות; המילון מכיל גם קיצורים ואותיות בודדות
const SHORT_ENGLISH_WORDS = new Set([
    'a', 'i', 'am', 'an', 'as', 'at', 'be', 'by', 'do', 'go', 'he', 'hi', 'if', 'in', 'is', 'it',
    'me', 'my', 'no', 'of', 'ok', 'on', 'or', 'so', 'to', 'up', 'us', 'we',
]);

// המרת טקסט שלם (בקיצור מקשים). מילה תקינה בשפה שלה נשארת כמו שהיא,
// אלא אם force=true (למשל כשסומנה מילה אחת בלבד).
function convertToken(token, force) {
    const m = token.match(/^([("\[]*)(.*?)([!?:")\]]*)$/);
    const lead = m[1], core = m[2], trail = m[3];
    if (!core) return token;
    const hasHeb = /[א-ת]/.test(core);
    const hasLat = /[a-zA-Z]/.test(core);
    if (hasHeb === hasLat) return token; // מעורב, או בלי אותיות (מספרים וכו')

    const bare = core.replace(/[.,;/']+$/, '');
    if (!force && bare) {
        if (hasLat && (bare.length >= 3 || SHORT_ENGLISH_WORDS.has(bare.toLowerCase())) &&
            isValidEnglishWord(bare)) return token;
        if (hasHeb && isValidHebrewWord(bare)) return token;
    }
    const map = hasLat ? KEYBOARD_MAP : REVERSE_KEYBOARD_MAP;
    return lead + translateWord(core, map) + trail;
}

function convertText(text) {
    const parts = text.split(/(\s+)/);
    const tokens = parts.filter((p) => p && !/^\s+$/.test(p));
    const force = tokens.length === 1;
    return parts.map((p) => (/^\s*$/.test(p) ? p : convertToken(p, force))).join('');
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request && request.type === 'CONVERT_TEXT') {
        dictionariesReady.then(() => sendResponse({ text: convertText(String(request.text || '')) }));
        return true;
    }
    if (request && request.type === 'CHECK_WORD') {
        // ממתינים לטעינת המילונים (רלוונטי אחרי שה-service worker התעורר)
        dictionariesReady.then(() => sendResponse({ suggestion: getSuggestion(request.word) }));
        return true; // תשובה אסינכרונית
    }
    return false;
});

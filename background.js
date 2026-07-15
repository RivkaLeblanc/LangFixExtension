// background.js

// ==========================================
// 1. הגדרות שפה, מילונים ומיפוי מקלדת
// ==========================================

// TODO: זהו מילון זמני וחלקי לצורך בדיקות ופיתוח ראשוני.
// לשימוש אמיתי (Production), יש להחליף אותו במילון עברי מלא (למשל מפרויקט Hspell).
// מומלץ לשמור את המילון המלא כקובץ JSON מקומי בתיקייה ולטעון אותו בעזרת ()fetch בטעינת התוסף.

const HEBREW_DICTIONARY = new Set([
    'בסדר', 'אני', 'שלום', 'תודה', 'הלו', 'מה', 'קורה', 'בוקר', 'טוב', 'מייל', 
    'המשך', 'יום', 'נעים', 'שבוע', 'אלן', 'הלן', 'אנא', 'בבקשה', 'מצורף', 'הקובץ',
    'הטקסט', 'הבנתי', 'אשמח', 'לדעת', 'מתי', 'ניפגש', 'פגישה', 'לוח', 'זמנים', 'עדכון',
    'חזרה', 'אליך', 'אליי', 'אנחנו', 'אתה', 'את', 'הם', 'הן', 'עבודה', 'פרויקט', 'תוסף'
]);

// הוספנו מילון אנגלי בסיסי לבדיקת תקינות התרגום מעברית לאנגלית
const ENGLISH_DICTIONARY = new Set([
    'hello', 'thanks', 'good', 'morning', 'mail', 'day', 'week', 'please', 
    'attached', 'file', 'text', 'understood', 'meeting', 'update', 'back', 
    'you', 'we', 'they', 'work', 'project', 'extension', 'the', 'is', 'a', 'to', 'in'
]);

const HEBREW_PREFIXES = ['ו', 'ש', 'מ', 'ב', 'כ', 'ל', 'ה'];

// מפת המקלדת: אנגלית לעברית
const KEYBOARD_MAP = {
    'q': '/', 'w': "'", 'e': 'ק', 'r': 'ר', 't': 'א', 'y': 'ט', 'u': 'ו', 'i': 'ן', 'o': 'ם', 'p': 'פ',
    'a': 'ש', 's': 'ד', 'd': 'ג', 'f': 'כ', 'g': 'ע', 'h': 'י', 'j': 'ח', 'k': 'ל', 'l': 'ך', ';': 'ף', "'": 'ץ',
    'z': 'ז', 'x': 'ס', 'c': 'ב', 'v': 'ה', 'b': 'נ', 'n': 'מ', 'm': 'צ', ',': 'ת', '.': 'ץ', '/': '.'
};

// קסם: יצירת מפה הפוכה (עברית לאנגלית) באופן אוטומטי מתוך המפה הקיימת
const REVERSE_KEYBOARD_MAP = Object.fromEntries(
    Object.entries(KEYBOARD_MAP).map(([key, value]) => [value, key])
);

// ==========================================
// 2. פונקציות עזר (לוגיקת תרגום וזיהוי)
// ==========================================

// פונקציית תרגום כללית שמקבלת מילה ואת המפה המבוקשת
function translateWord(word, map) {
    let translatedWord = '';
    for (let char of word.toLowerCase()) {
        translatedWord += map[char] || char;
    }
    return translatedWord;
}

// פונקציה חכמה לבדיקת מילה בעברית (כולל אותיות יחס)
function isValidHebrewWord(word) {
    if (HEBREW_DICTIONARY.has(word)) {
        return true;
    }
    if (word.length <= 2) {
        return false;
    }

    const firstChar = word.charAt(0);
    if (HEBREW_PREFIXES.includes(firstChar)) {
        const remainder = word.slice(1);
        if (isValidHebrewWord(remainder)) {
            return true;
        }
    }
    return false;
}

// ==========================================
// 3. המוח של התוסף (האזנה להודעות)
// ==========================================

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.type === "CHECK_WORD") {
        const originalWord = request.word.toLowerCase();
        
        // זיהוי באיזו שפה המשתמש התחיל להקליד (על המקלדת)
        const isEnglishInput = /^[a-z,.;']+$/.test(originalWord);
        const isHebrewInput = /^[א-ת,.;/']+$/.test(originalWord); // תומך גם בתווי פיסוק בעברית

        // --- מקרה 1: הוקלד באנגלית, צריך לתרגם לעברית ---
        if (isEnglishInput) {
            const translatedToHebrew = translateWord(originalWord, KEYBOARD_MAP);
            
            if (isValidHebrewWord(translatedToHebrew)) {
                console.log(`[ServiceWorker] 🎯 Valid HEBREW word: "${translatedToHebrew}"`);
                sendResponse({ suggestion: translatedToHebrew });
            } else {
                console.log(`[ServiceWorker] ❌ Discarded HEBREW: "${translatedToHebrew}"`);
                sendResponse({ suggestion: null });
            }
        } 
        
        // --- מקרה 2: הוקלד בעברית, צריך לתרגם לאנגלית ---
        else if (isHebrewInput) {
            const translatedToEnglish = translateWord(originalWord, REVERSE_KEYBOARD_MAP);
            
            if (ENGLISH_DICTIONARY.has(translatedToEnglish)) {
                console.log(`[ServiceWorker] 🎯 Valid ENGLISH word: "${translatedToEnglish}"`);
                sendResponse({ suggestion: translatedToEnglish });
            } else {
                console.log(`[ServiceWorker] ❌ Discarded ENGLISH: "${translatedToEnglish}"`);
                sendResponse({ suggestion: null });
            }
        } 
        
        // --- מקרה 3: שפה מעורבת או לא מזוהה (לא נוגעים) ---
        else {
            sendResponse({ suggestion: null });
        }
    }
    
    // קריטי ב-Manifest V3: אומר לדפדפן שהתשובה תחזור בצורה אסינכרונית
    return true; 
});
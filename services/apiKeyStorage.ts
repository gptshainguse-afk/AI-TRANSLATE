export const API_KEY_STORAGE_KEY = 'audio-translator-pro.gemini-api-key';

export interface SavedApiKey {
    key: string;
    error: string | null;
}

export function loadSavedApiKey(): SavedApiKey {
    try {
        return { key: window.localStorage.getItem(API_KEY_STORAGE_KEY)?.trim() || '', error: null };
    } catch {
        return {
            key: '',
            error: '無法讀取此瀏覽器的已儲存 Key。請重新輸入，仍可用於本次處理。',
        };
    }
}

export function saveApiKey(key: string): string | null {
    if (!key.trim()) return '請先輸入 Gemini API Key。';
    try {
        window.localStorage.setItem(API_KEY_STORAGE_KEY, key.trim());
        return null;
    } catch {
        return '瀏覽器不允許儲存 Key。本次仍可使用目前輸入的 Key，重新整理後需再輸入。';
    }
}

export function clearSavedApiKey(): string | null {
    try {
        window.localStorage.removeItem(API_KEY_STORAGE_KEY);
        return null;
    } catch {
        return '已清空本次輸入，但無法刪除瀏覽器中儲存的 Key。請至瀏覽器設定清除此網站的資料。';
    }
}

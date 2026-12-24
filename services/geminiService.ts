import type { GoogleGenAI as GeminiClient, File as GeminiFile } from '@google/genai';
import { AUDIO_SYSTEM_INSTRUCTION, buildAudioPrompt, type OutputType } from './audioPrompts';

export type { OutputType } from './audioPrompts';

export interface ProcessAudioOptions {
    file: File;
    apiKey: string;
    sourceLang: string;
    targetLang: string;
    outputType: OutputType;
    onChunk?: (chunk: string) => void;
    onProgress?: (message: string) => void;
}

export const MAX_AUDIO_BYTES = 2_000_000_000;
const MODEL = 'gemini-3.8-flash';
const FILE_READY_TIMEOUT_MS = 5 * 60_000;

const MIME_TYPES: Record<string, string> = {
    'audio/mpeg': 'audio/mpeg',
    'audio/mp3': 'audio/mpeg',
    'audio/x-mp3': 'audio/mpeg',
    'audio/wav': 'audio/wav',
    'audio/x-wav': 'audio/wav',
    'audio/wave': 'audio/wav',
    'audio/vnd.wave': 'audio/wav',
    'audio/aiff': 'audio/aiff',
    'audio/x-aiff': 'audio/aiff',
    'audio/aac': 'audio/aac',
    'audio/x-aac': 'audio/aac',
    'audio/aacp': 'audio/aac',
    'audio/ogg': 'audio/ogg',
    'application/ogg': 'audio/ogg',
    'audio/flac': 'audio/flac',
    'audio/x-flac': 'audio/flac',
    'audio/m4a': 'audio/m4a',
    'audio/x-m4a': 'audio/m4a',
    'audio/mp4': 'audio/m4a',
    'audio/opus': 'audio/opus',
    'audio/webm': 'audio/webm',
};

const EXTENSION_TYPES: Record<string, string> = {
    mp3: 'audio/mpeg',
    mpeg: 'audio/mpeg',
    mpga: 'audio/mpeg',
    wav: 'audio/wav',
    wave: 'audio/wav',
    m4a: 'audio/m4a',
    aac: 'audio/aac',
    flac: 'audio/flac',
    ogg: 'audio/ogg',
    oga: 'audio/ogg',
    opus: 'audio/opus',
    aif: 'audio/aiff',
    aiff: 'audio/aiff',
    weba: 'audio/webm',
};

class AudioProcessingError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'AudioProcessingError';
    }
}

/** Normalize browser MIME aliases without mistaking a video for an audio file. */
export function getAudioMimeType(file: Pick<File, 'name' | 'type'>): string {
    const mimeType = file.type.toLowerCase().split(';')[0].trim();
    const extension = file.name.toLowerCase().split('.').pop() || '';
    if (mimeType.startsWith('video/')) {
        throw new AudioProcessingError('目前支援音訊檔。請先將影片轉成 MP3、M4A 或 WAV 音訊。');
    }
    if (MIME_TYPES[mimeType]) return MIME_TYPES[mimeType];

    // Some operating systems omit a MIME type for voice recordings.
    if (!mimeType || mimeType === 'application/octet-stream' ||
        (mimeType === 'application/mp4' && extension === 'm4a')) {
        const inferredType = EXTENSION_TYPES[extension];
        if (inferredType) return inferredType;
    }
    throw new AudioProcessingError('不支援此音訊格式。請選擇 MP3、M4A、WAV、AAC、FLAC、OGG、Opus 或 AIFF 檔案。');
}

export function validateAudioFile(file: File): string {
    if (!file || !Number.isFinite(file.size) || file.size <= 0) {
        throw new AudioProcessingError('請選擇有內容的音訊檔，空白檔案無法處理。');
    }
    if (file.size > MAX_AUDIO_BYTES) {
        throw new AudioProcessingError('音訊檔超過 2 GB。請先分段或壓縮音訊後再上傳。');
    }
    return getAudioMimeType(file);
}

const wait = (milliseconds: number) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

async function waitForFile(client: GeminiClient, uploadedFile: GeminiFile): Promise<GeminiFile & { uri: string }> {
    const deadline = Date.now() + FILE_READY_TIMEOUT_MS;
    let currentFile = uploadedFile;
    while (currentFile.state !== 'ACTIVE') {
        if (currentFile.state === 'FAILED') {
            throw new AudioProcessingError('Gemini 無法讀取這份音訊。請確認檔案可正常播放，或轉成 MP3、M4A、WAV 後重試。');
        }
        if (!currentFile.name) {
            throw new AudioProcessingError('未取得有效的音訊上傳結果，請重新上傳。');
        }
        const remaining = deadline - Date.now();
        if (remaining <= 0) {
            throw new AudioProcessingError('Gemini 準備音訊的時間過長，這次處理尚未完成。請稍後重試，或先將長錄音分段。');
        }
        await wait(Math.min(1_500, remaining));
        const requestTime = deadline - Date.now();
        if (requestTime <= 0) continue;
        currentFile = await client.files.get({
            name: currentFile.name,
            config: { httpOptions: { timeout: Math.min(30_000, requestTime) } },
        });
    }
    if (!currentFile.uri) {
        throw new AudioProcessingError('未取得可使用的音訊上傳結果，請重新上傳。');
    }
    return { ...currentFile, uri: currentFile.uri };
}

/** Return only application-authored errors; provider messages may contain credentials or URLs. */
function readableError(error: unknown): Error {
    if (error instanceof AudioProcessingError) return error;
    const details = typeof error === 'object' && error !== null
        ? error as { status?: unknown; message?: unknown; name?: unknown }
        : {};
    const status = typeof details.status === 'number' ? details.status : undefined;
    const message = typeof details.message === 'string' ? details.message : '';
    if (status === 401 || /api[_ -]?key[_ -]?invalid|api key not valid|invalid api.?key/i.test(message)) {
        return new Error('Gemini API Key 無效或已失效。請在首頁更新 Key 後重試。');
    }
    if (status === 403) {
        return new Error('此 API Key 沒有使用權限。請確認已啟用 Gemini API，且 Key 的網站、API 與模型使用限制允許這次請求。');
    }
    if (status === 429 || /resource_exhausted|quota exceeded|rate.?limit/i.test(message)) {
        return new Error('已達 Gemini 的速率或用量限制。請稍後重試，並確認此 API Key 的可用額度。');
    }
    if (details.name === 'AbortError' || details.name === 'TimeoutError' || /timed? ?out|timeout/i.test(message)) {
        return new Error('與 Gemini 的連線逾時，這次處理尚未完成。請確認網路後重試，或先將長錄音分段。');
    }
    if (/failed to fetch|fetch failed|network.?error|load failed|network request failed/i.test(message)) {
        return new Error('無法連線至 Gemini。請檢查網路連線，並確認瀏覽器或網路設定沒有阻擋 Google API。');
    }
    if (status === 413) {
        return new Error('Gemini 拒絕了這份檔案的大小。請先分段或壓縮音訊後再上傳。');
    }
    if (status === 404) {
        return new Error('Gemini 找不到所需的模型或音訊檔案。請確認此 Key 可使用目前模型，並重新上傳。');
    }
    if (status === 400) {
        return new Error('Gemini 無法處理這份錄音。請確認音訊可正常播放，且格式與長度符合 Gemini 限制。');
    }
    if (status !== undefined && status >= 500) {
        return new Error('Gemini 服務暫時無法完成處理，請稍後重試。');
    }
    return new Error('音訊處理未完成。請確認網路、API Key 與音訊檔案後重試。');
}

/** Upload directly to Gemini so large recordings do not pass through a Vercel function. */
export async function processAudio(options: ProcessAudioOptions): Promise<string> {
    const { file, sourceLang, targetLang, outputType, onChunk, onProgress } = options;
    const apiKey = options.apiKey.trim();
    if (!apiKey) throw new AudioProcessingError('請先在首頁填入 Gemini API Key。');
    if (/\s/.test(apiKey)) throw new AudioProcessingError('API Key 不應包含空白或換行，請重新貼上完整的 Key。');
    const mimeType = validateAudioFile(file);
    const prompt = buildAudioPrompt({ sourceLang, targetLang, outputType });
    let client: GeminiClient | undefined;
    let uploadedName: string | undefined;

    try {
        const { GoogleGenAI } = await import('@google/genai');
        client = new GoogleGenAI({ apiKey, httpOptions: { timeout: 15 * 60_000 } });
        onProgress?.('正在將音訊上傳至 Gemini…');
        const uploadedFile = await client.files.upload({
            file,
            // Keep HTTP options on the client: per-upload options replace SDK resumable-upload headers.
            config: { mimeType, displayName: file.name.slice(0, 512) },
        });
        uploadedName = uploadedFile.name;
        if (!uploadedName) {
            throw new AudioProcessingError('未取得有效的音訊上傳結果，請重新上傳。');
        }
        onProgress?.('音訊已上傳，正在準備辨識…');
        const readyFile = await waitForFile(client, uploadedFile);
        onProgress?.(outputType === 'meeting_minutes' ? '正在整理會議紀錄…' : '正在產生逐字稿…');

        const response = await client.models.generateContentStream({
            model: MODEL,
            contents: [{
                role: 'user',
                parts: [
                    { fileData: { fileUri: readyFile.uri, mimeType } },
                    { text: prompt },
                ],
            }],
            config: {
                systemInstruction: AUDIO_SYSTEM_INSTRUCTION,
                maxOutputTokens: 65_536,
                responseMimeType: 'text/plain',
            },
        });

        let fullText = '';
        let completed = false;
        for await (const chunk of response) {
            const blocked = chunk.promptFeedback?.blockReason;
            if (blocked && blocked !== 'BLOCKED_REASON_UNSPECIFIED') {
                throw new AudioProcessingError('Gemini 未提供這份錄音的處理結果。請檢查音訊內容，或改用其他合適的轉寫方式。');
            }
            const candidate = chunk.candidates?.[0];
            const reason = candidate?.finishReason;
            if (reason && !['STOP', 'MAX_TOKENS', 'FINISH_REASON_UNSPECIFIED'].includes(reason)) {
                throw new AudioProcessingError('Gemini 中止了輸出，內容尚未完整。畫面上已出現的文字只能視為部分結果。');
            }
            const text = candidate?.content?.parts
                ?.filter((part) => typeof part.text === 'string' && !part.thought)
                .map((part) => part.text)
                .join('') || '';
            if (text) {
                fullText += text;
                onChunk?.(text);
            }
            if (reason === 'MAX_TOKENS') {
                throw new AudioProcessingError('輸出已達 Gemini 的長度上限，逐字稿或會議紀錄尚未完整。請保留目前的部分結果，並將錄音分段後重新處理。');
            }
            if (reason === 'STOP') completed = true;
        }

        if (!completed) {
            throw new AudioProcessingError('回應在確認完成前中斷。畫面上已出現的文字只能視為部分結果，請重新處理。');
        }
        if (!fullText.trim()) {
            throw new AudioProcessingError('Gemini 未回傳文字。請確認錄音有清楚可辨識的語音後再試一次。');
        }
        return fullText.trim();
    } catch (error: unknown) {
        throw readableError(error);
    } finally {
        if (client && uploadedName) {
            try {
                await client.files.delete({
                    name: uploadedName,
                    config: { httpOptions: { timeout: 10_000 } },
                });
            } catch {
                // Best-effort cleanup must not discard a completed result or expose API details.
            }
        }
    }
}

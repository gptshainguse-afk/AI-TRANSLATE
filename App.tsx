import React, { useEffect, useRef, useState } from 'react';
import { processAudio, validateAudioFile, type OutputType } from './services/geminiService';
import { clearSavedApiKey, loadSavedApiKey, saveApiKey } from './services/apiKeyStorage';
import { LANGUAGES } from './constants';

const OUTPUT_TYPES: { value: OutputType; label: string; description: string }[] = [
    { value: 'transcript', label: '逐字稿', description: '依發言順序整理內容，標示發言者與時間。' },
    { value: 'meeting_minutes', label: '會議紀錄', description: '彙整議題、討論重點、決議與後續待辦。' },
];
const INPUT_CLASS = 'w-full p-3 bg-gray-50 dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-primary-500 focus:outline-none text-gray-900 dark:text-white disabled:opacity-60';
const SECONDARY_BUTTON_CLASS = 'px-4 py-2 text-sm font-medium rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-primary-500';

interface ResultInfo {
    fileName: string;
    outputType: OutputType;
    targetLang: string;
}

const App: React.FC = () => {
    const [initialKey] = useState(loadSavedApiKey);
    const [apiKey, setApiKey] = useState(initialKey.key);
    const [savedKey, setSavedKey] = useState(initialKey.key);
    const [showKey, setShowKey] = useState(false);
    const [keyMessage, setKeyMessage] = useState<string | null>(null);
    const [storageError, setStorageError] = useState(initialKey.error);
    const [sourceLang, setSourceLang] = useState('auto');
    const [targetLang, setTargetLang] = useState('zh-TW');
    const [outputType, setOutputType] = useState<OutputType>('transcript');
    const [audioFile, setAudioFile] = useState<File | null>(null);
    const [transcription, setTranscription] = useState('');
    const [resultInfo, setResultInfo] = useState<ResultInfo | null>(null);
    const [isLoading, setIsLoading] = useState(false);
    const [isPartialResult, setIsPartialResult] = useState(false);
    const [progress, setProgress] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [copyError, setCopyError] = useState<string | null>(null);
    const [isCopied, setIsCopied] = useState(false);
    const requestInFlight = useRef(false);
    const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => () => {
        if (copyTimer.current) clearTimeout(copyTimer.current);
    }, []);

    const handleSaveKey = () => {
        const trimmedKey = apiKey.trim();
        const failure = saveApiKey(trimmedKey);
        setStorageError(failure);
        setKeyMessage(null);
        if (!failure) {
            setApiKey(trimmedKey);
            setSavedKey(trimmedKey);
            setKeyMessage('已儲存至此瀏覽器，下次開啟會自動帶入。');
        }
    };

    const handleClearKey = () => {
        const failure = clearSavedApiKey();
        setApiKey('');
        setShowKey(false);
        setStorageError(failure);
        setKeyMessage(failure ? null : '已清除儲存的 Key。');
        if (!failure) setSavedKey('');
    };

    const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file) return;
        try {
            validateAudioFile(file);
        } catch (err) {
            setAudioFile(null);
            setError(err instanceof Error ? err.message : '請選擇有效的音訊檔案。');
            event.target.value = '';
            return;
        }
        setAudioFile(file);
        setError(null);
    };

    const handleProcess = async () => {
        if (requestInFlight.current) return;
        if (!apiKey.trim()) {
            setError('請先在上方輸入 Gemini API Key。');
            return;
        }
        if (!audioFile) {
            setError('請先選擇音訊檔案。');
            return;
        }
        requestInFlight.current = true;
        setIsLoading(true);
        setError(null);
        setCopyError(null);
        setIsCopied(false);
        setIsPartialResult(false);
        setTranscription('');
        setProgress('正在準備音訊…');
        setResultInfo({ fileName: audioFile.name, outputType, targetLang });

        try {
            const result = await processAudio({
                file: audioFile,
                apiKey: apiKey.trim(),
                sourceLang,
                targetLang,
                outputType,
                onChunk: (chunk) => setTranscription((previous) => previous + chunk),
                onProgress: setProgress,
            });
            setTranscription(result);
            setProgress('處理完成。');
        } catch (err) {
            setIsPartialResult(true);
            setError(err instanceof Error ? err.message : '處理失敗，請稍後再試。');
            setProgress('處理中斷。');
        } finally {
            requestInFlight.current = false;
            setIsLoading(false);
        }
    };

    const handleCopy = async () => {
        setCopyError(null);
        try {
            await navigator.clipboard.writeText(transcription);
            setIsCopied(true);
            if (copyTimer.current) clearTimeout(copyTimer.current);
            copyTimer.current = setTimeout(() => setIsCopied(false), 2000);
        } catch {
            setCopyError('瀏覽器無法存取剪貼簿，請選取文字自行複製，或下載 TXT。');
        }
    };

    const handleDownload = () => {
        if (!transcription || !resultInfo) return;
        const baseName = resultInfo.fileName.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]/g, '_');
        const label = resultInfo.outputType === 'meeting_minutes' ? '會議紀錄' : '逐字稿';
        const blob = new Blob(['\uFEFF', transcription], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `${baseName}_${label}${isPartialResult ? '_部分結果' : ''}.txt`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    };

    const currentOutputLabel = outputType === 'meeting_minutes' ? '會議紀錄' : '逐字稿';
    const resultLabel = resultInfo?.outputType === 'meeting_minutes' ? '會議紀錄' : '逐字稿';
    const resultLanguage = resultInfo?.targetLang === 'source'
        ? '保留原文'
        : LANGUAGES.find((language) => language.value === resultInfo?.targetLang)?.label;
    const keyIsSaved = Boolean(apiKey.trim()) && apiKey.trim() === savedKey;

    return (
        <div className="bg-gray-100 dark:bg-gray-900 min-h-screen p-4 sm:py-10 font-sans transition-colors duration-300">
            <div className="w-full max-w-3xl mx-auto bg-white dark:bg-gray-800 rounded-2xl shadow-xl p-6 sm:p-10">
                <header className="text-center mb-8">
                    <h1 className="text-3xl sm:text-4xl font-bold text-gray-800 dark:text-white">Audio Translator Pro</h1>
                    <p className="text-gray-500 dark:text-gray-400 mt-3">上傳錄音，產生逐字稿或會議紀錄，也能翻譯成指定語言。</p>
                </header>

                <main>
                    <section aria-labelledby="api-key-heading" className="mb-8 p-5 bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700 rounded-xl">
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                            <h2 id="api-key-heading" className="font-semibold text-gray-800 dark:text-white">Gemini API Key</h2>
                            <span className="text-xs text-gray-500 dark:text-gray-400">{keyIsSaved ? '已儲存' : apiKey.trim() ? '尚未儲存變更' : '尚未設定'}</span>
                        </div>
                        <label htmlFor="api-key" className="sr-only">Gemini API Key</label>
                        <div className="flex gap-2">
                            <input
                                id="api-key"
                                type={showKey ? 'text' : 'password'}
                                value={apiKey}
                                onChange={(event) => { setApiKey(event.target.value); setKeyMessage(null); }}
                                placeholder="貼上你的 Gemini API Key"
                                autoComplete="off"
                                autoCapitalize="none"
                                spellCheck={false}
                                aria-describedby="api-key-help"
                                disabled={isLoading}
                                className={`${INPUT_CLASS} min-w-0`}
                            />
                            <button type="button" onClick={() => setShowKey(!showKey)} disabled={isLoading} aria-pressed={showKey} aria-label={showKey ? '隱藏 API Key' : '顯示 API Key'} className={`${SECONDARY_BUTTON_CLASS} shrink-0`}>
                                {showKey ? '隱藏' : '顯示'}
                            </button>
                        </div>
                        <div className="flex flex-wrap gap-2 mt-3">
                            <button type="button" onClick={handleSaveKey} disabled={isLoading || !apiKey.trim()} className={`${SECONDARY_BUTTON_CLASS} bg-white dark:bg-gray-800`}>儲存 Key</button>
                            <button type="button" onClick={handleClearKey} disabled={isLoading || (!apiKey && !savedKey && !storageError)} className={SECONDARY_BUTTON_CLASS}>清除 Key</button>
                        </div>
                        <p id="api-key-help" className="text-xs leading-5 text-gray-500 dark:text-gray-400 mt-3">Key 僅儲存在此瀏覽器，處理時用於連線 Google Gemini；共用電腦使用後請清除。儲存後重新整理可沿用，未儲存的 Key 也可用於本次處理。</p>
                        {keyMessage && <p role="status" className="text-sm text-green-700 dark:text-green-400 mt-2">{keyMessage}</p>}
                        {storageError && <p role="alert" className="text-sm text-amber-800 dark:text-amber-300 mt-2">{storageError}</p>}
                    </section>

                    <fieldset disabled={isLoading} className="mb-6">
                        <legend className="text-sm font-semibold text-gray-700 dark:text-gray-200 mb-3">輸出類型</legend>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            {OUTPUT_TYPES.map((type) => (
                                <label key={type.value} className={`flex gap-3 p-4 border rounded-xl cursor-pointer transition-colors ${outputType === type.value ? 'border-primary-600 bg-primary-50 dark:bg-primary-900/20' : 'border-gray-300 dark:border-gray-600'} ${isLoading ? 'opacity-60 cursor-not-allowed' : ''}`}>
                                    <input type="radio" name="output-type" value={type.value} checked={outputType === type.value} onChange={() => setOutputType(type.value)} className="mt-1 accent-blue-600" />
                                    <span>
                                        <span className="block font-semibold text-gray-800 dark:text-white">{type.label}</span>
                                        <span className="block text-sm leading-5 text-gray-500 dark:text-gray-400 mt-1">{type.description}</span>
                                    </span>
                                </label>
                            ))}
                        </div>
                    </fieldset>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 mb-6">
                        <div>
                            <label htmlFor="source-lang" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">錄音語言</label>
                            <select id="source-lang" value={sourceLang} onChange={(event) => setSourceLang(event.target.value)} disabled={isLoading} className={INPUT_CLASS}>
                                <option value="auto">自動偵測（含多語言）</option>
                                {LANGUAGES.map((language) => <option key={language.value} value={language.value}>{language.label}</option>)}
                            </select>
                        </div>
                        <div>
                            <label htmlFor="target-lang" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">輸出語言</label>
                            <select id="target-lang" value={targetLang} onChange={(event) => setTargetLang(event.target.value)} disabled={isLoading} className={INPUT_CLASS}>
                                <option value="source">保留原文（不翻譯）</option>
                                {LANGUAGES.map((language) => <option key={language.value} value={language.value}>{language.label}</option>)}
                            </select>
                        </div>
                    </div>

                    <div className="mb-6">
                        <label htmlFor="audio-upload" className={`block p-6 border-2 border-dashed border-gray-300 dark:border-gray-600 rounded-xl text-center focus-within:ring-2 focus-within:ring-primary-500 ${isLoading ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-700'}`}>
                            <span className="block font-medium text-gray-700 dark:text-gray-200 break-words">{audioFile ? audioFile.name : '選擇錄音檔案'}</span>
                            <span className="block text-sm text-gray-500 dark:text-gray-400 mt-2">{audioFile ? `${(audioFile.size / 1024 / 1024).toFixed(1)} MB，點此更換檔案` : '支援 M4A、MP3、WAV、FLAC 等音訊格式'}</span>
                            <input id="audio-upload" type="file" accept="audio/*,.m4a,.mp3,.wav,.aac,.ogg,.oga,.flac,.aiff,.aif,.opus,.weba" className="sr-only" onChange={handleFileChange} disabled={isLoading} />
                        </label>
                    </div>

                    <button type="button" onClick={handleProcess} disabled={!audioFile || !apiKey.trim() || isLoading} className="w-full px-8 py-3 bg-primary-600 text-white font-semibold rounded-lg hover:bg-primary-700 disabled:bg-primary-300 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary-500 dark:focus:ring-offset-gray-800 transition-colors">
                        {isLoading ? '正在處理…' : `產生${currentOutputLabel}`}
                    </button>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-3 text-center">音訊會送至 Google Gemini 處理，使用你填入的 API Key 額度。</p>
                    {progress && <p role="status" className="mt-3 text-sm text-center text-primary-700 dark:text-primary-300">{progress}</p>}
                    {error && <div role="alert" className="mt-5 p-4 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-600 text-red-700 dark:text-red-300 rounded-lg">{error}</div>}

                    <section aria-labelledby="result-heading" aria-busy={isLoading} className="mt-8">
                        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                            <h2 id="result-heading" className="text-lg font-semibold text-gray-800 dark:text-white">{resultInfo ? resultLabel : '輸出結果'}{isPartialResult && transcription ? '（未完成，僅部分結果）' : ''}</h2>
                            {transcription && !isLoading && (
                                <div className="flex gap-2">
                                    <button type="button" onClick={handleCopy} className={SECONDARY_BUTTON_CLASS}>{isCopied ? '已複製' : '複製文字'}</button>
                                    <button type="button" onClick={handleDownload} className={SECONDARY_BUTTON_CLASS}>下載 TXT</button>
                                </div>
                            )}
                        </div>
                        {resultInfo && <p className="text-xs text-gray-500 dark:text-gray-400 mb-3 break-words">{resultInfo.fileName}，{resultLanguage}</p>}
                        {copyError && <p role="alert" className="text-sm text-amber-800 dark:text-amber-300 mb-3">{copyError}</p>}
                        <div tabIndex={0} className="min-h-[200px] bg-gray-50 dark:bg-gray-900 rounded-xl p-5 text-sm leading-7 text-gray-700 dark:text-gray-300 whitespace-pre-wrap break-words focus:outline-none focus:ring-2 focus:ring-primary-500">
                            {isLoading && !transcription ? (
                                <div className="flex flex-col justify-center items-center gap-4 min-h-[160px]">
                                    <div aria-hidden="true" className="animate-spin rounded-full h-9 w-9 border-4 border-primary-100 border-t-primary-600" />
                                    <span className="text-gray-500 dark:text-gray-400">正在處理錄音，文字產生後會顯示在這裡。</span>
                                </div>
                            ) : transcription || <span className="text-gray-400 dark:text-gray-500">選擇輸出類型並上傳錄音，結果會顯示在這裡。</span>}
                        </div>
                    </section>
                </main>
            </div>
        </div>
    );
};

export default App;

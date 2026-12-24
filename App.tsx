import React, { useState, useCallback } from 'react';
import { transcribeAndTranslateAudio } from './services/geminiService';
import { LANGUAGES } from './constants';

const UploadIcon = () => (
    <svg className="w-6 h-6 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"></path></svg>
);

const ClipboardIcon = ({ copied }: { copied: boolean }) => (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
        {copied ? (
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
        ) : (
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
        )}
    </svg>
);

const Spinner = () => (
    <div className="flex justify-center items-center h-full min-h-[160px]">
      <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary-600"></div>
    </div>
);

const App: React.FC = () => {
    const [sourceLang, setSourceLang] = useState<string>('en-US');
    const [targetLang, setTargetLang] = useState<string>('zh-TW');
    const [audioFile, setAudioFile] = useState<File | null>(null);
    const [transcription, setTranscription] = useState<string>('');
    const [isLoading, setIsLoading] = useState<boolean>(false);
    const [error, setError] = useState<string | null>(null);
    const [isCopied, setIsCopied] = useState<boolean>(false);

    const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (file) {
            // Client-side validation for file type
            if (file.type.startsWith('audio/') || file.type.startsWith('video/')) {
                setAudioFile(file);
                setError(null); // Clear previous errors
            } else {
                setAudioFile(null);
                setError('Invalid file type. Please select an audio or video file.');
            }
        }
    };

    const handleTranscribe = useCallback(async () => {
        if (!audioFile) {
            setError('Please select a valid audio or video file.');
            return;
        }
        setIsLoading(true);
        setError(null);
        setTranscription('');
        
        try {
            const result = await transcribeAndTranslateAudio(
                audioFile,
                sourceLang,
                targetLang,
                (chunk) => {
                    setTranscription((prev) => prev + chunk);
                }
            );
            setTranscription(result);
        } catch (err) {
            setError(err instanceof Error ? err.message : 'An unknown error occurred.');
        } finally {
            setIsLoading(false);
        }
    }, [audioFile, sourceLang, targetLang]);

    const handleCopy = () => {
        if (transcription) {
            navigator.clipboard.writeText(transcription);
            setIsCopied(true);
            setTimeout(() => setIsCopied(false), 2000);
        }
    };

    return (
        <div className="bg-gray-100 dark:bg-gray-900 min-h-screen flex items-center justify-center p-4 font-sans transition-colors duration-300">
            <div className="w-full max-w-3xl mx-auto">
                <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl p-6 sm:p-10">
                    <header className="text-center mb-8">
                        <h1 className="text-3xl sm:text-4xl font-bold text-gray-800 dark:text-white">Audio Translator Pro</h1>
                        <p className="text-gray-500 dark:text-gray-400 mt-2">Upload audio or video, get multilingual transcriptions.</p>
                    </header>

                    <main>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
                            <div>
                                <label htmlFor="source-lang" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Source Language</label>
                                <select
                                    id="source-lang"
                                    value={sourceLang}
                                    onChange={(e) => setSourceLang(e.target.value)}
                                    className="w-full p-3 bg-gray-50 dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-primary-500 focus:border-primary-500 text-gray-900 dark:text-white"
                                >
                                    {LANGUAGES.map(lang => <option key={lang.value} value={lang.value}>{lang.label}</option>)}
                                </select>
                            </div>
                            <div>
                                <label htmlFor="target-lang" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Target Language</label>
                                <select
                                    id="target-lang"
                                    value={targetLang}
                                    onChange={(e) => setTargetLang(e.target.value)}
                                    className="w-full p-3 bg-gray-50 dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-md focus:ring-primary-500 focus:border-primary-500 text-gray-900 dark:text-white"
                                >
                                    {LANGUAGES.map(lang => <option key={lang.value} value={lang.value}>{lang.label}</option>)}
                                </select>
                            </div>
                        </div>

                        <div className="mb-6">
                            <label htmlFor="audio-upload" className="w-full inline-flex justify-center items-center px-6 py-4 border-2 border-dashed border-gray-300 dark:border-gray-600 rounded-md cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors">
                                <UploadIcon />
                                <span className="text-gray-600 dark:text-gray-300">{audioFile ? audioFile.name : 'Choose an audio or video file'}</span>
                                <input id="audio-upload" type="file" className="hidden" onChange={handleFileChange} />
                            </label>
                        </div>

                        <div className="flex justify-center">
                            <button
                                onClick={handleTranscribe}
                                disabled={!audioFile || isLoading}
                                className="w-full sm:w-auto px-8 py-3 bg-primary-600 text-white font-bold rounded-lg hover:bg-primary-700 disabled:bg-primary-300 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary-500 dark:focus:ring-offset-gray-800 transition-all duration-300"
                            >
                                {isLoading ? 'Processing...' : 'Transcribe & Translate'}
                            </button>
                        </div>

                        {error && <div className="mt-6 p-4 bg-red-100 dark:bg-red-900/50 border border-red-400 dark:border-red-600 text-red-700 dark:text-red-300 rounded-lg">{error}</div>}

                        <div className="mt-8">
                            <h3 className="text-lg font-semibold text-gray-800 dark:text-white mb-2">Result</h3>
                            <div className="relative min-h-[200px] bg-gray-100 dark:bg-gray-900 rounded-lg p-4 text-gray-700 dark:text-gray-300 whitespace-pre-wrap font-mono">
                                {isLoading && !transcription ? (
                                    <Spinner />
                                ) : (
                                    transcription || <span className="text-gray-400 dark:text-gray-500">Your translated transcription will appear here...</span>
                                )}
                                {transcription && !isLoading && (
                                    <button 
                                        onClick={handleCopy} 
                                        className="absolute top-3 right-3 p-2 rounded-lg bg-gray-200 dark:bg-gray-700 hover:bg-gray-300 dark:hover:bg-gray-600 transition-colors"
                                        title={isCopied ? "Copied!" : "Copy to clipboard"}
                                    >
                                        <ClipboardIcon copied={isCopied}/>
                                    </button>
                                )}
                            </div>
                        </div>
                    </main>
                </div>
            </div>
        </div>
    );
};

export default App;

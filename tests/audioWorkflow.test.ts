import assert from 'node:assert/strict';
import { test } from 'node:test';
import { processAudio, validateAudioFile, type OutputType } from '../services/geminiService';
import { buildAudioPrompt } from '../services/audioPrompts';

// No recording or real API key is used: every fetch is intercepted below.
const TEST_KEY = 'offline-example-key-not-a-real-credential';
const FILE_URI = 'https://generativelanguage.googleapis.com/v1beta/files/offline-test';
const UPLOAD_URI = 'https://generativelanguage.googleapis.com/upload/v1beta/files?upload_id=offline-test';

interface Scenario {
    finishReason?: string | null;
    uploadError?: number;
    processing?: boolean;
    cleanupError?: boolean;
    blocked?: boolean;
}

async function withGeminiMock<T>(scenario: Scenario, run: (seen: {
    calls: string[];
    uploads: number[];
    requests: Record<string, any>[];
}) => Promise<T>): Promise<T> {
    const originalFetch = globalThis.fetch;
    const seen = { calls: [] as string[], uploads: [] as number[], requests: [] as Record<string, any>[] };
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
        const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
        assert.equal(url.hostname, 'generativelanguage.googleapis.com', 'Requests must go directly to Google');
        const headers = new Headers(init?.headers);
        assert.equal(headers.get('x-goog-api-key'), TEST_KEY);
        assert.equal(url.searchParams.has('key'), false, 'Do not put the API key in a URL');
        const method = init?.method || 'GET';
        seen.calls.push(`${method} ${url.pathname}`);
        const json = (data: unknown, status = 200, extra: Record<string, string> = {}) => new Response(JSON.stringify(data), {
            status, headers: { 'Content-Type': 'application/json', ...extra },
        });
        const file = {
            name: 'files/offline-test', uri: FILE_URI, mimeType: 'audio/m4a',
            state: scenario.processing ? 'PROCESSING' : 'ACTIVE',
        };

        if (url.href === UPLOAD_URI) {
            assert.ok(init?.body instanceof Blob, 'Upload binary file slices, never Base64 JSON');
            seen.uploads.push(init.body.size);
            const final = headers.get('x-goog-upload-command')?.includes('finalize');
            return json(final ? { file } : {}, 200, { 'x-goog-upload-status': final ? 'final' : 'active' });
        }
        if (url.pathname === '/upload/v1beta/files') {
            assert.equal(headers.get('x-goog-upload-protocol'), 'resumable');
            assert.equal(headers.get('x-goog-upload-command'), 'start');
            assert.equal(headers.get('x-goog-upload-header-content-type'), 'audio/m4a');
            if (scenario.uploadError) return json({ error: { code: scenario.uploadError, message: `API key not valid: ${TEST_KEY}` } }, scenario.uploadError);
            return json({}, 200, { 'x-goog-upload-url': UPLOAD_URI });
        }
        if (url.pathname === '/v1beta/files/offline-test' && method === 'GET') {
            return json({ ...file, state: 'ACTIVE' });
        }
        if (url.pathname === '/v1beta/files/offline-test' && method === 'DELETE') {
            return scenario.cleanupError ? json({ error: { code: 400, message: 'Cleanup unavailable' } }, 400) : json({});
        }
        if (url.pathname === '/v1beta/models/gemini-3.8-flash:streamGenerateContent') {
            const request = JSON.parse(String(init?.body));
            seen.requests.push(request);
            assert.equal(request.contents[0].parts[0].fileData.fileUri, FILE_URI);
            assert.equal(request.contents[0].parts[0].inlineData, undefined);
            const chunks = scenario.blocked
                ? [{ promptFeedback: { blockReason: 'SAFETY' } }]
                : [
                    { candidates: [{ content: { parts: [{ text: 'internal reasoning', thought: true }, { text: '[00:00:01] 發言者 1：' }] } }] },
                    { candidates: [{ content: { parts: [{ text: '會議開始。' }] }, ...(scenario.finishReason === null ? {} : { finishReason: scenario.finishReason || 'STOP' }) }] },
                ];
            return new Response(chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join(''), { headers: { 'Content-Type': 'text/event-stream' } });
        }
        throw new Error(`Unexpected mocked request: ${method} ${url.pathname}`);
    }) as typeof fetch;
    try {
        return await run(seen);
    } finally {
        globalThis.fetch = originalFetch;
    }
}

function options(outputType: OutputType = 'transcript', onChunk?: (chunk: string) => void) {
    return {
        file: new File(['test fixture bytes'], 'meeting.m4a', { type: 'audio/mp4' }),
        apiKey: ` ${TEST_KEY} `,
        sourceLang: 'auto', targetLang: 'zh-TW', outputType, onChunk,
    };
}

test('large M4A uploads in binary chunks and streams a complete transcript without backend calls', async () => {
    await withGeminiMock({}, async (seen) => {
        const chunks: string[] = [];
        const input = options('transcript', (text) => chunks.push(text));
        input.file = new File([new Uint8Array(9 * 1024 * 1024)], 'meeting.m4a', { type: '' });
        const result = await processAudio(input);
        assert.equal(result, '[00:00:01] 發言者 1：會議開始。');
        assert.equal(chunks.join(''), result);
        assert.deepEqual(seen.uploads, [8 * 1024 * 1024, 1024 * 1024]);
        assert.match(seen.requests[0].contents[0].parts[1].text, /VERBATIM TRANSCRIPT/);
        assert.match(seen.requests[0].contents[0].parts[1].text, /Traditional Chinese/);
        assert.ok(seen.calls.at(-1)?.startsWith('DELETE '));
    });
});

test('meeting mode sends distinct instructions separating decisions, proposals and missing owners', async () => {
    await withGeminiMock({}, async (seen) => {
        await processAudio(options('meeting_minutes'));
        const prompt = seen.requests[0].contents[0].parts[1].text;
        assert.match(prompt, /MEETING MINUTES/);
        assert.match(prompt, /已確認決議/);
        assert.match(prompt, /提案與待議事項/);
        assert.match(prompt, /待確認/);
        assert.doesNotMatch(prompt, /Output type: VERBATIM/);
    });
});

test('source-language option preserves untranslated speech and rejects unsupported mode/language settings', () => {
    const prompt = buildAudioPrompt({ sourceLang: 'auto', targetLang: 'source', outputType: 'transcript' });
    assert.match(prompt, /Do not translate/);
    assert.throws(() => buildAudioPrompt({ sourceLang: 'unknown', targetLang: 'zh-TW', outputType: 'transcript' }), /來源語言/);
    assert.throws(() => buildAudioPrompt({ sourceLang: 'auto', targetLang: 'zh-TW', outputType: 'unknown' as OutputType }), /逐字稿或會議紀錄/);
});

test('processing files are polled before generation', async () => {
    await withGeminiMock({ processing: true }, async (seen) => {
        await processAudio(options());
        const getIndex = seen.calls.findIndex((call) => call.startsWith('GET '));
        const generateIndex = seen.calls.findIndex((call) => call.includes(':streamGenerateContent'));
        assert.ok(getIndex >= 0 && generateIndex > getIndex);
    });
});

for (const reason of ['MAX_TOKENS', null]) {
    test(`unfinished stream (${reason || 'missing completion'}) preserves partial text, fails clearly and deletes the upload`, async () => {
        await withGeminiMock({ finishReason: reason }, async (seen) => {
            const chunks: string[] = [];
            await assert.rejects(processAudio(options('transcript', (text) => chunks.push(text))), /未完整|部分結果/);
            assert.equal(chunks.join(''), '[00:00:01] 發言者 1：會議開始。');
            assert.ok(seen.calls.at(-1)?.startsWith('DELETE '));
        });
    });
}

test('a blocked response is not reported as a successful empty transcript', async () => {
    await withGeminiMock({ blocked: true }, async (seen) => {
        await assert.rejects(processAudio(options()), /未提供/);
        assert.ok(seen.calls.at(-1)?.startsWith('DELETE '));
    });
});

test('invalid-key errors are readable and never echo provider credentials', async () => {
    await withGeminiMock({ uploadError: 400 }, async (seen) => {
        await assert.rejects(processAudio(options()), (error: Error) => {
            assert.match(error.message, /API Key 無效/);
            assert.equal(error.message.includes(TEST_KEY), false);
            return true;
        });
        assert.equal(seen.requests.length, 0);
    });
});

test('cleanup failure does not discard a completed result', async () => {
    await withGeminiMock({ cleanupError: true }, async () => {
        assert.equal(await processAudio(options()), '[00:00:01] 發言者 1：會議開始。');
    });
});

test('invalid files and missing keys fail before any request', async () => {
    await withGeminiMock({}, async (seen) => {
        assert.throws(() => validateAudioFile(new File([], 'empty.m4a')), /空白/);
        assert.throws(() => validateAudioFile(new File(['x'], 'clip.mp4', { type: 'video/mp4' })), /影片/);
        assert.throws(() => validateAudioFile({ name: 'huge.mp3', type: 'audio/mpeg', size: 2_000_000_001 } as File), /2 GB/);
        await assert.rejects(processAudio({ ...options(), apiKey: ' ' }), /API Key/);
        assert.equal(seen.calls.length, 0);
    });
});

import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

// Body parser with 50MB limit for audio files
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Shared Gemini client utility (User-Agent header required for telemetry)
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// API endpoint for audio transcription & translation
app.post('/api/transcribe', async (req, res) => {
  try {
    const { base64Audio, mimeType, sourceLang, targetLang, stream } = req.body;

    if (!base64Audio || !mimeType) {
      return res.status(400).json({ error: 'Audio data and MIME type are required.' });
    }

    if (mimeType.startsWith('video/')) {
      return res.status(400).json({
        error: 'Video file processing is not supported. Please use a tool to convert your video to an audio-only format (like MP3 or WAV) before uploading.',
      });
    }

    const audioPart = {
      inlineData: {
        mimeType,
        data: base64Audio,
      },
    };

    const prompt = `
You are an expert multilingual audio transcription and translation service with speaker diarization capabilities.
Your task is to process the provided audio file.
1. First, accurately transcribe the speech from the audio. The source language is ${sourceLang || 'auto-detect'}.
2. As you transcribe, identify and differentiate between the different speakers in the conversation.
3. Translate the entire transcribed text into ${targetLang || 'English'}.
4. Format the final translated text, ensuring each speaker's dialogue is clearly labeled (e.g., 'Speaker 1:', 'Speaker 2:', etc.). Preserve the conversational turn-by-turn format.
5. Provide ONLY the formatted, translated, and speaker-labeled text as your output. Do not include the original transcription, any introductory phrases, or any explanations.
`;

    const textPart = { text: prompt };

    if (stream) {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');

      const responseStream = await ai.models.generateContentStream({
        model: 'gemini-3.8-flash',
        contents: [{ parts: [audioPart, textPart] }],
      });

      for await (const chunk of responseStream) {
        if (chunk.text) {
          res.write(`data: ${JSON.stringify({ text: chunk.text })}\n\n`);
        }
      }

      res.write('data: [DONE]\n\n');
      return res.end();
    } else {
      const response = await ai.models.generateContent({
        model: 'gemini-3.8-flash',
        contents: [{ parts: [audioPart, textPart] }],
      });

      const resultText = response.text;
      if (!resultText) {
        return res.status(500).json({
          error: 'The API returned an empty response. The audio might be silent or unrecognizable.',
        });
      }

      return res.json({ result: resultText.trim() });
    }
  } catch (error: any) {
    console.error('Error in /api/transcribe:', error);
    const message = error?.message || 'Failed to process audio. Please ensure the audio is clear and the format is supported.';

    if (res.headersSent) {
      res.write(`data: ${JSON.stringify({ error: message })}\n\n`);
      return res.end();
    }

    return res.status(500).json({ error: message });
  }
});

// Health check endpoint
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    hasKey: Boolean(process.env.GEMINI_API_KEY),
  });
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();

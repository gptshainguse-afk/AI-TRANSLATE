import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const directory = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const port = Number(process.env.PORT) || 3000;

// Audio and each user's API key go directly from their browser to Google.
// This development server never receives or stores either of them.
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', keySource: 'browser' });
});

// A stale client must reload instead of sending a large audio request here.
app.post('/api/transcribe', (_req, res) => {
  res.status(410).json({ error: '音訊處理已更新，請重新整理頁面並在首頁輸入 Gemini API Key。' });
});

async function startServer() {
  if (process.env.NODE_ENV === 'production') {
    app.use(express.static(path.resolve(directory, 'dist')));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.resolve(directory, 'dist', 'index.html'));
    });
  } else {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch(() => {
  console.error('Unable to start the application server. Check the port and build output.');
  process.exitCode = 1;
});

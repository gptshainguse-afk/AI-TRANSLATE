const fileToBase64 = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => {
      // result is "data:audio/mpeg;base64,..." - extract base64 part
      const result = reader.result as string;
      resolve(result.split(',')[1]);
    };
    reader.onerror = (error) => reject(error);
  });
};

/**
 * Transcribes and translates an audio file via the backend Gemini API server route.
 * Supports both standard response and streaming chunks.
 */
export async function transcribeAndTranslateAudio(
  fileOrApiKey: File | string,
  sourceOrFile?: string | File,
  targetOrSource?: string,
  optionalTarget?: string,
  onChunk?: (chunk: string) => void
): Promise<string> {
  let file: File;
  let sourceLang: string;
  let targetLang: string;
  let chunkCallback: ((chunk: string) => void) | undefined = onChunk;

  if (fileOrApiKey instanceof File) {
    file = fileOrApiKey;
    sourceLang = (sourceOrFile as string) || 'en-US';
    targetLang = targetOrSource || 'zh-TW';
    if (typeof optionalTarget === 'function') {
      chunkCallback = optionalTarget;
    }
  } else {
    // Legacy signature: (apiKey, audioFile, sourceLang, targetLang)
    file = sourceOrFile as File;
    sourceLang = targetOrSource || 'en-US';
    targetLang = optionalTarget || 'zh-TW';
  }

  if (!file) {
    throw new Error('Please select a valid audio file.');
  }

  if (file.type.startsWith('video/')) {
    throw new Error(
      'Video file processing is not supported. Please use a tool to convert your video to an audio-only format (like MP3 or WAV) before uploading.'
    );
  }

  const base64Audio = await fileToBase64(file);

  if (chunkCallback) {
    const response = await fetch('/api/transcribe', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        base64Audio,
        mimeType: file.type || 'audio/mp3',
        sourceLang,
        targetLang,
        stream: true,
      }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.error || `Server error (${response.status})`);
    }

    if (!response.body) {
      throw new Error('No response stream received from server.');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let fullText = '';
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith('data: ')) continue;
        const dataStr = trimmed.slice(6);
        if (dataStr === '[DONE]') continue;

        try {
          const parsed = JSON.parse(dataStr);
          if (parsed.error) {
            throw new Error(parsed.error);
          }
          if (parsed.text) {
            fullText += parsed.text;
            chunkCallback(parsed.text);
          }
        } catch (e: any) {
          if (e?.message && e.message !== 'Unexpected end of JSON input') {
            throw e;
          }
        }
      }
    }

    if (!fullText.trim()) {
      throw new Error('The API returned an empty response. The audio might be silent or unrecognizable.');
    }

    return fullText.trim();
  } else {
    const response = await fetch('/api/transcribe', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        base64Audio,
        mimeType: file.type || 'audio/mp3',
        sourceLang,
        targetLang,
        stream: false,
      }),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(data.error || `Server error (${response.status})`);
    }

    if (!data.result) {
      throw new Error('The API returned an empty response. The audio might be silent or unrecognizable.');
    }

    return data.result.trim();
  }
}

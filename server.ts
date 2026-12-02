import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error('MISSING_API_KEY');
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function classifyGeminiError(error: unknown): {
  status: number;
  errorCode: string;
  message: string;
} {
  const raw =
    error instanceof Error
      ? `${error.message} ${JSON.stringify((error as { status?: number; code?: string }).status ?? '')}`
      : String(error);
  const lower = raw.toLowerCase();

  if (raw.includes('MISSING_API_KEY')) {
    return {
      status: 403,
      errorCode: 'KEY_REQUIRED',
      message:
        'Chave da API Gemini não encontrada. Configure GEMINI_API_KEY em Settings > Secrets ou use a Extensão Contextual Local.',
    };
  }

  if (
    lower.includes('resource_exhausted') ||
    lower.includes('429') ||
    lower.includes('quota') ||
    lower.includes('billing')
  ) {
    return {
      status: 429,
      errorCode: 'PAID_KEY_REQUIRED',
      message:
        'A expansão generativa com IA (gemini-3.1-flash-lite-image) exige uma chave com faturamento ativo em Settings > Secrets. Você pode ativá-la lá ou usar a Extensão Contextual Local instantânea.',
    };
  }

  if (
    lower.includes('permission_denied') ||
    lower.includes('api_key_invalid') ||
    lower.includes('403') ||
    lower.includes('401')
  ) {
    return {
      status: 403,
      errorCode: 'KEY_INVALID',
      message:
        'Sua chave da API Gemini não tem permissão para este modelo ou é inválida. Verifique em Settings > Secrets.',
    };
  }

  if (lower.includes('not_found') || lower.includes('404')) {
    return {
      status: 404,
      errorCode: 'MODEL_UNAVAILABLE',
      message:
        'O modelo de edição de imagem não está disponível para esta conta no momento.',
    };
  }

  return {
    status: 500,
    errorCode: 'UPSTREAM_ERROR',
    message:
      'Não foi possível concluir a chamada à IA no momento. Tente novamente ou use a Extensão Contextual Local.',
  };
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
      const isTransient =
        msg.includes('503') ||
        msg.includes('500') ||
        msg.includes('unavailable') ||
        msg.includes('econnreset') ||
        msg.includes('fetch failed');
      if (!isTransient || attempt === maxRetries) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 600 * Math.pow(2, attempt)));
    }
  }
  throw lastError;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      hasGeminiKey: Boolean(process.env.GEMINI_API_KEY?.trim()),
    });
  });

  // Analyze framing & subject fit using gemini-4-hydrogen
  app.post('/api/analyze-framing', async (req, res) => {
    try {
      const { imageBase64, mimeType, width, height } = req.body as {
        imageBase64?: string;
        mimeType?: string;
        width?: number;
        height?: number;
      };

      if (!imageBase64 || typeof imageBase64 !== 'string') {
        res.status(400).json({ errorCode: 'INVALID_INPUT', message: 'Imagem inválida.' });
        return;
      }

      const safeMime =
        mimeType === 'image/png' || mimeType === 'image/webp' || mimeType === 'image/jpeg'
          ? mimeType
          : 'image/jpeg';

      const ai = createGeminiClient();

      const prompt = [
        `You are an expert photo studio editor preparing a photograph (${width ?? 'unknown'}x${height ?? 'unknown'}) to be cropped into a circular avatar/badge (1:1 circle).`,
        'Inspect the subject(s), faces, products, and edges of the photograph:',
        '1. Determine whether cropping straight to a 1:1 center circle would awkwardly cut off part of the main subject(s) or leave awkward framing, meaning the image benefits from outpainting/expansion (`needsExpansion: true`).',
        '2. Estimate the main subject center offsets `focalX` (-0.35 to 0.35, where 0 is horizontal center, positive moves photo right) and `focalY` (-0.35 to 0.35, where 0 is vertical center, positive moves photo down) so the main subject sits nicely centered in a circle.',
        '3. Suggest `backdropHex`: a harmonious hex color sampled from the background edges.',
        '4. Provide `reasonPt`: one concise, natural Portuguese (pt-BR) sentence (max 14 words) explaining the framing diagnosis.',
      ].join('\n');

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType: safeMime,
                  data: imageBase64,
                },
              },
              { text: prompt },
            ],
          },
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                needsExpansion: {
                  type: Type.BOOLEAN,
                  description: 'True if expanding edges preserves the subject better inside a circle.',
                },
                focalX: {
                  type: Type.NUMBER,
                  description: 'Normalized horizontal shift (-0.35 to 0.35) to center the main subject.',
                },
                focalY: {
                  type: Type.NUMBER,
                  description: 'Normalized vertical shift (-0.35 to 0.35) to center the main subject.',
                },
                backdropHex: {
                  type: Type.STRING,
                  description: 'Hex color string like #E5E0D8 matching the edge background.',
                },
                reasonPt: {
                  type: Type.STRING,
                  description: 'Short Portuguese diagnosis of the circular framing.',
                },
              },
              required: ['needsExpansion', 'focalX', 'focalY', 'backdropHex', 'reasonPt'],
            },
          },
        }),
      );

      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json({
        needsExpansion: Boolean(parsed.needsExpansion),
        focalX: Math.max(-0.35, Math.min(0.35, Number(parsed.focalX) || 0)),
        focalY: Math.max(-0.35, Math.min(0.35, Number(parsed.focalY) || 0)),
        backdropHex:
          typeof parsed.backdropHex === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.backdropHex)
            ? parsed.backdropHex
            : '#E5E7EB',
        reasonPt:
          typeof parsed.reasonPt === 'string' && parsed.reasonPt.trim().length > 0
            ? parsed.reasonPt.trim()
            : 'Enquadramento analisado pela IA.',
      });
    } catch (error) {
      const mapped = classifyGeminiError(error);
      res.status(mapped.status).json({
        errorCode: mapped.errorCode,
        message: mapped.message,
      });
    }
  });

  // Generative image outpainting using gemini-3.1-flash-lite-image
  app.post('/api/expand', async (req, res) => {
    try {
      const { imageBase64, mimeType, promptHint } = req.body as {
        imageBase64?: string;
        mimeType?: string;
        promptHint?: string;
      };

      if (!imageBase64 || typeof imageBase64 !== 'string') {
        res.status(400).json({ errorCode: 'INVALID_INPUT', message: 'Imagem inválida para expansão.' });
        return;
      }

      const safeMime =
        mimeType === 'image/png' || mimeType === 'image/webp' || mimeType === 'image/jpeg'
          ? mimeType
          : 'image/png';

      const ai = createGeminiClient();

      const customGuidance =
        typeof promptHint === 'string' && promptHint.trim().length > 0
          ? ` Additional creative guidance from the photographer: ${promptHint.trim()}.`
          : '';

      const outpaintPrompt = [
        'Outpaint and seamlessly expand this photograph to completely fill the 1:1 square canvas.',
        'The solid bright magenta (#FF00FF) border regions around the photograph represent empty areas that must be naturally extended.',
        'Continue the existing environment, lighting, shadows, bokeh, depth of field, textures, walls, surfaces, and natural color tones into every magenta pixel so zero magenta remains.',
        'Strictly preserve the original photograph in its exact position, scale, colors, faces, and details without altering, distorting, or adding text/watermarks.',
        customGuidance,
      ]
        .join(' ')
        .trim();

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: 'gemini-3.1-flash-lite-image',
          contents: {
            parts: [
              {
                inlineData: {
                  data: imageBase64,
                  mimeType: safeMime,
                },
              },
              {
                text: outpaintPrompt,
              },
            ],
          },
          config: {
            imageConfig: {
              aspectRatio: '1:1',
            },
          },
        }),
      );

      let expandedDataUrl: string | null = null;
      const parts = response.candidates?.[0]?.content?.parts ?? [];
      for (const part of parts) {
        if (part.inlineData?.data) {
          const outMime = part.inlineData.mimeType ?? 'image/png';
          expandedDataUrl = `data:${outMime};base64,${part.inlineData.data}`;
          break;
        }
      }

      if (!expandedDataUrl) {
        res.status(502).json({
          errorCode: 'NO_IMAGE_RETURNED',
          message: 'O modelo não retornou uma imagem expandida. Tente ajustar o enquadramento ou usar a Extensão Local.',
        });
        return;
      }

      res.json({ expandedDataUrl });
    } catch (error) {
      const mapped = classifyGeminiError(error);
      res.status(mapped.status).json({
        errorCode: mapped.errorCode,
        message: mapped.message,
      });
    }
  });

  if (isProduction) {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Círculo Studio server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

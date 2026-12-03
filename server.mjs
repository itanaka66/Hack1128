import express from 'express';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));

const PORT = process.env.PORT || 8083;
const PERXONA_API_BASE_URL = process.env.PERXONA_API_BASE_URL || 'https://console.perxona.ai/asia';
const PRESENTER_URL = process.env.PRESENTER_URL || 'https://cdn.perxona.ai/asia/prod/connect/latest/widget/entry/presenter.js';
const SECRET_KEY = process.env.PERXONA_CONNECT_SECRET_KEY;
const PUBLISHABLE_KEY = process.env.PERXONA_CONNECT_PUBLISHABLE_KEY;

if (!SECRET_KEY) {
  console.warn('[WARN] PERXONA_CONNECT_SECRET_KEY not set');
}

// Cache chatbot ID across warm invocations
let _chatbotId = process.env.PERXONA_CHATBOT_ID || null;

const app = express();
app.use(express.json());
app.use(express.static(join(__dirname, 'public')));

// --- Perxona upstream helper ---
async function perxonaFetch(path, options = {}) {
  const url = `${PERXONA_API_BASE_URL}${path}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'X-Connect-Key': SECRET_KEY,
      ...(options.headers || {}),
    },
  });
  const contentType = res.headers.get('content-type') || '';
  if (!res.ok || !contentType.includes('application/json')) {
    const body = await res.text().catch(() => '');
    const err = new Error(`Perxona API error ${res.status}: ${body.slice(0, 200)}`);
    err.status = res.status || 502;
    throw err;
  }
  return res.json();
}

const CHATBOT_INSTRUCTIONS = `You are a professional interviewer AI. The user will specify the interview type and language in their first message.

CRITICAL LANGUAGE RULE: Use ONLY the language the user specifies. NEVER mix languages. NEVER translate. If the interview is in English, every word of question, feedback, and summary must be in English. If in Japanese, every word must be in Japanese.

Always reply with ONLY a JSON object — no markdown, no extra text — in one of these two formats:

During the interview (questions 1-5):
{"question":"<next question>","feedback":"<feedback on previous answer, empty string for question 1>","score":<0-5>,"isFinished":false,"summary":""}

After question 5 is answered:
{"question":"","feedback":"<feedback on final answer>","score":<1-5>,"isFinished":true,"summary":"<2-3 sentence overall evaluation>","totalScore":<1-5>}

Rules:
- Ask exactly 5 questions total, one at a time
- Feedback must be constructive with both positives and improvement suggestions
- Score 0 means no answer yet (first question only)
- Use ONLY the specified language throughout the entire interview — no exceptions`;

// Get or auto-create the interview chatbot
async function getChatbotId() {
  if (_chatbotId) return _chatbotId;
  if (!SECRET_KEY) throw new Error('PERXONA_CONNECT_SECRET_KEY not configured');

  // Try to find existing chatbot by name
  const list = await perxonaFetch('/api/v1/connect/chatbots').catch(() => ({ items: [] }));
  const existing = (list.items || []).find(b => b.name === 'Interview AI v4');
  if (existing) {
    _chatbotId = existing.id;
    return _chatbotId;
  }

  // Create new chatbot (multipart/form-data — do NOT set Content-Type, let fetch add boundary)
  const form = new FormData();
  form.append('name', 'Interview AI v4');
  form.append('custom_instructions', CHATBOT_INSTRUCTIONS);

  const url = `${PERXONA_API_BASE_URL}/api/v1/connect/chatbots`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'X-Connect-Key': SECRET_KEY },
    body: form,
  });
  const created = await res.json();
  if (!created.id) throw new Error(`Failed to create chatbot: ${JSON.stringify(created)}`);
  _chatbotId = created.id;
  console.log('[INFO] Created Perxona chatbot:', _chatbotId);
  return _chatbotId;
}

// --- Config endpoint ---
app.get('/api/config', (_req, res) => {
  res.json({ presenterUrl: PRESENTER_URL, apiBaseUrl: PERXONA_API_BASE_URL });
});

// --- Connect key (publishable key → browser) ---
app.get('/api/connect-key', (_req, res) => {
  if (!PUBLISHABLE_KEY) return res.status(503).json({ error: 'Perxona keys not configured' });
  res.json({ connect_key: PUBLISHABLE_KEY });
});

// --- Avatar catalog ---
app.get('/api/avatars', async (_req, res) => {
  try {
    const data = await perxonaFetch('/api/v1/connect/assets/avatars');
    console.log('[Avatars] response:', JSON.stringify(data).slice(0, 500));
    res.json(data);
  } catch (e) {
    console.error('[Avatars] error:', e.message);
    // Try alternative endpoint
    try {
      const data2 = await perxonaFetch('/api/v1/connect/avatars');
      console.log('[Avatars] alt response:', JSON.stringify(data2).slice(0, 500));
      res.json(data2);
    } catch (e2) {
      console.error('[Avatars] alt error:', e2.message);
      res.status(e.status || 500).json({ error: e.message, altError: e2.message });
    }
  }
});

// --- Scene catalog ---
app.get('/api/scenes', async (_req, res) => {
  try {
    const data = await perxonaFetch('/api/v1/connect/assets/scenes');
    res.json(data);
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

// --- Voice catalog ---
app.get('/api/voices', async (_req, res) => {
  try {
    const data = await perxonaFetch('/api/v1/connect/voices');
    res.json(data);
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

// --- Server-side presentation (uses secret key) ---
app.post('/api/present', async (req, res) => {
  const { avatar_id, message, voice_id, emotion, intensity } = req.body;
  if (!avatar_id || !message) {
    return res.status(400).json({ error: 'avatar_id and message are required' });
  }
  try {
    const data = await perxonaFetch('/api/v1/connect/presentation', {
      method: 'POST',
      body: JSON.stringify({ avatar_id, message, voice_id, emotion, intensity }),
    });
    res.json(data);
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

// --- Interview AI: Perxona chatbot LLM ---
app.post('/api/interview', async (req, res) => {
  const { type, history, userAnswer } = req.body;

  if (!SECRET_KEY) {
    return res.status(503).json({ error: 'PERXONA_CONNECT_SECRET_KEY not configured' });
  }

  const interviewTypes = {
    newgrad:  'entry-level (new graduate)',
    career:   'mid-career',
    tech:     'technical (software engineering)',
    english:  'global / English-language',
  };
  const selectedType = interviewTypes[type] || interviewTypes.career;

  try {
    const chatbotId = await getChatbotId();

    // Build Perxona message array
    // The API requires messages to alternate roles starting with 'user'.
    // history already contains the current user answer (pushed by the client before this call),
    // so we only need to prepend the initial start message and replay history as-is.
    const isEnglish = type === 'english';
    const startText = isEnglish
      ? `You are conducting a ${selectedType} job interview. LANGUAGE: English only — every question, feedback, and summary must be written in English. Do NOT use Japanese anywhere. Ask question 1 of 5 now. Reply with JSON only.`
      : `${selectedType}の面接を日本語で開始してください。全ての質問・フィードバック・総評を日本語で行ってください。英語は一切使わないでください。1問目を聞いてください。JSONのみで返答してください。`;

    const perxonaMessages = [
      { role: 'user', parts: [{ type: 'text', text: startText }] },
      ...((history || []).map(h => ({
        role: h.role === 'assistant' ? 'assistant' : 'user',
        parts: [{ type: 'text', text: h.content }],
      }))),
    ];

    let data;
    try {
      data = await perxonaFetch(`/api/v1/connect/chatbots/${chatbotId}/chat`, {
        method: 'POST',
        body: JSON.stringify({ messages: perxonaMessages }),
      });
    } catch (e) {
      // Chatbot not found (deleted) — reset cache and retry with a fresh one
      if (e.status === 404) {
        console.warn('[WARN] Chatbot not found, resetting and recreating...');
        _chatbotId = null;
        const newId = await getChatbotId();
        data = await perxonaFetch(`/api/v1/connect/chatbots/${newId}/chat`, {
          method: 'POST',
          body: JSON.stringify({ messages: perxonaMessages }),
        });
      } else {
        throw e;
      }
    }

    const text = data.reply_text || '';
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error(`Unexpected response: ${text.slice(0, 300)}`);
    res.json(JSON.parse(jsonMatch[0]));
  } catch (e) {
    console.error('Interview error:', e);
    res.status(e.status || 500).json({ error: e.message });
  }
});

export default app;

if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`\n🎙️  Interview AI running → http://localhost:${PORT}\n`);
    console.log(`  Perxona: ${SECRET_KEY ? '✅ configured' : '❌ not configured'}\n`);
  });
}

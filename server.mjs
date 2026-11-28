import express from 'express';
import { generateText, createGateway } from 'ai';
import { createAnthropic } from '@ai-sdk/anthropic';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));

const PORT = process.env.PORT || 8083;
const PERXONA_API_BASE_URL = process.env.PERXONA_API_BASE_URL || 'https://connect.perxona.ai';
const PRESENTER_URL = process.env.PRESENTER_URL || 'https://cdn.perxona.ai/prod/connect/latest/sv-presenter.js';
const SECRET_KEY = process.env.PERXONA_CONNECT_SECRET_KEY;
const PUBLISHABLE_KEY = process.env.PERXONA_CONNECT_PUBLISHABLE_KEY;
const PERXONA_CHATBOT_ID = process.env.PERXONA_CHATBOT_ID;
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;

if (!SECRET_KEY || !PUBLISHABLE_KEY) {
  console.warn('[WARN] Perxona keys not set — avatar features will be unavailable');
}

const AI_GATEWAY_API_KEY = process.env.AI_GATEWAY_API_KEY;

// Use Vercel AI Gateway if key is set, otherwise fall back to direct Anthropic
const aiProvider = AI_GATEWAY_API_KEY
  ? createGateway({ apiKey: AI_GATEWAY_API_KEY })
  : ANTHROPIC_API_KEY
    ? createAnthropic({ apiKey: ANTHROPIC_API_KEY })
    : null;

const MODEL_ID = AI_GATEWAY_API_KEY
  ? 'anthropic/claude-opus-4-5'
  : 'claude-opus-4-5';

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

// --- Config endpoint ---
app.get('/api/config', (_req, res) => {
  res.json({ presenterUrl: PRESENTER_URL });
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
    res.json(data);
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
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

// --- Interview AI: get next question + evaluate previous answer ---
app.post('/api/interview', async (req, res) => {
  const { type, history, userAnswer, questionIndex } = req.body;

  const interviewTypes = {
    newgrad:  'entry-level (new graduate)',
    career:   'mid-career',
    tech:     'technical (software engineering)',
    english:  'global / English-language',
  };

  const selectedType = interviewTypes[type] || interviewTypes.career;

  const systemPrompt = `You are a professional interviewer AI conducting a ${selectedType} job interview in English.

## Your role
- Ask professional interview questions one at a time
- Evaluate the candidate's answer and provide constructive feedback
- The interview consists of exactly 5 questions total

## Response format (always return JSON)
{
  "question": "the next question (if questions remain)",
  "feedback": "feedback on the previous answer (empty string for the first question)",
  "score": integer 1-5 (evaluation of the previous answer; 0 for the first question),
  "isFinished": false,
  "summary": ""
}

## When the interview is finished (after 5 questions)
{
  "question": "",
  "feedback": "feedback on the final answer",
  "score": 1-5,
  "isFinished": true,
  "summary": "Overall evaluation and improvement points (2-3 sentences)",
  "totalScore": overall score 1-5
}

## Sample question areas by type
Entry-level / mid-career: self-introduction, motivation for applying, strengths and weaknesses, career vision, past experience
Technical: tech stack, hardest technical problem solved, system design approach, team collaboration
English: Tell me about yourself, Why do you want to work here, greatest achievement, etc.

Feedback must always be constructive, including both positives and specific improvement suggestions.`;

  // --- Perxona Chatbot path ---
  if (PERXONA_CHATBOT_ID) {
    // Convert history to Perxona message format
    const perxonaMessages = [];

    // Inject system prompt as first user turn if no history
    if (!history || history.length === 0) {
      perxonaMessages.push({
        role: 'user',
        parts: [{ type: 'text', text: systemPrompt }],
      });
      perxonaMessages.push({
        role: 'assistant',
        parts: [{ type: 'text', text: 'Understood. I am ready to conduct the interview.' }],
      });
    }

    // Add existing history
    for (const h of (history || [])) {
      perxonaMessages.push({
        role: h.role === 'assistant' ? 'assistant' : 'user',
        parts: [{ type: 'text', text: h.content }],
      });
    }

    // Add current message
    const currentText = userAnswer
      ? userAnswer
      : `Please start the ${selectedType} interview. Ask the first question now. Reply with JSON only.`;
    perxonaMessages.push({ role: 'user', parts: [{ type: 'text', text: currentText }] });

    try {
      const data = await perxonaFetch(`/api/v1/connect/chatbots/${PERXONA_CHATBOT_ID}/chat`, {
        method: 'POST',
        body: JSON.stringify({ messages: perxonaMessages }),
      });

      const text = data.reply_text || '';
      const jsonMatch = text.match(/\{[\s\S]*\}/);
      if (!jsonMatch) throw new Error(`Invalid response format: ${text.slice(0, 200)}`);
      return res.json(JSON.parse(jsonMatch[0]));
    } catch (e) {
      console.error('Perxona chatbot error:', e);
      return res.status(e.status || 500).json({ error: e.message });
    }
  }

  // --- Fallback: Vercel AI Gateway / Anthropic ---
  if (!aiProvider) {
    return res.status(503).json({ error: 'Set PERXONA_CHATBOT_ID, AI_GATEWAY_API_KEY, or ANTHROPIC_API_KEY' });
  }

  const messages = [];
  for (const h of (history || [])) {
    messages.push({ role: h.role, content: h.content });
  }
  if (userAnswer) {
    messages.push({ role: 'user', content: userAnswer });
  } else {
    messages.push({ role: 'user', content: `Please start the interview. Interview type: ${selectedType}. Ask the first question now.` });
  }

  try {
    const { text } = await generateText({
      model: aiProvider(MODEL_ID),
      system: systemPrompt,
      messages,
      maxTokens: 1024,
    });

    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error('Invalid response format');
    res.json(JSON.parse(jsonMatch[0]));
  } catch (e) {
    console.error('AI error:', e);
    res.status(500).json({ error: e.message });
  }
});

export default app;

if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`\n🎙️  Interview AI running → http://localhost:${PORT}\n`);
    console.log(`  Perxona: ${SECRET_KEY ? '✅ configured' : '❌ not configured'}`);
    console.log(`  AI:      ${AI_GATEWAY_API_KEY ? '✅ Vercel AI Gateway' : ANTHROPIC_API_KEY ? '✅ Anthropic direct' : '❌ not configured'}\n`);
  });
}

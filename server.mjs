import express from 'express';
import Anthropic from '@anthropic-ai/sdk';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));

const PORT = process.env.PORT || 8083;
const PERXONA_API_BASE_URL = process.env.PERXONA_API_BASE_URL || 'https://connect.perxona.ai';
const PRESENTER_URL = process.env.PRESENTER_URL || 'https://cdn.perxona.ai/prod/connect/latest/sv-presenter.js';
const SECRET_KEY = process.env.PERXONA_CONNECT_SECRET_KEY;
const PUBLISHABLE_KEY = process.env.PERXONA_CONNECT_PUBLISHABLE_KEY;
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;

if (!SECRET_KEY || !PUBLISHABLE_KEY) {
  console.warn('[WARN] Perxona keys not set — avatar features will be unavailable');
}

const anthropic = ANTHROPIC_API_KEY ? new Anthropic({ apiKey: ANTHROPIC_API_KEY }) : null;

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
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    const err = new Error(`Perxona API error ${res.status}: ${body}`);
    err.status = res.status;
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

  if (!anthropic) {
    return res.status(503).json({ error: 'ANTHROPIC_API_KEY not configured' });
  }

  const interviewTypes = {
    newgrad:  '新卒就活（大学卒業予定者向け）',
    career:   '中途転職（社会人経験者向け）',
    tech:     'エンジニア技術面接',
    english:  '外資系英語面接',
  };

  const selectedType = interviewTypes[type] || interviewTypes.career;

  const systemPrompt = `あなたは${selectedType}の面接官AIです。
面接は日本語で行います（english typeのみ英語）。

## あなたの役割
- プロフェッショナルな面接官として質問する
- 候補者の回答を評価してフィードバックを提供する
- 面接は全部で5問で構成される

## 回答フォーマット（必ずJSONで返す）
{
  "question": "次の質問（まだ質問がある場合）",
  "feedback": "前の回答へのフィードバック（最初の質問なら空文字）",
  "score": 1〜5の整数（前の回答の評価、最初は0）,
  "isFinished": false,
  "summary": ""
}

## 面接が終了した場合（5問終わったら）
{
  "question": "",
  "feedback": "最後の回答へのフィードバック",
  "score": 1〜5,
  "isFinished": true,
  "summary": "全体的な評価と改善点（200文字程度）",
  "totalScore": 1〜5の総合評価
}

## 質問例（面接タイプに応じて選ぶ）
新卒・転職: 自己紹介、志望動機、強み・弱み、将来のビジョン、職場での経験
技術面接: 得意な技術スタック、難しかった技術的課題、設計の考え方、チームでの開発経験
英語面接: Tell me about yourself, Why do you want to work here, etc.

フィードバックは建設的に、改善点と良かった点を必ず含めること。`;

  const messages = [];

  // Build message history
  if (history && history.length > 0) {
    for (const h of history) {
      messages.push({ role: h.role, content: h.content });
    }
  }

  // Add current user answer
  if (userAnswer) {
    messages.push({ role: 'user', content: userAnswer });
  } else {
    // First message: start the interview
    messages.push({ role: 'user', content: `面接を開始してください。面接タイプ: ${selectedType}。最初の質問をしてください。` });
  }

  try {
    const response = await anthropic.messages.create({
      model: 'claude-opus-4-5',
      max_tokens: 1024,
      system: systemPrompt,
      messages,
    });

    const text = response.content[0].text;
    // Extract JSON from the response
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error('Invalid response format');
    const result = JSON.parse(jsonMatch[0]);
    res.json(result);
  } catch (e) {
    console.error('Claude API error:', e);
    res.status(500).json({ error: e.message });
  }
});

app.listen(PORT, () => {
  console.log(`\n🎙️  面接AI起動中 → http://localhost:${PORT}\n`);
  console.log(`  Perxona: ${SECRET_KEY ? '✅ configured' : '❌ not configured'}`);
  console.log(`  Claude:  ${ANTHROPIC_API_KEY ? '✅ configured' : '❌ not configured'}\n`);
});

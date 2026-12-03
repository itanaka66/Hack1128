// --- State ---
let selectedType = 'newgrad';
let presenterEl = null;
let presenterReady = false;
let interviewActive = false;
let questionIndex = 0;
let messageHistory = [];
let totalScores = [];

// --- DOM refs ---
const statusBadge = document.getElementById('status-badge');
const setupScreen = document.getElementById('setup-screen');
const interviewScreen = document.getElementById('interview-screen');
const resultScreen = document.getElementById('result-screen');
const messagesEl = document.getElementById('messages');
const answerInput = document.getElementById('answer-input');
const btnSend = document.getElementById('btn-send');
const btnStart = document.getElementById('btn-start');
const progressFill = document.getElementById('progress-fill');
const progressText = document.getElementById('progress-text');
const thinkingEl = document.getElementById('thinking');
const avatarPlaceholder = document.getElementById('avatar-placeholder');

// --- Interview type selection ---
document.querySelectorAll('.type-card').forEach(card => {
  card.addEventListener('click', () => {
    document.querySelectorAll('.type-card').forEach(c => c.classList.remove('selected'));
    card.classList.add('selected');
    selectedType = card.dataset.type;
  });
});

// --- Avatar init ---
async function initAvatar() {
  try {
    const configRes = await fetch('/api/config');
    const { presenterUrl } = await configRes.json();

    if (!presenterUrl) throw new Error('presenterUrl not found');

    // Validate origin
    const url = new URL(presenterUrl);
    const allowedHosts = ['cdn.perxona.ai', 'localhost'];
    if (!allowedHosts.some(h => url.hostname === h || url.hostname.endsWith('.' + h))) {
      throw new Error(`Unexpected presenter host: ${url.hostname}`);
    }

    presenterEl = document.getElementById('presenter');
    presenterEl.removeAttribute('hidden');
    avatarPlaceholder.style.display = 'none';

    await Promise.race([
      import(presenterUrl),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Presenter load timeout')), 15000)),
    ]);

    presenterEl.addEventListener('PRESENTER_STATUS', (e) => {
      const status = e.detail?.status;
      if (status === 'Ready') {
        presenterReady = true;
        statusBadge.textContent = 'Avatar Ready';
        statusBadge.className = 'ready';
      }
    });

    presenterEl.addEventListener('CONNECT_KEY_REJECTED', () => {
      console.warn('Connect key rejected');
      setStatus('error');
    });

    const keyRes = await fetch('/api/connect-key');
    const { connect_key } = await keyRes.json();
    if (!connect_key) throw new Error('connect_key not returned');

    // Pick first available avatar/scene (optional — works without them too)
    const [avatarsRes, scenesRes] = await Promise.all([
      fetch('/api/avatars').then(r => r.json()).catch(() => ({})),
      fetch('/api/scenes').then(r => r.json()).catch(() => ({})),
    ]);

    const avatarId = avatarsRes?.items?.[0]?.id;
    const sceneId = scenesRes?.items?.[0]?.id;

    const initOptions = { personalityTrait: 'Professional' };
    if (avatarId) initOptions.avatarId = avatarId;
    if (sceneId) initOptions.sceneId = sceneId;

    await presenterEl.initializeWithConnectKey(connect_key, initOptions);
  } catch (e) {
    console.warn('Avatar init failed (continuing without avatar):', e.message);
    avatarPlaceholder.style.display = 'flex';
    if (presenterEl) presenterEl.setAttribute('hidden', '');
  }
}

// --- Speak via avatar ---
async function speak(text) {
  if (!presenterEl || !presenterReady) return;
  thinkingEl.classList.add('show');
  try {
    const result = await presenterEl.present(text);
    if (!result.success) {
      console.warn('present() failed:', result.code, result.message);
      if (result.code === 1003) {
        addSystemMessage('⚠️ Perxona credits depleted. Please check your console.');
      }
    }
  } finally {
    thinkingEl.classList.remove('show');
  }
}

// --- UI helpers ---
function setStatus(state) {
  if (state === 'active') {
    statusBadge.textContent = 'In Progress';
    statusBadge.className = 'active';
  }
}

function addMessage(role, text, feedback = null, score = null) {
  const div = document.createElement('div');
  div.className = `msg ${role}`;

  const avatarDiv = document.createElement('div');
  avatarDiv.className = 'msg-avatar';
  avatarDiv.textContent = role === 'ai' ? '🤖' : '👤';

  const bodyDiv = document.createElement('div');
  bodyDiv.className = 'msg-body';

  const nameDiv = document.createElement('div');
  nameDiv.className = 'msg-name';
  nameDiv.textContent = role === 'ai' ? 'AI Interviewer' : 'You';

  const bubbleDiv = document.createElement('div');
  bubbleDiv.className = 'msg-bubble';
  bubbleDiv.textContent = text;

  bodyDiv.appendChild(nameDiv);
  bodyDiv.appendChild(bubbleDiv);

  if (feedback && role === 'ai') {
    const fbDiv = document.createElement('div');
    fbDiv.className = 'feedback-card';
    if (score) {
      const scoreDiv = document.createElement('div');
      scoreDiv.className = 'feedback-score';
      scoreDiv.innerHTML = `<span class="stars">${'★'.repeat(score)}${'☆'.repeat(5 - score)}</span><span style="font-size:13px;font-weight:600;color:var(--text)">Score: ${score}/5</span>`;
      fbDiv.appendChild(scoreDiv);
    }
    fbDiv.appendChild(document.createTextNode(feedback));
    bodyDiv.appendChild(fbDiv);
  }

  div.appendChild(avatarDiv);
  div.appendChild(bodyDiv);
  messagesEl.appendChild(div);
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function addSystemMessage(text) {
  const div = document.createElement('div');
  div.style.cssText = 'text-align:center;color:var(--muted);font-size:12px;padding:4px 0;';
  div.textContent = text;
  messagesEl.appendChild(div);
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function updateProgress(index) {
  const pct = (index / 5) * 100;
  progressFill.style.width = `${pct}%`;
  progressText.textContent = `Question ${Math.min(index + 1, 5)} / 5`;
}

function setInputEnabled(enabled) {
  answerInput.disabled = !enabled;
  btnSend.disabled = !enabled;
  if (enabled) {
    answerInput.focus();
  }
}

// --- Interview logic ---
async function askQuestion(userAnswer = null) {
  setInputEnabled(false);
  thinkingEl.classList.add('show');

  try {
    const res = await fetch('/api/interview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: selectedType,
        history: messageHistory,
        userAnswer,
        questionIndex,
      }),
    });

    if (!res.ok) {
      const err = await res.json();
      addSystemMessage(`Error: ${err.error}`);
      return;
    }

    const data = await res.json();

    // Store feedback for the user's answer
    if (userAnswer && data.feedback) {
      addMessage('ai', data.feedback, null, data.score);
      totalScores.push(data.score || 3);
    }

    if (data.isFinished) {
      await finishInterview(data);
      return;
    }

    // Add AI question to chat
    if (data.question) {
      messageHistory.push({ role: 'assistant', content: data.question });
      addMessage('ai', data.question);
      await speak(data.question);
      questionIndex++;
      updateProgress(questionIndex);
      setInputEnabled(true);
    }

  } catch (e) {
    console.error('Interview error:', e);
    addSystemMessage('A network error occurred. Please try again.');
    setInputEnabled(true);
  } finally {
    thinkingEl.classList.remove('show');
  }
}

async function finishInterview(data) {
  thinkingEl.classList.remove('show');
  updateProgress(5);

  if (data.feedback) {
    addMessage('ai', data.feedback, null, data.score);
    totalScores.push(data.score || 3);
  }

  const closing = "That concludes the interview — thank you for your time. Please check your results!";
  addMessage('ai', closing);
  await speak(closing);

  // Show result
  const avg = totalScores.length
    ? Math.round(totalScores.reduce((a, b) => a + b, 0) / totalScores.length)
    : 3;

  document.getElementById('result-score').textContent = `${avg}/5`;
  document.getElementById('result-stars').textContent = '★'.repeat(avg) + '☆'.repeat(5 - avg);
  document.getElementById('result-summary').textContent = data.summary || 'Interview complete.';

  setTimeout(() => {
    interviewScreen.classList.remove('show');
    resultScreen.classList.add('show');
  }, 2000);
}

// --- Send answer ---
async function sendAnswer() {
  const text = answerInput.value.trim();
  if (!text || !interviewActive) return;

  answerInput.value = '';
  answerInput.style.height = '';
  messageHistory.push({ role: 'user', content: text });
  addMessage('user', text);
  await askQuestion(text);
}

// --- Input events ---
answerInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendAnswer();
  }
});
answerInput.addEventListener('input', () => {
  answerInput.style.height = 'auto';
  answerInput.style.height = Math.min(answerInput.scrollHeight, 160) + 'px';
});
btnSend.addEventListener('click', sendAnswer);

// --- Start interview ---
btnStart.addEventListener('click', async () => {
  // resumeAudioPlayback must be called from a direct user gesture
  if (presenterEl) {
    await presenterEl.resumeAudioPlayback().catch(() => {});
  }

  btnStart.disabled = true;
  setupScreen.style.display = 'none';
  interviewScreen.classList.add('show');
  interviewActive = true;
  setStatus('active');

  addSystemMessage('Interview starting — answer each question when you are ready.');
  updateProgress(0);

  // First question (no userAnswer)
  await askQuestion(null);
});

// --- Init ---
initAvatar();

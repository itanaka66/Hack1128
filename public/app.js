// --- i18n ---
let currentLang = 'ja';
const T = {
  ja: {
    logoSub: 'AIアバター面接コーチ',
    statusWaiting: '待機中',
    statusReady: 'アバター準備完了',
    statusActive: '面接中',
    setupTitle: '面接の種類を選んでください',
    setupDesc: 'AIアバターインタビュアーが5問の質問を通じてコーチングし、各回答にリアルタイムフィードバックをお届けします。',
    typeNewgrad: '新卒', typeNewgradDesc: '就活・新卒採用向け',
    typeCareer: '中途採用', typeCareerDesc: '経験者・転職向け',
    typeTech: '技術職', typeTechDesc: 'エンジニア・IT職向け',
    typeEnglish: '英語面接', typeEnglishDesc: '外資系・グローバル企業',
    btnStart: '面接を始める →',
    progressLabel: '面接進行中',
    modeText: 'テキスト', modeMic: '音声',
    modeTextHint: '入力して送信', modeMicHint: '話して自動送信',
    modeDialogTitle: '回答方法を選択してください',
    modeDialogDesc: 'インタビュー中は変更できません',
    answerPlaceholder: '回答を入力してください',
    inputHintText: 'Enterで送信 / Shift+Enterで改行',
    inputHintMic: 'アバター発話後に自動録音。テキスト入力でも送信できます',
    micListening: '聞き取り中… 話してください',
    thinking: '考え中…',
    avatarRole: '採用AI',
    resultTitle: '面接終了 🎉',
    resultLabel: '総合スコア',
    btnRetry: 'もう一度練習する',
    btnBack: 'トップへ',
    interviewStart: '面接を開始します。質問が表示されたら回答してください。',
    interviewEnd: '以上で面接は終了です。ご参加ありがとうございました。結果をご確認ください！',
  },
  en: {
    logoSub: 'AI Avatar Interview Coach',
    statusWaiting: 'Waiting',
    statusReady: 'Avatar Ready',
    statusActive: 'Interviewing',
    setupTitle: 'Choose Interview Type',
    setupDesc: 'An AI avatar interviewer will coach you through 5 questions and provide real-time feedback on each answer.',
    typeNewgrad: 'New Graduate', typeNewgradDesc: 'For fresh graduates',
    typeCareer: 'Mid-career', typeCareerDesc: 'For experienced professionals',
    typeTech: 'Technical', typeTechDesc: 'For engineers & IT roles',
    typeEnglish: 'English Interview', typeEnglishDesc: 'Global & international companies',
    btnStart: 'Start Interview →',
    progressLabel: 'Interview in Progress',
    modeText: 'Text', modeMic: 'Voice',
    modeTextHint: 'Type and send', modeMicHint: 'Speak to auto-send',
    modeDialogTitle: 'Choose your answer method',
    modeDialogDesc: 'Cannot be changed during the interview',
    answerPlaceholder: 'Type your answer',
    inputHintText: 'Enter to send / Shift+Enter for new line',
    inputHintMic: 'Auto-records after avatar speaks. You can also type to send.',
    micListening: 'Listening… please speak',
    thinking: 'Thinking…',
    avatarRole: 'Hiring AI',
    resultTitle: 'Interview Complete 🎉',
    resultLabel: 'Overall Score',
    btnRetry: 'Practice Again',
    btnBack: 'Top',
    interviewStart: 'The interview is starting. Answer each question when it appears.',
    interviewEnd: 'That concludes the interview. Thank you for participating! Please check your results.',
  },
};

function t(key) { return T[currentLang][key] ?? T.ja[key] ?? key; }

function applyLang() {
  document.querySelectorAll('[data-i18n]').forEach(el => {
    el.textContent = t(el.dataset.i18n);
  });
  document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
    el.placeholder = t(el.dataset.i18nPlaceholder);
  });
  document.documentElement.lang = currentLang;
  document.getElementById('btn-lang').textContent = currentLang === 'ja' ? 'EN' : 'JA';
}

// --- State ---
let selectedType = 'newgrad';
let presenterEl = null;
let presenterReady = false;
let avatarSpeaking = false;
let interviewActive = false;
let questionIndex = 0;
let messageHistory = [];
let totalScores = [];
let typewriterTimer = null;
let pendingMessageCallback = null;

// --- Language toggle ---
document.getElementById('btn-lang').addEventListener('click', () => {
  currentLang = currentLang === 'ja' ? 'en' : 'ja';
  applyLang();
});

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
const micListeningBanner = document.getElementById('mic-listening-banner');
const inputHintEl = document.getElementById('input-hint');
const modeDialogOverlay = document.getElementById('mode-dialog-overlay');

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
    const { presenterUrl, apiBaseUrl } = await configRes.json();

    if (!presenterUrl) throw new Error('presenterUrl not found');

    // Validate origin
    const url = new URL(presenterUrl);
    const allowedHosts = ['cdn.perxona.ai', 'localhost'];
    if (!allowedHosts.some(h => url.hostname === h || url.hostname.endsWith('.' + h))) {
      throw new Error(`Unexpected presenter host: ${url.hostname}`);
    }

    presenterEl = document.getElementById('presenter');
    // Keep presenter hidden until Ready — do NOT show it here

    await Promise.race([
      import(presenterUrl),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Presenter load timeout')), 15000)),
    ]);

    // Show presenter only when Perxona reports Ready; fall back to placeholder after 30s
    let readyTimeoutId = setTimeout(() => {
      if (!presenterReady) {
        console.warn('Avatar Ready timeout — hiding presenter');
        presenterEl.setAttribute('hidden', '');
        avatarPlaceholder.style.display = 'flex';
      }
    }, 30000);

    presenterEl.addEventListener('PRESENTER_STATUS', (e) => {
      const status = e.detail?.status;
      console.log('[Avatar] PRESENTER_STATUS:', status, e.detail);
      if (status === 'Ready') {
        clearTimeout(readyTimeoutId);
        presenterReady = true;
        presenterEl.removeAttribute('hidden');
        avatarPlaceholder.style.display = 'none';
        setStatus('ready');
      }
    });

    presenterEl.addEventListener('ALL_PERFORMANCE_FINISHED', () => {
      avatarSpeaking = false;
      hideSubtitle();
      if (pendingMessageCallback) {
        pendingMessageCallback();
        pendingMessageCallback = null;
      }
      // Auto-start mic in voice mode
      startRecognitionIfMicMode();
    });

    presenterEl.addEventListener('CONNECT_KEY_REJECTED', () => {
      clearTimeout(readyTimeoutId);
      console.warn('Connect key rejected — avatar unavailable (domain not whitelisted in Perxona)');
      presenterEl.setAttribute('hidden', '');
      avatarPlaceholder.style.display = 'flex';
    });

    const keyRes = await fetch('/api/connect-key');
    const { connect_key } = await keyRes.json();
    if (!connect_key) throw new Error('connect_key not returned');

    // Pick first available avatar/scene/voice
    const [avatarsRes, scenesRes, voicesRes] = await Promise.all([
      fetch('/api/avatars').then(r => r.json()).catch(() => ({})),
      fetch('/api/scenes').then(r => r.json()).catch(() => ({})),
      fetch('/api/voices').then(r => r.json()).catch(() => ({})),
    ]);

    const avatarId = avatarsRes?.items?.[0]?.avatar_id;
    const sceneId = scenesRes?.items?.[0]?.scene_id;
    const voices = voicesRes?.items ?? [];
    console.log('[Avatar] voices:', voices.map(v => ({ id: v.voice_id ?? v.id, name: v.name, gender: v.gender })));
    const femaleVoice = voices.find(v => v.gender === 'female' || v.gender === 'Female' || /female|girl|woman/i.test(v.name));
    const selectedVoice = femaleVoice ?? voices[0];
    const voiceId = selectedVoice?.voice_id ?? selectedVoice?.id;

    console.log('[Avatar] avatarId:', avatarId, 'sceneId:', sceneId, 'voiceId:', voiceId, 'voice:', selectedVoice?.name);

    if (!avatarId) {
      console.warn('[Avatar] No avatar configured in Perxona account — skipping presenter init');
      clearTimeout(readyTimeoutId);
      avatarPlaceholder.style.display = 'flex';
      return;
    }

    const initOptions = { avatarId };
    if (sceneId) initOptions.sceneId = sceneId;
    if (voiceId) initOptions.voiceId = voiceId;

    console.log('[Avatar] initializeWithConnectKey', initOptions);
    await presenterEl.initializeWithConnectKey(connect_key, initOptions);
  } catch (e) {
    console.warn('Avatar init failed (continuing without avatar):', e.message);
    avatarPlaceholder.style.display = 'flex';
    if (presenterEl) presenterEl.setAttribute('hidden', '');
  }
}

// --- Subtitle typewriter ---
const avatarSubtitle = document.getElementById('avatar-subtitle');

function showSubtitle(text) {
  if (!avatarSubtitle) return;
  if (typewriterTimer) { clearTimeout(typewriterTimer); typewriterTimer = null; }
  avatarSubtitle.textContent = '';
  avatarSubtitle.style.display = 'block';
  const isEnglish = /[A-Za-z]/.test(text.slice(0, 20));
  const msPerChar = isEnglish ? 55 : 110;
  let i = 0;
  function next() {
    if (i < text.length) {
      avatarSubtitle.textContent = text.slice(0, ++i);
      typewriterTimer = setTimeout(next, msPerChar);
    }
  }
  next();
}

function hideSubtitle() {
  if (avatarSubtitle) avatarSubtitle.style.display = 'none';
  if (typewriterTimer) { clearTimeout(typewriterTimer); typewriterTimer = null; }
}

// --- Speak via avatar ---
async function speak(text, onFinished) {
  if (!presenterEl || !presenterReady) {
    if (onFinished) onFinished();
    return;
  }
  avatarSpeaking = true;
  pendingMessageCallback = onFinished || null;
  if (recognition && isListening) recognition.stop();
  showSubtitle(text);
  thinkingEl.classList.add('show');
  try {
    // Resume AudioContext and warm it up with a silent buffer before speaking.
    // Without this warm-up, the AudioContext takes ~200-400ms after resume() to
    // actually output audio, causing the first syllable to be silently dropped.
    await presenterEl.resumeAudioPlayback().catch(() => {});
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      await ctx.resume().catch(() => {});
      const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.4), ctx.sampleRate);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
      await new Promise(r => setTimeout(r, 400));
      ctx.close().catch(() => {});
    } catch (_) {}
    const result = await presenterEl.present(text);
    if (!result.success) {
      console.warn('present() failed:', result.code, result.message);
      if (result.code === 1003) {
        addSystemMessage('⚠️ Perxonaのクレジットが不足しています。コンソールをご確認ください。');
      }
      avatarSpeaking = false;
      hideSubtitle();
      if (pendingMessageCallback) { pendingMessageCallback(); pendingMessageCallback = null; }
    }
  } catch (e) {
    avatarSpeaking = false;
    hideSubtitle();
    if (pendingMessageCallback) { pendingMessageCallback(); pendingMessageCallback = null; }
  } finally {
    thinkingEl.classList.remove('show');
  }
}

// --- UI helpers ---
function setStatus(state) {
  if (state === 'active') {
    statusBadge.textContent = t('statusActive');
    statusBadge.className = 'active';
  } else if (state === 'ready') {
    statusBadge.textContent = t('statusReady');
    statusBadge.className = 'ready';
  } else {
    statusBadge.textContent = t('statusWaiting');
    statusBadge.className = '';
  }
}

// --- Back to top ---
document.getElementById('btn-back').addEventListener('click', () => {
  if (recognition && isListening) recognition.stop();
  if (avatarSpeaking && presenterEl) {
    hideSubtitle();
    avatarSpeaking = false;
    pendingMessageCallback = null;
  }
  interviewActive = false;
  inputMode = 'text';
  questionIndex = 0;
  messageHistory = [];
  totalScores = [];
  messagesEl.innerHTML = '';
  micListeningBanner.classList.remove('show');
  progressFill.style.width = '0%';
  progressText.textContent = '';
  setInputEnabled(false);
  interviewScreen.classList.remove('show');
  resultScreen.classList.remove('show');
  setupScreen.style.display = '';
  btnStart.disabled = false;
  if (presenterReady) {
    setStatus('ready');
  } else {
    setStatus('waiting');
  }
});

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
  nameDiv.textContent = role === 'ai'
    ? (currentLang === 'en' ? 'AI Interviewer' : 'AIインタビュアー')
    : (currentLang === 'en' ? 'You' : 'あなた');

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
      scoreDiv.innerHTML = `<span class="stars">${'★'.repeat(score)}${'☆'.repeat(5 - score)}</span><span style="font-size:13px;font-weight:600;color:var(--text)">スコア: ${score}/5</span>`;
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
  const q = currentLang === 'en' ? 'Q' : '質問';
  progressText.textContent = `${q} ${Math.min(index + 1, 5)} / 5`;
}

// --- Input mode (text | mic) ---
let inputMode = 'text';

function setInputMode(mode) {
  inputMode = mode;
  if (mode === 'text') {
    micListeningBanner.classList.remove('show');
    inputHintEl.textContent = t('inputHintText');
    answerInput.placeholder = t('answerPlaceholder');
  } else {
    inputHintEl.textContent = t('inputHintMic');
    answerInput.placeholder = t('answerPlaceholder');
  }
}

// --- Mode selection dialog ---
function showModeDialog() {
  return new Promise(resolve => {
    modeDialogOverlay.hidden = false;
    function choose(mode) {
      modeDialogOverlay.hidden = true;
      resolve(mode);
    }
    document.getElementById('mode-choose-text').onclick = () => choose('text');
    document.getElementById('mode-choose-mic').onclick = () => {
      if (!recognition) {
        modeDialogOverlay.hidden = true;
        addSystemMessage(currentLang === 'en'
          ? '⚠️ Speech recognition is not supported in this browser. Using text mode.'
          : '⚠️ このブラウザは音声認識に対応していません。テキストモードで進めます。');
        resolve('text');
      } else {
        choose('mic');
      }
    };
  });
}

function setInputEnabled(enabled) {
  // Both modes: textarea and send always available to the user
  answerInput.disabled = !enabled;
  btnSend.disabled = !enabled;
  if (enabled) answerInput.focus();
}

// --- Voice input (SpeechRecognition) ---
const SpeechRecognitionAPI = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;
let isListening = false;

if (SpeechRecognitionAPI) {
  recognition = new SpeechRecognitionAPI();
  recognition.continuous = true;
  recognition.interimResults = true;

  let silenceTimer = null;
  const SILENCE_TIMEOUT_MS = 3000; // 3 seconds of silence before auto-stop

  function resetSilenceTimer() {
    if (silenceTimer) clearTimeout(silenceTimer);
    silenceTimer = setTimeout(() => {
      if (isListening) recognition.stop();
    }, SILENCE_TIMEOUT_MS);
  }

  recognition.onstart = () => {
    isListening = true;
    micListeningBanner.classList.add('show');
    answerInput.value = '';
    answerInput.style.height = '';
    resetSilenceTimer();
  };

  recognition.onresult = (event) => {
    const transcript = Array.from(event.results).map(r => r[0].transcript).join('');
    answerInput.value = transcript;
    answerInput.style.height = 'auto';
    answerInput.style.height = Math.min(answerInput.scrollHeight, 160) + 'px';
    resetSilenceTimer();
  };

  let _recognitionErrored = false;

  recognition.onend = () => {
    if (silenceTimer) { clearTimeout(silenceTimer); silenceTimer = null; }
    isListening = false;
    micListeningBanner.classList.remove('show');
    if (inputMode === 'mic' && answerInput.value.trim()) {
      sendAnswer();
    } else if (inputMode === 'mic' && interviewActive && !avatarSpeaking && !_recognitionErrored) {
      // No speech captured — restart and keep waiting
      setTimeout(() => startRecognitionIfMicMode(), 300);
    }
    _recognitionErrored = false;
  };

  recognition.onerror = (event) => {
    console.warn('Speech recognition error:', event.error);
    if (event.error === 'not-allowed') {
      _recognitionErrored = true;
      isListening = false;
      micListeningBanner.classList.remove('show');
      addSystemMessage(currentLang === 'en'
        ? '⚠️ Microphone access denied. Please check browser settings.'
        : '⚠️ マイクのアクセスが拒否されました。ブラウザの設定を確認してください。');
      setInputMode('text');
    } else {
      // For no-speech / network / audio-capture errors: let onend handle retry
      _recognitionErrored = false;
    }
  };
} else {
  // Hide mic mode button if unsupported
  btnModeMic.style.display = 'none';
}

function startRecognitionIfMicMode() {
  if (inputMode !== 'mic' || !recognition || !interviewActive || avatarSpeaking) return;
  try {
    recognition.lang = selectedType === 'english' ? 'en-US' : 'ja-JP';
    recognition.start();
  } catch (e) {
    console.warn('recognition.start() failed:', e.message);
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
      addSystemMessage(`エラー: ${err.error}`);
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

    // Speak question first; add to chat after avatar finishes
    if (data.question) {
      messageHistory.push({ role: 'assistant', content: data.question });
      questionIndex++;
      updateProgress(questionIndex);
      setInputEnabled(true);
      speak(data.question, () => addMessage('ai', data.question));
    }

  } catch (e) {
    console.error('Interview error:', e);
    addSystemMessage('ネットワークエラーが発生しました。もう一度お試しください。');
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

  const closing = t('interviewEnd');
  speak(closing, () => addMessage('ai', closing));

  // Show result
  const avg = totalScores.length
    ? Math.round(totalScores.reduce((a, b) => a + b, 0) / totalScores.length)
    : 3;

  document.getElementById('result-score').textContent = `${avg}/5`;
  document.getElementById('result-stars').textContent = '★'.repeat(avg) + '☆'.repeat(5 - avg);
  document.getElementById('result-summary').textContent = data.summary || '面接が完了しました。';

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

  // Ask input mode before starting (from user gesture context)
  const chosenMode = await showModeDialog();
  setInputMode(chosenMode);

  btnStart.disabled = true;
  setupScreen.style.display = 'none';
  interviewScreen.classList.add('show');
  interviewActive = true;
  setStatus('active');

  addSystemMessage(t('interviewStart'));
  updateProgress(0);

  // First question (no userAnswer)
  await askQuestion(null);
});

// --- Init ---
initAvatar();

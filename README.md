# Interview AI — AI Avatar Interview Coach

> A hackathon project built with Perxona Connect Kit × Claude API

A job-interview practice app where a 3D avatar acts as the interviewer and the Claude API provides real-time feedback on each answer.

## Demo

```
[ AI Avatar Interviewer ]  |  Choose interview type
  (Perxona 3D Avatar)      |   🎓 Entry-Level
                           |   💼 Mid-Career
  "Please introduce        |   💻 Technical
   yourself."              |   🌐 Global / English
                           |
                           |  [Start Interview →]
```

## Features

- **AI Avatar Interviewer**: Talking 3D avatar powered by the Perxona Connect Kit `<sv-presenter>` web component
- **4 interview modes**: Entry-level, mid-career, technical (engineering), and global/English
- **Real-time feedback**: Claude AI evaluates each answer instantly and suggests improvements
- **Scoring**: Each answer is rated 1–5; a final overall report is shown at the end

## Setup

### 1. Install

```bash
git clone <this-repo>
cd <repo-name>
cp .env.example .env
npm install
```

### 2. Configure environment variables

Edit `.env`:

```env
# From Perxona Console (console.perxona.ai)
# Avatar menu → Management → Integration → Connect API keys
PERXONA_CONNECT_SECRET_KEY=sk_...
PERXONA_CONNECT_PUBLISHABLE_KEY=pk_...

# From Anthropic Console (console.anthropic.com)
ANTHROPIC_API_KEY=sk-ant-...
```

### 3. Start

```bash
npm run dev
```

Open http://localhost:8083 in your browser.

## API Endpoints

| Endpoint | Description |
|---|---|
| `GET /api/config` | Returns the Perxona Presenter CDN URL |
| `GET /api/connect-key` | Returns the browser-side publishable key |
| `GET /api/avatars` | Avatar catalog |
| `GET /api/scenes` | Scene catalog |
| `POST /api/present` | Server-side avatar speech (uses secret key) |
| `POST /api/interview` | Generates interview questions and feedback via Claude API |

## Architecture

```
Browser
  └── <sv-presenter> (Perxona Web Component)
       └── 3D avatar rendering + audio playback
  └── app.js
       ├── /api/connect-key → avatar initialization
       └── /api/interview  → fetch questions / feedback

Server (server.mjs)
  ├── Perxona Connect API (avatar & scene management)
  └── Claude API (interview AI: question generation + answer evaluation)
```

## About Perxona Connect Kit

- SDK: `<sv-presenter>` Web Component
- Auth: two-key model (Secret key: server-side / Publishable key: browser-side)
- Features: 3D avatar rendering, lip-sync, TTS, motion playback
- Repository: https://github.com/XRSPACE-Inc/perxona-connect-kit

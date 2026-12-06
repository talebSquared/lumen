# Lumen

**A voice assistant for your desktop, powered by Claude Code.**
You talk, Lumen listens (local Whisper), thinks and works with Claude Code (files, code, projects, web, your screen), answers out loud, and shows what it creates in real time: live code, animated scenes, 3D, previews.

> 🇫🇷 Lumen est un assistant vocal de bureau (Electron) dont le cerveau est Claude Code. Il est conçu en français ; voir la section « En français » plus bas.

## Features

- **Voice in, voice out**: local speech recognition (Whisper large-v3-turbo on GPU via DirectML, CPU fallback) and Microsoft neural voices with word-synced subtitles.
- **Hands-free mode**: always-on mic with voice activity detection; you can interrupt Lumen at any time, it never cuts you off.
- **Claude Code as the brain**: a persistent Claude Code session (your memory, CLAUDE.md, skills and connectors), or a lightweight low-cost mode.
- **Live display**: an animation kit (titles, flows, counters, charts, timelines, 3D with three.js) driven by the model through an MCP server; a parallel "drawer" agent builds rich visuals while Lumen keeps talking.
- **Desktop control** (Windows): screenshots, mouse, keyboard, with a floating orb that flies to where it acts. Instant reflexes for music, media keys and opening apps.
- **Optional front desk**: Gemini Flash-Lite answers small talk instantly and only hands real work to Claude.
- **Pluggable engines**: Claude Code today, OpenAI Codex CLI supported, any MCP client can drive the display.

## Requirements

| | |
|---|---|
| OS | **Windows 10/11** (desktop control and DirectML are Windows-only) |
| Node.js | **20 or newer** (only to run from source; the installer includes everything) |
| Claude Code | CLI installed and logged in (`claude`), with a Claude Pro/Max plan or API access |
| Microphone | any |
| GPU | optional: a DirectX 12 GPU speeds up Whisper (otherwise CPU, slower) |
| Disk | ~2 GB (the Whisper model is downloaded on first launch) |
| Internet | required for the voices (Edge online TTS) and for Claude |
| Optional | Google AI Studio key (Gemini front desk), OpenAI Codex CLI |

## Install

### Easiest: the installer

1. Install [Claude Code](https://claude.com/claude-code) and log in once (`claude` in a terminal).
2. Download **`Lumen Setup x.y.z.exe`** from the [Releases](../../releases) page and run it. It installs for the current user (no admin rights), with a desktop and Start-menu shortcut.
   The installer is not code-signed yet: Windows SmartScreen may show "Windows protected your PC" → **More info → Run anyway**.
3. Optional: open the **LUMEN** menu → **Clé Gemini** and paste a free [Google AI Studio](https://aistudio.google.com) key. Gemini then answers simple questions, web searches and drawings for free, so Claude is only used for real work.

Lumen **updates itself**: new versions are downloaded in the background from the Releases page and installed when you quit (or right away with the "Mise à jour prête" button).

Your data (settings, Gemini key, creations, Whisper model) lives in `%APPDATA%Lumen` and is kept across updates.

### From source

```bash
git clone <this repo>
cd lumen
npm install
npm start          # or double-click Lumen.bat
```

From source, data stays in the project folder: the Whisper model goes to `models/` on first launch (may take a few minutes), the optional Gemini key to `.secrets.json` (copy `.secrets.example.json`, or use the menu). These files are git-ignored.

### Publishing a new version (maintainers)

```bash
npm version patch                 # 2.0.0 → 2.0.1 (commit + tag)
set GH_TOKEN=<GitHub token with "repo" scope>
npm run release                   # builds dist/Lumen Setup x.y.z.exe and publishes it with latest.yml to GitHub Releases
git push --follow-tags
```

`npm run dist` builds the installer locally without publishing. Auto-update reads the GitHub Releases of this repository, so the repository (or at least its releases) must be public for other people to receive updates.

## Usage

- **Space** (window focused) or **Ctrl+Shift+Space** (anywhere): open the mic, same key to send. **Esc** interrupts.
- Hands-free mode can be toggled in the interface.
- Say "passe en Opus" / "passe en Sonnet" to switch model, "cerveau léger" / "cerveau complet" to switch brain.
- What Lumen builds for you lands in `workspace/`.

## Architecture

```
Mic ─► local Whisper (src/stt.js) ─► text ─► front desk (src/front.js, optional Gemini)
                                                   │
                                                   ▼
                        engine connector (src/engines/: claude.js, codex.js)
                                                   │  each engine gets the "lumen" MCP server
                                                   ▼
        src/mcp/lumen-mcp.js — scene · draw · view · plan · step · preview · clear
                                ecran · cliquer · taper · touches · musique · ouvrir · media
                                carte · noter (local project knowledge graph)
                                                   │ local HTTP (token)
                                                   ▼
            Interface (renderer/): orb, live workshop, animation kit (renderer/stage/)
                                                   ▲
                      Microsoft neural voice + word timings (src/tts.js)
```

### Add an engine

Create `src/engines/myengine.js` following the interface described at the top of `src/engines/index.js` (createSession → send / interrupt / close, normalized events), then register it there.

### Animation kit

`renderer/stage/kit.js` exposes modular blocks. The model composes a scene with the `scene` MCP tool:

```js
J.scene({ layout: 'split' }, [
  J.title('Your site is taking shape', { kicker: 'Step 2' }),
  J.flow(['Mockup', 'HTML', 'Style'], { active: 2, at: 0.6 }),
  J.counter(3, { suffix: ' files', at: 1.2 }),
]);
```

Add a block with `J.module('name', (el, arg, opts, J) => { … })` in kit.js and document it in `src/scene-doc.js`.

## Safety

Lumen can control your computer. Built-in guardrails make it ask out loud before sending, publishing, buying, paying, deleting, installing or touching security settings, and it never types passwords. Review `src/prompt.js` and adapt them to your needs. Use at your own risk.

## En français

Lumen est pensé en français (voix, consignes, réflexes). Lancer : `npm install` puis `npm start` (ou double-clic sur `Lumen.bat`). Il faut Windows, Node 20+, et Claude Code installé et connecté. Le modèle Whisper se télécharge au premier lancement.

## License

[MIT](LICENSE)

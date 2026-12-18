# Demo Trainer

**Turn a screen-recorded software demo into ready-to-use training material — a narrated video, a PowerPoint deck and a step-by-step Word guide — in minutes.**

Demo Trainer is a free Windows desktop app built for training new joiners. You perform a demo once; the app captures every click and builds three matching outputs that you can edit before exporting.

---

## ✨ Features

- **🎥 Record a demo** — records your main screen and logs every mouse click, with a screenshot taken just before each click.
- **🎙 Record your own voice (optional)** — narrate while you work. Your voice stays in sync with the video, and is transcribed offline into subtitles.
- **🤖 Auto-write steps (optional)** — Google Gemini writes a title, instruction and voice line for every step. Works with a free API key.
- **⚡ Quick steps** — no AI? The app makes one step per click and you type the text yourself.
- **✏️ Step editor** — edit text, reorder or delete steps, and drag/resize the red highlight box on any screenshot.
- **📤 Three exports from one source:**
  - **MP4 video** — red highlight on each click, narration (your voice or the built-in Windows voice) and subtitles.
  - **PowerPoint (.pptx)** — one slide per step, with a *movable* highlight shape and the narration in the speaker notes.
  - **Word (.docx)** — numbered steps with annotated screenshots.
- **📥 Import an existing guide** — turn an old Word (.docx) or PowerPoint (.pptx) guide with screenshots into a narrated slideshow video plus fresh Word and PPT files. Speaker notes become the voice text, and Gemini can optionally tidy the imported text.
- **🗜 Save as zip** — pack the video, Word guide and slides into one file to share.
- **💼 Portable** — unzip and run. No installation, no admin rights, nothing else to install.

---

## 🚀 Getting started (for users)

1. Download `DemoTrainer-portable.zip` from the [Releases](../../releases) page, if a release has been published. Otherwise, build it yourself (see [Building from source](#-building-from-source-for-developers)).
2. Right-click the zip → **Properties** → tick **Unblock** → **OK**.
3. Unzip it anywhere you can write to (for example, Documents).
4. Double-click **`DemoTrainer.exe`**.
   If Windows shows *"Windows protected your PC"*, click **More info → Run anyway**. (The app is not code-signed.)

The full user guide is in `README-for-colleagues.txt` inside the zip.

### Basic workflow

**Start recording → do your demo → Stop → Make steps (Auto-write or Quick steps) → edit → Export**

---

## 🤖 Setting up Auto-write (optional)

Auto-write uses **Google Gemini** and needs a free API key:

1. Go to [Google AI Studio](https://aistudio.google.com/apikey) and sign in with a Google account.
2. Click **Create API key** and copy it.
3. **Do not set up billing** — the free tier is enough.
4. In Demo Trainer, click **⚙ Settings**, choose **Google Gemini (online)** under *AI provider*, paste the key and click **Save key**.

The key is stored encrypted for your Windows user only. It is never saved in project folders or in this repository.

> **Privacy note:** Auto-write sends the step screenshots, the list of clicks and (if you recorded your voice) the transcript to Google. *Tidy the text with AI* sends the screenshots and step text of an imported guide. On Gemini's free tier, Google may use submitted content to improve its products. Close private tabs and chats before recording, and check your organisation's policy before sending work screenshots. The app always asks before sending anything.

Everything else — recording, transcription, voice, editing and exports — works **fully offline**.

---

## 🛠 Building from source (for developers)

### Requirements

- Windows 10 or 11
- [Node.js](https://nodejs.org/) (LTS)
- [Git for Windows](https://git-scm.com/downloads/win)
- An FFmpeg **full** build that includes the `whisper` filter (for example, the gyan.dev full build: `winget install Gyan.FFmpeg`)
- The Whisper speech model `ggml-base.en-q5_1.bin` from the official [whisper.cpp models](https://huggingface.co/ggerganov/whisper.cpp), placed in `resources/whisper/` (not stored in git because of its size — see `PLAN.md` for the source and checksum)

### Commands

```powershell
npm install        # install dependencies
npm run dev        # run the app in development mode
npm test           # run the unit tests
npm run dist       # build the portable zip into release/
```

### Project layout

```
src/main       Electron main process: recording, files, exports, voice, FFmpeg, AI
src/preload    Typed bridge between the screens and the main process
src/renderer   React screens (start screen, editor, settings)
src/shared     Shared types, project.json schema and pure, tested logic
scripts/       Portable build (npm run dist) and desktop shortcut (npm run install-for-me)
portable/      README-for-colleagues.txt, added to the portable zip
```

Each demo is saved as its own self-contained folder (video, screenshots, `events.json`, `project.json`, audio and exports). `project.json` is the single source of truth, and all exports are regenerated from it. Paths inside are relative, so a project folder can be zipped and opened on another PC.

`PLAN.md` describes the architecture and build phases. `CLAUDE.md` lists the project conventions.

---

## ⚠️ Known limitations

- Windows only.
- Records the main monitor only.
- Clicks inside apps running as administrator are not captured unless Demo Trainer also runs as administrator.
- Speech-to-text is English only.
- The app is not code-signed, so Windows SmartScreen shows a warning on first launch.

---

## 🧰 Built with

[Electron](https://www.electronjs.org/) · [React](https://react.dev/) · [TypeScript](https://www.typescriptlang.org/) · [FFmpeg](https://ffmpeg.org/) · [whisper.cpp](https://github.com/ggerganov/whisper.cpp) · [uiohook-napi](https://github.com/SnosMe/uiohook-napi) · [docx](https://github.com/dolanmiu/docx) · [PptxGenJS](https://github.com/gitbrent/PptxGenJS) · [JSZip](https://stuk.github.io/jszip/)

Developed with the help of [Claude Code](https://www.anthropic.com/claude-code).

---

## 📄 Licence

No open-source licence has been chosen yet, so all rights are reserved by the author. You are welcome to view the code.

The portable build bundles **FFmpeg**, which is licensed under the GNU GPL v3; its licence is included in the zip. The other libraries keep their own licences (mostly MIT).

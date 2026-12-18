# Demo Trainer: project conventions

Windows desktop app (Electron + TypeScript + React) that turns screen-recorded demos into training video, PPTX and DOCX. **Read PLAN.md first.** It defines the features, the phases and the test flow.

## Hard rules
- **Zero budget.**
  - No paid APIs, paid services or API keys.
  - No internet calls while the app runs.
  - Only free, open-source dependencies. Check a package's licence before adding it.
  - **One exception: Google Gemini for Auto-write (Phase 7).** It is optional and **off by default**. The only AI providers are "None" (the default) and "Google Gemini". It uses only a **free API key pasted in Settings** (the user's own, or one a colleague shared with them). Never bundle a key, never put one in the code or git, and never store it in the project folder. The app **asks before sending** anything online, every time: a privacy note, then "I understand, send". This is the only internet call the app may make. Everything else stays offline.
- **Nothing to install.** The app must work the same on anyone's Windows PC without installing anything. Don't add features that need another program installed (no local AI tools such as Ollama).
- **project.json is the single source of truth.**
  - The editor changes only project.json.
  - The MP4, PPTX and DOCX are always rebuilt from it, never edited directly.
- **Portable from day one.**
  - project.json and events.json store **only paths relative to the project folder** (for example `screenshots/click_001.png`).
  - At runtime the app never relies on Node, Git, Claude Code or anything installed on the PC, except an optional system FFmpeg.
  - FFmpeg is found through **one helper**: the bundled copy first, then the system PATH.
- **Claude is optional.**
  - The app must work fully with Quick steps and the editor alone.
  - `/process-demo` (`.claude/commands/process-demo.md`) is an extra used only on the main developer's PC.

## How we work
- **Build one phase at a time**, in the order in PLAN.md. Don't start the next phase until the user approves.
- **Commit when a phase works:** the test flow in PLAN.md passes, then make a local git commit with a clear message. Never commit broken or half-done work. Never push unless asked.
- **Keep it simple.** Don't build anything from PLAN.md's "Left for later" list unless the user asks.
- **Use plain language.** The user is not a full-time developer, so explain in plain words anything they must install, click or check.

## Code layout
```
src/main/       Electron main process: recording, click hooks, project files,
                exports (docx, pptx, video), voice, ffmpeg finder
src/preload/    the safe bridge between main and the screens (typed IPC)
src/renderer/   React screens: home, recording toolbar, step editor
src/shared/     project.json types, validation, pure helper logic
.claude/commands/process-demo.md   the Claude Code slash command
scripts/        portable build (npm run dist) and install-for-me (desktop shortcut)
portable/       files added to the portable zip (README-for-colleagues.txt)
```
- Use TypeScript strict mode.
- The renderer has no direct Node access (contextIsolation on). It talks to the main process only through the typed preload API.
- Pure logic (time maths, box scaling, subtitle timing, project validation) lives in `src/shared` and has unit tests.

## Windows and paths
- The user's paths contain spaces (`Jane Doe`, `tutorial app`).
  - **Always start programs (FFmpeg, PowerShell voice) with an argument array**, never one pasted command string.
  - Build paths with `path.join` and `path.relative`.
- Target Windows 10/11 only. Record the **main monitor** only.
- Click coordinates and highlight boxes are in the recording's own pixel coordinates.

## Errors and UI
- Every user-facing error says **what went wrong and what to do next**. No raw stack traces on screen. Technical details go to a log file in the app's data folder.
- Show big, simple buttons and plain words. The users are non-technical trainers.
- Steps with empty text show a "Needs text" badge. Export warns before building when any remain.

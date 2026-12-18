# Demo Trainer — Plan (first version)

Demo Trainer is a Windows desktop app that turns a screen-recorded software demo into training material for freshers:

- a narrated **MP4 video** with highlights and subtitles,
- a **PowerPoint** (.pptx) deck,
- a **Word** (.docx) step-by-step guide.

**Rules for this version**
- **Zero budget:** only free, open-source tools. No paid APIs or services, no internet needed while running.
  The one exception is Phase 7: if the user chooses Google Gemini, the app sends screenshots to Google using a **free API key** pasted in Settings (their own, or one a colleague shared with them). This is optional, the app asks first, and everything else still works offline.
- **Nothing to install, on any PC:** the app works the same on anyone's Windows PC. No feature may depend on another program being installed (the optional system FFmpeg is only a fallback; the portable version bundles its own).
- **Simple:** only the features listed here. Anything else is under "Left for later".
- **Portable:** runs on colleagues' Windows PCs with **no Claude Code, Node, Git or FFmpeg**. Unzip, then double-click.

Earlier decisions:
- Record the main monitor only.
- When the voice is longer than the action, pause the video until the voice finishes.
- US English voice.
- Plain (unbranded) templates.

---

## 1. How the app works

### The main window
Four big buttons (plus **Import Word/PPT** from Phase 9):

| Button | What it does |
|---|---|
| **Start recording** | Records your screen and clicks |
| **Quick steps / Load steps** | Makes steps from the clicks, or loads steps written by `/process-demo` |
| **Open project** | Opens a saved demo folder (also one a colleague sent you) |
| **Export** | Creates the MP4, PPTX and DOCX |
| **Import Word/PPT** (Phase 9) | Turns an existing .docx or .pptx guide into a new project |

### Recording
- **FFmpeg** records the main monitor to `recording.mp4`.
- **uiohook-napi** (a free library) logs every mouse click: the time, the x/y position and which button.
- While recording, the main window hides. A small, always-on-top **Stop** button appears, and clicks on it aren't logged.
- After you press Stop, the app takes **one frame from just before each click** out of the video and saves it as `screenshots/click_001.png`, `click_002.png` and so on.

### Finding FFmpeg
One helper looks for FFmpeg in this order:
1. the copy bundled inside the app (in the portable version),
2. FFmpeg installed on the PC.

If neither is found, the app shows a plain message explaining what to do. This is built in from Phase 1, so the portable version needs no changes later.

### The project folder
There is one self-contained folder per demo, saved by default in `C:\Users\<you>\DemoTrainer\Projects\`.

```
2026-12-15_1030_demo/
  recording.mp4        the screen video
  events.json          the click log
  steps_request.md     instructions for /process-demo
  project.json         THE steps (single source of truth)
  screenshots/         click_001.png, click_002.png, …
  audio/               step voice files (.wav)
  exports/             training.mp4, training.srt, slides.pptx, guide.docx
```

**All paths inside the folder are relative**, for example `screenshots/click_001.png` and never `C:\Users\...`. That means a folder can be zipped, emailed or sent on Teams, and opened on any PC.

### project.json: the single source of truth
Every export is rebuilt from this file. Editing in the app changes this file only.

```json
{
  "schema_version": 1,
  "title": "How to save a file in Notepad",
  "video": "recording.mp4",
  "steps": [
    {
      "id": "step-a1b2",
      "title": "Open the File menu",
      "description": "Click File in the top-left corner.",
      "screenshot": "screenshots/click_002.png",
      "highlight_box": { "x": 10, "y": 30, "w": 160, "h": 60 },
      "narration_text": "First, click File at the top left of the window.",
      "start_time": 3.2,
      "end_time": 5.8,
      "needs_text": false
    }
  ]
}
```

- `start_time` and `end_time` are in seconds from the start of the video.
- `id` never changes, even when steps are reordered.
- `needs_text: true` means the step still has empty text, which happens after Quick steps.

### Highlight box
Each box starts as a fixed box of about 160 × 60 pixels, centred on the click point. You drag or resize it in the editor to fit the button exactly.

### Making steps (two ways)

**1. Quick steps: the normal route, works on any PC**
- The app makes one step per click.
- The text fields start **empty, with a grey hint**, for example *"Describe what to click, e.g. Click the Save button"*. There is nothing to delete; you just type.
- Each step that is still empty shows a **"Needs text"** badge.
- Export warns you if any step still needs text.

**2. `/process-demo`: on your PC only, inside Claude Code**
- A custom command saved in `.claude/commands/process-demo.md`.
- You run `/process-demo "<project folder>"` in Claude Code.
- It reads `events.json`, `steps_request.md` and the screenshots. It merges double-clicks and accidental clicks into meaningful steps, writes beginner-friendly titles, descriptions and narration, and saves `project.json`. It uses relative paths only.
- It runs in your existing Claude Code, with no API key and no extra cost. The app never needs it.

### Colleague round trip
1. A colleague records a demo, zips the project folder and sends it to you.
2. You unzip it and run `/process-demo "<folder>"` in Claude Code.
3. You zip the folder and send it back.
4. They click **Open project**, check the steps, and export.

### Voice
- The built-in **Windows voice**, which every Windows 10/11 PC has. It's free and installs nothing.
- The app makes one `.wav` file per step in `audio/`.
- Each step has a **Play** button. After you edit the narration text, the voice for that step is made again.

### Exports
- **Video (MP4)**, the original recording plus:
  - a highlight box on the clicked item during each step,
  - each step's voice, starting at the step,
  - a freeze on the frame just before the click when the voice is longer than the action, held until the voice finishes,
  - subtitles: burned into the video and also saved as `training.srt`.
- **PowerPoint (PPTX)**, one slide per step:
  - the screenshot as an image,
  - the highlight as a **separate rectangle you can move or resize in PowerPoint**,
  - the step title and short description,
  - the narration in the speaker notes.
- **Word (DOCX)**, a numbered step-by-step guide. Each step has a title, a clear instruction, and the screenshot with the highlight drawn on.

### Errors
Every error message says what went wrong **and what to do next**, for example:
- "FFmpeg was not found. If you're using the portable version, unzip the whole folder again. Otherwise, install FFmpeg."
- "The Windows voice could not speak this step. Check that the text isn't empty."
- "This folder has no project.json yet. Click Quick steps, or run /process-demo on it."

### Tools used (all free and open source)

| Tool | Used for |
|---|---|
| Electron + TypeScript + React (electron-vite) | The desktop app |
| uiohook-napi | Logging mouse clicks |
| FFmpeg | Recording, screenshots, video export |
| pptxgenjs | PowerPoint export |
| docx | Word export |
| Windows built-in voice (System.Speech) | Narration |
| electron-builder | Building the portable zip |
| whisper.cpp, built into FFmpeg's `whisper` filter (Phase 6, optional) | Offline speech-to-text of your recorded voice |
| Google Gemini API (Phase 7, optional) | Online AI for Auto-write, with a free key pasted in Settings |

---

## 2. Build phases

Each phase ends with: **the test flow passes**, then **a git commit**, so you can always go back to the last working version.

### Phase 1: Recorder
- The app window opens and the FFmpeg finder runs, showing a green tick or a clear message.
- Start recording, then the Stop button, then the project folder is created.
- The folder holds `recording.mp4`, `events.json`, `screenshots/` (one per click) and `steps_request.md`.

**Working when:** a new project folder appears with a video and one screenshot per click, and each screenshot matches the moment of that click.

### Phase 2: Steps
- **Quick steps** button: creates `project.json` with empty text fields, grey hints and "Needs text" badges.
- `/process-demo` command file in `.claude/commands/`.
- **Load steps** button: reads `project.json` and shows the list of steps.

**Working when:** the list of steps shows in the app after either route.

### Phase 3: Step editor
- Edit the title, description and narration.
- Reorder steps (drag, or up and down buttons) and delete steps.
- Drag or resize the highlight box on the screenshot.
- Save, then reopen.

**Working when:** your edits are still there after closing and reopening, including after the folder has been moved somewhere else.

### Phase 4: Word + PowerPoint export
- `guide.docx` and `slides.pptx` in `exports/`.

**Working when:** both files open correctly, and the highlight box in PowerPoint can be moved.

### Phase 5: Voice + video export
- Windows voice per step, with a **Play** button.
- `training.mp4` with highlights, voice, freeze-to-fit and subtitles, plus `training.srt`.

**Working when:** the video plays with the voice, boxes and subtitles matching each step.

### Phase 6: Record my voice while recording
- On the start screen, a **"Record my voice"** on/off switch, a **microphone** list, and a **level meter** that moves when you speak, so you can check the mic before you start.
- The same FFmpeg run that records the screen also records the mic, so the voice and video are always in sync. The voice is saved in the project folder as `my_voice.wav` (a relative path, as always).
- A per-project choice, saved in project.json as `"voice_source": "mine"` or `"ai"`. Older project.json files without it count as `"ai"`.
  - **Use my recorded voice**: the video export uses your own voice, cut to each step's start and end time. No freeze-to-fit is needed, because you spoke while you clicked.
  - **Use AI voice (Windows)**: works exactly as in Phase 5.
- **Speech-to-text (optional, free, offline):** whisper.cpp turns your voice into text with timings (`transcript.json`). It's used for subtitles that match what you actually said, and by Auto-write in Phase 7.
  - whisper.cpp comes **built into FFmpeg** (its `whisper` filter, in the "full" FFmpeg builds), so there is no separate program.
  - It needs a speech model file, `ggml-base.en-q5_1.bin` (57 MB: the English "base" model, quantized to make it smaller with the same quality; see section 4). **The app never downloads it** (CLAUDE.md allows no internet calls except Gemini). It looks for the model in this order: the copy bundled with the app (`resources/whisper/`), then a file the user picked with **"Choose speech model file"**. See "The speech model file" in section 4.
  - Without it (or with an FFmpeg that has no `whisper` filter), recording your voice still works, and subtitles use the step's voice text instead.
- If no microphone is found, or Windows blocks it, a plain message says what to do (for example: "Windows is blocking the microphone. Open Settings → Privacy → Microphone and turn on access for desktop apps.").

**Working when:** you record the test flow while talking, and the exported video plays your own voice in sync with the clicks. Switching to "Use AI voice" and exporting again gives the Windows voice instead.

### Phase 7: AI auto-write
- An **"Auto-write steps"** button next to Quick steps. It fills in titles, instructions and voice text, with the **same result as `/process-demo`**: it merges double-clicks and accidental clicks, and writes beginner-friendly text. It works on any PC, with no Claude Code.
- A **Settings** screen with an **"AI provider"** choice of two:
  - **None:** the default. The app works exactly as before (Auto-write makes Quick steps).
  - **Google Gemini (online):** needs only an internet connection and a free API key pasted in Settings. Nothing to install. **No key is ever bundled in the app.** The key is stored encrypted for that Windows user (Electron safeStorage), and never in the project folder, so zipping a project never shares it.
- The Settings screen explains in plain words the two ways to get a key:
  - **Get your own free key** in Google AI Studio (step by step, with an "Open Google AI Studio" button), and don't set up billing, so it stays free.
  - **Use a key someone shared with you**, sent privately (for example a direct Teams chat). It also explains that everyone using one key shares its free daily allowance, that what is sent goes to the key owner's Google account, and that the owner can switch the key off at any time. It also tells the owner how to copy and share their key safely.
- The Gemini model name is under "Advanced" and defaults to `gemini-flash-latest` (Google's current free Flash model).
- If you recorded your voice (Phase 6), Auto-write also uses what you said (`transcript.json`) to write better steps.
- **Privacy note:** before the first time screenshots are sent online (Gemini), the app shows a clear note, saying what is sent (the screenshots, the click list and your transcript), and that Google's free tier may use it to improve its products. Don't use it for screens with private data. You must click **"I understand, send"** every time; Cancel sends nothing.
- The AI's answer is checked with the same validation as project.json (relative paths only, unique ids, valid boxes and times) before it's saved.
- **Fallback:** if no AI is set up, or the AI fails or times out (no key saved, wrong key, no internet, free allowance used up, a bad answer), the app makes **Quick steps** instead and shows a plain message, for example: "Auto-write didn't work: Gemini couldn't be reached. Check that this PC is connected to the internet. Quick steps were made instead, so you can type the text yourself."
- No paid services: only Gemini's free tier.

**Working when:** Auto-write turns the test flow into sensible steps (the double-click becomes one step) with Gemini; with no AI set up, a wrong key or no internet, you get Quick steps and a clear message.

### Phase 8: Portable version
- `DemoTrainer-portable.zip`: a folder containing `DemoTrainer.exe`, with FFmpeg inside. No installation and no admin rights; unzip, then double-click.
- The speech model (`resources/whisper/ggml-base.en-q5_1.bin`) inside the zip, so colleagues need no download for speech-to-text. The bundled FFmpeg must be a "full" build that has the `whisper` filter.
- `README-for-colleagues.txt` inside the zip, including how to set up Auto-write (their own free Gemini key, or one you share with them), if they want it.
- A desktop shortcut for you.

**Working when:** the whole test flow works on a PC, or a fresh Windows user account, that has no Node, Git, FFmpeg or Claude Code.

**Why a zip folder and not a single .exe:** a single-file "portable" exe unpacks itself to a temp folder every time it starts. That is slow, and antivirus tools often flag it. A zip folder starts instantly and is just as easy.

### Phase 9: Import an existing Word or PowerPoint guide
- An **"Import Word/PPT"** button on the start screen. It accepts **.docx** and **.pptx** only. For old **.doc** or **.ppt** files, a plain message asks you to open the file in Word or PowerPoint and use **Save As** to save it as .docx or .pptx first.
- The file is read inside the app (it is a zip of XML files, read with JSZip, which the app already ships for PowerPoint export). It's free, needs nothing installed and goes nowhere on the internet. It becomes a **new project folder** in `DemoTrainer\Projects`, named like `2026-12-18_1030_import`:
  - **PowerPoint:** each slide that has a picture becomes one step. The biggest picture on the slide is the screenshot, the slide title becomes the step title, the other slide text becomes the instruction, and the **speaker notes** become the voice text. When a slide has no notes, its instruction is used as the voice text. Slides without a picture (such as a title slide) are skipped; the first slide's title becomes the demo title.
  - **Word:** each screenshot plus the text around it becomes one step. Text before a screenshot belongs to it. When a heading appears between two screenshots, the text before that heading belongs to the screenshot above. The first heading of a chunk (or else its first short line) becomes the title, and the rest becomes the instruction and the voice text. Tiny pictures (icons, logos) are ignored. The document's Title becomes the demo title.
  - Pictures are saved as `screenshots/image_001.png`, `image_002.png` and so on (relative paths, as always). Pictures Windows can't read (for example old .emf drawings) are skipped, with a note.
- project.json gets `"source": "import"` and `"imported_from": "<file name>"`. An imported project has **no recording** (`"video": ""`) and always uses the Windows voice.
- **Red box:** imported steps have no click data, so each step's box starts **hidden** (`"show_box": false` on the step), placed in the centre. In the editor, each step has a **"Show red box"** tick box. Placing the box with "Move / resize highlight" turns it on. Hidden boxes are left out of the video, Word guide and slides. Older project.json files without `show_box` show the box, as before.
- **Tidy the text with AI:** if Gemini is set up (Phase 7), the editor of an imported project offers **"Tidy the text with AI"**. It writes proper titles, instructions and voice lines from the imported text and the screenshots, and keeps the steps, their order and their pictures. It shows the **same privacy note** as Auto-write, and you must click **"I understand, send"** every time. The new text appears in the editor as unsaved changes, so you can read it and then click Save (or go back without saving). If it fails, nothing changes and a plain message says why. Without Gemini, the imported text stays as it is.
- **Video for imported projects: a slideshow.** Each screenshot is shown (with its red box, if shown) while the Windows voice reads that step's voice text, with subtitles, then it moves on to the next step, in the editor's order. A step with no voice text is shown for 4 seconds. Pictures of different sizes are fitted into a 1920 × 1080 video on a white background. The Word guide and PowerPoint slides are made exactly as for recorded demos.
- **"Save as zip"** button after any export: packs `training.mp4`, `guide.docx` and `slides.pptx` into one zip file (you choose where to save it; the exports folder is suggested), ready to send.
- Everything works on any PC with nothing installed.

**Working when:** importing a .pptx with speaker notes and a .docx with screenshots each gives sensible steps with the right pictures; a .doc or .ppt gives the "Save As" message; placing the red box and exporting gives a slideshow video with voice, boxes and subtitles, plus the Word guide and slides; "Save as zip" makes one zip with the three files; with Gemini set up, "Tidy the text with AI" asks first and then rewrites the text.

---

## 3. Test flow (the same one every phase)

1. Click **Start recording**.
2. Open Notepad and click in the text area.
3. Click **File → Save as**, click the file-name box, then click **Save**.
4. Double-click a word in Notepad. With `/process-demo` this should become **one** step.
5. Close Notepad, then click **Stop**.
6. **From Phase 3 on:** move the project folder to another place (for example, the Desktop), use **Open project**, and check that everything still loads.
7. **From Phase 6 on:** talk while you record, so your voice is recorded too.
8. **In Phase 8:** repeat the flow with the portable version in a fresh Windows user account where FFmpeg isn't installed and Node isn't available.
9. **From Phase 9 on:** import a .pptx and a .docx guide, place the red box on one step, export, and click **Save as zip**.

---

## 4. What you need to install

- **On your PC: nothing new.** Node, Git, FFmpeg and Claude Code are already installed.
- **On colleagues' PCs: nothing at all.** They only need the portable zip.
- If `npm install` ever asks for extra tools, Claude will explain each click in plain language.

### The speech model file (Phase 6)
Speech-to-text needs one model file. It is **not in git** (it's 57 MB; `resources/whisper/` is in `.gitignore`), so after a fresh clone you get it again once, by hand:

| | |
|---|---|
| File | `ggml-base.en-q5_1.bin` (English, "base" size, quantized q5_1) |
| Size | 147,964,211 bytes |
| SHA-256 | `4baf70dd0d7c4247ba2b81fafd9c01005ac77c2f9ef064e00dcf195d0e2fdd2f` |
| From | https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en-q5_1.bin (the official whisper.cpp models, MIT licence) |
| Put it in | `resources\whisper\ggml-base.en-q5_1.bin` in this project folder |
| Downloaded | 17 Dec 2026 |

To get it again:
1. Open the link above in a browser; the download starts by itself.
2. Move the file into `resources\whisper\` (create the folder if needed).
3. Optional check, in PowerShell inside this folder: `Get-FileHash resources\whisper\ggml-base.en-q5_1.bin`. The hash must match the SHA-256 above. (`npm run dist` checks it too.)

Why the quantized model: it is 57 MB instead of 148 MB (the full `ggml-base.en.bin`). Tested on 17 Dec 2026 on three of our own voice recordings with the bundled FFmpeg: the same phrases with the same timings (within about 1 to 2 seconds), only a few different words (mostly names the full model also got wrong), and slightly faster (about 4.4 s instead of 5 s per recording). The full model still works if chosen with "Choose speech model file".

The same file is used by the app during development and is bundled into the portable zip in Phase 8, so it is only downloaded once.

### Building the portable zip (Phase 8)
On your PC, in this folder, run `npm run dist`. It:
1. runs the checks and tests, and builds the app;
2. copies FFmpeg from the "full" FFmpeg installed on this PC into `resources\ffmpeg\` (with its GPL licence), and checks the speech model's SHA-256 (nothing is downloaded);
3. makes `release\DemoTrainer\` and zips it as `release\DemoTrainer-portable.zip`, after checking that no settings, logs, projects or API keys are inside.

To keep the zip small, the build leaves out what the app never uses: Electron's other 54 languages (only `en-US` is kept), Electron's demo app, the WebGPU shader compiler (`dxcompiler.dll`), the copies of the Word and PowerPoint libraries the app doesn't load, source maps and type files, and the click library's Mac/Linux files and source code. It keeps on purpose the SwiftShader files (so the window still draws on PCs with weak graphics drivers, virtual machines and remote desktops) and all licence files. Only `ffmpeg.exe` is bundled from FFmpeg (no ffplay or ffprobe).

Then `npm run install-for-me` unzips it into `C:\Users\<you>\DemoTrainer\App\DemoTrainer` and makes the "Demo Trainer" desktop shortcut. Run it again after each new build (close Demo Trainer first).

Sizes (17 Dec 2026): the zip is about 270 MB (570 MB unzipped), down from 372 MB (744 MB). What is left is mostly Electron itself (about 130 MB in the zip; `DemoTrainer.exe` alone is 239 MB unzipped), FFmpeg (87 MB) and the speech model (54 MB). It is too big for email: share it through OneDrive or Teams files. The app isn't code-signed, so the first start shows "Windows protected your PC": More info, then Run anyway (no admin rights needed).

Only one copy of Demo Trainer runs at a time on a Windows account, so close `npm run dev` before starting the portable version (or the other way round).

---

## 5. Left for later (not in this version)
- Keystroke logging and password masking
- Smart detection of the clicked button's exact size and name
- Split and merge steps, undo, zoom on the click area
- Piper voices (better-sounding offline voices)
- A full installer, and settings for branding (logo and colours)

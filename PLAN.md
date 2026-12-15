# Demo Trainer — Plan (first version)

Demo Trainer is a Windows desktop app that turns a screen-recorded software demo into training material for freshers:

- a narrated **MP4 video** with highlights and subtitles,
- a **PowerPoint** (.pptx) deck,
- a **Word** (.docx) step-by-step guide.

**Rules for this version**
- **Zero budget:** only free, open-source tools. No paid APIs or services, no internet needed while running.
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
Four big buttons:

| Button | What it does |
|---|---|
| **Start recording** | Records your screen and clicks |
| **Quick steps / Load steps** | Makes steps from the clicks, or loads steps written by `/process-demo` |
| **Open project** | Opens a saved demo folder (also one a colleague sent you) |
| **Export** | Creates the MP4, PPTX and DOCX |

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

### Phase 6: Portable version
- `DemoTrainer-portable.zip`: a folder containing `DemoTrainer.exe`, with FFmpeg inside. No installation and no admin rights; unzip, then double-click.
- `README-for-colleagues.txt` inside the zip.
- A desktop shortcut for you.

**Working when:** the whole test flow works on a PC, or a fresh Windows user account, that has no Node, Git, FFmpeg or Claude Code.

**Why a zip folder and not a single .exe:** a single-file "portable" exe unpacks itself to a temp folder every time it starts. That is slow, and antivirus tools often flag it. A zip folder starts instantly and is just as easy.

---

## 3. Test flow (the same one every phase)

1. Click **Start recording**.
2. Open Notepad and click in the text area.
3. Click **File → Save as**, click the file-name box, then click **Save**.
4. Double-click a word in Notepad. With `/process-demo` this should become **one** step.
5. Close Notepad, then click **Stop**.
6. **From Phase 3 on:** move the project folder to another place (for example, the Desktop), use **Open project**, and check that everything still loads.
7. **In Phase 6:** repeat the flow with the portable version in a fresh Windows user account where FFmpeg isn't installed and Node isn't available.

---

## 4. What you need to install

- **On your PC: nothing new.** Node, Git, FFmpeg and Claude Code are already installed.
- **On colleagues' PCs: nothing at all.** They only need the portable zip.
- If `npm install` ever asks for extra tools, Claude will explain each click in plain language.

---

## 5. Left for later (not in this version)
- Keystroke logging and password masking
- Smart detection of the clicked button's exact size and name
- Split and merge steps, undo, zoom on the click area
- Piper voices (better-sounding offline voices)
- A full installer, and settings for branding (logo and colours)

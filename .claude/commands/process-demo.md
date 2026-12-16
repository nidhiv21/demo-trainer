---
description: Turn a Demo Trainer recording folder into training steps (writes project.json)
argument-hint: "<project folder>"
---

# Process a Demo Trainer demo

Project folder: $ARGUMENTS

You turn a screen-recorded demo into beginner-friendly training steps and save them as
`project.json` in the project folder. The person running this is a non-technical trainer:
keep your messages short and in plain words.

## 1. Check the folder

- The folder is the argument above. Remove surrounding quotes. The path may contain spaces.
- If no folder was given, list the folders in `%USERPROFILE%\DemoTrainer\Projects`
  (newest first) and ask which one to use. Stop until they answer.
- The folder must contain `events.json`, `steps_request.md` and a `screenshots` folder.
  If any is missing, say which file is missing and that they should choose the demo's own
  folder (the one with `recording.mp4` in it). Then stop.
- If `project.json` already exists:
  - If **every** step in it has empty `title`, `description` and `narration_text`, it is
    untouched Quick steps: replace it without asking.
  - Otherwise someone has written text in it. Ask: "This demo already has steps with text.
    Replace them with new steps?" and stop until they say yes.

## 2. Read the demo

1. Read `steps_request.md` and follow it. It has the click table, the video size and the
   `project.json` format.
2. Read `events.json` for the exact click times, positions, `click_count` values and the
   video `duration`.
3. If the folder has `my_voice.wav` (the trainer talked while recording) and `transcript.json`,
   read `transcript.json`: it is what they said, with `start` and `end` times in seconds of the
   video. Use it to understand what each click was for, and write each step's `narration_text`
   close to their own words (cleaned up for a beginner).
4. Look at **every** screenshot in `screenshots/` that `events.json` lists. Each one shows the
   screen just **before** its click; the click position is (`x`, `y`) in video pixels. Work out
   what was clicked: a menu, a button, a text box, a word, an empty area.

## 3. Decide the steps

Merge clicks that belong to one action into **one step**:

- **Double-click:** two clicks less than about 0.6 s apart, within about 10 pixels, where the
  second has `click_count` 2. One step ("Double-click the word ...").
- **Repeated clicks** on the same spot that do the same thing: one step.
- **Accidental or empty clicks** (on blank areas, on the taskbar by mistake, clicks that change
  nothing visible in the next screenshot): drop them, or merge them into the next real step.
- **Menu then item** (e.g. File, then Save as) stays **two** steps: each is a separate thing a
  beginner must click.

Keep the steps in time order. Do not invent steps that have no click.

## 4. Write each step

For every step:

- `id`: `step-` plus 4 random lowercase hex characters (e.g. `step-3fa9`). Unique in the file.
- `title`: short, starts with a verb, no full stop. e.g. "Open the File menu".
- `description`: one clear instruction a beginner can follow, naming what to click and where.
  e.g. "Click **File** in the top-left corner of the Notepad window." (plain text, no Markdown)
- `narration_text`: one or two friendly spoken sentences in US English. No symbols that sound odd
  when read aloud (avoid "→", "e.g.", "&"). e.g. "First, click File at the top left of the window."
- `screenshot`: the screenshot of the step's **first** click, exactly as written in
  `events.json` (e.g. `screenshots/click_002.png`).
- `highlight_box`: `{ "x", "y", "w", "h" }` in video pixels. Start from a 160 x 60 box centred on
  the first click. If the screenshot clearly shows the clicked control's size, fit the box to it
  with a few pixels of margin. Keep it fully inside the video frame (`video_size` in
  `events.json`). Whole numbers only.
- `start_time`: the time of the step's first click (seconds, from `events.json`).
- `end_time`: the `start_time` of the next step. For the last step, use the video `duration`.
- `needs_text`: `false` (all three text fields are filled in).

The project `title` is a short "How to ..." sentence describing the whole demo, e.g.
"How to save a file in Notepad". `video` is the value of `video` in `events.json`
(normally `recording.mp4`). `schema_version` is `1`. `voice_source` is `"mine"` when the folder
has `my_voice.wav` (the video then uses the trainer's own voice), otherwise `"ai"`. If an existing
`project.json` already has a `voice_source`, keep it.

## 5. Save project.json

- Write `project.json` in the project folder: UTF-8, pretty-printed JSON, exactly the format in
  `steps_request.md`, with only these fields.
- **Relative paths only**, with forward slashes: `screenshots/click_002.png`, never `C:\...`
  and never `..`.
- Do not change `recording.mp4`, `events.json`, `steps_request.md`, the screenshots,
  `my_voice.wav` or `transcript.json`, and do not create any other files.

## 6. Check your work

Read `project.json` back and check:

- It is valid JSON with `schema_version` 1, a `title`, `video`, `voice_source` (`"mine"` or `"ai"`)
  and a non-empty `steps` list.
- Every `screenshot` file exists in the folder.
- Every `id` is unique; times are numbers, `end_time` >= `start_time`, and steps are in time order.
- Every highlight box is inside the video frame, with `w` and `h` above 0.
- No text field is empty.

Fix anything that fails, then tell the user, in two or three short lines:

- how many clicks became how many steps (and which clicks you merged or dropped, briefly),
- that they can now open Demo Trainer, click **Quick steps / Load steps**, choose this folder
  and click **Load steps**.

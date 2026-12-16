import type { EventsFile } from './recording'

/**
 * Builds steps_request.md: the instructions /process-demo follows to turn
 * events.json and the screenshots into project.json.
 */
export function buildStepsRequest(events: EventsFile): string {
  const rows = events.clicks
    .map(
      (c) =>
        `| ${c.index} | ${c.time.toFixed(2)} | ${c.x}, ${c.y} | ${c.button}${c.click_count > 1 ? ` (x${c.click_count})` : ''} | ${c.screenshot} |`
    )
    .join('\n')
  const voiceSource = events.my_voice ? 'mine' : 'ai'
  const voiceLines = events.my_voice
    ? `- Trainer's own voice: \`${events.my_voice}\` (lined up with the video). If \`transcript.json\` is in this
  folder, it has what the trainer said, with times in seconds: use it to understand each step and
  to write the narration in their words.\n`
    : ''

  return `# Steps request

This demo folder was recorded with Demo Trainer. Please turn the clicks below into
training steps and save them as \`project.json\` in this folder.

- Video: \`${events.video}\` (${events.video_size.width} x ${events.video_size.height} pixels, ${events.duration.toFixed(1)} seconds)
- Click log: \`events.json\` (${events.clicks.length} clicks)
- Screenshots: \`screenshots/\` (one per click, taken just before the click)
${voiceLines}
## Clicks

| # | Time (s) | Position (x, y) | Button | Screenshot |
|---|---|---|---|---|
${rows || '| - | - | - | - | (no clicks were recorded) |'}

## What to do

1. Look at each screenshot and its click position to understand what was clicked.
2. Merge clicks that belong to one action into **one step**: double-clicks, repeated
   clicks on the same spot, and accidental or empty clicks.
3. For each step write, in plain US English for a beginner:
   - \`title\`: short, starts with a verb (e.g. "Open the File menu").
   - \`description\`: one clear instruction (e.g. "Click File in the top-left corner.").
   - \`narration_text\`: one or two friendly spoken sentences.
4. Save \`project.json\` in this folder using the format below.

## Rules

- Use **only relative paths** (for example \`screenshots/click_002.png\`). Never \`C:\\...\`.
- \`highlight_box\` is in video pixels. Start with a 160 x 60 box centred on the click,
  kept inside the ${events.video_size.width} x ${events.video_size.height} frame.
- \`start_time\` and \`end_time\` are seconds from the start of the video. A step starts at
  its first click and ends at the next step's first click (the last step ends at the end
  of the video).
- Give each step a unique \`id\` such as \`step-a1b2\`. Ids never change.
- Set \`needs_text\` to \`false\` when title, description and narration are filled in.
- Set \`voice_source\` to \`"${voiceSource}"\` (${events.my_voice ? "the video uses the trainer's recorded voice" : 'the video uses the Windows voice'}).
- Do not edit \`recording.mp4\`, \`events.json\` or the screenshots${events.my_voice ? ', my_voice.wav or transcript.json' : ''}.

## project.json format

\`\`\`json
{
  "schema_version": 1,
  "title": "How to save a file in Notepad",
  "video": "${events.video}",
  "voice_source": "${voiceSource}",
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
\`\`\`
`
}

DEMO TRAINER - READ ME FIRST
============================

Demo Trainer records a software demo on your screen and turns it into
training material: a narrated video (MP4), PowerPoint slides (PPTX) and a
Word guide (DOCX).

There is nothing to install and you don't need admin rights. Everything it
needs (including FFmpeg and the speech-to-text model) is inside this folder.


1. START IT
-----------
1. Right-click the zip file you received, choose "Extract All...", pick a
   place you can find again (for example your Documents folder) and click
   "Extract". Important: don't double-click the app while it is still
   inside the zip. Unzip the whole folder first.
2. Open the extracted "DemoTrainer" folder and double-click DemoTrainer.exe.
3. The first time, Windows may show a blue box saying "Windows protected
   your PC". This happens because the app is not from the Microsoft Store.
   Click "More info", then "Run anyway". You only need to do this once.

Tip: to put it on your desktop, right-click DemoTrainer.exe, choose
"Show more options", then "Send to" > "Desktop (create shortcut)".

Your demos are saved in:  C:\Users\<your name>\DemoTrainer\Projects
(not inside this app folder, so they are kept when you update the app).


2. MAKE A TRAINING DEMO
-----------------------
1. Click "Start recording". The window hides and a small Stop button
   appears at the top of the screen. Only your main screen is recorded.
   Before you start, close any window or browser tab with private
   information: everything on the main screen goes into the video.
2. Do the steps you want to teach, clicking normally.
3. Click "Stop". Wait while it saves.
4. Click "Next: make steps" and choose one of these:
   - "Auto-write steps": AI writes the text for you (optional, see
     section 3). Without AI set up, it makes Quick steps.
   - "Quick steps": one step per click. You type the text yourself.
5. Check each step: type or fix the title, the instruction and the voice
   text. Drag the red box onto the thing that was clicked. Click Save.
6. Click Export. The video, slides and Word guide are made in the
   project's "exports" folder.

Record my voice (optional): on the start screen, switch on "Record my
voice" and choose your microphone. Talk while you record, and your own
voice goes in the training video. If the green bar doesn't move when you
speak, open Windows Settings > Privacy & security > Microphone and turn on
"Let desktop apps access your microphone".

Already have a Word or PowerPoint guide? Click "Import Word/PPT" on the
start screen and choose a .docx or .pptx file. Each screenshot (with its
text, and its PowerPoint speaker notes) becomes one step. The red box
starts hidden: click "Place the red box" on a step to show it. If you set
up Gemini (section 3), "Tidy the text with AI" rewrites the text for you.
Export makes a slideshow video: each screenshot is shown while the voice
reads it. Old .doc or .ppt files: open them in Word or PowerPoint first and
use File > Save As to save them as .docx or .pptx.

Sending the finished training: after Export, click "Save as zip". It packs
the video, Word guide and PowerPoint slides into one zip file.

Sending a demo to someone: right-click the demo's folder in
C:\Users\<your name>\DemoTrainer\Projects, choose "Compress to ZIP file"
and send the zip. They unzip it and click "Open project".


3. AUTO-WRITE WITH GOOGLE GEMINI (OPTIONAL)
-------------------------------------------
Auto-write uses Google's Gemini AI to write the step text for you. It
needs an internet connection and a free "API key" (a long code that lets
Demo Trainer use Gemini). It is free: never add a bank card.

In Demo Trainer, click "Settings" (top right), choose "Google Gemini", and
get a key in one of these two ways:

Way 1 - Get your own free key (about 2 minutes)
  1. In Settings, click "Open Google AI Studio". It opens in your browser.
  2. Sign in with a Google account (a personal Gmail account works best).
  3. The first time, read Google's terms and accept if you agree.
  4. Click "Create API key". If asked, choose "Create API key in new
     project".
  5. Copy the key (it starts with AQ. or AIza).
  6. Paste it in Settings and click "Save key".
  Don't click "Set up billing". Without billing the key stays free.

Way 2 - Use a key a colleague shared with you
  1. Ask them to send you the key privately (for example in a direct
     Teams chat, never in a group chat or email).
  2. Paste it in Settings and click "Save key".
  Everyone who uses one key shares its free daily allowance. If Auto-write
  says the allowance is used up, wait until tomorrow or get your own key.

Your key is saved encrypted on your own PC, for your Windows account only.
It is never put in a demo folder, so sending a demo never shares your key.

Privacy: Auto-write sends the demo's screenshots, the list of clicks and
(if you recorded your voice) what you said to Google. On the free plan,
Google may use this to improve its products. Don't use Auto-write for
screens that show private, customer or confidential data. Demo Trainer
asks you every time before it sends anything. Everything else in Demo
Trainer works offline and sends nothing.

Auto-write can take a couple of minutes. If it doesn't work (no internet,
wrong key, free allowance used up), you get Quick steps instead and a
message saying what went wrong.


4. IF SOMETHING GOES WRONG
--------------------------
- "FFmpeg was not found": the folder wasn't unzipped completely. Delete
  the DemoTrainer folder and extract the whole zip again.
- Your antivirus blocks or deletes DemoTrainer.exe or ffmpeg.exe: ask your
  IT team to allow the DemoTrainer folder. The files are safe.
- Error messages always say what to do next. Technical details go to a log
  file: C:\Users\<your name>\AppData\Roaming\Demo Trainer\logs\demo-trainer.log
  (you can send this file to whoever gave you Demo Trainer).


5. UPDATING TO A NEWER VERSION
------------------------------
Close Demo Trainer, delete the old DemoTrainer folder, and extract the new
zip in the same place. Your demos and settings (including your Gemini key)
are kept, because they are stored outside this folder.


6. LICENCES
-----------
Demo Trainer is built only from free, open-source parts:
- Electron: see LICENSE.electron.txt and LICENSES.chromium.html
- FFmpeg (GPL v3): see resources\ffmpeg\LICENSE.txt and README.txt (which
  links to its source code)
- Speech model ggml-base.en-q5_1.bin for whisper.cpp (MIT): see
  resources\whisper\SOURCE.txt

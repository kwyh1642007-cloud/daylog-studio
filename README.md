# Daylog Studio — How to Use

A minimalist, local-first daily tracker for **video editors and videographers** who receive monthly scripts from a **Digital Marketing Executive Manager** and **Content Writer**, track **Shoot & Edit dates by Script ID**, log **non-content work**, and optionally auto-write reports into **Google Sheets**.

## Quick Launch
- **Double-click** `index.html` in Finder (works completely offline — no install needed), **or**
- Serve locally with Python:
  ```bash
  python3 -m http.server 4173 --bind 127.0.0.1 --directory /Users/user/.gemini/antigravity/scratch/daily-work-tracker
  ```
  Then open `http://127.0.0.1:4173/`.

## 5-Step Workflow

### 1. Read & Watch Scripts by Script ID (`Content` tab)
- Click any purple **Script ID** badge (e.g., `DEC-004`) or **Script** button to open the **Script Reader & Teleprompter**.
- Bracketed cues like `[HOOK]`, `[SCENE 1]`, `[B-ROLL]`, `[ON SCREEN]`, `[SFX]`, and `[CTA]` are highlighted automatically.
- Use **A− / A+** to resize text and **▶ Auto-scroll** (or press `Space`) to read hands-free while filming.
- Use **← / →** arrows inside the reader to step through scripts.

### 2. Track Shoots & Edits (Automatic Timestamps)
- Click **● Mark Shot**, **Editing**, **Mark Edited**, or **Delivered** from the table, cards, or Script Reader.
- Daylog Studio saves the exact **date and time**, adds it straight to your **Daily Log**, and queues an update for your Report Sheet.
- Click **Timer** (or press `S`) to start the pulsing **REC timer** linked to a Script ID and log the exact minutes when finished.

### 3. Log Non-Content Work (`Daily Log` tab)
- Use the quick-capture bar to log work without a Script ID:
  - **Content Work:** `Edit`, `Shoot`, `Revision`
  - **Non-Content Work:** `Event / Coverage`, `Meeting`, `Gear / Studio`, `Admin / Backup`, `Other Task`
- Filter with **Content only** or **Non-content only**, and track your split in **Insights → Work Mix**.
- Fill in the **Daily Wrap-up** sidebar (`Shipped`, `Waiting on / blockers`, `Tomorrow's plan`) — it auto-saves and can queue tomorrow's plan with **+ Queue**.

### 4. Handle Script ID Changes & Monthly Calendars
- **ID Changed?** Open **Edit Script**, change the **Script ID** (or change Month and click **Suggest ID for Month**), and save:
  - The old ID is saved in alias history (`was DEC-009`).
  - Searching the **old ID** still finds the script.
  - All linked **Daily Log entries** and active timers update automatically.
  - An `ID Changed` event (with `Previous ID`) queues for your Report Sheet.
- **New Month?** Click **+ Month** on the **Content** view to add `January 2027`, etc., without overwriting previous months.

### 5. Share Reports & Back Up Data (`Reports` & `Settings`)
- Switch between **Daily Updates** and **Master Tracker** in **Slack / MD**, **Plain Text**, or **CSV**.
- Everything is saved privately in your browser's `localStorage`. Export a **JSON backup** periodically via **Settings** (gear icon).

## Connecting Google Sheets

### Option A — Import Monthly Calendar (No setup)
1. Click **Import Sheet** on the **Content** view.
2. Copy rows (including headers) from Google Sheets and paste into **Paste Rows**, **or** download as `.csv` and upload it.
3. Matching Script IDs update in place without overwriting recorded Shoot/Edit dates.

**Recognized column headers:** `Script ID`, `Title`, `Script`, `Sent By`, `Platform`, `Status`, `Shoot Date`, `Edit Date`, `Notes`, `Link`

### Option B — Auto-Write Reports to Google Sheets (Free Apps Script)
1. Click **Sheets** in the top bar → **Copy Script**.
2. In your Google Sheet: **Extensions → Apps Script** → replace the code and paste.
3. Click **Deploy → New deployment → Web app** (*Execute as: Me*, *Who has access: Anyone*).
4. Copy the generated `.../exec` URL, paste it into **Apps Script Web App URL** in the **Sheets** modal, and click **Save**.
5. Under **Monthly Content Calendar Sheets / Tabs**, enter each month's tab name (e.g., `December 2026`, `January 2027`) and Sheet URL.
6. Every time you mark Shot/Edited, rename a Script ID, log daily work, or save a wrap-up note, it automatically writes a row to your **`Work Report`** tab (and updates matching Script ID rows in your active month's calendar tab).

> If you're offline or haven't connected yet, events safely wait in the local queue (`Sheets · N`) until you click **Sync Queued Reports Now**.

## Keyboard Shortcuts
Press `?` anytime in the app to open the **Guide & Shortcuts** modal.

| Shortcut | Action |
| --- | --- |
| `⌘K` | Search Script ID or entries |
| `N` | New script (or focus quick-add log) |
| `/` | Focus search bar |
| `S` | Start / pause REC timer |
| `←` / `→` | Prev / next day (or script in Reader) |
| `Space` | Play / pause Teleprompter inside Reader |
| `T` | Jump to Today (Daily Log) |
| `1` `2` `3` `4` | Switch Content / Daily Log / Insights / Reports |
| `?` | Open How-to-Use Guide |
| `Esc` | Close open modal |

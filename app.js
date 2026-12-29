/* =====================================================================
 * Daylog Studio — Script, Shoot & Edit Tracker
 * Zero-dependency JS · LocalStorage + Google Sheets Auto-Sync Webhook
 * ===================================================================== */
(() => {
  'use strict';

  const STORAGE_KEY = 'daylog_studio_v3';
  const UI_STORAGE_KEY = 'daylog_studio_ui_v1';

  const DEFAULT_SENDERS = ['DM Exec Manager', 'Content Writer', 'Unassigned'];

  const STATUS_META = {
    idea:      { label: 'Idea',          short: 'Idea',          order: 3 },
    scripted:  { label: 'Script Ready',  short: 'Script Ready',  order: 2 },
    shot:      { label: 'Shot',          short: 'Shot',          order: 1 },
    editing:   { label: 'Editing',       short: 'Editing',       order: 0 },
    edited:    { label: 'Edited',        short: 'Edited',        order: 1 },
    ready:     { label: 'Ready to Post', short: 'Ready to Post', order: 0 },
    published: { label: 'Published',     short: 'Published',     order: 5 },
    delivered: { label: 'Published',     short: 'Published',     order: 5 }
  };

  const WORK_TYPE_META = {
    shoot:    { label: 'Shoot',            category: 'content' },
    edit:     { label: 'Edit',             category: 'content' },
    revision: { label: 'Revision',         category: 'content' },
    event:    { label: 'Event / Coverage', category: 'non_content' },
    meeting:  { label: 'Meeting',          category: 'non_content' },
    gear:     { label: 'Gear / Studio',    category: 'non_content' },
    admin:    { label: 'Admin / Backup',   category: 'non_content' },
    general:  { label: 'Other',            category: 'non_content' }
  };

  const DRIVE_TAG_META = {
    raw:      { label: 'RAW / Footage',  short: 'RAW' },
    broll:    { label: 'B-Roll',         short: 'B-Roll' },
    audio:    { label: 'Audio / VO',     short: 'Audio' },
    graphics: { label: 'Graphics / LUT', short: 'GFX / LUT' },
    music:    { label: 'Music',          short: 'Music' },
    draft:    { label: 'Draft Cut',      short: 'Draft' },
    final:    { label: 'Final Export',   short: 'Final' },
    other:    { label: 'Other Asset',    short: 'Other' }
  };

  function normalizeDriveTag(raw) {
    const k = String(raw || '').toLowerCase().trim();
    if (DRIVE_TAG_META[k]) return k;
    if (/^(raws?|footage|cam|clip)/.test(k)) return 'raw';
    if (/^b-?roll/.test(k)) return 'broll';
    if (/^(audio|vo|voice|sfx|sound|mic)/.test(k)) return 'audio';
    if (/^(gfx|graphics?|lut|sub|caption|overlay|font|logo)/.test(k)) return 'graphics';
    if (/^(music|bgm|track|song)/.test(k)) return 'music';
    if (/^(draft|cut|wip|preview|review)/.test(k)) return 'draft';
    if (/^(final|export|master|deliver)/.test(k)) return 'final';
    return 'other';
  }

  function detectDriveKind(url) {
    const s = String(url || '').toLowerCase();
    if (!s) return 'Link';
    if (/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\//.test(s)) return 'Folder';
    if (/docs\.google\.com\/document\//.test(s)) return 'Doc';
    if (/docs\.google\.com\/spreadsheets\//.test(s)) return 'Sheet';
    if (/docs\.google\.com\/presentation\//.test(s)) return 'Slides';
    if (/drive\.google\.com\/file\//.test(s)) return 'Drive File';
    if (/drive\.google\.com\//.test(s)) return 'Drive';
    if (/dropbox\.com/.test(s)) return 'Dropbox';
    if (/frame\.io/.test(s)) return 'Frame.io';
    if (/youtube\.com|youtu\.be|vimeo\.com/.test(s)) return 'Video';
    return 'Link';
  }

  function extractDriveLabel(url, tag = 'raw') {
    try {
      const u = new URL(url);
      const last = u.pathname.split('/').filter(Boolean).pop() || '';
      if (last && last !== 'view' && last !== 'edit' && last.length < 36 && !/^[a-zA-Z0-9_-]{24,}$/.test(last)) {
        return decodeURIComponent(last).replace(/[-_]+/g, ' ');
      }
    } catch {}
    return `${detectDriveKind(url)} · ${DRIVE_TAG_META[normalizeDriveTag(tag)].short}`;
  }

  function getDriveFilesForScript(script) {
    if (!script) return [];
    const codes = new Set([script.code.toUpperCase(), ...(script.previousCodes || []).map(c => c.toUpperCase())]);
    return state.driveFiles.filter(f => f.scriptCode && codes.has(f.scriptCode.toUpperCase()));
  }

  function isNonContentWork(type, scriptId) {
    if (scriptId) return false;
    return (WORK_TYPE_META[type]?.category || 'non_content') === 'non_content';
  }

  const DEFAULT_JA_DELIVERABLE = 'Assist Editor — shooting support, phone screen recording, swipe sync & Cake B-roll.';

  function mapToJaWorkType(type) {
    if (type === 'shoot' || type === 'event') return 'ရိုက်ကူးရေး (Content Shooting)';
    if (type === 'edit' || type === 'revision') return 'တည်းဖြတ်ခြင်း (Editing)';
    if (type === 'meeting') return 'Meeting';
    return 'အခြား';
  }

  function mapToJaStatus(status) {
    const s = String(status || '').toLowerCase();
    if (s === 'editing' || s === 'in progress' || s === 'in_progress' || s === 'လုပ်ဆဲ') return 'လုပ်ဆဲ';
    return 'လုပ်ပြီး';
  }

  function mapToJaResult(ev) {
    if (ev.type === 'shoot') return ev.notes && /team/i.test(ev.notes) ? 'Finished Shooting along with Team' : 'Finished Shooting along with Content Writer';
    if (ev.type === 'edit') return (ev.status === 'Editing' || ev.status === 'in_progress') ? 'Editing in progress' : 'Finished Editing';
    return ev.notes || ev.title || '';
  }

  function buildJaRowArray(ev) {
    const isNon = isNonContentWork(ev.type, ev.scriptId);
    const hrs = Number(ev.durationMin) > 0 ? (Math.round((Number(ev.durationMin) / 60) * 100) / 100) : 1;
    return [
      ev.date || todayKey(),                               // A: Work Date
      isNon ? 'Non-content Work' : (ev.scriptId || ''),    // B: Content ID
      isNon ? 'Non-content' : 'TikTok',                    // C: Platform
      mapToJaWorkType(ev.type),                            // D: Work Type
      isNon ? (ev.title || '') : DEFAULT_JA_DELIVERABLE,   // E: Task / Deliverable
      'Team Assigned',                                     // F: Task Source (always Team Assigned)
      ev.date || todayKey(),                               // G: Due Date (same as A)
      'Normal',                                            // H: Priority (always Normal)
      'လုပ်ပြီး',                                           // I: Daily Status (always Done)
      mapToJaResult(ev),                                   // J: Work Done Today / Result (matches above)
      hrs,                                                 // K: Actual Hours (always 1 unless specified)
      ev.link || '',                                       // L: Output / Evidence Link
      '',                                                  // M: Blocker / Reason
      ''                                                   // N: Next Action (O:P AUTO untouched!)
    ];
  }

  const APPS_SCRIPT_TEMPLATE = `// Paste into December AND/OR January Spreadsheet -> Extensions -> Apps Script
// Deploy -> New deployment -> Web app (Execute as: Me, Who has access: Anyone)
// Auto-checks the ID exists in TikTok Calendar, copies matching row style above in
// "JA — Junior Editor", writes A:N ONLY (preserves O:P AUTO formulas!), and returns errors clearly.

const DEFAULT_CALENDAR_TAB = 'TikTok Calendar';
const DEFAULT_REPORT_TAB   = 'JA — Junior Editor';

function parseIsoDate(s) {
  const m = String(s || '').match(/^(\\d{4})-(\\d{2})-(\\d{2})$/);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : s;
}

function findNextEmptyJaRow(sh) {
  const last = Math.max(sh.getLastRow(), 5);
  const vals = sh.getRange(5, 2, Math.max(1, last - 4), 13).getValues(); // B5:N
  for (let i = 0; i < vals.length; i++) {
    if (vals[i].every(c => String(c || '').trim() === '')) return 5 + i;
  }
  return Math.max(5, last + 1);
}

function findLastTemplateRow(sh, targetWorkType) {
  const last = sh.getLastRow();
  if (last < 5) return null;
  const vals = sh.getRange(5, 1, last - 4, 14).getValues();
  for (let i = vals.length - 1; i >= 0; i--) {
    if (String(vals[i][1] || '').trim() && String(vals[i][3] || '').trim() === targetWorkType) {
      return vals[i];
    }
  }
  return null;
}

function idExistsInCalendar(ss, calTab, code) {
  const cal = ss.getSheetByName(calTab);
  if (!cal) return true; // skip check if tab renamed
  const vals = cal.getDataRange().getValues();
  if (vals.length < 2) return false;
  const idCol = vals[0].findIndex(h => String(h).toLowerCase().includes('id'));
  if (idCol < 0) return true;
  const target = String(code).trim().toUpperCase();
  return vals.slice(1).some(r => String(r[idCol] || '').trim().toUpperCase() === target);
}

function doGet(e) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const tabName = (e && e.parameter && e.parameter.tab) ? String(e.parameter.tab) : DEFAULT_CALENDAR_TAB;
  const sh = ss.getSheetByName(tabName);
  if (!sh) return jsonOut({ ok: false, error: 'Tab "' + tabName + '" not found' });
  const rows = sh.getDataRange().getValues();
  if (rows.length < 2) return jsonOut({ ok: true, scripts: [] });
  const headers = rows[0].map(h => String(h).trim().toLowerCase());
  const data = rows.slice(1)
    .filter(r => r.some(c => String(c).trim() !== ''))
    .map(r => {
      const obj = {};
      headers.forEach((h, i) => {
        obj[h] = r[i] instanceof Date
          ? Utilities.formatDate(r[i], ss.getSpreadsheetTimeZone(), 'yyyy-MM-dd')
          : String(r[i] || '');
      });
      return obj;
    });
  return jsonOut({ ok: true, tab: tabName, scripts: data });
}

function doPost(e) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const payload = JSON.parse(e.postData.contents || '{}');
  const events = Array.isArray(payload.events) ? payload.events : [];
  const reportTab = payload.reportTab || DEFAULT_REPORT_TAB;
  const calTab = payload.calendarTab || DEFAULT_CALENDAR_TAB;
  const sh = ss.getSheetByName(reportTab);
  if (!sh) return jsonOut({ ok: false, error: 'Tab "' + reportTab + '" not found in ' + ss.getName() });

  const errors = [];
  let written = 0;
  events.forEach(ev => {
    const isNon = ev.category === 'Non-Content' || !ev.scriptId;
    if (!isNon && !idExistsInCalendar(ss, calTab, ev.scriptId)) {
      errors.push('ID ' + ev.scriptId + ' not found in "' + calTab + '" of ' + ss.getName());
      return;
    }
    const r = findNextEmptyJaRow(sh);
    const workType =
      ev.type === 'shoot' || ev.type === 'event' ? 'ရိုက်ကူးရေး (Content Shooting)' :
      ev.type === 'edit' || ev.type === 'revision' ? 'တည်းဖြတ်ခြင်း (Editing)' :
      ev.type === 'meeting' ? 'Meeting' : 'အခြား';
    const tpl = isNon ? null : findLastTemplateRow(sh, workType);
    const jaStatus = 'လုပ်ပြီး';
    const defaultResult =
      ev.type === 'shoot' ? (tpl ? String(tpl[9] || 'Finished Shooting along with Content Writer') : 'Finished Shooting along with Content Writer') :
      ev.type === 'edit' ? (tpl ? String(tpl[9] || 'Finished Editing') : 'Finished Editing') :
      (ev.notes || ev.title || '');
    const hrs = Number(ev.durationMin) > 0 ? Math.round((Number(ev.durationMin) / 60) * 100) / 100 : 1;
    const dObj = parseIsoDate(ev.date);

    // Write A:N ONLY — keeps O:P AUTO formulas untouched!
    sh.getRange(r, 1, 1, 14).setValues([[
      dObj,
      isNon ? 'Non-content Work' : ev.scriptId,
      isNon ? 'Non-content' : 'TikTok',
      workType,
      isNon ? (ev.title || '') : (tpl ? String(tpl[4] || '') : 'Assist Editor — shooting support, phone screen recording, swipe sync & Cake B-roll.'),
      'Team Assigned',
      dObj,
      'Normal',
      jaStatus,
      defaultResult,
      hrs,
      ev.link || '',
      '',
      ''
    ]]);
    written++;
  });

  if (errors.length > 0 && written === 0) {
    return jsonOut({ ok: false, error: errors.join(' | '), written: 0 });
  }
  return jsonOut({ ok: errors.length === 0, written: written, warnings: errors });
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}`;

  /* ==================== DATE & FORMAT HELPERS ==================== */
  function toDateKey(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function toMonthKey(dateKey) {
    return (dateKey || todayKey()).slice(0, 7);
  }

  function parseDateKey(key) {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  function addDays(key, delta) {
    const dt = parseDateKey(key);
    dt.setDate(dt.getDate() + delta);
    return toDateKey(dt);
  }

  function diffDays(aKey, bKey) {
    const a = parseDateKey(aKey);
    const b = parseDateKey(bKey);
    return Math.round((Date.UTC(a.getFullYear(), a.getMonth(), a.getDate()) - Date.UTC(b.getFullYear(), b.getMonth(), b.getDate())) / 86400000);
  }

  function getMondayOfWeek(key) {
    const dt = parseDateKey(key);
    const day = dt.getDay();
    dt.setDate(dt.getDate() + (day === 0 ? -6 : 1 - day));
    return toDateKey(dt);
  }

  function todayKey() {
    return toDateKey(new Date());
  }

  function currentTimeHHMM() {
    const n = new Date();
    return `${String(n.getHours()).padStart(2, '0')}:${String(n.getMinutes()).padStart(2, '0')}`;
  }

  function formatDisplayTime(hhmm) {
    if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return '';
    const [h, m] = hhmm.split(':').map(Number);
    return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
  }

  function formatDuration(minutes) {
    const min = Math.max(0, Math.round(Number(minutes) || 0));
    if (min === 0) return '0m';
    const h = Math.floor(min / 60);
    const m = min % 60;
    if (h === 0) return `${m}m`;
    if (m === 0) return `${h}h`;
    return `${h}h ${m}m`;
  }

  function formatClock(ms) {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function formatLongDate(key) {
    const dt = parseDateKey(key);
    const opts = { weekday: 'long', month: 'long', day: 'numeric' };
    if (dt.getFullYear() !== new Date().getFullYear()) opts.year = 'numeric';
    return dt.toLocaleDateString('en-US', opts);
  }

  function formatShortDate(key) {
    if (!key || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return '';
    return parseDateKey(key).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }

  function formatMonthLabel(monthKey) {
    if (!monthKey || !/^\d{4}-\d{2}$/.test(monthKey)) return monthKey || 'All';
    const [y, m] = monthKey.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  }

  function formatWeekdayShort(key) {
    return parseDateKey(key).toLocaleDateString('en-US', { weekday: 'short' });
  }

  function formatMonthShort(key) {
    return parseDateKey(key).toLocaleDateString('en-US', { month: 'short' });
  }

  function getRelativeLabel(key) {
    const delta = diffDays(key, todayKey());
    if (delta === 0) return { text: 'Today', kind: 'today' };
    if (delta === -1) return { text: 'Yesterday', kind: 'past' };
    if (delta === 1) return { text: 'Tomorrow', kind: 'future' };
    if (delta < 0) return { text: `${Math.abs(delta)} days ago`, kind: 'past' };
    return { text: `In ${delta} days`, kind: 'future' };
  }

  function generateId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return `id_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeUrl(raw) {
    const s = String(raw || '').trim();
    if (!s) return null;
    try {
      const u = new URL(s);
      if (u.protocol === 'http:' || u.protocol === 'https:') return u.href;
    } catch {}
    return null;
  }

  function csvCell(val) {
    const s = String(val ?? '');
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  /* ==================== SAMPLE DATA BUILDER ==================== */
  function createSampleData() {
    const seed = typeof window !== 'undefined' ? window.DAYLOG_SEED_DEC_2026 : null;
    if (seed && Array.isArray(seed.scripts) && seed.scripts.length > 0) {
      const now = Date.now();
      return {
        brand: seed.brand || 'Daylog Studio',
        calendarUrl: seed.calendarUrl || '',
        calendarTab: seed.calendarTab || 'TikTok Calendar',
        reportUrl: seed.reportUrl || seed.calendarUrl || '',
        reportTab: seed.reportTab || 'Editor Report',
        senders: Array.isArray(seed.senders) && seed.senders.length ? [...seed.senders] : [...DEFAULT_SENDERS],
        month: seed.month || '2026-12',
        isSample: false,
        scripts: seed.scripts.map((s, idx) => ({
          id: generateId(),
          ...s,
          previousCodes: Array.isArray(s.previousCodes) ? [...s.previousCodes] : [],
          platforms: ['TikTok'],
          createdAt: now - (idx + 1) * 1000,
          updatedAt: now - (idx + 1) * 1000
        })),
        entries: [],
        notes: {}
      };
    }
    const today = todayKey();
    const month = toMonthKey(today);
    return { brand: 'Daylog Studio', calendarUrl: '', calendarTab: 'TikTok Calendar', senders: [...DEFAULT_SENDERS], scripts: [], entries: [], notes: {}, month, isSample: false };
  }

  function buildDriveDbScript(secret = '') {
    const safeKey = String(secret || 'CHANGE_ME_SECRET').replace(/['\\]/g, '');
    return `// Daylog Studio — Private Google Drive Cloud Database + Report Sheet Writer
// 1. Go to https://script.google.com -> New project (or open Daylog Studio DB) -> paste -> Save
// 2. Deploy -> New deployment (or Manage deployments -> Edit -> New version) -> Web app
//    (Execute as: Me, Who has access: Anyone)
// 3. Copy the /exec URL and paste into Daylog Studio -> Settings -> Google Drive Cloud Database

const DB_FOLDER = 'Daylog Studio';
const DB_FILE   = 'daylog-studio-db.json';
const DB_SECRET = '${safeKey}';
const DEFAULT_CALENDAR_TAB = 'TikTok Calendar';
const DEFAULT_REPORT_TAB   = 'JA — Junior Editor';

function checkAuth(token) {
  return !DB_SECRET || DB_SECRET === 'CHANGE_ME_SECRET' || String(token || '') === DB_SECRET;
}

function getOrCreateDbFile(createIfMissing) {
  const folders = DriveApp.getFoldersByName(DB_FOLDER);
  let folder = folders.hasNext() ? folders.next() : null;
  if (!folder) {
    if (!createIfMissing) return null;
    folder = DriveApp.createFolder(DB_FOLDER);
  }
  const files = folder.getFilesByName(DB_FILE);
  if (files.hasNext()) return files.next();
  if (!createIfMissing) return null;
  return folder.createFile(DB_FILE, '{}', MimeType.PLAIN_TEXT);
}

function parseIsoDate(s) {
  const m = String(s || '').match(/^(\\d{4})-(\\d{2})-(\\d{2})$/);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : s;
}

function findNextEmptyJaRow(sh) {
  const last = Math.max(sh.getLastRow(), 5);
  const vals = sh.getRange(5, 2, Math.max(1, last - 4), 13).getValues();
  for (let i = 0; i < vals.length; i++) {
    if (vals[i].every(c => String(c || '').trim() === '')) return 5 + i;
  }
  return Math.max(5, last + 1);
}

function findLastTemplateRow(sh, targetWorkType) {
  const last = sh.getLastRow();
  if (last < 5) return null;
  const vals = sh.getRange(5, 1, last - 4, 14).getValues();
  for (let i = vals.length - 1; i >= 0; i--) {
    if (String(vals[i][1] || '').trim() && String(vals[i][3] || '').trim() === targetWorkType) {
      return vals[i];
    }
  }
  return null;
}

function idExistsInCalendar(ss, calTab, code) {
  const cal = ss.getSheetByName(calTab);
  if (!cal) return true;
  const vals = cal.getDataRange().getValues();
  if (vals.length < 2) return false;
  const idCol = vals[0].findIndex(h => String(h).toLowerCase().includes('id'));
  if (idCol < 0) return true;
  const target = String(code).trim().toUpperCase();
  return vals.slice(1).some(r => String(r[idCol] || '').trim().toUpperCase() === target);
}

function writeReportEvents(body) {
  const spreadsheetId = String(body.spreadsheetId || '').trim();
  if (!spreadsheetId) return { ok: false, error: 'Missing spreadsheetId for target month', written: 0 };
  const ss = SpreadsheetApp.openById(spreadsheetId);
  const reportTab = body.reportTab || DEFAULT_REPORT_TAB;
  const calTab = body.calendarTab || DEFAULT_CALENDAR_TAB;
  const sh = ss.getSheetByName(reportTab);
  if (!sh) return { ok: false, error: 'Tab "' + reportTab + '" not found in ' + ss.getName(), written: 0 };
  const events = Array.isArray(body.events) ? body.events : [];
  const errors = [];
  let written = 0;

  events.forEach(ev => {
    const isNon = ev.category === 'Non-Content' || !ev.scriptId;
    if (!isNon && !idExistsInCalendar(ss, calTab, ev.scriptId)) {
      errors.push('ID ' + ev.scriptId + ' not found in "' + calTab + '" of ' + ss.getName());
      return;
    }
    const r = findNextEmptyJaRow(sh);
    const workType =
      ev.type === 'shoot' || ev.type === 'event' ? 'ရိုက်ကူးရေး (Content Shooting)' :
      ev.type === 'edit' || ev.type === 'revision' ? 'တည်းဖြတ်ခြင်း (Editing)' :
      ev.type === 'meeting' ? 'Meeting' : 'အခြား';
    const tpl = isNon ? null : findLastTemplateRow(sh, workType);
    const defaultResult =
      ev.type === 'shoot' ? (tpl ? String(tpl[9] || 'Finished Shooting along with Content Writer') : 'Finished Shooting along with Content Writer') :
      ev.type === 'edit' ? (tpl ? String(tpl[9] || 'Finished Editing') : 'Finished Editing') :
      (ev.notes || ev.title || '');
    const hrs = Number(ev.durationMin) > 0 ? Math.round((Number(ev.durationMin) / 60) * 100) / 100 : 1;
    const dObj = parseIsoDate(ev.date);

    // Write A:N ONLY — keeps O:P AUTO formulas untouched!
    sh.getRange(r, 1, 1, 14).setValues([[
      dObj,
      isNon ? 'Non-content Work' : ev.scriptId,
      isNon ? 'Non-content' : 'TikTok',
      workType,
      isNon ? (ev.title || '') : (tpl ? String(tpl[4] || '') : 'Assist Editor — shooting support, phone screen recording, swipe sync & Cake B-roll.'),
      'Team Assigned',
      dObj,
      'Normal',
      'လုပ်ပြီး',
      defaultResult,
      hrs,
      ev.link || '',
      '',
      ''
    ]]);
    written++;
  });

  if (errors.length > 0 && written === 0) {
    return { ok: false, error: errors.join(' | '), written: 0 };
  }
  return { ok: errors.length === 0, written: written, warnings: errors };
}

function doGet(e) {
  const token = (e && e.parameter && e.parameter.token) ? String(e.parameter.token) : '';
  if (!checkAuth(token)) return jsonOut({ ok: false, error: 'Invalid sync key' });
  const file = getOrCreateDbFile(false);
  if (!file) return jsonOut({ ok: true, found: false, state: null, updatedAt: 0 });
  const text = file.getBlob().getDataAsString() || '{}';
  let parsed = null;
  try { parsed = JSON.parse(text); } catch (err) { return jsonOut({ ok: false, error: 'Corrupt DB file in Drive' }); }
  const hasState = parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0;
  return jsonOut({
    ok: true,
    found: hasState,
    updatedAt: hasState ? (Number(parsed.updatedAt) || file.getLastUpdated().getTime()) : 0,
    state: hasState ? parsed : null
  });
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (!checkAuth(body.token)) return jsonOut({ ok: false, error: 'Invalid sync key' });
    if (body.action === 'writeReport') {
      return jsonOut(writeReportEvents(body));
    }
    if (!body.state || typeof body.state !== 'object') return jsonOut({ ok: false, error: 'Missing state payload' });
    const updatedAt = Number(body.updatedAt) || Date.now();
    const toSave = Object.assign({}, body.state, { updatedAt: updatedAt });
    const json = JSON.stringify(toSave);
    const file = getOrCreateDbFile(true);
    file.setContent(json);
    return jsonOut({ ok: true, updatedAt: updatedAt, bytes: json.length });
  } finally {
    lock.releaseLock();
  }
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}`;
  }

  function generateSyncToken() {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const arr = new Uint8Array(16);
      crypto.getRandomValues(arr);
      return 'dl_' + Array.from(arr, b => b.toString(16).padStart(2, '0')).join('');
    }
    return 'dl_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
  }

  /* ==================== STATE ==================== */
  function createDefaultState(withSample = true) {
    const sample = withSample ? createSampleData() : { brand: 'Daylog Studio', calendarUrl: '', calendarTab: 'TikTok Calendar', senders: [...DEFAULT_SENDERS], scripts: [], entries: [], notes: {}, isSample: false };
    return {
      version: 2,
      updatedAt: 0,
      settings: {
        theme: 'dark',
        dailyGoal: 3,
        readerFontSize: 18,
        profileName: 'Junior Editor',
        browserSignedIn: false,
        deviceBannerDismissed: false,
        senders: sample.senders || [...DEFAULT_SENDERS],
        isSample: Boolean(sample.isSample)
      },
      sheets: {
        webhookUrl: '',
        calendarUrl: sample.calendarUrl || '',
        reportUrl: sample.reportUrl || sample.calendarUrl || '',
        reportTab: 'JA — Junior Editor',
        monthlyCalendars: {
          [sample.month || toMonthKey(todayKey())]: {
            tabName: sample.calendarTab || 'TikTok Calendar',
            sheetUrl: sample.calendarUrl || ''
          }
        },
        publishedCsvUrl: '',
        autoWrite: true,
        updateCalendar: true,
        lastSyncAt: null,
        lastSyncError: ''
      },
      scripts: sample.scripts,
      entries: sample.entries,
      driveFiles: [],
      notes: sample.notes,
      syncQueue: [],
      cloudDb: {
        url: '',
        token: '',
        autoSync: true,
        lastPushAt: null,
        lastPullAt: null,
        lastError: ''
      },
      timer: {
        running: false,
        paused: false,
        task: '',
        scriptCode: '',
        workType: 'edit',
        startedAt: null,
        elapsedMs: 0
      }
    };
  }

  function normalizeState(raw) {
    const base = createDefaultState(false);
    if (!raw || typeof raw !== 'object') return base;
    base.updatedAt = Number(raw.updatedAt) || 0;

    if (raw.settings && typeof raw.settings === 'object') {
      base.settings.theme = raw.settings.theme === 'light' ? 'light' : 'dark';
      const g = Number(raw.settings.dailyGoal);
      base.settings.dailyGoal = Number.isFinite(g) && g >= 1 && g <= 50 ? Math.round(g) : 3;
      const fs = Number(raw.settings.readerFontSize);
      base.settings.readerFontSize = Number.isFinite(fs) && fs >= 13 && fs <= 34 ? Math.round(fs) : 19;
      base.settings.profileName = typeof raw.settings.profileName === 'string' && raw.settings.profileName.trim() ? raw.settings.profileName.trim() : 'Junior Editor';
      base.settings.browserSignedIn = Boolean(raw.settings.browserSignedIn);
      base.settings.deviceBannerDismissed = Boolean(raw.settings.deviceBannerDismissed);
      if (raw.settings.lastUi && typeof raw.settings.lastUi === 'object') {
        base.settings.lastUi = {
          view: raw.settings.lastUi.view,
          contentMonth: raw.settings.lastUi.contentMonth,
          contentScope: raw.settings.lastUi.contentScope,
          contentLayout: raw.settings.lastUi.contentLayout
        };
      }
      if (Array.isArray(raw.settings.senders) && raw.settings.senders.length > 0) {
        base.settings.senders = raw.settings.senders.map(s => String(s).trim()).filter(Boolean);
      }
      base.settings.isSample = Boolean(raw.settings.isSample);
    }

    if (raw.sheets && typeof raw.sheets === 'object') {
      base.sheets.webhookUrl = typeof raw.sheets.webhookUrl === 'string' ? raw.sheets.webhookUrl.trim() : '';
      base.sheets.calendarUrl = typeof raw.sheets.calendarUrl === 'string' ? sanitizeGoogleUrl(raw.sheets.calendarUrl) : '';
      base.sheets.reportUrl = typeof raw.sheets.reportUrl === 'string' ? sanitizeGoogleUrl(raw.sheets.reportUrl) : '';
      const rawTab = typeof raw.sheets.reportTab === 'string' ? raw.sheets.reportTab.trim() : '';
      base.sheets.reportTab = (!rawTab || rawTab === 'Editor Report' || rawTab === 'Work Report') ? 'JA — Junior Editor' : rawTab;
      base.sheets.publishedCsvUrl = typeof raw.sheets.publishedCsvUrl === 'string' ? sanitizeGoogleUrl(raw.sheets.publishedCsvUrl) : '';
      if (raw.sheets.monthlyCalendars && typeof raw.sheets.monthlyCalendars === 'object') {
        base.sheets.monthlyCalendars = {};
        Object.entries(raw.sheets.monthlyCalendars).forEach(([mk, cfg]) => {
          if (/^\d{4}-\d{2}$/.test(mk) && cfg && typeof cfg === 'object') {
            base.sheets.monthlyCalendars[mk] = {
              tabName: typeof cfg.tabName === 'string' ? cfg.tabName.trim() : '',
              sheetUrl: typeof cfg.sheetUrl === 'string' ? sanitizeGoogleUrl(cfg.sheetUrl) : '',
              webhookUrl: typeof cfg.webhookUrl === 'string' ? cfg.webhookUrl.trim() : ''
            };
          }
        });
      }
      if (Object.keys(base.sheets.monthlyCalendars).length === 0) {
        base.sheets.monthlyCalendars[toMonthKey(todayKey())] = { tabName: 'Content Calendar', sheetUrl: base.sheets.calendarUrl || '' };
      }
      base.sheets.autoWrite = raw.sheets.autoWrite !== false;
      base.sheets.updateCalendar = raw.sheets.updateCalendar !== false;
      base.sheets.lastSyncAt = raw.sheets.lastSyncAt || null;
      base.sheets.lastSyncError = typeof raw.sheets.lastSyncError === 'string' ? raw.sheets.lastSyncError : '';
    }

    if (Array.isArray(raw.scripts)) {
      base.scripts = raw.scripts.filter(s => s && s.code).map(s => {
        const st = s.status === 'delivered' ? 'published' : s.status;
        return {
          id: s.id || generateId(),
          code: String(s.code).trim().toUpperCase(),
          previousCodes: Array.isArray(s.previousCodes) ? Array.from(new Set(s.previousCodes.map(c => String(c).trim().toUpperCase()).filter(Boolean))) : [],
          month: /^\d{4}-\d{2}$/.test(s.month) ? s.month : toMonthKey(s.postDate || s.receivedDate || todayKey()),
          title: String(s.title || s.code).trim(),
          sender: String(s.sender || base.settings.senders[0] || 'DME').trim(),
          platform: String(s.platform || 'TikTok').trim(),
          platforms: Array.isArray(s.platforms) && s.platforms.length ? s.platforms : [String(s.platform || 'TikTok').trim()],
          pillar: typeof s.pillar === 'string' ? s.pillar : '',
          audience: typeof s.audience === 'string' ? s.audience : '',
          series: typeof s.series === 'string' ? s.series : '',
          productFocus: typeof s.productFocus === 'string' ? s.productFocus : '',
          campaign: typeof s.campaign === 'string' ? s.campaign : '',
          cta: typeof s.cta === 'string' ? s.cta : '',
          status: STATUS_META[st] ? st : 'idea',
          sheetStatus: typeof s.sheetStatus === 'string' ? s.sheetStatus : '',
          postDate: /^\d{4}-\d{2}-\d{2}$/.test(s.postDate) ? s.postDate : '',
          postingTime: typeof s.postingTime === 'string' ? s.postingTime : '',
          receivedDate: /^\d{4}-\d{2}-\d{2}$/.test(s.receivedDate) ? s.receivedDate : '',
          shootDate: /^\d{4}-\d{2}-\d{2}$/.test(s.shootDate) ? s.shootDate : '',
          shootTime: /^\d{2}:\d{2}$/.test(s.shootTime) ? s.shootTime : '',
          editDate: /^\d{4}-\d{2}-\d{2}$/.test(s.editDate) ? s.editDate : '',
          editTime: /^\d{2}:\d{2}$/.test(s.editTime) ? s.editTime : '',
          deliveredDate: /^\d{4}-\d{2}-\d{2}$/.test(s.deliveredDate) ? s.deliveredDate : '',
          durationMin: Math.max(0, Math.round(Number(s.durationMin) || 0)),
          mine: Boolean(s.mine || s.shootDate || s.editDate),
          scriptLink: typeof s.scriptLink === 'string' ? s.scriptLink : '',
          scriptDocId: typeof s.scriptDocId === 'string' ? s.scriptDocId : '',
          finalVideoLink: typeof s.finalVideoLink === 'string' ? s.finalVideoLink : '',
          publishedUrl: typeof s.publishedUrl === 'string' ? s.publishedUrl : '',
          caption: typeof s.caption === 'string' ? s.caption : '',
          hashtags: typeof s.hashtags === 'string' ? s.hashtags : '',
          script: typeof s.script === 'string' ? s.script : '',
          notes: typeof s.notes === 'string' ? s.notes : '',
          link: typeof s.link === 'string' ? s.link : '',
          createdAt: Number(s.createdAt) || Date.now(),
          updatedAt: Number(s.updatedAt) || Date.now()
        };
      });
    }

    if (Array.isArray(raw.entries)) {
      base.entries = raw.entries.filter(e => e && e.title && /^\d{4}-\d{2}-\d{2}$/.test(e.date)).map(e => ({
        id: e.id || generateId(),
        date: e.date,
        time: /^\d{2}:\d{2}$/.test(e.time) ? e.time : '',
        title: String(e.title).trim(),
        type: WORK_TYPE_META[e.type] ? e.type : 'general',
        scriptId: typeof e.scriptId === 'string' ? e.scriptId.trim().toUpperCase() : '',
        status: e.status === 'in_progress' ? 'in_progress' : 'done',
        durationMin: Math.max(0, Math.min(1440, Math.round(Number(e.durationMin) || 0))),
        notes: typeof e.notes === 'string' ? e.notes : '',
        link: typeof e.link === 'string' ? e.link : '',
        createdAt: Number(e.createdAt) || Date.now(),
        updatedAt: Number(e.updatedAt) || Date.now()
      }));
    }

    if (Array.isArray(raw.driveFiles)) {
      base.driveFiles = raw.driveFiles
        .filter(f => f && typeof f.url === 'string' && f.url.trim())
        .map(f => ({
          id: f.id || generateId(),
          scriptCode: typeof f.scriptCode === 'string' ? f.scriptCode.trim().toUpperCase() : '',
          label: String(f.label || '').trim() || extractDriveLabel(f.url, f.tag),
          url: String(f.url).trim(),
          tag: normalizeDriveTag(f.tag),
          note: typeof f.note === 'string' ? f.note.trim() : '',
          createdAt: Number(f.createdAt) || Date.now(),
          updatedAt: Number(f.updatedAt) || Date.now()
        }));
    }

    if (raw.notes && typeof raw.notes === 'object') {
      Object.entries(raw.notes).forEach(([k, v]) => {
        if (/^\d{4}-\d{2}-\d{2}$/.test(k) && v && typeof v === 'object') {
          base.notes[k] = {
            highlight: typeof v.highlight === 'string' ? v.highlight : '',
            blockers: typeof v.blockers === 'string' ? v.blockers : '',
            next: typeof v.next === 'string' ? v.next : ''
          };
        }
      });
    }

    if (Array.isArray(raw.syncQueue)) {
      base.syncQueue = raw.syncQueue.slice(-200);
    }

    if (raw.cloudDb && typeof raw.cloudDb === 'object') {
      base.cloudDb = {
        url: typeof raw.cloudDb.url === 'string' ? raw.cloudDb.url.trim() : '',
        token: typeof raw.cloudDb.token === 'string' ? raw.cloudDb.token.trim() : '',
        autoSync: raw.cloudDb.autoSync !== false,
        lastPushAt: raw.cloudDb.lastPushAt || null,
        lastPullAt: raw.cloudDb.lastPullAt || null,
        lastError: typeof raw.cloudDb.lastError === 'string' ? raw.cloudDb.lastError : ''
      };
    }

    if (raw.timer && typeof raw.timer === 'object') {
      base.timer = {
        running: Boolean(raw.timer.running),
        paused: Boolean(raw.timer.paused),
        task: typeof raw.timer.task === 'string' ? raw.timer.task : '',
        scriptCode: typeof raw.timer.scriptCode === 'string' ? raw.timer.scriptCode : '',
        workType: WORK_TYPE_META[raw.timer.workType] ? raw.timer.workType : 'edit',
        startedAt: typeof raw.timer.startedAt === 'number' ? raw.timer.startedAt : null,
        elapsedMs: Math.max(0, Number(raw.timer.elapsedMs) || 0)
      };
      if (base.timer.running && !base.timer.startedAt) base.timer.startedAt = Date.now();
    }

    return base;
  }

  function mergeMonthSeed(targetState, seed) {
    if (!seed || !Array.isArray(seed.scripts) || seed.scripts.length === 0) return 0;
    const month = seed.month || '2027-01';
    if (!targetState.sheets.monthlyCalendars) targetState.sheets.monthlyCalendars = {};
    if (!targetState.sheets.monthlyCalendars[month] || !targetState.sheets.monthlyCalendars[month].sheetUrl) {
      targetState.sheets.monthlyCalendars[month] = {
        tabName: seed.calendarTab || 'TikTok Calendar',
        sheetUrl: seed.calendarUrl || ''
      };
    }
    if (Array.isArray(seed.senders)) {
      seed.senders.forEach(sn => { if (sn && !targetState.settings.senders.includes(sn)) targetState.settings.senders.push(sn); });
    }
    const existingByCode = new Map(targetState.scripts.map(s => [s.code.toUpperCase(), s]));
    const now = Date.now();
    let changed = 0;
    seed.scripts.forEach((s, idx) => {
      const code = String(s.code || '').trim().toUpperCase();
      if (!code) return;
      const ex = existingByCode.get(code);
      if (ex) {
        if (!ex.scriptLink && s.scriptLink) { ex.scriptLink = s.scriptLink; ex.scriptDocId = s.scriptDocId || ''; ex.link = ex.link || s.scriptLink; changed++; }
        if (!ex.script && s.script) { ex.script = s.script; changed++; }
        if (!ex.postDate && s.postDate && ex.month !== month && !ex.mine) { ex.month = month; ex.postDate = s.postDate; changed++; }
        if (s.previousCodes && s.previousCodes.length) {
          ex.previousCodes = Array.from(new Set([...(ex.previousCodes || []), ...s.previousCodes]));
        }
        return;
      }
      const created = {
        id: generateId(),
        ...s,
        code,
        month,
        mine: false,
        previousCodes: Array.isArray(s.previousCodes) ? [...s.previousCodes] : [],
        platforms: ['TikTok'],
        createdAt: now - (idx + 1) * 1000,
        updatedAt: now - (idx + 1) * 1000
      };
      targetState.scripts.push(created);
      existingByCode.set(code, created);
      changed++;
    });
    return changed;
  }

  function sanitizeGoogleUrl(url) {
    return String(url || '').trim().replace(/^https:\/\/docs\.google\.gom\b/i, 'https://docs.google.com');
  }

  const IDB_NAME = 'daylog_studio_idb';
  const IDB_STORE = 'kv';
  let idbPromise = null;
  let storageBlocked = false;

  function openIdb() {
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    if (idbPromise) return idbPromise;
    idbPromise = new Promise(resolve => {
      try {
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    return idbPromise;
  }

  function idbSaveState(snapshot) {
    openIdb().then(db => {
      if (!db) return;
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(snapshot, STORAGE_KEY);
      } catch {}
    });
  }

  function idbClearState() {
    openIdb().then(db => {
      if (!db) return;
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).delete(STORAGE_KEY);
      } catch {}
    });
  }

  function idbLoadState() {
    return openIdb().then(db => new Promise(resolve => {
      if (!db) { resolve(null); return; }
      try {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(STORAGE_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    }));
  }

  function requestPersistentStorage() {
    try {
      if (navigator.storage && typeof navigator.storage.persist === 'function') {
        navigator.storage.persist().catch(() => {});
      }
    } catch {}
  }

  function saveUiPrefs() {
    try {
      localStorage.setItem(UI_STORAGE_KEY, JSON.stringify({
        view: ui.view,
        contentMonth: ui.contentMonth,
        contentScope: ui.contentScope,
        contentLayout: ui.contentLayout
      }));
    } catch {}
  }

  function loadUiPrefs() {
    try {
      const raw = JSON.parse(localStorage.getItem(UI_STORAGE_KEY) || 'null');
      if (raw && typeof raw === 'object') return raw;
    } catch {}
    return (state.settings && state.settings.lastUi) || {};
  }

  function syncUiIntoState() {
    if (!state || !state.settings) return;
    state.settings.lastUi = {
      view: ui.view,
      contentMonth: ui.contentMonth,
      contentScope: ui.contentScope,
      contentLayout: ui.contentLayout
    };
    saveUiPrefs();
  }

  function loadState() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (!saved) {
        const fresh = createDefaultState(true);
        mergeMonthSeed(fresh, window.DAYLOG_SEED_JAN_2027);
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh)); } catch { storageBlocked = true; }
        return fresh;
      }
      const norm = normalizeState(JSON.parse(saved));
      // Non-destructively link January 2027 calendar if not linked with its real Sheet URL yet
      if (window.DAYLOG_SEED_JAN_2027 && (!norm.sheets.monthlyCalendars['2027-01'] || !norm.sheets.monthlyCalendars['2027-01'].sheetUrl)) {
        mergeMonthSeed(norm, window.DAYLOG_SEED_JAN_2027);
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(norm)); } catch { storageBlocked = true; }
      }
      return norm;
    } catch (err) {
      console.warn('Daylog localStorage load warning:', err);
      storageBlocked = true;
      const fresh = createDefaultState(true);
      mergeMonthSeed(fresh, window.DAYLOG_SEED_JAN_2027);
      return fresh;
    }
  }

  let drivePushTimer = null;
  let driveBusy = false;
  let drivePushPending = false;
  let suppressDrivePush = false;
  let openedFromSetupLink = false;
  let lastDrivePullCheckMs = 0;

  function saveState(skipCloud = false, immediateCloud = false) {
    syncUiIntoState();
    if (!skipCloud) state.updatedAt = Date.now();
    const snapshot = state;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
      storageBlocked = false;
    } catch (err) {
      storageBlocked = true;
      console.warn('Daylog localStorage save warning:', err);
      showToast('⚠ Browser storage blocked or full — backing up locally & export a JSON backup soon.');
    }
    idbSaveState(snapshot);
    if (!skipCloud && !suppressDrivePush && state.cloudDb && state.cloudDb.url && state.cloudDb.autoSync) {
      if (immediateCloud) {
        clearTimeout(drivePushTimer);
        drivePushTimer = null;
        pushToDriveDb(true);
      } else {
        scheduleDriveDbPush();
      }
    }
  }

  function saveStateNow() {
    saveState(false, true);
  }

  function scheduleDriveDbPush() {
    clearTimeout(drivePushTimer);
    drivePushTimer = setTimeout(() => {
      drivePushTimer = null;
      pushToDriveDb(true);
    }, 900);
  }

  async function pushToDriveDb(silent = false, keepalive = false) {
    const db = state.cloudDb || {};
    if (!db.url) {
      if (!silent) showToast('Paste your Drive DB Web App URL first.');
      return;
    }
    if (driveBusy) {
      drivePushPending = true;
      return;
    }
    const hasMeaningfulData = state.scripts.length > 0 || state.entries.length > 0 || state.driveFiles.length > 0;
    if (silent && !hasMeaningfulData) return;

    driveBusy = true;
    drivePushPending = false;
    renderCloudDbStatus('syncing');
    try {
      const cleanState = {
        ...state,
        cloudDb: { ...db, lastError: '' }
      };
      const res = await fetch(db.url, {
        method: 'POST',
        keepalive: Boolean(keepalive),
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          token: db.token || '',
          updatedAt: state.updatedAt || Date.now(),
          state: cleanState
        })
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.ok === false) throw new Error(data.error || 'Drive save failed');
      state.cloudDb.lastPushAt = new Date().toISOString();
      state.cloudDb.lastError = '';
      if (data.updatedAt) state.updatedAt = Number(data.updatedAt);
      saveState(true);
      if (!silent) showToast('☁ Saved database to Google Drive ✓');
    } catch (err) {
      state.cloudDb.lastError = String(err.message || err);
      saveState(true);
      if (!silent) showToast(`⚠ Drive DB save error: ${state.cloudDb.lastError}`);
    } finally {
      driveBusy = false;
      renderCloudDbStatus();
      if (drivePushPending) {
        drivePushPending = false;
        pushToDriveDb(true);
      }
    }
  }

  async function pullFromDriveDb(silent = false, forceReplace = false) {
    const db = state.cloudDb || {};
    if (!db.url) {
      if (!silent) showToast('Paste your Drive DB Web App URL first.');
      return;
    }
    if (driveBusy) return;
    driveBusy = true;
    renderCloudDbStatus('syncing');
    try {
      const sep = db.url.includes('?') ? '&' : '?';
      const res = await fetch(`${db.url}${sep}token=${encodeURIComponent(db.token || '')}`, { method: 'GET' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.ok === false) throw new Error(data.error || 'Drive read failed');
      if (!data.found || !data.state) {
        state.cloudDb.lastPullAt = new Date().toISOString();
        state.cloudDb.lastError = '';
        saveState(true);
        if (!silent) showToast('Drive DB is empty — click "↑ Save to Drive Now" to upload your data.');
        return;
      }
      const remoteTs = Number(data.updatedAt) || Number(data.state.updatedAt) || 0;
      const localEmpty = state.scripts.length === 0 && state.entries.length === 0 && state.driveFiles.length === 0;
      if (forceReplace || localEmpty || remoteTs > (state.updatedAt || 0)) {
        const keepDb = { ...state.cloudDb, lastPullAt: new Date().toISOString(), lastError: '' };
        suppressDrivePush = true;
        try {
          state = normalizeState(data.state);
          state.cloudDb = keepDb;
          if (remoteTs) state.updatedAt = remoteTs;
          saveState(true);
          applyTheme();
          updateSyncUI();
          populateDynamicSelects();
          switchView(ui.view, false);
        } finally {
          suppressDrivePush = false;
        }
        showToast('☁ Synced latest database from Google Drive ✓');
      } else {
        state.cloudDb.lastPullAt = new Date().toISOString();
        state.cloudDb.lastError = '';
        saveState(true);
        if (!silent) showToast('Already up to date with Google Drive ✓');
      }
    } catch (err) {
      state.cloudDb.lastError = String(err.message || err);
      saveState(true);
      if (!silent) showToast(`⚠ Drive DB load error: ${state.cloudDb.lastError}`);
    } finally {
      driveBusy = false;
      lastDrivePullCheckMs = Date.now();
      renderCloudDbStatus();
      if (drivePushPending) {
        drivePushPending = false;
        pushToDriveDb(true);
      }
    }
  }

  function renderCloudDbStatus(forcedState = '') {
    const badge = $('cloudDbBadge');
    const banner = $('cloudDbBanner');
    const title = $('cloudDbStatusTitle');
    const sub = $('cloudDbStatusSub');
    if (!badge || !banner || !title || !sub) return;
    const db = state.cloudDb || {};

    if (forcedState === 'syncing' || driveBusy) {
      badge.textContent = 'Syncing…';
      banner.classList.remove('connected');
      title.textContent = 'Syncing with Google Drive…';
      sub.textContent = 'Reading or updating daylog-studio-db.json in your Drive.';
    } else if (!db.url) {
      badge.textContent = 'Not linked';
      banner.classList.remove('connected');
      title.textContent = 'Local only — connect Google Drive to sync everywhere';
      sub.textContent = 'Free, private to your Google Drive, protected by your secret sync key.';
    } else if (db.lastError) {
      badge.textContent = 'Error';
      banner.classList.remove('connected');
      title.textContent = `Drive DB issue: ${db.lastError}`;
      sub.textContent = 'Check your /exec URL, sync key, and that Web app access is set to "Anyone".';
    } else {
      badge.textContent = 'Connected ✓';
      banner.classList.add('connected');
      title.textContent = 'Connected to Google Drive Database';
      const last = db.lastPushAt || db.lastPullAt;
      sub.textContent = last
        ? `Last synced: ${new Date(last).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`
        : 'Ready — click "↑ Save to Drive Now" or "↓ Load from Drive Now".';
    }
  }

  let state = loadState();
  const savedUi = loadUiPrefs();

  const ui = {
    view: ['content', 'daily', 'files', 'insights', 'reports'].includes(savedUi.view) ? savedUi.view : 'content',
    selectedDate: todayKey(),
    contentMonth: savedUi.contentMonth === 'all' || /^\d{4}-\d{2}$/.test(savedUi.contentMonth || '') ? savedUi.contentMonth : toMonthKey(todayKey()),
    contentScope: savedUi.contentScope === 'all' || savedUi.contentScope === 'mine' ? savedUi.contentScope : 'mine',
    contentStatus: 'all',
    contentLayout: savedUi.contentLayout === 'cards' || savedUi.contentLayout === 'table'
      ? savedUi.contentLayout
      : ((typeof window !== 'undefined' && window.innerWidth <= 640) ? 'cards' : 'table'),
    captureStatus: 'done',
    selectedDurationChip: null,
    searchAllDays: false,
    fileTagFilter: 'all',
    fileLinkFilter: 'all',
    lastDeletedFile: null,
    insightsRange: '90',
    chartMetric: 'count',
    reportMode: 'daily',
    reportPreset: 'today',
    reportFormat: 'ja_tsv',
    readerScriptId: null,
    tpRunning: false,
    tpRaf: null,
    tpLastTs: 0,
    tpAccum: 0,
    parsedSheetRows: [],
    pendingImportData: null,
    lastDeletedEntry: null,
    toastTimer: null,
    noteSaveTimer: null,
    noteSyncTimer: null,
    timerInterval: null,
    isSyncing: false
  };

  const $ = id => document.getElementById(id);

  /* ==================== ANIMATION HELPERS ==================== */
  function positionNavIndicator() {
    const activeTab = document.querySelector('.nav-tab.active');
    const nav = $('navTabs');
    const indicator = $('navIndicator');
    if (!activeTab || !nav || !indicator) return;
    const pad = parseFloat(getComputedStyle(nav).paddingLeft) || 3;
    const navRect = nav.getBoundingClientRect();
    const tabRect = activeTab.getBoundingClientRect();
    const x = Math.round(tabRect.left - navRect.left - pad);
    indicator.style.width = `${Math.round(tabRect.width)}px`;
    indicator.style.transform = `translateX(${x}px)`;
  }

  function animatePop(el, newText) {
    if (!el) return;
    const changed = el.textContent !== String(newText);
    el.textContent = String(newText);
    if (changed) {
      el.classList.remove('num-pop');
      void el.offsetWidth;
      el.classList.add('num-pop');
    }
  }

  /* ==================== GOOGLE SHEETS AUTO-SYNC ==================== */
  function queueReportEvent(ev) {
    const type = ev.type || 'general';
    const isNon = isNonContentWork(type, ev.scriptId);
    const linked = ev.scriptId ? getScriptByCode(ev.scriptId) : null;
    const targetMonth = ev.targetMonth || (linked ? linked.month : (ui.contentMonth !== 'all' ? ui.contentMonth : toMonthKey(ev.date || todayKey())));
    const item = {
      id: generateId(),
      timestamp: new Date().toISOString(),
      date: ev.date || todayKey(),
      targetMonth,
      category: ev.category || (isNon ? 'Non-Content' : 'Content'),
      scriptId: ev.scriptId || '',
      previousScriptId: ev.previousScriptId || '',
      title: ev.title || '',
      type,
      status: ev.status || 'done',
      sender: ev.sender || '',
      durationMin: ev.durationMin || '',
      notes: ev.notes || '',
      link: ev.link || '',
      source: 'Daylog Studio',
      synced: false
    };
    state.syncQueue.push(item);
    if (state.syncQueue.length > 200) state.syncQueue = state.syncQueue.slice(-200);
    saveState();
    updateSyncUI();

    const targetUrl = state.sheets.monthlyCalendars[targetMonth]?.webhookUrl || state.sheets.webhookUrl || state.cloudDb?.url;
    if (targetUrl && state.sheets.autoWrite) {
      flushSyncQueue(true);
    }
  }

  async function flushSyncQueue(silent = false) {
    const pending = state.syncQueue.filter(x => !x.synced);
    if (pending.length === 0) {
      if (!silent) showToast('All report events are already synced!');
      return;
    }
    if (ui.isSyncing) return;

    // Group events by target month so Dec IDs route to Dec sheet & Jan IDs route to Jan sheet!
    const byMonth = new Map();
    pending.forEach(ev => {
      const mk = ev.targetMonth || toMonthKey(ev.date || todayKey());
      if (!byMonth.has(mk)) byMonth.set(mk, []);
      byMonth.get(mk).push(ev);
    });

    const fallbackDriveUrl = state.cloudDb?.url || '';
    const anyUrl = Array.from(byMonth.keys()).some(mk => state.sheets.monthlyCalendars[mk]?.webhookUrl || state.sheets.webhookUrl || fallbackDriveUrl);
    if (!anyUrl) {
      if (!silent) showToast('Error: Connect Google Drive Cloud DB (Settings) or add a Sheet Apps Script URL inside Sheets first.');
      return;
    }

    ui.isSyncing = true;
    updateSyncUI();
    let totalWritten = 0;
    const errMsgs = [];

    try {
      for (const [mk, group] of byMonth.entries()) {
        const cfg = state.sheets.monthlyCalendars[mk] || {};
        const url = cfg.webhookUrl || state.sheets.webhookUrl || fallbackDriveUrl;
        if (!url) {
          errMsgs.push(`No Web App URL configured for ${formatMonthLabel(mk)} (${group.length} kept in queue)`);
          continue;
        }
        const usingCloudDb = !cfg.webhookUrl && !state.sheets.webhookUrl && url === fallbackDriveUrl;
        const spreadsheetId = extractSpreadsheetId(cfg.sheetUrl || state.sheets.reportUrl || state.sheets.calendarUrl || '');
        try {
          const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({
              action: usingCloudDb ? 'writeReport' : undefined,
              token: usingCloudDb ? (state.cloudDb?.token || '') : undefined,
              spreadsheetId: spreadsheetId || undefined,
              updateCalendar: state.sheets.updateCalendar,
              calendarTab: cfg.tabName || 'TikTok Calendar',
              reportTab: state.sheets.reportTab || 'JA — Junior Editor',
              events: group
            })
          });
          if (!res.ok) throw new Error(`${formatMonthLabel(mk)} HTTP ${res.status}`);
          let data = { ok: true };
          try { data = await res.json(); } catch {}
          if (data.ok === false) throw new Error(`${formatMonthLabel(mk)}: ${data.error || 'Apps Script error'}`);
          if (Array.isArray(data.warnings) && data.warnings.length > 0) {
            errMsgs.push(...data.warnings);
          }
          const sentIds = new Set(group.map(p => p.id));
          state.syncQueue.forEach(item => { if (sentIds.has(item.id)) item.synced = true; });
          totalWritten += group.length;
        } catch (err) {
          errMsgs.push(String(err.message || err));
        }
      }

      if (errMsgs.length > 0) {
        state.sheets.lastSyncError = errMsgs.join(' · ');
        saveState();
        showToast(`⚠ Sheet Error: ${errMsgs[0]}`);
      } else {
        state.sheets.lastSyncAt = new Date().toISOString();
        state.sheets.lastSyncError = '';
        saveState();
        if (!silent) showToast(`Synced ${totalWritten} row${totalWritten === 1 ? '' : 's'} into JA — Junior Editor ✓`);
      }
    } finally {
      ui.isSyncing = false;
      updateSyncUI();
      if (!$('syncModal').classList.contains('hidden')) renderSyncModal();
    }
  }

  async function pullCalendarFromWebhook() {
    const url = state.sheets.webhookUrl;
    if (!url) {
      showToast('Paste your Apps Script Web App URL first.');
      return;
    }
    ui.isSyncing = true;
    updateSyncUI();
    try {
      const activeMonth = ui.contentMonth !== 'all' ? ui.contentMonth : toMonthKey(todayKey());
      const calTab = state.sheets.monthlyCalendars[activeMonth]?.tabName || 'Content Calendar';
      const sep = url.includes('?') ? '&' : '?';
      const res = await fetch(`${url}${sep}tab=${encodeURIComponent(calTab)}`, { method: 'GET' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!data.ok || !Array.isArray(data.scripts)) {
        throw new Error(data.error || 'No scripts returned');
      }
      const mapped = data.scripts.map(row => mapRowObjectToScript(row, ui.contentMonth === 'all' ? toMonthKey(todayKey()) : ui.contentMonth)).filter(Boolean);
      const { added, updated } = upsertScripts(mapped, true);
      state.sheets.lastSyncAt = new Date().toISOString();
      state.sheets.lastSyncError = '';
      saveState();
      renderContentView();
      showToast(`Pulled from Sheet: ${added} added, ${updated} updated`);
    } catch (err) {
      state.sheets.lastSyncError = String(err.message || err);
      saveState();
      showToast(`Could not pull calendar: ${state.sheets.lastSyncError}`);
    } finally {
      ui.isSyncing = false;
      updateSyncUI();
      if (!$('syncModal').classList.contains('hidden')) renderSyncModal();
    }
  }

  function updateSyncUI() {
    const pill = $('topbarSyncBtn');
    const label = $('topbarSyncLabel');
    const pendingCount = state.syncQueue.filter(x => !x.synced).length;
    pill.classList.remove('connected', 'syncing', 'queued', 'error');

    if (ui.isSyncing) {
      pill.classList.add('syncing');
      label.textContent = 'Syncing…';
    } else if (state.sheets.lastSyncError && state.sheets.webhookUrl) {
      pill.classList.add('error');
      label.textContent = `Retry (${pendingCount})`;
    } else if (state.sheets.webhookUrl) {
      pill.classList.add('connected');
      label.textContent = pendingCount > 0 ? `Sheets (${pendingCount})` : 'Synced';
    } else if (pendingCount > 0) {
      pill.classList.add('queued');
      label.textContent = `Sheets · ${pendingCount}`;
    } else {
      label.textContent = 'Sheets';
    }

    const activeMonth = ui.contentMonth !== 'all' ? ui.contentMonth : toMonthKey(todayKey());
    const monthCfg = state.sheets.monthlyCalendars[activeMonth] || {};
    const calBtn = $('openSheetShortcut');
    const calHref = safeUrl(monthCfg.sheetUrl || state.sheets.calendarUrl);
    calBtn.classList.toggle('hidden', !calHref);
    if (calHref) {
      calBtn.href = calHref;
      calBtn.textContent = `${formatMonthShort(`${activeMonth}-01`)} Sheet ↗`;
    }

    const repBtn = $('openReportSheetShortcut');
    const repHref = safeUrl(state.sheets.reportUrl);
    const sameSheet = repHref && calHref && repHref === calHref;
    repBtn.classList.toggle('hidden', !repHref || sameSheet);
    if (repHref && !sameSheet) repBtn.href = repHref;

    // Show new-device prompt banner when no webhook URL is configured yet & not dismissed
    const hasAnyWebhook = Boolean(state.sheets.webhookUrl) ||
      Object.values(state.sheets.monthlyCalendars || {}).some(c => Boolean(c && c.webhookUrl));
    const showBanner = !hasAnyWebhook && !state.settings.browserSignedIn && !state.settings.deviceBannerDismissed;
    const bannerEl = $('newDeviceBanner');
    if (bannerEl) bannerEl.classList.toggle('hidden', !showBanner);
  }

  function applySetupHashIfPresent() {
    const hash = window.location.hash || '';
    if (!hash.startsWith('#setup=')) return;
    try {
      const b64 = decodeURIComponent(hash.slice(7));
      const json = decodeURIComponent(escape(atob(b64)));
      const cfg = JSON.parse(json);
      if (cfg && typeof cfg === 'object') {
        if (typeof cfg.profileName === 'string' && cfg.profileName.trim()) state.settings.profileName = cfg.profileName.trim();
        if (typeof cfg.webhookUrl === 'string') state.sheets.webhookUrl = cfg.webhookUrl.trim();
        if (typeof cfg.reportUrl === 'string') state.sheets.reportUrl = cfg.reportUrl.trim();
        if (typeof cfg.reportTab === 'string' && cfg.reportTab.trim()) state.sheets.reportTab = cfg.reportTab.trim();
        if (cfg.monthlyCalendars && typeof cfg.monthlyCalendars === 'object') {
          Object.entries(cfg.monthlyCalendars).forEach(([m, c]) => {
            if (/^\d{4}-\d{2}$/.test(m) && c && typeof c === 'object') {
              state.sheets.monthlyCalendars[m] = {
                tabName: String(c.tabName || 'TikTok Calendar').trim(),
                sheetUrl: String(c.sheetUrl || '').trim(),
                webhookUrl: String(c.webhookUrl || '').trim()
              };
            }
          });
        }
        if (cfg.cloudDb && typeof cfg.cloudDb === 'object') {
          if (!state.cloudDb) state.cloudDb = { url: '', token: '', autoSync: true, lastPushAt: null, lastPullAt: null, lastError: '' };
          if (typeof cfg.cloudDb.url === 'string') state.cloudDb.url = cfg.cloudDb.url.trim();
          if (typeof cfg.cloudDb.token === 'string') state.cloudDb.token = cfg.cloudDb.token.trim();
          state.cloudDb.autoSync = cfg.cloudDb.autoSync !== false;
          openedFromSetupLink = Boolean(state.cloudDb.url);
        }
        saveState(true);
        history.replaceState(null, '', window.location.pathname + window.location.search);
        showToast(state.cloudDb?.url ? 'Loaded Drive DB & Sheet links ✓ — syncing from Drive…' : 'Loaded Sheet & device links from setup URL ✓');
      }
    } catch {
      showToast('Could not read setup link.');
    }
  }

  function copyMultiDeviceSetupLink() {
    const payload = {
      profileName: state.settings.profileName,
      webhookUrl: state.sheets.webhookUrl,
      reportUrl: state.sheets.reportUrl,
      reportTab: state.sheets.reportTab,
      monthlyCalendars: state.sheets.monthlyCalendars,
      cloudDb: state.cloudDb && state.cloudDb.url
        ? { url: state.cloudDb.url, token: state.cloudDb.token || '', autoSync: state.cloudDb.autoSync !== false }
        : null
    };
    const b64 = btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
    const base = window.location.href.split('#')[0];
    const url = `${base}#setup=${encodeURIComponent(b64)}`;
    copyText(url, state.cloudDb?.url
      ? 'Copied private Device Link (includes Drive DB + sync key) — open on your phone to sync everything!'
      : 'Copied private Setup Link — open on your phone to sync links (no passwords included).');
  }

  function extractSpreadsheetId(url) {
    const m = String(url || '').match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
    return m ? m[1] : '';
  }

  function extractDocId(url) {
    const m = String(url || '').match(/\/document\/d\/([a-zA-Z0-9_-]+)/);
    return m ? m[1] : '';
  }

  async function readScriptsFromGoogleSheetUrl(rawUrl, tabName = 'TikTok Calendar', targetMonth = null) {
    const url = String(rawUrl || '').trim();
    if (!url) throw new Error('Paste a Google Sheet URL first.');
    const sid = extractSpreadsheetId(url);
    let csvUrl = url;
    if (sid) {
      const tab = (tabName || 'TikTok Calendar').trim();
      csvUrl = `https://docs.google.com/spreadsheets/d/${sid}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(tab)}`;
    }
    const res = await fetch(csvUrl);
    if (!res.ok) throw new Error(`HTTP ${res.status} — make sure the sheet is shared ("Anyone with the link")`);
    const text = await res.text();
    if (text.trim().startsWith('<!DOCTYPE') || text.trim().startsWith('<html')) {
      throw new Error('This sheet requires sign-in. Share it as "Anyone with the link" (Viewer) or use Paste Rows.');
    }
    const rows = parseSheetText(text, targetMonth);
    if (rows.length === 0) {
      throw new Error(`No Content IDs found in tab "${tabName}". Check the tab name.`);
    }
    return rows;
  }

  async function importSheetIntoMonth(monthKey, rawUrl, tabName) {
    const url = String(rawUrl || '').trim();
    if (!url) { showToast('Paste a Google Sheet URL for this month first.'); return; }
    ui.isSyncing = true;
    updateSyncUI();
    try {
      const rows = await readScriptsFromGoogleSheetUrl(url, tabName || 'TikTok Calendar', monthKey);
      if (!state.sheets.monthlyCalendars[monthKey]) state.sheets.monthlyCalendars[monthKey] = { tabName: tabName || 'TikTok Calendar', sheetUrl: url, webhookUrl: '' };
      state.sheets.monthlyCalendars[monthKey].sheetUrl = url;
      state.sheets.monthlyCalendars[monthKey].tabName = tabName || 'TikTok Calendar';
      const { added, updated } = upsertScripts(rows, true);
      saveState();
      populateDynamicSelects();
      renderContentView();
      showToast(`✓ Read ${formatMonthTabLabel(monthKey)}: ${added} new, ${updated} updated`);
    } catch (err) {
      showToast(`⚠ Could not read Sheet: ${err.message || err}`);
    } finally {
      ui.isSyncing = false;
      updateSyncUI();
      if (!$('syncModal').classList.contains('hidden')) renderSyncModal();
    }
  }

  /* ==================== BUILT-IN BROWSER CONTROLLER ==================== */
  function isNativeApkBrowser() {
    return typeof window !== 'undefined' && window.DaylogBrowser && typeof window.DaylogBrowser.open === 'function';
  }

  function openExternalOrPopup(rawUrl) {
    const url = safeUrl(rawUrl);
    if (!url) { showToast('Enter a valid https:// URL.'); return; }
    if (isNativeApkBrowser()) {
      window.DaylogBrowser.open(url);
      return;
    }
    window.open(url, 'daylog_browser', 'width=1120,height=780,noopener,noreferrer');
  }

  function openBuiltInBrowser(initialUrl = '') {
    const activeMonth = ui.contentMonth !== 'all' ? ui.contentMonth : toMonthKey(todayKey());
    const sheetUrl = state.sheets.monthlyCalendars[activeMonth]?.sheetUrl || state.sheets.calendarUrl || '';
    const url = initialUrl || sheetUrl || 'https://accounts.google.com/';

    if (isNativeApkBrowser() && initialUrl) {
      window.DaylogBrowser.open(initialUrl);
      return;
    }

    $('browserModeBadge').textContent = isNativeApkBrowser() ? 'Android In-App Browser' : 'Web Browser';
    $('browserUrlInput').value = url;
    $('browserNoticeText').textContent = isNativeApkBrowser()
      ? 'Native Android in-app browser enabled — Google Sign-In & Sheets edit right inside the app!'
      : 'Google Docs preview inline below. Google blocks embedding Sign-In & Sheets edit frames in regular browsers — tap "Open in Window ↗" to sign in, or click "↓ Read IDs" to load a Sheet straight into Daylog.';
    renderBrowserTarget(url);
    openModal('browserModal');
  }

  function renderBrowserTarget(rawUrl) {
    const url = safeUrl(rawUrl);
    const hasSheet = Boolean(url && extractSpreadsheetId(url));
    const docId = url ? extractDocId(url) : '';
    $('browserReadSheetBtn').classList.toggle('hidden', !hasSheet);
    $('browserFallbackReadBtn').classList.toggle('hidden', !hasSheet);

    const iframe = $('browserIframe');
    const fallback = $('browserWebFallback');

    if (docId) {
      iframe.setAttribute('src', `https://docs.google.com/document/d/${docId}/preview`);
      iframe.classList.remove('hidden');
      fallback.classList.add('hidden');
      return;
    }

    // Google Sign-In and Sheets editor block iframe embedding in normal browsers (X-Frame-Options)
    iframe.setAttribute('src', 'about:blank');
    iframe.classList.add('hidden');
    fallback.classList.remove('hidden');
    if (url && /accounts\.google\.com/i.test(url)) {
      $('browserFallbackTitle').textContent = 'Sign in to Google';
      $('browserFallbackDesc').textContent = 'Tap below to open Google Sign-In. On Android APK it stays right inside the app; on desktop/iOS it opens a clean popup window and keeps your session in this browser.';
      $('browserLaunchActionBtn').textContent = isNativeApkBrowser() ? 'Open Google Sign-In Inside App' : 'Open Google Sign-In Window ↗';
    } else if (hasSheet) {
      $('browserFallbackTitle').textContent = 'Google Sheet Ready';
      $('browserFallbackDesc').textContent = 'Click "↓ Read IDs into App" to import every Content ID, Headline, and Script Link immediately — or open the sheet to edit/sign in.';
      $('browserLaunchActionBtn').textContent = isNativeApkBrowser() ? 'Open Sheet Inside App' : 'Open Sheet Window ↗';
    } else {
      $('browserFallbackTitle').textContent = 'Open Link';
      $('browserFallbackDesc').textContent = 'Open this URL in the built-in Android browser or a popup window.';
      $('browserLaunchActionBtn').textContent = isNativeApkBrowser() ? 'Open Inside App' : 'Open Window ↗';
    }
  }

  async function testSheetConnection() {
    const activeMonth = ui.contentMonth !== 'all' ? ui.contentMonth : toMonthKey(todayKey());
    const cfg = state.sheets.monthlyCalendars[activeMonth] || {};
    const url = cfg.webhookUrl || state.sheets.webhookUrl;
    if (!url) {
      showToast('Paste an Apps Script Web App URL (https://script.google.com/...) first.');
      return;
    }
    if (extractSpreadsheetId(url)) {
      showToast('That is a normal Google Sheet URL — reading its Content IDs directly instead!');
      importSheetIntoMonth(activeMonth, url, cfg.tabName || 'TikTok Calendar');
      return;
    }
    ui.isSyncing = true;
    updateSyncUI();
    try {
      const sep = url.includes('?') ? '&' : '?';
      const res = await fetch(`${url}${sep}tab=${encodeURIComponent(cfg.tabName || 'TikTok Calendar')}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.ok === false) throw new Error(data.error || 'Script returned error');
      state.sheets.lastSyncError = '';
      saveState();
      showToast(`Connected ✓ (${formatMonthTabLabel(activeMonth)}: ${Array.isArray(data.scripts) ? data.scripts.length : 0} rows)`);
    } catch (err) {
      state.sheets.lastSyncError = String(err.message || err);
      saveState();
      showToast(`⚠ Connection failed: ${state.sheets.lastSyncError}`);
    } finally {
      ui.isSyncing = false;
      updateSyncUI();
      if (!$('syncModal').classList.contains('hidden')) renderSyncModal();
    }
  }

  function renderSyncModal() {
    if ($('profileNameInput')) $('profileNameInput').value = state.settings.profileName || '';
    if ($('browserSignedInCheck')) $('browserSignedInCheck').checked = Boolean(state.settings.browserSignedIn);
    $('syncWebhookUrl').value = state.sheets.webhookUrl;
    $('syncReportUrl').value = state.sheets.reportUrl;
    $('syncReportTab').value = state.sheets.reportTab || 'JA — Junior Editor';
    $('syncAutoWriteCheck').checked = state.sheets.autoWrite;
    $('syncUpdateCalendarCheck').checked = state.sheets.updateCalendar;
    $('appsScriptCode').textContent = APPS_SCRIPT_TEMPLATE;

    const months = getUniqueMonths();
    $('monthlyCalendarMappings').innerHTML = months.map(m => {
      const cfg = state.sheets.monthlyCalendars[m] || { tabName: '', sheetUrl: '', webhookUrl: '' };
      return `
        <div class="month-map-block" data-map-month="${m}">
          <div class="month-map-row">
            <span class="mono" style="font-size:12px;color:var(--text-secondary)">${escapeHtml(formatMonthLabel(m))}</span>
            <input type="text" class="field-input mono" data-map-field="tabName" value="${escapeHtml(cfg.tabName)}" placeholder="TikTok Calendar">
            <input type="url" class="field-input" data-map-field="sheetUrl" value="${escapeHtml(cfg.sheetUrl)}" placeholder="Sheet URL">
            <button type="button" class="btn btn-danger-ghost btn-xs" data-remove-month-map="${m}" title="Remove this sheet link">Remove</button>
          </div>
          <div class="input-with-btn" style="margin-top:5px">
            <input type="url" class="field-input mono" style="font-size:11.5px" data-map-field="webhookUrl" value="${escapeHtml(cfg.webhookUrl || '')}" placeholder="Optional ${escapeHtml(formatMonthTabLabel(m))} Apps Script URL (.../exec)">
            <button type="button" class="btn btn-purple btn-xs" data-read-month-sheet="${m}" title="Read Content IDs directly from this month's Sheet URL">↓ Read IDs</button>
          </div>
        </div>
      `;
    }).join('');

    const pending = state.syncQueue.filter(x => !x.synced);
    $('syncQueueBadge').textContent = `${pending.length} queued`;

    const banner = $('syncStatusBanner');
    const viaDriveDb = !state.sheets.webhookUrl && Boolean(state.cloudDb && state.cloudDb.url);
    if ((state.sheets.webhookUrl || viaDriveDb) && !state.sheets.lastSyncError) {
      banner.classList.add('connected');
      $('syncBannerHeading').textContent = viaDriveDb
        ? 'Connected via Daylog Studio DB (auto-writes A:N)'
        : 'Connected to Google Sheets Auto-Sync';
      $('syncBannerSub').textContent = state.sheets.autoWrite
        ? 'Every shoot, edit, and daily log auto-writes to JA — Junior Editor (preserving O:P formulas).'
        : 'Auto-write is paused — click Sync Queued Reports Now anytime.';
    } else if (state.sheets.lastSyncError) {
      banner.classList.remove('connected');
      $('syncBannerHeading').textContent = `Last sync issue: ${state.sheets.lastSyncError}`;
      $('syncBannerSub').textContent = 'Events are safely queued locally. Check your Web App URL permissions (Access: Anyone) and retry.';
    } else {
      banner.classList.remove('connected');
      $('syncBannerHeading').textContent = 'Local Mode — connect your Google Sheet anytime';
      $('syncBannerSub').textContent = 'Events queue automatically below until you paste your Apps Script Web App URL.';
    }

    const wrap = $('syncQueueListWrap');
    if (state.syncQueue.length === 0) {
      wrap.classList.add('hidden');
      return;
    }
    wrap.classList.remove('hidden');
    $('syncLastText').textContent = state.sheets.lastSyncAt
      ? `Last sync: ${new Date(state.sheets.lastSyncAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
      : 'Not synced yet';

    const recent = [...state.syncQueue].reverse().slice(0, 12);
    $('syncQueueTable').innerHTML = `
      <thead><tr><th>Date</th><th>Sheet</th><th>ID</th><th>Type</th><th>State</th></tr></thead>
      <tbody>
        ${recent.map(ev => `
          <tr>
            <td class="mono">${escapeHtml(ev.date)}</td>
            <td class="mono">${escapeHtml(ev.targetMonth ? formatMonthTabLabel(ev.targetMonth) : '—')}</td>
            <td class="mono">${escapeHtml(ev.scriptId || '—')}</td>
            <td>${escapeHtml(ev.type)}</td>
            <td>${ev.synced ? '<span style="color:var(--blue)">Synced</span>' : '<span style="color:var(--purple)">Queued</span>'}</td>
          </tr>
        `).join('')}
      </tbody>
    `;
  }

  /* ==================== SCRIPT HELPERS ==================== */
  function getScriptById(id) {
    return state.scripts.find(s => s.id === id) || null;
  }

  function getScriptByCode(code) {
    const c = String(code || '').trim().toUpperCase();
    if (!c) return null;
    return state.scripts.find(s => s.code.toUpperCase() === c) ||
      state.scripts.find(s => Array.isArray(s.previousCodes) && s.previousCodes.some(old => old.toUpperCase() === c)) ||
      null;
  }

  function getUniqueMonths() {
    const set = new Set([toMonthKey(todayKey())]);
    state.scripts.forEach(s => { if (s.month) set.add(s.month); });
    Object.keys(state.sheets.monthlyCalendars || {}).forEach(m => { if (/^\d{4}-\d{2}$/.test(m)) set.add(m); });
    return Array.from(set).sort().reverse();
  }

  function nextMonthKey(monthKey) {
    const [y, m] = (monthKey || toMonthKey(todayKey())).split('-').map(Number);
    const dt = new Date(y, m, 1);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
  }

  function addNextMonthlyCalendar() {
    const months = getUniqueMonths().sort();
    const latest = months[months.length - 1] || toMonthKey(todayKey());
    const nextM = nextMonthKey(latest);
    if (!state.sheets.monthlyCalendars[nextM]) {
      const lbl = formatMonthLabel(nextM);
      state.sheets.monthlyCalendars[nextM] = { tabName: lbl, sheetUrl: '' };
    }
    ui.contentMonth = nextM;
    saveState();
    populateDynamicSelects();
    if (ui.view === 'content') renderContentView();
    if (!$('syncModal').classList.contains('hidden')) renderSyncModal();
    showToast(`Added calendar for ${formatMonthLabel(nextM)}`);
  }

  function getUniquePlatforms() {
    const set = new Set(['TikTok', 'Facebook', 'YouTube']);
    state.scripts.forEach(s => {
      if (Array.isArray(s.platforms)) s.platforms.forEach(p => { if (p) set.add(p); });
      else if (s.platform) set.add(s.platform);
    });
    return Array.from(set);
  }

  function suggestNextScriptCode(monthKey) {
    const [y, m] = (monthKey || toMonthKey(todayKey())).split('-').map(Number);
    const prefix = new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'short' }).toUpperCase();
    const nums = state.scripts
      .filter(s => s.code.startsWith(`${prefix}-`))
      .map(s => Number(s.code.split('-')[1]) || 0);
    const next = Math.max(0, ...nums) + 1;
    return `${prefix}-${String(next).padStart(3, '0')}`;
  }

  function formatScriptWithCues(raw) {
    const safe = escapeHtml(raw || 'No script text added yet. Click "Edit" to paste the script from your monthly Google Sheet.');
    return safe.replace(/\[([A-Z0-9\s/+#\-&]{2,28})\]/g, '<span class="script-cue">$1</span>');
  }

  /* ==================== DERIVED TIMELINE (AUTO-SYNCED SHOOTS & EDITS) ==================== */
  function buildCombinedTimeline() {
    const items = [];
    for (const e of state.entries) {
      items.push({ ...e, kind: 'entry', scriptInternalId: getScriptByCode(e.scriptId)?.id || null });
    }
    for (const s of state.scripts) {
      if (s.shootDate) {
        items.push({
          id: `auto_shoot_${s.id}`,
          scriptInternalId: s.id,
          kind: 'auto_shoot',
          date: s.shootDate,
          time: s.shootTime || '',
          title: `Shot: ${s.title}`,
          type: 'shoot',
          scriptId: s.code,
          sender: s.sender,
          platform: s.platform,
          status: 'done',
          durationMin: 0,
          notes: s.notes || '',
          link: s.link || '',
          createdAt: s.updatedAt || 0
        });
      }
      if (s.editDate) {
        items.push({
          id: `auto_edit_${s.id}`,
          scriptInternalId: s.id,
          kind: 'auto_edit',
          date: s.editDate,
          time: s.editTime || '',
          title: `Edited: ${s.title}`,
          type: 'edit',
          scriptId: s.code,
          sender: s.sender,
          platform: s.platform,
          status: 'done',
          durationMin: s.durationMin || 0,
          notes: s.notes || '',
          link: s.link || '',
          createdAt: s.updatedAt || 0
        });
      }
    }
    return items;
  }

  function computeDailyStatsMap(combined) {
    const map = new Map();
    for (const item of combined) {
      if (item.status !== 'done') continue;
      if (!map.has(item.date)) {
        map.set(item.date, { total: 0, shoots: 0, edits: 0, general: 0, minutes: 0, shootIds: [], editIds: [] });
      }
      const b = map.get(item.date);
      b.total += 1;
      b.minutes += item.durationMin || 0;
      if (item.type === 'shoot') {
        b.shoots += 1;
        if (item.scriptId && !b.shootIds.includes(item.scriptId)) b.shootIds.push(item.scriptId);
      } else if (item.type === 'edit' || item.type === 'revision') {
        b.edits += 1;
        if (item.scriptId && !b.editIds.includes(item.scriptId)) b.editIds.push(item.scriptId);
      } else {
        b.general += 1;
      }
    }
    return map;
  }

  function computeStreaks(statsMap) {
    const activeDates = Array.from(statsMap.entries()).filter(([, s]) => s.total > 0).map(([d]) => d).sort();
    if (activeDates.length === 0) return { current: 0, best: 0 };
    const set = new Set(activeDates);
    const today = todayKey();
    let cursor = set.has(today) ? today : addDays(today, -1);
    let current = 0;
    while (set.has(cursor)) { current += 1; cursor = addDays(cursor, -1); }
    let best = 1, run = 1;
    for (let i = 1; i < activeDates.length; i++) {
      if (diffDays(activeDates[i], activeDates[i - 1]) === 1) { run += 1; if (run > best) best = run; }
      else run = 1;
    }
    return { current, best };
  }

  /* ==================== THEME & NAVIGATION ==================== */
  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.settings.theme === 'light' ? 'light' : 'dark');
  }

  function toggleTheme() {
    document.documentElement.classList.add('theme-animating');
    state.settings.theme = state.settings.theme === 'dark' ? 'light' : 'dark';
    saveState();
    applyTheme();
    setTimeout(() => document.documentElement.classList.remove('theme-animating'), 300);
  }

  function switchView(viewName, persist = true) {
    if (!['content', 'daily', 'files', 'insights', 'reports'].includes(viewName)) return;
    const changed = ui.view !== viewName;
    ui.view = viewName;
    document.querySelectorAll('.nav-tab').forEach(btn => {
      const active = btn.dataset.view === viewName;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    ['viewContent', 'viewDaily', 'viewFiles', 'viewInsights', 'viewReports'].forEach(id => {
      $(id).classList.toggle('active', id === `view${viewName[0].toUpperCase()}${viewName.slice(1)}`);
    });
    positionNavIndicator();
    if (viewName === 'content') renderContentView();
    if (viewName === 'daily') renderDailyView();
    if (viewName === 'files') renderFilesView();
    if (viewName === 'insights') renderInsightsView();
    if (viewName === 'reports') renderReportsView();
    if (persist) saveUiPrefs();
    if (changed) window.scrollTo(0, 0);
  }

  function selectDate(dk) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dk)) return;
    ui.selectedDate = dk;
    if (ui.view !== 'daily') switchView('daily');
    else renderDailyView();
  }

  /* ==================== POPULATE SELECTS ==================== */
  function populateDynamicSelects() {
    // Months
    const months = getUniqueMonths();
    const mf = $('contentMonthFilter');
    const prevM = ui.contentMonth;
    mf.innerHTML = `<option value="all">All months</option>` +
      months.map(m => `<option value="${m}">${escapeHtml(formatMonthLabel(m))}</option>`).join('');
    mf.value = prevM === 'all' || months.includes(prevM) ? prevM : 'all';
    ui.contentMonth = mf.value;

    // Senders
    const prevSender = $('contentSenderFilter').value || 'all';
    const allSenders = Array.from(new Set([...state.settings.senders, ...state.scripts.map(s => s.sender).filter(Boolean)]));
    $('contentSenderFilter').innerHTML = `<option value="all">All senders</option>` +
      allSenders.map(s => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');
    $('contentSenderFilter').value = prevSender === 'all' || allSenders.includes(prevSender) ? prevSender : 'all';
    $('scriptSender').innerHTML = allSenders.map(s => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');

    // Platforms
    const prevPlat = $('contentPlatformFilter').value || 'all';
    const plats = getUniquePlatforms();
    $('contentPlatformFilter').innerHTML = `<option value="all">All platforms</option>` +
      plats.map(p => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`).join('');
    $('contentPlatformFilter').value = prevPlat === 'all' || plats.includes(prevPlat) ? prevPlat : 'all';

    // Script ID dropdowns (Quick capture, Edit modal, Timer, Drive Files)
    const sortedScripts = [...state.scripts].sort((a, b) => a.code.localeCompare(b.code));
    const scriptOpts = `<option value="">No Script ID</option>` +
      sortedScripts
        .map(s => `<option value="${escapeHtml(s.code)}">${escapeHtml(s.code)} · ${escapeHtml(s.title.slice(0, 22))}</option>`)
        .join('');
    ['captureScriptId', 'editScriptId', 'timerScriptSelect'].forEach(id => {
      const el = $(id);
      if (!el) return;
      const val = el.value;
      el.innerHTML = scriptOpts;
      if (val && state.scripts.some(s => s.code === val)) el.value = val;
    });
    const driveOpts = `<option value="">Shared / General (no ID)</option>` +
      sortedScripts
        .map(s => `<option value="${escapeHtml(s.code)}">${escapeHtml(s.code)} · ${escapeHtml(s.title.slice(0, 24))}</option>`)
        .join('');
    ['driveQuickScript', 'driveEditScript'].forEach(id => {
      const el = $(id);
      if (!el) return;
      const val = el.value;
      el.innerHTML = driveOpts;
      if (val && state.scripts.some(s => s.code === val)) el.value = val;
    });
  }

  /* ==================== SMART COMMAND AUTOMATION ==================== */
  function resolveScriptToken(token) {
    const raw = String(token || '').trim().toUpperCase();
    if (!raw) return null;
    // Exact full ID or alias
    const exact = getScriptByCode(raw);
    if (exact) return exact;
    // Short numeric suffix like 072 or 72 -> match active month first
    if (/^\d{1,3}$/.test(raw)) {
      const padded = raw.padStart(3, '0');
      const activeM = ui.contentMonth !== 'all' ? ui.contentMonth : toMonthKey(todayKey());
      const prefix = activeM.slice(2, 4) + activeM.slice(5, 7); // e.g. '2612'
      const inMonth = state.scripts.find(s => s.code.endsWith(`-${padded}`) && s.code.includes(prefix));
      if (inMonth) return inMonth;
      return state.scripts.find(s => s.code.endsWith(`-${padded}`)) || null;
    }
    return null;
  }

  function parseCommandDuration(text) {
    let total = 0;
    let cleaned = text;
    const hm = cleaned.match(/\b(\d+)\s*h(?:ours?|rs?)?\s*(\d+)\s*m(?:in(?:utes?)?)?\b/i);
    if (hm) {
      total = Number(hm[1]) * 60 + Number(hm[2]);
      cleaned = cleaned.replace(hm[0], ' ');
      return { minutes: total, cleaned };
    }
    const hrs = cleaned.match(/\b(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?\b/i);
    if (hrs) {
      total += Math.round(Number(hrs[1]) * 60);
      cleaned = cleaned.replace(hrs[0], ' ');
    }
    const mins = cleaned.match(/\b(\d+)\s*m(?:in(?:utes?)?)?\b/i);
    if (mins) {
      total += Number(mins[1]);
      cleaned = cleaned.replace(mins[0], ' ');
    }
    return { minutes: total, cleaned };
  }

  function parseCommandDate(text) {
    let cleaned = text;
    const today = todayKey();
    if (/\byesterday\b/i.test(cleaned)) {
      return { date: addDays(today, -1), label: 'Yesterday', cleaned: cleaned.replace(/\byesterday\b/i, ' ') };
    }
    if (/\btoday\b/i.test(cleaned)) {
      return { date: today, label: 'Today', cleaned: cleaned.replace(/\btoday\b/i, ' ') };
    }
    const iso = cleaned.match(/\b(\d{4}-\d{2}-\d{2})\b/);
    if (iso) {
      return { date: iso[1], label: formatShortDate(iso[1]), cleaned: cleaned.replace(iso[0], ' ') };
    }
    const dmy = cleaned.match(/\b(\d{1,2})\.(\d{1,2})\.(\d{2,4})\b/);
    if (dmy) {
      const y = Number(dmy[3]) < 100 ? 2000 + Number(dmy[3]) : Number(dmy[3]);
      const key = `${String(y).padStart(4, '0')}-${String(Number(dmy[2])).padStart(2, '0')}-${String(Number(dmy[1])).padStart(2, '0')}`;
      return { date: key, label: formatShortDate(key), cleaned: cleaned.replace(dmy[0], ' ') };
    }
    return { date: today, label: 'Today', cleaned };
  }

  function parseQuickCommand(rawInput) {
    const raw = String(rawInput || '').trim();
    if (!raw) return null;

    // Detect Drive / Raw file tagging command first so URL characters never confuse script ID tokens
    const urlMatch = raw.match(/https?:\/\/\S+/i);
    const drivePrefix = raw.match(/^(raws?|footage|b-?roll|audio|vo|sfx|gfx|graphics?|lut|music|bgm|draft|final|drive|files?|assets?)\b/i);
    if (urlMatch && (drivePrefix || /drive\.google\.com|frame\.io|dropbox\.com/i.test(urlMatch[0]))) {
      const tag = drivePrefix ? normalizeDriveTag(drivePrefix[1]) : 'raw';
      const url = urlMatch[0];
      let rest = raw.replace(url, ' ');
      if (drivePrefix) rest = rest.replace(drivePrefix[0], ' ');
      // Optional note separator with "|"
      let note = '';
      if (rest.includes('|')) {
        const parts = rest.split('|');
        rest = parts[0];
        note = parts.slice(1).join('|').trim();
      }
      rest = rest.replace(/\s+/g, ' ').trim();
      // Match first script ID token in remaining text
      let linkedScript = null;
      const idToks = rest.match(/\b(?:[A-Za-z]{2,5}-\d{4}-\d{3}|\d{2,3})\b/g) || [];
      for (const tok of idToks) {
        const s = resolveScriptToken(tok);
        if (s) {
          linkedScript = s;
          rest = rest.replace(new RegExp(`\\b${tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i'), ' ').replace(/\s+/g, ' ').trim();
          break;
        }
      }
      return {
        kind: 'drive_file',
        tag,
        tagLabel: DRIVE_TAG_META[tag].short,
        url,
        script: linkedScript,
        label: rest || extractDriveLabel(url, tag),
        note,
        raw
      };
    }

    const durRes = parseCommandDuration(raw);
    const dateRes = parseCommandDate(durRes.cleaned);
    let body = dateRes.cleaned.replace(/\s+/g, ' ').trim();

    let stage = null;
    let workType = 'general';
    const stageRules = [
      { re: /^(shot|shoot|shooted|filmed|recorded|rec)\b/i, stage: 'shoot', type: 'shoot', label: 'Shot' },
      { re: /^(edited|edit done|cut done|finished|exported|done|cut)\b/i, stage: 'edited', type: 'edit', label: 'Edited' },
      { re: /^(editing|cutting|working on|working|wip)\b/i, stage: 'editing', type: 'edit', label: 'Editing' },
      { re: /^(ready to post|ready|approved)\b/i, stage: 'ready', type: 'edit', label: 'Ready to Post' },
      { re: /^(published|posted|uploaded|live)\b/i, stage: 'published', type: 'general', label: 'Published' },
      { re: /^(open|read|script|show|watch|view)\b/i, stage: 'open', type: 'open', label: 'Open Script' },
      { re: /^(claim|mine|add)\b/i, stage: 'claim', type: 'general', label: 'Add to My Work' }
    ];
    let stageLabel = '';
    for (const rule of stageRules) {
      if (rule.re.test(body)) {
        stage = rule.stage;
        workType = rule.type;
        stageLabel = rule.label;
        body = body.replace(rule.re, '').trim();
        break;
      }
    }

    // Check non-content keyword prefix if no script stage
    const nonContentRules = [
      { re: /^(meeting|call|sync)\b/i, type: 'meeting', label: 'Meeting' },
      { re: /^(event|coverage)\b/i, type: 'event', label: 'Event / Coverage' },
      { re: /^(gear|studio|lighting|camera|prep)\b/i, type: 'gear', label: 'Gear / Studio' },
      { re: /^(admin|backup|upload|proxy|proxies)\b/i, type: 'admin', label: 'Admin / Backup' }
    ];
    let nonContentLabel = '';
    if (!stage) {
      for (const r of nonContentRules) {
        if (r.re.test(body)) {
          workType = r.type;
          nonContentLabel = r.label;
          break;
        }
      }
    }

    // Extract script tokens (full SNL-xxxx-xxx or 2-3 digit numbers)
    const tokenMatches = body.match(/\b(?:[A-Za-z]{2,5}-\d{4}-\d{3}|\d{2,3})\b/g) || [];
    const matched = [];
    const unmatchedTokens = [];
    const seenIds = new Set();
    for (const tok of tokenMatches) {
      const s = resolveScriptToken(tok);
      if (s && !seenIds.has(s.id)) {
        matched.push(s);
        seenIds.add(s.id);
      } else if (!s) {
        unmatchedTokens.push(tok);
      }
    }

    if (matched.length > 0) {
      return {
        kind: stage === 'open' ? 'open' : 'scripts',
        stage: stage || 'shoot',
        stageLabel: stageLabel || 'Shot',
        workType: stage ? workType : 'shoot',
        scripts: matched,
        date: dateRes.date,
        dateLabel: dateRes.label,
        durationMin: durRes.minutes,
        unmatchedTokens,
        raw
      };
    }

    if (stage === 'open' || stage === 'shoot' || stage === 'edited' || stage === 'editing' || stage === 'ready' || stage === 'published' || stage === 'claim') {
      return { kind: 'no_match', stageLabel, raw, query: body };
    }

    // Fallback: Non-Content Daily Work Log!
    return {
      kind: 'non_content',
      workType,
      typeLabel: nonContentLabel || WORK_TYPE_META[workType]?.label || 'Other',
      title: body || raw,
      date: dateRes.date,
      dateLabel: dateRes.label,
      durationMin: durRes.minutes,
      raw
    };
  }

  function renderQuickCmdLiveUI() {
    const val = $('quickCmdInput').value;
    const preview = $('quickCmdPreview');
    const suggest = $('quickCmdSuggest');
    const hints = $('quickCmdHints');
    hints.classList.toggle('hidden', Boolean(val.trim()));

    const parsed = parseQuickCommand(val);
    if (!parsed) {
      preview.classList.add('hidden');
      suggest.classList.add('hidden');
      return;
    }

    preview.classList.remove('hidden');
    if (parsed.kind === 'drive_file') {
      const idHtml = parsed.script
        ? `<span class="script-id-chip" style="padding:1px 6px;font-size:10.5px">${escapeHtml(parsed.script.code)}</span>`
        : '<span class="drive-kind-chip">Shared</span>';
      preview.innerHTML = `<span class="drive-tag-badge ${escapeHtml(parsed.tag)}">${escapeHtml(parsed.tagLabel)}</span> ${idHtml} <span>Tag “${escapeHtml(parsed.label)}” (${escapeHtml(detectDriveKind(parsed.url))})${parsed.note ? ` · ${escapeHtml(parsed.note)}` : ''} → Files &amp; Raws</span>`;
    } else if (parsed.kind === 'open') {
      preview.innerHTML = `<span class="cmd-preview-pill editing">Open Script</span> <span class="mono">${escapeHtml(parsed.scripts[0].code)}</span> <span>${escapeHtml(parsed.scripts[0].title.slice(0, 44))}</span>`;
    } else if (parsed.kind === 'scripts') {
      const cls = parsed.stage === 'shoot' ? 'shoot' : (parsed.stage === 'editing' ? 'editing' : '');
      const ids = parsed.scripts.map(s => `<span class="script-id-chip" style="padding:1px 6px;font-size:10.5px">${escapeHtml(s.code)}</span>`).join(' ');
      const targetMonths = Array.from(new Set(parsed.scripts.map(s => formatMonthTabLabel(s.month)))).join(' & ');
      const dur = parsed.durationMin > 0 ? ` · ${escapeHtml(formatDuration(parsed.durationMin))}` : ' · 1h · Done';
      preview.innerHTML = `<span class="cmd-preview-pill ${cls}">⚡ ${escapeHtml(parsed.stageLabel)}</span> ${ids} <span>${escapeHtml(parsed.dateLabel)}${dur} → <strong>${escapeHtml(targetMonths)}</strong> · JA — Junior Editor</span>`;
    } else if (parsed.kind === 'no_match') {
      preview.innerHTML = `<span class="cmd-preview-pill warn">⚠ Error: Content ID “${escapeHtml(parsed.query || parsed.raw)}” not found in Dec 2026 or Jan 2027 TikTok Calendar</span>`;
    } else {
      const dur = parsed.durationMin > 0 ? ` · ${escapeHtml(formatDuration(parsed.durationMin))}` : '';
      preview.innerHTML = `<span class="cmd-preview-pill non-content">Non-Content · ${escapeHtml(parsed.typeLabel)}</span> <span>“${escapeHtml(parsed.title)}” · ${escapeHtml(parsed.dateLabel)}${dur} → Daily Log + Editor Report</span>`;
    }

    // Hide unrelated script autocomplete when typing a Drive file/raw tag command
    if (parsed.kind === 'drive_file') {
      suggest.classList.add('hidden');
      return;
    }

    // Autocomplete suggestions for partial digits or ID prefix
    const lastTok = (val.trim().split(/[\s,]+/).pop() || '').toUpperCase();
    if (/^\d{1,3}$/.test(lastTok) || /^SNL-?/i.test(lastTok)) {
      const matches = state.scripts
        .filter(s => s.code.includes(lastTok) || (s.previousCodes || []).some(p => p.includes(lastTok)))
        .slice(0, 6);
      if (matches.length > 0 && !(matches.length === 1 && parsed.scripts?.some(p => p.id === matches[0].id) && val.trim().split(/[\s,]+/).length >= 2)) {
        suggest.classList.remove('hidden');
        suggest.innerHTML = matches.map(s => `
          <button type="button" class="cmd-suggest-item" data-cmd-pick="${escapeHtml(s.code)}">
            <span class="script-id-chip" style="padding:1px 6px;font-size:10.5px">${escapeHtml(s.code)}</span>
            <span class="cmd-suggest-title">${escapeHtml(s.title)}</span>
            <span class="pipeline-badge ${escapeHtml(s.status)}" style="font-size:10.5px">${escapeHtml(STATUS_META[s.status].short)}</span>
          </button>
        `).join('');
      } else {
        suggest.classList.add('hidden');
      }
    } else {
      suggest.classList.add('hidden');
    }
  }

  function runQuickCommand(e) {
    e.preventDefault();
    const parsed = parseQuickCommand($('quickCmdInput').value);
    if (!parsed) return;

    if (parsed.kind === 'no_match') {
      showToast(`⚠ Error: Content ID “${parsed.query || parsed.raw}” not found in Dec 2026 or Jan 2027.`);
      return;
    }

    if (parsed.kind === 'drive_file') {
      const safe = safeUrl(parsed.url);
      if (!safe) { showToast('⚠ Enter a valid https:// Drive link.'); return; }
      const item = createDriveFile({
        scriptCode: parsed.script ? parsed.script.code : '',
        url: safe,
        tag: parsed.tag,
        label: parsed.label,
        note: parsed.note
      });
      if (parsed.script) parsed.script.mine = true;
      saveState();
      $('quickCmdInput').value = '';
      renderQuickCmdLiveUI();
      renderContentView();
      if (ui.view === 'files') renderFilesView();
      showToast(`Tagged ${DRIVE_TAG_META[item.tag].short}: “${item.label}”${item.scriptCode ? ` → ${item.scriptCode}` : ''}`, 'Undo', () => {
        state.driveFiles = state.driveFiles.filter(f => f.id !== item.id);
        saveState();
        renderContentView();
        if (ui.view === 'files') renderFilesView();
      });
      return;
    }

    if (parsed.kind === 'open') {
      $('quickCmdInput').value = '';
      renderQuickCmdLiveUI();
      openReaderModal(parsed.scripts[0].id);
      return;
    }

    if (parsed.kind === 'scripts') {
      const nowTime = currentTimeHHMM();
      const snapshots = parsed.scripts.map(s => ({
        id: s.id, status: s.status, mine: s.mine, shootDate: s.shootDate, shootTime: s.shootTime,
        editDate: s.editDate, editTime: s.editTime, deliveredDate: s.deliveredDate, durationMin: s.durationMin
      }));
      const prevQueueLen = state.syncQueue.length;
      const eachMin = parsed.durationMin > 0 ? Math.round(parsed.durationMin / parsed.scripts.length) : 0;

      parsed.scripts.forEach(s => {
        s.mine = true;
        if (parsed.stage === 'shoot') {
          s.shootDate = parsed.date;
          s.shootTime = nowTime;
          if (s.status === 'idea' || s.status === 'scripted') s.status = 'shot';
          queueReportEvent({ date: parsed.date, scriptId: s.code, title: `Shot: ${s.title}`, type: 'shoot', status: 'Shot', sender: s.sender, durationMin: eachMin || '', link: s.scriptLink || '' });
        } else if (parsed.stage === 'editing') {
          s.status = 'editing';
          queueReportEvent({ date: parsed.date, scriptId: s.code, title: `Editing: ${s.title}`, type: 'edit', status: 'Editing', sender: s.sender, durationMin: eachMin || '', link: s.scriptLink || '' });
        } else if (parsed.stage === 'edited') {
          s.editDate = parsed.date;
          s.editTime = nowTime;
          if (eachMin > 0) s.durationMin = (s.durationMin || 0) + eachMin;
          if (s.status !== 'published' && s.status !== 'ready') s.status = 'edited';
          queueReportEvent({ date: parsed.date, scriptId: s.code, title: `Edited: ${s.title}`, type: 'edit', status: 'Edited', sender: s.sender, durationMin: eachMin || s.durationMin || '', link: s.scriptLink || '' });
        } else if (parsed.stage === 'ready') {
          s.status = 'ready';
          queueReportEvent({ date: parsed.date, scriptId: s.code, title: `Ready to Post: ${s.title}`, type: 'edit', status: 'Ready to Post', sender: s.sender, link: s.scriptLink || '' });
        } else if (parsed.stage === 'published') {
          s.status = 'published';
          s.deliveredDate = parsed.date;
          queueReportEvent({ date: parsed.date, scriptId: s.code, title: `Published: ${s.title}`, type: 'general', status: 'Published', sender: s.sender, link: s.scriptLink || '' });
        }
        s.updatedAt = Date.now();
      });

      ui.contentScope = 'mine';
      saveStateNow();
      $('quickCmdInput').value = '';
      renderQuickCmdLiveUI();
      renderContentView();
      if (ui.view === 'daily') renderDailyView();
      if (ui.view === 'insights') renderInsightsView();
      if (ui.view === 'reports') renderReportsView();

      const labelList = parsed.scripts.map(s => s.code).join(', ');
      showToast(`⚡ ${parsed.stageLabel} ${labelList} (${parsed.dateLabel})`, 'Undo', () => {
        snapshots.forEach(snap => {
          const target = getScriptById(snap.id);
          if (target) Object.assign(target, snap);
        });
        state.syncQueue.length = Math.min(state.syncQueue.length, prevQueueLen);
        saveState();
        updateSyncUI();
        renderContentView();
        if (ui.view === 'daily') renderDailyView();
      });
      return;
    }

    // Non-content automation log
    const entry = {
      id: generateId(),
      date: parsed.date,
      time: currentTimeHHMM(),
      title: parsed.title,
      type: parsed.workType,
      scriptId: '',
      status: 'done',
      durationMin: parsed.durationMin,
      notes: 'Logged via quick command',
      link: '',
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
    const prevQueueLen = state.syncQueue.length;
    state.entries.push(entry);
    queueReportEvent({
      date: parsed.date, scriptId: '', title: parsed.title, type: parsed.workType,
      status: 'Completed', category: 'Non-Content', durationMin: parsed.durationMin || ''
    });
    saveState();
    $('quickCmdInput').value = '';
    renderQuickCmdLiveUI();
    renderContentView();
    if (ui.view === 'daily') renderDailyView();
    showToast(`Logged non-content: “${parsed.title}”`, 'Undo', () => {
      state.entries = state.entries.filter(x => x.id !== entry.id);
      state.syncQueue.length = Math.min(state.syncQueue.length, prevQueueLen);
      saveState();
      updateSyncUI();
      if (ui.view === 'daily') renderDailyView();
    });
  }

  /* ==================== RENDER: CONTENT CALENDAR VIEW ==================== */
  function getFilteredScripts() {
    const q = $('contentSearchInput').value.trim().toLowerCase();
    const sender = $('contentSenderFilter').value;
    const plat = $('contentPlatformFilter').value;
    const sort = $('contentSortSelect').value;

    const list = state.scripts.filter(s => {
      if (ui.contentMonth !== 'all' && s.month !== ui.contentMonth) return false;
      if (ui.contentScope === 'mine' && !s.mine && !q) return false;
      if (ui.contentScope === 'mine' && !s.mine && q) {
        // Still allow searching by ID/alias across My Work; if none in Mine, user can click All Calendar
        return false;
      }
      if (ui.contentStatus === 'scripted') {
        if (s.status !== 'scripted' && s.status !== 'idea') return false;
      } else if (ui.contentStatus === 'done') {
        if (s.status !== 'edited' && s.status !== 'ready' && s.status !== 'published' && s.status !== 'delivered') return false;
      } else if (ui.contentStatus !== 'all' && s.status !== ui.contentStatus) {
        return false;
      }
      if (sender !== 'all' && s.sender !== sender) return false;
      if (plat !== 'all') {
        const plats = Array.isArray(s.platforms) ? s.platforms : [s.platform];
        if (!plats.includes(plat)) return false;
      }
      if (q) {
        const aliases = Array.isArray(s.previousCodes) ? s.previousCodes.join(' ') : '';
        const hay = `${s.code} ${aliases} ${s.title} ${s.sender} ${s.platform} ${s.pillar || ''} ${s.productFocus || ''} ${s.campaign || ''} ${s.caption || ''} ${s.script} ${s.notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sort === 'active-first') {
        const oa = STATUS_META[a.status]?.order ?? 9;
        const ob = STATUS_META[b.status]?.order ?? 9;
        if (oa !== ob) return oa - ob;
        return (b.postDate || '0000').localeCompare(a.postDate || '0000') || a.code.localeCompare(b.code, undefined, { numeric: true });
      }
      if (sort === 'post-desc') return (b.postDate || '').localeCompare(a.postDate || '');
      if (sort === 'post-asc') return (a.postDate || '9999').localeCompare(b.postDate || '9999');
      if (sort === 'id-desc') return b.code.localeCompare(a.code, undefined, { numeric: true });
      if (sort === 'shoot-desc') return (b.shootDate || '').localeCompare(a.shootDate || '');
      if (sort === 'edit-desc') return (b.editDate || '').localeCompare(a.editDate || '');
      return a.code.localeCompare(b.code, undefined, { numeric: true });
    });
    return list;
  }

  function formatMonthTabLabel(monthKey) {
    if (!monthKey || !/^\d{4}-\d{2}$/.test(monthKey)) return 'All Months';
    const [y, m] = monthKey.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
  }

  function renderMonthTabs() {
    const container = $('monthTabsList');
    if (!container) return;
    const months = [...getUniqueMonths()].sort(); // chronological: Dec 2026, Jan 2027...
    const tabsHtml = months.map(m => {
      const mScripts = state.scripts.filter(s => s.month === m);
      const mineCount = mScripts.filter(s => s.mine).length;
      const active = ui.contentMonth === m;
      return `
        <button type="button" class="month-tab${active ? ' active' : ''}" role="tab" aria-selected="${active}" data-month-tab="${m}">
          ${mineCount > 0 ? '<span class="month-tab-mine-dot" title="Has items in My Work"></span>' : ''}
          <span>${escapeHtml(formatMonthTabLabel(m))}</span>
          <span class="month-tab-count">${mScripts.length}</span>
        </button>
      `;
    });
    const allActive = ui.contentMonth === 'all';
    tabsHtml.push(`
      <button type="button" class="month-tab${allActive ? ' active' : ''}" role="tab" aria-selected="${allActive}" data-month-tab="all">
        <span>All Months</span>
        <span class="month-tab-count">${state.scripts.length}</span>
      </button>
    `);
    container.innerHTML = tabsHtml.join('');
  }

  function renderContentView() {
    populateDynamicSelects();
    renderMonthTabs();
    $('sampleNoticeHint').textContent = state.scripts.some(s => s.code.startsWith('SNL-'))
      ? 'Dec 2026 & Jan 2027 TikTok Calendars linked — type e.g. shot 072 or switch month'
      : 'Click any Script ID to read, shoot, or log edits';

    const monthAll = state.scripts.filter(s => ui.contentMonth === 'all' || s.month === ui.contentMonth);
    const monthMine = monthAll.filter(s => s.mine);
    const scoped = ui.contentScope === 'mine' ? monthMine : monthAll;

    $('scopeMineCount').textContent = String(monthMine.length);
    $('scopeAllCount').textContent = String(monthAll.length);
    $('scopeMineBtn').classList.toggle('active', ui.contentScope === 'mine');
    $('scopeAllBtn').classList.toggle('active', ui.contentScope === 'all');
    $('scopeHelperText').textContent = ui.contentScope === 'mine'
      ? `Showing only your videos (${monthAll.length - monthMine.length} others hidden to keep things tidy).`
      : `Browsing full team TikTok Calendar (${monthAll.length} IDs). Type “shot 072” above to claim & log yours.`;
    const scripted = scoped.filter(s => s.status === 'scripted' || s.status === 'idea').length;
    const shot = scoped.filter(s => s.status === 'shot').length;
    const editing = scoped.filter(s => s.status === 'editing').length;
    const edited = scoped.filter(s => s.status === 'edited' || s.status === 'ready').length;
    const published = scoped.filter(s => s.status === 'published' || s.status === 'delivered').length;

    animatePop($('cntTotal'), scoped.length);
    $('cntMonthLabel').textContent = ui.contentMonth === 'all' ? 'All months' : formatMonthLabel(ui.contentMonth);
    animatePop($('cntScripted'), scripted);
    animatePop($('cntShot'), shot);
    animatePop($('cntEditing'), editing);
    animatePop($('cntDone'), edited + published);
    $('cntDeliveredNote').textContent = `${published} published`;

    // Sync active highlight on KPI cards & pills
    document.querySelectorAll('[data-pipeline-filter]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.pipelineFilter === ui.contentStatus);
    });
    document.querySelectorAll('.status-filter-pill').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.status === ui.contentStatus);
    });

    const hasFilters = Boolean($('contentSearchInput').value.trim()) ||
      ui.contentStatus !== 'all' ||
      $('contentSenderFilter').value !== 'all' ||
      $('contentPlatformFilter').value !== 'all';
    $('clearContentFiltersBtn').classList.toggle('hidden', !hasFilters);

    const list = getFilteredScripts();
    const container = $('contentListContainer');

    if (list.length === 0) {
      const otherMineMonths = ui.contentMonth !== 'all'
        ? Array.from(new Set(state.scripts.filter(s => s.mine && s.month !== ui.contentMonth).map(s => s.month))).sort()
        : [];
      const otherMineBtns = otherMineMonths.map(m => {
        const cnt = state.scripts.filter(s => s.mine && s.month === m).length;
        return `<button type="button" class="btn btn-purple" data-jump-month="${escapeHtml(m)}">View ${escapeHtml(formatMonthTabLabel(m))} (${cnt} saved) →</button>`;
      }).join('');
      container.innerHTML = ui.contentScope === 'mine' && monthMine.length === 0 && !hasFilters
        ? `<div class="empty-state">
            <h3 class="empty-title">${otherMineMonths.length ? `No My Work items in ${escapeHtml(formatMonthTabLabel(ui.contentMonth))} yet` : 'Your personal queue is clean &amp; ready'}</h3>
            <p class="empty-desc">${otherMineMonths.length
              ? `Your saved work is safe in ${otherMineMonths.map(m => `<strong>${escapeHtml(formatMonthTabLabel(m))}</strong>`).join(' & ')}. Click below to jump there, or browse all ${monthAll.length} IDs in this month.`
              : `All ${monthAll.length} team IDs are quietly indexed in the background. Just type something like <code>shot 072</code> or <code>edited 069</code> in the lightning bar above — Daylog Studio handles the rest and shows only <strong>your</strong> work here.`}</p>
            <div class="btn-group" style="justify-content:center">
              ${otherMineBtns}
              <button type="button" class="btn btn-primary" id="emptyTryCmdBtn">Try “shot 072”</button>
              <button type="button" class="btn btn-secondary" id="emptyBrowseAllBtn">Browse All Calendar (${monthAll.length})</button>
            </div>
          </div>`
        : (state.scripts.length === 0
          ? `<div class="empty-state">
              <h3 class="empty-title">No scripts in your content calendar yet</h3>
              <p class="empty-desc">Paste rows directly from your monthly Google Sheet, upload a CSV, or add a script manually.</p>
              <div class="btn-group" style="justify-content:center">
                <button type="button" class="btn btn-primary" id="emptyImportSheetBtn">Import from Google Sheet</button>
                <button type="button" class="btn btn-secondary" id="emptyLoadSampleBtn">Reload Dec Calendar</button>
              </div>
            </div>`
          : `<div class="empty-state">
              <h3 class="empty-title">No matching scripts ${ui.contentScope === 'mine' ? 'in My Work' : ''}</h3>
              <p class="empty-desc">${ui.contentScope === 'mine' ? 'Try switching to All Calendar to find team scripts, or clear filters.' : 'Try clearing filters or searching another Script ID.'}</p>
              <div class="btn-group" style="justify-content:center">
                ${ui.contentScope === 'mine' ? `<button type="button" class="btn btn-primary btn-sm" id="emptySwitchAllBtn">Search All Calendar (${monthAll.length})</button>` : ''}
                <button type="button" class="btn btn-secondary btn-sm" id="emptyClearContentBtn">Clear filters</button>
              </div>
            </div>`);
      $('emptyTryCmdBtn')?.addEventListener('click', () => {
        $('quickCmdInput').value = 'shot 072';
        renderQuickCmdLiveUI();
        $('quickCmdInput').focus();
      });
      container.querySelectorAll('[data-jump-month]').forEach(btn => {
        btn.addEventListener('click', () => {
          ui.contentMonth = btn.dataset.jumpMonth;
          $('contentMonthFilter').value = ui.contentMonth;
          saveUiPrefs();
          updateSyncUI();
          renderContentView();
        });
      });
      $('emptyBrowseAllBtn')?.addEventListener('click', () => { ui.contentScope = 'all'; saveUiPrefs(); renderContentView(); });
      $('emptySwitchAllBtn')?.addEventListener('click', () => { ui.contentScope = 'all'; saveUiPrefs(); renderContentView(); });
      $('emptyImportSheetBtn')?.addEventListener('click', () => { renderSyncModal(); openModal('syncModal'); });
      $('emptyLoadSampleBtn')?.addEventListener('click', reloadSampleData);
      $('emptyClearContentBtn')?.addEventListener('click', clearContentFilters);
      return;
    }

    if (ui.contentLayout === 'cards') {
      container.innerHTML = `
        <div class="scripts-card-grid">
          ${list.map((s, i) => `
            <article class="script-card stagger-item" style="--i:${i}">
              <div class="script-card-top">
                <button type="button" class="script-id-chip" data-open-reader="${escapeHtml(s.id)}">${escapeHtml(s.code)}</button>
                <span class="pipeline-badge ${escapeHtml(s.status)}"><span class="sdot ${escapeHtml(s.status)}"></span>${escapeHtml(STATUS_META[s.status].short)}</span>
              </div>
              <h3 class="script-card-title" data-open-reader="${escapeHtml(s.id)}">${escapeHtml(s.title)}</h3>
              <p class="script-card-snippet">${escapeHtml((s.script || s.notes || 'Click to open reader or add script content.').replace(/\[([^\]]+)\]/g, '[$1]'))}</p>
              <div class="script-card-meta">
                <span class="platform-pill">${escapeHtml(s.platform)}</span>
                <span class="sender-pill">${escapeHtml(s.sender)}</span>
                ${(() => {
                  const fc = getDriveFilesForScript(s).length;
                  return fc > 0 ? `<button type="button" class="drive-count-chip" data-open-reader-files="${escapeHtml(s.id)}" title="View tagged Drive files & raws">📁 ${fc} file${fc === 1 ? '' : 's'}</button>` : '';
                })()}
              </div>
              <div class="script-card-dates">
                <div><span class="scd-label">Shot</span><span class="scd-val">${s.shootDate ? escapeHtml(formatShortDate(s.shootDate)) : '—'}</span></div>
                <div><span class="scd-label">Edited</span><span class="scd-val">${s.editDate ? escapeHtml(formatShortDate(s.editDate)) : '—'}</span></div>
              </div>
              <div class="script-card-footer">
                <button type="button" class="btn btn-purple btn-xs" data-open-reader="${escapeHtml(s.id)}">Read Script</button>
                <div class="btn-group" style="gap:4px">
                  ${!s.shootDate && s.status !== 'published' ? `<button type="button" class="btn btn-rec btn-xs" data-quick-stage="shoot" data-id="${escapeHtml(s.id)}">● Shot</button>` : ''}
                  ${s.status !== 'edited' && s.status !== 'ready' && s.status !== 'published' && s.status !== 'delivered' ? `<button type="button" class="btn btn-secondary btn-xs" data-quick-stage="edited" data-id="${escapeHtml(s.id)}">Edited</button>` : ''}
                  <button type="button" class="action-btn" data-edit-script="${escapeHtml(s.id)}" title="Edit script">✎</button>
                </div>
              </div>
            </article>
          `).join('')}
        </div>
      `;
    } else {
      container.innerHTML = `
        <div class="card table-card">
          <div class="table-scroll">
            <table class="content-table">
              <thead>
                <tr>
                  <th>Content ID</th>
                  <th>Headline</th>
                  <th>Script Link</th>
                  <th>Status</th>
                  <th>Shot On</th>
                  <th>Edited On</th>
                  <th style="text-align:right">Actions</th>
                </tr>
              </thead>
              <tbody>
                ${list.map((s, i) => `
                  <tr class="stagger-item" style="--i:${i}">
                    <td>
                      <button type="button" class="script-id-chip" data-open-reader="${escapeHtml(s.id)}" title="Open Script Reader">${escapeHtml(s.code)}</button>
                      ${s.previousCodes?.length ? `<div class="field-sub-hint">was ${escapeHtml(s.previousCodes[s.previousCodes.length - 1])}</div>` : ''}
                    </td>
                    <td>
                      <div class="cell-title-wrap">
                        <span class="cell-title" data-open-reader="${escapeHtml(s.id)}">${escapeHtml(s.title)}</span>
                        ${(() => {
                          const fc = getDriveFilesForScript(s).length;
                          return fc > 0 ? `<div class="cell-sub"><button type="button" class="drive-count-chip" data-open-reader-files="${escapeHtml(s.id)}" title="View tagged Drive files & raws">📁 ${fc} tagged file${fc === 1 ? '' : 's'}</button></div>` : '';
                        })()}
                      </div>
                    </td>
                    <td>
                      ${s.scriptLink
                        ? `<a class="entry-link" href="${escapeHtml(safeUrl(s.scriptLink) || '#')}" target="_blank" rel="noopener noreferrer">Open Doc ↗</a>`
                        : `<span class="date-cell-empty">—</span>`}
                    </td>
                    <td><span class="pipeline-badge ${escapeHtml(s.status)}"><span class="sdot ${escapeHtml(s.status)}"></span>${escapeHtml(STATUS_META[s.status].short)}</span></td>
                    <td>${s.shootDate
                      ? `<button type="button" class="date-cell-btn" data-jump-date="${escapeHtml(s.shootDate)}" title="Open Daily Log for this date">${escapeHtml(formatShortDate(s.shootDate))}${s.shootTime ? ` <span style="color:var(--text-tertiary)">${escapeHtml(formatDisplayTime(s.shootTime))}</span>` : ''}</button>`
                      : `<span class="date-cell-empty">—</span>`}</td>
                    <td>${s.editDate
                      ? `<button type="button" class="date-cell-btn" data-jump-date="${escapeHtml(s.editDate)}" title="Open Daily Log for this date">${escapeHtml(formatShortDate(s.editDate))}${s.editTime ? ` <span style="color:var(--text-tertiary)">${escapeHtml(formatDisplayTime(s.editTime))}</span>` : ''}</button>`
                      : `<span class="date-cell-empty">—</span>`}</td>
                    <td style="text-align:right">
                      <div class="table-actions-cell">
                        <button type="button" class="btn btn-purple btn-xs" data-open-reader="${escapeHtml(s.id)}">${s.script || s.scriptDocId ? 'Script' : 'Open'}</button>
                        ${!s.shootDate && s.status !== 'published' ? `<button type="button" class="btn btn-rec btn-xs" data-quick-stage="shoot" data-id="${escapeHtml(s.id)}" title="Mark Shot Today">Shot</button>` : ''}
                        ${s.status !== 'edited' && s.status !== 'ready' && s.status !== 'published' && s.status !== 'delivered' ? `<button type="button" class="btn btn-secondary btn-xs" data-quick-stage="edited" data-id="${escapeHtml(s.id)}" title="Mark Edited Today">Edited</button>` : ''}
                        <button type="button" class="action-btn" data-edit-script="${escapeHtml(s.id)}" title="Edit script details" aria-label="Edit script">
                          <svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M13.5 3.5l3 3L7 16H4v-3l9.5-9.5z"/></svg>
                        </button>
                      </div>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }
  }

  function clearContentFilters() {
    $('contentSearchInput').value = '';
    ui.contentStatus = 'all';
    $('contentSenderFilter').value = 'all';
    $('contentPlatformFilter').value = 'all';
    renderContentView();
  }

  /* ==================== SCRIPT STAGE TRANSITIONS ==================== */
  function setScriptStage(scriptId, stage) {
    const s = getScriptById(scriptId);
    if (!s) return;
    const today = todayKey();
    const nowTime = currentTimeHHMM();
    s.mine = true;

    if (stage === 'shoot') {
      s.shootDate = today;
      s.shootTime = nowTime;
      if (s.status === 'idea' || s.status === 'scripted') s.status = 'shot';
      s.updatedAt = Date.now();
      queueReportEvent({
        date: today, scriptId: s.code, title: `Shot: ${s.title}`, type: 'shoot',
        status: 'Shot', sender: s.sender, notes: s.notes, link: s.link
      });
      showToast(`● ${s.code} marked Shot (${formatShortDate(today)})`);
    } else if (stage === 'editing') {
      s.status = 'editing';
      s.updatedAt = Date.now();
      queueReportEvent({
        date: today, scriptId: s.code, title: `Started editing: ${s.title}`, type: 'edit',
        status: 'Editing', sender: s.sender, notes: s.notes, link: s.link
      });
      showToast(`${s.code} moved to Editing`);
    } else if (stage === 'edited') {
      s.editDate = today;
      s.editTime = nowTime;
      s.status = 'edited';
      s.updatedAt = Date.now();
      queueReportEvent({
        date: today, scriptId: s.code, title: `Edited: ${s.title}`, type: 'edit',
        status: 'Edited', sender: s.sender, durationMin: s.durationMin || '', notes: s.notes, link: s.link
      });
      showToast(`✓ ${s.code} marked Edited (${formatShortDate(today)})`);
    } else if (stage === 'ready') {
      s.status = 'ready';
      s.updatedAt = Date.now();
      queueReportEvent({
        date: today, scriptId: s.code, title: `Ready to Post: ${s.title}`, type: 'edit',
        status: 'Ready to Post', sender: s.sender, notes: s.notes, link: s.finalVideoLink || s.link
      });
      showToast(`${s.code} marked Ready to Post`);
    } else if (stage === 'published' || stage === 'delivered') {
      s.deliveredDate = today;
      s.status = 'published';
      s.updatedAt = Date.now();
      queueReportEvent({
        date: today, scriptId: s.code, title: `Published: ${s.title}`, type: 'general',
        status: 'Published', sender: s.sender, notes: s.notes, link: s.publishedUrl || s.finalVideoLink || s.link
      });
      showToast(`${s.code} marked Published`);
    }

    saveState();
    if (ui.view === 'content') renderContentView();
    if (ui.view === 'daily') renderDailyView();
    if (ui.view === 'insights') renderInsightsView();
    if (ui.view === 'reports') renderReportsView();
    if (ui.readerScriptId === s.id && !$('readerModal').classList.contains('hidden')) {
      renderReaderModal(s.id);
    }
  }

  /* ==================== SCRIPT READER & TELEPROMPTER ==================== */
  function openReaderModal(scriptId) {
    const s = getScriptById(scriptId);
    if (!s) return;
    ui.readerScriptId = s.id;
    stopTeleprompter();
    renderReaderModal(s.id);
    $('readerScriptViewport').scrollTop = 0;
    openModal('readerModal');
  }

  function setReaderMode(mode) {
    const s = getScriptById(ui.readerScriptId);
    const hasDoc = Boolean(s && s.scriptDocId);
    const useDoc = mode === 'doc' && hasDoc;
    document.querySelectorAll('[data-reader-mode]').forEach(b => b.classList.toggle('active', b.dataset.readerMode === (useDoc ? 'doc' : 'text')));
    $('readerScriptViewport').classList.toggle('hidden', useDoc);
    $('readerDocViewport').classList.toggle('hidden', !useDoc);
    $('tpPlayBtn').classList.toggle('hidden', useDoc);
    $('tpResetBtn').classList.toggle('hidden', useDoc);
    $('tpSpeedWrap').classList.toggle('hidden', useDoc);
    $('tpFontDownBtn').classList.toggle('hidden', useDoc);
    $('tpFontSizeLabel').classList.toggle('hidden', useDoc);
    $('tpFontUpBtn').classList.toggle('hidden', useDoc);
    if (useDoc) {
      stopTeleprompter();
      const targetSrc = `https://docs.google.com/document/d/${s.scriptDocId}/preview`;
      if ($('readerDocIframe').getAttribute('src') !== targetSrc) {
        $('readerDocIframe').setAttribute('src', targetSrc);
      }
    }
  }

  function renderReaderModal(scriptId) {
    const s = getScriptById(scriptId);
    if (!s) return;
    $('readerIdBadge').textContent = s.code;
    const aliasEl = $('readerAliasBadge');
    if (s.previousCodes && s.previousCodes.length > 0) {
      aliasEl.textContent = `was ${s.previousCodes.join(', ')}`;
      aliasEl.classList.remove('hidden');
    } else {
      aliasEl.classList.add('hidden');
    }
    $('readerStatusBadge').textContent = STATUS_META[s.status]?.short || s.status;
    $('readerStatusBadge').className = `pipeline-badge ${s.status}`;
    $('readerPlatformBadge').textContent = 'TikTok Calendar';
    $('readerSenderBadge').textContent = s.sender;
    $('readerTitle').textContent = s.title;

    $('readerReceivedDate').textContent = s.postDate ? formatShortDate(s.postDate) : (s.receivedDate ? formatShortDate(s.receivedDate) : '—');
    $('readerShootDate').textContent = s.shootDate ? `${formatShortDate(s.shootDate)}${s.shootTime ? ' · ' + formatDisplayTime(s.shootTime) : ''}` : 'Not shot yet';
    $('readerEditDate').textContent = s.editDate ? `${formatShortDate(s.editDate)}${s.editTime ? ' · ' + formatDisplayTime(s.editTime) : ''}` : 'Not edited yet';
    $('readerDeliveredDate').textContent = s.sender || '—';

    const body = $('readerScriptBody');
    body.style.fontSize = `${state.settings.readerFontSize}px`;
    $('tpFontSizeLabel').textContent = `${state.settings.readerFontSize}px`;
    body.innerHTML = s.script
      ? formatScriptWithCues(s.script)
      : (s.scriptDocId
        ? '<p style="color:var(--text-secondary)">Switch to the <strong>Google Doc</strong> tab above (or click <strong>Open Script Link ↗</strong>) to read the full script.</p>'
        : formatScriptWithCues(''));

    $('readerDocModeBtn').classList.toggle('hidden', !s.scriptDocId);
    setReaderMode(s.script ? 'text' : (s.scriptDocId ? 'doc' : 'text'));

    $('readerNotesWrap').innerHTML = s.notes
      ? `<strong>Notes:</strong> ${escapeHtml(s.notes)}`
      : '<span style="color:var(--text-tertiary)">No shoot or editor notes attached.</span>';

    const docHref = safeUrl(s.scriptLink);
    $('readerDocLink').classList.toggle('hidden', !docHref);
    if (docHref) $('readerDocLink').href = docHref;

    renderReaderFiles(s);
  }

  function renderReaderFiles(script) {
    const listEl = $('readerFilesList');
    const countEl = $('readerFilesCount');
    if (!listEl || !countEl || !script) return;
    const files = getDriveFilesForScript(script);
    countEl.textContent = String(files.length);
    if (files.length === 0) {
      listEl.innerHTML = '<span class="reader-files-empty">No Drive raws or files tagged for this ID yet. Click “+ Tag Drive Link” to attach raw folders, VO, B-roll, or drafts.</span>';
      return;
    }
    listEl.innerHTML = files.map(f => {
      const href = safeUrl(f.url) || '#';
      return `
        <div class="reader-file-item">
          <div class="reader-file-item-left">
            <span class="drive-tag-badge ${escapeHtml(f.tag)}">${escapeHtml(DRIVE_TAG_META[f.tag].short)}</span>
            <span class="drive-kind-chip">${escapeHtml(detectDriveKind(f.url))}</span>
            <span class="reader-file-item-label">${escapeHtml(f.label)}</span>
            ${f.note ? `<span class="reader-file-item-note">· ${escapeHtml(f.note)}</span>` : ''}
          </div>
          <div class="btn-group" style="gap:4px">
            <a href="${escapeHtml(href)}" class="btn btn-secondary btn-xs" target="_blank" rel="noopener noreferrer">Open ↗</a>
            <button type="button" class="action-btn" data-copy-drive-url="${escapeHtml(f.url)}" title="Copy Drive link">⧉</button>
            <button type="button" class="action-btn" data-edit-drive-file="${escapeHtml(f.id)}" title="Edit tag or note">✎</button>
            <button type="button" class="action-btn delete" data-delete-drive-file="${escapeHtml(f.id)}" title="Remove Drive link">×</button>
          </div>
        </div>
      `;
    }).join('');
  }

  /* ==================== DRIVE FILES & RAWS VAULT ==================== */
  function createDriveFile({ scriptCode = '', url = '', tag = 'raw', label = '', note = '' }) {
    const cleanTag = normalizeDriveTag(tag);
    const item = {
      id: generateId(),
      scriptCode: String(scriptCode || '').trim().toUpperCase(),
      url: String(url || '').trim(),
      tag: cleanTag,
      label: String(label || '').trim() || extractDriveLabel(url, cleanTag),
      note: String(note || '').trim(),
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
    state.driveFiles.unshift(item);
    return item;
  }

  function renderFilesView() {
    populateDynamicSelects();
    const total = state.driveFiles.length;
    const rawCount = state.driveFiles.filter(f => f.tag === 'raw').length;
    const linkedCount = state.driveFiles.filter(f => Boolean(f.scriptCode)).length;
    const sharedCount = total - linkedCount;

    animatePop($('filesTotalCount'), total);
    animatePop($('filesRawCount'), rawCount);
    animatePop($('filesLinkedCount'), linkedCount);
    animatePop($('filesSharedCount'), sharedCount);

    document.querySelectorAll('[data-file-tag]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.fileTag === ui.fileTagFilter);
    });
    if ($('filesLinkFilter')) $('filesLinkFilter').value = ui.fileLinkFilter;

    const q = ($('filesSearchInput')?.value || '').trim().toLowerCase();
    const hasFilters = Boolean(q) || ui.fileTagFilter !== 'all' || ui.fileLinkFilter !== 'all';
    $('clearFilesFiltersBtn')?.classList.toggle('hidden', !hasFilters);

    const list = state.driveFiles.filter(f => {
      if (ui.fileTagFilter !== 'all' && f.tag !== ui.fileTagFilter) return false;
      if (ui.fileLinkFilter === 'linked' && !f.scriptCode) return false;
      if (ui.fileLinkFilter === 'shared' && f.scriptCode) return false;
      if (q) {
        const linked = f.scriptCode ? getScriptByCode(f.scriptCode) : null;
        const hay = `${f.label} ${f.note} ${f.url} ${f.scriptCode} ${DRIVE_TAG_META[f.tag].label} ${linked ? linked.title : ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));

    const container = $('driveFilesContainer');
    if (!container) return;

    if (list.length === 0) {
      container.innerHTML = `<div class="empty-state">
        <h3 class="empty-title">${hasFilters ? 'No matching Drive files' : 'No Drive files or raws tagged yet'}</h3>
        <p class="empty-desc">${hasFilters ? 'Try clearing filters or searching another keyword.' : 'Paste any Google Drive raw folder, clip, VO, LUT, or draft link above to tag it and keep notes attached to your Script IDs.'}</p>
        ${hasFilters ? '<button type="button" class="btn btn-secondary btn-sm" id="emptyClearFilesBtn">Clear filters</button>' : ''}
      </div>`;
      $('emptyClearFilesBtn')?.addEventListener('click', () => {
        $('filesSearchInput').value = '';
        ui.fileTagFilter = 'all';
        ui.fileLinkFilter = 'all';
        renderFilesView();
      });
      return;
    }

    container.innerHTML = `
      <div class="drive-files-grid">
        ${list.map((f, i) => {
          const href = safeUrl(f.url) || '#';
          const linked = f.scriptCode ? getScriptByCode(f.scriptCode) : null;
          const dateLabel = formatShortDate(toDateKey(new Date(f.createdAt || Date.now())));
          return `
            <article class="drive-file-card stagger-item" style="--i:${i}">
              <div class="drive-file-top">
                <div class="drive-file-badges">
                  <span class="drive-tag-badge ${escapeHtml(f.tag)}"><span class="dtag-dot ${escapeHtml(f.tag)}"></span>${escapeHtml(DRIVE_TAG_META[f.tag].short)}</span>
                  <span class="drive-kind-chip">${escapeHtml(detectDriveKind(f.url))}</span>
                </div>
                ${f.scriptCode
                  ? (linked
                    ? `<button type="button" class="script-id-chip" style="padding:2px 7px;font-size:10.5px" data-open-reader="${escapeHtml(linked.id)}" title="${escapeHtml(linked.title)}">${escapeHtml(f.scriptCode)}</button>`
                    : `<span class="script-id-chip" style="padding:2px 7px;font-size:10.5px">${escapeHtml(f.scriptCode)}</span>`)
                  : '<span class="sender-pill" style="font-size:10.5px">Shared</span>'}
              </div>
              <h3 class="drive-file-title">${escapeHtml(f.label)}</h3>
              ${f.note ? `<p class="drive-file-note">${escapeHtml(f.note)}</p>` : ''}
              <div class="drive-file-url" title="${escapeHtml(f.url)}">${escapeHtml(f.url)}</div>
              <div class="drive-file-footer">
                <span class="muted-meta">${escapeHtml(dateLabel)}</span>
                <div class="btn-group" style="gap:4px">
                  <a href="${escapeHtml(href)}" class="btn btn-primary btn-xs" target="_blank" rel="noopener noreferrer">Open ↗</a>
                  <button type="button" class="btn btn-secondary btn-xs" data-copy-drive-url="${escapeHtml(f.url)}" title="Copy Drive link">Copy</button>
                  <button type="button" class="action-btn" data-edit-drive-file="${escapeHtml(f.id)}" title="Edit label, tag, or note">✎</button>
                  <button type="button" class="action-btn delete" data-delete-drive-file="${escapeHtml(f.id)}" title="Delete tag">
                    <svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 6h11M8 6V4h4v2M6 6l.8 10h6.4L14 6"/></svg>
                  </button>
                </div>
              </div>
            </article>
          `;
        }).join('')}
      </div>
    `;
  }

  function openDriveFileModal(fileId) {
    const f = state.driveFiles.find(x => x.id === fileId);
    if (!f) return;
    populateDynamicSelects();
    $('driveEditId').value = f.id;
    $('driveEditUrl').value = f.url;
    $('driveEditLabel').value = f.label;
    $('driveEditTag').value = f.tag;
    $('driveEditScript').value = f.scriptCode || '';
    $('driveEditNote').value = f.note || '';
    openModal('driveFileModal');
  }

  function saveDriveFileEdit(e) {
    e.preventDefault();
    const id = $('driveEditId').value;
    const f = state.driveFiles.find(x => x.id === id);
    if (!f) return;
    const url = $('driveEditUrl').value.trim();
    if (!safeUrl(url)) { showToast('⚠ Enter a valid https:// Drive URL.'); return; }
    f.url = url;
    f.label = $('driveEditLabel').value.trim() || extractDriveLabel(url, $('driveEditTag').value);
    f.tag = normalizeDriveTag($('driveEditTag').value);
    f.scriptCode = $('driveEditScript').value || '';
    f.note = $('driveEditNote').value.trim();
    f.updatedAt = Date.now();
    saveState();
    closeModal('driveFileModal');
    if (ui.view === 'files') renderFilesView();
    if (ui.view === 'content') renderContentView();
    if (ui.readerScriptId && !$('readerModal').classList.contains('hidden')) {
      const s = getScriptById(ui.readerScriptId);
      if (s) renderReaderFiles(s);
    }
    showToast(`Updated “${f.label}”`);
  }

  function deleteDriveFile(fileId) {
    const idx = state.driveFiles.findIndex(x => x.id === fileId);
    if (idx === -1) return;
    const [removed] = state.driveFiles.splice(idx, 1);
    ui.lastDeletedFile = { item: removed, index: idx };
    saveState();
    if (ui.view === 'files') renderFilesView();
    if (ui.view === 'content') renderContentView();
    if (ui.readerScriptId && !$('readerModal').classList.contains('hidden')) {
      const s = getScriptById(ui.readerScriptId);
      if (s) renderReaderFiles(s);
    }
    showToast(`Removed “${removed.label.slice(0, 28)}”`, 'Undo', () => {
      if (!ui.lastDeletedFile) return;
      state.driveFiles.splice(Math.min(ui.lastDeletedFile.index, state.driveFiles.length), 0, ui.lastDeletedFile.item);
      ui.lastDeletedFile = null;
      saveState();
      if (ui.view === 'files') renderFilesView();
      if (ui.view === 'content') renderContentView();
      if (ui.readerScriptId && !$('readerModal').classList.contains('hidden')) {
        const s = getScriptById(ui.readerScriptId);
        if (s) renderReaderFiles(s);
      }
    });
  }

  function stepReaderScript(delta) {
    const list = getFilteredScripts();
    const pool = list.length > 0 ? list : state.scripts;
    if (pool.length <= 1) return;
    const idx = pool.findIndex(s => s.id === ui.readerScriptId);
    const nextIdx = (idx + delta + pool.length) % pool.length;
    openReaderModal(pool[nextIdx].id);
  }

  function startTeleprompter() {
    if (ui.tpRunning) return;
    ui.tpRunning = true;
    ui.tpLastTs = performance.now();
    ui.tpAccum = 0;
    $('tpPlayBtn').textContent = '❚❚ Pause';

    const step = ts => {
      if (!ui.tpRunning) return;
      const vp = $('readerScriptViewport');
      const dt = (ts - ui.tpLastTs) / 1000;
      ui.tpLastTs = ts;
      const pxPerSec = Number($('tpSpeedRange').value) * 14;
      ui.tpAccum += pxPerSec * dt;
      if (ui.tpAccum >= 1) {
        const inc = Math.floor(ui.tpAccum);
        vp.scrollTop += inc;
        ui.tpAccum -= inc;
      }
      if (vp.scrollTop + vp.clientHeight >= vp.scrollHeight - 2) {
        stopTeleprompter();
        return;
      }
      ui.tpRaf = requestAnimationFrame(step);
    };
    ui.tpRaf = requestAnimationFrame(step);
  }

  function stopTeleprompter() {
    ui.tpRunning = false;
    if (ui.tpRaf) cancelAnimationFrame(ui.tpRaf);
    ui.tpRaf = null;
    if ($('tpPlayBtn')) $('tpPlayBtn').textContent = '▶ Auto-scroll';
  }

  function toggleTeleprompter() {
    if (ui.tpRunning) stopTeleprompter();
    else startTeleprompter();
  }

  /* ==================== SCRIPT ADD / EDIT MODAL ==================== */
  function openScriptModal(scriptId = null) {
    populateDynamicSelects();
    const isEdit = Boolean(scriptId);
    const s = isEdit ? getScriptById(scriptId) : null;
    $('scriptModalTitle').textContent = isEdit ? `Edit ${s.code}` : 'New Script';
    $('scriptDeleteBtn').classList.toggle('hidden', !isEdit);
    $('scriptRenameNotice').classList.toggle('hidden', !isEdit);
    const aliasHint = $('scriptAliasHint');
    if (s && s.previousCodes && s.previousCodes.length > 0) {
      aliasHint.textContent = `was: ${s.previousCodes.join(', ')}`;
      aliasHint.classList.remove('hidden');
    } else {
      aliasHint.classList.add('hidden');
    }

    const defMonth = ui.contentMonth !== 'all' ? ui.contentMonth : toMonthKey(todayKey());
    $('scriptInternalId').value = s ? s.id : '';
    $('scriptCode').value = s ? s.code : suggestNextScriptCode(defMonth);
    $('scriptMonth').value = s ? s.month : defMonth;
    $('scriptStatus').value = s ? s.status : 'scripted';
    $('scriptTitle').value = s ? s.title : '';
    $('scriptSender').value = s ? s.sender : (state.settings.senders[0] || 'Content Writer');
    $('scriptPlatform').value = s ? s.platform : 'Reel';
    $('scriptReceived').value = s ? s.receivedDate : todayKey();
    $('scriptShootDate').value = s ? s.shootDate : '';
    $('scriptShootTime').value = s ? s.shootTime : '';
    $('scriptEditDate').value = s ? s.editDate : '';
    $('scriptEditTime').value = s ? s.editTime : '';
    $('scriptDeliveredDate').value = s ? s.deliveredDate : '';
    $('scriptLink').value = s ? s.link : '';
    $('scriptText').value = s ? s.script : '';
    $('scriptNotes').value = s ? s.notes : '';

    openModal('scriptModal');
    setTimeout(() => $('scriptTitle').focus(), 40);
  }

  function saveScriptForm(e) {
    e.preventDefault();
    const internalId = $('scriptInternalId').value;
    const code = $('scriptCode').value.trim().toUpperCase();
    const title = $('scriptTitle').value.trim();
    if (!code || !title) return;

    const dup = state.scripts.find(x => x.code.toUpperCase() === code && x.id !== internalId);
    if (dup) {
      showToast(`Script ID ${code} already exists.`);
      $('scriptCode').focus();
      return;
    }

    const payload = {
      code,
      month: $('scriptMonth').value || toMonthKey(todayKey()),
      status: $('scriptStatus').value || 'scripted',
      title,
      sender: $('scriptSender').value || state.settings.senders[0] || 'Content Writer',
      platform: $('scriptPlatform').value || 'Reel',
      receivedDate: $('scriptReceived').value || '',
      shootDate: $('scriptShootDate').value || '',
      shootTime: $('scriptShootTime').value || '',
      editDate: $('scriptEditDate').value || '',
      editTime: $('scriptEditTime').value || '',
      deliveredDate: $('scriptDeliveredDate').value || '',
      link: $('scriptLink').value.trim(),
      script: $('scriptText').value,
      notes: $('scriptNotes').value.trim(),
      updatedAt: Date.now()
    };

    if (internalId) {
      const target = getScriptById(internalId);
      if (target) {
        const oldCode = target.code;
        const renamed = oldCode !== code;
        if (renamed) {
          target.previousCodes = Array.from(new Set([...(target.previousCodes || []), oldCode]));
          let updatedLogs = 0;
          state.entries.forEach(en => {
            if (en.scriptId && en.scriptId.toUpperCase() === oldCode.toUpperCase()) {
              en.scriptId = code;
              en.updatedAt = Date.now();
              updatedLogs++;
            }
          });
          state.driveFiles.forEach(df => {
            if (df.scriptCode && df.scriptCode.toUpperCase() === oldCode.toUpperCase()) {
              df.scriptCode = code;
              df.updatedAt = Date.now();
            }
          });
          if (state.timer.scriptCode && state.timer.scriptCode.toUpperCase() === oldCode.toUpperCase()) {
            state.timer.scriptCode = code;
            updateTimerUI();
          }
          queueReportEvent({
            date: todayKey(), scriptId: code, previousScriptId: oldCode,
            title: `Renamed Script ID: ${oldCode} → ${code} (${title})`,
            type: 'general', status: 'ID Changed', sender: payload.sender,
            notes: `Updated ${updatedLogs} linked log(s); old ID kept in history.`
          });
          showToast(`Renamed ${oldCode} → ${code} (${updatedLogs} log${updatedLogs === 1 ? '' : 's'} synced)`);
        } else {
          showToast(`Updated ${code}`);
        }
        Object.assign(target, payload);
      }
    } else {
      state.scripts.push({ id: generateId(), previousCodes: [], durationMin: 0, ...payload, createdAt: Date.now() });
      state.settings.isSample = false;
      queueReportEvent({
        date: payload.receivedDate || todayKey(), scriptId: code, title: `Added script: ${title}`,
        type: 'general', status: STATUS_META[payload.status].short, sender: payload.sender,
        notes: payload.notes, link: payload.link, category: 'Content'
      });
      showToast(`Added ${code}`);
    }

    saveState();
    closeModal('scriptModal');
    renderContentView();
    if (ui.view === 'daily') renderDailyView();
    if (ui.readerScriptId === internalId && !$('readerModal').classList.contains('hidden')) {
      renderReaderModal(internalId);
    }
  }

  function deleteScriptById(id) {
    const idx = state.scripts.findIndex(s => s.id === id);
    if (idx === -1) return;
    const [removed] = state.scripts.splice(idx, 1);
    saveState();
    closeModal('scriptModal');
    closeModal('readerModal');
    renderContentView();
    showToast(`Removed ${removed.code}`);
  }

  /* ==================== GOOGLE SHEETS TSV / CSV IMPORT ==================== */
  function parseDelimited(text, delimiter) {
    const rows = [];
    let row = [];
    let cell = '';
    let inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      const next = text[i + 1];
      if (ch === '"') {
        if (inQuotes && next === '"') { cell += '"'; i++; }
        else inQuotes = !inQuotes;
      } else if (ch === delimiter && !inQuotes) {
        row.push(cell);
        cell = '';
      } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
        if (ch === '\r' && next === '\n') i++;
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
    row.push(cell);
    if (row.some(c => c.trim() !== '')) rows.push(row);
    return rows;
  }

  function normalizeDateInput(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const dmy = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})$/);
    if (dmy) {
      const y = Number(dmy[3]) < 100 ? 2000 + Number(dmy[3]) : Number(dmy[3]);
      return `${String(y).padStart(4, '0')}-${String(Number(dmy[2])).padStart(2, '0')}-${String(Number(dmy[1])).padStart(2, '0')}`;
    }
    const dt = new Date(s);
    if (!isNaN(dt.getTime())) return toDateKey(dt);
    return '';
  }

  function normalizeStatusInput(raw, hasShoot, hasEdit) {
    const s = String(raw || '').toLowerCase().trim();
    if (s.includes('publish') || s.includes('deliver') || s.includes('posted')) return 'published';
    if (s.includes('ready to post') || s === 'ready') return 'ready';
    if (s.includes('edited') || s.includes('final')) return 'edited';
    if (s.includes('editing') || s.includes('cutting') || s.includes('progress')) return 'editing';
    if (s.includes('shot') || s.includes('film') || s.includes('record')) return 'shot';
    if (s.includes('script')) return 'scripted';
    if (s.includes('idea')) return 'idea';
    if (hasEdit) return 'edited';
    if (hasShoot) return 'shot';
    return 'scripted';
  }

  function mapRowObjectToScript(obj, defaultMonth) {
    const get = keys => {
      for (const k of keys) {
        for (const [hk, hv] of Object.entries(obj)) {
          if (hk.includes(k) && String(hv || '').trim() !== '') return String(hv).trim();
        }
      }
      return '';
    };
    const code = get(['content id', 'script id', 'id', 'code']).toUpperCase();
    const title = get(['content topic', 'headline', 'title', 'hook', 'topic', 'name']);
    if (!code && !title) return null;
    const shootDate = normalizeDateInput(get(['shoot date', 'shot date']));
    const editDate = normalizeDateInput(get(['edit date', 'edited date']));
    const postDate = normalizeDateInput(get(['date', 'received']));
    const deliveredDate = normalizeDateInput(get(['delivered', 'posted', 'published']));
    const slink = get(['script link']);
    const docMatch = slink.match(/\/document\/d\/([a-zA-Z0-9_-]+)/);
    const monthVal = get(['month']);
    const month = /^\d{4}-\d{2}$/.test(monthVal) ? monthVal : (defaultMonth || toMonthKey(postDate || todayKey()));
    return {
      code: code || suggestNextScriptCode(month),
      month,
      title: title || code,
      sender: get(['creator', 'sent by', 'sender', 'writer', 'manager', 'from', 'owner']) || state.settings.senders[0] || 'DME',
      platform: get(['platform', 'format', 'channel']) || 'TikTok',
      platforms: [get(['platform', 'format', 'channel']) || 'TikTok'],
      pillar: get(['pillar']),
      productFocus: get(['product focus']),
      campaign: get(['campaign']),
      cta: get(['cta']),
      status: normalizeStatusInput(get(['status', 'stage']), Boolean(shootDate), Boolean(editDate)),
      postDate,
      postingTime: get(['posting time']),
      receivedDate: postDate || todayKey(),
      shootDate,
      shootTime: '',
      editDate,
      editTime: '',
      deliveredDate,
      scriptLink: slink.startsWith('http') ? slink : '',
      scriptDocId: docMatch ? docMatch[1] : '',
      finalVideoLink: get(['final video link']).startsWith('http') ? get(['final video link']) : '',
      publishedUrl: get(['published tiktok url']).startsWith('http') ? get(['published tiktok url']) : '',
      caption: get(['caption']),
      hashtags: get(['hashtag']),
      script: get(['script', 'body', 'copy']),
      notes: get(['notes', 'remark', 'gear', 'feedback']),
      link: get(['final video link', 'link', 'url', 'drive', 'sheet'])
    };
  }

  function parseSheetText(text, forcedMonth = null) {
    const clean = text.trim();
    if (!clean) return [];
    const firstLine = clean.split(/\r?\n/)[0];
    const delim = firstLine.includes('\t') ? '\t' : ',';
    const rows = parseDelimited(clean, delim);
    if (rows.length < 2) return [];
    const headers = rows[0].map(h => String(h).trim().toLowerCase());
    const defMonth = forcedMonth || $('importDefaultMonth').value || toMonthKey(todayKey());
    return rows.slice(1)
      .filter(r => r.some(c => String(c).trim() !== ''))
      .map(r => {
        const obj = {};
        headers.forEach((h, i) => { obj[h] = r[i] ?? ''; });
        return mapRowObjectToScript(obj, defMonth);
      })
      .filter(Boolean);
  }

  function upsertScripts(incoming, keepLocalDates = true) {
    let added = 0, updated = 0;
    const now = Date.now();
    for (const row of incoming) {
      const existing = getScriptByCode(row.code);
      if (existing) {
        existing.title = row.title || existing.title;
        existing.sender = row.sender || existing.sender;
        existing.platform = row.platform || existing.platform;
        existing.month = row.month || existing.month;
        if (row.script) existing.script = row.script;
        if (row.notes) existing.notes = row.notes;
        if (row.link) existing.link = row.link;
        if (!keepLocalDates) {
          if (row.shootDate) existing.shootDate = row.shootDate;
          if (row.editDate) existing.editDate = row.editDate;
          if (row.deliveredDate) existing.deliveredDate = row.deliveredDate;
          existing.status = row.status;
        }
        existing.updatedAt = now;
        updated++;
      } else {
        state.scripts.push({ id: generateId(), durationMin: 0, ...row, createdAt: now, updatedAt: now });
        added++;
      }
      if (row.sender && !state.settings.senders.includes(row.sender)) {
        state.settings.senders.push(row.sender);
      }
    }
    state.settings.isSample = false;
    return { added, updated };
  }

  function openImportSheetModal() {
    $('importDefaultMonth').value = ui.contentMonth !== 'all' ? ui.contentMonth : toMonthKey(todayKey());
    $('publishedCsvUrlInput').value = state.sheets.publishedCsvUrl;
    ui.parsedSheetRows = [];
    renderSheetImportPreview([]);
    openModal('importSheetModal');
  }

  function renderSheetImportPreview(rows) {
    ui.parsedSheetRows = rows;
    $('confirmSheetImportBtn').disabled = rows.length === 0;
    $('importSheetPreviewWrap').classList.toggle('hidden', rows.length === 0);
    if (rows.length === 0) return;
    $('importSheetPreviewTitle').textContent = `${rows.length} script${rows.length === 1 ? '' : 's'} detected`;
    $('importSheetPreviewTable').innerHTML = `
      <thead><tr><th>ID</th><th>Title</th><th>Sent By</th><th>Status</th><th>Script</th></tr></thead>
      <tbody>
        ${rows.slice(0, 15).map(r => `
          <tr>
            <td class="mono">${escapeHtml(r.code)}</td>
            <td>${escapeHtml(r.title.slice(0, 32))}</td>
            <td>${escapeHtml(r.sender)}</td>
            <td>${escapeHtml(STATUS_META[r.status].short)}</td>
            <td>${r.script ? `${r.script.length} chars` : '—'}</td>
          </tr>
        `).join('')}
      </tbody>
    `;
  }

  /* ==================== RENDER: DAILY LOG VIEW ==================== */
  function renderDailyView() {
    populateDynamicSelects();
    const combined = buildCombinedTimeline();
    const statsMap = computeDailyStatsMap(combined);
    const streaks = computeStreaks(statsMap);
    const key = ui.selectedDate;
    const rel = getRelativeLabel(key);

    $('dateRelativeBadge').textContent = rel.text;
    $('dateRelativeBadge').className = `relative-badge ${rel.kind}`;
    $('selectedDateHeading').textContent = formatLongDate(key);
    $('datePickerInput').value = key;
    $('todayBtn').disabled = key === todayKey();

    // Week Strip
    const monday = getMondayOfWeek(key);
    const today = todayKey();
    const weekHtml = [];
    for (let i = 0; i < 7; i++) {
      const dk = addDays(monday, i);
      const s = statsMap.get(dk);
      const shoots = s ? Math.min(s.shoots, 2) : 0;
      const edits = s ? Math.min((s.edits + s.general), 3) : 0;
      let dots = '';
      for (let k = 0; k < shoots; k++) dots += '<span class="day-dot shoot-dot"></span>';
      for (let k = 0; k < edits; k++) dots += '<span class="day-dot"></span>';
      if (!dots) dots = '<span class="day-dot empty"></span>';
      const cls = ['day-pill'];
      if (dk === key) cls.push('selected');
      if (dk === today) cls.push('is-today');
      weekHtml.push(`
        <button type="button" class="${cls.join(' ')}" data-date="${dk}">
          <span class="day-pill-name">${escapeHtml(formatWeekdayShort(dk))}</span>
          <span class="day-pill-num">${parseDateKey(dk).getDate()}</span>
          <span class="day-pill-dots" aria-hidden="true">${dots}</span>
        </button>
      `);
    }
    $('weekStrip').innerHTML = weekHtml.join('');

    // KPIs
    const ds = statsMap.get(key) || { total: 0, shoots: 0, edits: 0, general: 0, minutes: 0, shootIds: [], editIds: [] };
    const goal = state.settings.dailyGoal || 3;
    animatePop($('kpiShotCount'), ds.shoots);
    $('kpiShotIds').textContent = ds.shootIds.length > 0 ? ds.shootIds.join(', ') : '—';
    animatePop($('kpiEditedCount'), ds.edits);
    $('kpiEditedIds').textContent = ds.editIds.length > 0 ? ds.editIds.join(', ') : '—';
    $('kpiTimeValue').textContent = formatDuration(ds.minutes);
    $('kpiDoneTotalSub').textContent = `${ds.total} of ${goal} goal`;
    $('kpiGoalFill').style.width = `${Math.min(100, Math.round((ds.total / goal) * 100))}%`;
    $('dailyGoalHint').textContent = ds.total >= goal ? 'Daily target hit!' : `${goal - ds.total} more to hit daily target`;
    animatePop($('kpiStreakValue'), streaks.current);
    $('kpiStreakSub').textContent = streaks.current === 1 ? 'day' : 'days';
    $('kpiBestStreakNote').textContent = `Best: ${streaks.best} day${streaks.best === 1 ? '' : 's'}`;

    renderEntriesList(combined);

    // Notes
    const note = state.notes[key] || { highlight: '', blockers: '', next: '' };
    if (document.activeElement !== $('noteHighlight')) $('noteHighlight').value = note.highlight;
    if (document.activeElement !== $('noteBlockers')) $('noteBlockers').value = note.blockers;
    if (document.activeElement !== $('noteNext')) $('noteNext').value = note.next;

    // Up Next Queue
    const queue = state.scripts
      .filter(s => s.mine && (s.status === 'scripted' || s.status === 'shot' || s.status === 'editing'))
      .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
      .slice(0, 5);
    $('upNextCount').textContent = String(queue.length);
    $('upNextList').innerHTML = queue.length === 0
      ? '<p class="breakdown-empty">Nothing queued in My Work yet. Type <code>shot 072</code> on Content to start.</p>'
      : queue.map(s => `
          <div class="up-next-item">
            <div class="up-next-top">
              <button type="button" class="script-id-chip" data-open-reader="${escapeHtml(s.id)}">${escapeHtml(s.code)}</button>
              <span class="pipeline-badge ${escapeHtml(s.status)}">${escapeHtml(STATUS_META[s.status].short)}</span>
            </div>
            <div class="up-next-title">${escapeHtml(s.title)}</div>
          </div>
        `).join('');
  }

  function renderEntriesList(combined = buildCombinedTimeline()) {
    const q = $('searchInput').value.trim().toLowerCase();
    const typeF = $('filterType').value;
    const sort = $('sortOrder').value;
    const hasFilters = Boolean(q) || typeF !== 'all' || ui.searchAllDays;
    $('clearFiltersBtn').classList.toggle('hidden', !hasFilters);

    const items = combined.filter(e => {
      if (!ui.searchAllDays && e.date !== ui.selectedDate) return false;
      if (typeF === 'content_only' && isNonContentWork(e.type, e.scriptId)) return false;
      if (typeF === 'non_content' && !isNonContentWork(e.type, e.scriptId)) return false;
      if (typeF !== 'all' && typeF !== 'content_only' && typeF !== 'non_content' && e.type !== typeF) return false;
      if (q) {
        const linkedScript = getScriptByCode(e.scriptId);
        const aliases = linkedScript && linkedScript.previousCodes ? linkedScript.previousCodes.join(' ') : '';
        const hay = `${e.title} ${e.scriptId || ''} ${aliases} ${e.notes || ''} ${e.sender || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    items.sort((a, b) => {
      if (sort === 'duration' && (b.durationMin || 0) !== (a.durationMin || 0)) return (b.durationMin || 0) - (a.durationMin || 0);
      const ka = `${a.date} ${a.time || '00:00'} ${String(a.createdAt || 0).padStart(14, '0')}`;
      const kb = `${b.date} ${b.time || '00:00'} ${String(b.createdAt || 0).padStart(14, '0')}`;
      return sort === 'oldest' ? ka.localeCompare(kb) : kb.localeCompare(ka);
    });

    const container = $('entriesContainer');
    if (items.length === 0) {
      container.innerHTML = `<div class="empty-state">
        <h3 class="empty-title">${hasFilters ? 'No matching activity' : `Nothing logged on ${escapeHtml(formatShortDate(ui.selectedDate))}`}</h3>
        <p class="empty-desc">Mark a script as Shot or Edited from the Content tab, or log a quick task above — it auto-queues to your Report Sheet.</p>
      </div>`;
      return;
    }

    const inProgress = items.filter(e => e.status === 'in_progress');
    const done = items.filter(e => e.status === 'done');
    const groups = [];
    if (inProgress.length > 0) groups.push(renderEntryGroup('In Progress', inProgress, false));
    if (done.length > 0) groups.push(renderEntryGroup('Completed (Shoots, Edits & Logs)', done, true));
    container.innerHTML = groups.join('');
  }

  function renderEntryGroup(label, list, showTime) {
    const mins = list.reduce((s, e) => s + (e.durationMin || 0), 0);
    return `
      <div class="entry-group">
        <div class="entry-group-header">
          <div class="entry-group-title"><span>${escapeHtml(label)}</span><span class="count-pill">${list.length}</span></div>
          ${showTime && mins > 0 ? `<span class="entry-group-meta">${escapeHtml(formatDuration(mins))}</span>` : ''}
        </div>
        <div class="entry-list">
          ${list.map((e, i) => renderEntryRow(e, i)).join('')}
        </div>
      </div>
    `;
  }

  function renderEntryRow(e, idx) {
    const isAuto = e.kind === 'auto_shoot' || e.kind === 'auto_edit';
    const isDone = e.status === 'done';
    const cls = ['entry-item', 'stagger-item'];
    if (!isDone) cls.push('in-progress');
    if (e.kind === 'auto_shoot') cls.push('auto-shoot');
    if (e.kind === 'auto_edit') cls.push('auto-edit');
    const linkHref = safeUrl(e.link);
    const circleCls = e.kind === 'auto_shoot' ? 'status-circle shoot-circle' : `status-circle${isDone ? ' checked' : ''}`;

    return `
      <div class="${cls.join(' ')}" style="--i:${idx}">
        <button type="button" class="${circleCls}" ${isAuto ? `data-open-reader="${escapeHtml(e.scriptInternalId)}" title="Open Script Reader"` : `data-action="toggle-status" data-id="${escapeHtml(e.id)}" title="${isDone ? 'Move to In Progress' : 'Mark Completed'}"`}>
          <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3.2 8.3l3.1 3.1 6.5-6.6"/></svg>
        </button>
        <div class="entry-body">
          <div class="entry-title">${escapeHtml(e.title)}</div>
          ${e.notes ? `<p class="entry-notes">${escapeHtml(e.notes)}</p>` : ''}
          <div class="entry-meta-row">
            ${ui.searchAllDays ? `<button type="button" class="entry-date-chip" data-jump-date="${escapeHtml(e.date)}">${escapeHtml(formatShortDate(e.date))}</button>` : ''}
            <span class="work-type-badge ${escapeHtml(e.type)}">${escapeHtml(WORK_TYPE_META[e.type]?.label || e.type)}</span>
            ${isNonContentWork(e.type, e.scriptId) ? '<span class="category-tag non-content">Non-Content</span>' : ''}
            ${e.scriptId ? (e.scriptInternalId
              ? `<button type="button" class="script-id-chip" data-open-reader="${escapeHtml(e.scriptInternalId)}">${escapeHtml(e.scriptId)}</button>`
              : `<span class="script-id-chip">${escapeHtml(e.scriptId)}</span>`) : ''}
            ${e.sender ? `<span class="sender-pill">${escapeHtml(e.sender)}</span>` : ''}
            ${e.durationMin > 0 ? `<span class="meta-pill">⏱ ${escapeHtml(formatDuration(e.durationMin))}</span>` : ''}
            ${e.time ? `<span class="meta-pill">${escapeHtml(formatDisplayTime(e.time))}</span>` : ''}
            ${linkHref ? `<a class="entry-link" href="${escapeHtml(linkHref)}" target="_blank" rel="noopener noreferrer">↗ Link</a>` : ''}
          </div>
        </div>
        <div class="entry-actions">
          ${e.scriptInternalId ? `<button type="button" class="btn btn-purple btn-xs" data-open-reader="${escapeHtml(e.scriptInternalId)}">Script</button>` : ''}
          ${isAuto
            ? `<button type="button" class="action-btn" data-edit-script="${escapeHtml(e.scriptInternalId)}" title="Edit script dates">✎</button>`
            : `
              <button type="button" class="action-btn" data-action="edit" data-id="${escapeHtml(e.id)}" title="Edit log entry">✎</button>
              <button type="button" class="action-btn delete" data-action="delete" data-id="${escapeHtml(e.id)}" title="Delete entry">
                <svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 6h11M8 6V4h4v2M6 6l.8 10h6.4L14 6"/></svg>
              </button>
            `}
        </div>
      </div>
    `;
  }

  /* ==================== RENDER: INSIGHTS ==================== */
  function renderInsightsView() {
    const combined = buildCombinedTimeline();
    const statsMap = computeDailyStatsMap(combined);
    const streaks = computeStreaks(statsMap);
    const today = todayKey();
    const start = ui.insightsRange === '30' ? addDays(today, -29) : (ui.insightsRange === '90' ? addDays(today, -89) : null);

    const shotScripts = state.scripts.filter(s => s.shootDate && (!start || s.shootDate >= start)).length;
    const editedScripts = state.scripts.filter(s => s.editDate && (!start || s.editDate >= start)).length;
    const waitingShoot = state.scripts.filter(s => s.mine && (s.status === 'scripted' || s.status === 'idea')).length;
    const waitingEdit = state.scripts.filter(s => s.mine && (s.status === 'shot' || s.status === 'editing')).length;

    const doneInRange = combined.filter(e => e.status === 'done' && (!start || e.date >= start));
    const totalMin = doneInRange.reduce((s, e) => s + (e.durationMin || 0), 0);
    const activeDays = new Set(doneInRange.map(e => e.date)).size;

    animatePop($('insTotalShot'), shotScripts);
    $('insWaitingShoot').textContent = `${waitingShoot} still to shoot`;
    animatePop($('insTotalEdited'), editedScripts);
    $('insWaitingEdit').textContent = `${waitingEdit} waiting for edit`;
    $('insTotalTime').textContent = formatDuration(totalMin);
    $('insActiveDays').textContent = `${activeDays} active day${activeDays === 1 ? '' : 's'}`;
    animatePop($('insCurrentStreak'), streaks.current);
    $('insBestStreakNote').textContent = `Best: ${streaks.best} day${streaks.best === 1 ? '' : 's'}`;

    renderHeatmap(statsMap);
    renderDualBarChart(statsMap);

    // Work Mix (Content vs Non-Content), Sender & Platform Breakdowns
    renderSimpleBreakdown($('insightsWorkMixBreakdown'), doneInRange, e => isNonContentWork(e.type, e.scriptId) ? 'Non-Content Work' : 'Content Work', ['#5294ff', '#a374ff']);
    const scopedScripts = state.scripts.filter(s => !start || (s.receivedDate && s.receivedDate >= start) || !s.receivedDate);
    renderSimpleBreakdown($('insightsSenderBreakdown'), scopedScripts, s => s.sender || 'Unknown', ['#9b6bff', '#5294ff', '#ff5266', '#6c8cff']);
    renderSimpleBreakdown($('insightsPlatformBreakdown'), scopedScripts, s => s.platform || 'Other', ['#5294ff', '#ff5266', '#a374ff', '#65b4ff', '#8e9aff']);
  }

  function renderSimpleBreakdown(container, items, keyFn, palette) {
    if (items.length === 0) { container.innerHTML = '<p class="breakdown-empty">No scripts yet.</p>'; return; }
    const map = new Map();
    items.forEach(item => { const k = keyFn(item); map.set(k, (map.get(k) || 0) + 1); });
    const rows = Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
    container.innerHTML = rows.map(([name, count], idx) => {
      const pct = Math.round((count / items.length) * 100);
      const color = palette[idx % palette.length];
      return `
        <div class="breakdown-row">
          <div class="breakdown-top">
            <span class="breakdown-name"><span style="width:7px;height:7px;border-radius:50%;background:${color};display:inline-block"></span>${escapeHtml(name)}</span>
            <span class="breakdown-stat">${count} (${pct}%)</span>
          </div>
          <div class="breakdown-track"><div class="breakdown-fill" style="width:${Math.max(4, pct)}%;background:${color}"></div></div>
        </div>
      `;
    }).join('');
  }

  function renderHeatmap(statsMap) {
    const today = todayKey();
    const startMonday = addDays(getMondayOfWeek(today), -11 * 7);
    const months = [], cols = [];
    let lastM = '';
    for (let w = 0; w < 12; w++) {
      const cs = addDays(startMonday, w * 7);
      const m = formatMonthShort(cs);
      months.push(`<div class="heatmap-month-cell">${m !== lastM ? escapeHtml(m) : ''}</div>`);
      lastM = m;
      const cells = [];
      for (let d = 0; d < 7; d++) {
        const dk = addDays(cs, d);
        const s = statsMap.get(dk);
        const total = s ? s.total : 0;
        const level = total >= 5 ? 4 : total >= 3 ? 3 : total >= 2 ? 2 : total >= 1 ? 1 : 0;
        const tip = `${formatShortDate(dk)} · ${s ? `${s.shoots} shot, ${s.edits} edited` : '0 activity'}`;
        cells.push(`<button type="button" class="hm-btn level-${level}${dk > today ? ' is-future' : ''}${dk === ui.selectedDate ? ' is-selected' : ''}" data-date="${dk}" data-tip="${escapeHtml(tip)}"></button>`);
      }
      cols.push(`<div class="heatmap-col">${cells.join('')}</div>`);
    }
    $('heatmapContainer').innerHTML = `
      <div class="heatmap-grid-wrap">
        <div class="heatmap-day-labels"><span>Mon</span><span></span><span>Wed</span><span></span><span>Fri</span><span></span><span></span></div>
        <div><div class="heatmap-months">${months.join('')}</div><div class="heatmap-cols">${cols.join('')}</div></div>
      </div>
    `;
  }

  function renderDualBarChart(statsMap) {
    const today = todayKey();
    const days = [];
    for (let i = 13; i >= 0; i--) {
      const dk = addDays(today, -i);
      const s = statsMap.get(dk) || { shoots: 0, edits: 0, general: 0, minutes: 0 };
      days.push({ date: dk, ...s });
    }
    const isMin = ui.chartMetric === 'minutes';
    const maxRaw = Math.max(...days.map(d => isMin ? d.minutes / 60 : (d.shoots + d.edits + d.general)), 0);
    const maxScale = isMin ? Math.max(2, Math.ceil(maxRaw)) : Math.max(4, Math.ceil(maxRaw / 2) * 2);

    const W = 540, H = 220, pL = 32, pR = 10, pT = 16, pB = 34;
    const plotW = W - pL - pR, plotH = H - pT - pB;
    const step = plotW / days.length;
    const barW = Math.min(22, step * 0.62);

    const grid = [0, 0.5, 1].map(f => {
      const y = pT + plotH - f * plotH;
      const val = Math.round(maxScale * f * 10) / 10;
      return `<line x1="${pL}" y1="${y}" x2="${W - pR}" y2="${y}" class="chart-grid-line"/><text x="${pL - 8}" y="${y + 4}" text-anchor="end" class="chart-axis-text">${isMin ? val + 'h' : val}</text>`;
    }).join('');

    const bars = days.map((d, idx) => {
      const x = pL + idx * step + (step - barW) / 2;
      const tip = `${formatShortDate(d.date)} · ${d.shoots} shot, ${d.edits} edit, ${d.general} log (${formatDuration(d.minutes)})`;
      const showLbl = idx % 2 === 1 || idx === 13;
      if (isMin) {
        const hrs = d.minutes / 60;
        const h = hrs > 0 ? Math.max(4, (hrs / maxScale) * plotH) : 3;
        return `<rect class="bar-rect" x="${x}" y="${pT + plotH - h}" width="${barW}" height="${h}" rx="4" fill="${hrs > 0 ? 'var(--blue)' : 'var(--surface-subtle)'}" opacity="${hrs > 0 ? '0.9' : '1'}" data-date="${d.date}" data-tip="${escapeHtml(tip)}"/>` +
          (showLbl ? `<text x="${x + barW / 2}" y="${H - 12}" text-anchor="middle" class="chart-axis-text">${parseDateKey(d.date).getDate()}</text>` : '');
      }
      let curY = pT + plotH;
      const segs = [
        { v: d.shoots, fill: 'var(--red)' },
        { v: d.edits, fill: 'var(--blue)' },
        { v: d.general, fill: 'var(--purple)' }
      ].filter(s => s.v > 0);
      if (segs.length === 0) {
        return `<rect class="bar-rect" x="${x}" y="${pT + plotH - 3}" width="${barW}" height="3" rx="2" fill="var(--surface-subtle)" data-date="${d.date}" data-tip="${escapeHtml(tip)}"/>` +
          (showLbl ? `<text x="${x + barW / 2}" y="${H - 12}" text-anchor="middle" class="chart-axis-text">${parseDateKey(d.date).getDate()}</text>` : '');
      }
      const rects = segs.map(seg => {
        const h = Math.max(4, (seg.v / maxScale) * plotH);
        curY -= h;
        return `<rect class="bar-rect" x="${x}" y="${curY}" width="${barW}" height="${h - 1}" rx="3" fill="${seg.fill}" opacity="0.9" data-date="${d.date}" data-tip="${escapeHtml(tip)}"/>`;
      }).join('');
      return rects + (showLbl ? `<text x="${x + barW / 2}" y="${H - 12}" text-anchor="middle" class="chart-axis-text">${parseDateKey(d.date).getDate()}</text>` : '');
    }).join('');

    $('dailyChartContainer').innerHTML = `<svg viewBox="0 0 ${W} ${H}" class="bar-chart-svg">${grid}${bars}</svg>`;
  }

  /* ==================== REPORTS ==================== */
  function getReportRange() {
    const today = todayKey();
    switch (ui.reportPreset) {
      case 'today': return { start: today, end: today };
      case 'yesterday': { const y = addDays(today, -1); return { start: y, end: y }; }
      case 'standup': return { start: addDays(today, -1), end: today };
      case 'week': { const m = getMondayOfWeek(today); return { start: m, end: addDays(m, 6) }; }
      case 'month': {
        const [y, mo] = today.split('-').map(Number);
        const last = new Date(y, mo, 0).getDate();
        return { start: `${y}-${String(mo).padStart(2, '0')}-01`, end: `${y}-${String(mo).padStart(2, '0')}-${String(last).padStart(2, '0')}` };
      }
      case 'custom': {
        let s = $('reportStart').value || today, e = $('reportEnd').value || today;
        if (s > e) [s, e] = [e, s];
        return { start: s, end: e };
      }
      default: return { start: today, end: today };
    }
  }

  function buildReport(opts = {}) {
    const mode = opts.mode || ui.reportMode;
    const format = opts.format || ui.reportFormat;
    const range = opts.range || getReportRange();
    const incSender = opts.incSender ?? $('optIncludeSender').checked;
    const incDates = opts.incDates ?? $('optIncludeDates').checked;
    const incDur = opts.incDuration ?? $('optIncludeDuration').checked;
    const incNotes = opts.incNotes ?? $('optIncludeNotes').checked;
    const incWrap = opts.incWrap ?? $('optIncludeWrapup').checked;

    if (mode === 'sheet') {
      const scripts = [...state.scripts].sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
      if (format === 'csv') {
        const header = ['Script ID','Month','Title','Sent By','Platform','Status','Received Date','Shoot Date','Edit Date','Delivered Date','Notes','Link','Script'];
        const rows = [header.map(csvCell).join(',')];
        scripts.forEach(s => rows.push([s.code, s.month, s.title, s.sender, s.platform, STATUS_META[s.status].short, s.receivedDate, s.shootDate, s.editDate, s.deliveredDate, s.notes, s.link, s.script].map(csvCell).join(',')));
        return { text: rows.join('\n'), count: scripts.length, ext: 'csv', mime: 'text/csv' };
      }
      const md = format === 'markdown';
      const lines = [md ? '## Master Content Tracker' : 'Master Content Tracker', ''];
      scripts.forEach(s => {
        const parts = [`${md ? '- ' : '• '}${md ? `**${s.code}**` : s.code} — ${s.title} [${STATUS_META[s.status].short}]`];
        if (incSender) parts.push(`by ${s.sender}`);
        if (incDates) {
          if (s.shootDate) parts.push(`Shot: ${s.shootDate}`);
          if (s.editDate) parts.push(`Edited: ${s.editDate}`);
        }
        lines.push(parts.join(' · '));
        if (incNotes && s.notes) lines.push(`  ${s.notes}`);
      });
      return { text: lines.join('\n'), count: scripts.length, ext: md ? 'md' : 'txt', mime: 'text/plain' };
    }

    const combined = buildCombinedTimeline()
      .filter(e => e.date >= range.start && e.date <= range.end)
      .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));

    if (format === 'ja_tsv') {
      if (combined.length === 0) {
        return { text: 'No shoots, edits, or tasks logged in this date range yet.\nTip: type "shot 072" or "edited 069 1h" on Content, then come back to copy exact JA — Junior Editor rows (columns A:N).', count: 0, ext: 'tsv', mime: 'text/tab-separated-values' };
      }
      const rows = combined.map(e => buildJaRowArray(e).join('\t'));
      return { text: rows.join('\n'), count: combined.length, ext: 'tsv', mime: 'text/tab-separated-values' };
    }

    if (format === 'csv') {
      const header = ['Date','Time','Category','Script ID','Type','Title','Sent By','Status','Duration (min)','Notes','Link'];
      const rows = [header.map(csvCell).join(',')];
      combined.forEach(e => rows.push([e.date, e.time, isNonContentWork(e.type, e.scriptId) ? 'Non-Content' : 'Content', e.scriptId || '', WORK_TYPE_META[e.type]?.label || e.type, e.title, e.sender || '', e.status === 'done' ? 'Completed' : 'In Progress', e.durationMin || '', e.notes || '', e.link || ''].map(csvCell).join(',')));
      return { text: rows.join('\n'), count: combined.length, ext: 'csv', mime: 'text/csv' };
    }

    const md = format === 'markdown';
    const label = range.start === range.end ? formatLongDate(range.start) : `${formatShortDate(range.start)} – ${formatShortDate(range.end)}`;
    const shots = combined.filter(e => e.type === 'shoot' && e.status === 'done').length;
    const edits = combined.filter(e => (e.type === 'edit' || e.type === 'revision') && e.status === 'done').length;
    const nonContent = combined.filter(e => isNonContentWork(e.type, e.scriptId) && e.status === 'done').length;
    const totalMin = combined.reduce((s, e) => s + (e.durationMin || 0), 0);

    const lines = [md ? `## Production Update — ${label}` : `Production Update — ${label}`];
    const sumBits = [`${shots} shot`, `${edits} edited`];
    if (nonContent > 0) sumBits.push(`${nonContent} non-content`);
    if (incDur && totalMin > 0) sumBits.push(formatDuration(totalMin));
    lines.push(md ? `*${sumBits.join(' · ')}*` : sumBits.join(' · '));
    lines.push('');

    if (combined.length === 0) {
      lines.push('No shoots, edits, or work logged in this date range.');
    } else {
      const byDate = new Map();
      combined.forEach(e => { if (!byDate.has(e.date)) byDate.set(e.date, []); byDate.get(e.date).push(e); });
      Array.from(byDate.keys()).sort().forEach(dk => {
        if (byDate.size > 1) lines.push(md ? `### ${formatLongDate(dk)}` : `${formatLongDate(dk)}:`);
        byDate.get(dk).forEach(e => {
          const idTag = e.scriptId ? `[${e.scriptId}] ` : '';
          const extras = [];
          if (incSender && e.sender) extras.push(e.sender);
          if (incDur && e.durationMin > 0) extras.push(formatDuration(e.durationMin));
          if (incDates && e.time) extras.push(formatDisplayTime(e.time));
          const mark = e.status === 'done' ? (md ? '- [x] ' : '✓ ') : (md ? '- [ ] ' : '• ');
          lines.push(`${mark}${idTag}${e.title}${extras.length ? ` (${extras.join(', ')})` : ''}`);
          if (incNotes && e.notes) lines.push(`  ${e.notes}`);
        });
        if (incWrap && state.notes[dk]) {
          const n = state.notes[dk];
          if (n.highlight) lines.push(md ? `> Win: ${n.highlight}` : `Win: ${n.highlight}`);
          if (n.blockers) lines.push(md ? `> Blockers: ${n.blockers}` : `Blockers: ${n.blockers}`);
          if (n.next) lines.push(md ? `> Next: ${n.next}` : `Next: ${n.next}`);
        }
        lines.push('');
      });
    }

    return { text: lines.join('\n').trim(), count: combined.length, ext: md ? 'md' : 'txt', mime: 'text/plain' };
  }

  function renderReportsView() {
    $('customRangeFields').classList.toggle('hidden', ui.reportPreset !== 'custom');
    if (ui.reportPreset === 'custom' && !$('reportStart').value) {
      $('reportStart').value = addDays(todayKey(), -6);
      $('reportEnd').value = todayKey();
    }
    const { text, count } = buildReport();
    $('reportPreview').textContent = text;
    $('reportMetaSummary').textContent = `${count} item${count === 1 ? '' : 's'} included`;
  }

  /* ==================== LIVE REC / FOCUS TIMER ==================== */
  function getTimerElapsedMs() {
    return (state.timer.elapsedMs || 0) + (state.timer.running && state.timer.startedAt ? Math.max(0, Date.now() - state.timer.startedAt) : 0);
  }

  function updateTimerUI() {
    const t = state.timer;
    const elapsed = getTimerElapsedMs();
    const active = t.running || t.paused || elapsed > 0;
    $('topbarTimerBtn').classList.toggle('running', t.running);
    $('topbarTimerBtn').classList.toggle('paused', !t.running && active);
    $('topbarTimerLabel').textContent = active ? formatClock(elapsed) : 'Timer';
    $('liveTimerBanner').classList.toggle('hidden', !active);
    $('liveTimerBanner').classList.toggle('paused', !t.running && active);
    $('timerClockDisplay').textContent = formatClock(elapsed);
    $('timerStatusText').textContent = t.running ? 'REC' : 'Paused';
    $('timerTogglePauseBtn').textContent = t.running ? 'Pause' : 'Resume';
    $('timerTypeSelect').value = t.workType || 'edit';
    const b = $('timerScriptBadge');
    b.classList.toggle('hidden', !t.scriptCode);
    if (t.scriptCode) b.textContent = t.scriptCode;
    if (document.activeElement !== $('timerTaskInput')) $('timerTaskInput').value = t.task || '';
    document.title = t.running ? `● ${formatClock(elapsed)} · Daylog Studio` : 'Daylog Studio V2.0 — Script, Shoot & Edit Tracker';
  }

  function ensureTimerTicker() {
    if (ui.timerInterval) clearInterval(ui.timerInterval);
    if (state.timer.running) ui.timerInterval = setInterval(updateTimerUI, 1000);
  }

  function startTimerForScript(scriptId) {
    const s = getScriptById(scriptId);
    if (!s) return;
    state.timer = {
      running: true,
      paused: false,
      task: `${s.status === 'scripted' ? 'Shooting' : 'Editing'} ${s.title}`,
      scriptCode: s.code,
      workType: s.status === 'scripted' ? 'shoot' : 'edit',
      startedAt: Date.now(),
      elapsedMs: 0
    };
    saveState();
    populateDynamicSelects();
    $('timerScriptSelect').value = s.code;
    ensureTimerTicker();
    updateTimerUI();
    closeModal('readerModal');
    showToast(`● REC timer started for ${s.code}`);
  }

  function startOrToggleTimer() {
    const t = state.timer;
    if (!t.running && !t.paused && t.elapsedMs === 0) {
      t.running = true; t.paused = false; t.startedAt = Date.now();
      saveState(); ensureTimerTicker(); updateTimerUI();
      setTimeout(() => $('timerTaskInput').focus(), 40);
      return;
    }
    if (t.running) { t.elapsedMs = getTimerElapsedMs(); t.running = false; t.paused = true; t.startedAt = null; }
    else { t.running = true; t.paused = false; t.startedAt = Date.now(); }
    saveState(); ensureTimerTicker(); updateTimerUI();
  }

  function finishAndLogTimer() {
    const mins = Math.max(1, Math.round(getTimerElapsedMs() / 60000));
    const task = $('timerTaskInput').value.trim() || state.timer.task.trim() || 'Studio session';
    const scriptCode = $('timerScriptSelect').value || state.timer.scriptCode || '';
    const workType = $('timerTypeSelect').value || 'edit';
    const today = todayKey();
    const linked = getScriptByCode(scriptCode);

    state.entries.push({
      id: generateId(), date: today, time: currentTimeHHMM(),
      title: task, type: workType, scriptId: scriptCode, status: 'done',
      durationMin: mins, notes: 'Logged via REC timer', link: '',
      createdAt: Date.now(), updatedAt: Date.now()
    });
    if (linked) {
      if (workType === 'shoot' && !linked.shootDate) { linked.shootDate = today; linked.shootTime = currentTimeHHMM(); if (linked.status === 'scripted') linked.status = 'shot'; }
      if (workType === 'edit') { linked.durationMin = (linked.durationMin || 0) + mins; }
    }
    queueReportEvent({
      date: today, scriptId: scriptCode, title: task, type: workType, status: 'Completed',
      sender: linked ? linked.sender : '', durationMin: mins, notes: 'Logged via REC timer'
    });
    state.timer = { running: false, paused: false, task: '', scriptCode: '', workType: 'edit', startedAt: null, elapsedMs: 0 };
    saveState(); ensureTimerTicker(); updateTimerUI();
    switchView('daily');
    showToast(`Logged “${task}” (${formatDuration(mins)})`);
  }

  function discardTimer() {
    state.timer = { running: false, paused: false, task: '', scriptCode: '', workType: 'edit', startedAt: null, elapsedMs: 0 };
    saveState(); ensureTimerTicker(); updateTimerUI();
  }

  /* ==================== MANUAL DAILY LOG CRUD ==================== */
  function addDailyEntry(e) {
    e.preventDefault();
    const title = $('captureTitle').value.trim();
    if (!title) return;
    const type = $('captureType').value || 'edit';
    const scriptId = $('captureScriptId').value || '';
    const durationMin = Math.max(0, Math.min(1440, Math.round(Number($('captureDuration').value) || 0)));
    const notes = $('captureNotes').value.trim();
    const link = $('captureLink').value.trim();
    const time = $('captureTime').value || currentTimeHHMM();
    const status = ui.captureStatus;

    state.entries.push({
      id: generateId(), date: ui.selectedDate, time, title, type, scriptId, status, durationMin, notes, link,
      createdAt: Date.now(), updatedAt: Date.now()
    });

    const linked = getScriptByCode(scriptId);
    if (linked && status === 'done') {
      linked.mine = true;
      if (type === 'shoot') { linked.shootDate = ui.selectedDate; linked.shootTime = time; if (linked.status === 'idea' || linked.status === 'scripted') linked.status = 'shot'; }
      if (type === 'edit') { linked.editDate = ui.selectedDate; linked.editTime = time; linked.durationMin = (linked.durationMin || 0) + durationMin; if (linked.status !== 'published' && linked.status !== 'ready' && linked.status !== 'delivered') linked.status = 'edited'; }
      linked.updatedAt = Date.now();
    }

    queueReportEvent({
      date: ui.selectedDate, scriptId, title, type,
      status: status === 'done' ? 'Completed' : 'In Progress',
      sender: linked ? linked.sender : '', durationMin, notes, link
    });

    saveStateNow();
    $('captureTitle').value = '';
    $('captureDuration').value = '';
    $('captureNotes').value = '';
    $('captureLink').value = '';
    $('captureTime').value = '';
    $('captureScriptId').value = '';
    ui.selectedDurationChip = null;
    document.querySelectorAll('.chip-btn').forEach(b => b.classList.remove('active'));
    renderDailyView();
    const hasTargetUrl = Boolean(
      state.sheets.monthlyCalendars[linked ? linked.month : toMonthKey(ui.selectedDate)]?.webhookUrl ||
      state.sheets.webhookUrl ||
      state.cloudDb?.url
    );
    showToast(hasTargetUrl && state.sheets.autoWrite ? 'Logged · syncing to Drive & Sheet ✓' : 'Logged & queued for Report Sheet');
    $('captureTitle').focus();
  }

  function toggleEntryStatus(id) {
    const e = state.entries.find(x => x.id === id);
    if (!e) return;
    e.status = e.status === 'done' ? 'in_progress' : 'done';
    e.updatedAt = Date.now();
    saveState();
    renderDailyView();
  }

  function deleteEntry(id) {
    const idx = state.entries.findIndex(x => x.id === id);
    if (idx === -1) return;
    const [removed] = state.entries.splice(idx, 1);
    ui.lastDeletedEntry = { entry: removed, index: idx };
    saveState();
    renderDailyView();
    showToast(`Deleted “${removed.title.slice(0, 30)}”`, 'Undo', () => {
      if (!ui.lastDeletedEntry) return;
      state.entries.splice(Math.min(ui.lastDeletedEntry.index, state.entries.length), 0, ui.lastDeletedEntry.entry);
      ui.lastDeletedEntry = null;
      saveState();
      renderDailyView();
    });
  }

  function openEditModal(id) {
    const e = state.entries.find(x => x.id === id);
    if (!e) return;
    populateDynamicSelects();
    $('editId').value = e.id;
    $('editTitle').value = e.title;
    $('editType').value = e.type;
    $('editScriptId').value = e.scriptId || '';
    $('editStatus').value = e.status;
    $('editDate').value = e.date;
    $('editTime').value = e.time || '';
    $('editDuration').value = e.durationMin > 0 ? String(e.durationMin) : '';
    $('editLink').value = e.link || '';
    $('editNotes').value = e.notes || '';
    openModal('editModal');
  }

  function saveEditForm(ev) {
    ev.preventDefault();
    const e = state.entries.find(x => x.id === $('editId').value);
    if (!e) return;
    e.title = $('editTitle').value.trim();
    e.type = $('editType').value;
    e.scriptId = $('editScriptId').value;
    e.status = $('editStatus').value;
    e.date = $('editDate').value || e.date;
    e.time = $('editTime').value;
    e.durationMin = Math.max(0, Math.min(1440, Math.round(Number($('editDuration').value) || 0)));
    e.link = $('editLink').value.trim();
    e.notes = $('editNotes').value.trim();
    e.updatedAt = Date.now();
    saveState();
    closeModal('editModal');
    renderDailyView();
    showToast('Work log updated');
  }

  function scheduleNoteSave() {
    const b = $('noteSavedStatus');
    b.textContent = 'Saving…';
    b.classList.remove('just-saved');
    clearTimeout(ui.noteSaveTimer);
    ui.noteSaveTimer = setTimeout(() => {
      const k = ui.selectedDate;
      const highlight = $('noteHighlight').value, blockers = $('noteBlockers').value, next = $('noteNext').value;
      if (!highlight.trim() && !blockers.trim() && !next.trim()) delete state.notes[k];
      else state.notes[k] = { highlight, blockers, next };
      saveState();
      b.textContent = 'Saved';
      b.classList.add('just-saved');
      setTimeout(() => { b.textContent = 'Auto-saved'; b.classList.remove('just-saved'); }, 1500);
    }, 280);

    // Debounce queuing wrap-up notes to Report Sheet only after user stops typing
    clearTimeout(ui.noteSyncTimer);
    ui.noteSyncTimer = setTimeout(() => {
      const h = $('noteHighlight').value.trim(), bl = $('noteBlockers').value.trim(), nx = $('noteNext').value.trim();
      if (!h && !bl && !nx) return;
      queueReportEvent({
        date: ui.selectedDate, scriptId: '', title: 'Daily Wrap-up Note',
        type: 'general', status: 'Wrap-up',
        notes: [h && `Win: ${h}`, bl && `Blockers: ${bl}`, nx && `Next: ${nx}`].filter(Boolean).join(' | ')
      });
    }, 3500);
  }

  function promoteNextPlan() {
    const text = $('noteNext').value.trim();
    if (!text) { $('noteNext').focus(); return; }
    const nextDay = addDays(ui.selectedDate, 1);
    state.entries.push({
      id: generateId(), date: nextDay, time: '09:00', title: text, type: 'general',
      scriptId: '', status: 'in_progress', durationMin: 0,
      notes: `Queued from ${formatShortDate(ui.selectedDate)} plan`, link: '',
      createdAt: Date.now(), updatedAt: Date.now()
    });
    saveState();
    showToast(`Queued for ${formatShortDate(nextDay)}`, 'View', () => selectDate(nextDay));
  }

  /* ==================== SETTINGS & DATA ==================== */
  function renderSettingsModal() {
    if (!state.cloudDb) state.cloudDb = { url: '', token: '', autoSync: true, lastPushAt: null, lastPullAt: null, lastError: '' };
    if (!state.cloudDb.token) {
      state.cloudDb.token = generateSyncToken();
      saveState(true);
    }
    if ($('cloudDbUrlInput')) $('cloudDbUrlInput').value = state.cloudDb.url || '';
    if ($('cloudDbTokenInput')) $('cloudDbTokenInput').value = state.cloudDb.token || '';
    if ($('cloudDbAutoCheck')) $('cloudDbAutoCheck').checked = state.cloudDb.autoSync !== false;
    if ($('cloudDbScriptCode')) $('cloudDbScriptCode').textContent = buildDriveDbScript(state.cloudDb.token);
    renderCloudDbStatus();
    $('dailyGoalInput').value = state.settings.dailyGoal;
    $('importOptions').classList.add('hidden');
    $('clearConfirmBar').classList.add('hidden');
    $('settingsSenderList').innerHTML = state.settings.senders.map(s => `
      <span class="settings-tag-chip">
        <span>${escapeHtml(s)}</span>
        ${state.settings.senders.length > 1 ? `<button type="button" class="tag-remove-btn" data-remove-sender="${escapeHtml(s)}" title="Remove sender">×</button>` : ''}
      </span>
    `).join('');
  }

  async function reloadSampleData() {
    const sample = createSampleData();
    if (sample.scripts && sample.scripts.length > 0) {
      // Local seed environment only (never wipes existing work on live web!)
      upsertScripts(sample.scripts, true);
      if (sample.calendarUrl) {
        state.sheets.calendarUrl = sample.calendarUrl;
        state.sheets.reportUrl = sample.reportUrl || sample.calendarUrl;
        state.sheets.reportTab = 'JA — Junior Editor';
        if (!state.sheets.monthlyCalendars[sample.month || '2026-12']) {
          state.sheets.monthlyCalendars[sample.month || '2026-12'] = {
            tabName: sample.calendarTab || 'TikTok Calendar',
            sheetUrl: sample.calendarUrl
          };
        }
      }
      mergeMonthSeed(state, window.DAYLOG_SEED_JAN_2027);
      saveState();
      updateSyncUI();
      closeModal('settingsModal');
      switchView(ui.view, false);
      showToast(`Refreshed ${state.scripts.length} scripts (kept your logs & tags)`);
      return;
    }

    // Live web version: re-read from all linked Google Sheet URLs without ever clearing local work!
    const monthEntries = Object.entries(state.sheets.monthlyCalendars || {}).filter(([, cfg]) => cfg && cfg.sheetUrl);
    if (monthEntries.length === 0) {
      closeModal('settingsModal');
      renderSyncModal();
      openModal('syncModal');
      showToast('Paste your Google Sheet URLs inside Sheets first, then click ↓ Read IDs.');
      return;
    }

    ui.isSyncing = true;
    updateSyncUI();
    let totalAdded = 0, totalUpdated = 0, failed = 0;
    try {
      for (const [mk, cfg] of monthEntries) {
        try {
          const rows = await readScriptsFromGoogleSheetUrl(cfg.sheetUrl, cfg.tabName || 'TikTok Calendar', mk);
          const { added, updated } = upsertScripts(rows, true);
          totalAdded += added;
          totalUpdated += updated;
        } catch {
          failed++;
        }
      }
      saveState();
      populateDynamicSelects();
      closeModal('settingsModal');
      switchView(ui.view, false);
      showToast(failed > 0
        ? `Refreshed sheets: ${totalAdded} added, ${totalUpdated} updated (${failed} failed)`
        : `✓ Reloaded sheets: ${totalAdded} added, ${totalUpdated} updated (all logs & tags kept)`);
    } finally {
      ui.isSyncing = false;
      updateSyncUI();
    }
  }

  /* ==================== UTILITIES ==================== */
  function openModal(id) { const el = $(id); if (el) el.classList.remove('hidden'); }
  function closeModal(id) {
    if (id === 'readerModal') stopTeleprompter();
    const el = $(id);
    if (el) el.classList.add('hidden');
  }
  function isAnyModalOpen() {
    return ['readerModal', 'syncModal', 'scriptModal', 'importSheetModal', 'editModal', 'driveFileModal', 'settingsModal', 'shortcutsModal']
      .some(id => $(id) && !$(id).classList.contains('hidden'));
  }

  function downloadFile(content, filename, mime) {
    const blob = new Blob([content], { type: `${mime};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  async function copyText(text, msg) {
    try {
      if (navigator.clipboard && window.isSecureContext) await navigator.clipboard.writeText(text);
      else {
        const ta = document.createElement('textarea');
        ta.value = text; ta.style.position = 'fixed'; ta.style.left = '-9999px';
        document.body.appendChild(ta); ta.select(); document.execCommand('copy'); document.body.removeChild(ta);
      }
      showToast(msg);
    } catch {
      showToast('Copy blocked — select and press ⌘C manually.');
    }
  }

  function showToast(msg, actionLabel = null, onAction = null) {
    const toast = $('toast'), btn = $('toastActionBtn');
    $('toastMessage').textContent = msg;
    if (actionLabel && onAction) {
      btn.textContent = actionLabel; btn.classList.remove('hidden');
      btn.onclick = () => { onAction(); toast.classList.add('hidden'); };
    } else { btn.classList.add('hidden'); btn.onclick = null; }
    toast.classList.remove('hidden');
    clearTimeout(ui.toastTimer);
    ui.toastTimer = setTimeout(() => toast.classList.add('hidden'), actionLabel ? 5500 : 3000);
  }

  function attachTooltip(container) {
    const tip = $('chartTooltip');
    container.addEventListener('mouseover', e => {
      const t = e.target.closest('[data-tip]'); if (!t) return;
      tip.textContent = t.dataset.tip; tip.classList.remove('hidden');
      moveTip(e);
    });
    container.addEventListener('mousemove', e => { if (!tip.classList.contains('hidden')) moveTip(e); });
    container.addEventListener('mouseout', e => { if (e.target.closest('[data-tip]')) tip.classList.add('hidden'); });
    function moveTip(e) {
      let x = e.clientX + 12, y = e.clientY - 34;
      if (x + tip.offsetWidth > window.innerWidth - 12) x = e.clientX - tip.offsetWidth - 12;
      if (y < 8) y = e.clientY + 18;
      tip.style.left = `${x}px`; tip.style.top = `${y}px`;
    }
  }

  /* ==================== EVENTS ==================== */
  function bindEvents() {
    $('brandHome').addEventListener('click', e => { e.preventDefault(); switchView('content'); });
    document.querySelectorAll('.nav-tab').forEach(btn => btn.addEventListener('click', () => switchView(btn.dataset.view)));
    window.addEventListener('resize', positionNavIndicator);

    $('themeBtn').addEventListener('click', toggleTheme);
    $('shortcutsBtn').addEventListener('click', () => openModal('shortcutsModal'));
    document.querySelectorAll('[data-guide-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-guide-tab]').forEach(b => b.classList.toggle('active', b === btn));
        const tab = btn.dataset.guideTab;
        $('guideTabQuickstart').classList.toggle('hidden', tab !== 'quickstart');
        $('guideTabSheets').classList.toggle('hidden', tab !== 'sheets');
        $('guideTabShortcuts').classList.toggle('hidden', tab !== 'shortcuts');
      });
    });
    $('guideOpenSyncBtn').addEventListener('click', () => {
      closeModal('shortcutsModal');
      renderSyncModal();
      openModal('syncModal');
    });
    $('settingsBtn').addEventListener('click', () => { renderSettingsModal(); openModal('settingsModal'); });
    $('topbarSyncBtn').addEventListener('click', () => { renderSyncModal(); openModal('syncModal'); });
    $('topbarBrowserBtn')?.addEventListener('click', () => openBuiltInBrowser(''));
    $('deviceBannerGoogleBtn')?.addEventListener('click', () => openBuiltInBrowser('https://accounts.google.com/'));
    $('accountGoogleSignInBtn')?.addEventListener('click', () => openBuiltInBrowser('https://accounts.google.com/'));
    $('browserUrlForm')?.addEventListener('submit', e => {
      e.preventDefault();
      const raw = $('browserUrlInput').value.trim();
      if (!raw) return;
      const url = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
      $('browserUrlInput').value = url;
      if (isNativeApkBrowser() && !extractDocId(url)) {
        window.DaylogBrowser.open(url);
      } else {
        renderBrowserTarget(url);
      }
    });
    $('browserOpenPopupBtn')?.addEventListener('click', () => openExternalOrPopup($('browserUrlInput').value.trim()));
    $('browserLaunchActionBtn')?.addEventListener('click', () => openExternalOrPopup($('browserUrlInput').value.trim()));
    $('browserReadSheetBtn')?.addEventListener('click', () => {
      const activeMonth = ui.contentMonth !== 'all' ? ui.contentMonth : toMonthKey(todayKey());
      importSheetIntoMonth(activeMonth, $('browserUrlInput').value.trim(), state.sheets.monthlyCalendars[activeMonth]?.tabName || 'TikTok Calendar');
    });
    $('browserFallbackReadBtn')?.addEventListener('click', () => {
      const activeMonth = ui.contentMonth !== 'all' ? ui.contentMonth : toMonthKey(todayKey());
      importSheetIntoMonth(activeMonth, $('browserUrlInput').value.trim(), state.sheets.monthlyCalendars[activeMonth]?.tabName || 'TikTok Calendar');
    });
    $('browserBookmarks')?.addEventListener('click', e => {
      const chip = e.target.closest('[data-browser-url]');
      if (!chip) return;
      $('browserUrlInput').value = chip.dataset.browserUrl;
      renderBrowserTarget(chip.dataset.browserUrl);
    });
    $('bmActiveSheetBtn')?.addEventListener('click', () => {
      const activeMonth = ui.contentMonth !== 'all' ? ui.contentMonth : toMonthKey(todayKey());
      const u = state.sheets.monthlyCalendars[activeMonth]?.sheetUrl || state.sheets.calendarUrl || '';
      if (!u) { showToast('Add a Sheet URL under Sheets first.'); return; }
      $('browserUrlInput').value = u;
      renderBrowserTarget(u);
    });
    $('bmReportSheetBtn')?.addEventListener('click', () => {
      const u = state.sheets.reportUrl || state.sheets.calendarUrl || '';
      if (!u) { showToast('Add a Report Sheet URL under Sheets first.'); return; }
      $('browserUrlInput').value = u;
      renderBrowserTarget(u);
    });
    $('deviceBannerConnectBtn')?.addEventListener('click', () => { renderSyncModal(); openModal('syncModal'); });
    $('deviceBannerDismissBtn')?.addEventListener('click', () => {
      state.settings.deviceBannerDismissed = true;
      saveState();
      updateSyncUI();
    });
    $('profileNameInput')?.addEventListener('change', e => {
      state.settings.profileName = e.target.value.trim() || 'Junior Editor';
      saveState();
    });
    $('browserSignedInCheck')?.addEventListener('change', e => {
      state.settings.browserSignedIn = e.target.checked;
      saveState();
      updateSyncUI();
    });
    $('copySetupLinkBtn')?.addEventListener('click', copyMultiDeviceSetupLink);
    $('testWebhookBtn')?.addEventListener('click', testSheetConnection);
    $('openSyncFromSideBtn').addEventListener('click', () => { renderSyncModal(); openModal('syncModal'); });
    $('openSyncFromReportsBtn').addEventListener('click', () => { renderSyncModal(); openModal('syncModal'); });

    // Timer
    $('topbarTimerBtn').addEventListener('click', startOrToggleTimer);
    $('timerTogglePauseBtn').addEventListener('click', startOrToggleTimer);
    $('timerFinishLogBtn').addEventListener('click', finishAndLogTimer);
    $('timerDiscardBtn').addEventListener('click', discardTimer);
    $('timerTaskInput').addEventListener('input', e => { state.timer.task = e.target.value; saveState(); });
    $('timerScriptSelect').addEventListener('change', e => { state.timer.scriptCode = e.target.value; saveState(); updateTimerUI(); });
    $('timerTypeSelect').addEventListener('change', e => { state.timer.workType = e.target.value; saveState(); });

    // Smart Automation Command Bar & Scope Toggle
    $('quickCmdForm').addEventListener('submit', runQuickCommand);
    $('quickCmdInput').addEventListener('input', renderQuickCmdLiveUI);
    $('quickCmdHints').addEventListener('click', e => {
      const chip = e.target.closest('[data-cmd-example]');
      if (!chip) return;
      $('quickCmdInput').value = chip.dataset.cmdExample;
      renderQuickCmdLiveUI();
      $('quickCmdInput').focus();
    });
    $('quickCmdSuggest').addEventListener('click', e => {
      const btn = e.target.closest('[data-cmd-pick]');
      if (!btn) return;
      const code = btn.dataset.cmdPick;
      const parts = $('quickCmdInput').value.trim().split(/\s+/);
      parts[parts.length - 1] = code;
      $('quickCmdInput').value = parts.join(' ') + ' ';
      renderQuickCmdLiveUI();
      $('quickCmdInput').focus();
    });
    document.querySelectorAll('[data-content-scope]').forEach(btn => {
      btn.addEventListener('click', () => {
        ui.contentScope = btn.dataset.contentScope;
        saveUiPrefs();
        renderContentView();
      });
    });

    // Content Calendar
    $('newScriptBtn').addEventListener('click', () => openScriptModal());
    $('addMonthBtn').addEventListener('click', addNextMonthlyCalendar);
    $('monthTabsList').addEventListener('click', e => {
      const tab = e.target.closest('[data-month-tab]');
      if (!tab) return;
      ui.contentMonth = tab.dataset.monthTab;
      $('contentMonthFilter').value = ui.contentMonth;
      saveUiPrefs();
      updateSyncUI();
      renderContentView();
    });
    $('openImportSheetBtn')?.addEventListener('click', openImportSheetModal);
    $('contentSearchInput').addEventListener('input', renderContentView);
    $('contentMonthFilter').addEventListener('change', e => { ui.contentMonth = e.target.value; updateSyncUI(); renderContentView(); });
    $('contentSenderFilter').addEventListener('change', renderContentView);
    $('contentPlatformFilter').addEventListener('change', renderContentView);
    $('contentSortSelect').addEventListener('change', renderContentView);
    $('clearContentFiltersBtn').addEventListener('click', clearContentFilters);

    document.querySelectorAll('[data-layout]').forEach(btn => {
      btn.addEventListener('click', () => {
        ui.contentLayout = btn.dataset.layout;
        document.querySelectorAll('[data-layout]').forEach(b => b.classList.toggle('active', b === btn));
        saveUiPrefs();
        renderContentView();
      });
    });
    document.querySelectorAll('[data-pipeline-filter]').forEach(btn => {
      btn.addEventListener('click', () => { ui.contentStatus = btn.dataset.pipelineFilter; renderContentView(); });
    });
    document.querySelectorAll('.status-filter-pill').forEach(btn => {
      btn.addEventListener('click', () => { ui.contentStatus = btn.dataset.status; renderContentView(); });
    });

    // Global delegated clicks for Script ID chips, Edit Script, Jump Date, Drive Files
    document.addEventListener('click', e => {
      const readerFilesBtn = e.target.closest('[data-open-reader-files]');
      if (readerFilesBtn) {
        openReaderModal(readerFilesBtn.dataset.openReaderFiles);
        setTimeout(() => $('readerFilesSection')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 120);
        return;
      }
      const copyDriveBtn = e.target.closest('[data-copy-drive-url]');
      if (copyDriveBtn) { copyText(copyDriveBtn.dataset.copyDriveUrl, 'Copied Drive link!'); return; }
      const editDriveBtn = e.target.closest('[data-edit-drive-file]');
      if (editDriveBtn) { openDriveFileModal(editDriveBtn.dataset.editDriveFile); return; }
      const delDriveBtn = e.target.closest('[data-delete-drive-file]');
      if (delDriveBtn) { deleteDriveFile(delDriveBtn.dataset.deleteDriveFile); return; }
      const readerBtn = e.target.closest('[data-open-reader]');
      if (readerBtn) { openReaderModal(readerBtn.dataset.openReader); return; }
      const editScriptBtn = e.target.closest('[data-edit-script]');
      if (editScriptBtn) { openScriptModal(editScriptBtn.dataset.editScript); return; }
      const stageBtn = e.target.closest('[data-quick-stage]');
      if (stageBtn) { setScriptStage(stageBtn.dataset.id, stageBtn.dataset.quickStage); return; }
      const jumpBtn = e.target.closest('[data-jump-date]');
      if (jumpBtn) {
        ui.searchAllDays = false;
        $('searchScopeBtn').textContent = 'Day';
        $('searchScopeBtn').classList.remove('active');
        selectDate(jumpBtn.dataset.jumpDate);
      }
    });

    // Script Reader & Teleprompter
    $('readerIdBadge').addEventListener('click', () => {
      const s = getScriptById(ui.readerScriptId);
      if (s) copyText(s.code, `Copied Script ID ${s.code}`);
    });
    $('readerPrevBtn').addEventListener('click', () => stepReaderScript(-1));
    $('readerNextBtn').addEventListener('click', () => stepReaderScript(1));
    $('readerEditScriptBtn').addEventListener('click', () => {
      if (ui.readerScriptId) { closeModal('readerModal'); openScriptModal(ui.readerScriptId); }
    });
    $('readerQuickActions').addEventListener('click', e => {
      const btn = e.target.closest('[data-reader-action]');
      if (!btn || !ui.readerScriptId) return;
      const act = btn.dataset.readerAction;
      if (act === 'timer') startTimerForScript(ui.readerScriptId);
      else setScriptStage(ui.readerScriptId, act);
    });
    $('tpPlayBtn').addEventListener('click', toggleTeleprompter);
    $('tpResetBtn').addEventListener('click', () => { stopTeleprompter(); $('readerScriptViewport').scrollTo({ top: 0, behavior: 'smooth' }); });
    $('tpFontDownBtn').addEventListener('click', () => {
      state.settings.readerFontSize = Math.max(13, state.settings.readerFontSize - 2);
      saveState(); renderReaderModal(ui.readerScriptId);
    });
    $('tpFontUpBtn').addEventListener('click', () => {
      state.settings.readerFontSize = Math.min(34, state.settings.readerFontSize + 2);
      saveState(); renderReaderModal(ui.readerScriptId);
    });
    document.querySelectorAll('[data-reader-mode]').forEach(btn => {
      btn.addEventListener('click', () => setReaderMode(btn.dataset.readerMode));
    });
    $('readerCopyScriptBtn').addEventListener('click', () => {
      const s = getScriptById(ui.readerScriptId);
      if (s) copyText(`${s.code} — ${s.title}\n\n${s.script}`, `Copied script ${s.code}`);
    });

    // Script modal
    $('scriptForm').addEventListener('submit', saveScriptForm);
    $('suggestMonthIdBtn').addEventListener('click', () => {
      $('scriptCode').value = suggestNextScriptCode($('scriptMonth').value);
      $('scriptCode').focus();
    });
    $('scriptDeleteBtn').addEventListener('click', () => {
      const id = $('scriptInternalId').value;
      if (id) deleteScriptById(id);
    });

    // Sync modal
    $('saveSyncWebhookBtn').addEventListener('click', () => {
      const rawUrl = $('syncWebhookUrl').value.trim();
      if (rawUrl && extractSpreadsheetId(rawUrl)) {
        const activeMonth = ui.contentMonth !== 'all' ? ui.contentMonth : toMonthKey(todayKey());
        if (!state.sheets.monthlyCalendars[activeMonth]) state.sheets.monthlyCalendars[activeMonth] = { tabName: 'TikTok Calendar', sheetUrl: '', webhookUrl: '' };
        state.sheets.monthlyCalendars[activeMonth].sheetUrl = rawUrl;
        $('syncWebhookUrl').value = '';
        saveState(); updateSyncUI(); renderSyncModal();
        showToast('Saved as Sheet URL & reading Content IDs…');
        importSheetIntoMonth(activeMonth, rawUrl, state.sheets.monthlyCalendars[activeMonth].tabName || 'TikTok Calendar');
        return;
      }
      state.sheets.webhookUrl = rawUrl;
      state.sheets.reportUrl = $('syncReportUrl').value.trim();
      state.sheets.reportTab = $('syncReportTab').value.trim() || 'JA — Junior Editor';
      state.sheets.lastSyncError = '';
      saveState(); updateSyncUI(); renderSyncModal();
      showToast(state.sheets.webhookUrl ? 'Saved Google Sheets webhook URL' : 'Webhook cleared (Local Mode)');
    });
    ['syncReportUrl', 'syncReportTab'].forEach(id => {
      $(id).addEventListener('change', () => {
        state.sheets.reportUrl = $('syncReportUrl').value.trim();
        state.sheets.reportTab = $('syncReportTab').value.trim() || 'Work Report';
        saveState(); updateSyncUI();
      });
    });
    $('addMonthMappingBtn').addEventListener('click', addNextMonthlyCalendar);
    $('monthlyCalendarMappings').addEventListener('input', e => {
      const row = e.target.closest('[data-map-month]');
      const field = e.target.dataset.mapField;
      if (!row || !field) return;
      const m = row.dataset.mapMonth;
      if (!state.sheets.monthlyCalendars[m]) state.sheets.monthlyCalendars[m] = { tabName: '', sheetUrl: '', webhookUrl: '' };
      state.sheets.monthlyCalendars[m][field] = e.target.value.trim();
      saveState();
      updateSyncUI();
    });
    $('monthlyCalendarMappings').addEventListener('click', e => {
      const readBtn = e.target.closest('[data-read-month-sheet]');
      if (readBtn) {
        const m = readBtn.dataset.readMonthSheet;
        const cfg = state.sheets.monthlyCalendars[m] || {};
        importSheetIntoMonth(m, cfg.sheetUrl, cfg.tabName || 'TikTok Calendar');
        return;
      }
      const b = e.target.closest('[data-remove-month-map]');
      if (!b) return;
      const m = b.dataset.removeMonthMap;
      const prevCfg = state.sheets.monthlyCalendars[m] ? { ...state.sheets.monthlyCalendars[m] } : null;
      const removedUnclaimed = state.scripts.filter(s => s.month === m && !s.mine);
      state.scripts = state.scripts.filter(s => s.month !== m || s.mine);
      if (Object.keys(state.sheets.monthlyCalendars).length <= 1) {
        state.sheets.monthlyCalendars[m] = { tabName: 'TikTok Calendar', sheetUrl: '', webhookUrl: '' };
        state.sheets.calendarUrl = '';
      } else {
        delete state.sheets.monthlyCalendars[m];
      }
      if (ui.contentMonth === m) ui.contentMonth = getUniqueMonths()[0] || 'all';
      saveState(); updateSyncUI(); populateDynamicSelects(); renderSyncModal(); renderContentView();
      showToast(`Removed ${formatMonthTabLabel(m)} sheet (${removedUnclaimed.length} unworked IDs cleared)`, 'Undo', () => {
        if (prevCfg) state.sheets.monthlyCalendars[m] = prevCfg;
        removedUnclaimed.forEach(s => { if (!state.scripts.some(x => x.id === s.id)) state.scripts.push(s); });
        ui.contentMonth = m;
        saveState(); updateSyncUI(); populateDynamicSelects(); renderSyncModal(); renderContentView();
      });
    });
    $('syncAutoWriteCheck').addEventListener('change', e => { state.sheets.autoWrite = e.target.checked; saveState(); });
    $('syncUpdateCalendarCheck').addEventListener('change', e => { state.sheets.updateCalendar = e.target.checked; saveState(); });
    $('syncPullCalendarBtn').addEventListener('click', pullCalendarFromWebhook);
    $('syncPushQueueBtn').addEventListener('click', () => flushSyncQueue(false));
    $('syncClearQueueBtn').addEventListener('click', () => { state.syncQueue = []; saveState(); updateSyncUI(); renderSyncModal(); showToast('Sync queue cleared'); });
    $('copyAppsScriptBtn').addEventListener('click', () => copyText(APPS_SCRIPT_TEMPLATE, 'Copied Google Apps Script!'));

    // Import Sheet modal
    document.querySelectorAll('[data-import-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-import-tab]').forEach(b => b.classList.toggle('active', b === btn));
        const t = btn.dataset.importTab;
        $('importTabPaste').classList.toggle('hidden', t !== 'paste');
        $('importTabCsv').classList.toggle('hidden', t !== 'csv');
        $('importTabLink').classList.toggle('hidden', t !== 'link');
      });
    });
    $('pasteSheetInput').addEventListener('input', e => renderSheetImportPreview(parseSheetText(e.target.value)));
    $('importCsvFileInput').addEventListener('change', e => {
      const f = e.target.files?.[0]; if (!f) return;
      const r = new FileReader();
      r.onload = () => renderSheetImportPreview(parseSheetText(String(r.result)));
      r.readAsText(f);
      e.target.value = '';
    });
    $('fetchPublishedCsvBtn').addEventListener('click', async () => {
      const url = $('publishedCsvUrlInput').value.trim();
      if (!url) { showToast('Paste a Google Sheet URL or CSV URL first.'); return; }
      const tab = ($('importSheetTabName')?.value || 'TikTok Calendar').trim();
      const targetMonth = $('importDefaultMonth').value || toMonthKey(todayKey());
      state.sheets.publishedCsvUrl = url; saveState();
      try {
        const rows = await readScriptsFromGoogleSheetUrl(url, tab, targetMonth);
        renderSheetImportPreview(rows);
        showToast(`✓ Read ${rows.length} Content IDs from "${tab}"`);
      } catch (err) {
        showToast(`⚠ ${err.message || 'Could not read Sheet'}`);
      }
    });
    $('downloadTemplateCsvBtn').addEventListener('click', () => {
      const tpl = [
        ['Script ID','Month','Title','Sent By','Platform','Status','Shoot Date','Edit Date','Notes','Link','Script'].join(','),
        ['JAN-001','2027-01','New Year Studio Tour','DM Exec Manager','Reel','To Shoot','','','LED blue/purple','https://docs.google.com/...','"[HOOK] Quick tour of our upgraded setup!"'].join(','),
        ['JAN-002','2027-01','3 Audio Fixes for Creators','Content Writer','TikTok','To Shoot','','','Lav vs shotgun mic','','"[HOOK] Stop fixing bad audio in post!"'].join(',')
      ].join('\n');
      downloadFile(tpl, 'daylog-calendar-template.csv', 'text/csv');
    });
    $('confirmSheetImportBtn').addEventListener('click', () => {
      if (ui.parsedSheetRows.length === 0) return;
      const { added, updated } = upsertScripts(ui.parsedSheetRows, $('importKeepLocalDates').checked);
      saveState();
      $('pasteSheetInput').value = '';
      closeModal('importSheetModal');
      renderContentView();
      showToast(`Imported: ${added} new, ${updated} updated`);
    });

    // Daily Log controls
    $('prevDayBtn').addEventListener('click', () => selectDate(addDays(ui.selectedDate, -1)));
    $('nextDayBtn').addEventListener('click', () => selectDate(addDays(ui.selectedDate, 1)));
    $('todayBtn').addEventListener('click', () => selectDate(todayKey()));
    $('datePickerInput').addEventListener('change', e => { if (e.target.value) selectDate(e.target.value); });
    $('prevWeekBtn').addEventListener('click', () => selectDate(addDays(ui.selectedDate, -7)));
    $('nextWeekBtn').addEventListener('click', () => selectDate(addDays(ui.selectedDate, 7)));
    $('weekStrip').addEventListener('click', e => { const b = e.target.closest('.day-pill'); if (b) selectDate(b.dataset.date); });

    $('captureForm').addEventListener('submit', addDailyEntry);
    $('captureStatusToggle').addEventListener('click', () => {
      ui.captureStatus = ui.captureStatus === 'done' ? 'in_progress' : 'done';
      $('captureStatusToggle').classList.toggle('checked', ui.captureStatus === 'done');
      $('captureSubmitLabel').textContent = ui.captureStatus === 'done' ? 'Log Work' : 'Add Task';
    });
    document.querySelectorAll('.chip-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (ui.selectedDurationChip === btn.dataset.duration) {
          ui.selectedDurationChip = null; $('captureDuration').value = ''; btn.classList.remove('active');
        } else {
          ui.selectedDurationChip = btn.dataset.duration; $('captureDuration').value = btn.dataset.duration;
          document.querySelectorAll('.chip-btn').forEach(b => b.classList.toggle('active', b === btn));
        }
      });
    });
    $('toggleExtraFieldsBtn').addEventListener('click', () => {
      const open = $('captureExtras').classList.contains('hidden');
      $('captureExtras').classList.toggle('hidden', !open);
      $('toggleExtraFieldsBtn').textContent = open ? '− Hide details' : '+ Notes / Link';
      if (open && !$('captureTime').value) $('captureTime').value = currentTimeHHMM();
    });

    $('searchInput').addEventListener('input', () => renderEntriesList());
    $('searchScopeBtn').addEventListener('click', () => {
      ui.searchAllDays = !ui.searchAllDays;
      $('searchScopeBtn').textContent = ui.searchAllDays ? 'All days' : 'Day';
      $('searchScopeBtn').classList.toggle('active', ui.searchAllDays);
      renderEntriesList();
    });
    $('filterType').addEventListener('change', () => renderEntriesList());
    $('sortOrder').addEventListener('change', () => renderEntriesList());
    $('clearFiltersBtn').addEventListener('click', () => {
      $('searchInput').value = ''; $('filterType').value = 'all'; ui.searchAllDays = false;
      $('searchScopeBtn').textContent = 'Day'; $('searchScopeBtn').classList.remove('active');
      renderEntriesList();
    });

    $('entriesContainer').addEventListener('click', e => {
      const b = e.target.closest('[data-action]'); if (!b) return;
      if (b.dataset.action === 'toggle-status') toggleEntryStatus(b.dataset.id);
      if (b.dataset.action === 'edit') openEditModal(b.dataset.id);
      if (b.dataset.action === 'delete') deleteEntry(b.dataset.id);
    });

    ['noteHighlight', 'noteBlockers', 'noteNext'].forEach(id => $(id).addEventListener('input', scheduleNoteSave));
    $('promoteNextBtn').addEventListener('click', promoteNextPlan);
    $('quickCopyEodBtn').addEventListener('click', () => {
      const r = buildReport({ mode: 'daily', format: 'ja_tsv', range: { start: ui.selectedDate, end: ui.selectedDate } });
      copyText(r.text, r.count > 0 ? `Copied ${r.count} row(s) — paste into JA — Junior Editor col A!` : 'Nothing logged on this date yet.');
    });

    // Insights
    document.querySelectorAll('[data-range]').forEach(btn => {
      btn.addEventListener('click', () => {
        ui.insightsRange = btn.dataset.range;
        document.querySelectorAll('[data-range]').forEach(b => b.classList.toggle('active', b === btn));
        renderInsightsView();
      });
    });
    document.querySelectorAll('[data-metric]').forEach(btn => {
      btn.addEventListener('click', () => {
        ui.chartMetric = btn.dataset.metric;
        document.querySelectorAll('[data-metric]').forEach(b => b.classList.toggle('active', b === btn));
        renderDualBarChart(computeDailyStatsMap(buildCombinedTimeline()));
      });
    });
    ['heatmapContainer', 'dailyChartContainer'].forEach(id => {
      $(id).addEventListener('click', e => {
        const t = e.target.closest('[data-date]');
        if (t) { $('chartTooltip').classList.add('hidden'); selectDate(t.dataset.date); }
      });
      attachTooltip($(id));
    });

    // Reports
    document.querySelectorAll('[data-report-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        ui.reportMode = btn.dataset.reportMode;
        document.querySelectorAll('[data-report-mode]').forEach(b => b.classList.toggle('active', b === btn));
        renderReportsView();
      });
    });
    document.querySelectorAll('[data-preset]').forEach(btn => {
      btn.addEventListener('click', () => {
        ui.reportPreset = btn.dataset.preset;
        document.querySelectorAll('[data-preset]').forEach(b => b.classList.toggle('active', b === btn));
        renderReportsView();
      });
    });
    document.querySelectorAll('[data-format]').forEach(btn => {
      btn.addEventListener('click', () => {
        ui.reportFormat = btn.dataset.format;
        document.querySelectorAll('[data-format]').forEach(b => b.classList.toggle('active', b === btn));
        renderReportsView();
      });
    });
    ['reportStart','reportEnd','optIncludeSender','optIncludeDates','optIncludeDuration','optIncludeNotes','optIncludeWrapup']
      .forEach(id => $(id).addEventListener('change', renderReportsView));
    $('copyReportBtn').addEventListener('click', () => copyText(buildReport().text, 'Report copied to clipboard'));
    $('downloadReportBtn').addEventListener('click', () => {
      const r = buildReport();
      downloadFile(r.text, `daylog-studio-${ui.reportMode}-${todayKey()}.${r.ext}`, r.mime);
      showToast(`Downloaded .${r.ext} report`);
    });

    // Edit work log modal
    $('editForm').addEventListener('submit', saveEditForm);
    $('editDeleteBtn').addEventListener('click', () => { closeModal('editModal'); deleteEntry($('editId').value); });

    // Settings & Google Drive Cloud Database
    $('cloudDbSaveBtn')?.addEventListener('click', () => {
      const url = $('cloudDbUrlInput').value.trim();
      const token = $('cloudDbTokenInput').value.trim() || generateSyncToken();
      state.cloudDb = {
        ...(state.cloudDb || {}),
        url,
        token,
        autoSync: $('cloudDbAutoCheck').checked,
        lastError: ''
      };
      $('cloudDbTokenInput').value = token;
      if ($('cloudDbScriptCode')) $('cloudDbScriptCode').textContent = buildDriveDbScript(token);
      saveState(true);
      renderCloudDbStatus();
      showToast(url ? 'Saved Drive DB link ✓ — click "↑ Save to Drive Now" or "↓ Load from Drive Now".' : 'Drive DB disconnected (Local Mode).');
    });
    $('cloudDbGenTokenBtn')?.addEventListener('click', () => {
      const token = generateSyncToken();
      state.cloudDb = { ...(state.cloudDb || {}), token };
      $('cloudDbTokenInput').value = token;
      if ($('cloudDbScriptCode')) $('cloudDbScriptCode').textContent = buildDriveDbScript(token);
      saveState(true);
      showToast('Generated new private sync key — re-copy script if you change it in Apps Script.');
    });
    $('cloudDbAutoCheck')?.addEventListener('change', e => {
      state.cloudDb = { ...(state.cloudDb || {}), autoSync: e.target.checked };
      saveState(true);
    });
    $('cloudDbPushBtn')?.addEventListener('click', () => {
      state.cloudDb = {
        ...(state.cloudDb || {}),
        url: $('cloudDbUrlInput').value.trim(),
        token: $('cloudDbTokenInput').value.trim()
      };
      pushToDriveDb(false);
    });
    $('cloudDbPullBtn')?.addEventListener('click', () => {
      state.cloudDb = {
        ...(state.cloudDb || {}),
        url: $('cloudDbUrlInput').value.trim(),
        token: $('cloudDbTokenInput').value.trim()
      };
      pullFromDriveDb(false, true);
    });
    $('cloudDbCopyLinkBtn')?.addEventListener('click', copyMultiDeviceSetupLink);
    $('copyCloudDbScriptBtn')?.addEventListener('click', () => {
      const tok = $('cloudDbTokenInput')?.value.trim() || state.cloudDb?.token || generateSyncToken();
      if ($('cloudDbTokenInput') && !$('cloudDbTokenInput').value.trim()) $('cloudDbTokenInput').value = tok;
      if ($('cloudDbScriptCode')) $('cloudDbScriptCode').textContent = buildDriveDbScript(tok);
      copyText(buildDriveDbScript(tok), 'Copied Drive DB Apps Script (with your private sync key baked in)!');
    });
    $('dailyGoalInput').addEventListener('change', e => {
      state.settings.dailyGoal = Math.max(1, Math.min(50, Math.round(Number(e.target.value) || 3)));
      e.target.value = String(state.settings.dailyGoal);
      saveState(); if (ui.view === 'daily') renderDailyView();
    });
    $('settingsSenderList').addEventListener('click', e => {
      const b = e.target.closest('[data-remove-sender]'); if (!b) return;
      state.settings.senders = state.settings.senders.filter(s => s !== b.dataset.removeSender);
      saveState(); renderSettingsModal(); populateDynamicSelects();
    });
    $('addSenderForm').addEventListener('submit', e => {
      e.preventDefault();
      const name = $('newSenderName').value.trim(); if (!name) return;
      if (!state.settings.senders.includes(name)) state.settings.senders.push(name);
      $('newSenderName').value = '';
      saveState(); renderSettingsModal(); populateDynamicSelects();
      showToast(`Added sender “${name}”`);
    });
    $('exportJsonBtn').addEventListener('click', () => downloadFile(JSON.stringify(state, null, 2), `daylog-studio-backup-${todayKey()}.json`, 'application/json'));
    $('exportCalendarCsvBtn').addEventListener('click', () => {
      const r = buildReport({ mode: 'sheet', format: 'csv' });
      downloadFile(r.text, `daylog-content-calendar-${todayKey()}.csv`, 'text/csv');
    });
    $('importJsonInput').addEventListener('change', e => {
      const f = e.target.files?.[0]; if (!f) return;
      const r = new FileReader();
      r.onload = () => {
        try {
          ui.pendingImportData = normalizeState(JSON.parse(String(r.result)));
          $('importSummaryText').textContent = `Found ${ui.pendingImportData.scripts.length} scripts & ${ui.pendingImportData.entries.length} logs.`;
          $('importOptions').classList.remove('hidden');
        } catch { showToast('Invalid JSON file.'); }
      };
      r.readAsText(f); e.target.value = '';
    });
    $('importMergeBtn').addEventListener('click', () => {
      if (!ui.pendingImportData) return;
      const { added, updated } = upsertScripts(ui.pendingImportData.scripts, true);
      const ids = new Set(state.entries.map(x => x.id));
      ui.pendingImportData.entries.forEach(en => { if (!ids.has(en.id)) state.entries.push(en); });
      const fileIds = new Set(state.driveFiles.map(x => x.id));
      (ui.pendingImportData.driveFiles || []).forEach(df => { if (!fileIds.has(df.id)) state.driveFiles.push(df); });
      ui.pendingImportData = null; $('importOptions').classList.add('hidden');
      saveState(); renderSettingsModal(); switchView(ui.view);
      showToast(`Merged (${added} new scripts, ${updated} updated)`);
    });
    $('importReplaceBtn').addEventListener('click', () => {
      if (!ui.pendingImportData) return;
      state = ui.pendingImportData; ui.pendingImportData = null;
      $('importOptions').classList.add('hidden');
      saveState(); applyTheme(); updateSyncUI(); renderSettingsModal(); switchView(ui.view);
      showToast('Backup restored');
    });
    $('importCancelBtn').addEventListener('click', () => { ui.pendingImportData = null; $('importOptions').classList.add('hidden'); });
    $('loadSampleDataBtn').addEventListener('click', reloadSampleData);
    $('clearAllBtn').addEventListener('click', () => $('clearConfirmBar').classList.remove('hidden'));
    $('cancelClearAllBtn').addEventListener('click', () => $('clearConfirmBar').classList.add('hidden'));
    $('confirmClearAllBtn').addEventListener('click', () => {
      const theme = state.settings.theme;
      state = createDefaultState(false);
      state.settings.theme = theme;
      idbClearState();
      saveState(); updateSyncUI(); closeModal('settingsModal'); switchView('content');
      showToast('All data cleared');
    });

    // Clear doc iframe src when closing reader modal
    const origCloseReader = () => { $('readerDocIframe').setAttribute('src', 'about:blank'); };
    document.querySelectorAll('[data-close-modal="readerModal"]').forEach(btn => btn.addEventListener('click', origCloseReader));
    $('readerModal').addEventListener('click', e => { if (e.target.id === 'readerModal') origCloseReader(); });

    // Drive Files & Raws (Vault View + Reader Inline Form + Edit Modal)
    $('driveQuickForm')?.addEventListener('submit', e => {
      e.preventDefault();
      const url = $('driveQuickUrl').value.trim();
      if (!safeUrl(url)) { showToast('⚠ Paste a valid https:// Google Drive link.'); return; }
      const scriptCode = $('driveQuickScript').value || '';
      const item = createDriveFile({
        scriptCode,
        url,
        tag: $('driveQuickTag').value || 'raw',
        label: $('driveQuickLabel').value.trim(),
        note: $('driveQuickNote').value.trim()
      });
      if (scriptCode) {
        const s = getScriptByCode(scriptCode);
        if (s) s.mine = true;
      }
      saveState();
      $('driveQuickUrl').value = '';
      $('driveQuickLabel').value = '';
      $('driveQuickNote').value = '';
      renderFilesView();
      showToast(`Tagged ${DRIVE_TAG_META[item.tag].short}: “${item.label}”`);
    });
    $('filesSearchInput')?.addEventListener('input', renderFilesView);
    $('filesLinkFilter')?.addEventListener('change', e => { ui.fileLinkFilter = e.target.value; renderFilesView(); });
    $('clearFilesFiltersBtn')?.addEventListener('click', () => {
      $('filesSearchInput').value = '';
      ui.fileTagFilter = 'all';
      ui.fileLinkFilter = 'all';
      renderFilesView();
    });
    document.querySelectorAll('[data-file-tag]').forEach(btn => {
      btn.addEventListener('click', () => {
        ui.fileTagFilter = btn.dataset.fileTag;
        renderFilesView();
      });
    });
    document.querySelectorAll('[data-files-kpi]').forEach(btn => {
      btn.addEventListener('click', () => {
        const k = btn.dataset.filesKpi;
        if (k === 'all') { ui.fileTagFilter = 'all'; ui.fileLinkFilter = 'all'; }
        else if (k === 'raw') { ui.fileTagFilter = 'raw'; ui.fileLinkFilter = 'all'; }
        else if (k === 'linked') { ui.fileTagFilter = 'all'; ui.fileLinkFilter = 'linked'; }
        else if (k === 'shared') { ui.fileTagFilter = 'all'; ui.fileLinkFilter = 'shared'; }
        renderFilesView();
      });
    });
    $('exportFilesCsvBtn')?.addEventListener('click', () => {
      const header = ['Tag', 'Type', 'Script ID', 'Label', 'Note', 'URL', 'Added'];
      const rows = [header.map(csvCell).join(',')];
      state.driveFiles.forEach(f => {
        rows.push([
          DRIVE_TAG_META[f.tag].label,
          detectDriveKind(f.url),
          f.scriptCode || 'Shared',
          f.label,
          f.note || '',
          f.url,
          toDateKey(new Date(f.createdAt || Date.now()))
        ].map(csvCell).join(','));
      });
      downloadFile(rows.join('\n'), `daylog-drive-files-${todayKey()}.csv`, 'text/csv');
      showToast('Exported Drive files CSV');
    });
    $('readerToggleAddFileBtn')?.addEventListener('click', () => {
      const form = $('readerFileForm');
      const open = form.classList.contains('hidden');
      form.classList.toggle('hidden', !open);
      if (open) $('readerFileUrl').focus();
    });
    $('readerCancelFileBtn')?.addEventListener('click', () => $('readerFileForm').classList.add('hidden'));
    $('readerFileForm')?.addEventListener('submit', e => {
      e.preventDefault();
      const s = getScriptById(ui.readerScriptId);
      if (!s) return;
      const url = $('readerFileUrl').value.trim();
      if (!safeUrl(url)) { showToast('⚠ Paste a valid https:// Drive link.'); return; }
      const item = createDriveFile({
        scriptCode: s.code,
        url,
        tag: $('readerFileTag').value || 'raw',
        label: $('readerFileLabel').value.trim(),
        note: $('readerFileNote').value.trim()
      });
      s.mine = true;
      saveState();
      $('readerFileUrl').value = '';
      $('readerFileLabel').value = '';
      $('readerFileNote').value = '';
      $('readerFileForm').classList.add('hidden');
      renderReaderFiles(s);
      if (ui.view === 'content') renderContentView();
      if (ui.view === 'files') renderFilesView();
      showToast(`Tagged ${DRIVE_TAG_META[item.tag].short} on ${s.code}`);
    });
    $('driveFileEditForm')?.addEventListener('submit', saveDriveFileEdit);
    $('driveEditDeleteBtn')?.addEventListener('click', () => {
      const id = $('driveEditId').value;
      closeModal('driveFileModal');
      if (id) deleteDriveFile(id);
    });

    // Modal closing
    document.querySelectorAll('[data-close-modal]').forEach(btn => btn.addEventListener('click', () => closeModal(btn.dataset.closeModal)));
    document.querySelectorAll('.modal-backdrop').forEach(bd => bd.addEventListener('click', e => { if (e.target === bd) closeModal(bd.id); }));

    // Keyboard shortcuts
    document.addEventListener('keydown', e => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (isAnyModalOpen()) return;
        if (ui.view !== 'content') switchView('content');
        setTimeout(() => $('quickCmdInput').focus(), 40);
        return;
      }
      if (e.key === 'Escape') {
        ['readerModal','syncModal','scriptModal','importSheetModal','editModal','driveFileModal','settingsModal','shortcutsModal'].forEach(closeModal);
        return;
      }
      const readerOpen = !$('readerModal').classList.contains('hidden');
      const tag = e.target?.tagName?.toLowerCase() || '';
      const typing = ['input','textarea','select'].includes(tag) || e.target?.isContentEditable;
      if (readerOpen && !typing) {
        if (e.code === 'Space' && tag !== 'button') { e.preventDefault(); toggleTeleprompter(); }
        if (e.key === 'ArrowLeft') stepReaderScript(-1);
        if (e.key === 'ArrowRight') stepReaderScript(1);
        return;
      }
      if (typing || isAnyModalOpen() || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '?') openModal('shortcutsModal');
      else if (e.key.toLowerCase() === 'n') { if (ui.view === 'daily') $('captureTitle').focus(); else openScriptModal(); }
      else if (e.key === '/') { e.preventDefault(); if (ui.view === 'daily') $('searchInput').focus(); else $('contentSearchInput').focus(); }
      else if (e.key.toLowerCase() === 's') startOrToggleTimer();
      else if (e.key.toLowerCase() === 't' && ui.view === 'daily') selectDate(todayKey());
      else if (e.key === 'ArrowLeft' && ui.view === 'daily') selectDate(addDays(ui.selectedDate, -1));
      else if (e.key === 'ArrowRight' && ui.view === 'daily') selectDate(addDays(ui.selectedDate, 1));
      else if (e.key === '1') switchView('content');
      else if (e.key === '2') switchView('daily');
      else if (e.key === '3') switchView('files');
      else if (e.key === '4') switchView('insights');
      else if (e.key === '5') switchView('reports');
    });

    window.addEventListener('storage', e => {
      if (e.key === STORAGE_KEY) {
        state = loadState(); applyTheme(); updateSyncUI(); ensureTimerTicker(); updateTimerUI(); switchView(ui.view, false);
      }
    });

    // Flush any pending Drive save when leaving tab/app; auto-pull latest when returning on another device
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (drivePushTimer && state.cloudDb?.url && state.cloudDb?.autoSync) {
          clearTimeout(drivePushTimer);
          drivePushTimer = null;
          pushToDriveDb(true, true);
        }
      } else if (state.cloudDb?.url && state.cloudDb?.autoSync && !driveBusy && !drivePushTimer && Date.now() - lastDrivePullCheckMs > 15000) {
        pullFromDriveDb(true, false);
      }
    });
    window.addEventListener('pagehide', () => {
      if (drivePushTimer && state.cloudDb?.url && state.cloudDb?.autoSync) {
        clearTimeout(drivePushTimer);
        drivePushTimer = null;
        pushToDriveDb(true, true);
      }
    });
  }

  /* ==================== INIT ==================== */
  async function recoverFromIndexedDbIfNeeded() {
    const idbData = await idbLoadState();
    const localScripts = state.scripts.length;
    const localEntries = state.entries.length;
    const localFiles = state.driveFiles.length;
    const localQueue = state.syncQueue.length;
    const localRich = localScripts > 0 || localEntries > 0 || localFiles > 0;

    if (!idbData) {
      if (localRich || localQueue > 0) idbSaveState(state);
      return;
    }

    const idbScripts = Array.isArray(idbData.scripts) ? idbData.scripts.length : 0;
    const idbEntries = Array.isArray(idbData.entries) ? idbData.entries.length : 0;
    const idbFiles = Array.isArray(idbData.driveFiles) ? idbData.driveFiles.length : 0;
    const shouldRestore = (localScripts === 0 && idbScripts > 0) ||
      (localEntries === 0 && idbEntries > 0) ||
      (localFiles === 0 && idbFiles > 0);

    if (shouldRestore) {
      const restored = normalizeState(idbData);
      if (localScripts === 0 && restored.scripts.length > 0) state.scripts = restored.scripts;
      if (localEntries === 0 && restored.entries.length > 0) state.entries = restored.entries;
      if (localFiles === 0 && restored.driveFiles.length > 0) state.driveFiles = restored.driveFiles;
      if (state.syncQueue.length === 0 && restored.syncQueue.length > 0) state.syncQueue = restored.syncQueue;
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch {}
      applyTheme();
      updateSyncUI();
      if (ui.view === 'content') renderContentView();
      if (ui.view === 'daily') renderDailyView();
      if (ui.view === 'files') renderFilesView();
      if (ui.view === 'insights') renderInsightsView();
      if (ui.view === 'reports') renderReportsView();
      requestAnimationFrame(positionNavIndicator);
      showToast('Restored saved scripts & logs from browser backup ✓');
      return;
    }

    // Only overwrite IDB backup when local actually has data (never clobber a good backup with empty arrays!)
    if (localRich) idbSaveState(state);
  }

  function init() {
    requestPersistentStorage();
    applySetupHashIfPresent();
    applyTheme();
    updateSyncUI();
    bindEvents();
    ensureTimerTicker();
    updateTimerUI();
    // Restore last active view, month, scope & layout on reload
    document.querySelectorAll('.nav-tab').forEach(btn => {
      const active = btn.dataset.view === ui.view;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    ['viewContent', 'viewDaily', 'viewFiles', 'viewInsights', 'viewReports'].forEach(id => {
      $(id).classList.toggle('active', id === `view${ui.view[0].toUpperCase()}${ui.view.slice(1)}`);
    });
    document.querySelectorAll('[data-layout]').forEach(b => b.classList.toggle('active', b.dataset.layout === ui.contentLayout));
    if (ui.view === 'content') renderContentView();
    if (ui.view === 'daily') renderDailyView();
    if (ui.view === 'files') renderFilesView();
    if (ui.view === 'insights') renderInsightsView();
    if (ui.view === 'reports') renderReportsView();
    requestAnimationFrame(positionNavIndicator);
    if (storageBlocked) {
      showToast('⚠ Browser storage is blocked (private/incognito tab?) — data may not persist after closing.');
    }
    recoverFromIndexedDbIfNeeded().then(() => {
      if (state.cloudDb && state.cloudDb.url && state.cloudDb.autoSync) {
        const localEmpty = state.scripts.length === 0 && state.entries.length === 0 && state.driveFiles.length === 0;
        pullFromDriveDb(true, openedFromSetupLink || localEmpty);
      }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

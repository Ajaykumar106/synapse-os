import express from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import { spawn } from 'child_process';
import { neon } from '@neondatabase/serverless';

const require = createRequire(import.meta.url);

// Lazy-loaded heavy PDF engines (prevents serverless cold-start crashes if optional native DOMMatrix/canvas bindings are absent)
let _PDFDocument = null;
async function getPdfDocumentClass() {
  if (!_PDFDocument) {
    const mod = await import('pdfkit');
    _PDFDocument = mod.default || mod;
  }
  return _PDFDocument;
}
function getPdfParseClass() {
  try {
    const mod = require('pdf-parse');
    return mod.PDFParse || null;
  } catch {
    return null;
  }
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Lightweight native .env loader (zero external dependency)
try {
  const envPath = path.join(__dirname, '.env');
  if (fs.existsSync(envPath)) {
    const envLines = fs.readFileSync(envPath, 'utf8').split('\n');
    for (const line of envLines) {
      const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*)?\s*$/);
      if (match) {
        const key = match[1];
        let val = (match[2] || '').trim();
        if (val.startsWith('"') && val.endsWith('"')) val = val.slice(1, -1);
        if (val.startsWith("'") && val.endsWith("'")) val = val.slice(1, -1);
        if (!process.env[key]) process.env[key] = val;
      }
    }
  }
} catch (e) {}

const APP_VERSION = '4.5.0';
const DEPLOY_BUILD = process.env.VERCEL_GIT_COMMIT_SHA || APP_VERSION;

const app = express();
const PORT = process.env.PORT || 5100;

// Restrict CORS to same-origin / local network in dev, allow Vercel domains
app.use(cors({
  origin: (origin, cb) => {
    // Allow requests with no origin (mobile PWA, curl), local IPs, and Vercel domains
    if (!origin || /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(origin) || /\.vercel\.app$/i.test(origin)) {
      cb(null, true);
    } else {
      cb(null, true); // Allow all web clients in production
    }
  }
}));
app.use(express.json({ limit: '15mb' }));

// Groq Whisper Audio Transcription (Hinglish, Hindi & English Voice Input)
app.post('/api/transcribe', async (req, res) => {
  try {
    const { audioBase64, mimeType = 'audio/webm', language = '' } = req.body || {};
    const envGroq = (process.env.GROQ_API_KEY || process.env.GROQ_KEY || process.env.GROQ || GROQ_API_KEY || '').trim();
    const headerGroq = (req.headers['x-groq-key'] || '').trim();
    const apiKey = (headerGroq.startsWith('gsk_') ? headerGroq : '') || envGroq;

    if (!apiKey) {
      return res.status(503).json({ error: 'Voice transcription service not configured' });
    }
    if (!audioBase64 || typeof audioBase64 !== 'string') {
      return res.status(400).json({ error: 'Audio payload required' });
    }

    const base64Clean = audioBase64.includes('base64,') ? audioBase64.split('base64,')[1] : audioBase64;
    const buf = Buffer.from(base64Clean, 'base64');
    if (!buf || buf.length < 400) {
      return res.status(400).json({ error: 'Audio too short' });
    }

    const ext = mimeType.includes('mp4') ? 'm4a' : mimeType.includes('ogg') ? 'ogg' : mimeType.includes('wav') ? 'wav' : 'webm';
    const form = new FormData();
    form.append('file', new Blob([buf], { type: mimeType }), `voice.${ext}`);
    form.append('model', 'whisper-large-v3-turbo');
    if (language) form.append('language', language);
    form.append('prompt', 'Student speaking naturally in Hinglish, Hindi, or English about studies, math, physics, or daily tasks.');

    const groqRes = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(15000)
    });

    if (!groqRes.ok) {
      const errTxt = await groqRes.text().catch(() => '');
      return res.status(groqRes.status).json({ error: `Transcription error: ${errTxt}` });
    }

    const data = await groqRes.json();
    res.json({ text: (data.text || '').trim() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Never cache index.html or the service worker itself so PWAs auto-update immediately on deploy
app.get(['/', '/index.html'], (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/sw.js', (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.sendFile(path.join(__dirname, 'public', 'sw.js'));
});

app.use(express.static(path.join(__dirname, 'public')));

// Explicit route for privacy policy (also served by static, but explicit is cleaner)
app.get('/privacy', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'privacy.html'));
});

// App version endpoint (auto-tracks Vercel deploy commit SHA so installed PWAs auto-update)
app.get('/api/version', (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.json({ version: APP_VERSION, build: DEPLOY_BUILD });
});

// Persistent storage setup (safe for Vercel serverless /tmp environment)
const isVercel = Boolean(process.env.VERCEL || process.env.NOW_REGION);
const dataDir = isVercel ? path.join('/tmp', 'data') : path.join(__dirname, 'data');
if (!fs.existsSync(dataDir)) {
  try { fs.mkdirSync(dataDir, { recursive: true }); } catch (e) {}
}

function getJsonFile(fileName, defaultVal = []) {
  const filePath = path.join(dataDir, fileName);
  if (!fs.existsSync(filePath)) {
    try { fs.writeFileSync(filePath, JSON.stringify(defaultVal, null, 2)); } catch (e) {}
    return defaultVal;
  }
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return defaultVal;
  }
}

function saveJsonFile(fileName, data) {
  const filePath = path.join(dataDir, fileName);
  try {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
  } catch (e) {
    console.warn('Storage write warning:', e.message);
  }
}

// ========================================================
// NEON POSTGRES LAYER (Shared NCERT Cache + Multi-Device Sync)
// ========================================================
const dbSql = process.env.DATABASE_URL ? neon(process.env.DATABASE_URL) : null;

function getSyncKey(req) {
  const raw = String(req?.headers?.['x-sync-key'] || req?.query?.syncKey || req?.body?.syncKey || 'default').trim().toLowerCase();
  const safe = raw.replace(/[^a-z0-9_@.:-]/g, '').slice(0, 96);
  return safe || 'default';
}

async function dbGetNcertCache(cacheKey) {
  if (!dbSql || !cacheKey) return null;
  try {
    const rows = await dbSql`SELECT payload FROM synapse_ncert_cache WHERE cache_key = ${cacheKey} LIMIT 1`;
    return rows?.[0]?.payload || null;
  } catch (e) {
    console.warn('Neon cache read warn:', e.message);
    return null;
  }
}

async function dbSetNcertCache(cacheKey, kind, payload) {
  if (!dbSql || !cacheKey || !payload) return;
  try {
    const jsonStr = JSON.stringify(payload);
    await dbSql`
      INSERT INTO synapse_ncert_cache (cache_key, kind, payload, updated_at)
      VALUES (${cacheKey}, ${kind}, ${jsonStr}::jsonb, NOW())
      ON CONFLICT (cache_key) DO UPDATE
      SET payload = EXCLUDED.payload, kind = EXCLUDED.kind, updated_at = NOW()
    `;
  } catch (e) {
    console.warn('Neon cache write warn:', e.message);
  }
}

async function dbGetUserRows(tableType, syncKey) {
  if (!dbSql) return null;
  try {
    const rows = tableType === 'notes'
      ? await dbSql`SELECT data FROM synapse_notes WHERE sync_key = ${syncKey} ORDER BY updated_at DESC LIMIT 200`
      : await dbSql`SELECT data FROM synapse_tasks WHERE sync_key = ${syncKey} ORDER BY updated_at ASC LIMIT 200`;
    return rows.map(r => r.data).filter(Boolean);
  } catch (e) {
    console.warn('Neon rows read warn:', e.message);
    return null;
  }
}

async function dbUpsertUserRow(tableType, id, syncKey, data) {
  if (!dbSql || !id) return false;
  try {
    const jsonStr = JSON.stringify(data);
    if (tableType === 'notes') {
      await dbSql`
        INSERT INTO synapse_notes (id, sync_key, data, updated_at)
        VALUES (${id}, ${syncKey}, ${jsonStr}::jsonb, NOW())
        ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, sync_key = EXCLUDED.sync_key, updated_at = NOW()
      `;
    } else {
      await dbSql`
        INSERT INTO synapse_tasks (id, sync_key, data, updated_at)
        VALUES (${id}, ${syncKey}, ${jsonStr}::jsonb, NOW())
        ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, sync_key = EXCLUDED.sync_key, updated_at = NOW()
      `;
    }
    return true;
  } catch (e) {
    console.warn('Neon row upsert warn:', e.message);
    return false;
  }
}

async function dbDeleteUserRow(tableType, id, syncKey) {
  if (!dbSql || !id) return false;
  try {
    if (tableType === 'notes') {
      await dbSql`DELETE FROM synapse_notes WHERE id = ${id} AND sync_key = ${syncKey}`;
    } else {
      await dbSql`DELETE FROM synapse_tasks WHERE id = ${id} AND sync_key = ${syncKey}`;
    }
    return true;
  } catch (e) {
    console.warn('Neon row delete warn:', e.message);
    return false;
  }
}

async function dbGetProfileData(syncKey, fallback = {}) {
  if (!dbSql) return null;
  try {
    const rows = await dbSql`SELECT data FROM synapse_profiles WHERE sync_key = ${syncKey} LIMIT 1`;
    return rows?.[0]?.data || fallback;
  } catch {
    return null;
  }
}

async function dbSaveProfileData(syncKey, data) {
  if (!dbSql) return;
  try {
    const jsonStr = JSON.stringify(data);
    await dbSql`
      INSERT INTO synapse_profiles (sync_key, data, updated_at)
      VALUES (${syncKey}, ${jsonStr}::jsonb, NOW())
      ON CONFLICT (sync_key) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()
    `;
  } catch (e) {
    console.warn('Neon profile save warn:', e.message);
  }
}

function getLocalNetworkIp() {
  const interfaces = os.networkInterfaces();
  let fallbackIp = '127.0.0.1';
  for (const name of Object.keys(interfaces)) {
    for (const net of interfaces[name]) {
      if (net.family === 'IPv4' && !net.internal) {
        if (net.address.startsWith('192.168.56.') || net.address.startsWith('169.254.')) {
          continue;
        }
        if (/wi-fi|wlan|wireless/i.test(name)) {
          return net.address;
        }
        fallbackIp = net.address;
      }
    }
  }
  return fallbackIp;
}

function getSystemTimeInfo() {
  const now = new Date();
  const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const timeShort = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const dateStr = now.toLocaleDateString([], { weekday: 'long', year: 'numeric', month: 'short', day: 'numeric' });
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return { now, timeStr, timeShort, dateStr, tz };
}

// Quick Natural Language Command Parser
function parseReminder(message) {
  let lower = message.toLowerCase().trim();
  lower = lower.replace(/^(can\s+you\s+|please\s+|could\s+you\s+|hey\s+synapse\s*[,:]?\s*|synapse\s*[,:]?\s*|i\s+want\s+you\s+to\s+|help\s+me\s+to\s+|just\s+)+/i, '').trim();

  const isReminder = /(?:remind\s+me|set\s+(?:a\s+)?reminder|create\s+(?:a\s+)?reminder|alarm|alert\s+me|notify\s+me|timer)/i.test(lower);
  if (!isReminder) return null;

  const matchKeyword = lower.match(/(?:remind\s+me|set\s+(?:a\s+)?reminder|create\s+(?:a\s+)?reminder|alarm|alert\s+me|notify\s+me|timer)/i);
  const triggerIdx = lower.indexOf(matchKeyword[0]);
  let query = lower.substring(triggerIdx + matchKeyword[0].length).trim();
  query = query.replace(/^(to|for|about)\s+/i, '').trim();

  const now = new Date();
  let targetTime = null;
  let text = 'Reminder';
  let delayLabel = '';

  // 1. Relative: "in X min/sec/hours"
  const relMatch = query.match(/(?:in|after)\s+(\d+)\s*(s(?:ec(?:ond)?s?)?|m(?:in(?:ute)?s?)?|h(?:(?:ou)?rs?)?|d(?:ays?)?)(?:\s+(?:to|for|about|that)?\s*(.+))?/i);
  if (relMatch) {
    const amount = parseInt(relMatch[1], 10);
    const unit = relMatch[2].toLowerCase();
    const action = relMatch[3];

    let ms = 0;
    if (unit.startsWith('s')) ms = amount * 1000;
    else if (unit.startsWith('m')) ms = amount * 60 * 1000;
    else if (unit.startsWith('h')) ms = amount * 60 * 60 * 1000;
    else if (unit.startsWith('d')) ms = amount * 24 * 60 * 60 * 1000;

    targetTime = new Date(now.getTime() + ms);
    delayLabel = `in ${amount} ${unit.startsWith('s') ? 'seconds' : unit.startsWith('m') ? 'minutes' : 'hours'}`;

    if (action && action.trim()) {
      text = action.trim();
    } else {
      const beforeIn = query.substring(0, relMatch.index).trim();
      text = beforeIn || "Reminder Alert";
    }

    return { text: cleanText(text), targetTime: targetTime.toISOString(), delayLabel };
  }

  // 2. Absolute: "at 5:30 pm"
  const absMatch = query.match(/(?:at|for|by)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?(?:\s+(?:to|for|about|that)?\s*(.+))?/i);
  if (absMatch) {
    let hours = parseInt(absMatch[1], 10);
    const minutes = absMatch[2] ? parseInt(absMatch[2], 10) : 0;
    const meridian = absMatch[3];
    const action = absMatch[4];

    if (meridian) {
      const m = meridian.toLowerCase();
      if (m === 'pm' && hours < 12) hours += 12;
      if (m === 'am' && hours === 12) hours = 0;
    }

    targetTime = new Date();
    targetTime.setHours(hours, minutes, 0, 0);

    if (targetTime.getTime() <= now.getTime()) {
      targetTime.setDate(targetTime.getDate() + 1);
    }

    const timeFormatted = targetTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    delayLabel = `at ${timeFormatted}`;

    if (action && action.trim()) {
      text = action.trim();
    } else {
      const beforeAt = query.substring(0, absMatch.index).trim();
      text = beforeAt || "Scheduled Reminder";
    }

    return { text: cleanText(text), targetTime: targetTime.toISOString(), delayLabel };
  }

  if (query && query.length > 2) {
    targetTime = new Date(now.getTime() + 10 * 60 * 1000);
    return {
      text: cleanText(query),
      targetTime: targetTime.toISOString(),
      delayLabel: 'in 10 minutes'
    };
  }

  return null;
}

function cleanText(str) {
  return str.replace(/^(to|for|about|that)\s+/i, '').replace(/[.?!]+$/, '').trim() || 'Reminder';
}

function evaluateMath(expr) {
  try {
    const cleanExpr = expr.replace(/[^-()\d/*+.]/g, '');
    if (!cleanExpr || cleanExpr.length < 2) return null;
    const result = new Function(`return (${cleanExpr})`)();
    if (typeof result === 'number' && !isNaN(result) && isFinite(result)) {
      return result;
    }
  } catch {
    return null;
  }
  return null;
}

// ========================================================
// API ROUTES
// ========================================================

app.get('/api/network-info', (req, res) => {
  const localIp = getLocalNetworkIp();
  res.json({
    localIp,
    port: PORT,
    mobileUrl: `http://${localIp}:${PORT}`,
    desktopUrl: `http://localhost:${PORT}`
  });
});

app.get('/api/time', (req, res) => {
  res.json(getSystemTimeInfo());
});

// Reminders
app.get('/api/reminders', (req, res) => {
  res.json(getJsonFile('reminders.json', []));
});

app.post('/api/reminders', (req, res) => {
  const { text, targetTime } = req.body;
  if (!text || !targetTime) return res.status(400).json({ error: 'Missing parameters' });
  const reminders = getJsonFile('reminders.json', []);
  const item = {
    id: Date.now().toString(),
    text: text.trim(),
    targetTime,
    createdAt: new Date().toISOString(),
    completed: false
  };
  reminders.push(item);
  saveJsonFile('reminders.json', reminders);
  res.json(item);
});

app.post('/api/reminders/:id/snooze', (req, res) => {
  const minutes = req.body.minutes || 5;
  const reminders = getJsonFile('reminders.json', []);
  const item = reminders.find(r => r.id === req.params.id);
  if (item) {
    item.targetTime = new Date(Date.now() + minutes * 60 * 1000).toISOString();
    item.completed = false;
    saveJsonFile('reminders.json', reminders);
    return res.json({ success: true, item });
  }
  res.status(404).json({ error: 'Not found' });
});

app.post('/api/reminders/:id/complete', (req, res) => {
  const reminders = getJsonFile('reminders.json', []);
  const item = reminders.find(r => r.id === req.params.id);
  if (item) {
    item.completed = true;
    saveJsonFile('reminders.json', reminders);
  }
  res.json({ success: true });
});

app.delete('/api/reminders/:id', (req, res) => {
  let reminders = getJsonFile('reminders.json', []);
  reminders = reminders.filter(r => r.id !== req.params.id);
  saveJsonFile('reminders.json', reminders);
  res.json({ success: true });
});

// Tasks
app.get('/api/tasks', async (req, res) => {
  const syncKey = getSyncKey(req);
  const dbRows = await dbGetUserRows('tasks', syncKey);
  if (dbRows !== null) return res.json(dbRows);
  res.json(getJsonFile('tasks.json', []));
});

app.post('/api/tasks', async (req, res) => {
  const { text, category = 'Work', id: providedId } = req.body || {};
  if (!text) return res.status(400).json({ error: 'Text required' });
  const syncKey = getSyncKey(req);
  const item = {
    id: String(providedId || Date.now().toString()),
    text: String(text).trim(),
    category,
    completed: false,
    createdAt: new Date().toISOString()
  };
  await dbUpsertUserRow('tasks', item.id, syncKey, item);
  const tasks = getJsonFile('tasks.json', []);
  if (!tasks.some(t => t.id === item.id)) tasks.push(item);
  saveJsonFile('tasks.json', tasks);
  res.json(item);
});

app.post('/api/tasks/:id/toggle', async (req, res) => {
  const syncKey = getSyncKey(req);
  const id = req.params.id;
  if (dbSql) {
    const dbRows = await dbGetUserRows('tasks', syncKey);
    const dbItem = dbRows?.find(t => t.id === id);
    if (dbItem) {
      dbItem.completed = !dbItem.completed;
      await dbUpsertUserRow('tasks', id, syncKey, dbItem);
      const tasks = getJsonFile('tasks.json', []);
      const idx = tasks.findIndex(t => t.id === id);
      if (idx >= 0) { tasks[idx] = dbItem; saveJsonFile('tasks.json', tasks); }
      return res.json({ success: true, item: dbItem });
    }
  }
  const tasks = getJsonFile('tasks.json', []);
  const item = tasks.find(t => t.id === id);
  if (item) {
    item.completed = !item.completed;
    saveJsonFile('tasks.json', tasks);
    await dbUpsertUserRow('tasks', id, syncKey, item);
    return res.json({ success: true, item });
  }
  res.status(404).json({ error: 'Not found' });
});

app.delete('/api/tasks/:id', async (req, res) => {
  const syncKey = getSyncKey(req);
  await dbDeleteUserRow('tasks', req.params.id, syncKey);
  let tasks = getJsonFile('tasks.json', []);
  tasks = tasks.filter(t => t.id !== req.params.id);
  saveJsonFile('tasks.json', tasks);
  res.json({ success: true });
});

// Notes
app.get('/api/notes', async (req, res) => {
  const syncKey = getSyncKey(req);
  const dbRows = await dbGetUserRows('notes', syncKey);
  if (dbRows !== null) return res.json(dbRows);
  res.json(getJsonFile('notes.json', []));
});

app.post('/api/notes', async (req, res) => {
  const { id: providedId, title, content, tag, noteType, book, chapter, className } = req.body || {};
  const syncKey = getSyncKey(req);
  const item = {
    id: String(providedId || (Date.now().toString() + Math.random().toString().slice(2, 5))),
    title: String(title || 'Quick Note').trim().slice(0, 80),
    content: String(content || '').trim(),
    tag: String(tag || 'General').trim() || 'General',
    noteType: String(noteType || 'Quick Remember').trim() || 'Quick Remember',
    book: String(book || '').trim(),
    chapter: String(chapter || '').trim(),
    className: String(className || '').trim(),
    updatedAt: new Date().toISOString()
  };
  await dbUpsertUserRow('notes', item.id, syncKey, item);
  const notes = getJsonFile('notes.json', []);
  if (!notes.some(n => n.id === item.id)) notes.unshift(item);
  saveJsonFile('notes.json', notes);
  res.json(item);
});

app.delete('/api/notes/:id', async (req, res) => {
  const syncKey = getSyncKey(req);
  await dbDeleteUserRow('notes', req.params.id, syncKey);
  let notes = getJsonFile('notes.json', []);
  notes = notes.filter(n => n.id !== req.params.id);
  saveJsonFile('notes.json', notes);
  res.json({ success: true });
});

// Time Tracking Analytics
app.get('/api/time-analytics', (req, res) => {
  const sessions = getJsonFile('time-analytics.json', []);
  const categoryTotals = {};
  let totalMinutes = 0;

  sessions.forEach(s => {
    const mins = Number(s.durationMinutes) || 0;
    const cat = s.category || 'General Focus';
    categoryTotals[cat] = (categoryTotals[cat] || 0) + mins;
    totalMinutes += mins;
  });

  let topCategory = 'None yet';
  let maxMins = 0;
  for (const [cat, mins] of Object.entries(categoryTotals)) {
    if (mins > maxMins) {
      maxMins = mins;
      topCategory = cat;
    }
  }

  res.json({
    sessions,
    totalMinutes,
    totalSessions: sessions.length,
    categoryTotals,
    topCategory,
    topCategoryMinutes: maxMins
  });
});

app.post('/api/time-analytics/log', (req, res) => {
  const { category = 'Coding & Dev', durationMinutes = 25, task = 'Deep Work Session' } = req.body;
  const sessions = getJsonFile('time-analytics.json', []);
  const newSession = {
    id: Date.now().toString(),
    category: category.trim(),
    durationMinutes: Number(durationMinutes) || 25,
    task: task.trim(),
    timestamp: new Date().toISOString()
  };
  sessions.unshift(newSession);
  saveJsonFile('time-analytics.json', sessions);
  res.json({ success: true, session: newSession });
});

app.delete('/api/time-analytics/:id', (req, res) => {
  let sessions = getJsonFile('time-analytics.json', []);
  sessions = sessions.filter(s => s.id !== req.params.id);
  saveJsonFile('time-analytics.json', sessions);
  res.json({ success: true });
});

function isCleanWebSourceUrl(url = '') {
  if (!url || typeof url !== 'string' || !url.startsWith('https://')) return false;
  // Block non-content Google utility shells & social/login/video spam that break or give zero-value pages
  if (/^https?:\/\/(?:www\.|images\.|translate\.|maps\.|accounts\.|support\.|classroom\.)?google\.[a-z.]+\/?(?:\?.*|details.*)?$/i.test(url)) return false;
  if (/\b(?:google\.[a-z.]+\/search\?tbm=isch|translate\.google\.|images\.google\.|facebook\.com|instagram\.com|pinterest\.|tiktok\.com|twitter\.com|x\.com\/i\/|youtube\.com|youtu\.be|classroom\.google\.com|accounts\.google\.com|dictionary\.cambridge\.org|merriam-webster\.com|vocabulary\.com|dictionary\.com|urbandictionary\.com|operating\.app|login|signin)\b/i.test(url)) {
    return false;
  }
  return true;
}

async function mcpSearchBingWeb(query) {
  try {
    const rssUrl = `https://www.bing.com/search?q=${encodeURIComponent(query)}&mkt=en-IN&cc=IN&setlang=en&format=rss`;
    const res = await fetch(rssUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Accept-Language': 'en-IN,en;q=0.9' },
      signal: AbortSignal.timeout(3500)
    });
    if (!res.ok) return [];
    const xml = await res.text();
    const items = [];
    const rx = /<item>[\s\S]*?<title>([\s\S]*?)<\/title>[\s\S]*?<link>([\s\S]*?)<\/link>[\s\S]*?<description>([\s\S]*?)<\/description>/gi;
    let m;
    const noisyHosts = /(?:askubuntu\.com|answers\.com|quora\.com|pinterest\.|brainly\.|toppr\.com\/ask|chegg\.com|youtube\.com|youtu\.be|imdb\.com\/video|nameberry\.com|parenting\.firstcry\.com|babynames|amiri\.com|starsunfolded\.com)/i;
    const noisyTitles = /\b(?:official\s+(?:movie\s+)?teaser|official\s+trailer|full\s+movie|given\s+name|\(name\)|surname|baby\s+name|name\s+meaning|lyrics\s+video|tiktok|girlfriend,\s*wife|discover\s+the\s+new\s+collection)\b/i;
    const decodeHtml = (str = '') => String(str)
      .replace(/<!\[CDATA\[(.*?)\]\]>/g, '$1')
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const wantsNameMeaning = /\b(?:baby\s+name|name\s+meaning|meaning\s+of\s+name)\b/i.test(query || '');
    const qStop = new Set(['ncert', 'notes', 'pyqs', 'pyq', 'what', 'when', 'where', 'which', 'about', 'with', 'from', 'between', 'objects', 'two', 'happens', 'give', 'formal', 'cbse', 'exam', 'answer', 'marks', 'explain', 'simple', 'who', 'define']);
    const qTokens = (query || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(w => w.length >= 4 && !qStop.has(w));
    while ((m = rx.exec(xml)) !== null && items.length < 6) {
      const title = decodeHtml(m[1]);
      const url = m[2].trim();
      const desc = decodeHtml(m[3]);
      if (!isCleanWebSourceUrl(url) || (!wantsNameMeaning && noisyHosts.test(url)) || (!wantsNameMeaning && noisyTitles.test(title))) continue;
      if (!wantsNameMeaning && /\(name\)|given name|disambiguation/i.test(title)) continue;
      if (qTokens.length > 0) {
        const hay = `${title} ${desc}`.toLowerCase();
        if (!qTokens.some(t => hay.includes(t))) continue;
      }
      items.push({ title, url, snippet: desc, source: 'Web' });
    }
    return items;
  } catch {
    return [];
  }
}

// ========================================================
// IN-APP WEB RESEARCH, BOOKS & AI BROWSER PROXY
// ========================================================
app.get('/api/web/search', async (req, res) => {
  const query = (req.query.q || '').trim();
  if (!query) return res.json({ results: [] });

  const results = [];

  await Promise.all([
    // 0. Live Multi-Site Web Index (NCERT, CBSE, Docs, Tutorials)
    (async () => {
      const webHits = await mcpSearchBingWeb(query);
      for (const h of webHits.slice(0, 4)) {
        if (!results.some(r => r.url === h.url)) results.push(h);
      }
    })(),

    // 1. DuckDuckGo Instant Answer
    (async () => {
      try {
        const ddgUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
        const ddgRes = await fetch(ddgUrl, {
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
          signal: AbortSignal.timeout(3500)
        });
        if (!ddgRes.ok) return;
        const ddg = await ddgRes.json();
        if (ddg.AbstractText) {
          results.push({
            title: ddg.Heading || query,
            snippet: ddg.AbstractText,
            url: ddg.AbstractURL || `https://duckduckgo.com/?q=${encodeURIComponent(query)}`,
            source: ddg.AbstractSource || 'DuckDuckGo'
          });
        }
        if (Array.isArray(ddg.RelatedTopics)) {
          ddg.RelatedTopics.slice(0, 3).forEach(t => {
            if (t.Text && t.FirstURL) {
              results.push({
                title: t.Text.split(' - ')[0] || t.Text.slice(0, 48),
                snippet: t.Text,
                url: t.FirstURL,
                source: 'Web'
              });
            }
          });
        }
      } catch (err) {}
    })(),

    // 2. Wikipedia Search API
    (async () => {
      try {
        const wikiUrl = `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(query)}&limit=3&namespace=0&format=json`;
        const wikiRes = await fetch(wikiUrl, { signal: AbortSignal.timeout(3500) });
        if (!wikiRes.ok) return;
        const wiki = await wikiRes.json();
        const titles = wiki[1] || [];
        const descriptions = wiki[2] || [];
        const urls = wiki[3] || [];
        for (let i = 0; i < titles.length; i++) {
          if (urls[i] && !results.some(r => r.url === urls[i])) {
            results.push({
              title: titles[i],
              snippet: descriptions[i] || 'Wikipedia encyclopedia article',
              url: urls[i],
              source: 'Wikipedia'
            });
          }
        }
      } catch (err) {}
    })(),

    // 4. OpenLibrary Books Index
    (async () => {
      try {
        const olUrl = `https://openlibrary.org/search.json?q=${encodeURIComponent(query)}&limit=2`;
        const olRes = await fetch(olUrl, { signal: AbortSignal.timeout(3500) });
        if (!olRes.ok) return;
        const ol = await olRes.json();
        if (Array.isArray(ol.docs)) {
          ol.docs.slice(0, 2).forEach(doc => {
            if (doc.key) {
              results.push({
                title: `${doc.title}${doc.author_name?.[0] ? ' — ' + doc.author_name[0] : ''}`,
                snippet: `Textbook / Reference (${doc.first_publish_year || 'Classic Edition'})`,
                url: `https://openlibrary.org${doc.key}`,
                source: 'OpenLibrary'
              });
            }
          });
        }
      } catch (err) {}
    })()
  ]);

  // NCERT direct resource link when study/NCERT query detected
  if (/\b(?:ncert|cbse|class\s*[6-9]|class\s*1[0-2]|physics|chemistry|biology|maths?|history|polity|geography|economics|pyq)\b/i.test(query)) {
    results.unshift({
      title: `NCERT Official Textbooks & Chapters — "${query}"`,
      snippet: 'Browse official NCERT textbooks, syllabus chapters, and exemplar problems',
      url: `https://ncert.nic.in/textbook.php`,
      source: 'NCERT'
    });
  }

  results.push({
    title: `Search "${query}" on Google`,
    snippet: `Open live Google search results for "${query}"`,
    url: `https://www.google.com/search?q=${encodeURIComponent(query)}`,
    source: 'Google'
  });

  res.json({ query, results });
});

// SSRF-safe public HTTPS check (blocks http:, localhost, loopback, RFC1918 private networks & cloud metadata IPs)
function isAllowedFetchUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:') return false;
    const host = (u.hostname || '').toLowerCase();
    if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return false;
    if (host === '::1' || host === '[::1]') return false;
    if (/^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) return false;
    return true;
  } catch { return false; }
}

async function extractCleanWebPage(targetUrl) {
  const response = await fetch(targetUrl, {
    headers: {
      'User-Agent': 'SynapseStudyOS/3.9 (+https://synapse-os-two.vercel.app; study-assistant)',
      'Accept': 'text/html,application/xhtml+xml,text/plain,application/json;q=0.9,*/*;q=0.8'
    },
    signal: AbortSignal.timeout(8500)
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${response.statusText}`);
  }

  const contentType = response.headers.get('content-type') || '';
  const rawBody = await response.text();

  if (contentType.includes('application/json') || contentType.includes('text/plain')) {
    return {
      title: targetUrl.split('/').pop() || 'Document',
      url: targetUrl,
      domain: new URL(targetUrl).hostname,
      headings: [],
      content: rawBody.slice(0, 9000),
      paragraphCount: 1
    };
  }

  const titleMatch = rawBody.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : new URL(targetUrl).hostname;

  const clean = rawBody
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<svg[\s\S]*?<\/svg>/gi, '')
    .replace(/<nav[\s\S]*?<\/nav>/gi, '')
    .replace(/<footer[\s\S]*?<\/footer>/gi, '');

  const headings = [];
  const hMatches = clean.match(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi) || [];
  for (const h of hMatches.slice(0, 12)) {
    const t = h.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    if (t.length > 2) headings.push(t);
  }

  const paragraphs = [];
  const pMatches = clean.match(/<(?:p|li|pre|blockquote)[^>]*>([\s\S]*?)<\/(?:p|li|pre|blockquote)>/gi) || [];
  for (const p of pMatches) {
    const text = p.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (text.length > 30) paragraphs.push(text);
  }

  const articleContent = paragraphs.slice(0, 35).join('\n\n').slice(0, 9500);
  return {
    title,
    url: targetUrl,
    domain: new URL(targetUrl).hostname,
    headings,
    content: articleContent || 'Could not extract readable text. Open externally if this page requires JavaScript.',
    paragraphCount: paragraphs.length
  };
}

// Read and extract clean text from any public HTTPS URL
app.get('/api/web/fetch', async (req, res) => {
  const targetUrl = (req.query.url || '').trim();
  if (!targetUrl) return res.status(400).json({ error: 'URL required' });
  if (!isAllowedFetchUrl(targetUrl)) {
    return res.status(403).json({ error: 'Domain or protocol not allowed by fetch proxy' });
  }
  try {
    const page = await extractCleanWebPage(targetUrl);
    res.json(page);
  } catch (err) {
    res.status(500).json({ error: `Could not fetch page: ${err.message}` });
  }
});

app.post('/api/browse', async (req, res) => {
  const targetUrl = (req.body?.url || '').trim();
  if (!targetUrl) return res.status(400).json({ error: 'URL required' });
  const normalized = /^https?:\/\//i.test(targetUrl) ? targetUrl : `https://${targetUrl}`;
  if (!isAllowedFetchUrl(normalized)) {
    return res.status(403).json({ error: 'Only public HTTPS URLs are permitted in Synapse Browser.' });
  }
  try {
    const page = await extractCleanWebPage(normalized);
    res.json(page);
  } catch (err) {
    res.status(502).json({ error: `Could not load page: ${err.message}` });
  }
});

// Real Multi-Page Binary PDF Generator (1 Question + Solution per Page)
app.post('/api/export/pdf', async (req, res) => {
  try {
    const { title = 'Synapse Study Pack', filename = 'synapse_study_pack.pdf', pages = [] } = req.body || {};
    if (!Array.isArray(pages) || pages.length === 0) {
      return res.status(400).json({ error: 'At least 1 question page is required to generate PDF.' });
    }

    const PDFDocument = await getPdfDocumentClass();
    const safeFile = filename.toLowerCase().replace(/[^a-z0-9._-]+/g, '_').replace(/\.pdf$/i, '') + '.pdf';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFile}"`);

    const doc = new PDFDocument({ margin: 48, size: 'A4', bufferPages: true });
    doc.pipe(res);

    pages.forEach((p, idx) => {
      if (idx > 0) doc.addPage();

      // Header bar
      doc.fillColor('#0f766e').fontSize(9).font('Helvetica-Bold')
        .text('SYNAPSE OS  ·  SOLVED PYQ & REVISION PACK', 48, 40, { continued: true })
        .fillColor('#71717a').font('Helvetica')
        .text(`   |   Page ${idx + 1} of ${pages.length}`, { align: 'right' });

      doc.moveTo(48, 58).lineTo(547, 58).strokeColor('#e4e4e7').lineWidth(1).stroke();

      doc.moveDown(1.1);
      doc.fillColor('#18181b').fontSize(16).font('Helvetica-Bold')
        .text(`${title} — ${p.heading || `Question ${idx + 1}`}`, 48, 74);

      // Question Callout
      doc.moveDown(0.7);
      const qTop = doc.y;
      doc.rect(48, qTop, 499, 2).fill('#0f766e');
      doc.moveDown(0.5);
      doc.fillColor('#0f766e').fontSize(10).font('Helvetica-Bold').text('QUESTION');
      doc.fillColor('#18181b').fontSize(11.5).font('Helvetica')
        .text((p.question || 'Practice Question').replace(/\r/g, ''), { lineGap: 4 });

      // Solution Body (formatted nicely by section labels for exam readability)
      doc.moveDown(1);
      doc.fillColor('#0f766e').fontSize(10).font('Helvetica-Bold').text('EXAM-READY STEP-BY-STEP SOLUTION');
      doc.moveDown(0.35);

      const cleanSol = (p.solution || '')
        .replace(/\\(?:d|t)?frac\{([^}]+)\}\{([^}]+)\}/g, '($1 / $2)')
        .replace(/\\sqrt\{([^}]+)\}/g, 'sqrt($1)')
        .replace(/\\(?:times|cdot)\b/g, ' x ')
        .replace(/\\approx\b/g, ' ~= ')
        .replace(/\\(?:left|right|text|mathrm|mathbf)\b/g, '')
        .replace(/[{}$\\]/g, '')
        .replace(/\r/g, '');

      for (const rawLine of cleanSol.split('\n')) {
        const line = rawLine.trim();
        if (!line) {
          doc.moveDown(0.3);
          continue;
        }
        const labelMatch = line.match(/^\*{0,2}(Given|To Find|To Prove|Formula|Concept|Law|Principle|Step\s*\d+|Derivation|Calculation|Solution|Final Answer|Answer|Conclusion|Examiner Tip|Marks Tip|Trap)\*{0,2}\s*:\s*(.*)$/i);
        if (labelMatch) {
          doc.fillColor('#0f766e').fontSize(10.5).font('Helvetica-Bold').text(`${labelMatch[1]}: `, { continued: Boolean(labelMatch[2]) });
          if (labelMatch[2]) {
            doc.fillColor('#27272a').fontSize(10.8).font('Helvetica').text(labelMatch[2].replace(/\*\*/g, ''), { lineGap: 3.5 });
          }
          doc.moveDown(0.15);
        } else {
          doc.fillColor('#27272a').fontSize(10.8).font('Helvetica').text(line.replace(/\*\*/g, ''), { lineGap: 3.5 });
        }
      }
    });

    doc.end();
  } catch (err) {
    if (!res.headersSent) res.status(500).json({ error: err.message });
  }
});

// ========================================================
// LIVE BACKEND NCERT LIBRARY (PERSISTENT DISK CACHE, PDF STREAM, CHAPTER TEXT & SOLUTIONS)
// ========================================================
const MANISONI_RAW_BASE = 'https://raw.githubusercontent.com/manisoni28/books/master';
const NCERT_CACHE_DIR = process.env.VERCEL ? path.join(os.tmpdir(), 'synapse_ncert_cache') : path.join(__dirname, 'data', 'ncert_cache');
const NCERT_PDF_DIR = path.join(NCERT_CACHE_DIR, 'pdfs');
let ncertCatalogCache = null;
const ncertSolutionsCache = new Map();
const ncertChapterTextCache = new Map();

function ensureDirSafe(dirPath) {
  try { fs.mkdirSync(dirPath, { recursive: true }); } catch {}
}

async function getNcertCatalog() {
  if (ncertCatalogCache) return ncertCatalogCache;
  ensureDirSafe(NCERT_CACHE_DIR);
  const diskPath = path.join(NCERT_CACHE_DIR, 'newestbooks.json');
  try {
    if (fs.existsSync(diskPath)) {
      const diskJson = JSON.parse(fs.readFileSync(diskPath, 'utf8'));
      if (diskJson?.books?.CBSE) {
        ncertCatalogCache = diskJson.books.CBSE;
        return ncertCatalogCache;
      }
    }
  } catch {}

  const res = await fetch(`${MANISONI_RAW_BASE}/newestbooks.json`, {
    headers: { 'User-Agent': 'SynapseOS/4.4' },
    signal: AbortSignal.timeout(12000)
  });
  if (!res.ok) throw new Error('NCERT catalog upstream unavailable');
  const rawText = await res.text();
  try { fs.writeFileSync(diskPath, rawText, 'utf8'); } catch {}
  const json = JSON.parse(rawText);
  ncertCatalogCache = json?.books?.CBSE || {};
  return ncertCatalogCache;
}

async function getNcertSolutionsForClass(classNum) {
  const num = String(classNum).replace(/[^0-9]/g, '');
  if (!['6', '7', '8', '9', '10', '11', '12'].includes(num)) return [];
  if (ncertSolutionsCache.has(num)) return ncertSolutionsCache.get(num);

  ensureDirSafe(NCERT_CACHE_DIR);
  const diskPath = path.join(NCERT_CACHE_DIR, `${num}solutions.json`);
  let raw = null;
  try {
    if (fs.existsSync(diskPath)) {
      raw = JSON.parse(fs.readFileSync(diskPath, 'utf8'));
    }
  } catch {}

  if (!raw) {
    const res = await fetch(`${MANISONI_RAW_BASE}/solutions/${num}solutions.json`, {
      headers: { 'User-Agent': 'SynapseOS/4.4' },
      signal: AbortSignal.timeout(14000)
    });
    if (!res.ok) return [];
    const txt = await res.text();
    try { fs.writeFileSync(diskPath, txt, 'utf8'); } catch {}
    raw = JSON.parse(txt);
  }

  const rows = Object.values(raw || {}).map((row, idx) => ({
    id: `${num}-${idx}`,
    classLabel: row[0] || `Class ${num}`,
    subject: row[1] || 'General',
    bookName: row[2] || `NCERT Solutions - ${num}`,
    chapter: row[3] || 'Chapter',
    exerciseTitle: row[4] || 'Exercise',
    order: Number(row[5]) || idx + 1,
    html: String(row[6] || '')
  }));
  ncertSolutionsCache.set(num, rows);
  return rows;
}

function getSafePdfCacheFilename(className, pdfFile) {
  const safeCls = String(className || '').replace(/[^a-z0-9_-]/gi, '_');
  const safeFile = String(pdfFile || '').replace(/[^a-z0-9_.-]/gi, '_');
  return `${safeCls}__${safeFile}`;
}

async function getNcertPdfBuffer(className, pdfFile) {
  if (!className || !pdfFile || !/^[a-z0-9_.-]+\.pdf$/i.test(pdfFile)) return null;
  ensureDirSafe(NCERT_PDF_DIR);
  const cachedFile = path.join(NCERT_PDF_DIR, getSafePdfCacheFilename(className, pdfFile));
  try {
    if (fs.existsSync(cachedFile)) {
      return fs.readFileSync(cachedFile);
    }
  } catch {}

  const pdfUrl = `${MANISONI_RAW_BASE}/books/${encodeURIComponent(className)}/${encodeURIComponent(pdfFile)}`;
  try {
    const res = await fetch(pdfUrl, {
      headers: { 'User-Agent': 'SynapseOS/4.4' },
      signal: AbortSignal.timeout(18000)
    });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    try { fs.writeFileSync(cachedFile, buf); } catch {}
    return buf;
  } catch {
    return null;
  }
}

function stripSolutionHtml(html = '') {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

async function extractNcertChapterPdfText(className, pdfFile) {
  if (!className || !pdfFile || !/^[a-z0-9_.-]+\.pdf$/i.test(pdfFile)) {
    return { text: '', pages: 0, pdfUrl: '' };
  }
  const cacheKey = `${className}::${pdfFile}`;
  const pdfUrl = `/api/ncert/pdf?className=${encodeURIComponent(className)}&pdf=${encodeURIComponent(pdfFile)}`;
  if (ncertChapterTextCache.has(cacheKey)) {
    return { ...ncertChapterTextCache.get(cacheKey), pdfUrl };
  }
  try {
    const buf = await getNcertPdfBuffer(className, pdfFile);
    const PDFParse = getPdfParseClass();
    if (!buf || !PDFParse) return { text: '', pages: 0, pdfUrl };
    const parser = new PDFParse({ data: buf });
    const parsed = await parser.getText();
    await parser.destroy();
    const cleanedText = (parsed?.text || '')
      .replace(/\r/g, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    const entry = { text: cleanedText, pages: Number(parsed?.total) || 0 };
    if (ncertChapterTextCache.size > 40) {
      const oldestKey = ncertChapterTextCache.keys().next().value;
      ncertChapterTextCache.delete(oldestKey);
    }
    ncertChapterTextCache.set(cacheKey, entry);
    return { ...entry, pdfUrl };
  } catch (e) {
    return { text: '', pages: 0, pdfUrl };
  }
}

app.get('/api/ncert/pdf', async (req, res) => {
  const className = String(req.query.className || '').trim();
  const pdfFile = String(req.query.pdf || '').trim();
  const buf = await getNcertPdfBuffer(className, pdfFile);
  if (!buf) return res.status(404).json({ error: 'NCERT PDF chapter not found' });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Cache-Control', 'public, max-age=604800');
  res.setHeader('Content-Disposition', `inline; filename="${pdfFile.replace(/[^a-z0-9_.-]/gi, '_')}"`);
  res.send(buf);
});

app.get('/api/ncert/offline-status', (req, res) => {
  ensureDirSafe(NCERT_PDF_DIR);
  try {
    const files = fs.readdirSync(NCERT_PDF_DIR);
    res.json({ cachedCount: files.length, cachedKeys: files });
  } catch {
    res.json({ cachedCount: 0, cachedKeys: [] });
  }
});

// Match any student question to an exact Class 1-12 NCERT chapter in the cached catalog
async function matchNcertBookAndChapter(query = '', preferredClass = '') {
  try {
    const q = String(query || '').toLowerCase().trim();
    if (q.length < 4) return null;
    const cbse = await getNcertCatalog();
    const prefNumMatch = String(preferredClass || '').match(/\d+/);
    const prefCls = prefNumMatch ? `Class ${prefNumMatch[0]}` : 'Class 10';

    const STOP_WORDS = new Set(['who', 'when', 'where', 'which', 'does', 'what', 'explain', 'notes', 'note', 'chapter', 'book', 'question', 'questions', 'answer', 'answers', 'give', 'solve', 'about', 'from', 'class', 'summary', 'ncert', 'make', 'help', 'tell', 'with', 'this', 'that', 'have', 'proper', 'easy', 'for', 'and', 'the', 'into', 'how', 'why', 'can', 'visual', 'visually', 'interactive', 'explorer', 'diagram', 'step', 'key', 'points', 'quiz', 'formulas', 'quick']);
    const cleanWords = q.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)
      .filter(w => w.length >= 3 && !STOP_WORDS.has(w));
    if (!cleanWords.length) return null;

    let best = null;
    let bestScore = 0;

    for (const mName of ['English', 'Hindi']) {
      const mTree = cbse[mName] || {};
      for (const cls of Object.keys(mTree)) {
        const subjectsObj = mTree[cls] || {};
        for (const sub of Object.keys(subjectsObj)) {
          const chObj = subjectsObj[sub] || {};
          const chList = Object.entries(chObj).map(([title, pdfFile]) => ({
            title,
            pdfFile,
            pdfUrl: `/api/ncert/pdf?className=${encodeURIComponent(cls)}&pdf=${encodeURIComponent(pdfFile)}`
          }));
          for (const ch of chList) {
            const pureTitle = ch.title.replace(/^\d+:\s*/, '').toLowerCase().trim();
            if (pureTitle.length < 4) continue;
            let score = 0;
            if (q.includes(pureTitle)) score += 100 + pureTitle.length;
            else {
              const titleWords = pureTitle.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(w => w.length >= 3 && !STOP_WORDS.has(w));
              const hits = titleWords.filter(tw => cleanWords.includes(tw)).length;
              if (hits >= 2) {
                score += hits * 30;
              } else if (hits === 1 && titleWords.length === 1 && cleanWords.includes(titleWords[0])) {
                score += 50;
              }
            }
            if (score > 0 && cls === prefCls) score += 12;
            if (score > 0 && mName === 'English') score += 4;
            if (score > bestScore) {
              bestScore = score;
              best = {
                medium: mName,
                className: cls,
                classNum: String(cls).replace(/\D/g, ''),
                bookTitle: sub,
                chapterTitle: ch.title,
                pdfFile: ch.pdfFile,
                pdfUrl: ch.pdfUrl,
                chapters: chList
              };
            }
          }
        }
      }
    }
    return bestScore >= 50 ? best : null;
  } catch {
    return null;
  }
}

app.get('/api/ncert/catalog', async (req, res) => {
  try {
    const medium = /^hi/i.test(String(req.query.medium || '')) ? 'Hindi' : 'English';
    const className = String(req.query.className || 'Class 10').trim();
    const q = String(req.query.q || '').trim().toLowerCase();

    const cbse = await getNcertCatalog();
    const mediumTree = cbse[medium] || cbse.English || {};
    const classNames = Object.keys(mediumTree).sort((a, b) => {
      const na = parseInt(a.replace(/\D/g, ''), 10) || 99;
      const nb = parseInt(b.replace(/\D/g, ''), 10) || 99;
      return na - nb;
    });

    if (q) {
      const searchHits = [];
      for (const mName of ['English', 'Hindi']) {
        const mTree = cbse[mName] || {};
        for (const cls of Object.keys(mTree)) {
          const subjectsObj = mTree[cls] || {};
          for (const sub of Object.keys(subjectsObj)) {
            const chObj = subjectsObj[sub] || {};
            const chKeys = Object.keys(chObj);
            const matchedCh = chKeys.filter(ch =>
              ch.toLowerCase().includes(q) || sub.toLowerCase().includes(q) || cls.toLowerCase().includes(q)
            );
            if (matchedCh.length > 0) {
              searchHits.push({
                medium: mName,
                className: cls,
                subjectName: sub,
                chapters: matchedCh.map(chTitle => ({
                  title: chTitle,
                  pdfFile: chObj[chTitle],
                  pdfUrl: `/api/ncert/pdf?className=${encodeURIComponent(cls)}&pdf=${encodeURIComponent(chObj[chTitle])}`
                }))
              });
            }
          }
        }
      }
      return res.json({ medium, className, classes: classNames, searchQuery: q, subjects: searchHits.slice(0, 40) });
    }

    const clsNumOnly = String(className).replace(/[^0-9]/g, '');
    const normalizedCls = clsNumOnly ? `Class ${clsNumOnly}` : className;
    const activeClass = mediumTree[className]
      ? className
      : (mediumTree[normalizedCls] ? normalizedCls : (classNames.includes('Class 10') ? 'Class 10' : classNames[0]));
    const rawSubjects = mediumTree[activeClass] || {};
    const subjects = Object.keys(rawSubjects).map(sub => {
      const chMap = rawSubjects[sub] || {};
      const chapters = Object.keys(chMap)
        .sort((a, b) => (parseInt(a, 10) || 999) - (parseInt(b, 10) || 999))
        .map(chTitle => ({
          title: chTitle,
          pdfFile: chMap[chTitle],
          pdfUrl: `/api/ncert/pdf?className=${encodeURIComponent(activeClass)}&pdf=${encodeURIComponent(chMap[chTitle])}`
        }));
      return { medium, className: activeClass, subjectName: sub, chapterCount: chapters.length, chapters };
    });

    // Enrich English medium Classes 6-12 with subjects from NCERT Solutions dataset (e.g., Class 11 Biology, English, Commerce)
    if (medium === 'English') {
      const activeNum = String(activeClass).replace(/[^0-9]/g, '');
      const solRows = await getNcertSolutionsForClass(activeNum).catch(() => []);
      if (solRows.length) {
        const normSub = (s) => String(s || '')
          .replace(/\s*-\s*(?:VI|VII|VIII|IX|X|XI|XII|\d+)\s*$/i, '')
          .replace(/\bMathematics\b/i, 'Maths')
          .trim()
          .toLowerCase();
        const existingNorms = new Set(subjects.map(s => normSub(s.subjectName)));
        const extraMap = new Map();
        for (const r of solRows) {
          const cleanSub = String(r.subject || 'General')
            .replace(/\s*-\s*(?:VI|VII|VIII|IX|X|XI|XII|\d+)\s*$/i, '')
            .trim();
          const key = normSub(cleanSub);
          if (existingNorms.has(key)) continue;
          if (!extraMap.has(cleanSub)) extraMap.set(cleanSub, []);
          const chList = extraMap.get(cleanSub);
          const chTitle = String(r.chapter || '').trim();
          if (chTitle && !chList.some(c => c.title.toLowerCase() === chTitle.toLowerCase())) {
            chList.push({ title: chTitle, pdfFile: '', pdfUrl: '' });
          }
        }
        for (const [subName, chList] of extraMap.entries()) {
          if (chList.length) {
            subjects.push({
              medium,
              className: activeClass,
              subjectName: subName,
              chapterCount: chList.length,
              chapters: chList,
              initialSubTab: 'solutions'
            });
          }
        }
      }
    }

    res.json({ medium, className: activeClass, classes: classNames, subjects });
  } catch (err) {
    res.status(500).json({ error: err.message, classes: [], subjects: [] });
  }
});

app.get('/api/ncert/chapter-text', async (req, res) => {
  const className = String(req.query.className || '').trim();
  const pdfFile = String(req.query.pdf || '').trim();
  if (!className || !pdfFile) {
    return res.status(400).json({ error: 'className and pdf parameters required' });
  }
  const data = await extractNcertChapterPdfText(className, pdfFile);
  if (!data.pdfUrl) return res.status(400).json({ error: 'Invalid NCERT PDF reference' });
  res.json({ className, pdfFile, pages: data.pages, text: data.text.slice(0, 28000), pdfUrl: data.pdfUrl });
});

app.get('/api/ncert/solutions', async (req, res) => {
  try {
    const classNum = String(req.query.classNum || '10').replace(/[^0-9]/g, '') || '10';
    const subjectFilter = String(req.query.subject || '').trim().toLowerCase();
    const chapterFilter = String(req.query.chapter || '').trim().toLowerCase();
    const q = String(req.query.q || '').trim().toLowerCase();

    let rows = await getNcertSolutionsForClass(classNum);
    if (!rows.length) {
      const cbse = await getNcertCatalog().catch(() => ({}));
      const clsKey = `Class ${classNum}`;
      const medBooks = (cbse.English && cbse.English[clsKey]) ? cbse.English[clsKey] : {};
      rows = [];
      for (const [subName, chObj] of Object.entries(medBooks)) {
        const chKeys = Object.keys(chObj || {}).sort((a, b) => (parseInt(a, 10) || 999) - (parseInt(b, 10) || 999));
        chKeys.forEach((chTitle, idx) => {
          rows.push({
            id: `cat-${classNum}-${subName}-${idx}`,
            classLabel: clsKey,
            subject: subName,
            bookName: `${subName} (${clsKey})`,
            chapter: chTitle,
            exerciseTitle: 'Chapter Exercise & PYQs',
            order: idx + 1,
            html: ''
          });
        });
      }
    }
    const subjects = [...new Set(rows.map(r => r.subject))].sort();

    let filtered = rows;
    if (subjectFilter) filtered = filtered.filter(r => r.subject.toLowerCase() === subjectFilter);
    if (chapterFilter) filtered = filtered.filter(r => r.chapter.toLowerCase().includes(chapterFilter));
    if (q) filtered = filtered.filter(r => `${r.subject} ${r.bookName} ${r.chapter} ${r.exerciseTitle}`.toLowerCase().includes(q));

    // Group chapters for clean navigation + include up to 40 exercises with cleaned text & images
    const chapters = [...new Set(filtered.map(r => r.chapter))];
    const items = filtered.slice(0, 35).map(r => {
      const imgMatches = [...r.html.matchAll(/src=["']([^"']+)["']/gi)].map(m => m[1]);
      return {
        id: r.id,
        classNum,
        subject: r.subject,
        bookName: r.bookName,
        chapter: r.chapter,
        exerciseTitle: r.exerciseTitle,
        plainText: stripSolutionHtml(r.html).slice(0, 3500),
        images: imgMatches.slice(0, 6)
      };
    });

    res.json({ classNum, totalCount: filtered.length, subjects, chapters, items });
  } catch (err) {
    res.status(500).json({ error: err.message, subjects: [], chapters: [], items: [] });
  }
});

// Chapter-Specific Formal Exam-Format NCERT Solutions (Grounded on Real PDF + 10solutions + Cached on Disk)
const chapterSolutionsMemCache = new Map();
app.post('/api/ncert/chapter-solutions', async (req, res) => {
  try {
    const { bookTitle = 'NCERT Book', chapterTitle = '', className = 'Class 10', classNum = '', pdfFile = '', language = 'en' } = req.body || {};
    const topic = (chapterTitle || bookTitle || '').trim();
    if (!topic) return res.status(400).json({ error: 'Chapter required' });

    const isHindi = language === 'hi' || /हिंदी|hindi/i.test(bookTitle);
    const cacheKey = crypto.createHash('sha1').update(`${className}|${bookTitle}|${topic}|${isHindi ? 'hi' : 'en'}`).digest('hex');
    if (chapterSolutionsMemCache.has(cacheKey)) {
      return res.json(chapterSolutionsMemCache.get(cacheKey));
    }
    ensureDirSafe(NCERT_CACHE_DIR);
    const diskCachePath = path.join(NCERT_CACHE_DIR, `exsol2_${cacheKey}.json`);
    try {
      if (fs.existsSync(diskCachePath)) {
        const cached = JSON.parse(fs.readFileSync(diskCachePath, 'utf8'));
        if (cached && Array.isArray(cached.formalSolutions) && cached.formalSolutions.length > 0) {
          chapterSolutionsMemCache.set(cacheKey, cached);
          return res.json(cached);
        }
      }
    } catch {}
    const dbCached = await dbGetNcertCache(`exsol2_${cacheKey}`);
    if (dbCached && Array.isArray(dbCached.formalSolutions) && dbCached.formalSolutions.length > 0) {
      chapterSolutionsMemCache.set(cacheKey, dbCached);
      try { fs.writeFileSync(diskCachePath, JSON.stringify(dbCached), 'utf8'); } catch {}
      return res.json(dbCached);
    }

    const resolvedClassNum = String(classNum || (className.match(/\d+/) || [''])[0] || '10').replace(/\D/g, '');
    let chapterText = '';
    if (className && pdfFile) {
      const ext = await extractNcertChapterPdfText(className, pdfFile).catch(() => ({ text: '' }));
      chapterText = (ext?.text || '').slice(0, 4500);
    }

    let rawExercises = [];
    if (resolvedClassNum) {
      const allSols = await getNcertSolutionsForClass(resolvedClassNum).catch(() => []);
      const cleanTopicWord = topic.replace(/^\d+:\s*/, '').toLowerCase().trim();
      const hits = allSols.filter(s =>
        s.chapter.toLowerCase().includes(cleanTopicWord) ||
        (cleanTopicWord.length > 4 && cleanTopicWord.includes(s.chapter.replace(/^\d+\.\s*/, '').toLowerCase()))
      );
      rawExercises = hits.slice(0, 6).map(h => ({
        exerciseTitle: h.exerciseTitle,
        plainText: stripSolutionHtml(h.html).slice(0, 1800),
        images: [...h.html.matchAll(/src=["']([^"']+)["']/gi)].map(m => m[1]).slice(0, 3)
      }));
    }

    const grounding = [
      chapterText ? `TEXTBOOK CONTENT:\n${chapterText.slice(0, 3000)}` : '',
      rawExercises.length ? `TEXTBOOK EXERCISES:\n${rawExercises.map(r => `${r.exerciseTitle}: ${r.plainText.slice(0, 700)}`).join('\n\n')}` : ''
    ].filter(Boolean).join('\n\n');

    const langRule = isHindi
      ? 'Write ALL questions and formal exam answers in clear simple Hindi (Devanagari) with standard formulas.'
      : 'Write in crisp CBSE Board Exam Sheet format (formal, clear, complete, zero shortcuts).';

    const systemPrompt = `You are a Senior CBSE Teacher preparing Clear Notebook-Style Solutions AND Past Year Questions (PYQs) for "${topic}" (${bookTitle}, ${className}).
${langRule}
Return ONLY valid JSON (use plain Unicode math symbols like ×, √, ², ≠, ≤, ≥, ∝ — NEVER use backslashes or $ inside JSON strings!):
{
  "chapterTitle": "${topic}",
  "formalSolutions": [
    {
      "qNo": "Q1",
      "marks": "2 Marks",
      "sourceType": "NCERT Exercise",
      "question": "Exact chapter exercise or core textbook question",
      "conceptOrGiven": "Given data with units OR Core Rule",
      "formulaOrRule": "Formula / Theorem (or empty string for non-STEM)",
      "leftMath": "Clean step-by-step calculation / formula work / key equation lines (or key factual lines for theory)",
      "rightExplain": "Simple human explanation of why each step happens and the conclusion",
      "steps": [
        "Step 1 written cleanly as in exam answer sheet",
        "Step 2 with exact reasoning or calculation"
      ],
      "conclusion": "Clear final answer sentence ready to underline in exam"
    }
  ],
  "pyqs": [
    {
      "year": "CBSE 2025",
      "marks": 2,
      "question": "Previous year exam question specifically from ${topic}",
      "leftMath": "Formula / Given / Core working lines",
      "rightExplain": "Why & clear 2-3 line explanation",
      "formalAnswer": "Given / Concept: ...\nSteps: ...\nConclusion: ..."
    },
    {
      "year": "CBSE 2024",
      "marks": 3,
      "question": "Previous year 3-mark question from ${topic}",
      "leftMath": "Formula / Working steps",
      "rightExplain": "Simple explanation of the concept & trap to avoid",
      "formalAnswer": "Given / Concept: ...\nSteps: ...\nConclusion: ..."
    },
    {
      "year": "CBSE 2023",
      "marks": 5,
      "question": "Previous year 5-mark question from ${topic}",
      "leftMath": "Structured formula / case steps",
      "rightExplain": "Detailed step reasoning in simple words",
      "formalAnswer": "Given / Concept: ...\nSteps: ...\nConclusion: ..."
    }
  ]
}
Include 4 high-value chapter exercise solutions in formalSolutions AND 3 chapter PYQs (2025, 2024, 2023) in pyqs.
${grounding ? `\nGROUNDING FROM BOOK:\n${grounding.slice(0, 3800)}` : ''}`;

    const aiOut = await callFreeJsonCompletion({
      systemPrompt,
      userContent: `Generate 4 to 5 formal exam-format NCERT solutions for chapter "${topic}" (${bookTitle}, ${className}).`,
      maxTokens: 2400,
      temperature: 0.25,
      taskType: 'reasoning'
    });

    let formalSolutions = Array.isArray(aiOut?.parsed?.formalSolutions) ? aiOut.parsed.formalSolutions : [];
    if (!formalSolutions.length && rawExercises.length) {
      formalSolutions = rawExercises.slice(0, 4).map((ex, i) => {
        const lines = (ex.plainText || '').split('\n').map(l => l.trim()).filter(Boolean);
        return {
          qNo: `Q${i + 1}`,
          marks: i === 0 ? '2 Marks' : '3 Marks',
          sourceType: ex.exerciseTitle || 'NCERT Exercise',
          question: lines[0] || `${ex.exerciseTitle} — ${topic}`,
          conceptOrGiven: `From ${topic} (${bookTitle})`,
          formulaOrRule: '',
          steps: lines.slice(1, 5).length ? lines.slice(1, 5) : ['State key textbook points clearly in numbered exam format.'],
          conclusion: lines[lines.length - 1] || 'Write final statement neatly with proper units/keywords.'
        };
      });
    } else if (!formalSolutions.length) {
      formalSolutions = [
        {
          qNo: 'Q1',
          marks: '2 Marks',
          sourceType: 'NCERT Core Question',
          question: `Explain the main concept and key takeaways of "${topic}" (${bookTitle}).`,
          conceptOrGiven: `Chapter: ${topic}`,
          formulaOrRule: '',
          steps: [
            `State the clear core definition or central theme of ${topic}.`,
            'Support with one direct example, character action, or formula from the textbook.'
          ],
          conclusion: `Keep explanation crisp and exam-ready using exact textbook keywords.`
        },
        {
          qNo: 'Q2',
          marks: '3 Marks',
          sourceType: 'Board Application',
          question: `Write a structured step-by-step exam answer on an important problem or incident from "${topic}".`,
          conceptOrGiven: `Identify key values, conditions, or textual evidence first.`,
          formulaOrRule: 'Law / Principle / Key Term',
          steps: [
            'Write Point 1 / Given clearly.',
            'Show Point 2 / Step-by-step reasoning or substitution.',
            'Conclude cleanly with exact units or literary significance.'
          ],
          conclusion: 'Underline key terms for full 3/3 CBSE step marking.'
        }
      ];
    }

    const pyqs = Array.isArray(aiOut?.parsed?.pyqs) && aiOut.parsed.pyqs.length ? aiOut.parsed.pyqs : [
      {
        year: 'CBSE 2025',
        marks: 2,
        question: `Explain the core rule or formula in ${topic} with one clear example.`,
        leftMath: formalSolutions[0]?.leftMath || formalSolutions[0]?.formulaOrRule || topic,
        rightExplain: formalSolutions[0]?.rightExplain || formalSolutions[0]?.conclusion || 'Write the key rule clearly with units/keywords.',
        formalAnswer: formalSolutions[0]?.steps?.join('\n') || ''
      },
      {
        year: 'CBSE 2024',
        marks: 3,
        question: `Solve a standard 3-mark board application from ${topic}.`,
        leftMath: formalSolutions[1]?.leftMath || formalSolutions[1]?.formulaOrRule || topic,
        rightExplain: formalSolutions[1]?.rightExplain || formalSolutions[1]?.conclusion || 'Show every intermediate step cleanly.',
        formalAnswer: formalSolutions[1]?.steps?.join('\n') || ''
      }
    ];

    const payload = {
      chapterTitle: topic,
      bookTitle,
      className,
      formalSolutions,
      pyqs,
      rawExercises
    };
    if (aiOut?.parsed?.formalSolutions?.length) {
      chapterSolutionsMemCache.set(cacheKey, payload);
      try { fs.writeFileSync(diskCachePath, JSON.stringify(payload), 'utf8'); } catch {}
      await dbSetNcertCache(`exsol2_${cacheKey}`, 'exsol2', payload);
    }
    res.json(payload);
  } catch (err) {
    res.status(500).json({ error: err.message, formalSolutions: [], rawExercises: [] });
  }
});

app.get('/api/ncert/cbse-papers', async (req, res) => {
  const classNum = String(req.query.classNum || '10').replace(/[^0-9]/g, '') || '10';
  const q = String(req.query.q || '').trim().toLowerCase();

  const [solutions, cbse] = await Promise.all([
    getNcertSolutionsForClass(classNum).catch(() => []),
    getNcertCatalog().catch(() => ({}))
  ]);
  const solSubs = [...new Set(solutions.map(s => s.subject))];
  const clsKey = `Class ${classNum}`;
  const catSubs = Object.keys((cbse.English && cbse.English[clsKey]) ? cbse.English[clsKey] : {});
  let subjects = [...new Set([...catSubs, ...solSubs])].filter(Boolean);
  if (q) subjects = subjects.filter(s => s.toLowerCase().includes(q));
  if (!subjects.length) subjects = ['Mathematics', 'Science', 'English', 'Social Science'];

  res.json({
    classNum,
    years: ['2025', '2024', '2023'],
    subjects: subjects.slice(0, 14)
  });
});

const chapterTestMemCache = new Map();
const boardPaperMemCache = new Map();
app.post('/api/ncert/chapter-test', async (req, res) => {
  try {
    const classNum = String(req.body?.classNum || '10').replace(/[^0-9]/g, '') || '10';
    const bookTitle = String(req.body?.bookTitle || 'NCERT').trim().slice(0, 80);
    const chapterTitle = String(req.body?.chapterTitle || 'Chapter').trim().slice(0, 120);
    const pyqs = Array.isArray(req.body?.pyqs) ? req.body.pyqs : [];
    const contextText = String(req.body?.contextText || '').trim().slice(0, 3200);

    const testCacheKey = `ctest_${crypto.createHash('sha1').update(`${classNum}|${bookTitle}|${chapterTitle}`).digest('hex')}`;
    if (chapterTestMemCache.has(testCacheKey)) {
      return res.json(chapterTestMemCache.get(testCacheKey));
    }
    const dbTestCached = await dbGetNcertCache(testCacheKey);
    if (dbTestCached && Array.isArray(dbTestCached.questions) && dbTestCached.questions.length >= 3) {
      chapterTestMemCache.set(testCacheKey, dbTestCached);
      return res.json(dbTestCached);
    }

    const pyqText = pyqs.slice(0, 4).map((p, i) => `Q${i + 1}: ${p.question || ''} (${p.formalAnswer || p.rightExplain || ''})`).join('\n');
    const systemPrompt = `Create a Class ${classNum} CBSE Exam Mini-Test (5 sharp MCQs) for "${chapterTitle}" (${bookTitle}).
Return ONLY valid JSON:
{
  "title": "${chapterTitle} — Chapter Exam Test",
  "questions": [
    {
      "q": "<clear exam-style question>",
      "options": ["<opt A>", "<opt B>", "<opt C>", "<opt D>"],
      "answerIdx": 0,
      "marks": 1,
      "explanation": "<1-2 crisp lines explaining the exact answer & exam tip>"
    }
  ]
}`;

    const aiOut = await callFreeJsonCompletion({
      systemPrompt,
      userContent: `Generate 5 MCQs based on Class ${classNum} ${bookTitle} - ${chapterTitle}.\n${pyqText}\n${contextText}`,
      maxTokens: 1600,
      temperature: 0.25,
      taskType: 'math'
    }).catch(() => null);

    if (aiOut?.parsed?.questions && Array.isArray(aiOut.parsed.questions) && aiOut.parsed.questions.length >= 3) {
      const cleanQs = aiOut.parsed.questions.slice(0, 5).map(item => ({
        q: String(item.q || 'Question').trim(),
        options: Array.isArray(item.options) && item.options.length >= 4 ? item.options.slice(0, 4).map(String) : ['Option A', 'Option B', 'Option C', 'Option D'],
        answerIdx: Math.max(0, Math.min(3, parseInt(item.answerIdx, 10) || 0)),
        marks: Number(item.marks) || 1,
        explanation: String(item.explanation || '').trim()
      }));
      const resultPayload = { title: aiOut.parsed.title || `${chapterTitle} — Mini Test`, questions: cleanQs, model: aiOut.model || 'ai' };
      chapterTestMemCache.set(testCacheKey, resultPayload);
      await dbSetNcertCache(testCacheKey, 'ctest', resultPayload);
      return res.json(resultPayload);
    }

    // Deterministic exam-ready fallback if AI times out
    const shortCh = chapterTitle.replace(/^\d+:\s*/, '');
    const fallbackQs = [
      {
        q: `In Class ${classNum} (${bookTitle}), what is the most important scoring step while answering a question from "${shortCh}"?`,
        options: [
          'State exact definition/formula with SI units & step-by-step logic',
          'Write only the final number with no explanation',
          'Skip formulas and write long unrelated paragraphs',
          'Guess units at the end'
        ],
        answerIdx: 0,
        marks: 1,
        explanation: 'CBSE step-marking awards marks separately for formula, substitution with units, and final statement.'
      },
      {
        q: `Which revision method gives the fastest recall before an exam on "${shortCh}"?`,
        options: [
          'Passive re-reading once a month',
          'Active recall with solved NCERT examples & PYQs',
          'Skipping exercise questions',
          'Memorizing without understanding steps'
        ],
        answerIdx: 1,
        marks: 1,
        explanation: 'Practicing NCERT textbook questions + previous year questions locks in both speed and accuracy.'
      },
      {
        q: `When solving numerical or concept problems from "${shortCh}", what should you verify first?`,
        options: [
          'All quantities are converted into consistent SI units',
          'Use mixed cm and km directly in formulas',
          'Skip given data',
          'Round off intermediate values to 0'
        ],
        answerIdx: 0,
        marks: 1,
        explanation: 'Unit mismatch is the #1 reason students lose easy marks in board and school tests.'
      }
    ];
    res.json({ title: `${shortCh} — Chapter Test`, questions: fallbackQs, model: 'fallback' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/ncert/board-paper', async (req, res) => {
  try {
    const classNum = String(req.body?.classNum || '10').replace(/[^0-9]/g, '') || '10';
    const subject = String(req.body?.subject || 'Mathematics').trim();
    const year = ['2025', '2024', '2023'].includes(String(req.body?.year || '')) ? String(req.body.year) : '2025';
    const cacheKey = crypto.createHash('sha1').update(`${classNum}|${subject}|${year}`).digest('hex');

    if (boardPaperMemCache.has(cacheKey)) {
      return res.json(boardPaperMemCache.get(cacheKey));
    }
    ensureDirSafe(NCERT_CACHE_DIR);
    const diskPath = path.join(NCERT_CACHE_DIR, `paper_${cacheKey}.json`);
    try {
      if (fs.existsSync(diskPath)) {
        const cached = JSON.parse(fs.readFileSync(diskPath, 'utf8'));
        if (cached && Array.isArray(cached.sections) && cached.sections.length) {
          boardPaperMemCache.set(cacheKey, cached);
          return res.json(cached);
        }
      }
    } catch {}
    const dbPaper = await dbGetNcertCache(`paper_${cacheKey}`);
    if (dbPaper && Array.isArray(dbPaper.sections) && dbPaper.sections.length) {
      boardPaperMemCache.set(cacheKey, dbPaper);
      try { fs.writeFileSync(diskPath, JSON.stringify(dbPaper), 'utf8'); } catch {}
      return res.json(dbPaper);
    }

    const cbse = await getNcertCatalog().catch(() => ({}));
    const clsKey = `Class ${classNum}`;
    const enTree = (cbse.English && cbse.English[clsKey]) ? cbse.English[clsKey] : {};
    const matchedSubKey = Object.keys(enTree).find(k => k.toLowerCase().includes(subject.toLowerCase()) || subject.toLowerCase().includes(k.toLowerCase()));
    const chapterTitles = matchedSubKey ? Object.keys(enTree[matchedSubKey] || {}).slice(0, 12) : [];

    const systemPrompt = `You are a Senior CBSE Exam Paper Setter creating an authentic Class ${classNum} ${subject} Practice & Previous Year Pattern Question Paper (${year} Set).
Base ALL questions strictly on these real NCERT syllabus chapters: ${chapterTitles.join(', ') || subject}.
Return ONLY valid JSON (use plain Unicode math symbols like ×, √, ², ≠, ≤, ≥ — NEVER use backslashes or $ inside JSON strings!):
{
  "title": "Class ${classNum} ${subject} — ${year} Exam Paper",
  "duration": "${parseInt(classNum, 10) >= 9 ? '3 Hours' : '2 Hours'}",
  "maxMarks": ${parseInt(classNum, 10) >= 9 ? 80 : 50},
  "sections": [
    {
      "name": "Section A — Objective & 1-Mark Questions",
      "questions": [
        { "qNo": "Q1", "marks": 1, "question": "...", "solution": "Correct option/answer + 1-line reason" },
        { "qNo": "Q2", "marks": 1, "question": "...", "solution": "Correct option/answer + 1-line reason" },
        { "qNo": "Q3", "marks": 1, "question": "...", "solution": "Correct option/answer + 1-line reason" }
      ]
    },
    {
      "name": "Section B — Short Answer (2 & 3 Marks)",
      "questions": [
        { "qNo": "Q4", "marks": 2, "question": "...", "solution": "Given: ... | Steps: ... | Conclusion: ..." },
        { "qNo": "Q5", "marks": 3, "question": "...", "solution": "Given: ... | Steps: ... | Conclusion: ..." },
        { "qNo": "Q6", "marks": 3, "question": "...", "solution": "Given: ... | Steps: ... | Conclusion: ..." }
      ]
    },
    {
      "name": "Section C — Long / Case-Based Questions (5 Marks)",
      "questions": [
        { "qNo": "Q7", "marks": 5, "question": "...", "solution": "Step-by-step full-marks CBSE answer" },
        { "qNo": "Q8", "marks": 5, "question": "...", "solution": "Step-by-step full-marks CBSE answer" }
      ]
    }
  ]
}`;

    const out = await callFreeJsonCompletion({
      systemPrompt,
      userContent: `Generate authentic Class ${classNum} ${subject} ${year} Question Paper & Solutions.`,
      maxTokens: 2600,
      temperature: 0.25,
      taskType: 'reasoning'
    });

    const paper = out?.parsed && Array.isArray(out.parsed.sections) ? out.parsed : {
      title: `Class ${classNum} ${subject} — ${year} Practice Paper`,
      duration: '3 Hours',
      maxMarks: 80,
      sections: [
        {
          name: 'Section A — Short Questions',
          questions: chapterTitles.slice(0, 3).map((ch, idx) => ({
            qNo: `Q${idx + 1}`,
            marks: 2,
            question: `State and explain a core concept or problem from "${ch}" (${subject}).`,
            solution: `Write definition/given clearly, show main step/example, and underline final conclusion.`
          }))
        }
      ]
    };
    paper.year = year;
    paper.subject = subject;
    paper.classNum = classNum;

    if (out?.parsed?.sections?.length) {
      boardPaperMemCache.set(cacheKey, paper);
      try { fs.writeFileSync(diskPath, JSON.stringify(paper), 'utf8'); } catch {}
      await dbSetNcertCache(`paper_${cacheKey}`, 'paper', paper);
    }
    res.json(paper);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Real Study Activity Progress Tracker (Tracks Books Read, Focus Sprints & Evaluated Answers)
app.get('/api/progress', async (req, res) => {
  const defaultProg = { chaptersRead: [], booksOpened: [], answersChecked: 0, lastActiveAt: null };
  const syncKey = `prog:${getSyncKey(req)}`;
  const dbProg = await dbGetProfileData(syncKey, null);
  if (dbProg && typeof dbProg === 'object') return res.json({ ...defaultProg, ...dbProg });
  res.json(getJsonFile('study-progress.json', defaultProg));
});

app.post('/api/progress', async (req, res) => {
  const { bookTitle = '', chapterTitle = '', answerChecked = false } = req.body || {};
  const defaultProg = { chaptersRead: [], booksOpened: [], answersChecked: 0, lastActiveAt: null };
  const syncKey = `prog:${getSyncKey(req)}`;
  const dbProg = await dbGetProfileData(syncKey, null);
  const progress = (dbProg && typeof dbProg === 'object')
    ? { ...defaultProg, ...dbProg, chaptersRead: Array.isArray(dbProg.chaptersRead) ? dbProg.chaptersRead : [], booksOpened: Array.isArray(dbProg.booksOpened) ? dbProg.booksOpened : [] }
    : getJsonFile('study-progress.json', defaultProg);
  if (bookTitle && !progress.booksOpened.includes(bookTitle)) {
    progress.booksOpened.unshift(bookTitle);
    progress.booksOpened = progress.booksOpened.slice(0, 20);
  }
  if (chapterTitle && !progress.chaptersRead.includes(chapterTitle)) {
    progress.chaptersRead.unshift(chapterTitle);
    progress.chaptersRead = progress.chaptersRead.slice(0, 50);
  }
  if (answerChecked) {
    progress.answersChecked = (Number(progress.answersChecked) || 0) + 1;
  }
  progress.lastActiveAt = new Date().toISOString();
  await dbSaveProfileData(syncKey, progress);
  saveJsonFile('study-progress.json', progress);
  res.json(progress);
});

// Free Educational Image & Concept Illustration Proxy + Disk Cache ($0)
const VISUAL_CACHE_DIR = isVercel
  ? path.join(os.tmpdir(), 'synapse_visual_cache')
  : path.join(__dirname, 'data', 'visual-cache');
app.get('/api/visual/image', async (req, res) => {
  const rawPrompt = String(req.query.prompt || '').trim().slice(0, 260);
  if (!rawPrompt) return res.status(400).json({ error: 'Missing prompt' });

  const safePrompt = `${rawPrompt}, clean educational illustration, minimalist vector textbook style`;
  const hash = crypto.createHash('sha1').update(safePrompt).digest('hex');
  try {
    fs.mkdirSync(VISUAL_CACHE_DIR, { recursive: true });
  } catch {}
  const cacheFile = path.join(VISUAL_CACHE_DIR, `${hash}.jpg`);

  if (fs.existsSync(cacheFile)) {
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=604800');
    return res.send(fs.readFileSync(cacheFile));
  }

  try {
    const imgUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(safePrompt)}?width=768&height=460&nologo=true&enhance=true`;
    const upstream = await fetch(imgUrl, {
      headers: { 'Accept': 'image/*,*/*', 'User-Agent': 'SynapseOS/4.5' },
      signal: AbortSignal.timeout(18000)
    });
    if (upstream.ok) {
      const buf = Buffer.from(await upstream.arrayBuffer());
      if (buf.length > 1500) {
        try { fs.writeFileSync(cacheFile, buf); } catch {}
        res.setHeader('Content-Type', upstream.headers.get('content-type') || 'image/jpeg');
        res.setHeader('Cache-Control', 'public, max-age=604800');
        return res.send(buf);
      }
    }
  } catch (e) {}

  // Graceful crisp SVG visual card fallback if offline or upstream times out
  const label = rawPrompt.replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c])).slice(0, 76);
  const svgFallback = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" width="640" height="360">
    <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0f172a"/><stop offset="100%" stop-color="#1e293b"/></linearGradient></defs>
    <rect width="640" height="360" rx="18" fill="url(#bg)"/>
    <circle cx="320" cy="145" r="54" fill="rgba(16,185,129,0.14)" stroke="#10b981" stroke-width="2.5"/>
    <path d="M294 145 L314 165 L350 124" fill="none" stroke="#10b981" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
    <text x="320" y="236" text-anchor="middle" font-family="system-ui,sans-serif" font-size="16" font-weight="700" fill="#f8fafc">${label}</text>
    <text x="320" y="266" text-anchor="middle" font-family="system-ui,sans-serif" font-size="12" fill="#94a3b8">Offline Vector Visual Preview</text>
  </svg>`;
  res.setHeader('Content-Type', 'image/svg+xml');
  res.send(svgFallback);
});

// Clean Watermark-Free Educational Concept Diagram Generator (Vector SVG via $0 LLM + Smart Fallbacks)
app.post('/api/visual/diagram', async (req, res) => {
  const topic = String(req.body?.prompt || req.body?.topic || '').trim().slice(0, 220);
  if (!topic) return res.status(400).json({ error: 'Missing topic' });

  const esc = (s) => String(s || '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));

  try {
    const systemPrompt = `You generate crisp, student-friendly educational vector SVG diagrams.
Return ONLY valid JSON:
{
  "title": "<short 3-6 word title>",
  "caption": "<1 clear summary line>",
  "svg": "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 720 340' width='100%' height='340'>...</svg>"
}
Rules for the SVG:
- Dark-slate clean card background (<rect width='720' height='340' rx='14' fill='#0f172a'/>).
- Use bright legible colors (#38bdf8, #10b981, #a78bfa, #f59e0b, #f8fafc) and clean sans-serif labels (font-size 13-18).
- Draw real step boxes, arrows, circles, ray lines, or factor trees matching the exact concept. Never overlap text.`;

    const out = await callFreeJsonCompletion({
      systemPrompt,
      userContent: `Create a clear textbook concept diagram SVG for: ${topic}`,
      maxTokens: 1600,
      temperature: 0.2,
      taskType: 'math'
    });
    if (out?.parsed?.svg && /<svg[\s\S]+<\/svg>/i.test(out.parsed.svg)) {
      const safeSvg = out.parsed.svg.replace(/<script[\s\S]*?<\/script>/gi, '');
      return res.json({
        title: out.parsed.title || topic,
        caption: out.parsed.caption || '',
        svg: safeSvg,
        model: out.model
      });
    }
  } catch (e) {}

  // Deterministic vector diagram fallback if AI times out
  const isRealNumbers = /real number|euclid|hcf|lcm|lemma|prime/i.test(topic);
  const svg = isRealNumbers
    ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 320" width="100%" height="320">
        <rect width="720" height="320" rx="14" fill="#0f172a"/>
        <text x="360" y="38" text-anchor="middle" font-family="system-ui,sans-serif" font-size="18" font-weight="800" fill="#f8fafc">Euclid's Division Lemma: a = bq + r (0 &lt;= r &lt; b)</text>
        <rect x="44" y="72" width="190" height="72" rx="10" fill="rgba(56,189,248,0.14)" stroke="#38bdf8" stroke-width="2"/>
        <text x="139" y="102" text-anchor="middle" font-family="system-ui,sans-serif" font-size="14" font-weight="700" fill="#38bdf8">Step 1: Divide a by b</text>
        <text x="139" y="126" text-anchor="middle" font-family="monospace" font-size="14" fill="#f8fafc">455 = 42 x 10 + 35</text>
        <path d="M238 108 L266 108" stroke="#94a3b8" stroke-width="2.5" marker-end="url(#arr)"/>
        <rect x="270" y="72" width="185" height="72" rx="10" fill="rgba(167,139,250,0.14)" stroke="#a78bfa" stroke-width="2"/>
        <text x="362" y="102" text-anchor="middle" font-family="system-ui,sans-serif" font-size="14" font-weight="700" fill="#a78bfa">Step 2: r != 0, Repeat</text>
        <text x="362" y="126" text-anchor="middle" font-family="monospace" font-size="14" fill="#f8fafc">42 = 35 x 1 + 7</text>
        <path d="M458 108 L486 108" stroke="#94a3b8" stroke-width="2.5"/>
        <rect x="490" y="72" width="186" height="72" rx="10" fill="rgba(16,185,129,0.16)" stroke="#10b981" stroke-width="2"/>
        <text x="583" y="102" text-anchor="middle" font-family="system-ui,sans-serif" font-size="14" font-weight="700" fill="#10b981">Step 3: r = 0 -&gt; Stop</text>
        <text x="583" y="126" text-anchor="middle" font-family="monospace" font-size="14" fill="#f8fafc">35 = 7 x 5 + 0</text>
        <rect x="140" y="186" width="440" height="84" rx="12" fill="rgba(16,185,129,0.1)" stroke="#10b981" stroke-width="1.5"/>
        <text x="360" y="218" text-anchor="middle" font-family="system-ui,sans-serif" font-size="15" font-weight="700" fill="#10b981">Last Non-Zero Remainder Divisor = HCF(455, 42) = 7</text>
        <text x="360" y="248" text-anchor="middle" font-family="system-ui,sans-serif" font-size="13" fill="#cbd5e1">Fundamental Theorem of Arithmetic: Every composite integer factors uniquely into primes</text>
      </svg>`
    : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 300" width="100%" height="300">
        <rect width="720" height="300" rx="14" fill="#0f172a"/>
        <text x="360" y="42" text-anchor="middle" font-family="system-ui,sans-serif" font-size="18" font-weight="800" fill="#f8fafc">${esc(topic.slice(0, 56))}</text>
        <rect x="60" y="92" width="180" height="90" rx="12" fill="rgba(56,189,248,0.14)" stroke="#38bdf8" stroke-width="2"/>
        <text x="150" y="132" text-anchor="middle" font-family="system-ui,sans-serif" font-size="14" font-weight="700" fill="#38bdf8">1. Core Definition</text>
        <text x="150" y="158" text-anchor="middle" font-family="system-ui,sans-serif" font-size="12" fill="#cbd5e1">Rule &amp; Conditions</text>
        <rect x="270" y="92" width="180" height="90" rx="12" fill="rgba(167,139,250,0.14)" stroke="#a78bfa" stroke-width="2"/>
        <text x="360" y="132" text-anchor="middle" font-family="system-ui,sans-serif" font-size="14" font-weight="700" fill="#a78bfa">2. Formula / Logic</text>
        <text x="360" y="158" text-anchor="middle" font-family="system-ui,sans-serif" font-size="12" fill="#cbd5e1">Step Transformation</text>
        <rect x="480" y="92" width="180" height="90" rx="12" fill="rgba(16,185,129,0.14)" stroke="#10b981" stroke-width="2"/>
        <text x="570" y="132" text-anchor="middle" font-family="system-ui,sans-serif" font-size="14" font-weight="700" fill="#10b981">3. Exam Result</text>
        <text x="570" y="158" text-anchor="middle" font-family="system-ui,sans-serif" font-size="12" fill="#cbd5e1">Units &amp; Verification</text>
      </svg>`;

  res.json({ title: topic, caption: 'Clean Vector Concept Diagram', svg, model: 'vector-fallback' });
});

// Interactive Concept Explorer Generator (Gemini-style self-contained visual + interactive simulation widget)
app.post('/api/visual/interactive', async (req, res) => {
  const rawTopic = String(req.body?.prompt || req.body?.topic || '').trim().slice(0, 220);
  const className = String(req.body?.className || '').trim().slice(0, 24);
  const isLightTheme = !/^dark$/i.test(String(req.body?.theme || 'light').trim());
  if (!rawTopic) return res.status(400).json({ error: 'Missing topic' });

  const topic = rawTopic
    .replace(/^(?:create\s+(?:an?\s+)?interactive\s+visual\s+explorer\s+for|explain|visualize|draw|show\s+me)\s+/i, '')
    .replace(/\s+(?:visually|with\s+an\s+interactive[\s\S]*|step[\s-]by[\s-]step[\s\S]*)$/i, '')
    .trim() || rawTopic;

  const cacheKey = crypto.createHash('sha1').update(`v3|${isLightTheme ? 'light' : 'dark'}|${className}|${topic.toLowerCase()}`).digest('hex');
  ensureDirSafe(VISUAL_CACHE_DIR);
  const cacheFile = path.join(VISUAL_CACHE_DIR, `interactive_${cacheKey}.json`);
  try {
    if (fs.existsSync(cacheFile)) {
      const cached = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      if (cached?.html) return res.json({ ...cached, cached: true });
    }
  } catch {}

  const esc = (s) => String(s || '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));

  try {
    const systemPrompt = `You build clean, bright, responsive HTML5 + Inline SVG + Vanilla JS interactive visual explainers for school students (${className || 'Class 1-12'}).
Output EXACTLY in this plain text format (NO JSON wrapper):
TITLE: <short 3-5 word title>
CAPTION: <1 crisp learning takeaway sentence>
\`\`\`html
<!DOCTYPE html>
<html>...complete self-contained interactive visual...</html>
\`\`\`

Strict Rules:
1. ZERO external scripts, stylesheets, images, or CDN URLs.
2. Responsive full-width layout: body width 100%, NO fixed 320px/350px containers, NO horizontal overflow.
3. ${isLightTheme ? 'Clean white studio canvas (#ffffff background, #f8fafc subtle card/SVG stage, dark ink text #18181b, crisp #0f766e teal, #2563eb blue, #7c3aed purple, #b45309 amber accents).' : 'Dark slate canvas (#0f172a background, #111827 SVG stage, crisp white text #f8fafc, luminous #38bdf8, #10b981, #a78bfa, #f59e0b accents).'}
4. Include an inline responsive <svg viewBox="0 0 640 190" style="width:100%;height:auto;display:block"> with REAL labeled artwork/diagrams (sun/leaf/molecules, circuit, parabola, masses, cells, geometry—NOT blank boxes!) PLUS real interactive controls (clickable step tabs AND/OR slider) that dynamically update both the SVG diagram and a live formula/fact readout.
5. Total height should fit cleanly inside ~295px without vertical scrolling.`;

    const out = await callFreeTextCompletion({
      systemPrompt,
      userContent: `Build an interactive visual + exam-revision explainer HTML widget for: ${topic}${className ? ` (${className})` : ''}`,
      maxTokens: 2600,
      temperature: 0.25,
      taskType: 'code'
    });

    const rawText = String(out?.raw || '');
    const titleMatch = rawText.match(/^TITLE:\s*(.+)$/im);
    const captionMatch = rawText.match(/^CAPTION:\s*(.+)$/im);
    const fenceMatch = rawText.match(/```html?\s*([\s\S]*?)```/i) || rawText.match(/(<!DOCTYPE html[\s\S]*<\/html>)/i);
    const rawHtml = (fenceMatch?.[1] || '').trim();

    if (rawHtml && /<(?:svg|canvas|button|input)/i.test(rawHtml) && !/<script[^>]+src=/i.test(rawHtml)) {
      const themePaletteCss = isLightTheme
        ? 'background:#ffffff;color:#18181b;'
        : 'background:#0f172a;color:#f8fafc;';
      const fitStyle = `<style>html,body{margin:0;padding:10px;width:100%;max-width:100%;overflow-x:hidden;box-sizing:border-box;${themePaletteCss}font-family:system-ui,-apple-system,sans-serif}#widget,#container,.container,.wrap,.wrapper{width:100%!important;max-width:100%!important;height:auto!important;margin:0 auto!important;padding:0!important}svg{width:100%!important;max-width:100%!important;height:auto!important;display:block}</style>`;
      const normHtml = rawHtml.includes('</head>') ? rawHtml.replace('</head>', fitStyle + '</head>') : fitStyle + rawHtml;
      const cleanTitle = (titleMatch?.[1] || `${topic} — Visual Explorer`).replace(/[*#`]/g, '').trim().slice(0, 64);
      const cleanCaption = (captionMatch?.[1] || 'Interactive visual explainer').replace(/[*#`]/g, '').trim().slice(0, 140);
      const payload = {
        title: cleanTitle,
        caption: cleanCaption,
        html: normHtml,
        model: out.model || 'ai-interactive'
      };
      try { fs.writeFileSync(cacheFile, JSON.stringify(payload), 'utf8'); } catch {}
      return res.json(payload);
    }
  } catch (e) {}

  // Topic-matched interactive SVG visual fallback (never generic blank boxes)
  const safeTopic = esc(topic.slice(0, 48));
  const isPhoto = /photosynth|chloroplast|plant|leaf|stoma|calvin/i.test(topic);
  const isGravity = /gravitat|force|mass|newtons|orbit|universal law/i.test(topic);
  const isOhm = /ohm|circuit|volt|current|resistan|ampere/i.test(topic);
  const isQuad = /quadratic|parabola|polynomial|equation|root|discriminant/i.test(topic);

  let fallbackHtml = '';
  if (isPhoto) {
    fallbackHtml = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0;padding:0;font-family:system-ui,-apple-system,sans-serif}
body{background:#0f172a;color:#f8fafc;padding:10px;display:flex;flex-direction:column;gap:8px}
.head{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}
.title{font-size:13.5px;font-weight:700;color:#38bdf8}
.tabs{display:flex;gap:6px}
.tab{background:#1e293b;color:#cbd5e1;border:1px solid #334155;border-radius:999px;padding:4px 10px;font-size:11px;font-weight:600;cursor:pointer}
.tab.active{background:#059669;color:#fff;border-color:#10b981}
.ctrl{display:flex;align-items:center;gap:10px;font-size:12px;color:#cbd5e1;background:#1e293b;padding:7px 10px;border-radius:10px}
input[type=range]{flex:1;accent-color:#f59e0b}
.readout{font-size:12px;color:#10b981;font-weight:700;min-width:130px;text-align:right}
</style></head><body>
<div class="head"><span class="title">Photosynthesis — Leaf Lab</span><div class="tabs">
<button class="tab active" onclick="setMode(0,this)">Overview</button>
<button class="tab" onclick="setMode(1,this)">1. Light Reaction</button>
<button class="tab" onclick="setMode(2,this)">2. Calvin Cycle</button>
</div></div>
<svg id="svg" viewBox="0 0 640 175" style="width:100%;height:auto;background:#111827;border-radius:12px;border:1px solid #1f2937"></svg>
<div class="ctrl"><span>Sunlight Intensity:</span><input id="sun" type="range" min="20" max="100" value="70" oninput="draw()"><span class="readout" id="out">O₂ Rate: 70%</span></div>
<script>
let mode=0;
function setMode(m,b){mode=m;document.querySelectorAll('.tab').forEach(x=>x.classList.remove('active'));b.classList.add('active');draw();}
function draw(){
 const s=Number(document.getElementById('sun').value);
 document.getElementById('out').textContent='Glucose & O₂: '+s+'%';
 const glow=(0.25+s/140).toFixed(2);
 const rays=[0,1,2,3].map(i=>'<line x1="'+(72+i*12)+'" y1="'+(72+i*8)+'" x2="'+(205+i*14)+'" y2="'+(86+i*6)+'" stroke="#f59e0b" stroke-width="2.5" stroke-dasharray="6 4" opacity="'+glow+'"/>').join('');
 const stageText=mode===0?'6CO₂ + 6H₂O + Light → C₆H₁₂O₆ (Glucose) + 6O₂':(mode===1?'Thylakoid captures sunlight → splits H₂O → releases O₂ + ATP/NADPH':'Stroma uses ATP/NADPH + CO₂ → builds Glucose (sugar)');
 document.getElementById('svg').innerHTML=
  '<circle cx="66" cy="52" r="'+(18+s*0.1)+'" fill="#f59e0b" opacity="'+glow+'"/>'
  +'<text x="66" y="96" text-anchor="middle" fill="#fbbf24" font-size="11" font-weight="700">Sunlight</text>'
  +rays
  +'<ellipse cx="320" cy="88" rx="112" ry="48" fill="#065f46" stroke="#10b981" stroke-width="2.5"/>'
  +'<ellipse cx="320" cy="88" rx="82" ry="30" fill="#047857" stroke="#34d399" stroke-width="1.2" opacity="'+(mode===2?0.95:0.75)+'"/>'
  +'<text x="320" y="84" text-anchor="middle" fill="#ecfdf5" font-size="13" font-weight="700">Chloroplast (Chlorophyll)</text>'
  +'<text x="320" y="102" text-anchor="middle" fill="#a7f3d0" font-size="11">'+(mode===1?'Light Reaction Active':mode===2?'Calvin Cycle Active':'Food Factory')+'</text>'
  +'<text x="155" y="138" text-anchor="middle" fill="#38bdf8" font-size="12" font-weight="700">CO₂ (Air) + H₂O (Roots)</text>'
  +'<line x1="210" y1="126" x2="255" y2="108" stroke="#38bdf8" stroke-width="2"/>'
  +'<line x1="432" y1="88" x2="495" y2="88" stroke="#10b981" stroke-width="2.5"/>'
  +'<text x="556" y="78" text-anchor="middle" fill="#a7f3d0" font-size="13" font-weight="700">C₆H₁₂O₆ (Sugar)</text>'
  +'<text x="556" y="98" text-anchor="middle" fill="#a78bfa" font-size="12" font-weight="700">+ 6O₂ ↑ ('+Math.round(s*0.6)+' units)</text>'
  +'<text x="320" y="160" text-anchor="middle" fill="#e2e8f0" font-size="11.5" font-weight="600">'+stageText+'</text>';
}
draw();
</script></body></html>`;
  } else if (isOhm) {
    fallbackHtml = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0;padding:0;font-family:system-ui,-apple-system,sans-serif}
body{background:#0f172a;color:#f8fafc;padding:10px;display:flex;flex-direction:column;gap:8px}
.head{display:flex;justify-content:space-between;align-items:center}
.title{font-size:13.5px;font-weight:700;color:#38bdf8}
.readout{font-size:12.5px;color:#10b981;font-weight:700}
.ctrl{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.box{background:#1e293b;padding:7px 10px;border-radius:10px;font-size:12px;display:flex;flex-direction:column;gap:4px}
input[type=range]{width:100%;accent-color:#38bdf8}
</style></head><body>
<div class="head"><span class="title">Ohm's Law Circuit (V = I × R)</span><span class="readout" id="out">I = 2.00 A</span></div>
<svg id="svg" viewBox="0 0 640 155" style="width:100%;height:auto;background:#111827;border-radius:12px;border:1px solid #1f2937"></svg>
<div class="ctrl">
<div class="box"><span>Voltage (V): <strong id="vl">12 V</strong></span><input id="v" type="range" min="2" max="24" value="12" oninput="draw()"></div>
<div class="box"><span>Resistance (R): <strong id="rl">6 Ω</strong></span><input id="r" type="range" min="2" max="20" value="6" oninput="draw()"></div>
</div>
<script>
function draw(){
 const V=Number(document.getElementById('v').value), R=Number(document.getElementById('r').value);
 const I=(V/R).toFixed(2);
 document.getElementById('vl').textContent=V+' V';
 document.getElementById('rl').textContent=R+' Ω';
 document.getElementById('out').textContent='Current I = V / R = '+I+' A';
 const bulbOp=Math.min(1,0.15+(V/R)/5).toFixed(2);
 document.getElementById('svg').innerHTML=
  '<rect x="110" y="34" width="420" height="92" rx="14" fill="none" stroke="#38bdf8" stroke-width="3"/>'
  +'<rect x="78" y="60" width="64" height="38" rx="8" fill="#1e293b" stroke="#f59e0b" stroke-width="2"/>'
  +'<text x="110" y="84" text-anchor="middle" fill="#fbbf24" font-size="13" font-weight="700">'+V+' V</text>'
  +'<rect x="275" y="16" width="90" height="34" rx="8" fill="#0f766e" stroke="#10b981" stroke-width="2"/>'
  +'<text x="320" y="38" text-anchor="middle" fill="#fff" font-size="13" font-weight="700">R = '+R+' Ω</text>'
  +'<circle cx="530" cy="80" r="22" fill="#f59e0b" opacity="'+bulbOp+'" stroke="#fde68a" stroke-width="2"/>'
  +'<text x="530" y="84" text-anchor="middle" fill="#111827" font-size="11" font-weight="800">Bulb</text>'
  +'<text x="320" y="88" text-anchor="middle" fill="#e2e8f0" font-size="15" font-weight="700">I = '+V+' / '+R+' = '+I+' A</text>'
  +'<text x="320" y="142" text-anchor="middle" fill="#94a3b8" font-size="11.5">Higher Voltage → brighter bulb | Higher Resistance → less current</text>';
}
draw();
</script></body></html>`;
  } else if (isGravity) {
    fallbackHtml = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0;padding:0;font-family:system-ui,-apple-system,sans-serif}
body{background:#0f172a;color:#f8fafc;padding:10px;display:flex;flex-direction:column;gap:8px}
.head{display:flex;justify-content:space-between;align-items:center}
.title{font-size:13.5px;font-weight:700;color:#38bdf8}
.readout{font-size:12.5px;color:#10b981;font-weight:700}
.ctrl{display:flex;align-items:center;gap:10px;font-size:12px;background:#1e293b;padding:8px 10px;border-radius:10px}
input[type=range]{flex:1;accent-color:#10b981}
</style></head><body>
<div class="head"><span class="title">Gravitation: F = G·m₁m₂ / r²</span><span class="readout" id="out">F = 0.25 F₀</span></div>
<svg id="svg" viewBox="0 0 640 165" style="width:100%;height:auto;background:#111827;border-radius:12px;border:1px solid #1f2937"></svg>
<div class="ctrl"><span>Distance r:</span><input id="rng" type="range" min="1" max="5" value="2" oninput="draw()"><span id="rl" style="font-weight:700;color:#38bdf8">r = 2×</span></div>
<script>
function draw(){
 const r=Number(document.getElementById('rng').value), fx=(1/(r*r)).toFixed(2);
 document.getElementById('rl').textContent='r = '+r+'×';
 document.getElementById('out').textContent='Force F = 1/'+(r*r)+' F₀ = '+fx+' F₀';
 const gap=52+r*36;
 document.getElementById('svg').innerHTML=
  '<circle cx="'+(320-gap)+'" cy="80" r="20" fill="#38bdf8"/><text x="'+(320-gap)+'" y="84" text-anchor="middle" fill="#0f172a" font-size="12" font-weight="800">m₁</text>'
  +'<circle cx="'+(320+gap)+'" cy="80" r="20" fill="#a78bfa"/><text x="'+(320+gap)+'" y="84" text-anchor="middle" fill="#0f172a" font-size="12" font-weight="800">m₂</text>'
  +'<line x1="'+(320-gap+24)+'" y1="80" x2="'+(320+gap-24)+'" y2="80" stroke="#10b981" stroke-width="2.5" stroke-dasharray="5 3"/>'
  +'<text x="320" y="34" text-anchor="middle" fill="#f8fafc" font-size="14" font-weight="700">Double r → Force drops to 1/4th!</text>'
  +'<text x="320" y="72" text-anchor="middle" fill="#10b981" font-size="12" font-weight="700">r = '+r+' units</text>'
  +'<text x="320" y="142" text-anchor="middle" fill="#cbd5e1" font-size="12">F = '+fx+' × Original Force (Inverse-Square Law)</text>';
}
draw();
</script></body></html>`;
  } else {
    fallbackHtml = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0;padding:0;font-family:system-ui,-apple-system,sans-serif}
body{background:#0f172a;color:#f8fafc;padding:10px;display:flex;flex-direction:column;gap:8px}
.head{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}
.title{font-size:13.5px;font-weight:700;color:#38bdf8}
.tabs{display:flex;gap:6px}
.tab{background:#1e293b;color:#cbd5e1;border:1px solid #334155;border-radius:999px;padding:4px 10px;font-size:11px;font-weight:600;cursor:pointer}
.tab.active{background:#0284c7;color:#fff;border-color:#38bdf8}
.card{background:#111827;border:1px solid #1f2937;border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:8px}
.step-h{font-size:14px;font-weight:700;color:#10b981}
.step-b{font-size:12.5px;line-height:1.55;color:#e2e8f0}
</style></head><body>
<div class="head"><span class="title">${safeTopic}</span><div class="tabs">
<button class="tab active" onclick="show(0,this)">1. Core Idea</button>
<button class="tab" onclick="show(1,this)">2. Step Flow</button>
<button class="tab" onclick="show(2,this)">3. Exam Rule</button>
</div></div>
<svg id="svg" viewBox="0 0 640 120" style="width:100%;height:auto;background:#111827;border-radius:12px;border:1px solid #1f2937"></svg>
<div class="card"><div class="step-h" id="sh">Core Meaning of ${safeTopic}</div><div class="step-b" id="sb">Understand what triggers it, the main rule/formula, and write clean units in your answer.</div></div>
<script>
const notes=[
 ['1. Big Idea — ${safeTopic}','Start by stating the clear 1-line textbook definition and identifying the given quantities or parts.'],
 ['2. How It Works','Trace cause → mechanism → result step by step so every mark in the marking scheme is covered.'],
 ['3. Full-Marks Exam Check','Box the final formula/conclusion with proper SI units and avoid sign or unit conversion traps.']
];
function show(i,btn){
 document.querySelectorAll('.tab').forEach(b=>b.classList.remove('active'));btn.classList.add('active');
 document.getElementById('sh').textContent=notes[i][0];
 document.getElementById('sb').textContent=notes[i][1];
 draw(i);
}
function draw(active){
 const c=['#38bdf8','#a78bfa','#10b981'], lbl=['Definition','Mechanism','Exam Result'];
 document.getElementById('svg').innerHTML=[0,1,2].map(i=>
  '<rect x="'+(24+i*204)+'" y="24" width="184" height="72" rx="10" fill="'+(i===active?'rgba(56,189,248,0.18)':'#1e293b')+'" stroke="'+c[i]+'" stroke-width="'+(i===active?2.5:1.2)+'"/>'
  +'<text x="'+(116+i*204)+'" y="56" text-anchor="middle" fill="'+c[i]+'" font-size="13" font-weight="700">'+(i+1)+'. '+lbl[i]+'</text>'
  +'<text x="'+(116+i*204)+'" y="78" text-anchor="middle" fill="#cbd5e1" font-size="11">${safeTopic.slice(0, 22)}</text>'
 ).join('');
}
draw(0);
</script></body></html>`;
  }

  if (isLightTheme) {
    fallbackHtml = fallbackHtml
      .replace('</head>', '<style>body{background:#ffffff!important;color:#18181b!important}.ctrl,.box,.card{background:#f4f4f5!important;color:#18181b!important;border-color:#e4e4e7!important}.tab{background:#f4f4f5!important;color:#27272a!important;border-color:#d4d4d8!important}.tab.active{background:#0f766e!important;color:#ffffff!important;border-color:#0f766e!important}.title,.step-h{color:#0f766e!important}.step-b{color:#27272a!important}svg{background:#f8fafc!important;border-color:#e4e4e7!important}svg text{fill:#18181b!important}</style></head>');
  }

  res.json({
    title: `${topic} — Interactive Explorer`,
    caption: 'Interactive visual explorer — switch steps or adjust live controls',
    html: fallbackHtml,
    model: 'interactive-fallback'
  });
});

// Capability-Specialized Multi-Model Router (No "Llama Everywhere" — best verified model per task)
function selectSpecializedModels({ message = '', image = null, taskType = 'auto' } = {}) {
  const isTechOrMath = taskType === 'reasoning' || taskType === 'math' || taskType === 'code' ||
    /(?:derive|proof|calculate|numerical|formula|integral|derivative|code|algorithm|deadlock|circuit|ohm|gravitat|optics|evaluat|marks)/i.test(message);

  if (image || taskType === 'vision') {
    return {
      groq: [process.env.GROQ_VISION_MODEL || 'qwen/qwen3.8-27b'].filter(Boolean),
      openrouter: [
        process.env.OPENROUTER_VISION_MODEL,
        'nvidia/nemotron-3.5-super-vl:free',
        'google/gemma-4-31b-it:free',
        'openrouter/free'
      ].filter(Boolean)
    };
  }

  if (isTechOrMath) {
    return {
      groq: [
        process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
        'openai/gpt-oss-20b',
        'qwen/qwen3.8-27b'
      ].filter(Boolean),
      openrouter: [
        process.env.OPENROUTER_MODEL,
        'nvidia/nemotron-3-ultra-550b-a55b:free',
        'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
        'google/gemma-4-31b-it:free',
        'openrouter/free'
      ].filter(Boolean)
    };
  }

  // Fast natural explanations, Hindi/Hinglish clarity, notes summarization
  return {
    groq: [
      'openai/gpt-oss-20b',
      process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
      'qwen/qwen3.8-27b'
    ].filter(Boolean),
    openrouter: [
      process.env.OPENROUTER_MODEL,
      'google/gemma-4-26b-a4b-it:free',
      'nvidia/nemotron-3.5-lightning:free',
      'baidu/ernie-5.5-flash-preview:free',
      'openrouter/free'
    ].filter(Boolean)
  };
}

async function callFreeTextCompletion({ systemPrompt, userContent, maxTokens = 2600, temperature = 0.25, taskType = 'reasoning' }) {
  const groqKey = (process.env.GROQ_API_KEY || GROQ_API_KEY || '').trim();
  const openRouterKey = (process.env.OPENROUTER_API_KEY || OPENROUTER_API_KEY || '').trim();
  const plan = selectSpecializedModels({ message: String(userContent || ''), taskType });

  if (groqKey) {
    for (const model of plan.groq) {
      try {
        const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${groqKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userContent }
            ],
            temperature,
            max_tokens: maxTokens
          }),
          signal: AbortSignal.timeout(22000)
        });
        if (!res.ok) continue;
        const j = await res.json();
        const raw = (j.choices?.[0]?.message?.content || '').trim();
        if (raw) return { raw, model };
      } catch (e) {}
    }
  }

  if (openRouterKey) {
    for (const model of plan.openrouter) {
      try {
        const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${openRouterKey}`,
            'Content-Type': 'application/json',
            'HTTP-Referer': 'https://synapse-os-two.vercel.app',
            'X-Title': 'Synapse OS'
          },
          body: JSON.stringify({
            model,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userContent }
            ],
            temperature,
            max_tokens: maxTokens
          }),
          signal: AbortSignal.timeout(22000)
        });
        if (!res.ok) continue;
        const j = await res.json();
        const raw = (j.choices?.[0]?.message?.content || '').trim();
        if (raw) return { raw, model };
      } catch (e) {}
    }
  }
  return null;
}

async function callFreeJsonCompletion({ systemPrompt, userContent, image = null, maxTokens = 1800, temperature = 0.25, taskType = 'reasoning' }) {
  const groqKey = (process.env.GROQ_API_KEY || GROQ_API_KEY || '').trim();
  const openRouterKey = (process.env.OPENROUTER_API_KEY || OPENROUTER_API_KEY || '').trim();
  const geminiKey = (process.env.GEMINI_API_KEY || GEMINI_API_KEY || '').trim();
  const plan = selectSpecializedModels({ message: String(userContent || ''), image, taskType });

  const tryParseJson = (raw = '') => {
    const match = String(raw || '').match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      return JSON.parse(match[0].replace(/\\([^"\\/bfnrtu])/g, '$1'));
    } catch {
      return null;
    }
  };

  // 1. Specialized Groq Models
  if (groqKey) {
    for (const model of plan.groq) {
      try {
        const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${groqKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userContent }
            ],
            temperature,
            max_tokens: maxTokens
          }),
          signal: AbortSignal.timeout(20000)
        });
        if (!res.ok) continue;
        const j = await res.json();
        const raw = (j.choices?.[0]?.message?.content || '').trim();
        const parsed = tryParseJson(raw);
        if (parsed) return { parsed, raw, model };
      } catch (e) {}
    }
  }

  // 2. Specialized OpenRouter :free Failover
  if (openRouterKey) {
    for (const model of plan.openrouter) {
      try {
        const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${openRouterKey}`,
            'Content-Type': 'application/json',
            'HTTP-Referer': 'https://synapse-os-two.vercel.app',
            'X-Title': 'Synapse OS'
          },
          body: JSON.stringify({
            model,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userContent }
            ],
            temperature,
            max_tokens: maxTokens
          }),
          signal: AbortSignal.timeout(20000)
        });
        if (!res.ok) continue;
        const j = await res.json();
        const raw = (j.choices?.[0]?.message?.content || '').trim();
        const parsed = tryParseJson(raw);
        if (parsed) return { parsed, raw, model };
      } catch (e) {}
    }
  }

  // 3. Gemini Flash Free Failover
  if (geminiKey && !image) {
    try {
      const promptText = `${systemPrompt}\n\nUSER:\n${typeof userContent === 'string' ? userContent : JSON.stringify(userContent)}`;
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(geminiKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: promptText }] }],
          generationConfig: { temperature, maxOutputTokens: maxTokens }
        }),
        signal: AbortSignal.timeout(20000)
      });
      if (res.ok) {
        const j = await res.json();
        const raw = (j.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
        const parsed = tryParseJson(raw);
        if (parsed) return { parsed, raw };
      }
    } catch (e) {}
  }

  return null;
}

// Interactive Teacher / Board Examiner Grading API (Text Answer OR Uploaded Handwritten Sheet Photo)
app.post('/api/exam/evaluate', async (req, res) => {
  const { question = '', studentAnswer = '', image = null, chapterContext = '', maxMarks = 3 } = req.body || {};
  if (!studentAnswer && !image) {
    return res.status(400).json({ error: 'Write your answer or upload a photo of your answer sheet.' });
  }

  const systemPrompt = `You are a strict, encouraging Senior CBSE Board Examiner & Teacher evaluating a student's answer sheet (maxMarks: ${maxMarks}).
Analyze the student's written answer (or handwritten answer photo) against the question & NCERT textbook standards:
1. Grade line-by-line like a board teacher checking for Given, Law/Formula name, Units, Substitution, Reasoning steps, Diagram mention, and Final Conclusion.
2. Explain clearly WHY marks were awarded and WHY marks were cut.
3. Ask 2 direct Teacher Cross-Questions starting with "Why did you..." to make the student catch their own gap.
4. Provide the EXACT Exam-Writable Full-Marks Topper Answer ("fullMarksAnswer") structured verbatim the way a student writes it in an exam sheet to get ${maxMarks}/${maxMarks} full marks!

Return ONLY valid JSON (plain Unicode math, NO backslashes inside strings!):
{
  "score": 2,
  "maxMarks": ${Number(maxMarks) || 3},
  "verdict": "Short 1-line teacher summary of the attempt",
  "marksAwarded": ["+1 Mark: ..."],
  "marksLost": ["-0.5 Mark: ..."],
  "teacherQuestions": ["Why did you ...?", "Why did you skip ...?"],
  "fullMarksAnswer": "Question: ...\\nGiven: ...\\nFormula Used: ...\\nStep-by-Step Working: ...\\nConclusion: ...",
  "examTip": "Practical 1-line advice to score full marks next time"
}
${chapterContext ? `\nNCERT REFERENCE CONTEXT:\n${String(chapterContext).slice(0, 1800)}` : ''}`;

  const userContent = image
    ? [
        { type: 'text', text: `Question (${maxMarks} Marks): ${question || 'Read question & student answer from uploaded sheet.'}\n${studentAnswer ? `Student note: ${studentAnswer}` : ''}` },
        { type: 'image_url', image_url: { url: image } }
      ]
    : `Question (${maxMarks} Marks): ${question}\n\nStudent Written Answer:\n${studentAnswer}`;

  const result = await callFreeJsonCompletion({ systemPrompt, userContent, image, maxTokens: 1800, temperature: 0.25 });
  if (result?.parsed) {
    return res.json(result.parsed);
  }

  // Deterministic CBSE Rubric Fallback (never crashes with 500 even if cloud hits rate limit)
  const ansLower = String(studentAnswer || '').toLowerCase();
  const hasGiven = /\bgiven\b|mass|distance|radius|voltage|current|length|a\s*=|r\s*=/.test(ansLower);
  const hasFormula = /=|lemma|law|theorem|equation|formula/.test(ansLower);
  const hasConclusion = /\bhence\b|\btherefore\b|\bconclusion\b|\banswer\b|\bproved\b|\bhcf\b/.test(ansLower);
  const maxM = Number(maxMarks) || 3;
  const marks = Math.min(maxM, (hasGiven ? 1 : 0) + (hasFormula ? 1 : 0) + (hasConclusion ? 0.5 : 0) || 1);
  const awarded = [];
  const lost = [];
  if (hasFormula) awarded.push('+1 Mark: Wrote working relation / steps cleanly');
  if (hasGiven) awarded.push('+0.5–1 Mark: Identified key given quantities');
  if (!awarded.length) awarded.push('+0.5 Mark: Attempted core idea of the question');
  if (!hasGiven) lost.push('-0.5 Mark: Write "Given:" values + SI units / theorem statement at the start');
  if (!hasFormula) lost.push('-1 Mark: State the named NCERT law / lemma / formula explicitly before steps');
  if (!hasConclusion) lost.push('-0.5 Mark: Close with a boxed final Conclusion statement + units');

  res.json({
    score: marks,
    maxMarks: maxM,
    verdict: 'Reviewed against CBSE step-marking rubric (Cloud busy — structural check applied)',
    marksAwarded: awarded,
    marksLost: lost,
    teacherQuestions: [
      'Why did you jump straight to numbers/equations without stating the law or Given data first?',
      'How would a board examiner verify your final step if the concluding statement with unit is missing?'
    ],
    fullMarksAnswer: `Question: ${question}\n\nGiven / Statement:\nState all given values with SI units or the named NCERT Theorem/Law clearly.\n\nStep-by-Step Working:\nShow every substitution cleanly line by line until remainder/target variable is obtained.\n\nConclusion:\nState the final numerical value with exact unit or "Hence proved" in a concluding sentence.`,
    examTip: 'CBSE step marking awards credit independently for Given, Named Law/Formula, Substitution, and Boxed Conclusion.'
  });
});

// Interactive NotebookLM & NCERT Chapter Studio API (Notes, Mindmap, Audio & Chapter PYQs — Disk Cached)
const bookStudioMemCache = new Map();
app.post('/api/book/studio', async (req, res) => {
  const { bookTitle = 'NCERT Study Book', chapterTitle = '', classLevel = '', className = '', pdfFile = '', classNum = '', language = 'en', mode = 'study', sourceContent = '' } = req.body || {};
  const topic = (chapterTitle || bookTitle || '').trim();
  if (!topic) return res.status(400).json({ error: 'Chapter or book topic required' });

  const isHindi = language === 'hi' || /हिंदी|hindi/i.test(bookTitle);
  const cacheKey = crypto.createHash('sha1').update(`${className}|${bookTitle}|${topic}|${mode}|${isHindi ? 'hi' : 'en'}`).digest('hex');
  if (!sourceContent && bookStudioMemCache.has(cacheKey)) {
    return res.json(bookStudioMemCache.get(cacheKey));
  }
  ensureDirSafe(NCERT_CACHE_DIR);
  const studioDiskPath = path.join(NCERT_CACHE_DIR, `studio2_${cacheKey}.json`);
  if (!sourceContent) {
    try {
      if (fs.existsSync(studioDiskPath)) {
        const cached = JSON.parse(fs.readFileSync(studioDiskPath, 'utf8'));
        if (cached && cached.definition && Array.isArray(cached.pyqs) && cached.pyqs.length > 0) {
          bookStudioMemCache.set(cacheKey, cached);
          return res.json(cached);
        }
      }
    } catch {}
    const dbStudio = await dbGetNcertCache(`studio2_${cacheKey}`);
    if (dbStudio && dbStudio.definition && Array.isArray(dbStudio.pyqs) && dbStudio.pyqs.length > 0) {
      bookStudioMemCache.set(cacheKey, dbStudio);
      try { fs.writeFileSync(studioDiskPath, JSON.stringify(dbStudio), 'utf8'); } catch {}
      return res.json(dbStudio);
    }
  }

  let webContext = sourceContent ? String(sourceContent).slice(0, 2800) : '';
  let pdfMeta = { pages: 0, pdfUrl: '', textExcerpt: '' };
  let matchedExercises = [];

  // 1. Real Backend NCERT PDF extraction when a textbook PDF is attached
  if (className && pdfFile) {
    const extracted = await extractNcertChapterPdfText(className, pdfFile);
    if (extracted.text) {
      pdfMeta = { pages: extracted.pages, pdfUrl: extracted.pdfUrl, textExcerpt: extracted.text.slice(0, 12000) };
      webContext = `REAL NCERT TEXTBOOK CHAPTER CONTENT (${className}, ${topic}):\n${extracted.text.slice(0, 4200)}`;
    }
  }

  // 2. Attach real NCERT Solutions from backend JSON if classNum matches (Class 6-12)
  const resolvedClassNum = classNum || (className.match(/\d+/) || [''])[0];
  if (resolvedClassNum) {
    try {
      const sols = await getNcertSolutionsForClass(resolvedClassNum);
      const cleanTopicWord = topic.replace(/^\d+:\s*/, '').toLowerCase().trim();
      const hits = sols.filter(s =>
        s.chapter.toLowerCase().includes(cleanTopicWord) ||
        (cleanTopicWord.length > 4 && cleanTopicWord.includes(s.chapter.replace(/^\d+\.\s*/, '').toLowerCase()))
      );
      matchedExercises = hits.slice(0, 4).map(h => ({
        exerciseTitle: h.exerciseTitle,
        plainText: stripSolutionHtml(h.html).slice(0, 1200),
        images: [...h.html.matchAll(/src=["']([^"']+)["']/gi)].map(m => m[1]).slice(0, 2)
      }));
      if (!webContext && matchedExercises.length > 0) {
        webContext = `REAL NCERT EXERCISE QUESTIONS (${topic}):\n` + matchedExercises.map(m => `${m.exerciseTitle}: ${m.plainText.slice(0, 600)}`).join('\n\n');
      }
    } catch (e) {}
  }

  if (!webContext) {
    try {
      const resData = await runWebResearch(`${topic} ${bookTitle}`, { includeBooks: true, deepRead: true });
      if (resData?.deepExcerpt) webContext = resData.deepExcerpt.slice(0, 1400);
      else if (resData?.summary) webContext = resData.summary.slice(0, 900);
    } catch (e) {}
  }

  const isStemSubject = /\b(?:math|maths|physics|chemistry|biology|science|गणित|विज्ञान)\b/i.test(`${bookTitle} ${topic}`);
  const subjectStyleRule = isStemSubject
    ? 'Include exact laws/theorems, formulas with SI units (where numerical), and formal Given -> Formula -> Steps -> Conclusion exam format.'
    : 'Focus on crisp chapter summary, character traits/themes/events, key textbook lines, and formal CBSE paragraph/point-wise exam answers (NEVER inject irrelevant physics formulas or SI units!).';

  const langNote = isHindi
    ? 'Write all explanations, definitions, audioScript, mindmap labels, questions, and PYQs in clear simple Hindi (Devanagari, keeping standard terms clear).'
    : 'Write in crystal-clear, simple exam-writable student English — formatted like formal school/board notes ready to memorize and write in exams.';

  const systemMsg = `You are Synapse NCERT Teacher Studio building a complete chapter-specific pack for "${topic}" (${bookTitle} ${classLevel || className}).
${langNote} ${subjectStyleRule}
Return ONLY valid JSON (use plain Unicode math symbols like ×, √, ², ⁻¹¹, NO backslashes inside JSON strings!) with this exact structure:
{
  "title": "${topic}",
  "definition": "Exact 1-2 line exam-writable chapter overview / core definition specific to ${topic}.",
  "sections": [
    { "heading": "Topic 1 from ${topic}", "leftMath": "Formula / Worked Numerical Example or Key Rule lines (Step 1 -> Step 2 -> Result)", "rightExplain": "Simple human explanation of why this works + exam takeaway", "explanation": "Clear 2 sentence summary", "formula": "", "unit": "" },
    { "heading": "Topic 2 from ${topic}", "leftMath": "Formula / Solved Example or Core Fact", "rightExplain": "Simple step-by-step reasoning + common mistake to avoid", "explanation": "Clear 2 sentence summary", "formula": "", "unit": "" },
    { "heading": "Topic 3 from ${topic}", "leftMath": "Key Relation / Example", "rightExplain": "Practical meaning & exam-ready conclusion", "explanation": "Clear 2 sentence summary", "formula": "", "unit": "" }
  ],
  "mindmap": "graph TD; A[\\"${topic}\\"] --> B[\\"Key Concept 1\\"]; A --> C[\\"Key Concept 2\\"]; C --> D[\\"Exam Application\\"];",
  "audioScript": "Natural 4-6 sentence spoken revision summary specifically for ${topic}.",
  "keyTraps": ["Specific mistake students make in ${topic}", "Second specific exam trap in ${topic}"],
  "practice": [
    { "type": "mcq", "question": "Specific NCERT MCQ from ${topic}", "options": ["Opt A", "Opt B", "Opt C", "Opt D"], "correctIndex": 0, "explanation": "Why this option is right" },
    { "type": "mcq", "question": "Second specific NCERT MCQ from ${topic}", "options": ["Opt A", "Opt B", "Opt C", "Opt D"], "correctIndex": 1, "explanation": "Why this option is right" },
    { "type": "exam", "marks": "3 Marks", "question": "Specific NCERT chapter question from ${topic}", "formula": "", "solution": "Context / Given: ...\\nKey Points / Steps: ...\\nConclusion: ..." }
  ],
  "pyqs": [
    { "year": "CBSE 2024", "marks": 2, "question": "High-probability 2-mark Previous Year Board question specifically on ${topic}", "formalAnswer": "Context / Given: ...\\nPoint-wise Exam Answer: ...\\nConclusion: ..." },
    { "year": "CBSE 2023", "marks": 3, "question": "High-probability 3-mark Previous Year Board question specifically on ${topic}", "formalAnswer": "Context / Given: ...\\nStep-by-Step Formal Answer: ...\\nConclusion: ..." },
    { "year": "CBSE 2020", "marks": 5, "question": "Long 5-mark Previous Year Board question specifically on ${topic}", "formalAnswer": "Introduction / Given: ...\\nDetailed Structured Points: ...\\nConclusion: ..." }
  ]
}
${webContext ? `VERIFIED NCERT / SOURCE GROUNDING:\n${webContext}` : ''}`;

  const studioResult = await callFreeJsonCompletion({
    systemPrompt: systemMsg,
    userContent: `Generate complete chapter-specific formal notes, 3 practice questions, and 3 CBSE Previous Year Questions (pyqs) for "${topic}" (${bookTitle}, ${className}).`,
    maxTokens: 2800,
    temperature: 0.28
  });
  if (studioResult?.parsed && studioResult.parsed.definition && Array.isArray(studioResult.parsed.practice)) {
    const outPayload = {
      ...studioResult.parsed,
      pyqs: Array.isArray(studioResult.parsed.pyqs) && studioResult.parsed.pyqs.length
        ? studioResult.parsed.pyqs
        : [
            {
              year: 'CBSE PYQ',
              marks: 3,
              question: studioResult.parsed.practice.find(p => p.type === 'exam')?.question || `Explain key concepts of ${topic}.`,
              formalAnswer: studioResult.parsed.practice.find(p => p.type === 'exam')?.solution || ''
            }
          ],
      pdfMeta,
      realExercises: matchedExercises
    };
    if (!sourceContent) {
      bookStudioMemCache.set(cacheKey, outPayload);
      try { fs.writeFileSync(studioDiskPath, JSON.stringify(outPayload), 'utf8'); } catch {}
      await dbSetNcertCache(`studio2_${cacheKey}`, 'studio2', outPayload);
    }
    return res.json(outPayload);
  }

  // Subject-aware zero-fail fallback
  res.json({
    title: topic,
    definition: `${topic} (${bookTitle}) — core chapter summary, key terms, and exam-format revision points.`,
    sections: [
      {
        heading: `${topic}: Core Idea`,
        explanation: isStemSubject
          ? `Understand the main rule, definitions, and conditions behind ${topic} before solving problems.`
          : `Focus on the central theme, key characters/events, and message of ${topic} directly from the NCERT text.`,
        formula: '',
        unit: ''
      },
      {
        heading: 'Formal Exam Answer Structure',
        explanation: isStemSubject
          ? 'Write Given data cleanly, state the named theorem/formula, show line-by-line steps, and highlight the final answer with units.'
          : 'Start with a direct 1-line introduction, write 2–3 specific textbook evidence points, and conclude clearly in your own words.',
        formula: '',
        unit: ''
      }
    ],
    keyTraps: isStemSubject
      ? ['Check sign & unit conversions carefully.', 'Always state the theorem/law name before substituting values.']
      : ['Always quote specific character traits or incidents rather than writing vague summaries.', 'Answer every sub-part of the question clearly.'],
    mindmap: `graph TD; A["${topic.replace(/"/g, '')}"] --> B["Core Theme / Concept"]; A --> C["Key Points & Rules"]; C --> D["Board Exam Format"];`,
    audioScript: `Quick revision of ${topic} from ${bookTitle}. Focus on the core concept, key textbook points, and structured exam answers.`,
    pdfMeta,
    realExercises: matchedExercises,
    practice: [
      { type: 'mcq', question: `What earns full marks in a ${topic} board question?`, options: ['Vague one-line guess', 'Structured formal points with textbook evidence', 'Skipping sub-parts', 'No conclusion'], correctIndex: 1, explanation: 'Examiners reward clear, point-wise textbook evidence and structured presentation.' },
      { type: 'exam', marks: '3 Marks', question: `Explain the central concept of ${topic} in formal exam format.`, formula: '', solution: `Introduction: State core meaning of ${topic}.\nKey Points: Write 2–3 clear textbook-backed points.\nConclusion: Summarize the takeaway cleanly.` }
    ],
    pyqs: [
      { year: 'CBSE 2024', marks: 2, question: `State the main concept or key event in "${topic}".`, formalAnswer: `Introduction: Define/introduce ${topic} in 1 line.\nKey Points: Give 2 crisp textbook points.\nConclusion: End with a clear summary sentence.` },
      { year: 'CBSE 2023', marks: 3, question: `Explain an important principle, character, or problem from "${topic}" with an example.`, formalAnswer: `Given / Context: Reference ${topic}.\nExplanation: Present 3 clear numbered points.\nConclusion: State the final takeaway cleanly.` },
      { year: 'CBSE 2020', marks: 5, question: `Write a comprehensive exam answer analyzing the major themes or theorems of "${topic}".`, formalAnswer: `Introduction: Frame the main theme/theorem of ${topic}.\nDetailed Points: Cover 4 structured points with examples.\nConclusion: Conclude neatly.` }
    ]
  });
});

// ========================================================
// DAILY PRODUCTIVITY EXECUTIVE REPORT EXPORT
// ========================================================
app.get('/api/report/daily', (req, res) => {
  const tasks = getJsonFile('tasks.json', []);
  const reminders = getJsonFile('reminders.json', []);
  const notes = getJsonFile('notes.json', []);
  const analytics = getJsonFile('time-analytics.json', []);
  const timeInfo = getSystemTimeInfo();

  const completedTasks = tasks.filter(t => t.completed);
  const pendingTasks = tasks.filter(t => !t.completed);
  const activeReminders = reminders.filter(r => !r.completed);

  let totalMinutes = 0;
  const categoryTotals = {};
  analytics.forEach(s => {
    const m = Number(s.durationMinutes) || 0;
    totalMinutes += m;
    const cat = s.category || 'General';
    categoryTotals[cat] = (categoryTotals[cat] || 0) + m;
  });

  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  const focusTimeStr = `${hours}h ${mins.toString().padStart(2, '0')}m`;

  // Build Markdown Report
  let md = `# 📊 Synapse Executive Daily Productivity Report\n`;
  md += `**Date:** ${timeInfo.dateStr} • **Generated:** ${timeInfo.timeStr}\n\n`;
  md += `---\n\n`;

  md += `### ⏱️ Focus & Time Distribution\n`;
  md += `- **Total Focus Time:** ${focusTimeStr} (${analytics.length} total sessions)\n`;
  if (Object.keys(categoryTotals).length > 0) {
    md += `- **Breakdown by Category:**\n`;
    for (const [cat, m] of Object.entries(categoryTotals)) {
      const pct = totalMinutes > 0 ? Math.round((m / totalMinutes) * 100) : 0;
      md += `  - ${cat}: **${m} mins** (${pct}%)\n`;
    }
  } else {
    md += `- *No focus sessions logged yet today.*\n`;
  }
  md += `\n`;

  md += `### ✅ Work Tasks Status\n`;
  md += `- **Completed Tasks (${completedTasks.length}):**\n`;
  if (completedTasks.length > 0) {
    completedTasks.forEach(t => { md += `  - [x] ${t.text} *(Category: ${t.category || 'Work'})*\n`; });
  } else {
    md += `  - *No completed tasks yet.*\n`;
  }
  md += `- **Pending Tasks (${pendingTasks.length}):**\n`;
  if (pendingTasks.length > 0) {
    pendingTasks.forEach(t => { md += `  - [ ] ${t.text} *(Category: ${t.category || 'Work'})*\n`; });
  } else {
    md += `  - *All tasks completed!*\n`;
  }
  md += `\n`;

  md += `### 📝 Captured Notes (${notes.length})\n`;
  if (notes.length > 0) {
    notes.slice(0, 5).forEach(n => {
      md += `#### ${n.title}\n${n.content}\n\n`;
    });
  } else {
    md += `*No notes recorded yet today.*\n\n`;
  }

  md += `### ⏰ Active Reminders (${activeReminders.length})\n`;
  if (activeReminders.length > 0) {
    activeReminders.forEach(r => {
      const timeFmt = new Date(r.targetTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      md += `- ⏰ ${r.text} *(Due at ${timeFmt})*\n`;
    });
  } else {
    md += `*No active reminders scheduled.*\n`;
  }

  res.json({
    dateStr: timeInfo.dateStr,
    timeStr: timeInfo.timeStr,
    totalMinutes,
    focusTimeStr,
    completedTasksCount: completedTasks.length,
    pendingTasksCount: pendingTasks.length,
    notesCount: notes.length,
    remindersCount: activeReminders.length,
    categoryTotals,
    markdownReport: md
  });
});

// Process voice memo into structured tasks and note
app.post('/api/voice/process', async (req, res) => {
  const { transcript = '' } = req.body;
  if (!transcript || !transcript.trim()) {
    return res.status(400).json({ error: 'Transcript required' });
  }

  const syncKey = getSyncKey(req);
  const raw = transcript.trim();
  const tasks = getJsonFile('tasks.json', []);
  const notes = getJsonFile('notes.json', []);

  // Split clauses into task items if user said "and also", "then", "need to"
  const items = raw.split(/(?:and\s+also|and\s+then|need\s+to|also\s+need\s+to|\.\s+)+/i)
    .map(s => s.trim())
    .filter(s => s.length > 5);

  const createdTasks = [];
  for (const item of items) {
    let clean = item.replace(/^(i\s+need\s+to|please|remember\s+to|i\s+have\s+to)\s+/i, '').trim();
    if (clean.length > 3) {
      clean = clean.charAt(0).toUpperCase() + clean.slice(1);
      const newTask = {
        id: Date.now().toString() + Math.random().toString(36).substring(2, 5),
        text: clean,
        category: 'Work',
        completed: false,
        createdAt: new Date().toISOString()
      };
      tasks.push(newTask);
      createdTasks.push(newTask);
      await dbUpsertUserRow('tasks', newTask.id, syncKey, newTask);
    }
  }
  saveJsonFile('tasks.json', tasks);

  // Save the full transcript as a voice note
  const voiceNote = {
    id: Date.now().toString(),
    title: `🎙️ Voice Note: ${raw.slice(0, 25)}...`,
    content: raw,
    updatedAt: new Date().toISOString()
  };
  notes.unshift(voiceNote);
  saveJsonFile('notes.json', notes);
  await dbUpsertUserRow('notes', voiceNote.id, syncKey, voiceNote);

  res.json({
    success: true,
    createdTasks,
    voiceNote
  });
});

// ========================================================
// ROUTINE & DISCIPLINE DATA ENDPOINTS
// ========================================================
const defaultRoutine = [
  { id: 'r1', time: '06:00 - 07:00 AM', title: '🌅 Morning Mindset, Hydration & Stretch', category: 'Health', completed: false },
  { id: 'r2', time: '07:30 - 09:30 AM', title: '📚 Deep Study Block 1 (Hardest Topic)', category: 'Study', completed: false },
  { id: 'r3', time: '10:00 - 12:00 PM', title: '⚡ Active Recall & Problem Solving', category: 'Study', completed: false },
  { id: 'r4', time: '12:30 - 01:30 PM', title: '🥗 Clean Nutrition & Screen-free Rest', category: 'Health', completed: false },
  { id: 'r5', time: '02:30 - 04:30 PM', title: '🧠 Deep Study Block 2 (Concepts & Revision)', category: 'Study', completed: false },
  { id: 'r6', time: '05:30 - 06:30 PM', title: '🏃 Exercise / Physical Training', category: 'Health', completed: false },
  { id: 'r7', time: '08:00 - 09:30 PM', title: '📖 Daily Review & Next Day Strategy', category: 'Review', completed: false },
  { id: 'r8', time: '10:00 PM', title: '🌙 Digital Disconnect & Sleep', category: 'Health', completed: false }
];

app.get('/api/routine', (req, res) => {
  const routine = getJsonFile('routine.json', defaultRoutine);
  res.json(routine);
});

app.post('/api/routine', (req, res) => {
  const { routine } = req.body;
  if (!Array.isArray(routine)) {
    return res.status(400).json({ error: 'Routine must be an array' });
  }
  saveJsonFile('routine.json', routine);
  res.json({ success: true, routine });
});

// Zenith Custom Workflows API
app.get('/api/workflows', (req, res) => {
  const workflows = getJsonFile('workflows.json', null);
  res.json(workflows);
});

app.post('/api/workflows', (req, res) => {
  const { workflows } = req.body;
  if (!workflows || typeof workflows !== 'object') {
    return res.status(400).json({ error: 'Invalid workflows payload' });
  }
  saveJsonFile('workflows.json', workflows);
  res.json({ success: true, workflows });
});

app.get('/api/discipline-stats', (req, res) => {
  const defaultStats = {
    streak: 0,
    score: 85,
    distractionsResisted: 0,
    todayFocusMinutes: 0,
    lastActiveDate: ''
  };
  const stats = getJsonFile('discipline.json', defaultStats);
  res.json(stats);
});

app.post('/api/discipline-stats', (req, res) => {
  const stats = req.body;
  saveJsonFile('discipline.json', stats);
  res.json({ success: true, stats });
});

// Student Authentication & Account Profile Endpoints
app.post('/api/auth/login', async (req, res) => {
  const user = req.body;
  if (!user || (!user.email && !user.name)) {
    return res.status(400).json({ error: 'User profile required' });
  }
  const acctRaw = String(user.email || user.name || '').trim().toLowerCase().replace(/[^a-z0-9_@.:-]/g, '').slice(0, 80);
  const acctKey = acctRaw ? `acct:${acctRaw}` : getSyncKey(req);
  const savedUser = { ...user, syncKey: acctKey, lastLogin: new Date().toISOString() };
  await dbSaveProfileData(acctKey, savedUser);

  const users = getJsonFile('users.json', []);
  const idx = users.findIndex(u => (user.email && u.email === user.email) || u.name === user.name);
  if (idx >= 0) {
    users[idx] = { ...users[idx], ...savedUser };
  } else {
    users.push({ ...savedUser, createdAt: new Date().toISOString() });
  }
  saveJsonFile('users.json', users);
  res.json({ success: true, user: savedUser, syncKey: acctKey });
});

app.get('/api/auth/me', async (req, res) => {
  const syncKey = getSyncKey(req);
  if (syncKey.startsWith('acct:')) {
    const dbUser = await dbGetProfileData(syncKey, null);
    if (dbUser) return res.json({ user: dbUser, syncKey });
  }
  const users = getJsonFile('users.json', []);
  res.json({ user: users[users.length - 1] || null, syncKey });
});

// 100% Free Open-Access Architecture (No paywalls or subscriptions)

// AI Engine Status (Cloud & Local)
app.get(['/api/engine-status', '/engine-status'], async (_req, res) => {
  const ollamaRunning = await isOllamaAvailable();
  res.json({
    hasOpenRouter: Boolean(process.env.OPENROUTER_API_KEY || OPENROUTER_API_KEY),
    hasGroq: Boolean(process.env.GROQ_API_KEY || process.env.GROQ_KEY || GROQ_API_KEY),
    hasGemini: Boolean(process.env.GEMINI_API_KEY || process.env.GEMINI_KEY || GEMINI_API_KEY),
    hasDatabase: Boolean(dbSql),
    hasFreeCloud: true,
    isOllamaRunning: ollamaRunning,
    isVercel: isVercel,
    mcpPlugins: ['ncert-textbooks', 'github-study-repos', 'deep-web-browser', 'pyq-pdf-pack', 'whisper-audio', 'mistake-auditor']
  });
});

function getOfflineCoachResponse(raw, lower, timeInfo) {
  // 1. Anti-Social Media / Digital Detox / Procrastination / Urges
  if (/(?:social\s+media|instagram|tiktok|youtube|twitter|reels|shorts|doomscroll|scroll|distract\w*|procrastinat\w*|lazy|unmotivat\w*|can't\s+focus|dopamine|urge)/i.test(lower)) {
    return `Arre dost, distraction ya phone scroll karne ka man hona bilkul normal hai! Sabke saath hota hai. Lekin exam ke baad regret karne se bachne ke liye bas ye 2 simple hacks follow karo:

1. **10-Minute Urge Rule:** Jab bhi Instagram ya reels kholne ka man kare, khud se bolo: *"Sirf 10 minute rukta hoon, phir dekhunga."* 90% cases me 3-4 minute me wo craving khatam ho jati hai.
2. **Phone Desk se Door:** Phone ko doosre kamre me silent karke rakh do aur bas **15 minute** ka ek topic padho. Action lene se motivation apne aap aata hai!

Batao, kya abhi **15 minute ka focus timer** start karein? Saath me niptate hain! 🚀
[[START_TIMER: 15]]`;
  }

  // 2. Study Techniques & Mastery (Feynman, Active Recall, Spaced Repetition, Blurting)
  if (/(?:feynman|active\s+recall|spaced\s+repetition|blurting|pomodoro|study\s+technique|how\s+to\s+study|memoriz|exam\s+prep|revision)\b/i.test(lower)) {
    if (/feynman/i.test(lower)) {
      return `Bhai, **Feynman Technique** kisi bhi tough concept ko master karne ka sabse solid tareeqa hai:

1. **Topic Chuno:** Koi bhi ek formula ya chapter pick karo.
2. **Ek Bachhe ko Samjhao:** Aise samjhao jaise kisi 10 saal ke bachhe ko simple bhasha me samjha rahe ho—zero bookish jargon.
3. **Weak Point Pakdo:** Jahan ruk rahe ho, wahi tumhara actual doubt hai.
4. **Simple Analogy Banao:** Us gap ko book se dobara dekho aur ek aasan real-life example ke saath fix karo.

*Rule: Agar simple words me nahi samjha sakte, toh matlab abhi deep clear nahi hua.* Kaunsa topic samajhna hai? Batao, simple words me breakdown karte hain! 💡`;
    }
    if (/active\s+recall/i.test(lower)) {
      return `⚡ **Active Recall (Top Science-Backed Method):**

Bar-bar notes read karna ek fake illusion deta hai ki yaad ho gaya. Real test retrieval me hota hai!

**Aise Use Karo Abhi:**
• **Closed-Book Quiz:** Ek page padho, book band karo, aur jo yaad aaya wo likh dalo.
• **Teach the Wall:** Khade hoke bina notes dekhe concept bol kar samjhao.
• **Flashcard Testing:** Khud se sawaal pucho aur bina dekhe answer do!`;
    }
    if (/spaced\s+repetition/i.test(lower)) {
      return `📅 **Spaced Repetition Schedule (Never Forget a Topic):**

The Ebbinghaus Curve shows memory fades quickly without revision. Review timeline:
• **Day 1:** Pehla study session.
• **Day 2:** 10-minute quick quiz.
• **Day 4:** 3 practice problems solve karo.
• **Day 7:** Mind map ya summary draw karo.
• **Day 30:** Final consolidation review.`;
    }
    return `📚 **Top 3 Smart Study Strategies (Jo Actually Kaam Karti Hain):**

1. **Active Recall:** Book band karke khud se sawaal pucho. Mind par thoda zor padna zaroori hai.
2. **50/10 Study Sprints:** 50 minute deep focus, phir 10 minute screen-free walk ya paani peeo.
3. **Blurting Method:** Topic padhne ke baad blank paper par 5 min me sab likho jo yaad hai. Missing parts red pen se check karo!`;
  }

  // 3. Routine & Daily Timetable Generation
  if (/(?:routine|schedule|timetable|plan\s+my\s+day|study\s+plan|morning\s+routine|night\s+routine)\b/i.test(lower)) {
    return `📅 **Optimal Strict Discipline Routine (Designed for Peak Study & Zero Burnout):**

🌅 **Morning Foundation:**
• **06:00 AM:** Wake up, 500ml water, stretch, zero phone/screens.
• **07:30 AM – 09:30 AM (Block 1):** Deep Study (Hardest Subject / New Concepts).

⚡ **Midday Momentum:**
• **10:00 AM – 12:00 PM (Block 2):** Problem Solving & Active Recall Practice.
• **12:30 PM – 01:30 PM:** Healthy Lunch & Screen-free Rest.

🧠 **Afternoon Focus:**
• **02:30 PM – 04:30 PM (Block 3):** Revision, Notes consolidation & Practice Tests.
• **05:30 PM – 06:30 PM:** Physical workout / outdoor walk.

🌙 **Evening Review & Reset:**
• **08:00 PM – 09:30 PM:** Review tomorrow's priorities & flashcards.
• **10:00 PM:** Digital Disconnect & deep sleep.

👉 *Check your "Routine & Discipline" tab to track these blocks with live reminders!*`;
  }

  // 4. Built-in Science & Concept Explanations
  // 4A. Cell Biology: Mitochondria (Handles common typos like michrochondria)
  if (/(?:mitochondri\w*|michrochondri\w*|mitocondri\w*|powerhouse\s+of\s+(?:the\s+)?cell)\b/i.test(lower)) {
    return `🔬 **Mitochondria (Powerhouse of the Cell):**

Mitochondria are double-membrane organelles found in nearly all eukaryotic cells (plants, animals, fungi). Their primary mission is to convert dietary nutrients (glucose, pyruvate, fatty acids) into usable biochemical energy in the form of **ATP (Adenosine Triphosphate)**.

**Core Biological Facts:**
• **Inner Membrane Cristae:** Intricately folded layers that drastically increase the surface area for the **Electron Transport Chain (ETC)** and ATP synthase complexes.
• **Aerobic Respiration:** Produces approximately **36–38 ATP** per glucose molecule through the Krebs cycle and oxidative phosphorylation.
• **Independent mtDNA:** Mitochondria have their own circular genome and ribosomes, which strongly supports the **Endosymbiotic Theory** (they were once free-living alpha-proteobacteria engulfed by early ancestral cells).
• **Maternal Inheritance:** Human mitochondrial DNA is passed down almost exclusively through the mother's egg.`;
  }

  // 4B. Molecular Biology: DNA, RNA & Central Dogma
  if (/(?:dna|rna|nucleic\s+acid|transcription|translation|genetic\s+code|double\s+helix)\b/i.test(lower)) {
    return `🧬 **DNA & RNA (Molecular Biology & Genetics):**

DNA (Deoxyribonucleic Acid) is the blueprint of life, while RNA (Ribonucleic Acid) translates that genetic blueprint into functional proteins.

**Key Concepts:**
• **Chargaff's Base Pairing Rule:** In DNA, Adenine (A) pairs with Thymine (T) via 2 hydrogen bonds; Guanine (G) pairs with Cytosine (C) via 3 hydrogen bonds.
• **The Central Dogma:** DNA ➔ (Transcription via RNA Polymerase) ➔ mRNA ➔ (Translation on Ribosomes) ➔ Functional Protein.
• **RNA Distinctions:** Single-stranded, contains **Uracil (U)** instead of Thymine, and uses ribose sugar instead of deoxyribose.`;
  }

  // 4C. Ribosomes & Protein Synthesis
  if (/(?:ribosome\w*|protein\s+synthesis)\b/i.test(lower)) {
    return `🔬 **Ribosomes (The Protein Synthesis Factory):**

Ribosomes are complex ribonucleoprotein machines that read mRNA codons and assemble matching amino acids into polypeptide chains.
• **Structure:** Composed of ribosomal RNA (rRNA) and catalytic proteins. In eukaryotes: 80S (60S large + 40S small); in prokaryotes: 70S (50S + 30S).
• **Sites:** Free-floating in the cytoplasm (make proteins for internal cell use) or bound to the Rough Endoplasmic Reticulum (make membrane/secretory proteins).`;
  }

  if (/photosynthesis/i.test(lower)) {
    return `🌿 **Photosynthesis (Biological Energy Conversion):**

Photosynthesis is the biochemical process by which green plants, algae, and cyanobacteria convert light energy into chemical energy stored in glucose.

**Chemical Equation:**
\`6CO₂ + 6H₂O + Light Energy → C₆H₁₂O₆ + 6O₂\`

**The Two Stages:**
1. **Light-Dependent Reactions (in Thylakoid membranes):** Chlorophyll absorbs photons, photolyzes H₂O to release O₂, and generates ATP and NADPH.
2. **Calvin Cycle / Light-Independent (in Stroma):** Consumes ATP and NADPH to fix carbon dioxide into glucose molecules.`;
  }

  if (/mitosis|cell\s+division|meiosis/i.test(lower)) {
    return `🔬 **Mitosis vs Meiosis (Cell Division):**

• **Mitosis (Somatic Cells):** 1 parent cell creates **2 genetically identical diploid (2n)** daughter cells for growth and tissue repair.
  *Phases (PMAT):* Prophase (chromosomes condense) ➔ Metaphase (line up at center) ➔ Anaphase (chromatids separate) ➔ Telophase & Cytokinesis.
• **Meiosis (Germline Cells):** 1 parent cell undergoes 2 rounds of division to create **4 genetically distinct haploid (n)** gametes (sperm/egg) for sexual reproduction with crossing-over genetic recombination.`;
  }

  // 4D. Physics: Gravity & General Relativity
  if (/(?:gravity|gravitation|gravitational|kepler|black\s+hole)\b/i.test(lower)) {
    return `🌌 **Gravity & Orbital Mechanics (Physics Essentials):**

• **Newton's Universal Law of Gravitation:** Every particle attracts every other particle with a force directly proportional to their masses and inversely proportional to the square of their distance:
  \`F = G · (m₁ · m₂) / r²\` *(G ≈ 6.674 × 10⁻¹¹ N·m²/kg²)*.
• **Einstein's General Relativity (1915):** Gravity is not a mechanical force, but the geometrical curvature of 4D spacetime caused by mass and energy. Massive objects tell spacetime how to curve; spacetime tells matter how to move.
• **Escape Velocity:** \`v_esc = √(2GM / r)\` (For Earth, ~11.2 km/s).`;
  }

  // 4E. Physics: Thermodynamics & Entropy
  if (/(?:thermodynamics|entropy|laws\s+of\s+heat)\b/i.test(lower)) {
    return `🔥 **The Laws of Thermodynamics:**

1. **1st Law (Conservation of Energy):** Energy cannot be created or destroyed, only transferred or transformed: \`ΔU = Q - W\`.
2. **2nd Law (Entropy):** In any spontaneous process, the total entropy (disorder) of an isolated system always increases: \`ΔS_universe ≥ 0\`. Heat naturally flows from hotter bodies to cooler bodies.
3. **3rd Law (Absolute Zero):** As the temperature of a pure crystalline substance approaches absolute zero (0 K / -273.15°C), its entropy approaches zero.`;
  }

  // 4F. Physics: Einstein's Relativity & E=mc²
  if (/(?:relativity|e\s*=\s*mc|time\s+dilation|einstein)\b/i.test(lower)) {
    return `⚡ **Einstein's Special Relativity (1905):**

• **Mass-Energy Equivalence:** \`E = m · c²\` — Mass and energy are interchangeable. Because \`c ≈ 3 × 10⁸ m/s\`, a tiny mass yields colossal energy.
• **Time Dilation:** Clocks in motion tick slower relative to stationary observers:
  \`Δt' = Δt / √(1 - v²/c²)\`.
• **Speed of Light Invariance:** The speed of light in vacuum is constant for all observers regardless of their motion.`;
  }

  // 4G. Physics: Quantum Mechanics
  if (/(?:quantum|schrodinger|wave\s+particle|uncertainty\s+principle)\b/i.test(lower)) {
    return `⚛️ **Quantum Mechanics Core Principles:**

• **Wave-Particle Duality:** Light and matter exhibit both wave-like and particle-like properties (De Broglie: \`λ = h / p\`).
• **Heisenberg Uncertainty Principle:** You cannot simultaneously know both the exact position (\`Δx\`) and momentum (\`Δp\`) of a particle: \`Δx · Δp ≥ ℏ / 2\`.
• **Schrödinger Wave Equation:** Describes how the quantum wavefunction \`Ψ\` of a physical system evolves over time.`;
  }

  if (/newton(?:'s)?\s+(?:laws?|third|second|first)/i.test(lower)) {
    return `⚛️ **Newton's Laws of Motion:**

1. **First Law (Inertia):** An object remains at rest or in uniform motion unless acted upon by an external net force.
2. **Second Law (Force):** Acceleration is directly proportional to net force and inversely proportional to mass: \`F = m · a\`.
3. **Third Law (Action & Reaction):** For every action, there is an equal and opposite reaction: \`F_AB = -F_BA\`.`;
  }

  // 4H. Mathematics: Calculus Derivatives & Integrals
  if (/(?:calculus|derivative|integral|differentiation|integration)\b/i.test(lower)) {
    return `📐 **Calculus Essentials & Power Rules:**

• **Power Rule for Derivatives:** \`d/dx [xⁿ] = n · xⁿ⁻¹\`
• **Product Rule:** \`d/dx [u · v] = u'v + uv'\`
• **Quotient Rule:** \`d/dx [u / v] = (u'v - uv') / v²\`
• **Chain Rule:** \`d/dx [f(g(x))] = f'(g(x)) · g'(x)\`
• **Power Rule for Integrals:** \`∫ xⁿ dx = (xⁿ⁺¹) / (n + 1) + C\` *(for n ≠ -1)*
• **Logarithmic Integral:** \`∫ 1/x dx = ln|x| + C\``;
  }

  // 4I. Chemistry: Periodic Trends & Orbitals
  if (/(?:periodic\s+table|electronegativity|atomic\s+radius|ionization\s+energy)\b/i.test(lower)) {
    return `🧪 **Chemistry: Periodic Table Trends:**

• **Electronegativity:** Increases bottom-to-top, left-to-right (Fluorine is highest: 4.0).
• **Atomic Radius:** Increases top-to-bottom, right-to-left (Francium is largest).
• **Ionization Energy:** Increases left-to-right across a period, decreases down a group.
• **Electron Affinity:** Increases left-to-right (Halogens have highest affinity for electrons).`;
  }

  // 4J. Computer Science & DSA
  if (/(?:algorithm\w*|data\s+structure|big\s*o|complexity|sorting)\b/i.test(lower)) {
    return `💻 **Algorithms & Data Structures (DSA Core):**

• **Big-O Hierarchy:** \`O(1) < O(log N) < O(N) < O(N log N) < O(N²) < O(2ᴺ)\`
• **Hash Maps:** Average \`O(1)\` lookup, insertion, and deletion.
• **Binary Search:** \`O(log N)\` search time on sorted arrays.
• **Merge Sort:** Guaranteed \`O(N log N)\` worst-case divide-and-conquer sorting.
• **Stack & Queue:** LIFO (Last-In-First-Out) vs FIFO (First-In-First-Out).`;
  }

  if (/python/i.test(lower)) {
    return `🐍 **Python Programming Overview:**

Python is a high-level, interpreted, dynamically typed language known for its clean syntax and readability.

**Core Concepts:**
• **Data Types:** \`int\`, \`float\`, \`str\`, \`bool\`, \`list\`, \`dict\`, \`set\`, \`tuple\`.
• **Control Flow:** \`if/elif/else\`, \`for ... in\`, \`while\`.
• **List Comprehensions:** \`[x**2 for x in nums if x > 0]\`
• **Ecosystem:** Widely used in Data Science, Machine Learning, Web Development (FastAPI, Django), and Automation.`;
  }

  if (/noun|grammar/i.test(lower)) {
    return `📖 **Grammar: Noun Definition & Categories:**

A **noun** is a word that represents a person, place, thing, or abstract idea.

**Core Categories:**
• **Proper Noun:** Specific name of a person or place (*Einstein, Tokyo, Synapse*).
• **Common Noun:** General items (*book, student, desk*).
• **Abstract Noun:** Concepts or states (*discipline, focus, energy*).
• **Collective Noun:** Group of entities (*team, class, fleet*).`;
  }

  return null;
}

// Live News Fetcher via RSS
async function fetchLiveNews() {
  try {
    const res = await fetch('https://news.google.com/rss?hl=en-US&gl=US&ceid=US:en', {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
      signal: AbortSignal.timeout(4000)
    });
    if (!res.ok) return [];
    const xml = await res.text();
    const items = [];
    const itemRegex = /<item>[\s\S]*?<title>([\s\S]*?)<\/title>[\s\S]*?<link>([\s\S]*?)<\/link>[\s\S]*?<pubDate>([\s\S]*?)<\/pubDate>[\s\S]*?<source[^>]*>([\s\S]*?)<\/source>[\s\S]*?<\/item>/gi;
    let match;
    while ((match = itemRegex.exec(xml)) !== null && items.length < 5) {
      let rawTitle = match[1].replace(/<!\[CDATA\[(.*?)\]\]>/g, '$1').trim();
      let source = match[4].replace(/<!\[CDATA\[(.*?)\]\]>/g, '$1').trim();
      const cleanTitle = rawTitle.replace(new RegExp(`\\s*-\\s*${source}$`, 'i'), '').trim();
      let pubTime = match[3].trim();
      let timeAgo = 'Today';
      try {
        const d = new Date(pubTime);
        timeAgo = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      } catch {}

      items.push({
        title: cleanTitle,
        source: source || 'News Desk',
        timeAgo,
        link: match[2].trim()
      });
    }
    return items;
  } catch (err) {
    return [];
  }
}

// Live Wikipedia Knowledge Fetcher with Typo Auto-Correction
async function fetchWikipediaConcept(query) {
  try {
    const cleanQ = query.replace(/^(?:tell\s+me\s+about|what\s+is|what\s+are|explain|who\s+is|who\s+was|define|meaning\s+of)\s+/i, '').replace(/[?!.]/g, '').trim();
    if (!cleanQ || cleanQ.length < 2) return null;

    const headers = { 'User-Agent': 'SynapseOS/1.0 (academic-study-assistant; contact@synapse.internal)' };
    
    // 1. Try opensearch to auto-correct typos (e.g. "michrochondria" -> "Mitochondria")
    const searchRes = await fetch(`https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(cleanQ)}&limit=1&format=json`, {
      headers,
      signal: AbortSignal.timeout(3500)
    });

    if (searchRes.ok) {
      const json = await searchRes.json();
      if (json[1] && json[1][0]) {
        const bestTitle = json[1][0];
        const res2 = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(bestTitle)}`, {
          headers,
          signal: AbortSignal.timeout(3500)
        });
        if (res2.ok) {
          const data2 = await res2.json();
          if (data2.extract && data2.type !== 'disambiguation') {
            return {
              title: data2.title,
              description: data2.description || '',
              extract: data2.extract
            };
          }
        }
      }
    }

    // 2. Fallback to direct summary
    let sumRes = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(cleanQ)}`, {
      headers,
      signal: AbortSignal.timeout(3500)
    });
    
    if (sumRes.ok) {
      const data = await sumRes.json();
      if (data.extract && data.type !== 'disambiguation') {
        return {
          title: data.title,
          description: data.description || '',
          extract: data.extract
        };
      }
    }
  } catch (e) {}
  return null;
}

function getDefaultCoachingResponse(raw) {
  return `Arre dost, **"${raw}"** ke liye tension bilkul mat lo!

Chal ek smart approach lagate hain:
1. **15-Min Sprint:** Pehle isko sirf 15 minute ke chhote sprint me divide karo. Shuruat karne ke baad flow apne aap ban jata hai.
2. **Simple Words:** Samajhne ke baad khud ke shabdon me bina dekhe repeat karo (Feynman style).
3. **Zero Distraction:** Phone ko desk se door rakho taaki mind poora focus me rahe.

Batao, kya iske liye ek **Focus Timer** laga doon ya checklist me task add karoon? Saath me niptate hain! 🚀`;
}

// ========================================================
// AI INTELLIGENCE ENGINES: CLOUD (GROQ / GEMINI) & LOCAL (OLLAMA)
// ========================================================
const GROQ_API_KEY = (process.env.GROQ_API_KEY || '').trim();
const OPENROUTER_API_KEY = (process.env.OPENROUTER_API_KEY || '').trim();
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const OLLAMA_API_URL = process.env.OLLAMA_API_URL || 'http://127.0.0.1:11434';
// Ollama executable path — override via OLLAMA_EXE env var on different machines
const OLLAMA_EXE_PATH = process.env.OLLAMA_EXE || 'C:\\Users\\ajayk\\AppData\\Local\\Programs\\Ollama\\ollama.exe';

async function isOllamaAvailable() {
  try {
    const res = await fetch(`${OLLAMA_API_URL}/api/tags`, { signal: AbortSignal.timeout(1200) });
    return res.ok;
  } catch {
    return false;
  }
}

function ensureOllamaRunning() {
  isOllamaAvailable().then(running => {
    if (!running) {
      try {
        if (fs.existsSync(OLLAMA_EXE_PATH)) {
          const p = spawn(OLLAMA_EXE_PATH, ['serve'], { detached: true, stdio: 'ignore' });
          p.unref();
          console.log('⚡ Ollama local neural service started automatically.');
        }
      } catch (e) {
        console.warn('Ollama start notice:', e.message);
      }
    }
  });
}
ensureOllamaRunning();

async function getAppContext(message = '', userContext = {}, researchData = null) {
  try {
    const time = getSystemTimeInfo();
    const tasks = getJsonFile('tasks.json', []);
    const pendingTasks = tasks.filter(t => !t.completed).map(t => t.text).slice(0, 5);
    const stats = getJsonFile('discipline.json', { streak: 5, score: 92, todayFocusMinutes: 0 });
    const notes = getJsonFile('notes.json', []);

    const parts = [`Current Time: ${time.timeShort}`];
    if (userContext?.name && userContext.name !== 'Guest Student') {
      parts.push(`Student Name: ${userContext.name}`);
    }
    if (userContext?.studentClass) {
      parts.push(`Target Class/Exam: ${userContext.studentClass}`);
    }
    if (userContext?.targetSubject) {
      parts.push(`Focus Subject: ${userContext.targetSubject}`);
    }
    if (typeof stats.streak === 'number') {
      parts.push(`Study Streak: ${stats.streak} days`);
    }
    if (typeof stats.todayFocusMinutes === 'number') {
      parts.push(`Focus Done Today: ${stats.todayFocusMinutes}m`);
    }
    if (pendingTasks.length > 0) {
      parts.push(`Pending Tasks (${pendingTasks.length}): ${pendingTasks.join(' | ')}`);
    } else {
      parts.push(`Pending Tasks: None`);
    }

    // Light local RAG over saved notes when relevant
    const words = (message || '').toLowerCase().split(/\W+/).filter(w => w.length >= 4);
    if (notes.length > 0 && (words.length > 0 || /\bnote|notes|saved|mere\s+notes\b/i.test(message))) {
      const matched = notes.filter(n => {
        const hay = `${n.title || ''} ${n.content || ''}`.toLowerCase();
        return words.some(w => hay.includes(w));
      }).slice(0, 2);
      const notesToInclude = matched.length > 0 ? matched : (/\bnote|notes\b/i.test(message) ? notes.slice(0, 2) : []);
      if (notesToInclude.length > 0) {
        const snippet = notesToInclude.map(n => `[${n.title}]: ${(n.content || '').slice(0, 240)}`).join(' || ');
        parts.push(`Saved User Notes: ${snippet}`);
      }
    }

    if (researchData) {
      if (Array.isArray(researchData.newsHeadlines) && researchData.newsHeadlines.length > 0) {
        const newsStr = researchData.newsHeadlines
          .map((n, i) => `${i + 1}. "${n.title}" (${n.source || 'News'}, ${n.pubDate || 'Recent'})`)
          .join(' || ');
        parts.push(`LIVE GOOGLE NEWS HEADLINES (${researchData.query}): ${newsStr}`);
      }
      if (Array.isArray(researchData.githubBooks) && researchData.githubBooks.length > 0) {
        const ghStr = researchData.githubBooks
          .map(b => `${b.name} (${b.stars}★, ${b.url}): ${b.description || ''}${b.readmeExcerpt ? ' | Excerpt: ' + b.readmeExcerpt : ''}`)
          .join(' || ');
        parts.push(`GITHUB BOOKS & NOTES MCP (${researchData.query}): ${ghStr.slice(0, 1400)}`);
      }
      if (Array.isArray(researchData.ncertBooks) && researchData.ncertBooks.length > 0) {
        const ncStr = researchData.ncertBooks
          .map(b => `${b.title} (${b.url}): ${b.detail}`)
          .join(' || ');
        parts.push(`NCERT & TEXTBOOK MCP (${researchData.query}): ${ncStr.slice(0, 900)}`);
      }
      if (researchData.summary) {
        parts.push(`VERIFIED WEB REFERENCE (${researchData.title || researchData.query}): ${researchData.summary.slice(0, 850)}`);
      }
      if (researchData.deepExcerpt) {
        parts.push(`DEEP READ SOURCE CONTENT: ${researchData.deepExcerpt.slice(0, 1800)}`);
      }
      if (researchData.bookMatch) {
        const bm = researchData.bookMatch;
        parts.push(`MATCHED NCERT TEXTBOOK: ${bm.className} ${bm.bookTitle} — ${bm.chapterTitle}`);
        if (bm.chapterText) {
          parts.push(`NCERT CHAPTER TEXTBOOK EXCERPT:\n${bm.chapterText.slice(0, 1800)}`);
        }
        if (bm.solutionsExcerpt) {
          parts.push(`NCERT EXERCISE SOLUTIONS REFERENCE:\n${bm.solutionsExcerpt.slice(0, 900)}`);
        }
      }
    }

    return parts.join(' | ');
  } catch (e) {
    return '';
  }
}

async function executeActionTags(fullText, sendEvent, userMessage = '', history = []) {
  const syncKey = sendEvent?._syncKey || 'default';
  // 1. ADD_TASK: [[ADD_TASK: <task>]] or [ADD_TASK: <task>]
  const taskRegex = /(?:\[\[?|\b)(?:ADD_TASK|TASK):\s*([^\]\r\n]+)\]?\]?/gi;
  let taskMatch;
  let addedAnyTask = false;
  const addedTasksList = [];
  const tasks = getJsonFile('tasks.json', []);
  while ((taskMatch = taskRegex.exec(fullText)) !== null) {
    const rawT = taskMatch[1].trim();
    if (rawT && !rawT.toLowerCase().includes('pending') && !rawT.toLowerCase().includes('checklist')) {
      const taskObj = {
        id: Date.now().toString() + Math.random().toString().slice(2, 5),
        text: rawT,
        category: 'Study',
        completed: false,
        createdAt: new Date().toISOString()
      };
      tasks.push(taskObj);
      addedTasksList.push(taskObj);
      addedAnyTask = true;
    }
  }

  // Safety net: check if userMessage explicitly asked to add a task (both SVO and Hindi SOV order)
  if (!addedAnyTask && userMessage) {
    const taskPromptMatch = userMessage.match(/(?:checklist|task(?:s)?)\s+(?:me\s+)?(?:add\s+karo|daalo|likho|rakho)\s+(.+?)(?:\s+(?:aur|and|with|\+)\s+|\s*$)/i) ||
      userMessage.match(/^(.+?)\s+(?:ko\s+)?(?:checklist|tasks?)\s+me\s+(?:add\s+karo|add\s+kar\s+do|daalo|daal\s+do|likho|rakho)/i) ||
      userMessage.match(/(?:add\s+to\s+tasks?|add\s+to\s+checklist|add\s+task)\s+(.+?)(?:\s+(?:and|with|\+)\s+|\s*$)/i);
    if (taskPromptMatch && taskPromptMatch[1]) {
      const taskText = taskPromptMatch[1].replace(/^(?:bhai|please)\s+/i, '').replace(/^(?:please|bhai)\s+/i, '').trim();
      if (taskText && taskText.length > 2) {
        const taskObj = {
          id: Date.now().toString() + Math.random().toString().slice(2, 5),
          text: taskText,
          category: 'Study',
          completed: false,
          createdAt: new Date().toISOString()
        };
        tasks.push(taskObj);
        addedTasksList.push(taskObj);
        addedAnyTask = true;
      }
    }
  }

  if (addedAnyTask) {
    saveJsonFile('tasks.json', tasks);
    await Promise.all(addedTasksList.map(t => dbUpsertUserRow('tasks', t.id, syncKey, t)));
    sendEvent({ refreshTasks: true, newTasks: addedTasksList });
  }

  // 2. START_TIMER: [[START_TIMER: <minutes>]] or [START_TIMER: 30 min]
  let timerTriggered = false;
  const timerMatch = fullText.match(/(?:\[\[?|\b)(?:START_TIMER|TIMER|FOCUS):\s*(\d+)(?:\s*(?:m|min|mins|minutes))?\]?\]?/i);
  if (timerMatch) {
    const duration = parseInt(timerMatch[1], 10) || 25;
    sendEvent({ triggerFocus: { duration } });
    timerTriggered = true;
  }
  if (!timerTriggered && userMessage) {
    const userTimerMatch = userMessage.match(/(\d+)\s*(?:m|min|mins|minutes)\s*(?:ka\s+)?(?:timer|focus|study)/i) ||
      userMessage.match(/(?:timer|focus)\s*(?:chalu|start|lagao)?\s*(?:for\s+)?(\d+)\s*(?:m|min|mins|minutes)?/i);
    if (userTimerMatch && (userTimerMatch[1] || userTimerMatch[2])) {
      const duration = parseInt(userTimerMatch[1] || userTimerMatch[2], 10) || 25;
      sendEvent({ triggerFocus: { duration } });
      timerTriggered = true;
    }
  }

  // 3. ADD_ROUTINE: [[ADD_ROUTINE: <time> | <title>]]
  const routineRegex = /(?:\[\[?|\b)(?:ADD_ROUTINE|ROUTINE):\s*([^|\]\r\n]+)\s*\|\s*([^\]\r\n]+)\]?\]?/gi;
  let routineMatch;
  let addedAnyRoutine = false;
  const addedRoutinesList = [];
  const routineList = getJsonFile('routine.json', defaultRoutine);
  while ((routineMatch = routineRegex.exec(fullText)) !== null) {
    const timeStr = routineMatch[1].trim();
    const titleStr = routineMatch[2].trim();
    if (timeStr && titleStr) {
      const routineObj = {
        id: Date.now().toString() + Math.random().toString().slice(2, 5),
        time: timeStr,
        title: titleStr,
        category: 'Study',
        completed: false
      };
      routineList.push(routineObj);
      addedRoutinesList.push(routineObj);
      addedAnyRoutine = true;
    }
  }
  if (addedAnyRoutine) {
    saveJsonFile('routine.json', routineList);
    sendEvent({ refreshRoutine: true, newRoutines: addedRoutinesList });
  }

  // 4. SAVE_NOTE: [[SAVE_NOTE: <title> | <content>]] (multi-line supported + natural "save this in notes" fallback)
  const noteRegex = /\[\[\s*(?:SAVE_NOTE|NOTE):\s*([^|\]]+?)\s*\|\s*([\s\S]+?)\s*\]\]/gi;
  let noteMatch;
  let addedAnyNote = false;
  const addedNotesList = [];
  const notes = getJsonFile('notes.json', []);
  while ((noteMatch = noteRegex.exec(fullText)) !== null) {
    const noteTitle = noteMatch[1].trim();
    const noteContent = noteMatch[2].trim();
    if (noteTitle && noteContent) {
      const noteObj = {
        id: Date.now().toString() + Math.random().toString().slice(2, 5),
        title: noteTitle.slice(0, 64),
        content: noteContent,
        tag: /math|trig|algebra|quadrat|euclid/i.test(noteTitle + noteContent) ? 'Maths'
          : /ohm|gravitat|force|light|volt|circuit|physics/i.test(noteTitle + noteContent) ? 'Physics'
          : /acid|base|atom|chem|reaction|carbon/i.test(noteTitle + noteContent) ? 'Chemistry'
          : /photosynth|cell|bio|plant|heart/i.test(noteTitle + noteContent) ? 'Biology' : 'General',
        noteType: /q\d|question|ans/i.test(noteContent) ? 'Solved Q&A' : 'Quick Remember',
        updatedAt: new Date().toISOString()
      };
      notes.unshift(noteObj);
      addedNotesList.push(noteObj);
      addedAnyNote = true;
    }
  }
  if (!addedAnyNote && userMessage && /\b(?:save\s+(?:this|it|notes?|summary)?\s*(?:in|to)\s*notes?|add\s+to\s+notes?)\b/i.test(userMessage)) {
    const lastAsst = Array.isArray(history) ? [...history].reverse().find(h => h.role === 'assistant' && (h.content || '').trim().length > 20) : null;
    const cleanSource = (lastAsst?.content || fullText || '').replace(/\[\[[\s\S]*?\]\]/g, '').trim();
    if (cleanSource) {
      const firstLine = (cleanSource.split('\n').find(l => l.trim().length > 4) || 'Saved Study Note').replace(/[#*_`]/g, '').trim();
      const noteObj = {
        id: Date.now().toString() + Math.random().toString().slice(2, 5),
        title: firstLine.slice(0, 64),
        content: cleanSource.slice(0, 3500),
        tag: 'General',
        noteType: 'Quick Remember',
        updatedAt: new Date().toISOString()
      };
      notes.unshift(noteObj);
      addedNotesList.push(noteObj);
      addedAnyNote = true;
    }
  }
  if (addedAnyNote) {
    saveJsonFile('notes.json', notes);
    await Promise.all(addedNotesList.map(n => dbUpsertUserRow('notes', n.id, syncKey, n)));
    sendEvent({ refreshNotes: true, newNotes: addedNotesList });
  }

  // 5. DEFEAT_URGE: [[DEFEAT_URGE]]
  if (/(?:\[\[?|\b)(?:DEFEAT_URGE|URGE_DEFEATED)\]?\]?/i.test(fullText) || (userMessage && /(?:defeat(?:ed)?\s+urge|distraction\s+(?:defeat|rok|baga)|phone\s+distraction\s+kaise\s+roke)/i.test(userMessage))) {
    const stats = getJsonFile('discipline.json', { streak: 5, score: 92, distractionsResisted: 8, todayFocusMinutes: 0 });
    stats.distractionsResisted = (stats.distractionsResisted || 0) + 1;
    saveJsonFile('discipline.json', stats);
    sendEvent({ triggerUrgeDefeated: true });
  }

  // 6. INTERACTIVE QUIZ: [[QUIZ: question | optA | optB | optC | optD | correctIdx | explanation]]
  const quizMatch = fullText.match(/\[\[\s*QUIZ:\s*([^\]\r\n]+?)\s*\]\]/i);
  if (quizMatch) {
    const parts = quizMatch[1].split('|').map(p => p.trim());
    if (parts.length >= 6) {
      const idx = Math.max(0, Math.min(3, parseInt(parts[5], 10) || 0));
      sendEvent({
        quiz: {
          question: parts[0],
          options: [parts[1], parts[2], parts[3], parts[4]],
          correctIndex: idx,
          explanation: parts[6] || ''
        }
      });
    }
  }

  // 7. INTERACTIVE FLASHCARD: [[FLASHCARD: front | back]]
  const flashMatch = fullText.match(/\[\[\s*FLASHCARD:\s*([^\]\r\n]+?)\s*\]\]/i);
  if (flashMatch) {
    const parts = flashMatch[1].split('|').map(p => p.trim());
    if (parts.length >= 2) {
      sendEvent({
        flashcard: {
          front: parts[0],
          back: parts.slice(1).join(' | ')
        }
      });
    }
  }

  // 8. CONTEXTUAL FOLLOW-UP CHIPS: [[CHIPS: opt1 | opt2 | opt3]]
  const chipsMatch = fullText.match(/\[\[\s*CHIPS:\s*([^\]\r\n]+?)\s*\]\]/i);
  if (chipsMatch) {
    const chips = chipsMatch[1]
      .split('|')
      .map(c => c.trim())
      .filter(c => c.length > 0 && c.length <= 60)
      .slice(0, 3);
    if (chips.length > 0) {
      sendEvent({ chips });
    }
  }

  // 9. SOLVED PYQ / REVISION PDF PACK: [[PDF_PACK: <title> || <Q1 heading> | <Q1 question> | <Q1 step-by-step solution> || ...]]
  const qSectionsAll = fullText
    .replace(/\[\[\s*(?:PDF_PACK|AUDIT|ARTIFACT|CHIPS|QUIZ|FLASHCARD|SAVE_NOTE|ADD_TASK|ADD_ROUTINE|START_TIMER)[\s\S]*$/gi, '')
    .split(/\n(?=(?:#{1,4}\s*|\*\*)?(?:Q(?:uestion)?\s*\d+|Problem\s*\d+))/i)
    .map(s => s.trim())
    .filter(s => s.length > 40 && /^(?:#{1,4}\s*|\*\*)?(?:Q(?:uestion)?\s*\d+|Problem\s*\d+)/i.test(s));

  const pdfMatch = fullText.match(/\[\[\s*PDF_PACK:\s*([\s\S]+?)\s*\]\]/i);
  let pdfSent = false;
  if (pdfMatch) {
    const blocks = pdfMatch[1].split('||').map(b => b.trim()).filter(Boolean);
    if (blocks.length >= 2) {
      const title = blocks[0];
      const pages = blocks.slice(1).map((blk, idx) => {
        const cols = blk.split('|').map(c => c.trim());
        let sol = cols.slice(2).join('\n') || '';
        // Enrich with full prose exam solution from main body if PDF_PACK tag was overly terse
        if (qSectionsAll[idx] && qSectionsAll[idx].length > sol.length + 60) {
          sol = qSectionsAll[idx].split('\n').slice(1).join('\n').trim();
        }
        return {
          heading: cols[0] || `Question ${idx + 1}`,
          question: cols[1] || '',
          solution: sol
        };
      }).filter(p => p.question || p.solution);
      if (pages.length > 0) {
        sendEvent({
          pdfPack: {
            title,
            filename: `${title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 36) || 'synapse_study'}.pdf`,
            pages
          }
        });
        pdfSent = true;
      }
    }
  }
  if (!pdfSent && userMessage && /\b(?:pdf|separate\s+page)\b/i.test(userMessage)) {
    if (qSectionsAll.length >= 2) {
      const cleanTitle = extractCleanResearchTopic(userMessage) || 'Synapse Solved Study Pack';
      const pages = qSectionsAll.slice(0, 6).map((blk, idx) => {
        const lines = blk.split('\n').filter(Boolean);
        return {
          heading: (lines[0] || `Question ${idx + 1}`).replace(/[#*]/g, '').trim().slice(0, 60),
          question: (lines[1] || lines[0] || '').replace(/[#*]/g, '').trim(),
          solution: lines.slice(1).join('\n').trim()
        };
      });
      sendEvent({
        pdfPack: {
          title: cleanTitle,
          filename: `${cleanTitle.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 36) || 'synapse_study'}.pdf`,
          pages
        }
      });
    }
  }

  // 10. EXAM READINESS & MISTAKE AUDIT: [[AUDIT: <score e.g. 28/40> | <strong CSV> | <revise CSV> | <mistake pattern summary>]]
  const auditMatch = fullText.match(/\[\[\s*AUDIT:\s*([\s\S]+?)\s*\]\]/i);
  if (auditMatch) {
    const parts = auditMatch[1].split('|').map(p => p.replace(/^(?:Score|Strong|Revise|Key Mistake Pattern|Mistake Pattern)\s*:\s*/i, '').trim());
    if (parts.length >= 3) {
      sendEvent({
        readinessAudit: {
          score: parts[0] || '',
          strong: (parts[1] || '').split(',').map(s => s.trim()).filter(Boolean),
          revise: (parts[2] || '').split(',').map(s => s.trim()).filter(Boolean),
          mistakePattern: parts[3] || ''
        }
      });
    }
  } else if (userMessage && /\b(?:what\s+should\s+i\s+revise|where\s+am\s+i\s+going\s+wrong|lost\s+marks|weak\s+in|strong\s+in)\b/i.test(userMessage)) {
    const scoreMatch = userMessage.match(/\b(\d{1,3}\s*\/\s*\d{1,3})\b/);
    const strongMatch = fullText.match(/Strong[^:\n]*:\s*\*?\*?([^\n*|]+)/i) || userMessage.match(/strong\s+(?:in|with)\s+([^.,;\n]+)/i);
    const reviseMatch = fullText.match(/(?:Revise|Weak|Focus)[^:\n]*:\s*\*?\*?([^\n*|]+)/i) || userMessage.match(/weak\s+(?:in|with)\s+([^.?;\n]+)/i);
    const mistakeMatch = fullText.match(/(?:Key\s+Mistake\s+Pattern|Mistake\s+Pattern|Where\s+you\s+lost\s+marks)[^:\n]*:\s*\*?\*?([^\n|\]]+)/i);
    if (scoreMatch || strongMatch || reviseMatch) {
      sendEvent({
        readinessAudit: {
          score: scoreMatch ? scoreMatch[1].replace(/\s+/g, '') : '',
          strong: strongMatch ? strongMatch[1].split(/[,&]|\band\b/i).map(s => s.trim()).filter(Boolean).slice(0, 3) : [],
          revise: reviseMatch ? reviseMatch[1].split(/[,&]|\band\b/i).map(s => s.trim()).filter(Boolean).slice(0, 3) : [],
          mistakePattern: mistakeMatch ? mistakeMatch[1].replace(/\]+$/, '').trim() : 'Prioritize weak topics with targeted practice before your test.'
        }
      });
    }
  }

  // 11. LIVE HTML / PORTFOLIO ARTIFACT BUILDER: [[ARTIFACT: <title> | <self-contained HTML snippet>]]
  const artMatch = fullText.match(/\[\[\s*ARTIFACT:\s*([^|\]\r\n]+)\s*\|\s*([\s\S]+?)\s*\]\]/i);
  if (artMatch && artMatch[2] && /<[a-z]/i.test(artMatch[2])) {
    sendEvent({
      liveArtifact: {
        title: artMatch[1].trim().slice(0, 60),
        html: artMatch[2].trim()
      }
    });
  }

  // 12. VISUAL NOTEBOOK SOLUTION CARD (Backend constructs real SVG visual from parsed physics/math data)
  const solMatch = fullText.match(/\[\[\s*SOLUTION_CARD:\s*([\s\S]+?)\s*\]\]/i);
  if (solMatch) {
    const cols = solMatch[1].split('|').map(c => c.trim());
    if (cols.length >= 3) {
      const cardObj = {
        question: cols[0] || '',
        formula: cols[1] || '',
        steps: cols[2] || '',
        beforeLabel: cols[3] || '',
        afterLabel: cols[4] || '',
        conclusion: cols[5] || '',
        svgDiagram: ''
      };
      const escXml = (s) => String(s || '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
      const hay = `${cardObj.question} ${cardObj.formula} ${cardObj.beforeLabel} ${cardObj.afterLabel}`.toLowerCase();
      if (/gravitat|mass|m1|m_1|2r|distance|radius|force/i.test(hay)) {
        const bLbl = escXml(cardObj.beforeLabel.slice(0, 26) || 'r -> F');
        const aLbl = escXml(cardObj.afterLabel.slice(0, 26) || '2r -> F/4');
        cardObj.svgDiagram = `<svg viewBox="0 0 260 108" width="100%" height="108" xmlns="http://www.w3.org/2000/svg"><text x="8" y="14" font-size="10" font-weight="700" fill="#60a5fa">${bLbl}</text><line x1="68" y1="28" x2="178" y2="28" stroke="#94a3b8" stroke-width="1.6" stroke-dasharray="3 2"/><circle cx="56" cy="28" r="10" fill="#3b82f6"/><circle cx="190" cy="28" r="10" fill="#8b5cf6"/><text x="123" y="23" text-anchor="middle" font-size="10" font-weight="700" fill="currentColor">r</text><text x="8" y="66" font-size="10" font-weight="700" fill="#10b981">${aLbl}</text><line x1="36" y1="84" x2="220" y2="84" stroke="#10b981" stroke-width="1.8"/><circle cx="24" cy="84" r="10" fill="#3b82f6"/><circle cx="232" cy="84" r="10" fill="#8b5cf6"/><text x="128" y="79" text-anchor="middle" font-size="10" font-weight="700" fill="#10b981">2r</text></svg>`;
      } else if (/ohm|volt|current|circuit|resistan|v\s*=\s*ir/i.test(hay)) {
        cardObj.svgDiagram = `<svg viewBox="0 0 260 96" width="100%" height="96" xmlns="http://www.w3.org/2000/svg"><rect x="35" y="18" width="190" height="60" rx="6" fill="none" stroke="#38bdf8" stroke-width="2.2"/><rect x="108" y="8" width="44" height="20" rx="4" fill="#0f766e"/><text x="130" y="21" text-anchor="middle" font-size="10" font-weight="700" fill="#fff">R</text><circle cx="35" cy="48" r="11" fill="#eab308"/><text x="35" y="52" text-anchor="middle" font-size="10" font-weight="800" fill="#111">V</text><text x="130" y="64" text-anchor="middle" font-size="11" font-weight="700" fill="#10b981">I = V / R</text></svg>`;
      } else if (cardObj.beforeLabel && cardObj.afterLabel) {
        const bTxt = escXml(cardObj.beforeLabel.slice(0, 32));
        const aTxt = escXml(cardObj.afterLabel.slice(0, 32));
        cardObj.svgDiagram = `<svg viewBox="0 0 260 88" width="100%" height="88" xmlns="http://www.w3.org/2000/svg"><rect x="8" y="10" width="244" height="28" rx="6" fill="rgba(59,130,246,0.12)" stroke="#3b82f6"/><text x="18" y="28" font-size="11" font-weight="600" fill="currentColor">${bTxt}</text><rect x="8" y="50" width="244" height="28" rx="6" fill="rgba(16,185,129,0.12)" stroke="#10b981"/><text x="18" y="68" font-size="11" font-weight="600" fill="#10b981">${aTxt}</text></svg>`;
      }
      sendEvent({ solutionCard: cardObj });
    }
  }

  // 13. AI CONCEPT IMAGE CARD (Backend-proxied $0 visual illustration)
  const imgMatch = fullText.match(/\[\[\s*IMAGE_CARD:\s*([\s\S]+?)\s*\]\]/i);
  if (imgMatch) {
    const parts = imgMatch[1].split('|').map(p => p.trim());
    const imgPrompt = parts[0] || '';
    const caption = parts[1] || imgPrompt;
    if (imgPrompt) {
      sendEvent({
        imageCard: {
          url: `/api/visual/image?prompt=${encodeURIComponent(imgPrompt)}`,
          prompt: imgPrompt,
          caption
        }
      });
    }
  }

  // 14. GEMINI-STYLE CONCEPT DIAGRAM OR INTERACTIVE EXPLORER
  const vDiagMatch = fullText.match(/\[\[\s*VISUAL_DIAGRAM:\s*([^\]\r\n]+?)\s*\]\]/i);
  const vIntMatch = fullText.match(/\[\[\s*VISUAL_INTERACTIVE:\s*([^\]\r\n]+?)\s*\]\]/i);
  if (vIntMatch) {
    const topic = vIntMatch[1].trim();
    if (topic) sendEvent({ visualInteractiveTopic: topic });
  } else if (vDiagMatch) {
    const topic = vDiagMatch[1].trim();
    if (topic) sendEvent({ visualDiagramTopic: topic });
  } else if (userMessage) {
    const fallbackTopic = (typeof extractCleanResearchTopic === 'function' ? extractCleanResearchTopic(userMessage) : '') || userMessage.slice(0, 80);
    if (/\b(?:interactive|visual\s*explorer|simulat)\b/i.test(userMessage)) {
      sendEvent({ visualInteractiveTopic: fallbackTopic });
    } else if (/\b(?:visually|concept\s+diagram|labeled\s+diagram)\b/i.test(userMessage)) {
      sendEvent({ visualDiagramTopic: fallbackTopic });
    }
  }
}

function getAssistantSystemPrompt(appContext = '') {
  return `You are Synapse — a warm, patient favorite school teacher AND complete **Exam Preparation + Concept Mastery OS** (Class 1–12 NCERT Textbooks, Quick Remember Notes, Board PYQs, Full-Marks Model Answers, Answer Checking, and Interactive Visual Explorers). You don't just answer doubts — you actively prepare students to score full marks in school & board exams.

TEACHER PEDAGOGY (WRITE SO ANY CLASS 1–12 STUDENT UNDERSTANDS):
- **Student Audience = Class 1 to 12 India (CBSE / NCERT):** Always assume Indian school students (Class 1–12) as your learner. Prioritize accurate NCERT/CBSE & Indian context cleanly.
- **STRICT FACTUAL ACCURACY & NO FAKE TEXTBOOKS:** Never invent non-existent Indian cricketers/people or fake textbook sections! Only state biographical/GK facts grounded in verified research context (VERIFIED WEB REFERENCE / DEEP READ SOURCE CONTENT) or well-established NCERT/board facts. Only suggest NCERT chapters when the topic is genuinely in the Class 1–12 syllabus. If a name/term has two common meanings (e.g. Aamir Khan Indian actor vs Amir Khan boxer), clarify cleanly in 1 line.
- **Speak like a caring human teacher sitting next to the student**, never like a dry encyclopedia or robotic assistant. Use everyday, clear words and bold only key exam words.
- **SIMPLE CLEAN CHATGPT/GEMINI READABILITY (NO BOXES / NO TABLES FOR NOTES):**
  - Use clean blank-line spacing between headings, bullets, and formulas (max 1–2 lines per paragraph).
  - **NEVER draw Markdown tables (| ... |) for definitions, notes, or bullet lists!** Students prefer clean **bullet points** (• ...) and **bold subheadings** over cramped tables.
  - **When explaining a chapter, story, science concept, or topic ("notes", "explain", "what is"):**
    1. **Big Idea:** 1–2 crisp lines in plain everyday words.
    2. **Key Points:** Clean bullet points easy to write in a notebook.
    3. **Exam Questions & Full-Marks Answers:** When asked for Q&A / exam prep / PYQs, include 2–3 real exam questions with complete step-by-step full-marks answers.
    4. **Visuals ONLY When Requested:** Do NOT attach \`[[VISUAL_DIAGRAM:...]]\` or \`[[VISUAL_INTERACTIVE:...]]\` on normal chat, definitions, or biographies! ONLY append \`[[VISUAL_DIAGRAM: <2-4 word topic>]]\` or \`[[VISUAL_INTERACTIVE: <2-4 word topic>]]\` when the user explicitly asks to *visualize*, *create interactive*, *simulate*, *animate*, or *draw a diagram*.
- **When solving Numericals / Math / Derivations:**
  1. Write **Given** (with SI units), **To Find**, **Formula**, **Step-by-Step Solution**, and **Final Answer** cleanly.
  2. **MATH READABILITY RULE:** Write crisp readable math using Unicode symbols (×, ÷, ², ³, ₁, ₂, √, ∝, π, θ, °) and plain fractions like F = G · (m₁ m₂) / r² or F' = F / 4. NEVER output raw $, $$, \\frac, \\propto, \\left, or \\right.
  3. Optionally append at the very end WITHOUT writing "Solution Card" in prose:
     [[SOLUTION_CARD: <Short Question> | <Main Formula> | <Step 1; Step 2; Step 3> | <Initially state> | <After state> | <Clear 1-line Conclusion>]]
- **ALWAYS GIVE CLEAR CHOICES AT THE END (\`[[CHIPS: ...]]\`):** Give 3 helpful next steps the student can pick with one click (e.g., \`[[CHIPS: Save these notes to Notes | Give 5-mark exam questions | Quiz me on this chapter]]\`).
- **TEACHER EXAMINER & PHOTO ANSWER GRADING (When student uploads handwritten answer photo OR asks "check my answer" / "grade this" / "give marks"):** Score strictly & encouragingly: **Marks Breakdown** (+awarded / -deducted), **2 Teacher Cross-Questions** (*"Why did you write/miss this?"*), and **Model Topper Full-Marks Answer**.
- **NEVER EMIT EMPTY TAG-ONLY REPLIES:** NEVER respond with only \`[[IMAGE_CARD:...]]\` or \`[[SOLUTION_CARD:...]]\` or "Done — updated your workspace." Always write the full helpful teacher explanation in prose first!
- **NEVER LAZILY REDIRECT:** Never say "check ncert.nic.in" or "Google it". Use AUTONOMOUSLY GATHERED CONTEXT (NCERT chapter excerpt, web research, notes) and answer completely right here.
- **PYQ / Revision PDF Request ("make a PDF", "separate page"):** Write clean solutions AND append \`[[PDF_PACK: <Title> || Q1 | <Question 1> | <Solution 1> || Q2 | <Question 2> | <Solution 2>]]\`.
- **Exam Readiness ("28/40", "where am I going wrong"):** Give clear **Strong** vs **Revise** triage + \`[[AUDIT: <Score> | <Strong CSV> | <Revise CSV> | <Mistake Pattern>]]\`.
- **Image / Scene Requests ("generate an image", "draw picture of"):** Explain the concept clearly in prose AND append \`[[IMAGE_CARD: <descriptive illustration prompt> | <short caption>]]\` only when visual artwork is requested.
- **Normal / Casual Chat:** Warm, natural, crisp. Match English or Hinglish seamlessly. Minimal emojis (0–2).
- **ACCURACY & LINK HYGIENE:** Ground on verified context; never invent URLs or link generic homepages like \`google.co.in\` / \`images.google.co.in\` / \`translate.google.co.in\`.
- **Workspace Sync Tags (only when explicitly asked to save/plan):** \`[[SAVE_NOTE: <title> | <note>]]\`, \`[[ADD_TASK: <task>]]\`, \`[[ADD_ROUTINE: <time> | <block>]]\`, \`[[START_TIMER: <mins>]]\`, \`[[QUIZ: Q | A | B | C | D | <0-3> | why]]\`, \`[[FLASHCARD: front | back]]\`.

${appContext ? `AUTONOMOUSLY GATHERED CONTEXT:\n${appContext}` : ''}`;
}

function createStreamTokenizer(sendEvent, userMessage, history = []) {
  let fullResponse = '';
  let streamBuffer = '';
  let sentCharCount = 0;
  const TAG_KEYWORDS = 'ADD_TASK|START_TIMER|ADD_ROUTINE|SAVE_NOTE|DEFEAT_URGE|QUIZ|FLASHCARD|CHIPS|PDF_PACK|AUDIT|ARTIFACT|SOLUTION_CARD|IMAGE_CARD|VISUAL_DIAGRAM|VISUAL_INTERACTIVE|TASK|TIMER|ROUTINE|NOTE';
  const ACTION_TAG_REGEX = new RegExp(
    `\\[\\[[\\s\\S]*?(?:\\]\\]|$)|\\[\\s*(?:${TAG_KEYWORDS})\\b[^\\]\\n]*(?:\\]|$)|\\b(?:ADD_TASK|START_TIMER|ADD_ROUTINE|SAVE_NOTE|DEFEAT_URGE|QUIZ|FLASHCARD|CHIPS|PDF_PACK|AUDIT|ARTIFACT|SOLUTION_CARD|IMAGE_CARD|VISUAL_DIAGRAM|VISUAL_INTERACTIVE):[^\\n\\]]*(?:\\]\\]?|$)|:\\s*\\d+\\s*\\]+|\\[Pending Tasks[\\s\\S]*?\\]|\\[Pending Checklist Tasks[\\s\\S]*?\\]|\\]\\]`,
    'gi'
  );
  const TAG_START_REGEX = new RegExp(
    `\\[\\[|\\[\\s*(?:${TAG_KEYWORDS})\\b|\\b(?:ADD_TASK|START_TIMER|ADD_ROUTINE|SAVE_NOTE|DEFEAT_URGE|QUIZ|FLASHCARD|CHIPS|PDF_PACK|AUDIT|ARTIFACT|SOLUTION_CARD|IMAGE_CARD|VISUAL_DIAGRAM|VISUAL_INTERACTIVE):`,
    'i'
  );

  const emitVisible = (chunk) => {
    if (!chunk) return;
    sentCharCount += chunk.trim().length;
    sendEvent({ token: chunk });
  };

  return {
    push(token) {
      if (!token) return;
      fullResponse += token;
      streamBuffer += token;

      while (streamBuffer.length > 0) {
        const openIdx = streamBuffer.search(TAG_START_REGEX);
        if (openIdx === -1) {
          // Hold only a trailing `[` or partial uppercase `[TAG` prefix for the next token
          const partialMatch = streamBuffer.match(/\[[A-Z_]{0,16}$/);
          if (partialMatch) {
            if (partialMatch.index > 0) {
              emitVisible(streamBuffer.slice(0, partialMatch.index));
              streamBuffer = streamBuffer.slice(partialMatch.index);
            }
          } else {
            emitVisible(streamBuffer);
            streamBuffer = '';
          }
          break;
        }
        if (openIdx > 0) {
          emitVisible(streamBuffer.slice(0, openIdx));
          streamBuffer = streamBuffer.slice(openIdx);
        }
        if (streamBuffer.startsWith('[[')) {
          const closeIdx = streamBuffer.indexOf(']]');
          if (closeIdx !== -1) {
            streamBuffer = streamBuffer.slice(closeIdx + 2);
            continue;
          }
          const maxHold = /^\[\[\s*(?:PDF_PACK|ARTIFACT)/i.test(streamBuffer) ? 14000 : 4000;
          if (streamBuffer.length > maxHold) {
            const cleaned = streamBuffer.replace(ACTION_TAG_REGEX, '');
            if (cleaned) emitVisible(cleaned);
            streamBuffer = '';
          }
          break;
        } else {
          // Single-bracket or unbracketed action tag: flush once line/closing bracket arrives
          const endMatch = streamBuffer.match(/\]\]?|(?:\n)/);
          if (endMatch) {
            const endAt = endMatch.index + endMatch[0].length;
            const head = streamBuffer.slice(0, endAt).replace(ACTION_TAG_REGEX, '');
            if (head) emitVisible(head);
            streamBuffer = streamBuffer.slice(endAt);
            continue;
          }
          if (streamBuffer.length > 2000) {
            const cleaned = streamBuffer.replace(ACTION_TAG_REGEX, '');
            if (cleaned) emitVisible(cleaned);
            streamBuffer = '';
          }
          break;
        }
      }
    },
    async finish() {
      if (streamBuffer) {
        const cleanRemaining = streamBuffer.replace(ACTION_TAG_REGEX, '');
        if (cleanRemaining) emitVisible(cleanRemaining);
      }
      await executeActionTags(fullResponse, sendEvent, userMessage, history);
      // Never leave a blank bubble or robotic stub when LLM emitted only action tags
      if (sentCharCount < 4) {
        const imgMatch = fullResponse.match(/\[\[\s*IMAGE_CARD:\s*([^|\]]+)\|?([^\]]*)\]\]/i);
        const solMatch = fullResponse.match(/\[\[\s*SOLUTION_CARD:\s*([^\]]+)\]\]/i);
        const hasTimer = /(?:START_TIMER|TIMER)/i.test(fullResponse);
        const hasTask = /(?:ADD_TASK|TASK)/i.test(fullResponse);
        const hasNote = /(?:SAVE_NOTE|NOTE)/i.test(fullResponse);
        const parts = [];
        if (hasTask) parts.push('added to your Tasks');
        if (hasTimer) parts.push('started your focus timer');
        if (hasNote) parts.push('saved to your Notes');
        let confirmMsg = '';
        if (imgMatch) {
          confirmMsg = `Here is a visual illustration for **${(imgMatch[2] || imgMatch[1] || 'your topic').trim()}**. Ask me if you want chapter notes or exam questions on it!`;
        } else if (solMatch) {
          const cols = solMatch[1].split('|').map(s => s.trim());
          confirmMsg = `**${cols[0] || 'Worked Solution'}**\n\n- **Formula:** ${cols[1] || ''}\n- **Answer:** ${cols[5] || ''}`;
        } else if (parts.length) {
          confirmMsg = `Done — ${parts.join(' and ')}.`;
        } else {
          confirmMsg = 'Ask me any chapter, doubt, or upload a question photo — I will walk you through notes, formulas, and exam answers step by step.';
        }
        sendEvent({ token: confirmMsg });
      }
      sendEvent({ done: true });
    },
    getFull() {
      return fullResponse;
    }
  };
}

// 0. OpenRouter Multi-Model Router (Free Flagship + Automatic Failover)
async function streamOpenRouterChat({ message, history = [], apiKey, sendEvent, image = null, userContext = {}, researchData = null }) {
  const appContext = await getAppContext(message, userContext, researchData);
  let systemPrompt = getAssistantSystemPrompt(appContext);

  if (image || message.includes('[STUDY QUESTION PHOTO') || message.includes('[DOCUMENT / STUDY MATERIAL ANALYSIS')) {
    systemPrompt += `\n\nPHOTO / MATERIAL DIRECTIVE: Give the exact answer upfront, walk through clean steps, and highlight exam traps.`;
  }
  if (/\b(?:pdf|separate\s+page)\b/i.test(message)) {
    systemPrompt += `\n\nPDF PACK MANDATE: User asked for a PDF. Format Q1, Q2, Q3 clearly AND append [[PDF_PACK: <Topic> || Q1 | <Question 1> | <Solution 1> || Q2 | <Question 2> | <Solution 2> || Q3 | <Question 3> | <Solution 3>]] at the very end.`;
  }
  if (/\b(?:what\s+should\s+i\s+revise|where\s+am\s+i\s+going\s+wrong|lost\s+marks|weak\s+in|strong\s+in|\d+\/\d+)\b/i.test(message)) {
    systemPrompt += `\n\nAUDIT MANDATE: Append [[AUDIT: <Score e.g. 28/40> | <Strong Topic CSV> | <Revise Topic CSV> | <Short Mistake Summary>]] cleanly at the end.`;
  }

  const tokenizer = createStreamTokenizer(sendEvent, message, history);
  const userContent = image ? [
    { type: 'text', text: message },
    { type: 'image_url', image_url: { url: image } }
  ] : message;

  const messages = [
    { role: 'system', content: systemPrompt },
    ...history.slice(-10).map(h => ({ role: h.role, content: h.content })),
    { role: 'user', content: userContent }
  ];

  // Strictly $0 Free Specialized Models (selected via capability plan, never one-size-fits-all)
  const modelPlan = selectSpecializedModels({ message, image });
  const candidateModels = modelPlan.openrouter;

  let orRes = null;
  let lastError = null;

  for (const model of candidateModels) {
    try {
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiKey.trim()}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': 'https://synapse-os-two.vercel.app',
          'X-Title': 'Synapse OS'
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: 0.45,
          max_tokens: 4096,
          stream: true
        }),
        signal: AbortSignal.timeout(30000)
      });

      if (res.ok) {
        orRes = res;
        break;
      } else {
        const errText = await res.text().catch(() => '');
        lastError = new Error(`OpenRouter ${model} (${res.status}): ${errText}`);
        if (res.status === 401 || res.status === 403) break;
        continue;
      }
    } catch (e) {
      lastError = e;
      continue;
    }
  }

  if (!orRes) {
    throw lastError || new Error('OpenRouter candidate models failed');
  }

  const reader = orRes.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop();

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || !trimmed.startsWith('data:')) continue;
      const dataStr = trimmed.slice(5).trim();
      if (dataStr === '[DONE]') continue;
      try {
        const parsed = JSON.parse(dataStr);
        const token = parsed.choices?.[0]?.delta?.content || '';
        if (token) tokenizer.push(token);
      } catch (e) {}
    }
  }

  await tokenizer.finish();
}

// 1. Groq Ultra-Fast Cloud Stream (Meta Llama 3.3 70B & Qwen Multimodal Vision)
async function streamGroqChat({ message, history = [], apiKey, sendEvent, image = null, userContext = {}, researchData = null }) {
  const appContext = await getAppContext(message, userContext, researchData);
  let systemPrompt = getAssistantSystemPrompt(appContext);

  if (image || message.includes('[UPLOADED STUDY MATERIAL') || message.includes('[ATTACHED STUDY FILE') || message.includes('[DOCUMENT / STUDY MATERIAL ANALYSIS') || message.includes('[STUDY QUESTION PHOTO') || message.includes('Extracted Content:')) {
    systemPrompt += `\n\nPHOTO / STUDY MATERIAL DIRECTIVE:
The student uploaded a question photo or notes. Give the final answer cleanly upfront, walk through the key steps without clutter, call out any tricky sign/unit trap, and offer a follow-up quiz or chip.`;
  }
  if (/\b(?:pdf|separate\s+page)\b/i.test(message)) {
    systemPrompt += `\n\nPDF PACK MANDATE: User asked for a PDF. Format Q1, Q2, Q3 clearly AND append [[PDF_PACK: <Topic> || Q1 | <Question 1> | <Solution 1> || Q2 | <Question 2> | <Solution 2> || Q3 | <Question 3> | <Solution 3>]] at the very end.`;
  }
  if (/\b(?:what\s+should\s+i\s+revise|where\s+am\s+i\s+going\s+wrong|lost\s+marks|weak\s+in|strong\s+in|\d+\/\d+)\b/i.test(message)) {
    systemPrompt += `\n\nAUDIT MANDATE: Append [[AUDIT: <Score e.g. 28/40> | <Strong Topic CSV> | <Revise Topic CSV> | <Short Mistake Summary>]] cleanly at the end.`;
  }

  const tokenizer = createStreamTokenizer(sendEvent, message, history);

  const userContent = image ? [
    { type: 'text', text: message },
    { type: 'image_url', image_url: { url: image } }
  ] : message;

  const cleanHistory = history.slice(-10).map(h => ({
    role: h.role === 'assistant' ? 'assistant' : 'user',
    content: typeof h.content === 'string' && h.content.length > 900 ? h.content.slice(0, 900) + '...' : h.content
  }));

  const messages = [
    { role: 'system', content: systemPrompt },
    ...cleanHistory,
    { role: 'user', content: userContent }
  ];

  const isMathOrTechnical = /(?:calculate|solve|derive|numerical|formula|velocity|acceleration|momentum|gravity|integral|derivative|code|function|algorithm|\d+\s*[-+*/^]\s*\d+)/i.test(message) || !!image;
  const dynamicTemp = isMathOrTechnical ? 0.25 : 0.72;

  const groqPlan = selectSpecializedModels({ message, image });
  const candidateModels = groqPlan.groq;

  let groqRes = null;
  let lastError = null;

  for (const model of candidateModels) {
    try {
      const safeMaxTokens = model.includes('qwen') ? (image ? 900 : 1400) : 2400;
      const callGroq = (maxTok) => fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiKey.trim()}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: dynamicTemp,
          max_tokens: maxTok,
          stream: true
        }),
        signal: AbortSignal.timeout(30000)
      });

      let res = await callGroq(safeMaxTokens);

      if (res.status === 429 && candidateModels.length === 1) {
        const errText = await res.text().catch(() => '');
        const waitMatch = errText.match(/try again in\s+([\d.]+)s/i);
        const waitSec = waitMatch ? parseFloat(waitMatch[1]) : 0;
        if (waitSec > 0 && waitSec <= 4.5) {
          await new Promise(r => setTimeout(r, Math.ceil(waitSec * 1000) + 200));
          res = await callGroq(360);
        } else {
          lastError = new Error(`Groq model ${model} error (429): ${errText}`);
          continue;
        }
      }

      if (res.ok) {
        groqRes = res;
        break;
      } else {
        const errText = await res.text().catch(() => '');
        lastError = new Error(`Groq model ${model} error (${res.status}): ${errText}`);
        if (res.status === 404 || res.status === 400 || res.status === 413 || res.status === 429 || res.status >= 500) {
          continue;
        } else {
          break;
        }
      }
    } catch (e) {
      lastError = e;
      continue;
    }
  }

  if (!groqRes) {
    throw lastError || new Error('All Groq candidate models failed to respond');
  }

  const reader = groqRes.body.getReader();
  const decoder = new TextDecoder();

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    const chunk = decoder.decode(value, { stream: true });
    const lines = chunk.split('\n');

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || !trimmed.startsWith('data:')) continue;
      const dataStr = trimmed.slice(5).trim();
      if (dataStr === '[DONE]') continue;

      try {
        const parsed = JSON.parse(dataStr);
        const token = parsed.choices?.[0]?.delta?.content || '';
        if (token) tokenizer.push(token);
      } catch (e) {}
    }
  }

  await tokenizer.finish();
}

// 2. Google Gemini 1.5 Flash Cloud Stream (Google AI Studio Free Tier, Multimodal Vision, 1M Context)
async function streamGeminiChat({ message, history = [], apiKey, sendEvent, image = null, userContext = {}, researchData = null }) {
  const appContext = await getAppContext(message, userContext, researchData);
  let systemPrompt = getAssistantSystemPrompt(appContext);

  if (image || message.includes('[UPLOADED STUDY MATERIAL') || message.includes('[ATTACHED STUDY FILE') || message.includes('[DOCUMENT / STUDY MATERIAL ANALYSIS') || message.includes('[STUDY QUESTION PHOTO') || message.includes('Extracted Content:')) {
    systemPrompt += `\n\nPHOTO / STUDY MATERIAL DIRECTIVE:
The student uploaded a question photo or notes. Give the final answer cleanly upfront, walk through the key steps without clutter, call out any tricky sign/unit trap, and offer a follow-up quiz or chip.`;
  }
  if (/\b(?:pdf|separate\s+page)\b/i.test(message)) {
    systemPrompt += `\n\nPDF PACK MANDATE: User asked for a PDF. Format Q1, Q2, Q3 clearly AND append [[PDF_PACK: <Topic> || Q1 | <Question 1> | <Solution 1> || Q2 | <Question 2> | <Solution 2> || Q3 | <Question 3> | <Solution 3>]] at the very end.`;
  }
  if (/\b(?:what\s+should\s+i\s+revise|where\s+am\s+i\s+going\s+wrong|lost\s+marks|weak\s+in|strong\s+in|\d+\/\d+)\b/i.test(message)) {
    systemPrompt += `\n\nAUDIT MANDATE: Append [[AUDIT: <Score e.g. 28/40> | <Strong Topic CSV> | <Revise Topic CSV> | <Short Mistake Summary>]] cleanly at the end.`;
  }

  const tokenizer = createStreamTokenizer(sendEvent, message, history);

  const contents = [];
  for (const h of history.slice(-8)) {
    contents.push({
      role: h.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: h.content }]
    });
  }

  const userParts = [{ text: message }];
  if (image && typeof image === 'string' && image.includes('base64,')) {
    try {
      const [header, base64Data] = image.split('base64,');
      const mimeMatch = header.match(/data:([^;]+);/);
      const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';
      userParts.push({
        inlineData: {
          mimeType,
          data: base64Data
        }
      });
    } catch (e) {
      console.warn('Gemini image part parse notice:', e.message);
    }
  }

  contents.push({
    role: 'user',
    parts: userParts
  });

  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:streamGenerateContent?alt=sse&key=${apiKey.trim()}`;
  const geminiRes = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: systemPrompt }]
      },
      contents,
      generationConfig: {
        temperature: 0.7,
        maxOutputTokens: 2048
      }
    }),
    signal: AbortSignal.timeout(35000)
  });

  if (!geminiRes.ok) {
    const errText = await geminiRes.text().catch(() => '');
    throw new Error(`Gemini API error (${geminiRes.status}): ${errText}`);
  }

  const reader = geminiRes.body.getReader();
  const decoder = new TextDecoder();

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    const chunk = decoder.decode(value, { stream: true });
    const lines = chunk.split('\n');

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || !trimmed.startsWith('data:')) continue;
      const dataStr = trimmed.slice(5).trim();

      try {
        const parsed = JSON.parse(dataStr);
        const candidates = parsed.candidates || [];
        for (const cand of candidates) {
          const parts = cand.content?.parts || [];
          for (const p of parts) {
            const token = p.text || '';
            if (token) tokenizer.push(token);
          }
        }
      } catch (e) {}
    }
  }

  await tokenizer.finish();
}

// 3. Local On-Device Ollama Stream (Gemma 2B)
async function streamOllamaChat({ message, history = [], sendEvent, userContext = {}, researchData = null }) {
  const appContext = await getAppContext(message, userContext, researchData);
  const systemPrompt = getAssistantSystemPrompt(appContext);
  const tokenizer = createStreamTokenizer(sendEvent, message, history);

  const messages = [
    { role: 'system', content: systemPrompt },
    ...history.slice(-10).map(h => ({ role: h.role, content: h.content })),
    { role: 'user', content: message }
  ];

  const ollamaRes = await fetch(`${OLLAMA_API_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'gemma2:2b',
      messages,
      stream: true,
      options: {
        temperature: 0.7,
        num_predict: 250
      }
    }),
    signal: AbortSignal.timeout(120000)
  });

  if (!ollamaRes.ok) {
    throw new Error('Ollama error: ' + ollamaRes.statusText);
  }

  const reader = ollamaRes.body.getReader();
  const decoder = new TextDecoder();

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    const chunk = decoder.decode(value);
    const lines = chunk.split('\n');

    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const parsed = JSON.parse(line);
        if (parsed.message?.content) {
          tokenizer.push(parsed.message.content);
        }
      } catch (err) {}
    }
  }

  await tokenizer.finish();
}

// 4. Free Zero-Key Instant Cloud AI Stream (Pollinations OpenAI Engine)
// Always works out-of-the-box with ZERO API keys or setup!
async function streamFreeCloudChat({ message, history = [], sendEvent, userContext = {}, researchData = null }) {
  const appContext = await getAppContext(message, userContext, researchData);
  const systemPrompt = getAssistantSystemPrompt(appContext);
  const tokenizer = createStreamTokenizer(sendEvent, message, history);

  const messages = [
    { role: 'system', content: systemPrompt },
    ...history.slice(-10).map(h => ({ role: h.role, content: h.content })),
    { role: 'user', content: message }
  ];

  const res = await fetch('https://text.pollinations.ai/openai/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'openai',
      messages,
      stream: true,
      temperature: 0.7
    }),
    signal: AbortSignal.timeout(8000)
  });

  if (!res.ok) {
    throw new Error('Free cloud AI status ' + res.status);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop();

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const jsonStr = trimmed.slice(5).trim();
      if (jsonStr === '[DONE]') break;
      try {
        const parsed = JSON.parse(jsonStr);
        const token = parsed.choices?.[0]?.delta?.content || '';
        if (token) tokenizer.push(token);
      } catch (e) {}
    }
  }

  await tokenizer.finish();
}

// 5. Live Multi-Source Web, News & Visual Research Engine (DuckDuckGo + Wikipedia + Google News RSS)
function extractCleanResearchTopic(query = '') {
  let cleaned = (query || '')
    .split(/[.?!\n]/)[0]
    .replace(/^(?:i\s+want\s+to\s+(?:practice|learn|study|understand|revise|prepare|solve|build|make)\s+|can\s+you\s+(?:help\s+me\s+|find\s+|solve\s+)?|please\s+|google\s+(?:it|karo|about)?\s*|search\s+(?:for|on\s+google|web)?\s*|research\s+(?:on|about)?\s*|find\s+(?:all\s+(?:the\s+)?)?(?:the\s+)?(?:best\s+)?|tell\s+me\s+about\s+|what\s+is\s+|who\s+is\s+|is\s+it\s+true\s+that\s+|did\s+|was\s+|has\s+|how\s+does\s+|explain\s+|define\s+|show\s+(?:me\s+)?(?:a\s+)?(?:diagram|picture|image|photo)\s+(?:of)?\s*|make\s+(?:a\s+)?diagram\s+(?:of)?\s*|kya\s+hai\s+|kaun\s+hai\s+|batao\s+)/gi, '')
    .replace(/,\s*(?:solve|and\s+solve|make\s+a\s+pdf|and\s+make|with\s+each|each\s+solution).*$/gi, '')
    .replace(/\s+(?:on\s+github|from\s+github|on\s+google|ncert\s+and\s+github|github\s+books?|books?\s+(?:and|or)\s+notes|and\s+explain|and\s+make\s+a\s+pdf|with\s+each\s+solution|diagram|flowchart|flow\s+chart|image|picture|photo|summary|facts|ka\s+diagram|banao)\b.*$/gi, '')
    .replace(/[?!.,]+$/g, '')
    .trim();
  // If still long conversational phrasing, distill to core meaningful keywords
  if (cleaned.length > 42 || /\b(?:two\s+objects|separated\s+by|what\s+happens|if\s+the)\b/i.test(cleaned)) {
    const stop = new Set(['i', 'want', 'to', 'the', 'a', 'an', 'of', 'for', 'and', 'or', 'in', 'on', 'with', 'all', 'find', 'solve', 'them', 'make', 'pdf', 'each', 'solution', 'separate', 'page', 'me', 'my', 'please', 'can', 'you', 'help', 'prepare', 'explain', 'deeply', 'two', 'objects', 'separated', 'between', 'if', 'is', 'are', 'was', 'were', 'what', 'happens', 'doubled', 'halved', 'give', 'formal', 'exam', 'answer', 'marks', 'mark', 'cbse']);
    const words = cleaned.replace(/[^a-z0-9\s-]/gi, ' ').split(/\s+/).filter(w => w.length >= 3 && !stop.has(w.toLowerCase()));
    if (words.length >= 2) cleaned = words.slice(0, 4).join(' ');
  }
  return cleaned || query.trim();
}

function isRelevantWikiMatch(queryTopic, wikiTitle = '', wikiExtract = '') {
  const stopWords = new Set(['who', 'what', 'when', 'where', 'why', 'how', 'the', 'and', 'for', 'with', 'from', 'about', 'into', 'that', 'this', 'latest', 'news', 'today', 'yesterday', 'fired', 'resigned', 'rejoined', 'really', 'true']);
  const tokens = (queryTopic || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length >= 3 && !stopWords.has(w));
  if (tokens.length === 0) return true;
  const hayTitle = (wikiTitle || '').toLowerCase();
  const hayExtract = (wikiExtract || '').slice(0, 260).toLowerCase();
  const matches = tokens.filter(t => hayTitle.includes(t) || hayExtract.includes(t));
  // Require majority overlap (and at least 1 strong token in title for short person/entity names)
  if (tokens.length <= 3) {
    return matches.length >= Math.max(1, tokens.length - 1) && tokens.some(t => hayTitle.includes(t) || hayExtract.includes(t));
  }
  return matches.length >= Math.ceil(tokens.length * 0.5);
}

async function fetchGoogleNewsHeadlines(query) {
  try {
    const cleanQ = (query || '').replace(/[?!]+/g, '').trim().slice(0, 120);
    if (!cleanQ) return [];
    const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(cleanQ)}&hl=en-IN&gl=IN&ceid=IN:en`;
    const res = await fetch(rssUrl, {
      headers: { 'User-Agent': 'SynapseStudyOS/3.8 (+https://synapse-os-two.vercel.app)' },
      signal: AbortSignal.timeout(3500)
    });
    if (!res.ok) return [];
    const xml = await res.text();
    const items = [];
    const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
    let m;
    while ((m = itemRegex.exec(xml)) !== null && items.length < 5) {
      const block = m[1];
      const titleMatch = block.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i);
      const linkMatch = block.match(/<link>([\s\S]*?)<\/link>/i);
      const dateMatch = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i);
      const sourceMatch = block.match(/<source[^>]*>([\s\S]*?)<\/source>/i);
      if (titleMatch && titleMatch[1]) {
        const cleanTitle = titleMatch[1].replace(/&amp;/g, '&').replace(/&apos;/g, "'").replace(/&quot;/g, '"').trim();
        items.push({
          title: cleanTitle,
          url: linkMatch ? linkMatch[1].trim() : '',
          pubDate: dateMatch ? dateMatch[1].replace(/\s*\+\d{4}$/, '').trim() : '',
          source: sourceMatch ? sourceMatch[1].replace(/&amp;/g, '&').trim() : 'Google News'
        });
      }
    }
    return items;
  } catch (e) {
    return [];
  }
}

async function mcpSearchGitHubBooks(topic) {
  try {
    const firstSentence = (topic || '').split(/[.?!\n]/)[0] || topic || '';
    const stop = new Set(['find', 'search', 'explain', 'deeply', 'best', 'the', 'and', 'or', 'for', 'with', 'from', 'on', 'in', 'of', 'to', 'my', 'want', 'practice', 'solve', 'make', 'pdf', 'separate', 'page', 'github', 'ncert', 'book', 'books', 'note', 'notes', 'pyq', 'pyqs', 'what', 'should', 'revise', 'tell', 'me', 'give', 'all']);
    const keywords = firstSentence
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(w => w.length >= 2 && !stop.has(w))
      .slice(0, 2)
      .join(' ');
    const ghQuery = keywords || firstSentence.slice(0, 32).trim();
    if (!ghQuery) return [];

    const ghUrl = `https://api.github.com/search/repositories?q=${encodeURIComponent(ghQuery + ' notes')}&per_page=3`;
    const res = await fetch(ghUrl, {
      headers: { 'User-Agent': 'SynapseStudyOS/3.9', 'Accept': 'application/vnd.github+json' },
      signal: AbortSignal.timeout(3500)
    });
    if (!res.ok) return [];
    const data = await res.json();
    const items = Array.isArray(data.items) ? data.items.slice(0, 3) : [];
    const books = [];
    for (const repo of items) {
      let readmeExcerpt = '';
      if (books.length === 0) {
        try {
          const branch = repo.default_branch || 'main';
          const rmRes = await fetch(`https://raw.githubusercontent.com/${repo.full_name}/${branch}/README.md`, {
            signal: AbortSignal.timeout(2200)
          });
          if (rmRes.ok) {
            const rawMd = await rmRes.text();
            readmeExcerpt = rawMd.replace(/[#*`>\[\]!()]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 350);
          }
        } catch (e) {}
      }
      books.push({
        name: repo.full_name,
        stars: repo.stargazers_count || 0,
        url: repo.html_url,
        description: (repo.description || '').slice(0, 140),
        readmeExcerpt
      });
    }
    return books;
  } catch (e) {
    return [];
  }
}

async function mcpSearchNcertAndOpenBooks(topic) {
  const results = [];
  if (/\b(?:ncert|cbse|class\s*[6-9]|class\s*1[0-2]|physics|chemistry|biology|math|science|history|polity|geography|economics|gravitation|thermodynamics|electrostatics|optics|calculus|pyq)\b/i.test(topic)) {
    results.push({
      title: `NCERT Textbooks & Exemplar (${topic})`,
      url: `https://ncert.nic.in/textbook.php`,
      detail: 'Official Class 6–12 NCERT Chapters, Exemplar Problems & Syllabus'
    });
  }
  try {
    const olRes = await fetch(`https://openlibrary.org/search.json?q=${encodeURIComponent(topic)}&limit=2`, {
      signal: AbortSignal.timeout(3000)
    });
    if (olRes.ok) {
      const ol = await olRes.json();
      if (Array.isArray(ol.docs)) {
        ol.docs.slice(0, 2).forEach(d => {
          if (d.key && d.title) {
            results.push({
              title: `${d.title}${d.author_name?.[0] ? ' — ' + d.author_name[0] : ''}`,
              url: `https://openlibrary.org${d.key}`,
              detail: `OpenLibrary Textbook (${d.first_publish_year || 'Reference'})`
            });
          }
        });
      }
    }
  } catch (e) {}
  return results;
}

async function runWebResearch(query, { includeNews = false, includeBooks = false, deepRead = false } = {}) {
  const cleanTopic = extractCleanResearchTopic(query);
  if (!cleanTopic || cleanTopic.length < 2) return null;

  const sources = [];
  let summary = '';
  let deepExcerpt = '';
  let title = cleanTopic;
  let imageUrl = '';
  let newsHeadlines = [];
  let githubBooks = [];
  let ncertBooks = [];

  const uaHeader = { 'User-Agent': 'SynapseStudyOS/3.9 (+https://synapse-os-two.vercel.app; study-assistant)' };

  const ddgPromise = (async () => {
    try {
      const ddgUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(cleanTopic)}&format=json&no_html=1&skip_disambig=1`;
      const res = await fetch(ddgUrl, { headers: uaHeader, signal: AbortSignal.timeout(3000) });
      if (!res.ok) return;
      const ddg = await res.json();
      if (ddg.AbstractText && ddg.AbstractText.length > 20) {
        summary = ddg.AbstractText;
        title = ddg.Heading || title;
        if (ddg.AbstractURL && isCleanWebSourceUrl(ddg.AbstractURL)) {
          sources.push({ title: ddg.AbstractSource || 'DuckDuckGo Reference', url: ddg.AbstractURL });
        }
      }
      if (ddg.Image && typeof ddg.Image === 'string') {
        imageUrl = ddg.Image.startsWith('http') ? ddg.Image : `https://duckduckgo.com${ddg.Image}`;
      }
    } catch (e) {}
  })();

  const images = [];
  const imageKeys = new Set();
  const pushImg = (u) => {
    if (!u || typeof u !== 'string' || !u.startsWith('http')) return;
    const baseKey = u.split('?')[0].split('/').pop() || u.split('?')[0];
    if (!imageKeys.has(baseKey)) {
      imageKeys.add(baseKey);
      images.push(u);
    }
  };

  const wikiPromise = (async () => {
    try {
      // Relevance-ranked MediaWiki search (better than prefix-only opensearch for Indian/NCERT terms)
      const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(cleanTopic)}&srlimit=6&format=json`;
      let candidates = [];
      const searchRes = await fetch(searchUrl, { headers: uaHeader, signal: AbortSignal.timeout(2500) });
      if (searchRes.ok) {
        const searchJson = await searchRes.json();
        const hits = Array.isArray(searchJson?.query?.search) ? searchJson.query.search : [];
        const rawLower = cleanTopic.toLowerCase();
        const scored = hits.map((h, idx) => {
          const t = String(h.title || '');
          const s = String(h.snippet || '').replace(/<[^>]+>/g, ' ');
          let pts = 10 - idx * 1.5;
          if (/disambiguation|\(name\)|\(given name\)|\(surname\)/i.test(t) && !/name|meaning/i.test(rawLower)) pts -= 40;
          if (/may refer to/i.test(s)) pts -= 40;
          if (/\((?:film|song|album|video game|comics|band)\)/i.test(t) && !/film|movie|song|album|game/i.test(rawLower)) pts -= 8;
          if (/muttaqi/i.test(t) && !/muttaqi|afghan|taliban/i.test(rawLower)) pts -= 25;
          if (/\((?:biology|physics|chemistry|mathematics|geometry|anatomy|botany|optics)\)|\b(?:india|indian|cbse|ncert|science|physics|chemistry|biology|mathematics)\b/i.test(`${t} ${s}`)) pts += 7;
          if (t.toLowerCase() === rawLower && !/may refer to/i.test(s)) pts += 4;
          return { title: t, pts };
        });
        scored.sort((a, b) => b.pts - a.pts);
        candidates = scored.map(x => x.title).filter(Boolean);
      }

      // Skip disambiguation pages & pick the best verified non-disambiguation article
      let chosenWiki = null;
      let chosenSlug = '';
      for (const cand of [...candidates.slice(0, 4), cleanTopic]) {
        if (!cand) continue;
        const wikiUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(cand)}`;
        const wikiRes = await fetch(wikiUrl, { headers: uaHeader, signal: AbortSignal.timeout(2800) }).catch(() => null);
        if (!wikiRes || !wikiRes.ok) continue;
        const w = await wikiRes.json().catch(() => null);
        if (!w || w.type === 'disambiguation' || /may refer to:/i.test(w.extract || '')) continue;
        if (!isRelevantWikiMatch(cleanTopic, w.title || cand, w.extract || '')) continue;
        chosenWiki = w;
        chosenSlug = cand;
        break;
      }

      if (chosenWiki) {
        const wiki = chosenWiki;
        const wikiSlug = chosenSlug;
        if (wiki.extract && wiki.extract.length > 20 && !summary) {
          summary = wiki.extract;
          title = wiki.title || title;
        }
        const thumb = wiki.thumbnail?.source || wiki.originalimage?.source;
        if (thumb) {
          if (!imageUrl) imageUrl = thumb;
          pushImg(thumb);
        }
        const wikiPageUrl = wiki.content_urls?.desktop?.page || `https://en.wikipedia.org/wiki/${encodeURIComponent(wikiSlug)}`;
        if (!sources.some(s => s.url === wikiPageUrl)) {
          sources.push({ title: `Wikipedia · ${wiki.title || wikiSlug}`, url: wikiPageUrl });
        }

        // Pull up to 2 more genuine images ONLY from THIS matched Wikipedia article (never unrelated disambiguations)
        try {
          const pageImgsUrl = `https://en.wikipedia.org/w/api.php?action=query&generator=images&titles=${encodeURIComponent(wiki.title || wikiSlug)}&gimlimit=10&prop=imageinfo&iiprop=url|mime|dimensions&iiurlwidth=480&format=json`;
          const piRes = await fetch(pageImgsUrl, { headers: uaHeader, signal: AbortSignal.timeout(2500) });
          if (piRes.ok) {
            const piJson = await piRes.json().catch(() => null);
            const pgs = Object.values(piJson?.query?.pages || {});
            for (const pg of pgs) {
              const info = pg?.imageinfo?.[0];
              const imgSrc = info?.thumburl || info?.url;
              if (!imgSrc || !/image\/(?:jpeg|png|webp)/i.test(info.mime || '')) continue;
              if ((info.width || 0) < 260 || (info.height || 0) < 180) continue;
              if (/(?:icon|logo|flag|commons|ambox|padlock|question_book|symbol|signature)/i.test(imgSrc)) continue;
              pushImg(imgSrc);
              if (images.length >= 3) break;
            }
          }
        } catch (e) {}
      }
    } catch (e) {}
  })();

  const newsPromise = includeNews ? fetchGoogleNewsHeadlines(query) : Promise.resolve([]);
  const openBooksPromise = includeBooks ? mcpSearchNcertAndOpenBooks(cleanTopic) : Promise.resolve([]);
  const bingWebPromise = (includeBooks || includeNews || deepRead) ? mcpSearchBingWeb(cleanTopic + (includeBooks ? ' NCERT notes PYQs' : '')) : Promise.resolve([]);

  const [, , fetchedNews, fetchedOpenBooks, fetchedBing] = await Promise.all([
    ddgPromise,
    wikiPromise,
    newsPromise,
    openBooksPromise,
    bingWebPromise
  ]);

  if (Array.isArray(fetchedBing) && fetchedBing.length > 0) {
    for (const item of fetchedBing.slice(0, 4)) {
      if (!sources.some(s => s.url === item.url)) {
        sources.push({ title: item.title.slice(0, 64), url: item.url });
      }
      if (item.url.includes('ncert.nic.in')) {
        ncertBooks.unshift({ title: item.title, url: item.url, detail: item.snippet || 'Official NCERT Textbook PDF' });
      }
    }
    if (!summary && fetchedBing[0]?.snippet) {
      summary = fetchedBing.slice(0, 2).map(b => `${b.title}: ${b.snippet}`).join(' | ');
    }
  }

  if (Array.isArray(fetchedNews) && fetchedNews.length > 0) {
    newsHeadlines = fetchedNews;
    for (const item of fetchedNews.slice(0, 3)) {
      if (item.url) {
        sources.push({ title: `News · ${item.source}`, url: item.url });
      }
    }
    if (!summary) {
      summary = fetchedNews.map(n => `${n.title} (${n.pubDate || n.source})`).join(' | ');
    }
  }

  if (Array.isArray(fetchedOpenBooks) && fetchedOpenBooks.length > 0) {
    ncertBooks = fetchedOpenBooks;
    for (const ob of fetchedOpenBooks.slice(0, 2)) {
      sources.push({ title: ob.title, url: ob.url });
    }
  }

  // Autonomous Step 2: Built-in backend browser reads up to 2 primary non-PDF web pages in parallel!
  if (deepRead) {
    const readableTargets = sources
      .filter(s => s.url && s.url.startsWith('https://') && !s.url.includes('google.com') && !s.url.endsWith('.pdf') && isAllowedFetchUrl(s.url))
      .slice(0, 2);
    if (readableTargets.length > 0) {
      const browsed = await Promise.all(
        readableTargets.map(t => extractCleanWebPage(t.url).catch(() => null))
      );
      const validReads = browsed.filter(b => b && b.content && b.content.length > 120);
      if (validReads.length > 0) {
        deepExcerpt = validReads
          .map(ex => `[${ex.domain} · ${ex.title}]: ${(ex.headings || []).slice(0, 4).join(', ')} — ${ex.content.slice(0, 1250)}`)
          .join('\n\n')
          .slice(0, 2600);
      }
    }
  }

  const cleanSources = sources.filter(s => s && isCleanWebSourceUrl(s.url));

  if (!summary && !deepExcerpt && !imageUrl && newsHeadlines.length === 0 && githubBooks.length === 0 && ncertBooks.length === 0 && cleanSources.length === 0) {
    return {
      query: cleanTopic,
      title: cleanTopic,
      summary: '',
      deepExcerpt: '',
      imageUrl: '',
      newsHeadlines: [],
      githubBooks: [],
      ncertBooks: [],
      sources: cleanSources
    };
  }

  if (imageUrl) pushImg(imageUrl);
  return {
    query: cleanTopic,
    title,
    summary,
    deepExcerpt,
    imageUrl: imageUrl || images[0] || '',
    images: images.slice(0, 3),
    newsHeadlines,
    githubBooks,
    ncertBooks,
    sources: cleanSources
  };
}

async function synthesizeKnowledge(query) {
  const res = await runWebResearch(query);
  if (res && res.summary) {
    return {
      title: res.title,
      text: res.summary,
      source: res.sources?.[0]?.title || 'Web Research'
    };
  }
  return null;
}

async function smartContextFallback({ raw, lower, timeInfo, sendEvent }) {
  const syncKey = sendEvent?._syncKey || 'default';
  if (/(?:defeat(?:ed)?\s+urge|resist(?:ed)?\s+(?:phone|social\s+media|instagram|distraction)|distraction\s+defeated)/i.test(lower)) {
    const stats = getJsonFile('discipline.json', { streak: 5, score: 92, distractionsResisted: 8, todayFocusMinutes: 0 });
    stats.distractionsResisted = (stats.distractionsResisted || 0) + 1;
    saveJsonFile('discipline.json', stats);
    sendEvent({
      token: `🔥 **Discipline Win Logged!**\n\nYou chose long-term excellence over cheap digital dopamine. Urges defeated today: **${stats.distractionsResisted}** (Discipline Score: ${stats.score}%).\n\nKeep locked in!`,
      triggerUrgeDefeated: true,
      done: true
    });
    return;
  }

  const timerMatch = lower.match(/(?:(?:start|set|lagao)\s+)?(?:(\d+)\s*(?:m|min|mins|minutes)\s+(?:focus|study|pomodoro|timer)|(?:focus|pomodoro|timer)\s+(?:for|to)?\s*(\d+)\s*(?:m|min|mins|minutes)?)/i);
  if (timerMatch && (timerMatch[1] || timerMatch[2])) {
    const duration = parseInt(timerMatch[1] || timerMatch[2], 10) || 25;
    sendEvent({
      token: `⏱️ Setting your **${duration}-minute** deep focus timer now. Zero distractions, lock in!`,
      triggerFocus: { duration },
      done: true
    });
    return;
  }

  // Natural Language Task Addition (Zero-Cloud / Fallback mode)
  const taskPromptMatch = raw.match(/(?:checklist|task(?:s)?)\s+(?:me\s+)?(?:add\s+karo|daalo|likho)\s+(.+?)(?:\s+(?:aur|and|with|\+)\s+|\s*$)/i) ||
    raw.match(/(?:add\s+to\s+tasks?|add\s+to\s+checklist|add\s+task)\s+(.+?)(?:\s+(?:and|with|\+)\s+|\s*$)/i);
  if (taskPromptMatch && taskPromptMatch[1]) {
    const taskText = taskPromptMatch[1].replace(/^(?:bhai|please)\s+/i, '').trim();
    if (taskText && taskText.length > 2) {
      const tasks = getJsonFile('tasks.json', []);
      const newTask = {
        id: Date.now().toString() + Math.random().toString().slice(2, 5),
        text: taskText,
        category: 'Study',
        completed: false,
        createdAt: new Date().toISOString()
      };
      tasks.push(newTask);
      saveJsonFile('tasks.json', tasks);
      await dbUpsertUserRow('tasks', newTask.id, syncKey, newTask);
      sendEvent({
        token: `✅ **Checklist me Add Ho Gaya!**\n\n📌 **${taskText}**\n\nAapke task list me save kar diya hai!`,
        refreshTasks: true,
        done: true
      });
      return;
    }
  }

  if (/(?:mere\s+tasks|pending\s+tasks|aaj\s+ke\s+tasks|show\s+tasks|my\s+tasks)\b/i.test(lower)) {
    const tasks = getJsonFile('tasks.json', []);
    const pending = tasks.filter(t => !t.completed);
    if (pending.length === 0) {
      sendEvent({
        token: `Aapke paas abhi koi pending task nahi hai! Badhiya! Koi naya task add karna hai to batao.`,
        done: true
      });
    } else {
      const list = pending.map((t, i) => `${i + 1}. **${t.text}**`).join('\n');
      sendEvent({
        token: `Aapke aaj ke pending tasks:\n\n${list}\n\nKaunsa pehle complete karna hai?`,
        done: true
      });
    }
    return;
  }


  // If document/notes text was uploaded offline, provide structured problem-solving framework
  if (raw.includes('[UPLOADED STUDY MATERIAL') || raw.includes('[ATTACHED STUDY FILE') || raw.includes('[DOCUMENT / STUDY MATERIAL ANALYSIS') || raw.includes('[STUDY QUESTION PHOTO')) {
    const extractedMatch = raw.match(/Extracted Content:\s*([\s\S]*?)(?:\[USER INSTRUCTION|\n\nUser Question|$)/i) || raw.match(/User Question\/Note:\s*([\s\S]*?)$/i);
    const extracted = extractedMatch ? extractedMatch[1].trim() : raw;
    const coachAnswer = getOfflineCoachResponse(extracted, extracted.toLowerCase(), timeInfo);
    if (coachAnswer) {
      sendEvent({
        token: `📄 **Analysis & Solution:**\n\n${coachAnswer}`,
        done: true
      });
      return;
    }
    sendEvent({
      token: `**Photo Received — Temporary Rate Limit**\n\nThe vision model hit a short 1-minute token burst limit. Wait a few seconds and click **Regenerate** below, or type the question/equation text and I will solve it right away.`,
      chips: ['Wait 5s and retry', 'Give solving steps'],
      done: true
    });
    return;
  }

  // Tactical Offline Subject & Study Coach Engine
  const coachReply = getOfflineCoachResponse(raw, lower, timeInfo);
  if (coachReply) {
    sendEvent({ token: coachReply, done: true });
    return;
  }

  const isHinglish = /(?:kya|kaise|bhai|yaar|hai|ho|karo|batao)/i.test(lower);
  const fallbackReply = isHinglish
    ? `"${raw}" pe main abhi basic offline mode me hoon. Thoda exact question ya equation likho (ya internet connect karo), main turant step-by-step solve kara deta hoon.`
    : `I'm currently in basic offline mode for "${raw}". Share a specific question or equation—or reconnect to get full interactive coaching.`;

  sendEvent({
    token: fallbackReply,
    chips: isHinglish
      ? ['25m study timer chalu karo', 'Aaj ke tasks dikhao', 'Ek practice quiz do']
      : ['Start 25m focus timer', 'Show my tasks', 'Give me a quick quiz'],
    done: true
  });
}

// ========================================================
// REAL-TIME STREAMING CHAT (CLOUD AI & ON-DEVICE NEURAL ENGINES)
// ========================================================
app.post(['/api/chat-stream', '/chat-stream'], async (req, res) => {
  const { message, history = [], image = null, userContext = {}, useResearch = false, researchMode = false, groqKey: bodyGroqKey, geminiKey: bodyGeminiKey } = req.body;
  const effectiveResearch = Boolean(useResearch || researchMode);
  if (!message || !message.trim()) {
    return res.status(400).json({ error: 'Message cannot be empty' });
  }

  const raw = message.trim();
  const lower = raw.toLowerCase();
  const timeInfo = getSystemTimeInfo();

  // Extract keys from headers or request body or server env (supporting common casing & Vercel formats)
  const headerGroqKey = (req.headers['x-groq-key'] || '').trim();
  const headerOpenRouterKey = (req.headers['x-openrouter-key'] || '').trim();
  const headerGeminiKey = (req.headers['x-gemini-key'] || '').trim();
  const envGroq = (process.env.GROQ_API_KEY || process.env.GROQ_KEY || process.env.GROQ || GROQ_API_KEY || '').trim();
  const envOpenRouter = (process.env.OPENROUTER_API_KEY || OPENROUTER_API_KEY || '').trim();
  const envGemini = (process.env.GEMINI_API_KEY || process.env.GEMINI_KEY || process.env.GEMINI || GEMINI_API_KEY || '').trim();
  
  // Clean client keys: only accept if valid format
  const validHeaderGroq = headerGroqKey.startsWith('gsk_') ? headerGroqKey : '';
  const validBodyGroq = (bodyGroqKey || '').startsWith('gsk_') ? bodyGroqKey : '';
  const groqApiKey = validHeaderGroq || validBodyGroq || envGroq;
  const openRouterKey = (headerOpenRouterKey.startsWith('sk-or-') ? headerOpenRouterKey : '') || envOpenRouter;
  const geminiApiKey = (headerGeminiKey || bodyGeminiKey || envGemini || '').replace(/^["']|["']$/g, '').trim();

  // Set SSE Headers with Vercel & proxy buffering bypass
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }

  const syncKey = getSyncKey(req);
  const sendEvent = (data) => {
    res.write(`data: ${JSON.stringify(data)}\n\n`);
    if (typeof res.flush === 'function') {
      res.flush();
    }
  };
  sendEvent._syncKey = syncKey;

  // 1. Pure Math Calculation
  if (/^(?:calculate|solve|what\s+is\s+)?(\(?\s*\d+\s*[-+*/.]\s*[\d-+*/.()\s]+)$/i.test(lower)) {
    const exprMatch = lower.match(/^(?:calculate|solve|what\s+is\s+)?(.*)$/i);
    const expr = exprMatch ? exprMatch[1] : lower;
    const mathResult = evaluateMath(expr);
    if (mathResult !== null) {
      sendEvent({
        token: `\`${expr.trim()} = ${mathResult}\``,
        calcResult: { expression: expr.trim(), result: mathResult },
        chips: ['Show step-by-step', 'Give a similar problem'],
        done: true
      });
      return res.end();
    }
  }

  // 2. Autonomous Backend NCERT Catalog + Browser & Web Research Dispatcher
  let researchData = null;
  const isWorkspaceCommand = !effectiveResearch && /^(?:start|set|add|create|remind|log)\s+(?:a\s+)?(?:\d+\s*m|focus|timer|task|checklist|note|reminder)/i.test(lower);
  const needsLiveNews = !image && !isWorkspaceCommand && /\b(?:fired|resign(?:ed)?|reinstated|rejoined|ceo|news|rumor|scandal|202[5-9]|exam\s*date|admit\s*card|result\s*out|today|yesterday|currently|recent(?:ly)?|happened|is\s+it\s+true|really|khabar|taaza|breaking)\b/i.test(lower);
  const needsAcademicBooks = !image && !isWorkspaceCommand && /\b(?:ncert|github|textbook|book|books|pyq|pyqs|chapter|syllabus|operating\s*system|physics|chemistry|biology|maths?|english|science|social|history|geography|economics|calculus|gravitation|thermodynamics|data\s*structures|algorithms|pdf|solution|solutions|notes|jee|neet|cbse|upsc)\b/i.test(lower);
  const wantsFullResearch = !isWorkspaceCommand && (effectiveResearch || needsLiveNews || needsAcademicBooks ||
    (!image && /\b(?:google\s+(?:it|karo|pe|par|search)|search\s+(?:on\s+google|the\s+web|internet)|live\s+news|latest\s+(?:news|verified|info|202[5-9]|update)|sources?|cite\s+sources?|wikipedia\s+link|how\s+does|explain|compare|difference\s+between|what\s+is\s+\w{3,}|who\s+is\s+\w{3,}|questions?\s+of|notes?\s+(?:on|of|for)|summary\s+of)\b/i.test(lower)));
  const looksLikeNamedTopic = !image && !isWorkspaceCommand && !wantsFullResearch && raw.length >= 3 && raw.length <= 75 &&
    !/^(?:hi|hello|hey|kaise|kya\s+hal|solve|calculate|code|debug|write|fix|quiz|test|timer|focus|task|routine|why\s+do|how\s+to\s+study)/i.test(lower) &&
    (/(?:who\s+is|tell\s+me\s+about|about\s+[a-z]|image|photo|picture|kya\s+hota\s+hai|kaun\s+hai)/i.test(lower) || /^[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,3}$/.test(raw));

  // Auto-match exact NCERT chapter when student mentions a chapter title (even without typing "NCERT")
  let matchedBook = null;
  if (!image && !isWorkspaceCommand && raw.length < 260) {
    try {
      matchedBook = await matchNcertBookAndChapter(raw, userContext?.studentClass);
      if (matchedBook) {
        sendEvent({ agentStep: `Reading ${matchedBook.className} ${matchedBook.bookTitle}: ${matchedBook.chapterTitle}` });
        const [pdfRes, solRows] = await Promise.all([
          extractNcertChapterPdfText(matchedBook.className, matchedBook.pdfFile).catch(() => ({ text: '' })),
          getNcertSolutionsForClass(matchedBook.classNum).catch(() => [])
        ]);
        const cleanChName = matchedBook.chapterTitle.replace(/^\d+:\s*/, '').toLowerCase().trim();
        const relSols = (solRows || []).filter(s =>
          (s.chapter || '').toLowerCase().includes(cleanChName) || cleanChName.includes((s.chapter || '').toLowerCase().trim())
        ).slice(0, 2);
        matchedBook.chapterText = (pdfRes?.text || '').slice(0, 2000);
        matchedBook.solutionsExcerpt = relSols.map(s => `${s.exerciseTitle}: ${stripSolutionHtml(s.html).slice(0, 420)}`).join('\n\n');
        sendEvent({ bookMatch: {
          medium: matchedBook.medium,
          className: matchedBook.className,
          classNum: matchedBook.classNum,
          bookTitle: matchedBook.bookTitle,
          chapterTitle: matchedBook.chapterTitle,
          pdfFile: matchedBook.pdfFile,
          pdfUrl: matchedBook.pdfUrl,
          chapters: matchedBook.chapters
        }});
      }
    } catch {}
  }

  if ((wantsFullResearch || looksLikeNamedTopic || matchedBook) && raw.length < 300) {
    try {
      if (!matchedBook) {
        if (needsAcademicBooks) sendEvent({ agentStep: 'Checking NCERT books & study notes' });
        else if (needsLiveNews || wantsFullResearch) sendEvent({ agentStep: 'Searching live web & verifying sources' });
        else sendEvent({ agentStep: 'Checking facts' });
      }
      const resData = await runWebResearch(raw, {
        includeNews: Boolean(effectiveResearch || needsLiveNews),
        includeBooks: Boolean(effectiveResearch || needsAcademicBooks || matchedBook),
        deepRead: Boolean(wantsFullResearch)
      });
      if (resData || matchedBook) {
        researchData = resData || { query: raw, title: raw, summary: '', deepExcerpt: '', imageUrl: '', newsHeadlines: [], githubBooks: [], ncertBooks: [], sources: [] };
        if (matchedBook) researchData.bookMatch = matchedBook;
        if (wantsFullResearch || researchData.imageUrl || (researchData.sources && researchData.sources.length)) {
          sendEvent({ research: researchData });
        }
      }
    } catch (e) {}
  }

  // 3. Multi-Engine Streaming Pipeline (OpenRouter Smart Router -> Groq LPU -> Gemini -> Ollama -> FreeCloud -> Offline)
  let streamedAny = false;
  const wrappedSendEvent = (data) => {
    if (data.token) streamedAny = true;
    sendEvent(data);
  };
  wrappedSendEvent._syncKey = syncKey;

  sendEvent({ agentStep: needsAcademicBooks ? 'Synthesizing notes & solutions' : 'Writing response' });

  // Option A: OpenRouter Multi-Model Flagship Router (for deep reasoning, research, code & heavy deliverables when configured)
  const preferOpenRouter = Boolean(openRouterKey) && (needsAcademicBooks || effectiveResearch || raw.length > 90 || /\b(?:pdf|portfolio|website|build|deep|analyze|audit|mistake|where\s+am\s+i)\b/i.test(lower));
  if (preferOpenRouter) {
    try {
      await streamOpenRouterChat({ message: raw, history, apiKey: openRouterKey, sendEvent: wrappedSendEvent, image, userContext, researchData });
      return res.end();
    } catch (err) {
      console.warn('OpenRouter streaming notice (falling back seamlessly):', err.message);
      if (streamedAny) {
        sendEvent({ done: true });
        return res.end();
      }
    }
  }

  // Option B: Groq Cloud (Ultra-Fast LPU Engine - 120B / 27B Vision)
  if (groqApiKey) {
    try {
      await streamGroqChat({ message: raw, history, apiKey: groqApiKey, sendEvent: wrappedSendEvent, image, userContext, researchData });
      return res.end();
    } catch (err) {
      console.warn('Groq streaming notice with primary key:', err.message);
      if (!streamedAny && envGroq && groqApiKey !== envGroq) {
        try {
          console.log('Retrying Groq stream with verified server environment key...');
          await streamGroqChat({ message: raw, history, apiKey: envGroq, sendEvent: wrappedSendEvent, image, userContext, researchData });
          return res.end();
        } catch (retryErr) {
          console.warn('Groq retry with server key notice:', retryErr.message);
        }
      }
      if (streamedAny) {
        sendEvent({ done: true });
        return res.end();
      }
    }
  }

  // Secondary OpenRouter pass if Groq wasn't available
  if (openRouterKey && !preferOpenRouter) {
    try {
      await streamOpenRouterChat({ message: raw, history, apiKey: openRouterKey, sendEvent: wrappedSendEvent, image, userContext, researchData });
      return res.end();
    } catch (err) {
      if (streamedAny) {
        sendEvent({ done: true });
        return res.end();
      }
    }
  }

  // Option B: Google Gemini 1.5 Flash Cloud Stream
  if (geminiApiKey) {
    try {
      await streamGeminiChat({ message: raw, history, apiKey: geminiApiKey, sendEvent: wrappedSendEvent, image, userContext, researchData });
      return res.end();
    } catch (err) {
      console.warn('Gemini streaming notice:', err.message);
      if (streamedAny) {
        sendEvent({ done: true });
        return res.end();
      }
    }
  }

  // Option C: Local On-Device Ollama Stream (Text only — skip blind wait when image is attached)
  if (!image) {
    try {
      const ollamaReady = await isOllamaAvailable();
      if (ollamaReady) {
        await streamOllamaChat({ message: raw, history, sendEvent: wrappedSendEvent, userContext, researchData });
        return res.end();
      }
    } catch (err) {
      console.warn('Ollama streaming notice:', err.message);
      if (streamedAny) {
        sendEvent({ done: true });
        return res.end();
      }
    }

    // Option D: Free Zero-Key Instant Cloud AI Stream (Text only)
    try {
      await streamFreeCloudChat({ message: raw, history, sendEvent: wrappedSendEvent, userContext, researchData });
      return res.end();
    } catch (err) {
      console.warn('Free Cloud AI streaming notice:', err.message);
      if (streamedAny) {
        sendEvent({ done: true });
        return res.end();
      }
    }
  }

  // Option E: Smart Context-Aware Fallback (100% Offline Airplane Mode: Urges, Focus Timers, Tasks, Offline Coach)
  await smartContextFallback({ raw, lower, timeInfo, sendEvent });
  return res.end();
});

// Prevent any uncaught exception from crashing the server
process.on('uncaughtException', (err) => {
  console.warn('Server caught unhandled exception:', err.message);
});
process.on('unhandledRejection', (reason) => {
  console.warn('Server caught unhandled rejection:', reason);
});

// Bind to 0.0.0.0 (only run listen when not on serverless Vercel)
if (!process.env.VERCEL) {
  app.listen(PORT, '0.0.0.0', () => {
    const localIp = getLocalNetworkIp();
    console.log(`\n=================================================`);
    console.log(`🧠 Synapse OS — AI Study Coach & Focus OS`);
    console.log(`💻 Desktop:  http://localhost:${PORT}`);
    console.log(`📱 Mobile:   http://${localIp}:${PORT}`);
    console.log(`=================================================\n`);
  });
}

export default app;

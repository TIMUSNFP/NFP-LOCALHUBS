// routes/settings.js — public read of platform settings (which forms are open),
// plus the automatic edition rotation.
const express = require('express');
const db = require('../db');

const router = express.Router();

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];

// Today's calendar date in India (YYYY-MM-DD), whatever timezone the server runs in.
function todayIST() {
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

function parseSchedule(raw) {
  try {
    const list = JSON.parse(raw || '[]');
    return Array.isArray(list)
      ? [...new Set(list.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))].sort()
      : [];
  } catch (e) {
    return [];
  }
}

async function readSettingsMap() {
  const rows = await db.all('SELECT key, value FROM settings');
  const map = {};
  rows.forEach((r) => {
    map[r.key] = r.value;
  });
  return map;
}

// Automatic rotation. When auto-rotate is on and the active edition's event date is in
// the past (the day AFTER the event, India time), start the next edition: the next date in
// the schedule becomes the active edition's date and both public forms open. Mirrors the
// admin "Start New Edition" button, minus the typing. Returns true if it rotated.
async function rotateOnce(map) {
  if (map.auto_rotate !== 'true') return false;
  const schedule = parseSchedule(map.edition_schedule);
  if (!schedule.length) return false;

  const active = parseInt(map.active_edition || '1', 10);
  const current = await db.get('SELECT * FROM editions WHERE edition = $1', [active]);
  if (!current || !current.event_date) return false;
  if (todayIST() <= current.event_date) return false;      // event day itself stays open

  const nextDate = schedule.find((d) => d > current.event_date);
  if (!nextDate) return false;                              // schedule exhausted: add dates in admin

  // Claim the rotation atomically so two simultaneous requests cannot both advance it.
  await db.run(
    `INSERT INTO settings (key, value) VALUES ('active_edition', $1) ON CONFLICT (key) DO NOTHING`,
    [String(active)]
  );
  const claim = await db.run(
    `UPDATE settings SET value = $1 WHERE key = 'active_edition' AND value = $2`,
    [String(active + 1), String(active)]
  );
  if (claim.rowCount !== 1) return false;                   // someone else just did it

  const [y, m] = nextDate.split('-').map(Number);
  await db.run(
    `INSERT INTO editions (edition, theme_title, theme_tagline, event_date, event_time_start, event_time_end)
     VALUES ($1, $2, NULL, $3, $4, $5)
     ON CONFLICT (edition) DO UPDATE SET
       theme_title = EXCLUDED.theme_title,
       event_date = EXCLUDED.event_date,
       event_time_start = EXCLUDED.event_time_start,
       event_time_end = EXCLUDED.event_time_end`,
    [active + 1, `NFP Circle – ${MONTH_NAMES[m - 1]} ${y}`, nextDate, current.event_time_start, current.event_time_end]
  );
  for (const key of ['hub_form_open', 'participant_form_open']) {
    await db.run(
      `INSERT INTO settings (key, value) VALUES ($1, 'true')
       ON CONFLICT (key) DO UPDATE SET value = 'true'`,
      [key]
    );
  }
  console.log(`[settings] auto-rotated to edition ${active + 1} (${nextDate}); forms opened.`);
  return true;
}

// Reads the settings table into a { hubFormOpen, participantFormOpen, activeEdition, ... }
// shape. Anything other than the literal 'false' is treated as open (fail-open).
// activeEdition defaults to 1 if never set (matches the DB column's own DEFAULT 1).
// Every public form and submission reads through here, so this is also where a due
// auto-rotation gets applied: no cron job needed.
async function readFormSettings() {
  let map = await readSettingsMap();
  try {
    for (let i = 0; i < 6 && (await rotateOnce(map)); i += 1) map = await readSettingsMap();
  } catch (e) {
    console.error('[settings] auto-rotate failed:', e.message);   // never break the page over this
  }
  const schedule = parseSchedule(map.edition_schedule);
  const today = todayIST();
  return {
    hubFormOpen: map.hub_form_open !== 'false',
    participantFormOpen: map.participant_form_open !== 'false',
    activeEdition: parseInt(map.active_edition || '1', 10),
    autoRotate: map.auto_rotate === 'true',
    schedule,
    upcomingDates: schedule.filter((d) => d >= today),
  };
}

// GET /api/settings — public. Used by the participant + hub-leader pages.
// Includes the active edition's event date (not just its number) so those
// static pages can render date-dependent copy (e.g. the hosting-frequency
// option "Only host on <date>") without needing an authenticated endpoint.
router.get('/', async (req, res) => {
  const settings = await readFormSettings();
  const edition = await db.get(
    'SELECT event_date FROM editions WHERE edition = $1',
    [settings.activeEdition]
  );
  res.json({ ...settings, activeEditionEventDate: edition ? edition.event_date : null });
});

module.exports = router;
module.exports.readFormSettings = readFormSettings;
module.exports.rotateOnce = rotateOnce;
module.exports.parseSchedule = parseSchedule;

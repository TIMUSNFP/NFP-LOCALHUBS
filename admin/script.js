/* ══════════════════════════════════════════════════════
   NFP Circles — Admin Portal JavaScript
   Features: Backend-authenticated admin login, hub & participant
             management (approve/reject/cancel/reinstate), search/filter,
             CSV export, analytics, toasts, modals.
══════════════════════════════════════════════════════ */

'use strict';

// ═══════════════════ API CONFIG ═══════════════════
// Empty string = same origin (pages + API share one domain on Vercel; no CORS).
// For local testing against the backend, set this to e.g. 'http://localhost:4000'.
const API_BASE  = '';
const TOKEN_KEY = 'nfp_admin_token';

// ═══════════════════ STATE ═══════════════════
let currentFilter   = 'all';
let currentPFilter   = 'all';
let pendingRegId     = null;
let allHubs          = [];
let allParticipants  = [];
let trendMode        = 'day';
let trendModeP       = 'day'; // Registrations Over Time (Participants) — independent of the Applications toggle
let analyticsRangeDays = null; // null = All Time, otherwise 7/30/90 — global filter for the whole Analytics tab
let lowParticipantThreshold = 3; // "Circles with ≤N Participants" filter under Supply vs Demand by City
let selectedHubIds   = new Set(); // bulk-select state for the Applications table
let pendingBulkAction = null;     // { ids, status } awaiting confirm-modal approval
let selectedParticipantIds = new Set(); // bulk-select state for the Participants table
let pendingBulkActionP     = null;      // { ids, status } awaiting confirm-modal approval
let editionsList     = [1];  // every known edition, from GET /api/admin/editions
let editionDetails   = {};   // { [edition]: { themeTitle, themeTagline, eventDate, eventTimeStart, eventTimeEnd } }
let analyticsViewEdition = null; // null until first Analytics load, then defaults to the active edition (not "All") — independent of the Applications/Registrations "Viewing" filters
let analyticsHubs = [];
let analyticsParticipants = [];
let hubViewEdition    = null; // edition currently shown on the Applications tab (null until loaded)
let partViewEdition   = null; // edition currently shown on the Registrations tab (null until loaded)

// Per-edition caches so re-switching the "Viewing" dropdown back to an
// edition you've already loaded renders instantly instead of paying for
// another round trip to the (connection-limited, 3-max-pool) Supabase
// pooler every single time. Populated as a side effect of loadHubs() /
// loadParticipants() / loadAnalyticsHubs() / loadAnalyticsParticipants(), so
// every one of their ~15 call sites keeps working unchanged — this is purely
// additive. The *EditionFilterChange handlers below are the only callers
// that consult the cache before fetching; everywhere else keeps fetching
// fresh (correct after any action that mutates data) and just warms the
// cache for later. Each loadX() only writes its global (allHubs, etc.) when
// the view it was fetched for is still the one showing, so a stale response
// from an edition the admin has since switched away from can't clobber it.
const hubsCache = new Map();
const participantsCache = new Map();
const analyticsHubsCache = new Map();
const analyticsParticipantsCache = new Map();
function editionCacheKey(v) { return v == null ? '__all__' : String(v); }

function setTableLoading(outerId, isLoading) {
    const el = document.getElementById(outerId);
    if (el) el.classList.toggle('is-loading', isLoading);
}

// ═══════════════════ INIT ═══════════════════
document.addEventListener('DOMContentLoaded', () => {
    handleNavbarScroll();
    checkAdminSession();
    initTableScrollFade();
    initHubColumnFilters();
    initParticipantColumnFilters();
});

function handleNavbarScroll() {
    const navbar = document.getElementById('navbar');
    if (!navbar) return;
    window.addEventListener('scroll', () => {
        navbar.classList.toggle('scrolled', window.scrollY > 20);
    });
}

// ═══════════════════ PAGE NAVIGATION ═══════════════════
function showSection(id) {
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    const target = document.getElementById(id);
    if (target) {
        target.classList.add('active');
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    if (id === 'adminDashboard') {
        updateDashboard();
    }
}

// ═══════════════════ VALIDATION HELPERS ═══════════════════
function isValidEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function setErr(id, msg) {
    const el = document.getElementById(id);
    if (el) el.textContent = msg;
    const inputId = id.replace('Err', '');
    const input   = document.getElementById(inputId);
    if (input) input.classList.toggle('error', !!msg);
}

function clearErr(id) {
    const el = document.getElementById(id);
    if (el) el.textContent = '';
    const inputId = id.replace('Err', '');
    const input   = document.getElementById(inputId);
    if (input) input.classList.remove('error');
}

function formatDate(date) {
    const d = new Date(date);
    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function escHtml(str) {
    if (str == null) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

// ═══════════════════ AUTH'D FETCH HELPER ═══════════════════
function getToken() {
    return sessionStorage.getItem(TOKEN_KEY);
}

async function adminFetch(url, options = {}) {
    const token = getToken();
    const headers = Object.assign({}, options.headers, {
        'Authorization': `Bearer ${token}`,
    });
    const res = await fetch(url, Object.assign({}, options, { headers }));
    if (res.status === 401) {
        sessionStorage.removeItem(TOKEN_KEY);
        showSection('adminLogin');
        showToast('Your session has expired. Please sign in again.', 'error');
        throw new Error('Unauthorized');
    }
    return res;
}

// ═══════════════════ ADMIN AUTH ═══════════════════
async function adminLogin() {
    const emailEl = document.getElementById('adminEmail');
    const passEl  = document.getElementById('adminPassword');
    const email   = emailEl.value.trim();
    const pass    = passEl.value;
    clearErr('adminEmailErr');
    clearErr('adminPasswordErr');
    let valid = true;
    if (!email) { setErr('adminEmailErr', 'Email is required.'); valid = false; }
    else if (!isValidEmail(email)) { setErr('adminEmailErr', 'Enter a valid email address.'); valid = false; }
    if (!pass) { setErr('adminPasswordErr', 'Password is required.'); valid = false; }
    if (!valid) return;

    try {
        const res = await fetch(`${API_BASE}/api/admin/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, password: pass }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.token) {
            sessionStorage.setItem(TOKEN_KEY, data.token);
            showSection('adminDashboard');
            updateDashboard();
            showToast('Welcome back, Admin!', 'success');
        } else {
            setErr('adminPasswordErr', data.error || 'Incorrect email or password. Please try again.');
            passEl.value = '';
            passEl.focus();
            showToast('Login failed. Check your credentials.', 'error');
        }
    } catch (e) {
        showToast('Could not reach the server. Please try again later.', 'error');
    }
}

function adminLogout() {
    openConfirmModal(
        'Sign Out',
        'Are you sure you want to sign out of the admin portal?',
        '🚪',
        () => {
            sessionStorage.removeItem(TOKEN_KEY);
            closeConfirmModal();
            showSection('adminLogin');
            showToast('You have been signed out.', 'info');
        }
    );
}

function checkAdminSession() {
    if (getToken()) {
        showSection('adminDashboard');
    } else {
        showSection('adminLogin');
    }
}

function togglePassword() {
    const passEl = document.getElementById('adminPassword');
    const showing = passEl.type === 'password';
    passEl.type = showing ? 'text' : 'password';
    const btn = document.getElementById('pwToggleBtn');
    if (btn) {
        btn.querySelector('use').setAttribute('href', showing ? '#icon-eye-off' : '#icon-eye');
        btn.setAttribute('aria-label', showing ? 'Hide password' : 'Show password');
    }
}

// ═══════════════════ FORM OPEN/CLOSE SETTINGS ═══════════════════
let formSettings = { hubFormOpen: true, participantFormOpen: true, activeEdition: 1 };

async function loadSettings() {
    try {
        const res = await fetch(`${API_BASE}/api/settings`);
        if (res.ok) { formSettings = await res.json(); renderFormToggles(); }
    } catch (e) { /* leave defaults */ }
}

function renderFormToggles() {
    const hb = document.getElementById('hubFormToggle');
    if (hb) {
        hb.innerHTML = formSettings.hubFormOpen
            ? '<span class="icon-dot on"></span> Applications Open — Close Form'
            : '<span class="icon-dot off"></span> Applications Closed — Open Form';
        hb.style.background = formSettings.hubFormOpen ? '' : 'var(--danger)';
        hb.style.color = formSettings.hubFormOpen ? '' : 'var(--white)';
    }
    const pb = document.getElementById('participantFormToggle');
    if (pb) {
        pb.innerHTML = formSettings.participantFormOpen
            ? '<span class="icon-dot on"></span> Registrations Open — Close Form'
            : '<span class="icon-dot off"></span> Registrations Closed — Open Form';
        pb.style.background = formSettings.participantFormOpen ? '' : 'var(--danger)';
        pb.style.color = formSettings.participantFormOpen ? '' : 'var(--white)';
    }
}

async function patchSettings(payload) {
    try {
        const res = await adminFetch(`${API_BASE}/api/admin/settings`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
        if (!res.ok) { showToast('Could not update form status.', 'error'); return false; }
        formSettings = await res.json();
        renderFormToggles();
        return true;
    } catch (e) {
        if (e.message !== 'Unauthorized') showToast('Could not reach the server.', 'error');
        return false;
    }
}

function toggleHubForm() {
    const next = !formSettings.hubFormOpen;
    openConfirmModal(
        next ? 'Open Applications' : 'Close Applications',
        next
            ? 'Re-open the Hub Leader application form so people can apply again?'
            : 'Close the Hub Leader application form? New applications will be blocked until you re-open it.',
        next ? '🟢' : '🔴',
        async () => {
            closeConfirmModal();
            const ok = await patchSettings({ hubFormOpen: next });
            if (ok) showToast(next ? 'Hub Leader applications are now OPEN.' : 'Hub Leader applications are now CLOSED.', next ? 'success' : 'warning');
        },
        next ? 'Open Form' : 'Close Form',
        !next
    );
}

function toggleParticipantForm() {
    const next = !formSettings.participantFormOpen;
    openConfirmModal(
        next ? 'Open Registrations' : 'Close Registrations',
        next
            ? 'Re-open Circle registrations so members can join again?'
            : 'Close Circle registrations? Members will be able to browse Circles but not join until you re-open it.',
        next ? '🟢' : '🔴',
        async () => {
            closeConfirmModal();
            const ok = await patchSettings({ participantFormOpen: next });
            if (ok) showToast(next ? 'Circle registrations are now OPEN.' : 'Circle registrations are now CLOSED.', next ? 'success' : 'warning');
        },
        next ? 'Open Form' : 'Close Form',
        !next
    );
}

// ═══════════════════ EDITIONS ═══════════════════
// The edition view-filter (which edition you're browsing) and the active
// edition (what new public submissions get tagged with) are deliberately
// separate controls — switching what you're looking at must never change
// where new sign-ups land. The view-filter defaults to "All Editions" (not
// the active edition) — right after moving to a new edition, hardly anything
// has been carried into it yet, and defaulting the view there would make an
// admin's existing applications/registrations look like they vanished.
async function loadEditions() {
    renderEditionControls(); // paint immediately with whatever we already have, so the selects are never left empty
    try {
        const res = await adminFetch(`${API_BASE}/api/admin/editions`);
        if (!res.ok) return;
        const data = await res.json();
        editionsList = data.editions && data.editions.length ? data.editions : editionsList;
        editionDetails = data.details || editionDetails;
        renderEditionControls();
    } catch (e) {
        if (e.message !== 'Unauthorized') { /* non-critical — dropdowns keep showing their last-known options */ }
    }
}

// Single view-filter dropdown, shared shape for both tabs. The currently
// active edition is marked inline (" — Active") instead of living in its own
// control — the only way to change the active edition is Start New Edition
// below, never by picking a value here.
function renderEditionControls() {
    const viewOptions = (selected) => {
        const allOpt = `<option value="" ${selected === null ? 'selected' : ''}>All Editions</option>`;
        const eds = editionsList
            .map(e => {
                const label = `Edition ${e}${e === formSettings.activeEdition ? ' — Active' : ''}`;
                return `<option value="${e}" ${e === selected ? 'selected' : ''}>${label}</option>`;
            })
            .join('');
        return allOpt + eds;
    };
    const hubSel = document.getElementById('hubEditionFilter');
    if (hubSel) hubSel.innerHTML = viewOptions(hubViewEdition);
    const partSel = document.getElementById('partEditionFilter');
    if (partSel) partSel.innerHTML = viewOptions(partViewEdition);
    // Analytics defaults to the active edition specifically (not "All
    // Editions") the first time it's shown — set once here, not re-defaulted
    // on every settings refresh, so a deliberate switch to another edition
    // or to "All Editions" sticks for the rest of the session.
    if (analyticsViewEdition === null) analyticsViewEdition = formSettings.activeEdition;
    const analyticsSel = document.getElementById('analyticsEditionFilter');
    if (analyticsSel) analyticsSel.innerHTML = viewOptions(analyticsViewEdition);
    const startBtn = document.getElementById('startEditionBtn');
    if (startBtn) startBtn.textContent = `Start Edition ${formSettings.activeEdition + 1}`;
}

async function onHubEditionFilterChange(value) {
    hubViewEdition = value === '' ? null : parseInt(value, 10);
    clearHubSelection();
    const cached = hubsCache.get(editionCacheKey(hubViewEdition));
    if (cached) {
        // Render what we already have instantly, then quietly re-check the
        // server in the background in case it's changed since we last saw it.
        allHubs = cached;
        refreshHubViews();
        loadHubs().then(refreshHubViews);
    } else {
        setTableLoading('hubTableOuter', true);
        await loadHubs();
        setTableLoading('hubTableOuter', false);
        refreshHubViews();
    }
}

async function onPartEditionFilterChange(value) {
    partViewEdition = value === '' ? null : parseInt(value, 10);
    clearParticipantSelection();
    const cached = participantsCache.get(editionCacheKey(partViewEdition));
    if (cached) {
        allParticipants = cached;
        updateParticipantStats();
        applyParticipantFilters();
        loadParticipants().then(() => { updateParticipantStats(); applyParticipantFilters(); });
    } else {
        setTableLoading('partTableOuter', true);
        await loadParticipants();
        setTableLoading('partTableOuter', false);
        updateParticipantStats();
        applyParticipantFilters();
    }
}

// Analytics reads from its own analyticsHubs/analyticsParticipants — kept
// separate from allHubs/allParticipants (the Applications/Registrations
// tabs' own data) so switching what those two tabs are viewing never changes
// what Analytics is showing, and vice versa.
async function loadAnalyticsHubs() {
    const requestEdition = analyticsViewEdition;
    try {
        const qs = requestEdition != null ? `?edition=${requestEdition}` : '';
        const res = await adminFetch(`${API_BASE}/api/admin/hubs${qs}`);
        if (!res.ok) { showToast('Failed to load analytics data.', 'error'); return; }
        const data = await res.json();
        analyticsHubsCache.set(editionCacheKey(requestEdition), data);
        if (analyticsViewEdition === requestEdition) analyticsHubs = data;
    } catch (e) {
        if (e.message !== 'Unauthorized') showToast('Could not reach the server.', 'error');
    }
}

async function loadAnalyticsParticipants() {
    const requestEdition = analyticsViewEdition;
    try {
        const qs = requestEdition != null ? `?edition=${requestEdition}` : '';
        const res = await adminFetch(`${API_BASE}/api/admin/participants${qs}`);
        if (!res.ok) { showToast('Failed to load analytics data.', 'error'); return; }
        const data = await res.json();
        analyticsParticipantsCache.set(editionCacheKey(requestEdition), data);
        if (analyticsViewEdition === requestEdition) analyticsParticipants = data;
    } catch (e) {
        if (e.message !== 'Unauthorized') showToast('Could not reach the server.', 'error');
    }
}

async function onAnalyticsEditionFilterChange(value) {
    analyticsViewEdition = value === '' ? null : parseInt(value, 10);
    const key = editionCacheKey(analyticsViewEdition);
    const cachedHubs = analyticsHubsCache.get(key);
    const cachedParts = analyticsParticipantsCache.get(key);
    if (cachedHubs && cachedParts) {
        analyticsHubs = cachedHubs;
        analyticsParticipants = cachedParts;
        renderAnalytics();
        Promise.all([loadAnalyticsHubs(), loadAnalyticsParticipants()]).then(renderAnalytics);
    } else {
        await Promise.all([loadAnalyticsHubs(), loadAnalyticsParticipants()]);
        renderAnalytics();
    }
}

// ═══════════════════ START NEW EDITION / EDIT EDITION DETAILS ═══════════════════
// Starting an edition captures its theme + event date/time right at the
// moment you decide to advance — the one moment you're already deciding
// what's changing — and every edition-aware email (approval, confirmation,
// roster, reminders, etc) pulls its date/theme from here instead of a
// hardcoded string. Deliberately does NOT carry any circles or participants
// forward — leaders who want to continue are moved individually (or via
// bulk-select) with the existing "Move to Next Edition" action once you've
// confirmed which of them are actually still in.
function editionDetailsFormHtml(prefill, submitFn, submitLabel, introHtml) {
    const p = prefill || {};
    return `
        ${introHtml ? `<p style="color:var(--muted);font-size:14px;margin-bottom:16px">${introHtml}</p>` : ''}
        <div class="detail-item">
            <label>Theme Title</label>
            <input type="text" id="editionThemeTitle" class="form-input" placeholder="e.g. Team Management" value="${escHtml(p.themeTitle || '')}">
        </div>
        <div class="detail-item">
            <label>Theme Tagline (optional)</label>
            <input type="text" id="editionThemeTagline" class="form-input" placeholder="e.g. Come with challenges. Leave with solutions." value="${escHtml(p.themeTagline || '')}">
        </div>
        <div class="detail-item">
            <label>Event Date</label>
            <input type="date" id="editionEventDate" class="form-input" value="${p.eventDate || ''}">
        </div>
        <div class="detail-item">
            <label>Start Time</label>
            <input type="text" id="editionTimeStart" class="form-input" placeholder="e.g. 4:00 PM" value="${escHtml(p.eventTimeStart || '')}">
        </div>
        <div class="detail-item">
            <label>End Time</label>
            <input type="text" id="editionTimeEnd" class="form-input" placeholder="e.g. 7:30 PM" value="${escHtml(p.eventTimeEnd || '')}">
        </div>
        <div class="modal-btns">
            <button class="btn-outline" onclick="closeDetailsModal()">Cancel</button>
            <button class="btn-primary" onclick="${submitFn}()">${submitLabel}</button>
        </div>
    `;
}

function readEditionDetailsForm() {
    return {
        themeTitle: (document.getElementById('editionThemeTitle').value || '').trim(),
        themeTagline: (document.getElementById('editionThemeTagline').value || '').trim(),
        eventDate: document.getElementById('editionEventDate').value,
        eventTimeStart: (document.getElementById('editionTimeStart').value || '').trim(),
        eventTimeEnd: (document.getElementById('editionTimeEnd').value || '').trim(),
    };
}

function openStartEditionModal() {
    const next = formSettings.activeEdition + 1;
    const titleEl = document.getElementById('detailsTitle');
    if (titleEl) titleEl.textContent = `Start Edition ${next}`;
    const content = document.getElementById('detailsContent');
    // Pre-fill with the outgoing edition's details as a starting point — edit
    // whatever's changing (theme, date, times) before confirming.
    content.innerHTML = editionDetailsFormHtml(
        editionDetails[formSettings.activeEdition],
        'submitStartEdition',
        `Start Edition ${next}`,
        `<strong>Nothing carries over automatically</strong> — existing circles stay in Edition ${formSettings.activeEdition} until you individually move each one forward with "Move to Next Edition." Until you move at least one, the public site shows no Circles to join for the new edition.`
    );
    openDetailsOverlay();
}

async function submitStartEdition() {
    const fields = readEditionDetailsForm();
    if (!fields.themeTitle || !fields.eventDate || !fields.eventTimeStart || !fields.eventTimeEnd) {
        showToast('Theme title, event date, start time, and end time are all required.', 'error');
        return;
    }
    try {
        const res = await adminFetch(`${API_BASE}/api/admin/editions/start`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(fields),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) { showToast(data.error || 'Could not start the new edition.', 'error'); return; }

        formSettings.activeEdition = data.activeEdition;
        closeDetailsModal();
        showToast(`Edition ${data.edition} is now active.`, 'success');

        // Switch both tabs' view to the freshly-started (empty) edition, so the
        // table visibly clears instead of still showing the outgoing edition's
        // data under "All Editions." Switch back manually to move leaders forward.
        hubViewEdition = data.edition;
        partViewEdition = data.edition;
        clearHubSelection();
        clearParticipantSelection();
        await loadEditions();
        await Promise.all([loadHubs(), loadParticipants()]);
        refreshHubViews();
        updateParticipantStats();
        applyParticipantFilters();
    } catch (e) {
        if (e.message !== 'Unauthorized') showToast('Could not reach the server.', 'error');
    }
}

// ═══════════════════ EDITION SCHEDULE (AUTO-ROTATION) ═══════════════════
// A list of upcoming Circle dates. With auto-rotate on, the day AFTER the active edition's
// event the server starts the next edition for the next date in this list and opens both
// registration forms (see rotateOnce in backend/routes/settings.js). Nothing to run or schedule.
const DEFAULT_SCHEDULE = ['2027-04-28', '2027-07-28', '2027-10-27'];
const SCHEDULE_MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
let scheduleDraft = [];
let scheduleAuto = true;

function isoAddDays(iso, n) {
    const d = new Date(iso + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
}
function prettyIso(iso) {
    const d = new Date(iso + 'T00:00:00Z');
    if (Number.isNaN(d.getTime())) return iso;
    return `${d.toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })} ${d.getUTCDate()} ${SCHEDULE_MONTHS_LONG[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
function lastWednesdayIso(year, monthIdx) {
    const d = new Date(Date.UTC(year, monthIdx + 1, 0));
    while (d.getUTCDay() !== 3) d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().slice(0, 10);
}

function openScheduleModal() {
    const saved = formSettings.schedule || [];
    scheduleDraft = saved.length ? [...saved] : [...DEFAULT_SCHEDULE];
    scheduleAuto = saved.length ? !!formSettings.autoRotate : true;   // first time: suggest ON
    const titleEl = document.getElementById('detailsTitle');
    if (titleEl) titleEl.textContent = 'Edition Schedule';
    renderScheduleModal();
    openDetailsOverlay();
}

function renderScheduleModal() {
    const active = formSettings.activeEdition;
    const cur = (editionDetails[active] || {}).eventDate;
    const dates = scheduleDraft.filter(Boolean).sort();
    let status = '';
    if (!scheduleAuto) status = 'Auto-rotate is OFF. You start each edition yourself with "Start New Edition".';
    else if (!cur) status = `Set Edition ${active}'s event date (Edit Edition Details) so the next one knows when to open.`;
    else {
        const next = dates.find(d => d > cur);
        status = next
            ? `Edition ${active} is on <strong>${prettyIso(cur)}</strong>. On <strong>${prettyIso(isoAddDays(cur, 1))}</strong>, Edition ${active + 1} (<strong>${prettyIso(next)}</strong>) opens automatically for Circle Leaders and Participants.`
            : `Edition ${active} is on <strong>${prettyIso(cur)}</strong>, and no later date is scheduled, so nothing will open after it. Add more dates below.`;
    }
    const rows = scheduleDraft.map((d, i) => `
        <div style="display:flex;gap:10px;align-items:center;margin-bottom:8px">
            <input type="date" class="form-input" style="flex:1" value="${escHtml(d)}" onchange="scheduleDraft[${i}]=this.value;renderScheduleModal()">
            <span style="min-width:140px;font-size:13px;color:var(--muted)">${d ? prettyIso(d) : ''}</span>
            <button class="act-btn act-reject" type="button" onclick="scheduleDraft.splice(${i},1);renderScheduleModal()" aria-label="Remove date">Remove</button>
        </div>`).join('');
    document.getElementById('detailsContent').innerHTML = `
        <label style="display:flex;gap:10px;align-items:center;font-weight:700;margin-bottom:10px;cursor:pointer">
            <input type="checkbox" ${scheduleAuto ? 'checked' : ''} onchange="scheduleAuto=this.checked;renderScheduleModal()">
            Auto-open registration for the next date, the day after each event
        </label>
        <p style="color:var(--muted);font-size:14px;margin-bottom:16px">${status}</p>
        <div class="detail-item"><label>Circle dates</label>${rows || '<p style="color:var(--muted);font-size:14px">No dates yet.</p>'}</div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:6px">
            <button class="btn-outline btn-sm" type="button" onclick="scheduleDraft.push('');renderScheduleModal()">+ Add date</button>
            <button class="btn-outline btn-sm" type="button" onclick="addScheduleYear()">+ Add next year (last Wed of Apr, Jul, Oct)</button>
        </div>
        <p style="color:var(--muted);font-size:13px">Each new edition copies the previous start/end times and is titled "NFP Circle – Month Year". Circles do not carry over, so move leaders forward as usual.</p>
        <div class="modal-btns">
            <button class="btn-outline" onclick="closeDetailsModal()">Cancel</button>
            <button class="btn-primary" onclick="submitSchedule()">Save schedule</button>
        </div>`;
}

function addScheduleYear() {
    const years = scheduleDraft.filter(Boolean).map(d => parseInt(d.slice(0, 4), 10));
    const year = years.length ? Math.max(...years) + 1 : new Date().getFullYear();
    [3, 6, 9].forEach(m => scheduleDraft.push(lastWednesdayIso(year, m)));
    renderScheduleModal();
}

async function submitSchedule() {
    const dates = [...new Set(scheduleDraft.filter(Boolean))].sort();
    if (scheduleAuto && !dates.length) { showToast('Add at least one date, or switch auto-rotate off.', 'error'); return; }
    const ok = await patchSettings({ autoRotate: scheduleAuto, schedule: dates });
    if (ok) { closeDetailsModal(); showToast(scheduleAuto ? 'Schedule saved. Registration will open automatically.' : 'Schedule saved (auto-rotate is off).', 'success'); }
}

// Lets the active edition's theme/date be corrected after the fact (e.g. a
// venue date slips) without starting a whole new edition — every mailer that
// hasn't gone out yet for this edition will pick up the change automatically.
function openEditEditionModal() {
    const current = formSettings.activeEdition;
    const titleEl = document.getElementById('detailsTitle');
    if (titleEl) titleEl.textContent = `Edit Edition ${current} Details`;
    const content = document.getElementById('detailsContent');
    content.innerHTML = editionDetailsFormHtml(
        editionDetails[current],
        'submitEditEdition',
        'Save Changes',
        `Updates the theme/date <strong>emails</strong> use for Edition ${current} going forward. Already-sent emails aren't retroactively changed.`
    );
    openDetailsOverlay();
}

async function submitEditEdition() {
    const fields = readEditionDetailsForm();
    if (!fields.themeTitle || !fields.eventDate || !fields.eventTimeStart || !fields.eventTimeEnd) {
        showToast('Theme title, event date, start time, and end time are all required.', 'error');
        return;
    }
    const current = formSettings.activeEdition;
    try {
        const res = await adminFetch(`${API_BASE}/api/admin/editions/${current}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(fields),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) { showToast(data.error || "Could not update this edition's details.", 'error'); return; }
        closeDetailsModal();
        showToast(`Edition ${current}'s details updated.`, 'success');
        await loadEditions();
    } catch (e) {
        if (e.message !== 'Unauthorized') showToast('Could not reach the server.', 'error');
    }
}

// ═══════════════════ DATA LOADING ═══════════════════
async function loadHubs() {
    // Captured up front: if the admin switches "Viewing" again before this
    // request resolves, this response is stale for the tab now showing and
    // must not overwrite allHubs out from under it (it still warms the cache
    // for whichever edition it actually belongs to).
    const requestEdition = hubViewEdition;
    try {
        const qs = requestEdition != null ? `?edition=${requestEdition}` : '';
        const res = await adminFetch(`${API_BASE}/api/admin/hubs${qs}`);
        if (!res.ok) { showToast('Failed to load applications.', 'error'); return; }
        const data = await res.json();
        hubsCache.set(editionCacheKey(requestEdition), data);
        if (hubViewEdition === requestEdition) allHubs = data;
    } catch (e) {
        if (e.message !== 'Unauthorized') showToast('Could not reach the server.', 'error');
    }
}

async function loadParticipants() {
    const requestEdition = partViewEdition;
    try {
        const qs = requestEdition != null ? `?edition=${requestEdition}` : '';
        const res = await adminFetch(`${API_BASE}/api/admin/participants${qs}`);
        if (!res.ok) { showToast('Failed to load participants.', 'error'); return; }
        const data = await res.json();
        participantsCache.set(editionCacheKey(requestEdition), data);
        if (partViewEdition === requestEdition) allParticipants = data;
    } catch (e) {
        if (e.message !== 'Unauthorized') showToast('Could not reach the server.', 'error');
    }
}

// ═══════════════════ ADMIN DASHBOARD ═══════════════════
// updateDashboard() re-runs after nearly every admin action (delete, send
// roster, approve, etc), not just on initial load — so loadEditions() is only
// fetched once per session here. The DB connection pool is deliberately tiny
// (see backend/db.js), and firing an extra query on every single click was
// enough to start timing it out. Actions that actually change the set of
// known editions (Move to Next Edition, Start New Edition) already refresh
// it explicitly themselves.
let editionsLoadedOnce = false;
async function updateDashboard() {
    await loadSettings();
    if (!editionsLoadedOnce) {
        await loadEditions();
        editionsLoadedOnce = true;
    }
    await Promise.all([loadHubs(), loadParticipants()]);
    updateStats();
    applyFilters();
    updateParticipantStats();
    applyParticipantFilters();
    if (document.getElementById('tabAnalytics') && !document.getElementById('tabAnalytics').classList.contains('hidden')) {
        await Promise.all([loadAnalyticsHubs(), loadAnalyticsParticipants()]);
        renderAnalytics();
    }
}

function updateStats() {
    const total    = allHubs.length;
    const pending  = allHubs.filter(r => r.status === 'Pending').length;
    const approved = allHubs.filter(r => r.status === 'Approved').length;
    const rejected = allHubs.filter(r => r.status === 'Rejected').length;
    const merged   = allHubs.filter(r => r.status === 'Merged').length;
    animateCount('statTotal',    total);
    animateCount('statPending',  pending);
    animateCount('statApproved', approved);
    animateCount('statRejected', rejected);

    // Merged circles fold into the surviving circle's count above (they don't
    // add a second entry), so this just makes that explicit rather than
    // leaving anyone to wonder why the number looks "short" by a couple.
    const mergedNote = document.getElementById('statApprovedMergedNote');
    if (mergedNote) mergedNote.textContent = merged > 0 ? `(${approved + merged} without combining)` : '';
}

function animateCount(id, target) {
    const el = document.getElementById(id);
    if (!el) return;
    const start    = parseInt(el.textContent) || 0;
    const duration = 600;
    const step     = Math.ceil(Math.abs(target - start) / (duration / 16));
    let current = start;
    const timer = setInterval(() => {
        current += (target > start ? step : -step);
        if ((target > start && current >= target) || (target <= start && current <= target)) {
            current = target;
            clearInterval(timer);
        }
        el.textContent = current;
    }, 16);
}

// ═══════════════════ ADMIN TAB SWITCHING ═══════════════════
async function showAdminTab(tab, linkEl) {
    document.querySelectorAll('.admin-tab').forEach(t => t.classList.add('hidden'));
    document.querySelectorAll('.sb-link').forEach(l => l.classList.remove('active'));
    const targetTab = document.getElementById('tab' + tab.charAt(0).toUpperCase() + tab.slice(1));
    if (targetTab) targetTab.classList.remove('hidden');
    if (linkEl) linkEl.classList.add('active');
    // Tell a screen reader which tab is open, not just show it in colour.
    document.querySelectorAll('.sb-link').forEach(l => l.removeAttribute('aria-current'));
    if (linkEl) linkEl.setAttribute('aria-current', 'page');
    const title = document.getElementById('adminPageTitle');
    const titleMap = {
        applications: 'Applications', analytics: 'Analytics', participants: 'Participant Registrations',
        returning: 'Returning Participants',
        crmContacts: 'NFP Circle CRM — Contacts', crmCampaigns: 'NFP Circle CRM — Campaigns',
    };
    if (title) title.textContent = titleMap[tab] || (tab.charAt(0).toUpperCase() + tab.slice(1));
    // Refetch fresh data every time a tab is opened — data can change from another
    // browser/site (hub approvals, new participant signups) while this tab sits idle.
    if (tab === 'applications') {
        await loadHubs();
        updateStats();
        applyFilters();
    }
    if (tab === 'analytics') {
        await Promise.all([loadAnalyticsHubs(), loadAnalyticsParticipants()]);
        renderAnalytics();
    }
    if (tab === 'participants') {
        await loadParticipants();
        updateParticipantStats();
        applyParticipantFilters();
    }
    if (tab === 'returning') {
        await loadReturning();
        renderReturning();
    }
    if (tab === 'crmContacts') {
        await loadCrmContacts();
        updateCrmContactStats();
        applyCrmContactFilters();
    }
    if (tab === 'crmCampaigns') {
        await loadCrmCampaigns();
    }
    closeSidebar();
}

// ═══════════════════ COLUMN FILTERS (Excel-style, shared controller) ═══════════════════
// Hubs and Participants each get an Excel-style per-column filter panel:
// click a column header's ▼ to see its unique values and check/uncheck which
// to show. The two tables' filter systems were identical apart from which
// column list, which data set, which value-getter, and which apply-filters
// function they drive — one factory, two instances below. Both instances
// share the single #colFilterPanel element in the DOM (only one is ever
// open at a time), same as before this refactor.
const HUB_FILTER_COLUMNS = [
    { key: 'id',               label: 'Reg. ID' },
    { key: 'fullName',         label: 'Full Name' },
    { key: 'mobile',           label: 'Mobile' },
    { key: 'email',            label: 'Email' },
    { key: 'membership',       label: 'Membership' },
    { key: 'city',             label: 'City' },
    { key: 'area',             label: 'Area' },
    { key: 'address',          label: 'Address' },
    { key: 'venueType',        label: 'Venue' },
    { key: 'capacity',         label: 'Capacity' },
    { key: 'hostedBefore',     label: 'Hosted Before' },
    { key: 'hostingFrequency', label: 'Hosting Frequency' },
    { key: 'submittedAt',      label: 'Date' },
    { key: 'status',           label: 'Status' },
];

const PARTICIPANT_FILTER_COLUMNS = [
    { key: 'id',           label: 'Participant ID' },
    { key: 'fullName',     label: 'Full Name' },
    { key: 'mobile',       label: 'Mobile' },
    { key: 'email',        label: 'Email' },
    { key: 'membership',   label: 'Membership' },
    { key: 'hubLeader',    label: 'Circle Host' },
    { key: 'hubCity',      label: 'Circle City' },
    { key: 'hubArea',      label: 'Circle Area' },
    { key: 'note',         label: 'Note' },
    { key: 'registeredAt', label: 'Registered On' },
    { key: 'status',       label: 'Status' },
];

function positionColumnFilterPanel(btnEl, panel) {
    const rect = btnEl.getBoundingClientRect();
    const panelWidth = 220;
    let left = rect.left;
    if (left + panelWidth > window.innerWidth - 12) left = window.innerWidth - panelWidth - 12;
    panel.style.top  = `${rect.bottom + 6}px`;
    panel.style.left = `${Math.max(12, left)}px`;
}

function filterColumnValueList(query) {
    const q = query.toLowerCase();
    document.querySelectorAll('#cfpList .cfp-item').forEach(item => {
        item.style.display = item.textContent.toLowerCase().includes(q) ? '' : 'none';
    });
}

function toggleAllColumnValues(checked) {
    document.querySelectorAll('#cfpList .cfp-item').forEach(item => {
        if (item.style.display === 'none') return;
        item.querySelector('input').checked = checked;
    });
}

function createColumnFilterController({ headerRowId, columns, dataAttr, dataGetter, getColumnValue, applyFiltersFn, toggleFnName, clearFnName, applyFnName }) {
    const filters = {}; // colKey -> Set of allowed values ("absent" key = no filter on that column)
    let activeCol = null;

    function init() {
        const row = document.getElementById(headerRowId);
        if (!row) return;
        const ths = row.querySelectorAll('th');
        // ths[0] is the bulk-select checkbox column — filterable columns start at index 1.
        columns.forEach((col, i) => {
            const th = ths[i + 1];
            if (!th) return;
            const label = th.textContent.trim();
            th.innerHTML = `<div class="th-inner"><span class="th-label">${label}</span><button type="button" class="col-filter-btn" data-${dataAttr}="${col.key}" onclick="${toggleFnName}(event,'${col.key}')" title="Filter ${label}">&#9660;</button></div>`;
        });
        document.addEventListener('click', (e) => {
            const panel = document.getElementById('colFilterPanel');
            if (!panel || panel.classList.contains('hidden') || activeCol === null) return;
            if (panel.contains(e.target) || e.target.closest('.col-filter-btn')) return;
            close();
        });
        window.addEventListener('resize', () => { if (activeCol !== null) close(); });
    }

    function toggle(evt, colKey) {
        evt.stopPropagation();
        if (activeCol === colKey) { close(); return; }
        open(evt.currentTarget, colKey);
    }

    function open(btnEl, colKey) {
        activeCol = colKey;
        const panel = document.getElementById('colFilterPanel');
        if (!panel) return;

        const uniqueValues = [...new Set(dataGetter().map(r => getColumnValue(r, colKey)))]
            .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
        const selected = filters[colKey]; // Set or undefined (undefined = all selected)

        panel.innerHTML = `
            <div class="cfp-search"><input type="text" placeholder="Search values..." oninput="filterColumnValueList(this.value)" /></div>
            <div class="cfp-selectall"><label><input type="checkbox" id="cfpSelectAll" ${!selected ? 'checked' : ''} onchange="toggleAllColumnValues(this.checked)"> Select All</label></div>
            <div class="cfp-list" id="cfpList">
                ${uniqueValues.map(v => `
                    <label class="cfp-item">
                        <input type="checkbox" value="${escHtml(v)}" ${!selected || selected.has(v) ? 'checked' : ''}>
                        <span>${escHtml(v)}</span>
                    </label>
                `).join('')}
            </div>
            <div class="cfp-actions">
                <button type="button" class="cfp-clear" onclick="${clearFnName}('${colKey}')">Clear</button>
                <button type="button" class="cfp-apply" onclick="${applyFnName}('${colKey}')">Apply</button>
            </div>
        `;

        panel.classList.remove('hidden');
        positionColumnFilterPanel(btnEl, panel);
    }

    function apply(colKey) {
        const checkboxes = document.querySelectorAll('#cfpList .cfp-item input');
        const checkedValues = [...checkboxes].filter(cb => cb.checked).map(cb => cb.value);
        if (checkedValues.length === checkboxes.length) {
            delete filters[colKey]; // everything selected = no filter
        } else {
            filters[colKey] = new Set(checkedValues);
        }
        updateIconStates();
        close();
        applyFiltersFn();
    }

    function clearOne(colKey) {
        delete filters[colKey];
        updateIconStates();
        close();
        applyFiltersFn();
    }

    function updateIconStates() {
        document.querySelectorAll(`.col-filter-btn[data-${dataAttr}]`).forEach(btn => {
            btn.classList.toggle('active', !!filters[btn.getAttribute(`data-${dataAttr}`)]);
        });
    }

    function close() {
        const panel = document.getElementById('colFilterPanel');
        if (panel) panel.classList.add('hidden');
        activeCol = null;
    }

    function applyToRows(rows) {
        Object.keys(filters).forEach(key => {
            const allowed = filters[key];
            if (!allowed || allowed.size === 0) return;
            rows = rows.filter(r => allowed.has(getColumnValue(r, key)));
        });
        return rows;
    }

    return { init, toggle, apply, clearOne, applyToRows };
}

function getHubColumnValue(record, key) {
    if (key === 'submittedAt') return record.submittedAt ? formatDate(record.submittedAt) : '—';
    if (key === 'hostedBefore') return record.hostedBefore === 'Yes' ? 'Yes' : 'No';
    const v = record[key];
    return (v === null || v === undefined || String(v).trim() === '') ? '—' : String(v).trim();
}

const hubColumnFilterController = createColumnFilterController({
    headerRowId: 'hubTableHeaderRow',
    columns: HUB_FILTER_COLUMNS,
    dataAttr: 'col',
    dataGetter: () => allHubs,
    getColumnValue: getHubColumnValue,
    applyFiltersFn: () => applyFilters(),
    toggleFnName: 'toggleColumnFilter',
    clearFnName: 'clearColumnFilter',
    applyFnName: 'applyColumnFilter',
});
function initHubColumnFilters() { hubColumnFilterController.init(); }
function toggleColumnFilter(evt, colKey) { hubColumnFilterController.toggle(evt, colKey); }
function applyColumnFilter(colKey) { hubColumnFilterController.apply(colKey); }
function clearColumnFilter(colKey) { hubColumnFilterController.clearOne(colKey); }
function applyHubColumnFilters(regs) { return hubColumnFilterController.applyToRows(regs); }

function getParticipantColumnValue(record, key) {
    if (key === 'registeredAt') return record.registeredAt ? formatDate(record.registeredAt) : '—';
    const v = record[key];
    return (v === null || v === undefined || String(v).trim() === '') ? '—' : String(v).trim();
}

const participantColumnFilterController = createColumnFilterController({
    headerRowId: 'partTableHeaderRow',
    columns: PARTICIPANT_FILTER_COLUMNS,
    dataAttr: 'colp',
    dataGetter: () => allParticipants,
    getColumnValue: getParticipantColumnValue,
    applyFiltersFn: () => applyParticipantFilters(),
    toggleFnName: 'toggleColumnFilterP',
    clearFnName: 'clearColumnFilterP',
    applyFnName: 'applyColumnFilterP',
});
function initParticipantColumnFilters() { participantColumnFilterController.init(); }
function toggleColumnFilterP(evt, colKey) { participantColumnFilterController.toggle(evt, colKey); }
function applyColumnFilterP(colKey) { participantColumnFilterController.apply(colKey); }
function clearColumnFilterP(colKey) { participantColumnFilterController.clearOne(colKey); }
function applyParticipantColumnFilters(parts) { return participantColumnFilterController.applyToRows(parts); }

// ═══════════════════ TABLE RENDERING (HUBS) ═══════════════════
function applyFilters() {
    const search = (document.getElementById('searchInput')?.value || '').toLowerCase().trim();
    const clear  = document.getElementById('searchClear');
    if (clear) clear.classList.toggle('visible', search.length > 0);
    let regs = [...allHubs];
    if (currentFilter !== 'all') regs = regs.filter(r => r.status === currentFilter);
    if (search) {
        regs = regs.filter(r =>
            (r.fullName || '').toLowerCase().includes(search) ||
            (r.email || '').toLowerCase().includes(search) ||
            (r.city || '').toLowerCase().includes(search) ||
            String(r.id || '').toLowerCase().includes(search)
        );
    }
    regs = applyHubColumnFilters(regs);
    renderTable(regs);
}

function setFilter(filter, btn) {
    currentFilter = filter;
    document.querySelectorAll('.chip').forEach(c => c.classList.remove('active'));
    if (btn) btn.classList.add('active');
    applyFilters();
}

function clearSearch() {
    const el = document.getElementById('searchInput');
    if (el) { el.value = ''; el.focus(); }
    const clear = document.getElementById('searchClear');
    if (clear) clear.classList.remove('visible');
    applyFilters();
}

function renderTable(regs) {
    const tbody   = document.getElementById('tableBody');
    const emptyEl = document.getElementById('tableEmpty');
    if (!tbody) return;
    if (!regs || regs.length === 0) {
        tbody.innerHTML = '';
        if (emptyEl) emptyEl.classList.add('visible');
        updateSelectAllState();
        return;
    }
    if (emptyEl) emptyEl.classList.remove('visible');
    tbody.innerHTML = regs.map(r => `
        <tr data-id="${escHtml(r.id)}">
            <td style="width:40px;position:sticky;left:0px;background:#fff;z-index:2" class="td-checkbox-col">
                <input type="checkbox" class="hub-row-checkbox" value="${escHtml(r.id)}" ${selectedHubIds.has(r.id) ? 'checked' : ''} onchange="toggleHubSelection('${escHtml(r.id)}', this.checked)" aria-label="Select ${escHtml(r.fullName || r.id)}">
            </td>
            <td class="td-id"    style="min-width:180px;position:sticky;left:40px;  background:#fff;z-index:2">${escHtml(r.id)}</td>
            <td class="td-name"  style="min-width:140px;position:sticky;left:220px;background:#fff;z-index:2"><button class="name-link" onclick="viewHubParticipants('${escHtml(r.id)}')">${escHtml(r.fullName)}</button></td>
            <td style="min-width:130px;position:sticky;left:360px;background:#fff;z-index:2;box-shadow:3px 0 8px rgba(0,0,0,.08)">${escHtml(r.mobile)}</td>
            <td class="td-email" style="min-width:180px">${escHtml(r.email)}</td>
            <td>${escHtml(r.membership)}</td>
            <td>${escHtml(r.city)}</td>
            <td>${escHtml(r.area)}</td>
            <td style="max-width:160px;overflow:hidden;text-overflow:ellipsis;font-size:13px" title="${escHtml(r.address || '')}">${escHtml(r.address || '—')}</td>
            <td>${escHtml(r.venueType)}</td>
            <td>${escHtml(r.capacity)}</td>
            <td>${r.hostedBefore === 'Yes' ? '<svg class="icon" style="color:var(--success)"><use href="#icon-check"></use></svg> Yes' : '<svg class="icon" style="color:var(--danger)"><use href="#icon-x"></use></svg> No'}</td>
            <td>${escHtml(r.hostingFrequency || '—')}</td>
            <td>${formatDate(r.submittedAt)}</td>
            <td>${statusBadge(r.status)}${mergedIntoLabel(r)}${combinedFromLabel(r)}${carriedOverLabel(r)}</td>
            <td>
                <div class="action-btns">
                    ${r.status !== 'Approved' && r.status !== 'Merged'
                        ? actBtn('Approve this application', 'check', 'approve', `confirmApprove('${escHtml(r.id)}')`)
                        : ''}
                    ${r.status !== 'Rejected' && r.status !== 'Merged'
                        ? actBtn('Reject this application', 'x', 'reject', `confirmReject('${escHtml(r.id)}')`)
                        : ''}
                    ${r.status !== 'Pending' && r.status !== 'Merged'
                        ? actBtn('Reset to Pending', 'clock', 'reset', `confirmReset('${escHtml(r.id)}')`)
                        : ''}
                    ${r.status === 'Approved'
                        ? actBtn(r.rosterSentAt ? 'Resend the roster to this host' : 'Send the roster to this host',
                                 'mail', 'view', `sendHubRoster('${escHtml(r.id)}')`,
                                 r.rosterSentAt ? 'last sent ' + formatDate(r.rosterSentAt) : 'never sent')
                        : ''}
                    ${r.status === 'Approved'
                        ? actBtn('Combine this Circle with another', 'merge', 'view', `openCombineHubModal('${escHtml(r.id)}')`)
                        : ''}
                    ${r.status === 'Approved' && !r.carriedOverToHubId
                        ? actBtn('Move this Circle to the next edition', 'arrow-right', 'view', `confirmMoveToNextEdition('${escHtml(r.id)}')`)
                        : ''}
                    ${r.status === 'Merged'
                        ? actBtn('Undo this merge', 'undo', 'reset', `confirmRevertMerge('${escHtml(r.id)}')`)
                        : ''}
                    ${actBtn('View full details', 'eye', 'view', `viewDetails('${escHtml(r.id)}')`)}
                    ${ACT_SEP}
                    ${actBtn('Delete this application', 'trash', 'delete', `deleteHub('${escHtml(r.id)}')`)}
                </div>
            </td>
        </tr>
    `).join('');
    setTimeout(refreshScrollFade, 50);
    updateSelectAllState();
}

// ═══════════════════ ROW ACTION BUTTONS ═══════════════════
// An icon on its own does not say what it does. This is the only way a row
// action is built, and it will not produce a button without a label: the
// label becomes both the tooltip (mouse) and the accessible name (screen
// reader, keyboard), so the two can never drift apart or go missing.
//
// Row actions are icons rather than text because an Approved application
// carries seven of them. As text they wrapped onto four lines and pushed the
// row to 207px, so a 1440x950 screen showed two and a half records.
//
// label  - what the action does, in plain words. Required.
// icon   - a symbol id from the sprite in index.html, without the "icon-".
// tone   - approve | reject | reset | view | delete. Colours hover and focus.
// note   - optional extra line in the tooltip, e.g. when something was last sent.
function actBtn(label, icon, tone, onclick, note) {
    if (!label) throw new Error('actBtn: every row action needs a label');
    const title = note ? `${label} — ${note}` : label;
    return `<button type="button" class="act-btn act-icon act-${tone}" `
         + `onclick="${onclick}" title="${escHtml(title)}" aria-label="${escHtml(title)}">`
         + `<svg class="icon" aria-hidden="true"><use href="#icon-${icon}"></use></svg></button>`;
}

// The hairline that keeps Delete from being the next button along from View.
const ACT_SEP = '<span class="act-sep" aria-hidden="true"></span>';

function statusBadge(status) {
    const map = {
        'Pending':  'badge-pending',
        'Approved': 'badge-approved',
        'Rejected': 'badge-rejected',
        'Merged':   'badge-merged',
    };
    return `<span class="badge ${map[status] || 'badge-pending'}">${status}</span>`;
}

// For a Merged row, resolves and shows which circle absorbed it — allHubs may
// not have loaded the surviving hub in the same render pass in edge cases, so
// this falls back gracefully rather than throwing.
function mergedIntoLabel(hub) {
    if (hub.status !== 'Merged' || !hub.mergedIntoHubId) return '';
    const survivor = allHubs.find(h => h.id === hub.mergedIntoHubId);
    return `<div style="font-size:11px;color:var(--muted);margin-top:2px">&rarr; merged into ${escHtml(survivor ? survivor.fullName : hub.mergedIntoHubId)}</div>`;
}

// For a surviving (Approved) row, shows which now-Merged circle(s) were
// combined into it — so admins see "(Combined)" the same way participants do,
// not just from the closing row's side.
function combinedFromLabel(hub) {
    if (hub.status !== 'Approved') return '';
    const absorbed = allHubs.filter(h => h.status === 'Merged' && h.mergedIntoHubId === hub.id);
    if (!absorbed.length) return '';
    const names = absorbed.map(h => escHtml(h.fullName)).join(', ');
    return `<div style="font-size:11px;color:var(--info);margin-top:2px">&#15803D; Combined with: ${names}</div>`;
}

// For a hub already carried forward via Move to Next Edition — the target hub
// may not be in the currently-viewed edition's allHubs list, hence the fallback.
function carriedOverLabel(hub) {
    if (!hub.carriedOverToHubId) return '';
    const target = allHubs.find(h => h.id === hub.carriedOverToHubId);
    return `<div style="font-size:11px;color:var(--info);margin-top:2px">&rarr; Edition ${target ? escHtml(String(target.edition)) : 'N'}</div>`;
}

// ═══════════════════ ADMIN ACTIONS (HUBS) ═══════════════════
// Returns the updated hub (already reflects the new status) on success, or
// null on failure — callers patch it straight into allHubs instead of
// re-fetching the whole table, so a single click doesn't pay for a full
// hubs+participants reload plus a full re-render.
async function updateHubStatus(id, status) {
    try {
        const res = await adminFetch(`${API_BASE}/api/admin/hubs/${id}/status`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status }),
        });
        if (!res.ok) return null;
        return await res.json();
    } catch (e) {
        if (e.message !== 'Unauthorized') showToast('Could not reach the server.', 'error');
        return null;
    }
}

// Splices an updated hub row into allHubs in place. The PATCH .../status
// response is shaped identically to the GET /hubs list entries (both go
// through hubRowToJson off a plain `hubs` row), so a straight replace is safe.
function patchHubLocally(updatedHub) {
    const idx = allHubs.findIndex(h => String(h.id) === String(updatedHub.id));
    if (idx !== -1) allHubs[idx] = updatedHub;
}

function refreshHubViews() {
    updateStats();
    applyFilters();
    if (document.getElementById('tabAnalytics') && !document.getElementById('tabAnalytics').classList.contains('hidden')) {
        renderAnalytics();
    }
}

// Shared by confirmApprove/Reject/Reset (hubs) and confirmParticipant/
// cancelParticipant/resetParticipant below — each opens a confirm modal for
// one record's status change, then PATCHes + patches the local list on
// success. `findRecord` is optional: when given, it both guards against a
// missing record and supplies it to `message`; when omitted (cancelParticipant
// never looked its record up either, pre-refactor) the modal just opens with
// a static message. `danger` drives both the confirm button's styling and
// (matching every one of the six original call sites) whether the success
// toast reads as 'warning' instead of 'success'.
function createStatusChangeAction({ findRecord, updateFn, patchLocallyFn, refreshViewsFn, status, title, message, icon, btnText, danger, successMsg, failMsg }) {
    return function confirmAction(id) {
        const record = findRecord ? findRecord(id) : undefined;
        if (findRecord && !record) return;
        openConfirmModal(
            title,
            typeof message === 'function' ? message(record) : message,
            icon,
            async () => {
                const updated = await updateFn(id, status);
                if (updated) {
                    showToast(successMsg, danger ? 'warning' : 'success');
                    patchLocallyFn(updated);
                    refreshViewsFn();
                } else {
                    showToast(failMsg, 'error');
                }
                closeConfirmModal();
            },
            btnText,
            danger
        );
    };
}

const confirmApprove = createStatusChangeAction({
    findRecord: id => allHubs.find(r => String(r.id) === String(id)),
    updateFn: updateHubStatus,
    patchLocallyFn: patchHubLocally,
    refreshViewsFn: refreshHubViews,
    status: 'Approved',
    title: 'Approve Application',
    message: reg => `Approve the application from <strong>${escHtml(reg.fullName)}</strong> (${escHtml(reg.city)})? This will grant them Circle Host status.`,
    icon: '✅',
    btnText: 'Approve',
    successMsg: 'Application approved successfully!',
    failMsg: 'Failed to approve application.',
});

const confirmReject = createStatusChangeAction({
    findRecord: id => allHubs.find(r => String(r.id) === String(id)),
    updateFn: updateHubStatus,
    patchLocallyFn: patchHubLocally,
    refreshViewsFn: refreshHubViews,
    status: 'Rejected',
    title: 'Reject Application',
    message: reg => `Reject the application from <strong>${escHtml(reg.fullName)}</strong>? This action can be reversed later.`,
    icon: '❌',
    btnText: 'Reject',
    danger: true,
    successMsg: 'Application has been rejected.',
    failMsg: 'Failed to reject application.',
});

const confirmReset = createStatusChangeAction({
    findRecord: id => allHubs.find(r => String(r.id) === String(id)),
    updateFn: updateHubStatus,
    patchLocallyFn: patchHubLocally,
    refreshViewsFn: refreshHubViews,
    status: 'Pending',
    title: 'Reset to Pending',
    message: reg => `Reset <strong>${escHtml(reg.fullName)}</strong>'s application back to Pending? No email is sent for this — you can then Approve or Reject again to trigger a fresh notification.`,
    icon: '↩️',
    btnText: 'Reset',
    successMsg: 'Application reset to Pending.',
    failMsg: 'Failed to reset application.',
});

// Permanently delete a hub leader application — frees up their email/mobile so
// they can apply again. Backend blocks this if participants are still registered
// under the circle.
function deleteHub(id) {
    const reg = allHubs.find(r => String(r.id) === String(id));
    if (!reg) return;
    openConfirmModal(
        'Delete Application',
        `Permanently delete <strong>${escHtml(reg.fullName)}</strong>'s Circle Host application? This frees up their email and mobile so they can apply again. This cannot be undone.`,
        '🗑️',
        async () => {
            try {
                const res = await adminFetch(`${API_BASE}/api/admin/hubs/${id}`, { method: 'DELETE' });
                if (res.ok) {
                    showToast('Application deleted.', 'success');
                    await updateDashboard();
                } else {
                    const body = await res.json().catch(() => ({}));
                    showToast(body.error || 'Failed to delete application.', 'error');
                }
            } catch (e) {
                if (e.message !== 'Unauthorized') showToast('Could not reach the server.', 'error');
            }
            closeConfirmModal();
        },
        'Delete',
        true
    );
}

// ═══════════════════ EMAIL SEND ACTIONS (shared factories) ═══════════════════
// Hub roster, participant confirmation, and participant event-reminder emails
// are each offered four ways — single (re)send, bulk-send to the current
// selection, "send to never-sent", and "send to all eligible" — and were each
// hand-written 3x with identical mechanics (open a confirm modal, POST to a
// per-record endpoint, toast, refresh). Two factories below: one for the
// single-record send, one for the id-list bulk sender that the three "bulk"
// triggers (selection / never-sent / all) share.

// endpointFor: (id) => URL path. findRecord: optional (id) => record — when
// given, also guards against a missing record; titleFn/messageFn receive that
// record (or undefined if findRecord was omitted, matching sendHubRoster's
// habit of always looking one up vs none of the others needing to).
function createSingleEmailSendAction({ findRecord, endpointFor, titleFn, messageFn, icon, successMsg, failMsg, refreshFn }) {
    return function trigger(id) {
        const record = findRecord ? findRecord(id) : undefined;
        if (findRecord && !record) return;
        openConfirmModal(
            typeof titleFn === 'function' ? titleFn(record) : titleFn,
            messageFn(record),
            icon,
            async () => {
                try {
                    const res = await adminFetch(`${API_BASE}${endpointFor(id)}`, { method: 'POST' });
                    if (res.ok) {
                        showToast(successMsg, 'success');
                        await refreshFn();
                    } else {
                        const body = await res.json().catch(() => ({}));
                        showToast(body.error || failMsg, 'error');
                    }
                } catch (e) {
                    if (e.message !== 'Unauthorized') showToast('Could not reach the server.', 'error');
                }
                closeConfirmModal();
            },
            'Send',
            false
        );
    };
}

// finalize: async () => void, run once after the whole loop (refresh + any
// selection-clearing the caller wants). noun/skippedReason feed the toast text.
function createBulkEmailSender({ endpointFor, finalize, noun, skippedReason }) {
    return async function executeBulkSend(ids) {
        let successCount = 0;
        for (const id of ids) {
            try {
                const res = await adminFetch(`${API_BASE}${endpointFor(id)}`, { method: 'POST' });
                if (res.ok) successCount++;
            } catch (e) { /* keep going through the rest of the selection */ }
        }
        await finalize();

        if (successCount === ids.length) {
            showToast(`${successCount} ${noun}${successCount > 1 ? 's' : ''} sent!`, 'success');
        } else {
            showToast(`${successCount}/${ids.length} sent — the rest were skipped (${skippedReason}) or failed.`, 'warning');
        }
    };
}

// ─── Hub roster email ───────────────────────────────────────────────────────
// Emails an approved Circle Leader their current list of Confirmed participants
// (name + mobile). Safe to re-send as new participants confirm.
const sendHubRoster = createSingleEmailSendAction({
    findRecord: id => allHubs.find(r => String(r.id) === String(id)),
    endpointFor: id => `/api/admin/hubs/${id}/send-roster`,
    titleFn: 'Send Roster Email',
    messageFn: reg => `Email <strong>${escHtml(reg.fullName)}</strong> the current list of confirmed participants for their circle in ${escHtml(reg.city)}? (${reg.participantCount || 0} confirmed right now.) This sends a real email immediately.`,
    icon: '📋',
    successMsg: 'Roster email sent.',
    failMsg: 'Failed to send roster email.',
    refreshFn: updateDashboard,
});

const executeBulkSendRoster = createBulkEmailSender({
    endpointFor: id => `/api/admin/hubs/${id}/send-roster`,
    finalize: async () => { clearHubSelection(); await updateDashboard(); },
    noun: 'roster email',
    skippedReason: 'not Approved',
});

// Bulk version — loops the same endpoint over the selected hubs, same pattern
// as bulkUpdateHubs. Non-Approved hubs in the selection are skipped server-side.
function bulkSendHubRoster() {
    if (selectedHubIds.size === 0) return;
    const ids = [...selectedHubIds];
    const count = ids.length;
    const plural = count > 1 ? 's' : '';
    openConfirmModal(
        `Send Roster Email${plural} to ${count} Circle${plural}`,
        `Email the current confirmed-participant list to <strong>${count}</strong> selected circle leader${plural}? Only Approved circles will actually receive an email. This sends real emails immediately.`,
        '📋',
        () => { closeConfirmModal(); executeBulkSendRoster(ids); },
        'Send',
        false
    );
}

// One-click version — no selection needed. Sends the roster email to every
// currently Approved hub, regardless of what's selected or filtered on screen.
function sendAllApprovedRosters() {
    const approved = allHubs.filter(r => r.status === 'Approved');
    if (approved.length === 0) {
        showToast('No approved circles to send to.', 'warning');
        return;
    }
    const count = approved.length;
    const plural = count > 1 ? 's' : '';
    openConfirmModal(
        `Send Roster Email to All ${count} Approved Circle${plural}`,
        `Email the current confirmed-participant list to <strong>all ${count}</strong> approved circle leader${plural}? This sends real emails immediately.`,
        '📋',
        () => { closeConfirmModal(); executeBulkSendRoster(approved.map(r => r.id)); },
        'Send to All',
        false
    );
}

// Only targets hubs that have never received a roster email (rosterSentAt is
// empty) — the safe way to "catch up" stragglers without re-emailing leaders
// who've already gotten one.
function sendUnsentApprovedRosters() {
    const unsent = allHubs.filter(r => r.status === 'Approved' && !r.rosterSentAt);
    if (unsent.length === 0) {
        showToast('Every approved circle has already been sent a roster email.', 'success');
        return;
    }
    const count = unsent.length;
    const plural = count > 1 ? 's' : '';
    openConfirmModal(
        `Send Roster Email to ${count} Never-Sent Circle${plural}`,
        `These <strong>${count}</strong> approved circle leader${plural} have never received a roster email. Send it to them now? This sends real emails immediately.`,
        '📋',
        () => { closeConfirmModal(); executeBulkSendRoster(unsent.map(r => r.id)); },
        'Send',
        false
    );
}

// ═══════════════════ BULK SELECTION (shared controller) ═══════════════════
// Hubs and Participants tables each have identical select/select-all/bulk-bar
// mechanics, differing only by which Set tracks selected ids and which DOM
// ids/classes they operate on. One controller factory, two instances below —
// every original function name is kept as a thin wrapper so existing
// onclick="..."/onchange="..." handlers in admin/index.html and other call
// sites in this file don't need to change.
function createSelectionController({ selectedIds, rowSelector, selectAllId, barId, countId }) {
    function updateBulkBar() {
        const bar = document.getElementById(barId);
        const countEl = document.getElementById(countId);
        if (!bar) return;
        bar.classList.toggle('hidden', selectedIds.size === 0);
        if (countEl) countEl.textContent = `${selectedIds.size} selected`;
    }

    function updateSelectAllState() {
        const selectAll = document.getElementById(selectAllId);
        if (!selectAll) return;
        const boxes = [...document.querySelectorAll(rowSelector)];
        const checkedCount = boxes.filter(cb => cb.checked).length;
        selectAll.checked = boxes.length > 0 && checkedCount === boxes.length;
        selectAll.indeterminate = checkedCount > 0 && checkedCount < boxes.length;
    }

    function toggle(id, checked) {
        if (checked) selectedIds.add(id);
        else selectedIds.delete(id);
        updateBulkBar();
        updateSelectAllState();
    }

    function toggleSelectAll(checked) {
        // Only affects the currently rendered (filtered) rows, not the full dataset.
        document.querySelectorAll(rowSelector).forEach(cb => {
            cb.checked = checked;
            if (checked) selectedIds.add(cb.value);
            else selectedIds.delete(cb.value);
        });
        updateBulkBar();
    }

    function clear() {
        selectedIds.clear();
        document.querySelectorAll(rowSelector).forEach(cb => { cb.checked = false; });
        updateBulkBar();
        updateSelectAllState();
    }

    return { toggle, toggleSelectAll, updateSelectAllState, updateBulkBar, clear };
}

const hubSelection = createSelectionController({
    selectedIds: selectedHubIds,
    rowSelector: '#tableBody .hub-row-checkbox',
    selectAllId: 'selectAllHubs',
    barId: 'hubBulkBar',
    countId: 'hubBulkCount',
});
function toggleHubSelection(id, checked) { hubSelection.toggle(id, checked); }
function toggleSelectAllHubs(checked) { hubSelection.toggleSelectAll(checked); }
function updateSelectAllState() { hubSelection.updateSelectAllState(); }
function updateBulkBar() { hubSelection.updateBulkBar(); }
function clearHubSelection() { hubSelection.clear(); }

function bulkUpdateHubs(status) {
    if (selectedHubIds.size === 0) return;
    const ids   = [...selectedHubIds];
    const count = ids.length;
    const plural = count > 1 ? 's' : '';
    const copy = {
        Approved: { verb: 'approve', label: 'Approve', emoji: '✅', danger: false, note: 'This will send an approval email to each of them.' },
        Rejected: { verb: 'reject',  label: 'Reject',  emoji: '❌', danger: true,  note: 'This will send a rejection email to each of them.' },
        Pending:  { verb: 'reset',   label: 'Reset',   emoji: '↩️', danger: false, note: 'No emails are sent for this.' },
    }[status];
    if (!copy) return;

    pendingBulkAction = { ids, status };
    openConfirmModal(
        `${copy.label} ${count} Application${plural}`,
        `Are you sure you want to ${copy.verb} <strong>${count}</strong> selected application${plural}? ${copy.note}`,
        copy.emoji,
        executeBulkUpdate,
        copy.label,
        copy.danger
    );
}

async function executeBulkUpdate() {
    if (!pendingBulkAction) return;
    const { ids, status } = pendingBulkAction;
    closeConfirmModal();
    pendingBulkAction = null;

    let successCount = 0;
    for (const id of ids) {
        const updated = await updateHubStatus(id, status);
        if (updated) { patchHubLocally(updated); successCount++; }
    }
    clearHubSelection();
    refreshHubViews();

    if (successCount === ids.length) {
        showToast(`${successCount} application${successCount > 1 ? 's' : ''} updated successfully!`, 'success');
    } else {
        showToast(`${successCount}/${ids.length} updated — some failed, please check and retry.`, 'warning');
    }
}

function viewDetails(id) {
    const reg = allHubs.find(r => String(r.id) === String(id));
    if (!reg) return;
    const titleEl = document.getElementById('detailsTitle');
    if (titleEl) titleEl.textContent = 'Application Details';
    const content = document.getElementById('detailsContent');
    const pendingChanges = Array.isArray(reg.pendingChangeSummary) ? reg.pendingChangeSummary : [];
    content.innerHTML = `
        <div class="detail-section">
            <h3>Application Info</h3>
            <div class="detail-grid">
                <div class="detail-item">
                    <label>Registration ID</label>
                    <span style="color:var(--primary);font-family:monospace">${escHtml(reg.id)}</span>
                </div>
                <div class="detail-item">
                    <label>Status</label>
                    <span>${statusBadge(reg.status)}</span>
                </div>
                <div class="detail-item">
                    <label>Submission Date</label>
                    <span>${formatDate(reg.submittedAt)}</span>
                </div>
                ${reg.lastUpdated ? `<div class="detail-item"><label>Last Updated</label><span>${formatDate(reg.lastUpdated)}</span></div>` : ''}
            </div>
        </div>
        ${pendingChanges.length > 0 ? `
        <div class="change-banner">
            <strong>${pendingChanges.length} change${pendingChanges.length > 1 ? 's' : ''} not yet notified to participants:</strong>
            <ul>
                ${pendingChanges.map(c => `<li>${escHtml(c.label)}: ${escHtml(c.oldValue || '—')} &rarr; ${escHtml(c.newValue || '—')}</li>`).join('')}
            </ul>
            <button class="act-btn act-view" onclick="notifyHubUpdate('${escHtml(reg.id)}')" title="${reg.changeNotifiedAt ? 'Last notified ' + formatDate(reg.changeNotifiedAt) : 'Never notified'}"><svg class="icon"><use href="#icon-megaphone"></use></svg> Notify Participants</button>
        </div>
        ` : ''}
        <div class="detail-section">
            <h3>Personal Details</h3>
            <div class="detail-grid">
                <div class="detail-item">
                    <label>Full Name</label>
                    <span>${escHtml(reg.fullName)}</span>
                </div>
                <div class="detail-item">
                    <label>Email</label>
                    <span>${escHtml(reg.email)}</span>
                </div>
                <div class="detail-item">
                    <label>Mobile</label>
                    <span>${escHtml(reg.mobile)}</span>
                </div>
                <div class="detail-item">
                    <label>Membership Type</label>
                    <span>${escHtml(reg.membership)}</span>
                </div>
            </div>
        </div>
        <div class="detail-section">
            <h3>Circle / Venue Details</h3>
            <div class="detail-grid">
                <div class="detail-item">
                    <label>City</label>
                    <span>${escHtml(reg.city)}</span>
                </div>
                <div class="detail-item">
                    <label>Area / Locality</label>
                    <span>${escHtml(reg.area)}</span>
                </div>
                <div class="detail-item">
                    <label>PIN Code</label>
                    <span>${escHtml(reg.pincode)}</span>
                </div>
                <div class="detail-item">
                    <label>Full Address</label>
                    <span>${escHtml(reg.address || '—')}</span>
                </div>
                <div class="detail-item">
                    <label>Venue Type</label>
                    <span>${escHtml(reg.venueType)}</span>
                </div>
                <div class="detail-item">
                    <label>Hosting Capacity</label>
                    <span>${escHtml(reg.capacity)}</span>
                </div>
                <div class="detail-item">
                    <label>Hosted NFP Event Before?</label>
                    <span>${escHtml(reg.hostedBefore)}</span>
                </div>
                <div class="detail-item">
                    <label>Willing to Host NFP Circle</label>
                    <span>${escHtml(reg.hostingFrequency || '—')}</span>
                </div>
                <div class="detail-item">
                    <label>Circle POC</label>
                    <span>${reg.pocRole === 'assign' ? 'Will assign someone else' : 'Self'}</span>
                </div>
            </div>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:8px">
            ${reg.status !== 'Approved'
                ? `<button class="btn-primary" style="background:var(--success)" onclick="closeDetailsModal();confirmApprove('${escHtml(reg.id)}')"><svg class="icon"><use href="#icon-check"></use></svg> Approve</button>`
                : ''}
            ${reg.status !== 'Rejected'
                ? `<button class="btn-primary" style="background:var(--danger)" onclick="closeDetailsModal();confirmReject('${escHtml(reg.id)}')"><svg class="icon"><use href="#icon-x"></use></svg> Reject</button>`
                : ''}
            <button class="btn-primary" onclick="enterEditMode('${escHtml(reg.id)}')"><svg class="icon"><use href="#icon-edit"></use></svg> Edit Details</button>
        </div>
    `;
    openDetailsOverlay();
}

// ═══════════════════ HUB EDIT MODE ═══════════════════
const CAPACITY_OPTIONS = Array.from({ length: 11 }, (_, i) => `${i + 5} People`);
const MEMBERSHIP_OPTIONS = ['QPFP Certificant', 'NFP Member', 'Both NFP ProMember & QPFP Certificant'];
function hostingFrequencyOptions(edition) {
    const details = editionDetails[edition];
    const oneTimeLabel = details && details.eventDate
        ? `Only host on ${formatDate(details.eventDate)}`
        : 'One Time Only';
    return [oneTimeLabel, 'Once a Quarter', 'Open to Either'];
}

function optionsHtml(options, current) {
    return options.map(o => `<option value="${escHtml(o)}" ${o === current ? 'selected' : ''}>${escHtml(o)}</option>`).join('');
}

function enterEditMode(id) {
    const reg = allHubs.find(r => String(r.id) === String(id));
    if (!reg) return;
    const titleEl = document.getElementById('detailsTitle');
    if (titleEl) titleEl.textContent = 'Edit Circle Leader Details';
    const content = document.getElementById('detailsContent');
    content.innerHTML = `
        <div class="detail-section">
            <h3>Personal Details</h3>
            <div class="detail-grid">
                <div class="detail-item"><label>Full Name</label><input id="editFullName" class="form-input" value="${escHtml(reg.fullName)}"></div>
                <div class="detail-item"><label>Email</label><input id="editEmail" class="form-input" type="email" value="${escHtml(reg.email)}"></div>
                <div class="detail-item"><label>Mobile</label><input id="editMobile" class="form-input" value="${escHtml(reg.mobile)}"></div>
                <div class="detail-item">
                    <label>Membership Type</label>
                    <select id="editMembership" class="form-input">${optionsHtml(MEMBERSHIP_OPTIONS, reg.membership)}</select>
                </div>
            </div>
        </div>
        <div class="detail-section">
            <h3>Circle / Venue Details</h3>
            <div class="detail-grid">
                <div class="detail-item"><label>City</label><input id="editCity" class="form-input" value="${escHtml(reg.city)}"></div>
                <div class="detail-item"><label>Area / Locality</label><input id="editArea" class="form-input" value="${escHtml(reg.area)}"></div>
                <div class="detail-item"><label>PIN Code</label><input id="editPincode" class="form-input" value="${escHtml(reg.pincode)}"></div>
                <div class="detail-item"><label>Full Address</label><input id="editAddress" class="form-input" value="${escHtml(reg.address || '')}"></div>
                <div class="detail-item"><label>Venue Type</label><input id="editVenueType" class="form-input" value="${escHtml(reg.venueType)}"></div>
                <div class="detail-item">
                    <label>Hosting Capacity</label>
                    <select id="editCapacity" class="form-input">${optionsHtml(CAPACITY_OPTIONS, reg.capacity)}</select>
                </div>
                <div class="detail-item">
                    <label>Hosted NFP Event Before?</label>
                    <select id="editHostedBefore" class="form-input">${optionsHtml(['Yes', 'No'], reg.hostedBefore)}</select>
                </div>
                <div class="detail-item">
                    <label>Willing to Host NFP Circle</label>
                    <select id="editHostingFrequency" class="form-input">${optionsHtml(hostingFrequencyOptions(reg.edition), reg.hostingFrequency)}</select>
                </div>
                <div class="detail-item">
                    <label>Circle POC</label>
                    <select id="editPocRole" class="form-input">
                        <option value="self" ${reg.pocRole !== 'assign' ? 'selected' : ''}>I will be the POC</option>
                        <option value="assign" ${reg.pocRole === 'assign' ? 'selected' : ''}>Will assign someone else</option>
                    </select>
                </div>
            </div>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:8px">
            <button class="btn-primary" onclick="saveHubEdits('${escHtml(reg.id)}')"><svg class="icon"><use href="#icon-save"></use></svg> Save Changes</button>
            <button class="act-btn act-view" onclick="viewDetails('${escHtml(reg.id)}')">Cancel</button>
        </div>
    `;
}

async function saveHubEdits(id) {
    const body = {
        fullName: document.getElementById('editFullName').value.trim(),
        email: document.getElementById('editEmail').value.trim(),
        mobile: document.getElementById('editMobile').value.trim(),
        membership: document.getElementById('editMembership').value,
        city: document.getElementById('editCity').value.trim(),
        area: document.getElementById('editArea').value.trim(),
        pincode: document.getElementById('editPincode').value.trim(),
        address: document.getElementById('editAddress').value.trim(),
        venueType: document.getElementById('editVenueType').value.trim(),
        capacity: document.getElementById('editCapacity').value,
        hostedBefore: document.getElementById('editHostedBefore').value,
        hostingFrequency: document.getElementById('editHostingFrequency').value,
        pocRole: document.getElementById('editPocRole').value,
    };
    try {
        const res = await adminFetch(`${API_BASE}/api/admin/hubs/${id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
        if (res.ok) {
            const updated = await res.json();
            const idx = allHubs.findIndex(r => String(r.id) === String(id));
            if (idx !== -1) allHubs[idx] = { ...allHubs[idx], ...updated };
            showToast('Circle Leader details updated.', 'success');
            viewDetails(id);
        } else {
            const errBody = await res.json().catch(() => ({}));
            showToast(errBody.error || 'Failed to save changes.', 'error');
        }
    } catch (e) {
        if (e.message !== 'Unauthorized') showToast('Could not reach the server.', 'error');
    }
}

// Email every Confirmed participant about this hub's pending (unnotified)
// changes, then clear the pending-change banner. Confirmed count is computed
// from allParticipants rather than the hub row, since that's the exact
// audience the backend will actually send to.
function notifyHubUpdate(id) {
    const reg = allHubs.find(r => String(r.id) === String(id));
    if (!reg) return;
    const pendingChanges = Array.isArray(reg.pendingChangeSummary) ? reg.pendingChangeSummary : [];
    if (pendingChanges.length === 0) return;
    const confirmedCount = allParticipants.filter(p => String(p.hubId) === String(id) && p.status === 'Confirmed').length;
    const changeList = pendingChanges.map(c => `${escHtml(c.label)}: ${escHtml(c.oldValue || '—')} &rarr; ${escHtml(c.newValue || '—')}`).join('<br>');
    openConfirmModal(
        'Notify Participants of Update',
        `Email <strong>${confirmedCount}</strong> confirmed participant${confirmedCount === 1 ? '' : 's'} of <strong>${escHtml(reg.fullName)}</strong>'s circle about these changes?<br><br>${changeList}`,
        '📣',
        async () => {
            try {
                const res = await adminFetch(`${API_BASE}/api/admin/hubs/${id}/notify-update`, { method: 'POST' });
                if (res.ok) {
                    showToast('Participants notified.', 'success');
                    await updateDashboard();
                    closeDetailsModal();
                } else {
                    const body = await res.json().catch(() => ({}));
                    showToast(body.error || 'Failed to notify participants.', 'error');
                }
            } catch (e) {
                if (e.message !== 'Unauthorized') showToast('Could not reach the server.', 'error');
            }
            closeConfirmModal();
        },
        'Notify'
    );
}

// ═══════════════════ CONFIRM MODAL ═══════════════════
let _modalCallback = null;

// ═══════════════════ MODAL FOCUS TRAP ═══════════════════
// Keeps Tab/Shift+Tab cycling inside whichever modal is open and returns
// focus to whatever triggered it once the modal closes — neither existed
// before, and the app had zero aria-modal/focus-trap handling anywhere.
let _focusTrapEl = null;
let _focusReturnEl = null;

function trapFocus(overlayEl) {
    _focusReturnEl = document.activeElement;
    _focusTrapEl = overlayEl.querySelector('.modal');
    const focusable = _focusTrapEl.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
    if (focusable.length) focusable[0].focus();
}

function releaseFocusTrap() {
    if (_focusReturnEl && typeof _focusReturnEl.focus === 'function') _focusReturnEl.focus();
    _focusTrapEl = null;
    _focusReturnEl = null;
}

document.addEventListener('keydown', e => {
    if (e.key !== 'Tab' || !_focusTrapEl) return;
    const focusable = [..._focusTrapEl.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')]
        .filter(el => el.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0], last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
});

function openDetailsOverlay() {
    const overlay = document.getElementById('detailsOverlay');
    overlay.classList.add('visible');
    trapFocus(overlay);
}

function openConfirmModal(title, message, emoji, callback, confirmText = 'Confirm', isDanger = false) {
    _modalCallback = callback;
    document.getElementById('modalEmoji').textContent    = emoji;
    document.getElementById('modalTitle').textContent    = title;
    document.getElementById('modalMessage').innerHTML    = message;
    const btn = document.getElementById('modalConfirmBtn');
    btn.textContent = confirmText;
    btn.style.background = isDanger ? 'var(--danger)' : '';
    btn.style.boxShadow  = isDanger ? '0 4px 14px rgba(220,38,38,.3)' : '';
    const overlay = document.getElementById('confirmOverlay');
    overlay.classList.add('visible');
    trapFocus(overlay);
}

function executeModalAction() {
    if (_modalCallback) { _modalCallback(); _modalCallback = null; }
    else closeConfirmModal();
}

function closeConfirmModal() {
    const overlay = document.getElementById('confirmOverlay');
    const wasOpen = overlay.classList.contains('visible');
    overlay.classList.remove('visible');
    _modalCallback = null;
    if (wasOpen) releaseFocusTrap();
}

function closeDetailsModal() {
    const overlay = document.getElementById('detailsOverlay');
    const wasOpen = overlay.classList.contains('visible');
    overlay.classList.remove('visible');
    if (wasOpen) releaseFocusTrap();
}

// Close modals on overlay click
document.addEventListener('click', e => {
    if (e.target.id === 'confirmOverlay') closeConfirmModal();
    if (e.target.id === 'detailsOverlay') closeDetailsModal();
});

// Keyboard ESC to close
document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { closeConfirmModal(); closeDetailsModal(); }
});

// ═══════════════════ CSV EXPORT (HUBS) ═══════════════════
function exportCSV() {
    const regs = allHubs;
    if (!regs.length) { showToast('No data to export.', 'warning'); return; }
    const headers = [
        'Registration ID','Full Name','Email','Mobile','Membership Type',
        'City','Area','Full Address','PIN Code','Venue Type','Capacity',
        'Hosted Before','Hosting Frequency','Submission Date','Status'
    ];
    const rows = regs.map(r => [
        r.id, r.fullName, r.email, r.mobile, r.membership,
        r.city, r.area, r.address || '', r.pincode, r.venueType, r.capacity,
        r.hostedBefore, r.hostingFrequency || '—', formatDate(r.submittedAt), r.status
    ].map(v => `"${String(v).replace(/"/g, '""')}"`).join(','));
    const csv     = [headers.join(','), ...rows].join('\n');
    const blob    = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
    const url     = URL.createObjectURL(blob);
    const link    = document.createElement('a');
    const ts      = new Date().toISOString().slice(0, 10);
    link.href     = url;
    link.download = `NFP_CircleHost_Applications_${ts}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast(`Exported ${regs.length} records to CSV.`, 'success');
}

// ═══════════════════════════════════════════════════════════════
//  ANALYTICS — FULL SUITE
// ═══════════════════════════════════════════════════════════════

function showAnalyticsSection(section, btn) {
    document.querySelectorAll('.analytics-section-toggle .ast-btn').forEach(b => b.classList.remove('active'));
    if (btn) btn.classList.add('active');
    const sections = { hubs: 'analyticsSectionHubs', participants: 'analyticsSectionParticipants', combined: 'analyticsSectionCombined' };
    Object.entries(sections).forEach(([key, id]) => {
        document.getElementById(id)?.classList.toggle('hidden', key !== section);
    });
}

function setAnalyticsRange(range, btn) {
    analyticsRangeDays = range === 'all' ? null : range;
    document.querySelectorAll('.analytics-range-bar .chip').forEach(c => c.classList.remove('active'));
    if (btn) btn.classList.add('active');
    renderAnalytics();
}

function filterByAnalyticsRange(items, dateField) {
    if (!analyticsRangeDays) return items;
    const cutoff = Date.now() - analyticsRangeDays * 86400000;
    return items.filter(item => {
        const t = new Date(item[dateField]).getTime();
        return Number.isFinite(t) && t >= cutoff;
    });
}

function renderAnalytics() {
    // "Flow" charts (activity that happened within the selected window) respect the
    // date-range filter. "State" charts (what's true right now — capacity, fill rate,
    // which circles are empty) always reflect the full current dataset, since filtering
    // e.g. "Circles with No Participants" to the last 7 days would hide older empty
    // circles instead of showing the real current gap. Reads from analyticsHubs/
    // analyticsParticipants (its own edition-scoped fetch), not allHubs/allParticipants.
    const hubs  = filterByAnalyticsRange(analyticsHubs, 'submittedAt');
    const parts = filterByAnalyticsRange(analyticsParticipants, 'registeredAt');
    const hubsAll  = analyticsHubs;
    const partsAll = analyticsParticipants;

    // Hub Leader Insights
    renderDonut(hubs);
    renderApplicationTrend(hubs);
    renderStatusFunnel(hubs, parts);
    renderCityBars(hubs);
    renderCitiesKpi(hubsAll);
    renderCitiesNeedingCircles(hubsAll);
    renderAreaBars(hubs);
    renderApprovalByCity(hubs);
    renderMemberBars(hubs);
    renderVenueBars(hubs);
    renderCapacityDistribution(hubs);
    renderHostingExperience(hubs);
    renderHostingFrequency(hubs);
    renderPocRole(hubs);

    // Participant Insights
    renderRegistrationTrend(parts);
    renderParticipantsByCity(parts);
    renderParticipantUniqueCities(parts);
    renderTopCirclesByParticipants(parts);
    renderParticipantMembership(parts);
    renderCircleFillRate(hubsAll, partsAll);
    renderCancellationKpi(parts);
    renderCirclesWithNoParticipants(hubsAll, partsAll);

    // Combined
    renderSupplyVsDemand(hubsAll, partsAll);
    renderLowParticipantCircles(hubsAll, partsAll, lowParticipantThreshold);
    renderCapacityVsRegistered(hubsAll, partsAll);
    renderCityCapacityFill(hubsAll, partsAll);
}

// Tally `items` into { [keyFn(item)]: count }, skipping falsy keys unless
// `fallback` is given (used for "Unknown"/"Not specified" buckets).
function countBy(items, keyFn, fallback) {
    const counts = {};
    items.forEach(item => {
        const key = keyFn(item) || fallback;
        if (!key) return;
        counts[key] = (counts[key] || 0) + 1;
    });
    return counts;
}

// ── Shared: horizontal bar set ──
function renderBarSet(containerId, counts, color) {
    color = color || 'var(--primary)';
    const el = document.getElementById(containerId);
    if (!el) return;
    const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    const max = sorted[0]?.[1] || 1;
    if (!sorted.length) { el.innerHTML = '<div class="a-no-data">No data yet</div>'; return; }
    el.classList.add('chart-scroll');
    el.innerHTML = sorted.map(([label, val]) => `
        <div class="bar-row">
            <div class="bar-label-row">
                <span>${escHtml(label)}</span>
                <strong>${val}</strong>
            </div>
            <div class="bar-track">
                <div class="bar-fill" style="--pct:${val/max};background:${color}"></div>
            </div>
        </div>
    `).join('');
}

// ── Shared: small donut ──
function renderSmallDonut(chartId, legendId, data) {
    const total = data.reduce((s, d) => s + d.val, 0);
    if (!total) return;
    const conicParts = [];
    let acc = 0;
    data.forEach(d => {
        if (d.val > 0) {
            const deg = (d.val / total) * 360;
            conicParts.push(`${d.color} ${acc}deg ${acc + deg}deg`);
            acc += deg;
        }
    });
    const donutEl = document.getElementById(chartId);
    if (donutEl) {
        donutEl.innerHTML = `
            <div style="width:140px;height:140px;border-radius:50%;background:conic-gradient(${conicParts.join(',')});position:relative;margin:0 auto">
                <div style="position:absolute;inset:28px;border-radius:50%;background:var(--white);display:flex;flex-direction:column;align-items:center;justify-content:center">
                    <strong style="font-size:20px;color:var(--dark)">${total}</strong>
                    <span style="font-size:13px;color:var(--muted)">Total</span>
                </div>
            </div>`;
    }
    const legendEl = document.getElementById(legendId);
    if (legendEl) {
        legendEl.innerHTML = data.map(d => `
            <div class="legend-item">
                <span class="legend-dot" style="background:${d.color}"></span>
                <span class="legend-label">${escHtml(d.label)}</span>
                <span class="legend-val">${d.val} (${total ? Math.round(d.val/total*100) : 0}%)</span>
            </div>`).join('');
    }
}

// ── Shared: trend bar chart (vertical) ──
function renderTrendChart(elId, data, color) {
    const el = document.getElementById(elId);
    if (!el) return;
    if (!data.length) { el.innerHTML = '<div class="a-no-data">No data yet</div>'; return; }
    const max = Math.max(...data.map(d => d.count));
    el.innerHTML = `<div class="trend-chart-inner">${
        data.map(d => `
            <div class="trend-col">
                <div class="trend-val">${d.count}</div>
                <div class="trend-bar" style="height:${Math.max(6, Math.round(d.count/max*100))}%;background:${color}"></div>
                <div class="trend-label">${escHtml(d.label)}</div>
            </div>`).join('')
    }</div>`;
}

function groupByMonth(items, dateField) {
    const map = {};
    items.forEach(r => {
        const d = new Date(r[dateField]);
        const key = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
        const label = d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
        if (!map[key]) map[key] = { label, count: 0 };
        map[key].count++;
    });
    return Object.entries(map).sort((a,b) => a[0].localeCompare(b[0])).slice(-12).map(([,v]) => v);
}

function groupByDay(items, dateField) {
    const map = {};
    items.forEach(r => {
        const d = new Date(r[dateField]);
        const key = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
        const label = d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
        if (!map[key]) map[key] = { label, count: 0 };
        map[key].count++;
    });
    return Object.entries(map).sort((a,b) => a[0].localeCompare(b[0])).slice(-30).map(([,v]) => v);
}

function setTrendMode(mode) {
    trendMode = mode;
    document.getElementById('trendDayBtn')?.classList.toggle('active', mode === 'day');
    document.getElementById('trendMonthBtn')?.classList.toggle('active', mode === 'month');
    renderApplicationTrend(allHubs);
}

function setRegTrendMode(mode) {
    trendModeP = mode;
    document.getElementById('regTrendDayBtn')?.classList.toggle('active', mode === 'day');
    document.getElementById('regTrendMonthBtn')?.classList.toggle('active', mode === 'month');
    renderRegistrationTrend(allParticipants);
}

// ══ HUB LEADER CHARTS ══

function renderDonut(regs) {
    const colors = { Pending: '#B45309', Approved: '#15803D', Rejected: '#B91C1C' };
    const total  = regs.length;
    const data   = ['Pending','Approved','Rejected'].map(s => ({
        label: s, val: regs.filter(r => r.status === s).length, color: colors[s],
    }));
    renderSmallDonut('donutChart', 'chartLegend', data);
    // override center with larger number for the main donut
    const donutEl = document.getElementById('donutChart');
    if (donutEl) {
        const inner = donutEl.querySelector('div > div');
        if (inner) inner.querySelector('strong').style.fontSize = '24px';
    }
}

function renderApplicationTrend(regs) {
    const data = trendMode === 'day'
        ? groupByDay(regs, 'submittedAt')
        : groupByMonth(regs, 'submittedAt');
    renderTrendChart('trendBars', data, 'var(--primary)');
}

function renderStatusFunnel(regs, parts) {
    const el = document.getElementById('funnelChart');
    if (!el) return;
    const total     = regs.length;
    const approved  = regs.filter(r => r.status === 'Approved').length;
    const withParts = new Set(parts.filter(p => p.status === 'Confirmed').map(p => p.hubId)).size;
    const steps = [
        { label: 'Total Applied',    val: total,     color: '#1D4ED8', pct: 100 },
        { label: 'Approved',         val: approved,  color: '#15803D', pct: total ? Math.round(approved/total*100)  : 0 },
        { label: 'Has Participants', val: withParts, color: '#6D28D9', pct: total ? Math.round(withParts/total*100) : 0 },
    ];
    el.innerHTML = steps.map(s => `
        <div class="funnel-step">
            <div class="funnel-label">${s.label}</div>
            <div class="funnel-bar-wrap">
                <div class="funnel-bar" style="width:${Math.max(s.pct,8)}%;background:${s.color}"><span>${s.val}</span></div>
                <span class="funnel-pct">${s.pct}%</span>
            </div>
        </div>`).join('');
}

function renderCityBars(regs) {
    renderBarSet('cityBars', countBy(regs, r => r.city), 'var(--primary)');
}

function renderAreaBars(regs) {
    renderBarSet('areaBars', countBy(regs, r => r.area), '#0369A1');
}

function renderApprovalByCity(regs) {
    const el = document.getElementById('approvalCityBars');
    if (!el) return;
    const cityMap = {};
    regs.forEach(r => {
        if (!cityMap[r.city]) cityMap[r.city] = { total: 0, approved: 0 };
        cityMap[r.city].total++;
        if (r.status === 'Approved') cityMap[r.city].approved++;
    });
    const sorted = Object.entries(cityMap)
        .map(([city, d]) => ({ city, ...d, rate: Math.round(d.approved/d.total*100) }))
        .sort((a,b) => b.rate - a.rate);
    if (!sorted.length) { el.innerHTML = '<div class="a-no-data">No data yet</div>'; return; }
    el.classList.add('chart-scroll');
    el.innerHTML = sorted.map(c => `
        <div class="bar-row">
            <div class="bar-label-row">
                <span>${escHtml(c.city)}</span>
                <strong>${c.approved}/${c.total} — ${c.rate}%</strong>
            </div>
            <div class="bar-track">
                <div class="bar-fill" style="--pct:${c.rate/100};background:var(--success)"></div>
            </div>
        </div>`).join('');
}

function renderMemberBars(regs) {
    renderBarSet('memberBars', countBy(regs, r => r.membership), '#1D4ED8');
}

function renderVenueBars(regs) {
    renderBarSet('venueBars', countBy(regs, r => r.venueType), '#15803D');
}

function renderCapacityDistribution(regs) {
    const counts = {};
    regs.forEach(r => {
        const n = parseInt(r.capacity) || 0;
        const b = n <= 5 ? '1–5 People' : n <= 10 ? '6–10 People' : n <= 20 ? '11–20 People' : '21+ People';
        counts[b] = (counts[b] || 0) + 1;
    });
    renderBarSet('capacityBars', counts, '#B45309');
}

function renderHostingExperience(regs) {
    const yes = regs.filter(r => r.hostedBefore === 'Yes').length;
    renderSmallDonut('experienceDonut', 'experienceLegend', [
        { label: 'Experienced', val: yes,               color: '#15803D' },
        { label: 'First-Timers', val: regs.length - yes, color: '#B45309' },
    ]);
}

function renderHostingFrequency(regs) {
    renderBarSet('freqBars', countBy(regs, r => r.hostingFrequency, 'Not specified'), '#6D28D9');
}

function renderPocRole(regs) {
    const assign = regs.filter(r => r.pocRole === 'assign').length;
    renderSmallDonut('pocDonut', 'pocLegend', [
        { label: 'Self',           val: regs.length - assign, color: '#1D4ED8' },
        { label: 'Assign Someone', val: assign,               color: '#BE185D' },
    ]);
}

// ══ PARTICIPANT CHARTS ══

function renderRegistrationTrend(parts) {
    const data = trendModeP === 'day'
        ? groupByDay(parts, 'registeredAt')
        : groupByMonth(parts, 'registeredAt');
    renderTrendChart('regTrendBars', data, '#6D28D9');
}

function renderParticipantsByCity(parts) {
    const confirmed = parts.filter(p => p.status === 'Confirmed');
    renderBarSet('partCityBars', countBy(confirmed, p => p.hubCity, 'Unknown'), '#0369A1');
}

// Complements the "Participants by City" breakdown with a single at-a-glance
// number: how many distinct cities actually have a confirmed participant in
// them (not the same as the number of circles/cities with hubs — a city can
// have an approved circle with zero registrations yet).
function renderParticipantUniqueCities(parts) {
    const el = document.getElementById('participantUniqueCitiesKpi');
    if (!el) return;
    const confirmed = parts.filter(p => p.status === 'Confirmed');
    const cities = [...new Set(confirmed.map(p => p.hubCity || 'Unknown'))].sort((a, b) => a.localeCompare(b));
    el.innerHTML = `
        <div class="kpi-big" style="color:var(--primary)">${cities.length}</div>
        <div class="kpi-sub">unique cities with confirmed participants</div>
        <div style="margin-top:14px;display:flex;gap:12px;justify-content:center;flex-wrap:wrap">
            <div class="kpi-pill" style="background:#eff6ff;color:#1D4ED8">${confirmed.length} Total Registrations</div>
        </div>
        <div style="margin-top:16px;display:flex;flex-wrap:wrap;gap:8px;justify-content:center;max-height:180px;overflow-y:auto;padding:2px">
            ${cities.map(c => `<span class="kpi-pill" style="background:var(--bg);color:var(--dark);font-weight:500">${escHtml(c)}</span>`).join('')}
        </div>`;
}

function renderTopCirclesByParticipants(parts) {
    const confirmed = parts.filter(p => p.status === 'Confirmed');
    renderBarSet('topCirclesBars', countBy(confirmed, p => p.hubLeader, 'Unknown'), '#BE185D');
}

function renderParticipantMembership(parts) {
    renderBarSet('partMemberBars', countBy(parts, p => p.membership), '#1D4ED8');
}

function renderCircleFillRate(hubs, parts) {
    const el = document.getElementById('fillRateBars');
    if (!el) return;
    const approved = hubs.filter(h => h.status === 'Approved');
    if (!approved.length) { el.innerHTML = '<div class="a-no-data">No approved circles yet</div>'; return; }
    el.classList.add('chart-scroll');
    const data = approved.map(h => {
        const cap = parseInt(h.capacity) || 0;
        const reg = parts.filter(p => String(p.hubId) === String(h.id) && p.status === 'Confirmed').length;
        const pct = cap > 0 ? Math.min(100, Math.round(reg/cap*100)) : 0;
        return { name: h.fullName, cap, reg, pct };
    }).sort((a,b) => b.pct - a.pct);
    el.innerHTML = data.map(d => {
        const col = d.pct >= 90 ? '#B91C1C' : d.pct >= 60 ? '#B45309' : '#15803D';
        return `<div class="bar-row">
            <div class="bar-label-row">
                <span style="max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${escHtml(d.name)}">${escHtml(d.name)}</span>
                <strong style="color:${col}">${d.reg}/${d.cap} (${d.pct}%)</strong>
            </div>
            <div class="bar-track"><div class="bar-fill" style="--pct:${d.pct/100};background:${col}"></div></div>
        </div>`;
    }).join('');
}

function renderCancellationKpi(parts) {
    const el = document.getElementById('cancellationKpi');
    if (!el) return;
    const total     = parts.length;
    const cancelled = parts.filter(p => p.status === 'Cancelled').length;
    const confirmed = total - cancelled;
    const rate      = total ? Math.round(cancelled/total*100) : 0;
    const col       = rate > 20 ? '#B91C1C' : rate > 10 ? '#B45309' : '#15803D';
    el.innerHTML = `
        <div class="kpi-big" style="color:${col}">${rate}%</div>
        <div class="kpi-sub">of all registrations cancelled</div>
        <div style="margin-top:20px;display:flex;gap:12px;justify-content:center;flex-wrap:wrap">
            <div class="kpi-pill" style="background:#dcfce7;color:#15803D">${confirmed} Confirmed</div>
            <div class="kpi-pill" style="background:#fee2e2;color:#B91C1C">${cancelled} Cancelled</div>
        </div>`;
}

// Priority expansion cities — shown even at 0 approved Circles so gaps are visible at a glance.
const TARGET_CITIES = [
    'Mumbai', 'Bengaluru', 'Pune', 'Hyderabad', 'Chennai', 'Thane', 'Delhi', 'Kolkata',
    'Ahmedabad', 'Vadodara', 'Navi Mumbai', 'Jaipur', 'Surat', 'Gurugram', 'Coimbatore',
    'Aurangabad', 'Nashik', 'Chandigarh', 'Lucknow', 'Noida', 'Kalyan-Dombivli', 'Indore',
    'Guwahati', 'Kanpur', 'Rajkot', 'Faridabad', 'Jalgaon', 'Nagpur', 'Kolhapur', 'Goa',
    'Howrah', 'Ghaziabad', 'Kochi', 'Mangaluru', 'Navsari', 'Valsad', 'Belagavi', 'Mysuru',
    'Bhubaneswar', 'Amravati',
];
// City names as stored in some existing records that should count toward a target city above.
const CITY_ALIASES = { 'Gurgaon (Gurugram)': 'Gurugram' };

function renderCitiesKpi(hubs) {
    const counts = {};
    TARGET_CITIES.forEach(city => { counts[city] = 0; });
    hubs.filter(h => h.status === 'Approved' && h.city).forEach(h => {
        const city = CITY_ALIASES[h.city] || h.city;
        counts[city] = (counts[city] || 0) + 1;
    });
    renderBarSet('citiesKpi', counts, 'var(--primary)');
}

function renderCitiesNeedingCircles(hubs) {
    const el = document.getElementById('citiesNeedingList');
    if (!el) return;
    const approvedCities = new Set();
    hubs.filter(h => h.status === 'Approved' && h.city).forEach(h => {
        approvedCities.add(CITY_ALIASES[h.city] || h.city);
    });
    const missing = TARGET_CITIES.filter(city => !approvedCities.has(city));
    if (!missing.length) {
        el.innerHTML = '<div class="a-no-data" style="color:#15803D">Every target city has an approved Circle!</div>';
        return;
    }
    el.classList.add('chart-scroll');
    el.innerHTML = `
        <div class="empty-circle-count">${missing.length} of ${TARGET_CITIES.length} target cities still need a Circle</div>
        <div class="empty-circles-grid">${
            missing.map(city => `
                <div class="empty-circle-row">
                    <span class="ec-dot"></span>
                    <div class="ec-name">${escHtml(city)}</div>
                </div>`).join('')
        }</div>`;
}

function renderCirclesWithNoParticipants(hubs, parts) {
    const el = document.getElementById('noParticipantsList');
    if (!el) return;
    const hubsWithParts = new Set(parts.filter(p => p.status === 'Confirmed').map(p => String(p.hubId)));
    const empty = hubs.filter(h => h.status === 'Approved' && !hubsWithParts.has(String(h.id)));
    if (!empty.length) {
        el.innerHTML = '<div class="a-no-data" style="color:#15803D">All approved circles have at least one participant!</div>';
        return;
    }
    el.classList.add('chart-scroll');
    el.innerHTML = `
        <div class="empty-circle-count">${empty.length} circle${empty.length > 1 ? 's' : ''} still need${empty.length === 1 ? 's' : ''} participants</div>
        <div class="empty-circles-grid">${
            empty.map(h => `
                <div class="empty-circle-row">
                    <span class="ec-dot"></span>
                    <div>
                        <div class="ec-name">${escHtml(h.fullName)}</div>
                        <div class="ec-loc">${escHtml(h.city)}${h.area ? ' · '+escHtml(h.area) : ''}</div>
                    </div>
                </div>`).join('')
        }</div>`;
}

function setLowParticipantThreshold(n, btn) {
    lowParticipantThreshold = n;
    document.querySelectorAll('.lp-threshold-row .chip').forEach(c => c.classList.remove('active'));
    if (btn) btn.classList.add('active');
    // State metric (current fill level) — always the full dataset, not the date-range filter.
    renderLowParticipantCircles(allHubs, allParticipants, lowParticipantThreshold);
}

function renderLowParticipantCircles(hubs, parts, threshold) {
    const el = document.getElementById('lowParticipantCirclesList');
    if (!el) return;
    const countByHub = {};
    parts.filter(p => p.status === 'Confirmed').forEach(p => {
        countByHub[p.hubId] = (countByHub[p.hubId] || 0) + 1;
    });
    const matches = hubs
        .filter(h => h.status === 'Approved')
        .map(h => ({ hub: h, count: countByHub[String(h.id)] || 0 }))
        .filter(({ count }) => count <= threshold)
        .sort((a, b) => a.count - b.count);

    if (!matches.length) {
        el.innerHTML = `<div class="a-no-data" style="color:#15803D">No circles with ${threshold} or fewer participants!</div>`;
        return;
    }
    el.classList.add('chart-scroll');
    el.innerHTML = `
        <div class="empty-circle-count">${matches.length} circle${matches.length > 1 ? 's' : ''} with ${threshold} or fewer participants</div>
        <div class="empty-circles-grid">${
            matches.map(({ hub, count }) => `
                <div class="empty-circle-row">
                    <span class="ec-dot"></span>
                    <div>
                        <div class="ec-name">${escHtml(hub.fullName)}</div>
                        <div class="ec-loc">${escHtml(hub.city)}${hub.area ? ' · '+escHtml(hub.area) : ''} — <strong>${count}</strong> participant${count === 1 ? '' : 's'}</div>
                    </div>
                </div>`).join('')
        }</div>`;
}

// ══ COMBINED CHARTS ══

function renderSupplyVsDemand(hubs, parts) {
    const el = document.getElementById('supplyDemandBars');
    if (!el) return;
    const cityMap = {};
    hubs.filter(h => h.status === 'Approved').forEach(h => {
        cityMap[h.city] = cityMap[h.city] || { circles: 0, participants: 0 };
        cityMap[h.city].circles++;
    });
    parts.filter(p => p.status === 'Confirmed').forEach(p => {
        const c = p.hubCity || 'Unknown';
        cityMap[c] = cityMap[c] || { circles: 0, participants: 0 };
        cityMap[c].participants++;
    });
    const sorted = Object.entries(cityMap).sort((a,b) => b[1].participants - a[1].participants);
    if (!sorted.length) { el.innerHTML = '<div class="a-no-data">No data yet</div>'; return; }
    el.classList.add('chart-scroll');
    const maxC = Math.max(...sorted.map(([,d]) => d.circles));
    const maxP = Math.max(...sorted.map(([,d]) => d.participants), 1);
    el.innerHTML = sorted.map(([city, d]) => `
        <div class="sd-row">
            <div class="sd-city">${escHtml(city)}</div>
            <div class="sd-bars">
                <div class="sd-bar-wrap">
                    <span class="sd-badge" style="background:#1D4ED8">Circles</span>
                    <div class="bar-track" style="flex:1"><div class="bar-fill" style="--pct:${d.circles/Math.max(maxC,1)};background:#1D4ED8"></div></div>
                    <span class="sd-val">${d.circles}</span>
                </div>
                <div class="sd-bar-wrap">
                    <span class="sd-badge" style="background:#6D28D9">People</span>
                    <div class="bar-track" style="flex:1"><div class="bar-fill" style="--pct:${d.participants/maxP};background:#6D28D9"></div></div>
                    <span class="sd-val">${d.participants}</span>
                </div>
            </div>
        </div>`).join('');
}

function renderCapacityVsRegistered(hubs, parts) {
    const el = document.getElementById('capacityVsRegistered');
    if (!el) return;
    const totalCap = hubs.filter(h => h.status === 'Approved').reduce((s,h) => s + (parseInt(h.capacity)||0), 0);
    const totalReg = parts.filter(p => p.status === 'Confirmed').length;
    const pct      = totalCap > 0 ? Math.min(100, Math.round(totalReg/totalCap*100)) : 0;
    const col      = pct >= 90 ? '#B91C1C' : pct >= 60 ? '#B45309' : '#1D4ED8';
    el.innerHTML = `
        <div style="text-align:center;padding:8px 0">
            <div class="kpi-big" style="color:${col}">${pct}%</div>
            <div class="kpi-sub">Overall Fill Rate</div>
            <div class="cap-prog-track"><div class="cap-prog-fill" style="--pct:${pct/100};background:${col}"></div></div>
            <div style="display:flex;justify-content:space-between;font-size:13px;color:var(--muted);margin-top:6px">
                <span>${totalReg} Registered</span>
                <span>${totalCap} Total Spots</span>
            </div>
            <div style="margin-top:16px;display:flex;gap:10px;justify-content:center;flex-wrap:wrap">
                <div class="kpi-pill" style="background:#eff6ff;color:#1D4ED8">${totalCap - totalReg} Spots Available</div>
                <div class="kpi-pill" style="background:#f0fdf4;color:#15803D">${totalReg} Filled</div>
            </div>
        </div>`;
}

// Per-city version of "Total Capacity vs Registered" — that KPI is a single
// global number, this breaks it down city by city so you can see e.g. "Mumbai
// is at 92% capacity" vs "Pune only has 40% filled" at a glance, same visual
// language as renderCircleFillRate (which is per-circle, not per-city).
function renderCityCapacityFill(hubs, parts) {
    const el = document.getElementById('cityCapacityFillBars');
    if (!el) return;
    const approved = hubs.filter(h => h.status === 'Approved');
    if (!approved.length) { el.innerHTML = '<div class="a-no-data">No approved circles yet</div>'; return; }

    const cityMap = {};
    approved.forEach(h => {
        const city = h.city || 'Unknown';
        cityMap[city] = cityMap[city] || { capacity: 0, filled: 0 };
        cityMap[city].capacity += parseInt(h.capacity) || 0;
    });
    parts.filter(p => p.status === 'Confirmed').forEach(p => {
        const city = p.hubCity || 'Unknown';
        if (!cityMap[city]) return; // participant's circle isn't in the approved set above
        cityMap[city].filled++;
    });

    const data = Object.entries(cityMap)
        .map(([city, d]) => ({ city, ...d, pct: d.capacity > 0 ? Math.min(100, Math.round(d.filled / d.capacity * 100)) : 0 }))
        .sort((a, b) => b.pct - a.pct);

    el.classList.add('chart-scroll');
    el.innerHTML = data.map(d => {
        const col = d.pct >= 90 ? '#B91C1C' : d.pct >= 60 ? '#B45309' : '#15803D';
        return `<div class="bar-row">
            <div class="bar-label-row">
                <span>${escHtml(d.city)}</span>
                <strong style="color:${col}">${d.filled}/${d.capacity} (${d.pct}%)</strong>
            </div>
            <div class="bar-track"><div class="bar-fill" style="--pct:${d.pct/100};background:${col}"></div></div>
        </div>`;
    }).join('');
}

// ═══════════════════ TOAST NOTIFICATIONS ═══════════════════
// Keyed by "type:message" so repeated identical failures (e.g. tab-switches
// that re-trigger the same failed fetch) refresh the existing toast instead
// of stacking a duplicate on top of it.
const _activeToasts = new Map();

function showToast(message, type = 'info') {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const key = `${type}:${message}`;

    const existing = _activeToasts.get(key);
    if (existing) {
        clearTimeout(existing.timer);
        existing.timer = setTimeout(() => dismissToast(key), type === 'error' ? 5000 : 3500);
        existing.el.classList.remove('toast-pulse');
        void existing.el.offsetWidth; // restart the CSS animation
        existing.el.classList.add('toast-pulse');
        return;
    }

    const iconMap = { success: 'icon-check-circle', error: 'icon-alert-circle', warning: 'icon-alert-triangle', info: 'icon-info' };
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.innerHTML = `<svg class="icon toast-icon"><use href="#${iconMap[type] || 'icon-info'}"></use></svg><span class="toast-text">${escHtml(message)}</span>`;
    container.appendChild(toast);

    const duration = type === 'error' ? 5000 : 3500;
    const timer = setTimeout(() => dismissToast(key), duration);
    _activeToasts.set(key, { el: toast, timer });
}

function dismissToast(key) {
    const entry = _activeToasts.get(key);
    if (!entry) return;
    _activeToasts.delete(key);
    entry.el.classList.add('out');
    entry.el.addEventListener('animationend', () => entry.el.remove(), { once: true });
}

// ═══════════════════ SIDEBAR TOGGLE ═══════════════════
function toggleSidebar() {
    const sidebar  = document.getElementById('sidebar');
    const overlay  = document.getElementById('sidebarOverlay');
    const isOpen   = sidebar.classList.contains('open');
    sidebar.classList.toggle('open', !isOpen);
    overlay.classList.toggle('visible', !isOpen);
}

function closeSidebar() {
    document.getElementById('sidebar')?.classList.remove('open');
    document.getElementById('sidebarOverlay')?.classList.remove('visible');
}

// ═══════════════════════════════════════════════════════════════
//  ADMIN — PARTICIPANT MANAGEMENT
// ═══════════════════════════════════════════════════════════════

function updateParticipantStats() {
    const parts     = allParticipants;
    const total     = parts.length;
    const pending   = parts.filter(p => p.status === 'Pending').length;
    const confirmed = parts.filter(p => p.status === 'Confirmed').length;
    const cancelled = parts.filter(p => p.status === 'Cancelled').length;
    const hubs      = new Set(parts.map(p => p.hubId)).size;

    animateCount('pStatTotal',     total);
    animateCount('pStatPending',   pending);
    animateCount('pStatConfirmed', confirmed);
    animateCount('pStatCancelled', cancelled);
    animateCount('pStatHubs',      hubs);
}

function applyParticipantFilters() {
    const q     = (document.getElementById('pSearchInput')?.value || '').toLowerCase().trim();
    const clear = document.getElementById('pSearchClear');
    if (clear) clear.classList.toggle('visible', q.length > 0);

    let parts = [...allParticipants];
    if (currentPFilter !== 'all') parts = parts.filter(p => p.status === currentPFilter);
    if (q) parts = parts.filter(p =>
        (p.fullName || '').toLowerCase().includes(q) ||
        (p.email || '').toLowerCase().includes(q) ||
        (p.hubCity || '').toLowerCase().includes(q) ||
        (p.hubLeader || '').toLowerCase().includes(q)
    );
    parts = applyParticipantColumnFilters(parts);
    renderParticipantTable(parts);
}

function setPFilter(filter, btn) {
    currentPFilter = filter;
    document.querySelectorAll('[data-pfilter]').forEach(c => c.classList.remove('active'));
    if (btn) btn.classList.add('active');
    applyParticipantFilters();
}

function clearParticipantSearch() {
    const el = document.getElementById('pSearchInput');
    if (el) { el.value = ''; el.focus(); }
    document.getElementById('pSearchClear')?.classList.remove('visible');
    applyParticipantFilters();
}

function renderParticipantTable(parts) {
    const tbody   = document.getElementById('pTableBody');
    const emptyEl = document.getElementById('pTableEmpty');
    if (!tbody) return;

    if (!parts || parts.length === 0) {
        tbody.innerHTML = '';
        if (emptyEl) emptyEl.classList.add('visible');
        updateSelectAllStateP();
        return;
    }
    if (emptyEl) emptyEl.classList.remove('visible');

    tbody.innerHTML = parts.map(p => `
        <tr data-id="${escHtml(p.id)}">
            <td style="width:40px;position:sticky;left:0px;background:#fff;z-index:2" class="td-checkbox-col">
                <input type="checkbox" class="participant-row-checkbox" value="${escHtml(p.id)}" ${selectedParticipantIds.has(p.id) ? 'checked' : ''} onchange="toggleParticipantSelection('${escHtml(p.id)}', this.checked)" aria-label="Select ${escHtml(p.fullName || p.id)}">
            </td>
            <td class="td-id"   style="min-width:200px;position:sticky;left:40px;  background:#fff;z-index:2">${escHtml(p.id)}</td>
            <td class="td-name" style="min-width:140px;position:sticky;left:240px;background:#fff;z-index:2"><button class="name-link" onclick="viewParticipantDetails('${escHtml(p.id)}')">${escHtml(p.fullName)}</button></td>
            <td style="min-width:130px;position:sticky;left:380px;background:#fff;z-index:2;box-shadow:3px 0 8px rgba(0,0,0,.08)">${escHtml(p.mobile)}</td>
            <td class="td-email">${escHtml(p.email)}</td>
            <td>${escHtml(p.membership)}</td>
            <td class="td-name">${escHtml(p.hubLeader)}'s Circle</td>
            <td>${escHtml(p.hubCity)}</td>
            <td>${escHtml(p.hubArea)}</td>
            <td style="max-width:140px;overflow:hidden;text-overflow:ellipsis;font-size:13px;color:var(--muted)" title="${escHtml(p.note || '')}">${escHtml(p.note || '—')}</td>
            <td>${formatDate(p.registeredAt)}</td>
            <td>${participantStatusBadge(p.status)}</td>
            <td>
                <div class="action-btns">
                    ${p.status !== 'Confirmed'
                        ? actBtn('Confirm this registration', 'check', 'approve', `confirmParticipant('${escHtml(p.id)}')`)
                        : ''}
                    ${p.status !== 'Cancelled'
                        ? actBtn('Cancel this registration', 'x', 'reject', `cancelParticipant('${escHtml(p.id)}')`)
                        : ''}
                    ${p.status !== 'Pending'
                        ? actBtn('Reset to Pending', 'clock', 'reset', `resetParticipant('${escHtml(p.id)}')`)
                        : ''}
                    ${p.status === 'Confirmed'
                        ? actBtn(p.confirmationSentAt ? 'Resend the confirmation email' : 'Send the confirmation email',
                                 'mail', 'view', `sendParticipantConfirmationEmail('${escHtml(p.id)}')`,
                                 p.confirmationSentAt ? 'last sent ' + formatDate(p.confirmationSentAt) : 'never sent')
                        : ''}
                    ${p.status === 'Confirmed'
                        ? actBtn(p.eventReminderSentAt ? 'Resend the event reminder' : 'Send the event reminder',
                                 'bell', 'view', `sendParticipantEventReminderEmail('${escHtml(p.id)}')`,
                                 p.eventReminderSentAt ? 'last sent ' + formatDate(p.eventReminderSentAt) : 'never sent')
                        : ''}
                    ${actBtn('Transfer to another Circle', 'transfer', 'view', `openTransferParticipantsModal(['${escHtml(p.id)}'])`)}
                    ${actBtn('View full details', 'eye', 'view', `viewParticipantDetails('${escHtml(p.id)}')`)}
                    ${ACT_SEP}
                    ${actBtn('Delete this registration', 'trash', 'delete', `deleteParticipant('${escHtml(p.id)}')`)}
                </div>
            </td>
        </tr>
    `).join('');
    setTimeout(refreshScrollFade, 50);
    updateSelectAllStateP();
}

function participantStatusBadge(status) {
    const m = { 'Confirmed': 'badge-approved', 'Cancelled': 'badge-rejected' };
    return `<span class="badge ${m[status] || 'badge-pending'}">${status}</span>`;
}

// Returns the updated participant on success (or null on failure) — callers
// patch it into allParticipants instead of re-fetching the whole table.
async function updateParticipantStatus(id, status) {
    try {
        const res = await adminFetch(`${API_BASE}/api/admin/participants/${id}/status`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status }),
        });
        if (!res.ok) return null;
        return await res.json();
    } catch (e) {
        if (e.message !== 'Unauthorized') showToast('Could not reach the server.', 'error');
        return null;
    }
}

// Unlike hubs, the participants list is a JOIN (hubLeader/hubCity/hubArea/
// hubVenue come from the hubs table) but the status PATCH response is a plain
// participants row without those fields — so this merges onto the existing
// entry rather than replacing it outright, to avoid blanking those columns.
function patchParticipantLocally(updatedParticipant) {
    const idx = allParticipants.findIndex(p => String(p.id) === String(updatedParticipant.id));
    if (idx !== -1) Object.assign(allParticipants[idx], updatedParticipant);
}

function refreshParticipantViews() {
    updateParticipantStats();
    applyParticipantFilters();
}

// See createStatusChangeAction above (defined with the Hubs approve/reject/reset instances).
const confirmParticipant = createStatusChangeAction({
    findRecord: id => allParticipants.find(p => String(p.id) === String(id)),
    updateFn: updateParticipantStatus,
    patchLocallyFn: patchParticipantLocally,
    refreshViewsFn: refreshParticipantViews,
    status: 'Confirmed',
    title: 'Confirm Registration',
    message: p => `Confirm <strong>${escHtml(p.fullName)}</strong>'s registration? This will send them a confirmation email.`,
    icon: '✅',
    btnText: 'Confirm',
    successMsg: 'Registration confirmed.',
    failMsg: 'Failed to confirm registration.',
});

// Unlike confirmParticipant/resetParticipant, this never looked its record up
// even pre-refactor — the modal message is static, so no lookup is needed.
const cancelParticipant = createStatusChangeAction({
    updateFn: updateParticipantStatus,
    patchLocallyFn: patchParticipantLocally,
    refreshViewsFn: refreshParticipantViews,
    status: 'Cancelled',
    title: 'Cancel Registration',
    message: 'Are you sure you want to cancel this participant registration? This will send them a cancellation email.',
    icon: '❌',
    btnText: 'Yes, Cancel',
    danger: true,
    successMsg: 'Registration cancelled.',
    failMsg: 'Failed to cancel registration.',
});

const resetParticipant = createStatusChangeAction({
    findRecord: id => allParticipants.find(p => String(p.id) === String(id)),
    updateFn: updateParticipantStatus,
    patchLocallyFn: patchParticipantLocally,
    refreshViewsFn: refreshParticipantViews,
    status: 'Pending',
    title: 'Reset to Pending',
    message: p => `Reset <strong>${escHtml(p.fullName)}</strong>'s registration back to Pending? No email is sent for this — you can then Confirm or Cancel again to trigger a fresh notification.`,
    icon: '↩️',
    btnText: 'Reset',
    successMsg: 'Registration reset to Pending.',
    failMsg: 'Failed to reset registration.',
});

// ═══════════════════ BULK SELECTION (PARTICIPANTS) ═══════════════════
// See createSelectionController above (defined with the Hubs instance).
const participantSelection = createSelectionController({
    selectedIds: selectedParticipantIds,
    rowSelector: '#pTableBody .participant-row-checkbox',
    selectAllId: 'selectAllParticipants',
    barId: 'partBulkBar',
    countId: 'partBulkCount',
});
function toggleParticipantSelection(id, checked) { participantSelection.toggle(id, checked); }
function toggleSelectAllParticipants(checked) { participantSelection.toggleSelectAll(checked); }
function updateSelectAllStateP() { participantSelection.updateSelectAllState(); }
function updateBulkBarP() { participantSelection.updateBulkBar(); }
function clearParticipantSelection() { participantSelection.clear(); }

function bulkUpdateParticipants(status) {
    if (selectedParticipantIds.size === 0) return;
    const ids   = [...selectedParticipantIds];
    const count = ids.length;
    const plural = count > 1 ? 's' : '';
    const copy = {
        Confirmed: { verb: 'confirm', title: 'Confirm', btnText: 'Confirm',     emoji: '✅', danger: false, note: ' This will send a confirmation email to each of them.' },
        Cancelled: { verb: 'cancel',  title: 'Cancel',  btnText: 'Yes, Cancel', emoji: '❌', danger: true,  note: ' This will send a cancellation email to each of them.' },
        Pending:   { verb: 'reset',   title: 'Reset',   btnText: 'Reset',       emoji: '↩️', danger: false, note: ' No emails are sent for this.' },
    }[status];
    if (!copy) return;

    pendingBulkActionP = { ids, status };
    openConfirmModal(
        `${copy.title} ${count} Registration${plural}`,
        `Are you sure you want to ${copy.verb} <strong>${count}</strong> selected registration${plural}?${copy.note}`,
        copy.emoji,
        executeBulkUpdateParticipants,
        copy.btnText,
        copy.danger
    );
}

async function executeBulkUpdateParticipants() {
    if (!pendingBulkActionP) return;
    const { ids, status } = pendingBulkActionP;
    closeConfirmModal();
    pendingBulkActionP = null;

    let successCount = 0;
    for (const id of ids) {
        const updated = await updateParticipantStatus(id, status);
        if (updated) { patchParticipantLocally(updated); successCount++; }
    }
    clearParticipantSelection();
    refreshParticipantViews();

    if (successCount === ids.length) {
        showToast(`${successCount} registration${successCount > 1 ? 's' : ''} updated successfully!`, 'success');
    } else {
        showToast(`${successCount}/${ids.length} updated — some failed, please check and retry.`, 'warning');
    }
}

// ═══════════════════ CONFIRMATION EMAIL — SEND / RESEND ═══════════════════
// Same pattern as the hub roster send — see createSingleEmailSendAction /
// createBulkEmailSender above.

async function refreshParticipantEmailViews() {
    await loadParticipants();
    updateParticipantStats();
    applyParticipantFilters();
}

const sendParticipantConfirmationEmail = createSingleEmailSendAction({
    findRecord: id => allParticipants.find(x => String(x.id) === String(id)),
    endpointFor: id => `/api/admin/participants/${id}/send-confirmation`,
    titleFn: p => p.confirmationSentAt ? 'Resend Confirmation Email' : 'Send Confirmation Email',
    messageFn: p => `Email <strong>${escHtml(p.fullName)}</strong> their registration confirmation for ${escHtml(p.hubLeader)}'s circle in ${escHtml(p.hubCity)}? This sends a real email immediately.`,
    icon: '📩',
    successMsg: 'Confirmation email sent.',
    failMsg: 'Failed to send confirmation email.',
    // Single-send only refreshed the table+filters, not the stat cards — kept
    // as-is (only the bulk sender below also updates stats).
    refreshFn: async () => { await loadParticipants(); applyParticipantFilters(); },
});

const executeBulkSendParticipantConfirmations = createBulkEmailSender({
    endpointFor: id => `/api/admin/participants/${id}/send-confirmation`,
    finalize: refreshParticipantEmailViews,
    noun: 'confirmation email',
    skippedReason: 'not Confirmed',
});

// Only targets Confirmed participants who've never received a confirmation
// email (confirmationSentAt is empty) — catches up stragglers (imported data,
// a send that failed, anyone confirmed before this feature existed) without
// re-emailing everyone who's already gotten one.
function sendUnsentParticipantConfirmations() {
    const unsent = allParticipants.filter(p => p.status === 'Confirmed' && !p.confirmationSentAt);
    if (unsent.length === 0) {
        showToast('Every confirmed participant has already been sent a confirmation email.', 'success');
        return;
    }
    const count = unsent.length;
    const plural = count > 1 ? 's' : '';
    openConfirmModal(
        `Send Confirmation Email${plural} to ${count} Never-Sent Participant${plural}`,
        `Email <strong>${count}</strong> confirmed participant${plural} who have never received a confirmation email? This sends real emails immediately.`,
        '📩',
        () => { closeConfirmModal(); executeBulkSendParticipantConfirmations(unsent.map(p => p.id)); },
        'Send',
        false
    );
}

// One-click version — emails every currently Confirmed participant, regardless
// of whether they've been sent one before. Useful as a blanket reminder.
function sendAllParticipantConfirmations() {
    const confirmed = allParticipants.filter(p => p.status === 'Confirmed');
    if (confirmed.length === 0) {
        showToast('No confirmed participants to send to.', 'warning');
        return;
    }
    const count = confirmed.length;
    const plural = count > 1 ? 's' : '';
    openConfirmModal(
        `Send Confirmation Email to All ${count} Confirmed Participant${plural}`,
        `Email <strong>all ${count}</strong> confirmed participant${plural} their registration confirmation as a reminder? This sends real emails immediately.`,
        '📩',
        () => { closeConfirmModal(); executeBulkSendParticipantConfirmations(confirmed.map(p => p.id)); },
        'Send to All',
        false
    );
}

// ═══════════════════ EVENT REMINDER EMAIL — SEND / RESEND ═══════════════════
// Same pattern as the confirmation email block above ("5 days to go" reminder
// with the schedule image and the circle leader's contact details).

const sendParticipantEventReminderEmail = createSingleEmailSendAction({
    findRecord: id => allParticipants.find(x => String(x.id) === String(id)),
    endpointFor: id => `/api/admin/participants/${id}/send-event-reminder`,
    titleFn: p => p.eventReminderSentAt ? 'Resend Event Reminder' : 'Send Event Reminder',
    messageFn: p => `Email <strong>${escHtml(p.fullName)}</strong> the "5 days to go" reminder for ${escHtml(p.hubLeader)}'s circle in ${escHtml(p.hubCity)}? This sends a real email immediately.`,
    icon: '⏰',
    successMsg: 'Event reminder sent.',
    failMsg: 'Failed to send event reminder.',
    refreshFn: async () => { await loadParticipants(); applyParticipantFilters(); },
});

const executeBulkSendParticipantEventReminders = createBulkEmailSender({
    endpointFor: id => `/api/admin/participants/${id}/send-event-reminder`,
    finalize: refreshParticipantEmailViews,
    noun: 'event reminder',
    skippedReason: 'not Confirmed',
});

// Only targets Confirmed participants who've never received this reminder yet.
function sendUnsentParticipantEventReminders() {
    const unsent = allParticipants.filter(p => p.status === 'Confirmed' && !p.eventReminderSentAt);
    if (unsent.length === 0) {
        showToast('Every confirmed participant has already been sent the event reminder.', 'success');
        return;
    }
    const count = unsent.length;
    const plural = count > 1 ? 's' : '';
    openConfirmModal(
        `Send Event Reminder${plural} to ${count} Never-Sent Participant${plural}`,
        `Email <strong>${count}</strong> confirmed participant${plural} who have never received the "5 days to go" reminder? This sends real emails immediately.`,
        '⏰',
        () => { closeConfirmModal(); executeBulkSendParticipantEventReminders(unsent.map(p => p.id)); },
        'Send',
        false
    );
}

// One-click version — emails every currently Confirmed participant, regardless
// of whether they've been sent one before.
function sendAllParticipantEventReminders() {
    const confirmed = allParticipants.filter(p => p.status === 'Confirmed');
    if (confirmed.length === 0) {
        showToast('No confirmed participants to send to.', 'warning');
        return;
    }
    const count = confirmed.length;
    const plural = count > 1 ? 's' : '';
    openConfirmModal(
        `Send Event Reminder to All ${count} Confirmed Participant${plural}`,
        `Email <strong>all ${count}</strong> confirmed participant${plural} the "5 days to go" reminder? This sends real emails immediately.`,
        '⏰',
        () => { closeConfirmModal(); executeBulkSendParticipantEventReminders(confirmed.map(p => p.id)); },
        'Send to All',
        false
    );
}

// Permanently delete a participant — frees up their email/mobile so they can
// register again (e.g. for a different Circle).
function deleteParticipant(id) {
    openConfirmModal(
        'Delete Participant',
        'Permanently delete this registration? This frees up their email and mobile so they can register again (e.g. for a different Circle). This cannot be undone.',
        '🗑️',
        async () => {
            try {
                const res = await adminFetch(`${API_BASE}/api/admin/participants/${id}`, { method: 'DELETE' });
                if (res.ok) {
                    showToast('Participant deleted.', 'success');
                    await loadParticipants();
                    updateParticipantStats();
                    applyParticipantFilters();
                } else {
                    showToast('Failed to delete participant.', 'error');
                }
            } catch (e) {
                if (e.message !== 'Unauthorized') showToast('Could not reach the server.', 'error');
            }
            closeConfirmModal();
        },
        'Delete',
        true
    );
}

function viewHubParticipants(hubId) {
    const hub = allHubs.find(h => String(h.id) === String(hubId));
    if (!hub) return;
    const hubParticipants = allParticipants.filter(p => String(p.hubId) === String(hubId));
    const activeCount = hubParticipants.filter(p => p.status !== 'Cancelled').length;

    const titleEl = document.getElementById('detailsTitle');
    if (titleEl) titleEl.textContent = `${hub.fullName}'s Circle — Participants`;

    const content = document.getElementById('detailsContent');
    const participantRows = hubParticipants.length === 0
        ? `<div style="text-align:center;padding:24px 0;color:var(--muted);font-size:14px">No participants registered for this circle yet.</div>`
        : hubParticipants.map(p => `
            <div onclick="viewParticipantFromHub('${escHtml(p.id)}')" style="cursor:pointer;padding:14px 16px;border:1px solid var(--border);border-radius:10px;margin-bottom:8px;display:flex;align-items:center;gap:14px;transition:background .15s" onmouseover="this.style.background='var(--light)'" onmouseout="this.style.background=''">
                <div style="width:36px;height:36px;border-radius:50%;background:var(--primary);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:15px;flex-shrink:0">${escHtml(p.fullName.charAt(0).toUpperCase())}</div>
                <div style="flex:1;min-width:0">
                    <div style="font-weight:600;color:var(--dark);margin-bottom:2px">${escHtml(p.fullName)}</div>
                    <div style="font-size:13px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escHtml(p.email)} &middot; ${escHtml(p.mobile)}</div>
                    <div style="font-size:13px;color:var(--muted);margin-top:1px">${escHtml(p.membership)}</div>
                </div>
                <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px;flex-shrink:0">
                    ${participantStatusBadge(p.status)}
                    <span style="font-size:11px;color:var(--muted)">${formatDate(p.registeredAt)}</span>
                </div>
            </div>
        `).join('');

    content.innerHTML = `
        <div class="detail-section">
            <h3>Circle Info</h3>
            <div class="detail-grid">
                <div class="detail-item"><label>Circle Host</label><span>${escHtml(hub.fullName)}</span></div>
                <div class="detail-item"><label>City</label><span>${escHtml(hub.city)}</span></div>
                <div class="detail-item"><label>Area</label><span>${escHtml(hub.area)}</span></div>
                <div class="detail-item"><label>Status</label><span>${statusBadge(hub.status)}</span></div>
            </div>
        </div>
        <div class="detail-section">
            <h3>Participants <span style="background:var(--primary);color:#fff;border-radius:20px;padding:1px 10px;font-size:13px;font-weight:600;margin-left:6px;vertical-align:middle">${activeCount}${activeCount !== hubParticipants.length ? ` / ${hubParticipants.length}` : ''}</span></h3>
            ${participantRows}
        </div>
    `;
    openDetailsOverlay();
}

function viewParticipantFromHub(id) {
    closeDetailsModal();
    setTimeout(() => viewParticipantDetails(id), 120);
}

function viewParticipantDetails(id) {
    const p = allParticipants.find(p => String(p.id) === String(id));
    if (!p) return;
    const titleEl = document.getElementById('detailsTitle');
    if (titleEl) titleEl.textContent = 'Participant Details';
    const content = document.getElementById('detailsContent');
    content.innerHTML = `
        <div class="detail-section">
            <h3>Participant Info</h3>
            <div class="detail-grid">
                <div class="detail-item"><label>Participant ID</label><span style="color:var(--primary);font-family:monospace">${escHtml(p.id)}</span></div>
                <div class="detail-item"><label>Status</label><span>${participantStatusBadge(p.status)}</span></div>
                <div class="detail-item"><label>Registration Date</label><span>${formatDate(p.registeredAt)}</span></div>
                <div class="detail-item"><label>Membership</label><span>${escHtml(p.membership)}</span></div>
            </div>
        </div>
        <div class="detail-section">
            <h3>Personal Details</h3>
            <div class="detail-grid">
                <div class="detail-item"><label>Full Name</label><span>${escHtml(p.fullName)}</span></div>
                <div class="detail-item"><label>Email</label><span>${escHtml(p.email)}</span></div>
                <div class="detail-item"><label>Mobile</label><span>${escHtml(p.mobile)}</span></div>
            </div>
        </div>
        <div class="detail-section">
            <h3>Circle Details</h3>
            <div class="detail-grid">
                <div class="detail-item"><label>Circle Host</label><span>${escHtml(p.hubLeader)}</span></div>
                <div class="detail-item"><label>City</label><span>${escHtml(p.hubCity)}</span></div>
                <div class="detail-item"><label>Area</label><span>${escHtml(p.hubArea)}</span></div>
                <div class="detail-item"><label>Venue Type</label><span>${escHtml(p.hubVenue || '—')}</span></div>
            </div>
        </div>
        ${p.note ? `<div class="detail-section"><h3>Note from Participant</h3><p style="font-size:14px;color:var(--text);line-height:1.65">"${escHtml(p.note)}"</p></div>` : ''}
    `;
    openDetailsOverlay();
}

// ═══════════════════ TRANSFER PARTICIPANT(S) TO ANOTHER CIRCLE ═══════════════════
let pendingTransferParticipantIds = [];

async function openTransferParticipantsModal(participantIds) {
    if (!participantIds || participantIds.length === 0) return;
    pendingTransferParticipantIds = participantIds;

    const titleEl = document.getElementById('detailsTitle');
    if (titleEl) titleEl.textContent = `Transfer Participant${participantIds.length > 1 ? 's' : ''}`;
    const content = document.getElementById('detailsContent');
    content.innerHTML = `<p style="color:var(--muted)">Loading circles…</p>`;
    openDetailsOverlay();

    await loadHubs(); // refresh allHubs so capacity/counts are current
    const approved = allHubs.filter(h => h.status === 'Approved');
    const countByHub = {};
    allParticipants.filter(p => p.status !== 'Cancelled').forEach(p => { countByHub[p.hubId] = (countByHub[p.hubId] || 0) + 1; });

    const names = participantIds
        .map(id => allParticipants.find(p => p.id === id))
        .filter(Boolean)
        .map(p => p.fullName);

    content.innerHTML = `
        <p style="color:var(--muted);font-size:14px;margin-bottom:16px">
            Moving <strong>${participantIds.length}</strong> participant${participantIds.length > 1 ? 's' : ''}
            ${names.length ? `(${names.map(n => escHtml(n)).join(', ')})` : ''} to a different circle.
            Each one gets an email showing their old and new Circle Leader/venue — no action needed from them.
        </p>
        <div class="detail-item">
            <label>Destination Circle</label>
            <input type="text" id="transferHubSearch" class="form-input" placeholder="Search by leader, city, or area..." oninput="filterTransferHubList()">
        </div>
        <div id="transferHubList" style="max-height:320px;overflow-y:auto;border:1.5px solid var(--border);border-radius:var(--radius-sm);padding:10px;margin-top:10px">
            ${approved.length === 0 ? '<p style="color:var(--muted);font-size:13px">No approved circles found.</p>' : approved.map(h => {
                const count = countByHub[h.id] || 0;
                const capNum = parseInt(h.capacity, 10);
                const full = !isNaN(capNum) && capNum > 0 && count >= capNum;
                return `
                <label class="transfer-hub-option" data-search="${escHtml((h.fullName + ' ' + h.city + ' ' + h.area).toLowerCase())}" style="display:flex;align-items:center;gap:10px;padding:8px 4px;font-size:14px;cursor:pointer;border-bottom:1px solid var(--border)">
                    <input type="radio" name="transferHub" value="${escHtml(h.id)}">
                    <span>
                        <strong>${escHtml(h.fullName)}</strong> — ${escHtml(h.city)}, ${escHtml(h.area)}
                        <span style="color:var(--muted);font-size:13px"> (${count}/${escHtml(h.capacity)}${full ? ', FULL' : ''})</span>
                    </span>
                </label>`;
            }).join('')}
        </div>
        <div class="modal-btns">
            <button class="btn-outline" onclick="closeDetailsModal()">Cancel</button>
            <button class="btn-primary" onclick="submitTransferParticipants()">Transfer</button>
        </div>
    `;
}

// Shared by the Transfer and Combine modals' hub-picker search boxes — both
// filter a list of `.{prefix}-hub-option` rows by a `data-search` attribute.
function filterHubOptionList(searchInputId, optionClass) {
    const q = (document.getElementById(searchInputId)?.value || '').trim().toLowerCase();
    document.querySelectorAll(`.${optionClass}`).forEach(el => {
        el.style.display = (!q || el.dataset.search.includes(q)) ? 'flex' : 'none';
    });
}

function filterTransferHubList() {
    filterHubOptionList('transferHubSearch', 'transfer-hub-option');
}

async function submitTransferParticipants() {
    const selected = document.querySelector('input[name="transferHub"]:checked');
    if (!selected) { showToast('Please select a destination circle.', 'error'); return; }
    const newHubId = selected.value;

    try {
        const res = await adminFetch(`${API_BASE}/api/admin/participants/transfer`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ participantIds: pendingTransferParticipantIds, newHubId }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) { showToast(data.error || 'Could not transfer participants.', 'error'); return; }
        showToast(
            `Transferred ${data.transferred} participant${data.transferred === 1 ? '' : 's'}` +
            (data.skipped ? ` (${data.skipped} skipped — already in that circle).` : '.'),
            'success'
        );
        closeDetailsModal();
        pendingTransferParticipantIds = [];
        clearParticipantSelection();
        await loadParticipants();
        updateParticipantStats();
        applyParticipantFilters();
    } catch (e) {
        if (e.message !== 'Unauthorized') showToast('Could not reach the server.', 'error');
    }
}

// ═══════════════════ COMBINE CIRCLES ═══════════════════
let pendingCombineClosingHubId = null;

async function openCombineHubModal(closingHubId) {
    const closingHub = allHubs.find(h => h.id === closingHubId);
    if (!closingHub) return;
    pendingCombineClosingHubId = closingHubId;

    const titleEl = document.getElementById('detailsTitle');
    if (titleEl) titleEl.textContent = `Combine ${closingHub.fullName}'s Circle`;
    const content = document.getElementById('detailsContent');
    content.innerHTML = `<p style="color:var(--muted)">Loading circles…</p>`;
    openDetailsOverlay();

    await loadHubs(); // refresh allHubs so participant counts are current
    const candidates = allHubs.filter(h => h.status === 'Approved' && h.id !== closingHubId);
    const countByHub = {};
    allParticipants.filter(p => p.status !== 'Cancelled').forEach(p => { countByHub[p.hubId] = (countByHub[p.hubId] || 0) + 1; });
    const closingCount = countByHub[closingHubId] || 0;

    content.innerHTML = `
        <p style="color:var(--muted);font-size:14px;margin-bottom:16px">
            This will move all <strong>${closingCount}</strong> active participant${closingCount === 1 ? '' : 's'} from
            <strong>${escHtml(closingHub.fullName)}'s</strong> Circle into whichever circle you pick below, and close
            ${escHtml(closingHub.fullName)}'s Circle. Everyone moved (and ${escHtml(closingHub.fullName)}) gets an
            email explaining the combination and the new address.
            <strong style="color:var(--danger)">This can't be undone automatically.</strong>
        </p>
        <div class="detail-item">
            <label>Combine With</label>
            <input type="text" id="combineHubSearch" class="form-input" placeholder="Search by leader, city, or area..." oninput="filterCombineHubList()">
        </div>
        <div id="combineHubList" style="max-height:320px;overflow-y:auto;border:1.5px solid var(--border);border-radius:var(--radius-sm);padding:10px;margin-top:10px">
            ${candidates.length === 0 ? '<p style="color:var(--muted);font-size:13px">No other approved circles found.</p>' : candidates.map(h => {
                const count = countByHub[h.id] || 0;
                return `
                <label class="combine-hub-option" data-search="${escHtml((h.fullName + ' ' + h.city + ' ' + h.area).toLowerCase())}" style="display:flex;align-items:center;gap:10px;padding:8px 4px;font-size:14px;cursor:pointer;border-bottom:1px solid var(--border)">
                    <input type="radio" name="combineHub" value="${escHtml(h.id)}">
                    <span>
                        <strong>${escHtml(h.fullName)}</strong> — ${escHtml(h.city)}, ${escHtml(h.area)}
                        <span style="color:var(--muted);font-size:13px"> (${count} participant${count === 1 ? '' : 's'})</span>
                    </span>
                </label>`;
            }).join('')}
        </div>
        <div class="modal-btns">
            <button class="btn-outline" onclick="closeDetailsModal()">Cancel</button>
            <button class="btn-primary" onclick="submitCombineHub()">Combine Circles</button>
        </div>
    `;
}

function filterCombineHubList() {
    filterHubOptionList('combineHubSearch', 'combine-hub-option');
}

async function submitCombineHub() {
    const selected = document.querySelector('input[name="combineHub"]:checked');
    if (!selected) { showToast('Please select a circle to combine with.', 'error'); return; }
    const targetHubId = selected.value;
    const closingHubId = pendingCombineClosingHubId;

    try {
        const res = await adminFetch(`${API_BASE}/api/admin/hubs/${closingHubId}/combine`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ targetHubId }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) { showToast(data.error || 'Could not combine circles.', 'error'); return; }
        showToast(
            `Combined — moved ${data.movedParticipants} participant${data.movedParticipants === 1 ? '' : 's'} into ${data.survivingHub.fullName}'s Circle.`,
            'success'
        );
        closeDetailsModal();
        pendingCombineClosingHubId = null;
        await loadHubs();
        await loadParticipants();
        applyFilters();
        updateStats();
    } catch (e) {
        if (e.message !== 'Unauthorized') showToast('Could not reach the server.', 'error');
    }
}

function confirmRevertMerge(id) {
    const hub = allHubs.find(h => String(h.id) === String(id));
    if (!hub) return;
    const survivor = allHubs.find(h => h.id === hub.mergedIntoHubId);
    pendingRegId = id;
    openConfirmModal(
        'Undo Merge',
        `Restore <strong>${escHtml(hub.fullName)}'s</strong> Circle? Participants still sitting in ` +
        `${survivor ? `<strong>${escHtml(survivor.fullName)}'s</strong> Circle` : 'the combined circle'} ` +
        `from this merge will move back automatically — anyone since transferred elsewhere is left alone.`,
        '↩️',
        executeRevertMerge,
        'Undo Merge'
    );
}

async function executeRevertMerge() {
    if (!pendingRegId) return;
    const id = pendingRegId;
    try {
        const res = await adminFetch(`${API_BASE}/api/admin/hubs/${id}/revert-merge`, { method: 'POST' });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            showToast(data.error || 'Could not undo this merge.', 'error');
        } else {
            showToast(
                `Restored — moved ${data.restoredParticipants} participant${data.restoredParticipants === 1 ? '' : 's'} back` +
                (data.skippedParticipants ? ` (${data.skippedParticipants} skipped — since moved elsewhere).` : '.'),
                'success'
            );
            await loadHubs();
            await loadParticipants();
            applyFilters();
            updateStats();
        }
    } catch (e) {
        if (e.message !== 'Unauthorized') showToast('Could not reach the server.', 'error');
    }
    closeConfirmModal();
    pendingRegId = null;
}

// ═══════════════════ MOVE TO NEXT EDITION ═══════════════════
function confirmMoveToNextEdition(id) {
    const hub = allHubs.find(h => String(h.id) === String(id));
    if (!hub) return;
    pendingRegId = id;
    openConfirmModal(
        'Move to Next Edition',
        `Carry <strong>${escHtml(hub.fullName)}'s</strong> Circle forward to Edition ${formSettings.activeEdition}? ` +
        `They'll be pre-approved with no re-application needed. Participants still register fresh for the new edition.`,
        '➡️',
        executeMoveToNextEdition,
        'Move to Next Edition'
    );
}

async function executeMoveToNextEdition() {
    if (!pendingRegId) return;
    const id = pendingRegId;
    try {
        const res = await adminFetch(`${API_BASE}/api/admin/hubs/${id}/move-to-next-edition`, { method: 'POST' });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            showToast(data.error || 'Could not move this circle to the next edition.', 'error');
        } else {
            showToast(`Moved — ${escHtml(data.newHub.fullName)}'s Circle is now set up for Edition ${data.newHub.edition}.`, 'success');
            await loadEditions();
            await loadHubs();
            refreshHubViews();
        }
    } catch (e) {
        if (e.message !== 'Unauthorized') showToast('Could not reach the server.', 'error');
    }
    closeConfirmModal();
    pendingRegId = null;
}

function bulkMoveToNextEdition() {
    const eligible = [...selectedHubIds].filter(id => {
        const h = allHubs.find(x => String(x.id) === String(id));
        return h && h.status === 'Approved' && !h.carriedOverToHubId;
    });
    if (eligible.length === 0) {
        showToast('No eligible circles selected — only Approved circles not yet moved can advance.', 'warning');
        return;
    }
    const count = eligible.length;
    pendingBulkAction = { ids: eligible };
    openConfirmModal(
        `Move ${count} Circle${count > 1 ? 's' : ''} to Next Edition`,
        `Carry <strong>${count}</strong> selected Circle Leader${count > 1 ? 's' : ''} forward to Edition ${formSettings.activeEdition}? ` +
        `They'll be pre-approved with no re-application needed.`,
        '➡️',
        executeBulkMoveToNextEdition,
        'Move Selected'
    );
}

async function executeBulkMoveToNextEdition() {
    if (!pendingBulkAction) return;
    const { ids } = pendingBulkAction;
    closeConfirmModal();
    pendingBulkAction = null;

    let successCount = 0;
    for (const id of ids) {
        try {
            const res = await adminFetch(`${API_BASE}/api/admin/hubs/${id}/move-to-next-edition`, { method: 'POST' });
            if (res.ok) successCount++;
        } catch (e) { /* continue with the rest */ }
    }
    clearHubSelection();
    await loadEditions();
    await loadHubs();
    refreshHubViews();

    if (successCount === ids.length) {
        showToast(`${successCount} circle${successCount > 1 ? 's' : ''} moved to the next edition!`, 'success');
    } else {
        showToast(`${successCount}/${ids.length} moved — some failed, please check and retry.`, 'warning');
    }
}

function exportParticipantsCSV() {
    const parts = allParticipants;
    if (!parts.length) { showToast('No participant data to export.', 'warning'); return; }
    const headers = ['Participant ID','Full Name','Email','Mobile','Membership','Circle Host','Circle City','Circle Area','Circle Venue','Note','Registration Date','Status'];
    const rows = parts.map(p => [
        p.id, p.fullName, p.email, p.mobile, p.membership,
        p.hubLeader, p.hubCity, p.hubArea, p.hubVenue || '',
        p.note || '', formatDate(p.registeredAt), p.status
    ].map(v => `"${String(v).replace(/"/g, '""')}"`).join(','));
    const csv  = [headers.join(','), ...rows].join('\n');
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href = url;
    a.download = `NFP_Participants_${new Date().toISOString().slice(0,10)}.csv`;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(`Exported ${parts.length} participant records.`, 'success');
}

// ═══════════════════════════════════════════════════════════════
//  GOOGLE SHEETS SYNC
// ═══════════════════════════════════════════════════════════════

async function syncToSheets(type) {
    const btnId = type === 'hubs' ? 'syncHubsBtn' : 'syncParticipantsBtn';
    const btn = document.getElementById(btnId);
    const label = type === 'hubs' ? 'Hub Leaders' : 'Participants';
    const original = btn ? btn.innerHTML : '';

    if (btn) { btn.disabled = true; btn.textContent = 'Syncing...'; }

    try {
        const res = await adminFetch(`${API_BASE}/api/admin/sync-sheets`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ type }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok) {
            showToast(`${label} synced — ${data.count} rows sent to Google Sheets.`, 'success');
        } else {
            showToast(data.error || `Failed to sync ${label}.`, 'error');
        }
    } catch (e) {
        if (e.message !== 'Unauthorized') showToast('Could not reach the server.', 'error');
    } finally {
        if (btn) { btn.disabled = false; btn.innerHTML = original; }
    }
}

// ═══════════════════════════════════════════════════════════════
//  TABLE HORIZONTAL SCROLL — FADE HINT
// ═══════════════════════════════════════════════════════════════
function initTableScrollFade() {
    const pairs = [
        { wrap: 'hubTableWrap',  outer: 'hubTableOuter'  },
        { wrap: 'partTableWrap', outer: 'partTableOuter' },
    ];
    pairs.forEach(({ wrap, outer }) => {
        const wrapEl  = document.getElementById(wrap);
        const outerEl = document.getElementById(outer);
        if (!wrapEl || !outerEl) return;
        const update = () => {
            const atEnd = wrapEl.scrollLeft + wrapEl.clientWidth >= wrapEl.scrollWidth - 4;
            outerEl.classList.toggle('at-end', atEnd);
        };
        wrapEl.addEventListener('scroll', update, { passive: true });
        setTimeout(update, 300);
    });
}

// Re-run fade check after table is re-rendered
function refreshScrollFade() {
    ['hubTableWrap', 'partTableWrap'].forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        const outer = document.getElementById(id.replace('Wrap', 'Outer'));
        if (!outer) return;
        const atEnd = el.scrollWidth <= el.clientWidth + 4;
        outer.classList.toggle('at-end', atEnd);
    });
}

// ═══════════════════════════════════════════════════════════════
//  NFP CIRCLE CRM — CONTACTS
// ═══════════════════════════════════════════════════════════════
let allCrmContacts = [];

async function loadCrmContacts() {
    try {
        const res = await adminFetch(`${API_BASE}/api/admin/crm/contacts?pageSize=5000`);
        const data = await res.json();
        allCrmContacts = data.contacts || [];
    } catch (e) {
        if (e.message !== 'Unauthorized') showToast('Could not load CRM contacts.', 'error');
    }
}

async function updateCrmContactStats() {
    try {
        const res = await adminFetch(`${API_BASE}/api/admin/crm/contacts/summary`);
        const s = await res.json();
        const byMembership = {};
        (s.byMembership || []).forEach(m => { byMembership[m.membership] = m.count; });
        animateCount('crmStatTotal', s.total || 0);
        animateCount('crmStatMembers', byMembership['Member'] || 0);
        animateCount('crmStatQpfp', (byMembership['QPFP'] || 0) + (byMembership['Member + QPFP'] || 0));
        animateCount('crmStatUnsubscribed', s.unsubscribed || 0);
    } catch (e) {
        if (e.message !== 'Unauthorized') showToast('Could not load CRM stats.', 'error');
    }
}

function applyCrmContactFilters() {
    const search = (document.getElementById('crmSearchInput')?.value || '').toLowerCase().trim();
    const clear = document.getElementById('crmSearchClear');
    if (clear) clear.classList.toggle('visible', search.length > 0);
    let contacts = [...allCrmContacts];
    if (search) {
        contacts = contacts.filter(c =>
            (c.fullName || '').toLowerCase().includes(search) ||
            (c.email || '').toLowerCase().includes(search) ||
            (c.city || '').toLowerCase().includes(search)
        );
    }
    renderCrmContactsTable(contacts);
}

function clearCrmContactSearch() {
    const el = document.getElementById('crmSearchInput');
    if (el) { el.value = ''; el.focus(); }
    const clear = document.getElementById('crmSearchClear');
    if (clear) clear.classList.remove('visible');
    applyCrmContactFilters();
}

function renderCrmContactsTable(contacts) {
    const tbody = document.getElementById('crmContactsTableBody');
    const emptyEl = document.getElementById('crmContactsTableEmpty');
    if (!tbody) return;
    if (!contacts || contacts.length === 0) {
        tbody.innerHTML = '';
        if (emptyEl) emptyEl.classList.add('visible');
        return;
    }
    if (emptyEl) emptyEl.classList.remove('visible');
    // Large lists (2000+) are common here — cap the rendered rows so the table
    // stays responsive; the search box narrows it down to a manageable set.
    const RENDER_CAP = 500;
    const shown = contacts.slice(0, RENDER_CAP);
    tbody.innerHTML = shown.map(c => `
        <tr>
            <td>${escHtml(c.fullName)}</td>
            <td>${escHtml(c.email)}</td>
            <td>${escHtml(c.mobile || '—')}</td>
            <td>${escHtml(c.city || '—')}${c.unsubscribedAt ? ' <span class="badge badge-rejected" title="Unsubscribed">Unsubscribed</span>' : ''}</td>
            <td>${escHtml(c.membership || '—')}</td>
            <td>${escHtml(c.batch || '—')}</td>
            <td>${formatDate(c.importedAt)}</td>
            <td>
                <div class="action-btns">
                    ${actBtn('Delete this contact', 'trash', 'delete', `deleteCrmContact('${escHtml(c.id)}')`)}
                </div>
            </td>
        </tr>
    `).join('') + (contacts.length > RENDER_CAP
        ? `<tr><td colspan="8" style="text-align:center;color:var(--muted);font-size:13px;padding:14px">Showing first ${RENDER_CAP} of ${contacts.length} matching contacts — narrow your search to see more.</td></tr>`
        : '');
}

function deleteCrmContact(id) {
    const contact = allCrmContacts.find(c => c.id === id);
    if (!contact) return;
    openConfirmModal(
        'Delete Contact',
        `Remove <strong>${escHtml(contact.fullName)}</strong> (${escHtml(contact.email)}) from the CRM contact list? This cannot be undone.`,
        '🗑️',
        async () => {
            try {
                const res = await adminFetch(`${API_BASE}/api/admin/crm/contacts/${id}`, { method: 'DELETE' });
                if (res.ok) {
                    showToast('Contact deleted.', 'success');
                    await loadCrmContacts();
                    updateCrmContactStats();
                    applyCrmContactFilters();
                } else {
                    const err = await res.json().catch(() => ({}));
                    showToast(err.error || 'Could not delete contact.', 'error');
                }
            } catch (e) {
                if (e.message !== 'Unauthorized') showToast('Could not reach the server.', 'error');
            }
            closeConfirmModal();
        },
        'Delete',
        true
    );
}

// ═══════════════════ IMPORT CONTACTS ═══════════════════
function openCrmImportModal() {
    const titleEl = document.getElementById('detailsTitle');
    if (titleEl) titleEl.textContent = 'Import CRM Contacts';
    const content = document.getElementById('detailsContent');
    content.innerHTML = `
        <p style="color:var(--muted);font-size:14px;margin-bottom:16px">
            Upload a .xlsx or .csv spreadsheet of NFP Members / QPFP Certificants. Expected columns:
            <strong>Name</strong>, <strong>Email ID</strong>, <strong>City</strong>, <strong>Phone Number</strong>,
            <strong>Membership Type</strong>, <strong>Their Batch</strong> (column order/wording can vary slightly).
            Re-importing an updated sheet is safe — existing contacts are matched and updated by email, not duplicated.
        </p>
        <div class="detail-item">
            <label>Spreadsheet File</label>
            <input type="file" id="crmImportFile" class="form-input" accept=".xlsx,.xls,.csv">
        </div>
        <div id="crmImportResult" style="margin-top:16px"></div>
        <div class="modal-btns">
            <button class="btn-outline" onclick="closeDetailsModal()">Cancel</button>
            <button class="btn-primary" id="crmImportSubmitBtn" onclick="submitCrmImport()">Import</button>
        </div>
    `;
    openDetailsOverlay();
}

async function submitCrmImport() {
    const fileInput = document.getElementById('crmImportFile');
    const resultEl = document.getElementById('crmImportResult');
    const btn = document.getElementById('crmImportSubmitBtn');
    if (!fileInput || !fileInput.files || fileInput.files.length === 0) {
        if (resultEl) resultEl.innerHTML = `<p style="color:var(--danger);font-size:13px">Please choose a file first.</p>`;
        return;
    }
    const formData = new FormData();
    formData.append('file', fileInput.files[0]);
    if (btn) { btn.disabled = true; btn.textContent = 'Importing…'; }
    if (resultEl) resultEl.innerHTML = `<p style="color:var(--muted);font-size:13px">Uploading and importing — this can take a little while for large files…</p>`;
    try {
        const res = await adminFetch(`${API_BASE}/api/admin/crm/import`, { method: 'POST', body: formData });
        const data = await res.json();
        if (!res.ok) {
            if (resultEl) resultEl.innerHTML = `<p style="color:var(--danger);font-size:13px">${escHtml(data.error || 'Import failed.')}</p>`;
        } else {
            if (resultEl) resultEl.innerHTML = `
                <p style="color:var(--success);font-size:13px;font-weight:600">
                    Imported ${data.total} rows — ${data.inserted} new, ${data.updated} updated, ${data.skipped} skipped.
                </p>
                ${data.skippedReasons && data.skippedReasons.length ? `
                    <details style="margin-top:8px;font-size:13px;color:var(--muted)">
                        <summary style="cursor:pointer">Show skipped rows</summary>
                        <ul>${data.skippedReasons.map(r => `<li>${escHtml(r)}</li>`).join('')}</ul>
                    </details>
                ` : ''}
            `;
            showToast(`Imported ${data.inserted + data.updated} contacts.`, 'success');
            await loadCrmContacts();
            updateCrmContactStats();
            applyCrmContactFilters();
        }
    } catch (e) {
        if (e.message !== 'Unauthorized' && resultEl) {
            resultEl.innerHTML = `<p style="color:var(--danger);font-size:13px">Could not reach the server.</p>`;
        }
    }
    if (btn) { btn.disabled = false; btn.textContent = 'Import'; }
}

// ═══════════════════════════════════════════════════════════════
//  NFP CIRCLE CRM — CAMPAIGNS
// ═══════════════════════════════════════════════════════════════
let allCrmCampaigns = [];
let crmDisplayPollTimer = null; // read-only refresh while watching a Sending campaign — does NOT trigger sends
let crmAutoBatchTimer = null;   // actively drives Sending campaigns forward while this tab is open — DOES trigger real sends
const crmAutoBatchInFlight = new Set(); // campaign ids with a tick already in progress, to avoid overlapping calls

async function loadCrmCampaigns() {
    try {
        const res = await adminFetch(`${API_BASE}/api/admin/crm/campaigns`);
        allCrmCampaigns = await res.json();
        renderCrmCampaignsTable();
        ensureCrmDisplayPolling();
        ensureCrmAutoBatchDriver();
    } catch (e) {
        if (e.message !== 'Unauthorized') showToast('Could not load campaigns.', 'error');
    }
}

function crmCampaignStatusBadge(status) {
    const map = { Draft: 'badge-pending', Sending: 'badge-approved', Paused: 'badge-pending', Completed: 'badge-approved', Cancelled: 'badge-rejected' };
    return `<span class="badge ${map[status] || 'badge-pending'}">${escHtml(status)}</span>`;
}

function renderCrmCampaignsTable() {
    const tbody = document.getElementById('crmCampaignsTableBody');
    const emptyEl = document.getElementById('crmCampaignsTableEmpty');
    if (!tbody) return;
    if (!allCrmCampaigns || allCrmCampaigns.length === 0) {
        tbody.innerHTML = '';
        if (emptyEl) emptyEl.classList.add('visible');
        return;
    }
    if (emptyEl) emptyEl.classList.remove('visible');
    tbody.innerHTML = allCrmCampaigns.map(c => {
        const progress = c.status === 'Draft'
            ? `${c.totalRecipients} recipients`
            : `${c.sentCount}/${c.totalRecipients} sent${c.failedCount ? `, ${c.failedCount} failed` : ''}`;
        const actions = [];
        let del_ = false;
        actions.push(actBtn('Preview this campaign', 'eye', 'view', `previewCrmCampaign('${escHtml(c.id)}')`));
        if (c.status === 'Draft' || c.status === 'Sending' || c.status === 'Paused') {
            actions.push(actBtn('Edit this campaign\'s settings', 'edit', 'reset', `openCrmCampaignSettingsModal('${escHtml(c.id)}')`));
        }
        if (c.status === 'Draft') {
            actions.push(actBtn('Start sending this campaign', 'play', 'approve', `startCrmCampaign('${escHtml(c.id)}')`));
            del_ = true;
        } else if (c.status === 'Sending') {
            actions.push(actBtn('Send the next batch now', 'send', 'view', `processCrmBatch('${escHtml(c.id)}', true)`));
            actions.push(actBtn('Pause this campaign', 'pause', 'reset', `pauseCrmCampaign('${escHtml(c.id)}')`));
        } else if (c.status === 'Paused') {
            actions.push(actBtn('Resume this campaign', 'play', 'approve', `resumeCrmCampaign('${escHtml(c.id)}')`));
            del_ = true;
        } else {
            del_ = true;
        }
        if (c.status !== 'Draft' && c.failedCount > 0) {
            actions.push(actBtn(`Retry the ${c.failedCount} that failed`, 'undo', 'reset', `retryCrmFailedRecipients('${escHtml(c.id)}')`));
        }
        // Delete last, behind the hairline, whatever order the branches ran in.
        if (del_) actions.push(ACT_SEP + actBtn('Delete this campaign', 'trash', 'delete', `deleteCrmCampaign('${escHtml(c.id)}')`));
        const citiesLabel = c.targetMode === 'auto'
            ? 'All (each person&#39;s own city)'
            : escHtml((c.targetCities || []).join(', '));
        return `
        <tr>
            <td>${escHtml(c.name)}</td>
            <td>${citiesLabel}</td>
            <td>${crmCampaignStatusBadge(c.status)}</td>
            <td>${progress}</td>
            <td>${formatDate(c.createdAt)}</td>
            <td><div class="action-btns">${actions.join('')}</div></td>
        </tr>`;
    }).join('');
}

// Sending itself now runs entirely on the backend (a server-side interval per
// campaign, independent of any browser tab — see runCampaignBatch/
// scheduleCampaignTimer in backend/routes/crm.js). This client-side timer does
// nothing but re-fetch and re-render the campaigns list every few seconds so
// the Sent/Total numbers keep moving while you're watching this tab — it never
// calls process-batch itself, so it can't affect sending one way or the other.
// Runs only while the Campaigns tab is visible and something is Sending.
function ensureCrmDisplayPolling() {
    const anySending = allCrmCampaigns.some(c => c.status === 'Sending');
    const tabVisible = !document.getElementById('tabCrmCampaigns')?.classList.contains('hidden');
    if (anySending && tabVisible) {
        if (crmDisplayPollTimer) return;
        crmDisplayPollTimer = setInterval(loadCrmCampaigns, 8000);
    } else if (crmDisplayPollTimer) {
        clearInterval(crmDisplayPollTimer);
        crmDisplayPollTimer = null;
    }
}

// Hobby-tier Vercel has no way to keep a campaign advancing server-side: there's
// no in-process timer that survives a cold start (see runCampaignBatch in
// backend/routes/crm.js) and Vercel Cron on Hobby is capped at once/day, far too
// coarse for an active send. So the browser itself becomes the driver: while
// this tab is open and a campaign is Sending, this checks every few seconds
// whether it's actually time for that campaign's NEXT batch — no repeated manual
// clicking needed, just leave the tab open until it reaches Completed.
// crmAutoBatchInFlight stops a slow tick (e.g. a large batch_size) from
// overlapping with the next check firing before it's done. Stops itself
// automatically once nothing is Sending or the tab is hidden.
//
// isCrmCampaignDueForBatch is what actually enforces each campaign's configured
// intervalMinutes — earlier this loop fired a real batch every single 7-second
// tick regardless of that setting, so a campaign's "Interval (minutes between
// batches)" pacing control did nothing in practice: with maxConnections:1 SMTP
// pooling, a few thousand contacts would all go out back-to-back in minutes,
// which is exactly the kind of burst that got a prior campaign rate-limited by
// Gmail ("too many login attempts", see mailer.js). The 7-second tick now only
// decides WHEN to check readiness, not when to actually send.
function isCrmCampaignDueForBatch(campaign) {
    if (!campaign.lastBatchAt) return true; // hasn't sent a first batch yet — go now
    const intervalMs = Math.max(1, campaign.intervalMinutes || 15) * 60 * 1000;
    return (Date.now() - new Date(campaign.lastBatchAt).getTime()) >= intervalMs;
}

function ensureCrmAutoBatchDriver() {
    const anySending = allCrmCampaigns.some(c => c.status === 'Sending');
    const tabVisible = !document.getElementById('tabCrmCampaigns')?.classList.contains('hidden');
    if (anySending && tabVisible) {
        if (crmAutoBatchTimer) return;
        crmAutoBatchTimer = setInterval(() => {
            allCrmCampaigns
                .filter(c => c.status === 'Sending' && !crmAutoBatchInFlight.has(c.id) && isCrmCampaignDueForBatch(c))
                .forEach(c => {
                    crmAutoBatchInFlight.add(c.id);
                    processCrmBatch(c.id, false).finally(() => crmAutoBatchInFlight.delete(c.id));
                });
        }, 7000);
    } else if (crmAutoBatchTimer) {
        clearInterval(crmAutoBatchTimer);
        crmAutoBatchTimer = null;
    }
}

// Manual "Send Batch Now" — the automatic pacing already runs server-side, this
// just asks for an extra batch right now instead of waiting for the next tick.
async function processCrmBatch(id, manual) {
    try {
        const res = await adminFetch(`${API_BASE}/api/admin/crm/campaigns/${id}/process-batch`, { method: 'POST' });
        const data = await res.json();
        if (!res.ok) {
            if (manual) showToast(data.error || 'Could not send batch.', 'error');
            return;
        }
        if (manual) {
            showToast(`Sent ${data.sentThisBatch}${data.failedThisBatch ? ` (${data.failedThisBatch} failed)` : ''} — ${data.remaining} remaining.`, 'success');
        }
        if (data.status === 'Completed') {
            showToast(`Campaign "${allCrmCampaignName(id)}" finished sending.`, 'success');
        }
        await loadCrmCampaigns();
    } catch (e) {
        if (e.message !== 'Unauthorized') showToast('Could not reach the server.', 'error');
    }
}

function allCrmCampaignName(id) {
    const c = allCrmCampaigns.find(x => x.id === id);
    return c ? c.name : 'Campaign';
}

// Edit Settings modal — batch size (emails per "Send Batch Now" click / automatic
// tick) and interval (minutes between automatic ticks). Reuses the generic
// details modal rather than a dedicated one since it's just two number fields.
function openCrmCampaignSettingsModal(id) {
    const c = allCrmCampaigns.find(x => x.id === id);
    if (!c) return;
    const titleEl = document.getElementById('detailsTitle');
    if (titleEl) titleEl.textContent = `Edit Settings — ${c.name}`;
    const content = document.getElementById('detailsContent');
    content.innerHTML = `
        <div class="detail-grid">
            <div class="detail-item">
                <label>Batch Size <span style="text-transform:none;font-weight:400;color:var(--muted)">(emails per batch/click)</span></label>
                <input type="number" id="crmEditBatchSize" class="form-input" value="${c.batchSize}" min="1" max="500">
            </div>
            <div class="detail-item">
                <label>Interval <span style="text-transform:none;font-weight:400;color:var(--muted)">(minutes between automatic batches)</span></label>
                <input type="number" id="crmEditInterval" class="form-input" value="${c.intervalMinutes}" min="1" max="1440">
            </div>
        </div>
        <p style="color:var(--muted);font-size:13px;margin-top:10px">
            To send everyone in one go, set Batch Size to (or above) the total recipient count —
            currently <strong>${c.totalRecipients}</strong> — then click "Send Batch Now". A very large
            batch can take a few minutes and may need a second click if the server times out partway
            through; nothing is ever sent twice or lost either way.
        </p>
        <div class="modal-btns">
            <button class="btn-outline" onclick="closeDetailsModal()">Cancel</button>
            <button class="btn-primary" onclick="saveCrmCampaignSettings('${escHtml(id)}')">Save Settings</button>
        </div>
    `;
    openDetailsOverlay();
}

async function saveCrmCampaignSettings(id) {
    const batchSize = parseInt(document.getElementById('crmEditBatchSize')?.value, 10);
    const intervalMinutes = parseInt(document.getElementById('crmEditInterval')?.value, 10);
    if (!Number.isFinite(batchSize) || batchSize < 1) {
        showToast('Batch size must be at least 1.', 'warning');
        return;
    }
    if (!Number.isFinite(intervalMinutes) || intervalMinutes < 1) {
        showToast('Interval must be at least 1 minute.', 'warning');
        return;
    }
    try {
        const res = await adminFetch(`${API_BASE}/api/admin/crm/campaigns/${id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ batchSize, intervalMinutes }),
        });
        const data = await res.json();
        if (!res.ok) {
            showToast(data.error || 'Could not save settings.', 'error');
            return;
        }
        showToast('Campaign settings updated.', 'success');
        closeDetailsModal();
        await loadCrmCampaigns();
    } catch (e) {
        if (e.message !== 'Unauthorized') showToast('Could not reach the server.', 'error');
    }
}

function startCrmCampaign(id) {
    const c = allCrmCampaigns.find(x => x.id === id);
    if (!c) return;
    openConfirmModal(
        'Start Sending Campaign',
        `Start sending <strong>${escHtml(c.name)}</strong> to ${c.totalRecipients} contact${c.totalRecipients === 1 ? '' : 's'}? Emails go out in batches of ${c.batchSize} every ${c.intervalMinutes} minute${c.intervalMinutes === 1 ? '' : 's'}, handled by the server — you don't need to keep this admin page open for it to keep going.`,
        '📤',
        async () => {
            try {
                const res = await adminFetch(`${API_BASE}/api/admin/crm/campaigns/${id}/start`, { method: 'POST' });
                if (res.ok) {
                    showToast('Campaign started — sending now, no need to keep this page open.', 'success');
                    closeDetailsModal();
                    await loadCrmCampaigns();
                } else {
                    const err = await res.json().catch(() => ({}));
                    showToast(err.error || 'Could not start campaign.', 'error');
                }
            } catch (e) {
                if (e.message !== 'Unauthorized') showToast('Could not reach the server.', 'error');
            }
            closeConfirmModal();
        },
        'Start Sending'
    );
}

async function pauseCrmCampaign(id) {
    try {
        const res = await adminFetch(`${API_BASE}/api/admin/crm/campaigns/${id}/pause`, { method: 'POST' });
        if (res.ok) { showToast('Campaign paused.', 'success'); await loadCrmCampaigns(); }
        else { const err = await res.json().catch(() => ({})); showToast(err.error || 'Could not pause campaign.', 'error'); }
    } catch (e) {
        if (e.message !== 'Unauthorized') showToast('Could not reach the server.', 'error');
    }
}

async function resumeCrmCampaign(id) {
    try {
        const res = await adminFetch(`${API_BASE}/api/admin/crm/campaigns/${id}/resume`, { method: 'POST' });
        if (res.ok) { showToast('Campaign resumed.', 'success'); await loadCrmCampaigns(); }
        else { const err = await res.json().catch(() => ({})); showToast(err.error || 'Could not resume campaign.', 'error'); }
    } catch (e) {
        if (e.message !== 'Unauthorized') showToast('Could not reach the server.', 'error');
    }
}

function deleteCrmCampaign(id) {
    const c = allCrmCampaigns.find(x => x.id === id);
    if (!c) return;
    openConfirmModal(
        'Delete Campaign',
        `Delete <strong>${escHtml(c.name)}</strong>? This cannot be undone.`,
        '🗑️',
        async () => {
            try {
                const res = await adminFetch(`${API_BASE}/api/admin/crm/campaigns/${id}`, { method: 'DELETE' });
                if (res.ok) {
                    showToast('Campaign deleted.', 'success');
                    await loadCrmCampaigns();
                } else {
                    const err = await res.json().catch(() => ({}));
                    showToast(err.error || 'Could not delete campaign.', 'error');
                }
            } catch (e) {
                if (e.message !== 'Unauthorized') showToast('Could not reach the server.', 'error');
            }
            closeConfirmModal();
        },
        'Delete',
        true
    );
}

function retryCrmFailedRecipients(id) {
    const c = allCrmCampaigns.find(x => x.id === id);
    if (!c) return;
    openConfirmModal(
        'Retry Failed Sends',
        `Retry sending to the ${c.failedCount} contact${c.failedCount === 1 ? '' : 's'} who previously failed in <strong>${escHtml(c.name)}</strong>? They'll go back into the queue and send again on the usual pacing — useful if the failures were from a temporary issue (e.g. a rate limit) rather than a bad address.`,
        '🔁',
        async () => {
            try {
                const res = await adminFetch(`${API_BASE}/api/admin/crm/campaigns/${id}/retry-failed`, { method: 'POST' });
                const data = await res.json().catch(() => ({}));
                if (res.ok) {
                    showToast(`Retrying ${data.retriedCount} contact${data.retriedCount === 1 ? '' : 's'}.`, 'success');
                    await loadCrmCampaigns();
                } else {
                    showToast(data.error || 'Could not retry failed sends.', 'error');
                }
            } catch (e) {
                if (e.message !== 'Unauthorized') showToast('Could not reach the server.', 'error');
            }
            closeConfirmModal();
        },
        'Retry Failed'
    );
}

// ═══════════════════ CAMPAIGN PREVIEW ═══════════════════
async function previewCrmCampaign(id, sampleCity) {
    const titleEl = document.getElementById('detailsTitle');
    if (titleEl) titleEl.textContent = 'Campaign Preview';
    const content = document.getElementById('detailsContent');
    content.innerHTML = `<p style="color:var(--muted)">Loading preview…</p>`;
    openDetailsOverlay();
    try {
        const qs = sampleCity ? `?sampleCity=${encodeURIComponent(sampleCity)}` : '';
        const res = await adminFetch(`${API_BASE}/api/admin/crm/campaigns/${id}/preview${qs}`);
        const data = await res.json();
        if (!res.ok) {
            content.innerHTML = `<p style="color:var(--danger)">${escHtml(data.error || 'Could not load preview.')}</p>`;
            return;
        }
        const c = allCrmCampaigns.find(x => x.id === id);
        const isAuto = data.targetMode === 'auto';
        content.innerHTML = `
            <p style="color:var(--muted);font-size:13px;margin-bottom:4px">
                Showing exactly what <strong>${escHtml(data.sampleContactEmail)}</strong>
                (${escHtml(data.sampleContactCity || 'unknown city')}) would receive
                — ${data.hubCount} circle${data.hubCount === 1 ? '' : 's'} featured, ${data.totalRecipients} total recipient${data.totalRecipients === 1 ? '' : 's'}
                ${isAuto ? ' across all cities' : ''}.
            </p>
            <p style="font-size:13px;margin-bottom:12px"><strong>Subject:</strong> ${escHtml(data.subject)}</p>
            ${isAuto ? `
            <div style="display:flex;gap:8px;align-items:center;margin-bottom:12px">
                <input type="text" id="crmPreviewCityInput" class="form-input" style="max-width:240px" placeholder="Spot-check a city, e.g. Mumbai" value="${escHtml(sampleCity || '')}">
                <button class="btn-outline" style="width:auto;padding:8px 16px" onclick="previewCrmCampaign('${escHtml(id)}', document.getElementById('crmPreviewCityInput').value.trim())">Preview This City</button>
            </div>
            ` : ''}
            <iframe id="crmPreviewFrame" style="width:100%;height:520px;border:1px solid var(--border);border-radius:8px"></iframe>
            <div class="modal-btns">
                <button class="btn-outline" onclick="closeDetailsModal()">Close</button>
                ${c && c.status === 'Draft' ? `<button class="btn-primary" onclick="startCrmCampaign('${escHtml(id)}')">Start Sending</button>` : ''}
            </div>
        `;
        const frame = document.getElementById('crmPreviewFrame');
        if (frame) frame.srcdoc = data.html;
    } catch (e) {
        if (e.message !== 'Unauthorized') content.innerHTML = `<p style="color:var(--danger)">Could not reach the server.</p>`;
    }
}

// ═══════════════════ NEW CAMPAIGN BUILDER ═══════════════════
async function openCrmCampaignModal() {
    const titleEl = document.getElementById('detailsTitle');
    if (titleEl) titleEl.textContent = 'New Campaign';
    const content = document.getElementById('detailsContent');
    content.innerHTML = `<p style="color:var(--muted)">Loading cities…</p>`;
    openDetailsOverlay();

    let cities = [], batches = [], memberships = [], batchStatuses = [], membershipStatuses = [];
    try {
        const [citiesRes, batchesRes, membershipsRes, batchStatusesRes, membershipStatusesRes] = await Promise.all([
            adminFetch(`${API_BASE}/api/admin/crm/cities`),
            adminFetch(`${API_BASE}/api/admin/crm/batches`),
            adminFetch(`${API_BASE}/api/admin/crm/memberships`),
            adminFetch(`${API_BASE}/api/admin/crm/batch-statuses`),
            adminFetch(`${API_BASE}/api/admin/crm/membership-statuses`),
        ]);
        cities = await citiesRes.json();
        batches = await batchesRes.json();
        memberships = await membershipsRes.json();
        batchStatuses = await batchStatusesRes.json();
        membershipStatuses = await membershipStatusesRes.json();
    } catch (e) {
        if (e.message !== 'Unauthorized') content.innerHTML = `<p style="color:var(--danger)">Could not load cities.</p>`;
        return;
    }

    content.innerHTML = `
        <div class="detail-item" style="margin-bottom:14px">
            <label>Campaign Type</label>
            <select id="crmCTemplate" class="form-input" onchange="toggleCrmCampaignTemplate()">
                <option value="circle">Circle outreach: tell contacts about open Circles in their city</option>
                <option value="circle-open">Participant invitation: join a Circle in your city, or lead one if there is none</option>
                <option value="leader-office">Circle Leader invitation: contacts who have an office (from the office poll)</option>
                <option value="leader-invite">Circle Leader invitation: all Active Members</option>
            </select>
        </div>
        <div class="detail-grid">
            <div class="detail-item">
                <label>Campaign Name (internal)</label>
                <input type="text" id="crmCName" class="form-input" placeholder="e.g. Mumbai — Aug circles">
            </div>
            <div class="detail-item">
                <label>Email Subject</label>
                <input type="text" id="crmCSubject" class="form-input" value="Final Hours: NFP Circles in {city} close registration at 4 PM today!">
            </div>
        </div>
        <p style="color:var(--muted);font-size:13px;margin:-8px 0 0">
            Use <code>{city}</code> anywhere in the subject to insert each recipient's own city — e.g. it becomes
            "NFP Circles are open in Mumbai!" for a Mumbai contact and "...in Delhi!" for a Delhi contact.
        </p>
        <div id="crmCLeaderNote" class="detail-item hidden" style="margin-top:14px">
            <p style="color:var(--muted);font-size:13px;margin:0">
                Sends the Circle Leader invitation. "Office poll" campaigns go to every contact imported with an office poll
                answer of "Yes"; "all Active Members" campaigns go to everyone marked Active Member (import the sheet with
                <strong>Import Contacts</strong> first). It does not list any circles.
                Tick cities below only if you want to limit the send; leave them all unticked to email everyone.
                Unsubscribed contacts are always skipped, and so are existing Circle Leaders unless you untick that box below.
            </p>
        </div>
        <div id="crmCTargetWrap" class="detail-item" style="margin-top:14px">
            <label>Target</label>
            <select id="crmCTargetMode" class="form-input" onchange="toggleCrmCampaignTargetMode()">
                <option value="auto">Every contact — each person only sees the open circle(s) in THEIR OWN city</option>
                <option value="manual">Specific cities I pick (same circle list shown to everyone selected)</option>
            </select>
        </div>
        <div id="crmCAutoNote" class="detail-item" style="margin-top:14px">
            <p style="color:var(--muted);font-size:13px;margin:0">
                No city selection needed — every CRM contact whose own city currently has at least one open (not full)
                Circle will get an email listing only that city's circle(s). A Mumbai contact sees only Mumbai circles,
                a Delhi contact sees only Delhi circles, and so on. Contacts in a city with no open circle yet are
                skipped (nothing to tell them). Recipient count is shown after you save.
            </p>
        </div>
        <div id="crmCManualSection" class="hidden">
            <div class="detail-item" style="margin-top:14px">
                <label>Target Cities</label>
                <div id="crmCCities" style="max-height:180px;overflow-y:auto;border:1.5px solid var(--border);border-radius:var(--radius-sm);padding:10px">
                    ${cities.length === 0 ? '<p style="color:var(--muted);font-size:13px">No CRM contacts imported yet.</p>' : cities.map(c => `
                        <label style="display:flex;align-items:center;gap:8px;padding:4px 0;font-size:14px;cursor:pointer">
                            <input type="checkbox" class="crm-city-check" value="${escHtml(c.city)}" onchange="updateCrmCampaignHubSuggestions()">
                            ${escHtml(c.city)} <span style="color:var(--muted);font-size:13px">(${c.count})</span>
                        </label>
                    `).join('')}
                </div>
            </div>
            <div id="crmCHubsWrap" class="detail-item" style="margin-top:14px">
                <label>Circles to Feature<span style="text-transform:none;font-weight:400;color:var(--muted)">(auto-suggested from the cities checked above — untick any you don't want mentioned)</span></label>
                <div id="crmCHubs" style="max-height:220px;overflow-y:auto;border:1.5px solid var(--border);border-radius:var(--radius-sm);padding:10px">
                    <p style="color:var(--muted);font-size:13px">Check a city above to see its open circles.</p>
                </div>
            </div>
        </div>
        <div id="crmCNarrowWrap">
        <div class="detail-grid" style="margin-top:14px">
            <div class="detail-item">
                <label>Narrow by Membership<span style="text-transform:none;font-weight:400;color:var(--muted)">(optional)</span></label>
                <div id="crmCMemberships" style="max-height:140px;overflow-y:auto;border:1.5px solid var(--border);border-radius:var(--radius-sm);padding:10px">
                    ${memberships.length === 0 ? '<p style="color:var(--muted);font-size:13px">No CRM contacts imported yet.</p>' : memberships.map(m => `
                        <label style="display:flex;align-items:center;gap:8px;padding:4px 0;font-size:14px;cursor:pointer">
                            <input type="checkbox" class="crm-membership-check" value="${escHtml(m.membership)}" onchange="updateCrmCampaignRecipientHint()">
                            ${escHtml(m.membership)} <span style="color:var(--muted);font-size:13px">(${m.count})</span>
                        </label>
                    `).join('')}
                </div>
            </div>
            <div class="detail-item">
                <label>Narrow by Batch <span style="text-transform:none;font-weight:400;color:var(--muted)">(optional, QPFP batch)</span></label>
                <div id="crmCBatches" style="max-height:140px;overflow-y:auto;border:1.5px solid var(--border);border-radius:var(--radius-sm);padding:10px">
                    ${batches.length === 0 ? '<p style="color:var(--muted);font-size:13px">No batch data imported yet.</p>' : batches.map(b => `
                        <label style="display:flex;align-items:center;gap:8px;padding:4px 0;font-size:14px;cursor:pointer">
                            <input type="checkbox" class="crm-batch-check" value="${escHtml(b.batch)}" onchange="updateCrmCampaignRecipientHint()">
                            ${escHtml(b.batch)} <span style="color:var(--muted);font-size:13px">(${b.count})</span>
                        </label>
                    `).join('')}
                </div>
            </div>
            <div class="detail-item">
                <label>Narrow by Batch Status <span style="text-transform:none;font-weight:400;color:var(--muted)">(optional)</span></label>
                <div id="crmCBatchStatuses" style="max-height:140px;overflow-y:auto;border:1.5px solid var(--border);border-radius:var(--radius-sm);padding:10px">
                    ${batchStatuses.length === 0 ? '<p style="color:var(--muted);font-size:13px">No batch status data imported yet.</p>' : batchStatuses.map(s => `
                        <label style="display:flex;align-items:center;gap:8px;padding:4px 0;font-size:14px;cursor:pointer">
                            <input type="checkbox" class="crm-batch-status-check" value="${escHtml(s.batch_status)}" onchange="updateCrmCampaignRecipientHint()">
                            ${escHtml(s.batch_status)} <span style="color:var(--muted);font-size:13px">(${s.count})</span>
                        </label>
                    `).join('')}
                </div>
            </div>
            <div class="detail-item">
                <label>Narrow by Membership Status <span style="text-transform:none;font-weight:400;color:var(--muted)">(optional)</span></label>
                <div id="crmCMembershipStatuses" style="max-height:140px;overflow-y:auto;border:1.5px solid var(--border);border-radius:var(--radius-sm);padding:10px">
                    ${membershipStatuses.length === 0 ? '<p style="color:var(--muted);font-size:13px">No membership status data imported yet.</p>' : membershipStatuses.map(m => `
                        <label style="display:flex;align-items:center;gap:8px;padding:4px 0;font-size:14px;cursor:pointer">
                            <input type="checkbox" class="crm-membership-status-check" value="${escHtml(m.membership_status)}" onchange="updateCrmCampaignRecipientHint()">
                            ${escHtml(m.membership_status)} <span style="color:var(--muted);font-size:13px">(${m.count})</span>
                        </label>
                    `).join('')}
                </div>
                <p style="color:var(--muted);font-size:13px;margin:6px 0 0">Leave blank to skip Ex-Members: the Circle is members-only. Tick Ex-Member only for a membership-renewal send.</p>
            </div>
        </div>
        <p style="color:var(--muted);font-size:13px;margin:-8px 0 0">
            Leave all blank to include everyone matching the target above. Check any boxes to further restrict to
            just those membership types, batches, and/or batch statuses — works with either targeting mode.
        </p>
        </div>
        <div class="detail-item" style="margin-top:14px">
            <label style="display:flex;align-items:center;gap:8px;text-transform:none;font-weight:600;cursor:pointer">
                <input type="checkbox" id="crmCExcludeLeaders" checked>
                Exclude Circle Leaders from this send
            </label>
            <p style="color:var(--muted);font-size:13px;margin:4px 0 0">
                Recommended — a contact who is already an Approved Circle Leader won't be emailed "a circle is open
                near you, register as a participant!" (matched by email against approved circle-leader applications).
            </p>
        </div>
        <div class="detail-item" style="margin-top:14px">
            <label style="display:flex;align-items:center;gap:8px;text-transform:none;font-weight:600;cursor:pointer">
                <input type="checkbox" id="crmCExcludeParticipants" checked>
                Exclude already-registered Participants from this send
            </label>
            <p style="color:var(--muted);font-size:13px;margin:4px 0 0">
                Recommended — a contact who has already registered as a Participant in some Circle (Pending or
                Confirmed) won't be re-emailed to join one (matched by email against participant registrations).
            </p>
        </div>
        <div id="crmCIntroWrap" class="detail-item" style="margin-top:14px">
            <label>Intro Text<span style="text-transform:none;font-weight:400;color:var(--muted)">(optional — leave blank to use the default "what is an NFP Circle / why join" copy)</span></label>
            <textarea id="crmCIntro" class="form-input" rows="4" placeholder="Leave blank for the default explainer..."></textarea>
        </div>
        <div class="detail-grid" style="margin-top:14px">
            <div class="detail-item">
                <label>Batch Size <span style="text-transform:none;font-weight:400;color:var(--muted)">(emails per batch)</span></label>
                <input type="number" id="crmCBatchSize" class="form-input" value="25" min="1" max="500">
            </div>
            <div class="detail-item">
                <label>Interval <span style="text-transform:none;font-weight:400;color:var(--muted)">(minutes between batches)</span></label>
                <input type="number" id="crmCInterval" class="form-input" value="15" min="1" max="1440">
            </div>
        </div>
        <p id="crmCRecipientHint" style="color:var(--muted);font-size:13px;margin-top:10px"></p>
        <div class="modal-btns">
            <button class="btn-outline" onclick="closeDetailsModal()">Cancel</button>
            <button class="btn-primary" onclick="submitCrmCampaign()">Save &amp; Preview</button>
        </div>
    `;
}

function toggleCrmCampaignTargetMode() {
    const mode = document.getElementById('crmCTargetMode')?.value || 'auto';
    const tpl = document.getElementById('crmCTemplate')?.value;
    const isLeader = isCrmLeaderTemplate(tpl);
    const isOpen = tpl === 'circle-open';
    // The leader invitation always shows the city list (optional), never the auto note.
    // The open-circle invitation is always auto: no city list, no circle picker, its own note.
    document.getElementById('crmCManualSection')?.classList.toggle('hidden', isOpen || (!isLeader && mode !== 'manual'));
    document.getElementById('crmCAutoNote')?.classList.toggle('hidden', isLeader || isOpen || mode !== 'auto');
    updateCrmCampaignRecipientHint();
}

// Swaps the form between the two campaign types. The leader invitation has no
// circles to feature, no membership/batch narrowing and no intro text, and
// registered Participants are fair game for it, so that exclusion starts unticked.
// 'leader-office' (office-poll respondents) and 'leader-invite' (all Active Members) share the
// same form: no circles to feature, no membership/batch narrowing, no intro text.
function isCrmLeaderTemplate(value) {
    return value === 'leader-office' || value === 'leader-invite';
}

const CRM_DEFAULT_SUBJECT_CIRCLE = 'Final Hours: NFP Circles in {city} close registration at 4 PM today!';
const CRM_DEFAULT_SUBJECT_LEADER = 'Do you have an office to host an NFP Circle on 28th Oct?';
const CRM_DEFAULT_SUBJECT_INVITE = 'Lead an NFP Circle in your city on 28 October';
const CRM_DEFAULT_SUBJECT_OPEN = 'NFP Circles are open in {city}: join one';

function toggleCrmCampaignTemplate() {
    const templateValue = document.getElementById('crmCTemplate')?.value;
    const isLeader = isCrmLeaderTemplate(templateValue);
    document.getElementById('crmCLeaderNote')?.classList.toggle('hidden', !isLeader);
    const isOpen = templateValue === 'circle-open';
    document.getElementById('crmCTargetWrap')?.classList.toggle('hidden', isLeader || isOpen);
    document.getElementById('crmCHubsWrap')?.classList.toggle('hidden', isLeader || isOpen);
    document.getElementById('crmCNarrowWrap')?.classList.toggle('hidden', isLeader);
    document.getElementById('crmCIntroWrap')?.classList.toggle('hidden', isLeader || isOpen);
    const participants = document.getElementById('crmCExcludeParticipants');
    if (participants) participants.checked = !isLeader;
    const subject = document.getElementById('crmCSubject');
    if (subject && [CRM_DEFAULT_SUBJECT_CIRCLE, CRM_DEFAULT_SUBJECT_LEADER, CRM_DEFAULT_SUBJECT_INVITE, CRM_DEFAULT_SUBJECT_OPEN].includes(subject.value.trim())) {
        subject.value = templateValue === 'leader-invite' ? CRM_DEFAULT_SUBJECT_INVITE
            : templateValue === 'leader-office' ? CRM_DEFAULT_SUBJECT_LEADER
            : templateValue === 'circle-open' ? CRM_DEFAULT_SUBJECT_OPEN : CRM_DEFAULT_SUBJECT_CIRCLE;
    }
    toggleCrmCampaignTargetMode();
}

function getCheckedCrmCities() {
    return Array.from(document.querySelectorAll('.crm-city-check:checked')).map(el => el.value);
}

function getCheckedCrmBatches() {
    return Array.from(document.querySelectorAll('.crm-batch-check:checked')).map(el => el.value);
}

function getCheckedCrmMemberships() {
    return Array.from(document.querySelectorAll('.crm-membership-check:checked')).map(el => el.value);
}

function getCheckedCrmBatchStatuses() {
    return Array.from(document.querySelectorAll('.crm-batch-status-check:checked')).map(el => el.value);
}

function getCheckedCrmMembershipStatuses() {
    return Array.from(document.querySelectorAll('.crm-membership-status-check:checked')).map(el => el.value);
}

// Manual mode can estimate a recipient count client-side (city checkboxes carry
// their own contact counts). Auto mode can't — "every city with an open circle"
// isn't known until save — so it just flags whether a narrowing filter is on;
// the exact number always comes back from the server after saving either way.
function updateCrmCampaignRecipientHint() {
    const hint = document.getElementById('crmCRecipientHint');
    if (!hint) return;
    if (document.getElementById('crmCTemplate')?.value === 'circle-open') {
        hint.textContent = 'Sent to every matching member. Members whose city has an open circle get the join email; everyone else gets an email asking whether they could lead a Circle in their city. Ex-Members are skipped automatically; tick Active Member under membership status to also leave out older contacts whose status is unknown. The exact count is shown after you save.';
        return;
    }
    if (isCrmLeaderTemplate(document.getElementById('crmCTemplate')?.value)) {
        hint.textContent = getCheckedCrmCities().length > 0
            ? 'Limited to the ticked cities. The exact recipient count is shown after you save.'
            : 'Everyone with an office poll answer. The exact recipient count is shown after you save.';
        return;
    }
    const mode = document.getElementById('crmCTargetMode')?.value || 'auto';
    const narrowingActive = getCheckedCrmBatches().length > 0 || getCheckedCrmMemberships().length > 0 || getCheckedCrmBatchStatuses().length > 0 || getCheckedCrmMembershipStatuses().length > 0;

    if (mode === 'auto') {
        hint.textContent = narrowingActive
            ? 'Narrowed by the membership/batch/batch-status filters below — exact recipient count is shown after you save.'
            : '';
        return;
    }

    const checked = document.querySelectorAll('.crm-city-check:checked');
    const total = Array.from(checked).reduce((sum, el) => {
        const label = el.closest('label');
        const match = label ? label.textContent.match(/\((\d+)\)/) : null;
        return sum + (match ? parseInt(match[1], 10) : 0);
    }, 0);
    if (total === 0) { hint.textContent = ''; return; }
    const narrowNote = narrowingActive ? ' — narrowed further by the membership/batch/batch-status filters below, exact count shown after saving' : '';
    const capNote = (total > 450 && !narrowingActive) ? ' — note: most SMTP providers cap outbound mail around ~500/day, so this may take more than one day to fully send' : '';
    hint.textContent = `Up to ${total} contact${total === 1 ? '' : 's'} in the selected cities${narrowNote}${capNote}.`;
}

async function updateCrmCampaignHubSuggestions() {
    updateCrmCampaignRecipientHint();
    const container = document.getElementById('crmCHubs');
    if (!container) return;
    const cities = getCheckedCrmCities();
    if (cities.length === 0) {
        container.innerHTML = `<p style="color:var(--muted);font-size:13px">Check a city above to see its open circles.</p>`;
        return;
    }
    container.innerHTML = `<p style="color:var(--muted);font-size:13px">Loading circles…</p>`;
    try {
        const res = await adminFetch(`${API_BASE}/api/admin/crm/hubs-for-cities?cities=${encodeURIComponent(cities.join(','))}`);
        const hubs = await res.json();
        if (hubs.length === 0) {
            container.innerHTML = `<p style="color:var(--muted);font-size:13px">No approved circles found in the selected cities.</p>`;
            return;
        }
        container.innerHTML = hubs.map(h => `
            <label style="display:flex;align-items:center;gap:8px;padding:4px 0;font-size:14px;cursor:pointer">
                <input type="checkbox" class="crm-hub-check" value="${escHtml(h.id)}" ${h.isFull ? '' : 'checked'}>
                ${escHtml(h.city)} — ${escHtml(h.area)} <span style="color:var(--muted);font-size:13px">(${h.participantCount}/${escHtml(h.capacity)}${h.isFull ? ', FULL' : ''})</span>
            </label>
        `).join('');
    } catch (e) {
        if (e.message !== 'Unauthorized') container.innerHTML = `<p style="color:var(--danger);font-size:13px">Could not load circles.</p>`;
    }
}

async function submitCrmCampaign() {
    const name = document.getElementById('crmCName')?.value.trim();
    const subject = document.getElementById('crmCSubject')?.value.trim();
    const templateValue = document.getElementById('crmCTemplate')?.value;
    const template = (isCrmLeaderTemplate(templateValue) || templateValue === 'circle-open') ? templateValue : 'circle';
    const isLeaderTemplate = isCrmLeaderTemplate(template);
    const targetMode = isLeaderTemplate ? 'manual'
        : template === 'circle-open' ? 'auto'
        : (document.getElementById('crmCTargetMode')?.value || 'auto');
    const introHtmlRaw = document.getElementById('crmCIntro')?.value.trim();
    const batchSize = parseInt(document.getElementById('crmCBatchSize')?.value, 10) || 25;
    const intervalMinutes = parseInt(document.getElementById('crmCInterval')?.value, 10) || 15;

    if (!name || !subject) { showToast('Please fill in a campaign name and subject.', 'error'); return; }

    let targetCities = [];
    let hubIds = [];
    if (isLeaderTemplate) {
        targetCities = getCheckedCrmCities(); // optional narrowing; empty = everyone with an office poll answer
    } else if (targetMode === 'manual') {
        targetCities = getCheckedCrmCities();
        hubIds = Array.from(document.querySelectorAll('.crm-hub-check:checked')).map(el => el.value);
        if (targetCities.length === 0) { showToast('Please select at least one target city.', 'error'); return; }
        if (hubIds.length === 0) { showToast('Please select at least one circle to feature.', 'error'); return; }
    }

    const introHtml = introHtmlRaw ? introHtmlRaw.split('\n\n').map(p => `<p>${escHtml(p)}</p>`).join('') : null;
    const targetBatches = getCheckedCrmBatches();
    const targetMemberships = getCheckedCrmMemberships();
    const targetBatchStatuses = getCheckedCrmBatchStatuses();
    const targetMembershipStatuses = getCheckedCrmMembershipStatuses();
    const excludeHubLeaders = document.getElementById('crmCExcludeLeaders')?.checked !== false;
    const excludeRegisteredParticipants = document.getElementById('crmCExcludeParticipants')?.checked !== false;

    try {
        const res = await adminFetch(`${API_BASE}/api/admin/crm/campaigns`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, subject, template, targetMode, targetCities, hubIds, targetBatches, targetMemberships, targetBatchStatuses, targetMembershipStatuses, excludeHubLeaders, excludeRegisteredParticipants, introHtml, batchSize, intervalMinutes }),
        });
        const data = await res.json();
        if (!res.ok) { showToast(data.error || 'Could not create campaign.', 'error'); return; }
        showToast(`Campaign saved as draft — ${data.totalRecipients} recipient${data.totalRecipients === 1 ? '' : 's'}.`, 'success');
        await loadCrmCampaigns();
        await previewCrmCampaign(data.id);
    } catch (e) {
        if (e.message !== 'Unauthorized') showToast('Could not reach the server.', 'error');
    }
}

/* ══════════════════════════════════════════════════════
   COLUMN CHOOSER
   The applications table carries 16 columns and is 2,273px wide inside a
   1,134px window, so half of it lives off to the right. The first four
   columns are sticky, which keeps a row recognisable while you scroll, but
   the only real fix is letting each person switch off the columns they do
   not use.

   The choice is stored per table in localStorage, so it is this browser's
   preference and nobody else's, and it never changes what Export CSV writes:
   that still carries every column, visible or not.

   Columns are hidden with CSS on the nth-child index rather than by changing
   the render, so this stays entirely out of the table-building code and the
   sticky offsets are unaffected.
══════════════════════════════════════════════════════ */

// Column index -> label, per table. The index is the th position, counting
// from 1. Six of each are locked: the four identity columns pinned to the
// left, and Status and Actions pinned to the right. A row with no id and no
// name is not a row; a row you cannot act on is not much use; and Status is
// the first thing read when triaging. Locking the two tail columns also keeps
// the sticky-tail rules in the stylesheet, which address the last two columns
// by position, pointing at the columns they were written for.
const COLUMN_SETS = {
    hubs: {
        storageKey: 'nfp_admin_cols_hubs',
        btnId: 'hubColumnsBtn',
        tableSelector: '#hubTableWrap .data-table',
        locked: [1, 2, 3, 4, 15, 16],
        labels: {
            1: 'Select', 2: 'Reg. ID', 3: 'Full Name', 4: 'Mobile', 5: 'Email',
            6: 'Membership', 7: 'City', 8: 'Area', 9: 'Address', 10: 'Venue',
            11: 'Capacity', 12: 'Hosted Before', 13: 'Hosting Frequency',
            14: 'Date', 15: 'Status', 16: 'Actions',
        },
        // Switched off to begin with: the five a reviewer reads in the detail
        // panel when deciding, not while scanning the list.
        defaultHidden: [9, 10, 11, 12, 13],
    },
    participants: {
        storageKey: 'nfp_admin_cols_participants',
        btnId: 'partColumnsBtn',
        tableSelector: '#partTableWrap .data-table',
        locked: [1, 2, 3, 4, 12, 13],
        labels: {
            1: 'Select', 2: 'Participant ID', 3: 'Full Name', 4: 'Mobile',
            5: 'Email', 6: 'Membership', 7: 'Circle Host', 8: 'Circle City',
            9: 'Circle Area', 10: 'Note', 11: 'Registered On', 12: 'Status',
            13: 'Actions',
        },
        defaultHidden: [9, 10],
    },
};

function columnPrefs(which) {
    const set = COLUMN_SETS[which];
    let hidden;
    try { hidden = JSON.parse(localStorage.getItem(set.storageKey)); } catch (e) { hidden = null; }
    if (!Array.isArray(hidden)) hidden = set.defaultHidden.slice();
    // A locked column can never end up hidden, whatever is in storage.
    return hidden.filter(i => !set.locked.includes(i) && set.labels[i]);
}

function saveColumnPrefs(which, hidden) {
    try { localStorage.setItem(COLUMN_SETS[which].storageKey, JSON.stringify(hidden)); } catch (e) { /* private mode */ }
}

// One <style> element per table holds the nth-child rules. Rewriting its
// textContent is a single style recalculation, however many columns changed.
function applyColumnPrefs(which) {
    const set = COLUMN_SETS[which];
    const hidden = columnPrefs(which);
    const id = 'colStyle-' + which;
    let el = document.getElementById(id);
    if (!el) { el = document.createElement('style'); el.id = id; document.head.appendChild(el); }
    el.textContent = hidden.length
        ? hidden.map(i => `${set.tableSelector} tr > *:nth-child(${i})`).join(',') + '{display:none}'
        : '';
    const btn = document.getElementById(set.btnId);
    if (btn) {
        const shown = Object.keys(set.labels).length - hidden.length;
        btn.setAttribute('title', `Choose which columns this table shows (${shown} of ${Object.keys(set.labels).length} showing)`);
    }
}

function applyAllColumnPrefs() {
    applyColumnPrefs('hubs');
    applyColumnPrefs('participants');
}

function closeColumnChooser() {
    const panel = document.getElementById('colChooserPanel');
    if (!panel || panel.classList.contains('hidden')) return;
    const opener = panel.dataset.opener && document.getElementById(panel.dataset.opener);
    panel.classList.add('hidden');
    panel.innerHTML = '';
    if (opener) { opener.setAttribute('aria-expanded', 'false'); opener.focus(); }
}

function toggleColumnChooser(evt, which) {
    evt.stopPropagation();
    const panel = document.getElementById('colChooserPanel');
    const set = COLUMN_SETS[which];
    if (!panel || !set) return;
    const alreadyOpenForThis = !panel.classList.contains('hidden') && panel.dataset.which === which;
    closeColumnChooser();
    if (alreadyOpenForThis) return;

    const hidden = columnPrefs(which);
    const rows = Object.keys(set.labels).map(Number).sort((a, b) => a - b).map(i => {
        const label = escHtml(set.labels[i]);
        if (set.locked.includes(i)) {
            return `<span class="cc-opt cc-locked"><input type="checkbox" checked disabled aria-hidden="true" tabindex="-1">`
                 + `${label}<span class="cc-locked-note">always on</span></span>`;
        }
        return `<label class="cc-opt"><input type="checkbox" value="${i}" ${hidden.includes(i) ? '' : 'checked'}`
             + ` onchange="onColumnToggle('${which}', ${i}, this.checked)">${label}</label>`;
    }).join('');

    panel.dataset.which = which;
    panel.dataset.opener = set.btnId;
    panel.innerHTML = `<div class="cc-head"><span class="cc-title">Columns</span>`
        + `<button type="button" class="cc-reset" onclick="resetColumnPrefs('${which}')">Reset</button></div>${rows}`;
    panel.classList.remove('hidden');

    const btn = document.getElementById(set.btnId);
    if (btn) {
        btn.setAttribute('aria-expanded', 'true');
        const r = btn.getBoundingClientRect();
        panel.style.top  = (window.scrollY + r.bottom + 6) + 'px';
        // Kept on screen when the button sits near the right edge.
        const left = Math.min(window.scrollX + r.left, window.scrollX + window.innerWidth - panel.offsetWidth - 12);
        panel.style.left = Math.max(window.scrollX + 12, left) + 'px';
    }
    const first = panel.querySelector('input:not([disabled])');
    if (first) first.focus();
}

function onColumnToggle(which, index, checked) {
    const hidden = columnPrefs(which);
    const next = checked ? hidden.filter(i => i !== index) : hidden.concat([index]);
    saveColumnPrefs(which, next);
    applyColumnPrefs(which);
}

function resetColumnPrefs(which) {
    saveColumnPrefs(which, COLUMN_SETS[which].defaultHidden.slice());
    applyColumnPrefs(which);
    const btn = document.getElementById(COLUMN_SETS[which].btnId);
    closeColumnChooser();
    if (btn) toggleColumnChooser({ stopPropagation() {} }, which);
}

document.addEventListener('click', e => {
    const panel = document.getElementById('colChooserPanel');
    if (!panel || panel.classList.contains('hidden')) return;
    if (panel.contains(e.target)) return;
    if (e.target.closest('#' + COLUMN_SETS.hubs.btnId) || e.target.closest('#' + COLUMN_SETS.participants.btnId)) return;
    closeColumnChooser();
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeColumnChooser(); });
// The script tag sits at the end of the body, so DOMContentLoaded may already
// have fired by the time this runs; cover both.
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', applyAllColumnPrefs);
else applyAllColumnPrefs();

/* ══════════════════════════════════════════════════════
   STICKY TAIL (Status + Actions)
   The stylesheet pins the last column to the right edge and the one before it
   just inside, so both ends of a row stay on screen while the detail columns
   scroll between them. Status sits at right:var(--act-w), which is the width
   of the Actions column, and that is only knowable once the rows are drawn:
   measure it here after each render and whenever the layout changes.
══════════════════════════════════════════════════════ */
function syncStickyActionWidth() {
    for (const sel of ['#hubTableWrap .data-table', '#partTableWrap .data-table']) {
        const table = document.querySelector(sel);
        if (!table) continue;
        const headCells = table.querySelectorAll('thead th');
        // Only worth pinning the tail when there is a Status column in front of
        // the Actions column and some rows to read.
        if (headCells.length < 3 || !table.querySelector('tbody tr')) {
            table.classList.remove('sticky-tail');
            continue;
        }
        const last = headCells[headCells.length - 1];
        table.style.setProperty('--act-w', Math.round(last.getBoundingClientRect().width) + 'px');
        table.classList.add('sticky-tail');
    }
}

// Rows are redrawn on filter, search, edition switch and after every action,
// and the Actions column changes width when the mix of statuses changes. A
// ResizeObserver on each table keeps the measurement honest without having to
// find and patch every one of those call sites.
if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => syncStickyActionWidth());
    const watchTables = () => {
        for (const sel of ['#hubTableWrap .data-table', '#partTableWrap .data-table']) {
            const t = document.querySelector(sel);
            if (t && !t.dataset.roWatched) { ro.observe(t); t.dataset.roWatched = '1'; }
        }
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watchTables);
    else watchTables();
}
window.addEventListener('resize', syncStickyActionWidth);


// ═══════════════════ RETURNING PARTICIPANTS ═══════════════════
// Who registered for more than one edition.
//
// This reads /api/admin/participants with NO edition filter, which already
// returns every participant across every edition. No new endpoint, no schema
// change - the grouping happens here in the browser.
//
// Why the matching is on email: `participants` has a per-registration id and
// no person id at all. The same human registering for edition 1 and edition 2
// produces two rows with nothing linking them. Email is the only field people
// reliably reuse. Mobile is checked too, but only to WARN when it finds more
// returners than email did, which means someone used two addresses - it is not
// used for the table, because a shared family number would merge two people
// into one, and silently inventing a merge is worse than missing one.
//
// Cancelled registrations are excluded. Someone who signed up for edition 2
// and cancelled did not come back.

let returningRows  = [];   // one row per person who joined 2+ editions
let returningStats = null;
let rFilterEditions = 'all';
let returningWho    = 'participants';   // 'participants' | 'leaders'

// The two groups live in different tables and mean different things, so they
// are never merged into one list. A leader "returns" by hosting an Approved
// Circle again; a participant by registering again without cancelling.
const RETURNING_GROUPS = {
    participants: {
        endpoint: '/api/admin/participants',
        keep:     p => p.status !== 'Cancelled',
        city:     p => p.hubCity,
        countHead:'Registrations',
        peopleLbl:'Distinct People',
        backLbl:  'Came Back',
        emptyTitle:'Nobody has joined more than one edition yet',
        emptyBody: 'Once the same email address registers for a second edition, that person appears here.',
        title:     'Returning Participants',
        trend:     'Joined 2+ editions',
        caveat:    'These are registrations, not attendance - nothing in the system records who actually '
                 + 'turned up. People are matched by email address, so anyone who registered twice under '
                 + 'two different addresses is counted here as two people.',
    },
    leaders: {
        endpoint: '/api/admin/hubs',
        // Only Approved counts. A rejected or still-pending application is not
        // a Circle anyone hosted.
        keep:     h => h.status === 'Approved',
        city:     h => h.city,
        countHead:'Circles Hosted',
        peopleLbl:'Distinct Leaders',
        backLbl:  'Hosted Again',
        emptyTitle:'Nobody has hosted in more than one edition yet',
        emptyBody: 'Once the same email address has an Approved Circle in a second edition, that host appears here.',
        title:     'Returning Circle Leaders',
        trend:     'Hosted in 2+ editions',
        caveat:    'These are Approved Circles, not attendance - the system records that a Circle was '
                 + 'approved, not that it went ahead. Hosts are matched by email address, so anyone who '
                 + 'applied twice under two different addresses is counted here as two people.',
    },
};

// Everyone, every edition. Separate from allParticipants, which is scoped to
// whichever edition the Registrations tab is viewing.
async function loadReturning() {
    const g = RETURNING_GROUPS[returningWho];
    try {
        const res = await adminFetch(`${API_BASE}${g.endpoint}`);
        if (!res.ok) { showToast('Failed to load data.', 'error'); return; }
        computeReturning(await res.json(), g);
    } catch (e) {
        if (e.message !== 'Unauthorized') showToast('Could not reach the server.', 'error');
    }
}

async function setReturningWho(who, el) {
    if (returningWho === who) return;
    returningWho = who;
    rFilterEditions = 'all';
    const chips = document.getElementById('rFilterChips');
    if (chips) { chips.innerHTML = ''; delete chips.dataset.built; }
    document.querySelectorAll('#rWhoParticipants,#rWhoLeaders').forEach(c => c.classList.remove('active'));
    if (el) el.classList.add('active');
    await loadReturning();
    renderReturning();
}

// Last 10 digits, so +91 / 0 prefixes and spaces do not split one person in two.
function mobileKey(m) {
    const d = String(m || '').replace(/\D/g, '');
    return d.length >= 10 ? d.slice(-10) : '';
}

function computeReturning(all, g) {
    const live = (all || []).filter(g.keep);

    const byEmail = new Map();
    for (const p of live) {
        const key = String(p.email || '').trim().toLowerCase();
        if (!key) continue;
        if (!byEmail.has(key)) {
            byEmail.set(key, { email: key, name: p.fullName || '', mobile: p.mobile || '',
                               editions: new Set(), registrations: 0, cities: new Set(),
                               latest: null, latestAt: '' });
        }
        const r = byEmail.get(key);
        r.registrations++;
        if (p.edition != null) r.editions.add(p.edition);
        const city = g.city(p);
        if (city) r.cities.add(city);
        // Keep the MOST RECENT name, mobile and status. Someone who changed
        // their number between editions should be contacted on the new one.
        const at = p.registeredAt || p.submittedAt || '';
        if (at >= r.latestAt) {
            r.latestAt = at; r.latest = p.status;
            if (p.fullName) r.name = p.fullName;
            if (p.mobile)   r.mobile = p.mobile;
        }
    }

    // Does matching on mobile find returners that email missed?
    const mobEd = new Map();
    for (const p of live) {
        const k = mobileKey(p.mobile);
        if (!k) continue;
        if (!mobEd.has(k)) mobEd.set(k, new Set());
        if (p.edition != null) mobEd.get(k).add(p.edition);
    }
    const byMobileCount = [...mobEd.values()].filter(s => s.size > 1).length;

    returningRows = [...byEmail.values()]
        .filter(r => r.editions.size > 1)
        .map(r => ({ ...r, editionList: [...r.editions].sort((a, b) => a - b),
                     cityList: [...r.cities].sort() }))
        .sort((a, b) => b.editions.size - a.editions.size || a.name.localeCompare(b.name));

    const people = byEmail.size;
    returningStats = {
        people,
        returned: returningRows.length,
        rate: people ? Math.round(1000 * returningRows.length / people) / 10 : 0,
        most: returningRows.length ? returningRows[0].editions.size : 0,
        byMobileCount,
    };
}

function clearReturningSearch() {
    const el = document.getElementById('rSearchInput');
    if (el) { el.value = ''; el.focus(); }
    renderReturning();
}

// Small local helper: the other tabs set each stat inline, but this tab sets
// four in a row and a missing element should not throw.
function setReturningText(id, v) {
    const el = document.getElementById(id);
    if (el) el.textContent = v;
}

function renderReturning() {
    const g = RETURNING_GROUPS[returningWho];
    // Labels change with the group: a leader hosts Circles, a participant
    // registers for them. Reusing one word for both would be wrong.
    setReturningText('rCountHead',  g.countHead);
    setReturningText('rLblPeople',  g.peopleLbl);
    setReturningText('rLblReturned',g.backLbl);
    setReturningText('rEmptyTitle', g.emptyTitle);
    setReturningText('rEmptyBody',  g.emptyBody);
    setReturningText('rTrendReturned', g.trend);
    setReturningText('rCaveatText', g.caveat);
    // The page heading names the group too, so a screenshot of this tab is not
    // ambiguous about which list it shows.
    const h = document.getElementById('adminPageTitle');
    if (h && !document.getElementById('tabReturning').classList.contains('hidden')) h.textContent = g.title;
    const st = returningStats;
    if (st) {
        setReturningText('rStatPeople',   st.people);
        setReturningText('rStatReturned', st.returned);
        setReturningText('rStatRate',     st.rate + '%');
        setReturningText('rStatMost',     st.most);
        // Only warn when mobile actually finds more. Saying nothing when the two
        // agree is the honest default; a permanent warning teaches people to
        // ignore it.
        const hint = document.getElementById('rMobileHint');
        if (hint) {
            hint.textContent = st.byMobileCount > st.returned
                ? ` Matching on mobile number instead finds ${st.byMobileCount}, so about `
                  + `${st.byMobileCount - st.returned} more may have used a second email address.`
                : '';
        }
    }

    // Edition chips, built from the editions people actually joined
    const chips = document.getElementById('rFilterChips');
    if (chips && !chips.dataset.built && returningRows.length) {
        const eds = [...new Set(returningRows.flatMap(r => r.editionList))].sort((a, b) => a - b);
        chips.innerHTML = `<button class="chip active" data-red="all" onclick="setRFilter('all', this)">All</button>`
            + eds.map(e => `<button class="chip" data-red="${e}" onclick="setRFilter('${e}', this)">Edition ${e}</button>`).join('');
        chips.dataset.built = '1';
    }

    const q = (document.getElementById('rSearchInput')?.value || '').trim().toLowerCase();
    const rows = returningRows.filter(r => {
        if (rFilterEditions !== 'all' && !r.editionList.includes(Number(rFilterEditions))) return false;
        if (!q) return true;
        // Mobile is searchable too: pasting a number back in is the quickest
        // way to check whether someone is on this list.
        return r.name.toLowerCase().includes(q) || r.email.includes(q)
            || (r.mobile || '').replace(/\D/g, '').includes(q.replace(/\D/g, '')) && /\d/.test(q);
    });

    const body  = document.getElementById('rTableBody');
    const empty = document.getElementById('rTableEmpty');
    const wrap  = document.getElementById('rTableWrap');
    if (!body) return;
    body.innerHTML = rows.map(r => `
        <tr>
            <td><span class="name-link">${escHtml(r.name || '(no name)')}</span></td>
            <td class="r-mobile">${escHtml(r.mobile || '-')}</td>
            <td>${escHtml(r.email)}</td>
            <td><strong>${r.editions.size}</strong></td>
            <td>${r.editionList.map(e => `<span class="r-ed">${e}</span>`).join('')}</td>
            <td>${r.registrations}</td>
            <td>${escHtml(r.cityList.join(', ')) || '-'}</td>
            <td>${statusBadge(r.latest || 'Confirmed')}</td>
        </tr>`).join('');
    if (empty) empty.style.display = rows.length ? 'none' : '';
    if (wrap)  wrap.querySelector('table').style.display = rows.length ? '' : 'none';
}

function setRFilter(v, el) {
    rFilterEditions = v;
    document.querySelectorAll('#rFilterChips .chip').forEach(c => c.classList.remove('active'));
    if (el) el.classList.add('active');
    renderReturning();
}

function exportReturningCSV() {
    if (!returningRows.length) { showToast('Nothing to export yet.', 'error'); return; }
    const g = RETURNING_GROUPS[returningWho];
    const head = ['Name', 'Mobile', 'Email', 'Editions Joined', 'Which Editions', g.countHead, 'Cities', 'Latest Status'];
    const esc  = v => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
    const lines = [head.map(esc).join(',')].concat(returningRows.map(r => [
        r.name, r.mobile, r.email, r.editions.size, r.editionList.join(' / '),
        r.registrations, r.cityList.join(' / '), r.latest || '',
    ].map(esc).join(',')));
    const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `returning-${returningWho}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
}


// ═══════════════════ SIDEBAR KEYBOARD ACCESS ═══════════════════
// The sidebar links are <a> elements with no href, which browsers leave out of
// the tab order completely - so before this, a keyboard-only admin could not
// reach the navigation at all and could never leave the Applications tab.
// They now carry role="button" and tabindex="0" (see index.html); a button has
// to answer Enter and Space, which an <a> does not do on its own.
document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
    const link = e.target.closest && e.target.closest('.sb-link');
    if (!link) return;
    e.preventDefault();   // stop Space scrolling the page
    link.click();
});

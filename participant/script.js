/* ══════════════════════════════════════════════════════
   NFP Circles — Participant Site JavaScript
   Features: Circle Finder Map, PIN-code Proximity Search,
             Participant Registration, Toasts
══════════════════════════════════════════════════════ */

'use strict';

// ═══════════════════ API CONFIG ═══════════════════
// Empty string = same origin. On Vercel the pages and the API share one domain,
// so requests go to /api/... directly (no CORS). For local testing against the
// backend on another port, set this to e.g. 'http://localhost:4000'.
const API_BASE = '';

// ═══════════════════ HERO MAP — CITY PIN POSITIONS (LOCKED — do not edit) ═══
// x/y are % position on Images/MapChart_Map.png. These were computed via an
// affine fit from each city's real lat/lng to the map's own pixel geometry
// (anchored on Kanyakumari, the Kutch/Gujarat western tip, and the Arunachal
// Pradesh eastern tip), then manually reviewed and confirmed correct in
// map-pin-tool.html. This array is final — do not hand-edit or re-eyeball
// individual pins. If the map image itself is ever replaced, recalibrate via
// map-pin-tool.html (open it, click/drag pins, paste the generated array
// back in here) rather than nudging numbers directly.
const HUB_CITIES = [
    { name:'Chandigarh', x:30.57, y:24.41, delay:1.6, lg:false, lbl:'right' },
    { name:'Delhi NCR', x:31.93, y:30.24, delay:0, lg:true, lbl:'right' },
    { name:'Jaipur', x:27.14, y:35.00, delay:0.5, lg:false, lbl:'left' },
    { name:'Lucknow', x:44.33, y:34.96, delay:0.9, lg:false, lbl:'right' },
    { name:'Ahmedabad', x:16.30, y:45.88, delay:0.3, lg:false, lbl:'left' },
    { name:'Bhopal', x:32.44, y:45.01, delay:1.8, lg:false, lbl:'right' },
    { name:'Kolkata', x:68.91, y:46.43, delay:0.8, lg:true, lbl:'left' },
    { name:'Nagpur', x:37.95, y:50.77, delay:1.2, lg:false, lbl:'right' },
    { name:'Mumbai', x:17.19, y:56.76, delay:0.4, lg:true, lbl:'left' },
    { name:'Pune', x:20.43, y:58.25, delay:0.7, lg:false, lbl:'right' },
    { name:'Hyderabad', x:35.82, y:61.18, delay:1, lg:true, lbl:'left' },
    { name:'Vizag', x:51.60, y:60.14, delay:2, lg:false, lbl:'left' },
    { name:'Bengaluru', x:32.71, y:73.40, delay:0.6, lg:true, lbl:'left' },
    { name:'Chennai', x:41.63, y:72.97, delay:0.2, lg:true, lbl:'right' },
    { name:'Kochi', x:28.19, y:81.85, delay:1.4, lg:false, lbl:'left' },
];

function renderHeroMapPins() {
    const container = document.getElementById('heroMapPins');
    if (!container) return;
    container.innerHTML = HUB_CITIES.map(c => {
        const dot = c.lg ? 'map-pin-dot map-pin-dot--lg' : 'map-pin-dot';
        return `<div class="map-pin" style="left:${c.x}%;top:${c.y}%">` +
               `<div class="map-pin-pulse" style="animation-delay:${c.delay}s"></div>` +
               `<div class="${dot}"></div>` +
               `<span class="map-pin-label lbl-${c.lbl}">${c.name}</span>` +
               `</div>`;
    }).join('');
}

// ═══════════════════ STATE ═══════════════════
let pendingAction = null;

// ═══════════════════ INIT ═══════════════════
document.addEventListener('DOMContentLoaded', () => {
    handleNavbarScroll();
    bindMobileInputs();
    renderHeroMapPins();
    loadParticipantFormState();
    initEditionCarousel();
});

// ═══════════════════ LAST EDITION PHOTO CAROUSEL + LIGHTBOX ═══════════════════
function initEditionCarousel() {
    const viewport = document.getElementById('editionViewport');
    const track = document.getElementById('editionTrack');
    if (!viewport || !track) return;

    // An odd photo count would leave a blank slot (and the second copy half a column off the two-row grid).
    if (track.children.length % 2) {
        // Fill the empty slot with a photo from mid-set, so it isn't beside its original.
        const filler = track.children[Math.floor(track.children.length / 2)].cloneNode(true);
        filler.setAttribute('aria-hidden', 'true');
        filler.alt = '';
        track.appendChild(filler);
    }
    [...track.children].forEach(node => track.appendChild(node.cloneNode(true)));

    let lastWidth = 0;
    const sizeColumns = () => {
        const w = viewport.clientWidth;
        if (Math.abs(w - lastWidth) < 2) return; // ignore no-op resizes (e.g. mobile toolbar show/hide)
        lastWidth = w;
        const gap = 16;
        const colW = Math.max(180, (w - gap * 2) / 3);
        viewport.style.setProperty('--col-w', colW + 'px');
        const columnGap = parseFloat(getComputedStyle(track).columnGap) || gap;
        viewport.style.setProperty('--loop-shift', (track.scrollWidth + columnGap) / 2 + 'px');
    };
    // Size and duplicate before the animation starts, so it never has to
    // jump mid-loop from the CSS default width to the computed one.
    sizeColumns();
    viewport.classList.add('ready');
    window.addEventListener('resize', sizeColumns);
}

function openEditionLightbox(imgEl) {
    const lightbox = document.getElementById('editionLightbox');
    const lightboxImg = document.getElementById('editionLightboxImg');
    if (!lightbox || !lightboxImg || !imgEl) return;
    lightboxImg.src = imgEl.src;
    lightboxImg.alt = imgEl.alt || '';
    lightbox.classList.add('active');
    document.body.style.overflow = 'hidden';
}

function closeEditionLightbox(event) {
    if (event && event.target && event.target.id === 'editionLightboxImg') return;
    const lightbox = document.getElementById('editionLightbox');
    if (!lightbox) return;
    lightbox.classList.remove('active');
    document.body.style.overflow = '';
}

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeEditionLightbox();
});

// handleNavbarScroll, toggleMenu, closeMenu, isValidEmail, formatDate, escHtml,
// showToast now live in shared/common.js (loaded before this file).

function bindMobileInputs() {
    // Live clear on valid inputs (none required pre-fill on this site, kept for parity/safety)
}

// ═══════════════════ PAGE NAVIGATION ═══════════════════
function showSection(id) {
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    const target = document.getElementById(id);
    if (target) {
        target.classList.add('active');
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    // Reset nav menu on mobile
    closeMenu();
    if (id === 'participantsList') {
        loadParticipantsTable();
    }
    if (id === 'participantReg') {
        setTimeout(() => {
            initMap();
            const mobileInput = document.getElementById('pMobile');
            if (mobileInput && !mobileInput._boundDigit) {
                mobileInput.addEventListener('input', e => { e.target.value = e.target.value.replace(/\D/g,''); });
                mobileInput.addEventListener('blur', () => checkParticipantDuplicate('mobile'));
                mobileInput._boundDigit = true;
            }
            const emailInput = document.getElementById('pEmail');
            if (emailInput && !emailInput._boundBlur) {
                emailInput.addEventListener('blur', () => checkParticipantDuplicate('email'));
                emailInput.addEventListener('input', () => {
                    const el = document.getElementById('pEmailErr');
                    if (el) el.textContent = '';
                    emailInput.classList.remove('error');
                });
                emailInput._boundBlur = true;
            }
        }, 100);
    }
}

function scrollToSection(sectionId) {
    if (!document.getElementById('landing').classList.contains('active')) {
        showSection('landing');
    }
    setTimeout(() => {
        const el = document.getElementById(sectionId);
        if (el) {
            const navH = document.getElementById('navbar').offsetHeight || 90;
            const top = el.getBoundingClientRect().top + window.pageYOffset - navH;
            window.scrollTo({ top, behavior: 'smooth' });
        }
    }, 50);
}

// ═══════════════════ MEET OUR PARTICIPANTS ═══════════════════
async function fetchPublicParticipants() {
    try {
        const res = await fetch(`${API_BASE}/api/participants/public`);
        if (!res.ok) return [];
        const data = await res.json();
        return Array.isArray(data) ? data : [];
    } catch (e) {
        return [];
    }
}

function participantStatusBadge(status) {
    if (status === 'Confirmed') {
        return '<span class="status-badge status-approved">Approved</span>';
    }
    return '<span class="status-badge status-pending">Awaiting Approval</span>';
}

function formatMembershipType(value) {
    return String(value || '').replace(/^Both\s+/i, '');
}

function renderParticipantsTable(rows, emptyMessage) {
    const tbody = document.getElementById('participantsTableBody');
    if (!tbody) return;
    if (!rows.length) {
        tbody.innerHTML = `<tr><td colspan="6" class="ptable-msg">${escapeHtml(emptyMessage || 'No participants registered yet.')}</td></tr>`;
        return;
    }
    tbody.innerHTML = rows.map((r, i) => `
        <tr>
            <td>${i + 1}</td>
            <td>${escapeHtml(r.fullName)}</td>
            <td>${escapeHtml(r.city)}</td>
            <td>${escapeHtml(r.circleName)}</td>
            <td class="ptable-nowrap">${escapeHtml(formatMembershipType(r.membership))}</td>
            <td>${participantStatusBadge(r.status)}</td>
        </tr>
    `).join('');
}

function escapeHtml(str) {
    if (str == null) return '';
    return String(str).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
}

let allParticipants = [];
let participantSort = { key: null, dir: 'asc' };
const PARTICIPANT_SORT_KEYS = ['srNo', 'fullName', 'city', 'circleName', 'membership', 'status'];

async function loadParticipantsTable() {
    const tbody = document.getElementById('participantsTableBody');
    if (tbody) {
        tbody.innerHTML = '<tr><td colspan="6" class="ptable-msg"><div class="spinner"></div><p>Loading participants...</p></td></tr>';
    }
    const rows = await fetchPublicParticipants();
    allParticipants = rows.map((r, i) => ({ ...r, _srNo: i + 1 }));
    populateParticipantFilterOptions(allParticipants);
    updateParticipantStats(allParticipants);
    applyParticipantsFilter();
}

function updateParticipantStats(rows) {
    const participantsEl = document.getElementById('statParticipants');
    const circlesEl = document.getElementById('statCircles');
    const citiesEl = document.getElementById('statCities');
    if (participantsEl) participantsEl.textContent = rows.length;
    if (circlesEl) circlesEl.textContent = new Set(rows.map(r => r.circleName).filter(Boolean)).size;
    if (citiesEl) citiesEl.textContent = new Set(rows.map(r => r.city).filter(Boolean)).size;
}

function uniqueSorted(values) {
    return [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

function fillSelectOptions(selectId, values, allLabel, labelFormatter) {
    const el = document.getElementById(selectId);
    if (!el) return;
    const current = el.value;
    const format = labelFormatter || (v => v);
    el.innerHTML = `<option value="">${escapeHtml(allLabel)}</option>` +
        values.map(v => `<option value="${escapeHtml(v)}">${escapeHtml(format(v))}</option>`).join('');
    if (values.includes(current)) el.value = current;
}

function populateParticipantFilterOptions(rows) {
    fillSelectOptions('filter-city', uniqueSorted(rows.map(r => r.city)), 'All Cities');
    fillSelectOptions('filter-membership', uniqueSorted(rows.map(r => r.membership)), 'All Types', formatMembershipType);
}

function sortParticipantsBy(key) {
    if (participantSort.key === key) {
        participantSort.dir = participantSort.dir === 'asc' ? 'desc' : 'asc';
    } else {
        participantSort.key = key;
        participantSort.dir = 'asc';
    }
    applyParticipantsFilter();
}

function updateParticipantSortArrows() {
    PARTICIPANT_SORT_KEYS.forEach(key => {
        const arrow = document.getElementById('arrow-' + key);
        if (!arrow) return;
        arrow.textContent = participantSort.key === key
            ? (participantSort.dir === 'asc' ? ' ▲' : ' ▼')
            : '';
    });
}

function applyParticipantsFilter() {
    const nameQuery = (document.getElementById('filter-fullName')?.value || '').trim().toLowerCase();
    const cityFilter = document.getElementById('filter-city')?.value || '';
    const circleQuery = (document.getElementById('filter-circleName')?.value || '').trim().toLowerCase();
    const membershipFilter = document.getElementById('filter-membership')?.value || '';
    const statusFilter = document.getElementById('filter-status')?.value || '';

    let filtered = allParticipants.filter(r => {
        if (nameQuery && !String(r.fullName || '').toLowerCase().includes(nameQuery)) return false;
        if (cityFilter && r.city !== cityFilter) return false;
        if (circleQuery && !String(r.circleName || '').toLowerCase().includes(circleQuery)) return false;
        if (membershipFilter && r.membership !== membershipFilter) return false;
        if (statusFilter && r.status !== statusFilter) return false;
        return true;
    });

    if (participantSort.key) {
        const { key, dir } = participantSort;
        filtered = filtered.slice().sort((a, b) => {
            const av = key === 'srNo' ? a._srNo : String(a[key] || '').toLowerCase();
            const bv = key === 'srNo' ? b._srNo : String(b[key] || '').toLowerCase();
            if (av < bv) return dir === 'asc' ? -1 : 1;
            if (av > bv) return dir === 'asc' ? 1 : -1;
            return 0;
        });
    }

    updateParticipantSortArrows();

    const emptyMessage = allParticipants.length
        ? 'No participants match your filters.'
        : 'No participants registered yet.';
    renderParticipantsTable(filtered, emptyMessage);
}

// ═══════════════════ VALIDATION HELPERS ═══════════════════
// "City - Circle Leader Name" — used wherever a circle's display name is shown.
// After a Combine, the backend sends displayName crediting both leaders (e.g.
// "Vishal and Nihar's Circle (Combined)") instead of just fullName — fall back
// to fullName for hubs that were never part of a combine.
function circleName(hub) {
    return `${escHtml(hub.city)} - ${escHtml(hub.displayName || hub.fullName)}`;
}

// Structured address line — "Street/Area, City - PIN Code" — used wherever a
// circle's location is shown. Falls back to Area when no street address was
// given, and omits the PIN code segment only if it's genuinely missing.
function formatHubAddress(hub) {
    const streetOrArea = hub.address || hub.area || '';
    const line = [streetOrArea, hub.city].filter(Boolean).map(escHtml).join(', ');
    return hub.pincode ? `${line} - ${escHtml(hub.pincode)}` : line;
}

// ═══════════════════════════════════════════════════════════════
//  CITY COORDINATES (India) — fallback for hubs without precise lat/lng
// ═══════════════════════════════════════════════════════════════

const CITY_COORDS = {
    'Mumbai':        [19.0760,  72.8777],
    'Bangalore':     [12.9716,  77.5946],
    'Bengaluru':     [12.9716,  77.5946],
    'Delhi':         [28.6139,  77.2090],
    'New Delhi':     [28.6139,  77.2090],
    'Pune':          [18.5204,  73.8567],
    'Chennai':       [13.0827,  80.2707],
    'Hyderabad':     [17.3850,  78.4867],
    'Ahmedabad':     [23.0225,  72.5714],
    'Kolkata':       [22.5726,  88.3639],
    'Jaipur':        [26.9124,  75.7873],
    'Indore':        [22.7196,  75.8577],
    'Surat':         [21.1702,  72.8311],
    'Surendranagar': [22.7167,  71.6500],
    'Lucknow':       [26.8467,  80.9462],
    'Nagpur':        [21.1458,  79.0882],
    'Bhopal':        [23.2599,  77.4126],
    'Patna':         [25.5941,  85.1376],
    'Coimbatore':    [11.0168,  76.9558],
    'Kochi':         [ 9.9312,  76.2673],
    'Chandigarh':    [30.7333,  76.7794],
    'Vadodara':      [22.3072,  73.1812],
    'Agra':          [27.1767,  78.0081],
    'Nashik':        [19.9975,  73.7898],
    'Mysore':        [12.2958,  76.6394],
    'Mysuru':        [12.2958,  76.6394],
    'Jodhpur':       [26.2389,  73.0243],
    'Raipur':        [21.2514,  81.6296],
    'Visakhapatnam': [17.6868,  83.2185],
    'Vijayawada':    [16.5062,  80.6480],
    'Rajkot':        [22.3039,  70.8022],
    'Ludhiana':      [30.9010,  75.8573],
    'Amritsar':      [31.6340,  74.8723],
    'Varanasi':      [25.3176,  82.9739],
    'Meerut':        [28.9845,  77.7064],
    'Thane':         [19.2183,  72.9781],
    'Navi Mumbai':   [19.0330,  73.0297],
    'Aurangabad':    [19.8762,  75.3433],
    'Gurgaon':       [28.4595,  77.0266],
    'Gurugram':      [28.4595,  77.0266],
    'Noida':         [28.5355,  77.3910],
    'Faridabad':     [28.4089,  77.3178],
    'Bhubaneswar':   [20.2961,  85.8245],
    'Guwahati':      [26.1445,  91.7362],
    'Mangalore':     [12.9141,  74.8560],
    'Thiruvananthapuram': [8.5241, 76.9366],
};

function getCityCoords(city) {
    if (!city) return null;
    const key = Object.keys(CITY_COORDS).find(k =>
        k.toLowerCase() === city.toLowerCase().trim()
    );
    return key ? CITY_COORDS[key] : null;
}

// Returns stored precise coords first, falls back to city-centre lookup
function getHubCoords(hub) {
    if (hub.lat && hub.lng) return [hub.lat, hub.lng];
    return getCityCoords(hub.city);
}

// ═══════════════════════════════════════════════════════════════
//  MAP — STATIC INDIA MAP
//  An official-boundary map of India (Images/MapChart_Map.png) with one pin per city,
//  plotted from each circle's lat/lng. No tiles, no API key, no third-party service.
// ═══════════════════════════════════════════════════════════════

const MAP_IMG       = 'Images/MapChart_Map.png';
const MAP_IMG_W     = 1024;
const MAP_IMG_H     = 1536;
const MAP_MAX_SCALE = 3;   // the image is 1024px wide; past ~3x it goes soft

let mapView         = null;   // { vp, stage, s, tx, ty, ox, oy, sw, sh, moved }
let cityMarkers     = [];     // { city, ids, el }
let selectedHubId   = null;
let allApprovedHubs = [];
let filteredHubs    = [];

// lat/lng -> % position on the image. Linear fit of 15 city checkpoints (same ones the
// circle-leaders hero uses); worst case is under 0.5% of the image, about 2 px on screen.
function projectToMap(lat, lng) {
    return [3.33175 * lng - 225.5623, -2.75974 * lat + 109.1752];
}

function clampNum(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

// The lat/lng fit is good to ~0.5%, which can drop a border or coastal city just outside the
// outline (Amritsar). So read the map image once and move any pin that lands off India to
// the nearest land, set slightly inside the edge.
let landMask = null;   // { data, w, h } once the image has been read
function loadLandMask() {
    const img = new Image();
    img.onload = () => {
        try {
            const c = document.createElement('canvas');
            c.width = MAP_IMG_W; c.height = MAP_IMG_H;
            const ctx = c.getContext('2d', { willReadFrequently: true });
            ctx.drawImage(img, 0, 0, MAP_IMG_W, MAP_IMG_H);
            landMask = { data: ctx.getImageData(0, 0, MAP_IMG_W, MAP_IMG_H).data, w: MAP_IMG_W, h: MAP_IMG_H };
            if (cityGroups.length) renderCityPins();
        } catch (e) { /* canvas blocked: keep the unsnapped positions */ }
    };
    img.src = MAP_IMG;
}
function isLand(px, py) {
    if (!landMask || px < 0 || py < 0 || px >= landMask.w || py >= landMask.h) return false;
    const i = (Math.round(py) * landMask.w + Math.round(px)) * 4, d = landMask.data;
    return d[i + 3] > 128 && (d[i] + d[i + 1] + d[i + 2]) / 3 < 246;
}
// x, y in % of the image -> same, moved onto land if it fell off (at most ~40 px away)
function snapToLand(x, y) {
    if (!landMask) return [x, y];
    const px = x / 100 * MAP_IMG_W, py = y / 100 * MAP_IMG_H;
    if (isLand(px, py)) return [x, y];
    for (let r = 2; r <= 40; r += 2) {
        for (let a = 0; a < 360; a += 10) {
            const rad = a * Math.PI / 180, qx = px + r * Math.cos(rad), qy = py + r * Math.sin(rad);
            if (!isLand(qx, qy)) continue;
            // step a further 10 px the same way so the dot sits inside the coast, not on it
            const ix = isLand(qx + 10 * Math.cos(rad), qy + 10 * Math.sin(rad)) ? 10 : 0;
            return [(qx + ix * Math.cos(rad)) / MAP_IMG_W * 100, (qy + ix * Math.sin(rad)) / MAP_IMG_H * 100];
        }
    }
    return [x, y];
}

function initMap() {
    const vp = document.getElementById('hubMap');
    if (!vp) return;
    if (mapView) { layoutMap(); refreshMapMarkers(); return; }

    vp.innerHTML =
        `<div class="hub-map-stage"><img src="${MAP_IMG}" alt="Map of India showing NFP Circle cities" draggable="false"></div>` +
        '<div class="map-zoom">' +
            '<button type="button" data-z="in" aria-label="Zoom in">+</button>' +
            '<button type="button" data-z="out" aria-label="Zoom out">&minus;</button>' +
            '<button type="button" data-z="reset" aria-label="Show all of India">&#8634;</button>' +
        '</div>';
    mapView = { vp, stage: vp.firstElementChild, s: 1, tx: 0, ty: 0, ox: 0, oy: 0, sw: 0, sh: 0, moved: false };

    vp.querySelector('.map-zoom').addEventListener('click', e => {
        const z = e.target.closest('button')?.dataset.z;
        if (!z) return;
        const cx = vp.clientWidth / 2, cy = vp.clientHeight / 2;
        if (z === 'reset') fitIndiaView();
        else zoomMapTo(mapView.s * (z === 'in' ? 1.6 : 1 / 1.6), cx, cy);
    });

    // Mouse wheel zooms the map.
    vp.addEventListener('wheel', e => {
        e.preventDefault();
        const r = vp.getBoundingClientRect();
        zoomMapTo(mapView.s * (e.deltaY < 0 ? 1.25 : 0.8), e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });

    // Drag to pan (only once zoomed in, so the page still scrolls normally at 1x).
    let drag = null;
    vp.addEventListener('pointerdown', e => {
        if (mapView.s <= 1.01 || e.target.closest('.map-zoom')) return;
        drag = { x: e.clientX, y: e.clientY, tx: mapView.tx, ty: mapView.ty, id: e.pointerId, active: false };
        mapView.moved = false;
    });
    vp.addEventListener('pointermove', e => {
        if (!drag || e.pointerId !== drag.id) return;
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (!drag.active && Math.hypot(dx, dy) > 5) {
            drag.active = true; mapView.moved = true;
            vp.setPointerCapture(e.pointerId);
            vp.classList.add('dragging');
        }
        if (drag.active) { mapView.tx = drag.tx + dx; mapView.ty = drag.ty + dy; clampMapPan(); applyMapTransform(true); }
    });
    const endDrag = () => { const was = drag && drag.active; drag = null; vp.classList.remove('dragging'); if (was) renderClusters(); };
    vp.addEventListener('pointerup', endDrag);
    vp.addEventListener('pointercancel', endDrag);

    loadLandMask();
    window.addEventListener('resize', layoutMap);
    document.fonts?.ready.then(() => layoutCityLabels());
    layoutMap();
    // The page section may only just have become visible; re-measure once it settles.
    setTimeout(layoutMap, 300);
    refreshMapMarkers();
}

// Fit the image inside the container (contain), then re-apply the current zoom.
function layoutMap() {
    if (!mapView) return;
    const vw = mapView.vp.clientWidth, vh = mapView.vp.clientHeight;
    if (!vw || !vh) return;
    const fit = Math.min(vw / MAP_IMG_W, vh / MAP_IMG_H) * 0.98;
    mapView.sw = MAP_IMG_W * fit;
    mapView.sh = MAP_IMG_H * fit;
    mapView.ox = (vw - mapView.sw) / 2;
    mapView.oy = (vh - mapView.sh) / 2;
    mapView.stage.style.width  = mapView.sw + 'px';
    mapView.stage.style.height = mapView.sh + 'px';
    clampMapPan();
    applyMapTransform();
}

// Keep the middle of the map inside the container so it can never be dragged away.
function clampMapPan() {
    const m = mapView, vw = m.vp.clientWidth, vh = m.vp.clientHeight;
    m.tx = clampNum(m.tx, -m.ox - m.sw * m.s / 2, vw - m.ox - m.sw * m.s / 2);
    m.ty = clampNum(m.ty, -m.oy - m.sh * m.s / 2, vh - m.oy - m.sh * m.s / 2);
}

function applyMapTransform(noLayout) {
    const m = mapView;
    m.stage.style.transform = `translate(${m.ox + m.tx}px, ${m.oy + m.ty}px) scale(${m.s})`;
    m.stage.style.setProperty('--s', m.s);   // pins use this to stay the same size when zoomed
    m.vp.classList.toggle('zoomed', m.s > 1.01);
    if (!noLayout) renderClusters();
}

// Zoom to newS keeping the container point (px, py) fixed under the cursor.
function zoomMapTo(newS, px, py) {
    const m = mapView;
    newS = clampNum(newS, 1, MAP_MAX_SCALE);
    if (newS <= 1.01) { m.s = 1; m.tx = 0; m.ty = 0; }
    else {
        const u = (px - m.ox - m.tx) / m.s, v = (py - m.oy - m.ty) / m.s;
        m.tx = px - m.ox - newS * u;
        m.ty = py - m.oy - newS * v;
        m.s = newS;
    }
    clampMapPan();
    applyMapTransform();
}

function fitIndiaView() {
    if (mapView) zoomMapTo(1, 0, 0);
}

// Centre on a [lat, lng] pair. `zoom` keeps the old street-map scale (12 = city, 14 = close).
function flyToCoords(coords, zoom, hubId) {
    if (cityView) { if (hubId) focusCityHub(hubId); return; }
    if (!mapView || !coords || !mapView.sw) return;
    const [xp, yp] = projectToMap(coords[0], coords[1]);
    if (xp < 0 || xp > 100 || yp < 0 || yp > 100) return;   // outside India: leave the view alone
    const m = mapView, s = zoom >= 14 ? 3 : zoom >= 12 ? 2.5 : 2;
    m.s  = s;
    m.tx = m.vp.clientWidth  / 2 - m.ox - s * (xp / 100 * m.sw);
    m.ty = m.vp.clientHeight / 2 - m.oy - s * (yp / 100 * m.sh);
    clampMapPan();
    applyMapTransform();
}

// Pins: one per city, but cities closer than CLUSTER_PX on screen merge into one pin
// ("Delhi & nearby"), so nothing ever overlaps. Zooming in splits them apart.
const CLUSTER_PX = 30;
let cityGroups  = [];   // one per city: { city, ids, n, x, y }
let clusterSig  = '';
let focusCities = null; // set when a merged pin that cannot split further is opened

function renderCityPins() {
    if (!mapView) return;
    const groups = new Map();
    allApprovedHubs.forEach(hub => {
        const c = getHubCoords(hub);
        if (!c) return;
        const key = (hub.city || '').trim().toLowerCase();
        const g = groups.get(key) || { city: hub.city, lat: 0, lng: 0, ids: [] };
        g.lat += c[0]; g.lng += c[1]; g.ids.push(hub.id);
        groups.set(key, g);
    });
    cityGroups = [...groups.values()].map(g => {
        const n = g.ids.length, [x, y] = snapToLand(...projectToMap(g.lat / n, g.lng / n));
        return { city: g.city, ids: g.ids, n, x, y };
    });
    clusterSig = '\0';   // force a rebuild
    renderClusters();
}

function renderClusters() {
    const m = mapView;
    if (!m || !m.sw) return;
    // Merge nearby cities; if some pin still cannot fit its name, merge a bit more and retry.
    for (const radius of [CLUSTER_PX, 42, 56, 72]) {
        buildClusters(radius);
        if (layoutCityLabels() === 0) break;
    }
}

function buildClusters(radius) {
    const m = mapView;
    const scr = g => [m.s * g.x / 100 * m.sw, m.s * g.y / 100 * m.sh];
    const rest = [...cityGroups].sort((a, b) => b.n - a.n), clusters = [];
    while (rest.length) {
        const seed = rest.shift(), [sx, sy] = scr(seed), members = [seed];
        for (let i = rest.length - 1; i >= 0; i--) {
            const [qx, qy] = scr(rest[i]);
            if (Math.hypot(qx - sx, qy - sy) < radius) members.push(rest.splice(i, 1)[0]);
        }
        clusters.push({ seed, members });
    }
    const sig = clusters.map(c => c.members.map(g => g.city).sort().join(',')).sort().join('|');
    if (sig === clusterSig) return;
    clusterSig = sig;
    m.stage.querySelectorAll('.hub-city-pin').forEach(n => n.remove());
    cityMarkers = clusters.map(({ seed, members }) => {
        const n = members.reduce((t, g) => t + g.n, 0);
        const name = members.length > 1 ? `${seed.city} & nearby` : seed.city;
        const full = `${name} · ${n} circle${n !== 1 ? 's' : ''}`;
        const el = document.createElement('button');
        el.type = 'button';
        el.className = 'hub-city-pin';
        el.style.left = seed.x + '%';
        el.style.top  = seed.y + '%';
        el.title = full;
        el.setAttribute('aria-label', full);
        el.innerHTML = '<span class="hub-city-dot"></span><span class="hub-city-label"></span>';
        // text tiers, longest first; there is never a bare number, a pin always says where it is
        const mk = { cities: members.map(g => g.city), members, ids: members.flatMap(g => g.ids), el, n,
                     x: seed.x, y: seed.y, label: el.lastElementChild, texts: [full, `${seed.city} · ${n}`, seed.city] };
        el.addEventListener('click', () => { if (!m.moved) openCityPin(mk); });
        m.stage.appendChild(el);
        return mk;
    });
    refreshHubMarkerIcons();
}

// A merged pin zooms in so its cities separate; once it cannot split any further (or it is
// a single city) it opens the street map.
function openCityPin(mk) {
    const m = mapView;
    if (mk.cities.length > 1 && m.s < MAP_MAX_SCALE - 0.05) {
        const xs = mk.members.map(g => g.x), ys = mk.members.map(g => g.y);
        const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
        const s = clampNum(m.s * 2.2, 1, MAP_MAX_SCALE);
        m.s  = s;
        m.tx = m.vp.clientWidth  / 2 - m.ox - s * (cx / 100 * m.sw);
        m.ty = m.vp.clientHeight / 2 - m.oy - s * (cy / 100 * m.sh);
        clampMapPan();
        applyMapTransform();
        return;
    }
    if (mk.cities.length === 1) { pickCityFromMap(mk.cities[0]); return; }
    focusCities = mk.cities;
    const cityEl = document.getElementById('hubCityFilter'), searchEl = document.getElementById('hubCitySearch');
    if (cityEl) cityEl.value = '';
    if (searchEl) searchEl.value = '';
    filterHubs(true);
    document.getElementById('hubCardsList')?.scrollTo?.({ top: 0, behavior: 'smooth' });
}

// Put each pin's label somewhere free around its dot. Biggest pins pick first. Tries the full
// text ("Bengaluru · 49 circles"), then shorter ones, on 8 sides. Returns how many pins found no room.
function layoutCityLabels() {
    const m = mapView;
    if (!m || !m.sw || !cityMarkers.length) return 0;
    // reset first: a label hidden or shortened last time would measure wrong
    cityMarkers.forEach(c => { c.label.className = 'hub-city-label'; c.label.textContent = c.texts[0]; });
    const pos = cityMarkers.map(c => ({
        c,
        px: m.ox + m.tx + m.s * (c.x / 100 * m.sw),
        py: m.oy + m.ty + m.s * (c.y / 100 * m.sh),
    }));
    const dots = pos.map(p => ({ l: p.px - 9, t: p.py - 9, r: p.px + 9, b: p.py + 9 }));
    const zc = m.vp.querySelector('.map-zoom');   // the +/-/reset buttons are an obstacle too
    if (zc) dots.push({ l: zc.offsetLeft, t: zc.offsetTop, r: zc.offsetLeft + zc.offsetWidth, b: zc.offsetTop + zc.offsetHeight });
    const placed = [];
    let hidden = 0;
    const GAP = 4, vw = m.vp.clientWidth, vh = m.vp.clientHeight;
    const hit = (a, b) => a.l - GAP < b.r && a.r + GAP > b.l && a.t - GAP < b.b && a.b + GAP > b.t;
    const inside = r => r.l >= 4 && r.t >= 4 && r.r <= vw - 4 && r.b <= vh - 4;
    pos.sort((a, b) => b.c.n - a.c.n).forEach(({ c, px, py }) => {
        let pick = null;
        for (const text of c.texts) {
            c.label.textContent = text;
            const w = c.label.offsetWidth, h = c.label.offsetHeight, g = 14, d = 10;
            const cand = {
                right:       { l: px + g,         t: py - h / 2 },
                left:        { l: px - g - w,     t: py - h / 2 },
                bottom:      { l: px - w / 2,     t: py + g },
                top:         { l: px - w / 2,     t: py - g - h },
                bottomright: { l: px + d,         t: py + d },
                bottomleft:  { l: px - d - w,     t: py + d },
                topright:    { l: px + d,         t: py - d - h },
                topleft:     { l: px - d - w,     t: py - d - h },
            };
            for (const side of Object.keys(cand)) {
                const r = { l: cand[side].l, t: cand[side].t, r: cand[side].l + w, b: cand[side].t + h };
                if (inside(r) && !dots.some(x => hit(r, x)) && !placed.some(x => hit(r, x))) { pick = { side, r }; break; }
            }
            if (pick) break;
        }
        c.label.className = 'hub-city-label ' + (pick ? 'lbl-' + pick.side : 'lbl-hidden');
        if (pick) placed.push(pick.r); else hidden++;
    });
    return hidden;
}

function pickCityFromMap(city) {
    const cityEl = document.getElementById('hubCityFilter');
    const searchEl = document.getElementById('hubCitySearch');
    if (cityEl) cityEl.value = city;
    if (searchEl) searchEl.value = '';
    filterHubs();
    document.getElementById('hubCardsList')?.scrollTo?.({ top: 0, behavior: 'smooth' });
}

// Highlight the pin holding the selected circle and the pin of the city chosen in the filter.
function refreshHubMarkerIcons() {
    const cityFilter = document.getElementById('hubCityFilter')?.value || '';
    cityMarkers.forEach(m => {
        const active = m.ids.includes(selectedHubId) || (cityFilter && m.cities.includes(cityFilter));
        m.el.classList.toggle('selected-pin', !!active);
        m.el.style.zIndex = active ? 5 : 1;
    });
    if (cityView) cityView.markers.forEach(m => {
        const sel = m._hubId === selectedHubId;
        m.setIcon(cityPinIcon(sel));
        m.setZIndexOffset(sel ? 1000 : 0);
    });
}

// ═══════════════════════════════════════════════════════════════
//  CITY VIEW — street map of one city, one pin per circle
//  Shown when the list is narrowed to a single city. Zoom-out is capped so the map never
//  shows country borders. Leaflet + OpenStreetMap tiles are loaded only when first needed.
// ═══════════════════════════════════════════════════════════════

let cityView     = null;   // { map, layer, markers: Map(hubId -> marker) }
let cityEls      = null;
let cityToken    = 0;
let leafletPromise = null;

// Free "open in Google Maps" link: no API key, Google resolves the address itself.
function googleMapsUrl(hub) {
    const q = [hub.address || hub.area, hub.city, hub.pincode].filter(Boolean).join(', ') ||
              (hub.lat && hub.lng ? `${hub.lat},${hub.lng}` : hub.city);
    return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q);
}

function loadLeaflet() {
    if (window.L) return Promise.resolve();
    if (leafletPromise) return leafletPromise;
    leafletPromise = new Promise((resolve, reject) => {
        const css = document.createElement('link');
        css.rel = 'stylesheet';
        css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
        document.head.appendChild(css);
        const js = document.createElement('script');
        js.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
        js.onload = resolve;
        js.onerror = () => { leafletPromise = null; reject(new Error('Leaflet failed to load')); };
        document.head.appendChild(js);
    });
    return leafletPromise;
}

function ensureCityEls() {
    if (cityEls) return cityEls;
    const col = document.querySelector('.pb-map-col');
    const box = document.createElement('div');
    box.className = 'hub-city-map';
    const bar = document.createElement('div');
    bar.className = 'city-map-bar';
    bar.innerHTML = '<button type="button" class="city-map-back">&larr; All India</button><span class="city-map-title"></span>';
    bar.querySelector('button').addEventListener('click', resetMapView);
    col.append(box, bar);
    cityEls = { col, box, title: bar.querySelector('.city-map-title') };
    return cityEls;
}

function cityPinIcon(selected) {
    return L.divIcon({
        className: '',
        html: `<div class="city-pin${selected ? ' selected' : ''}"></div>`,
        iconSize: [22, 22], iconAnchor: [11, 11], popupAnchor: [0, -12],
    });
}

function buildHubPopupHTML(hub) {
    const { isFull, spotsLabel } = getHubSpotsInfo(hub);
    return `
        <div class="hub-popup">
            <div class="hp-header">${circleName(hub)}
                ${isFull ? '<span class="hp-pending-badge" style="background:#ef4444">Full</span>' : ''}
            </div>
            <div class="hp-body">
                <div class="hp-row"><span>${formatHubAddress(hub)}</span></div>
                <div class="hp-row"><span>${escHtml(hub.venueType)} &middot; ${escHtml(spotsLabel)}</span></div>
                <div class="hp-row"><a href="${googleMapsUrl(hub)}" target="_blank" rel="noopener">Open in Google Maps &#8599;</a></div>
            </div>
            ${isFull
                ? '<div class="hp-pending-note" style="color:#ef4444">This Circle is fully booked.</div>'
                : `<button class="hp-btn" onclick="selectHubById('${escHtml(hub.id)}')">Join This Circle &rarr;</button>`
            }
        </div>`;
}

async function showCityMap(hubs) {
    const token = ++cityToken;
    const els = ensureCityEls();
    els.col.classList.add('city-mode');
    const perCity = {};
    hubs.forEach(h => { perCity[h.city] = (perCity[h.city] || 0) + 1; });
    const topCity = Object.keys(perCity).sort((a, b) => perCity[b] - perCity[a])[0];
    els.title.textContent = `${topCity}${Object.keys(perCity).length > 1 ? ' & nearby' : ''} · ${hubs.length} circle${hubs.length !== 1 ? 's' : ''}`;
    try { await loadLeaflet(); }
    catch (err) {
        showToast('The street map could not load. The list below still works.', 'warning');
        hideCityMap();
        return;
    }
    if (token !== cityToken) return;   // a newer filter change superseded this one

    if (!cityView) {
        const map = L.map(els.box, { minZoom: 10, maxZoom: 18, zoomControl: false });
        L.control.zoom({ position: 'topright' }).addTo(map);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
            maxZoom: 18,
        }).addTo(map);
        cityView = { map, layer: L.layerGroup().addTo(map), markers: new Map() };
    }
    cityView.map.invalidateSize();
    cityView.layer.clearLayers();
    cityView.markers.clear();

    const bounds = [], placed = new Map();
    hubs.forEach(hub => {
        const c = getHubCoords(hub);
        if (!c) return;
        // Nudge circles that share an exact coordinate so each stays clickable (max ~300 m).
        const key = `${c[0].toFixed(4)},${c[1].toFixed(4)}`;
        const n = placed.get(key) || 0;
        placed.set(key, n + 1);
        const r = n === 0 ? 0 : Math.min(0.0008 + n * 0.0006, 0.003);
        const lat = c[0] + Math.sin(n * Math.PI / 3) * r, lng = c[1] + Math.cos(n * Math.PI / 3) * r;

        const marker = L.marker([lat, lng], { icon: cityPinIcon(hub.id === selectedHubId) });
        marker.bindPopup(buildHubPopupHTML(hub), { maxWidth: 280, minWidth: 240 });
        marker.on('click', () => highlightHubCard(hub.id));
        marker._hubId = hub.id;
        cityView.layer.addLayer(marker);
        cityView.markers.set(hub.id, marker);
        bounds.push([lat, lng]);
    });
    if (bounds.length) cityView.map.fitBounds(bounds, { padding: [40, 40], maxZoom: 15 });
}

function hideCityMap() {
    cityToken++;
    if (cityView) { cityView.map.remove(); cityView = null; }   // fresh map next time, no stale state
    if (cityEls) cityEls.col.classList.remove('city-mode');
}

function focusCityHub(hubId) {
    const m = cityView && cityView.markers.get(hubId);
    if (!m) return;
    cityView.map.setView(m.getLatLng(), Math.max(cityView.map.getZoom(), 15));
    m.openPopup();
}

// Street map when the list is narrowed to one city; the India map otherwise.
function syncMapView() {
    const q = (document.getElementById('hubCitySearch')?.value || '').trim();
    const cityFilter = document.getElementById('hubCityFilter')?.value || '';
    const cities = new Set(filteredHubs.map(h => (h.city || '').trim().toLowerCase()));
    if ((q || cityFilter || focusCities) && filteredHubs.length && (cities.size === 1 || focusCities)) {
        showCityMap(filteredHubs);
        return;
    }
    hideCityMap();
    if ((q || cityFilter) && filteredHubs.length) flyToCoords(getHubCoords(filteredHubs[0]), 12);
}

// Fetch hubs from the backend API (replaces localStorage-based getRegistrations())
// TEMPORARY DEMO (remove after review): ?demo=mumbai adds 38 fake Mumbai circles in this browser only.
function demoMumbaiHubs() {
    const spots = [['Andheri West',19.1363,72.8277],['Andheri East',19.1136,72.8697],['Bandra West',19.0596,72.8295],['Bandra Kurla Complex',19.0669,72.8685],
        ['Borivali',19.2307,72.8567],['Kandivali',19.2037,72.8526],['Malad',19.1874,72.8484],['Goregaon',19.1663,72.8526],['Jogeshwari',19.1360,72.8490],
        ['Powai',19.1176,72.9060],['Vikhroli',19.1100,72.9270],['Bhandup',19.1430,72.9370],['Mulund',19.1726,72.9566],['Ghatkopar',19.0860,72.9081],
        ['Kurla',19.0726,72.8845],['Chembur',19.0522,72.9005],['Sion',19.0390,72.8619],['Matunga',19.0270,72.8570],['Dadar',19.0178,72.8478],
        ['Mahim',19.0414,72.8400],['Worli',19.0176,72.8180],['Lower Parel',18.9930,72.8300],['Byculla',18.9760,72.8330],['Mumbai Central',18.9690,72.8205],
        ['Marine Lines',18.9440,72.8230],['Churchgate',18.9322,72.8264],['Fort',18.9340,72.8370],['Colaba',18.9067,72.8147],['Juhu',19.1075,72.8263],
        ['Vile Parle',19.1000,72.8440],['Santacruz',19.0810,72.8410],['Versova',19.1310,72.8130],['Dahisar',19.2500,72.8590],['Thane West',19.2183,72.9781],
        ['Vashi',19.0771,72.9986],['Nerul',19.0330,73.0190],['Airoli',19.1590,72.9990],['Belapur',19.0237,73.0390]];
    return spots.map(([area, lat, lng], i) => ({
        id: 'demo-' + i, status: 'Approved', city: 'Mumbai', area, address: area, pincode: '400' + String(i + 1).padStart(3, '0'),
        fullName: 'Demo Circle ' + (i + 1), displayName: 'Demo Circle ' + (i + 1), lat, lng,
        capacity: '10 People', venueType: i % 3 ? 'Office' : 'Co-working space', membership: 'NFP ProMember', participantCount: i % 11, hostedBefore: 'No',
    }));
}

// TEMPORARY DEMO: ?demo=all, circles in ~40 cities across India (close pairs included).
function demoAllHubs() {
    const cities = [['Delhi',28.61,77.21,22],['Gurugram',28.46,77.03,9],['Noida',28.57,77.32,7],['Ghaziabad',28.67,77.45,3],['Chandigarh',30.73,76.78,6],
        ['Ludhiana',30.90,75.86,3],['Amritsar',31.63,74.87,2],['Dehradun',30.32,78.03,2],['Jaipur',26.91,75.79,8],['Udaipur',24.58,73.68,2],
        ['Lucknow',26.85,80.95,5],['Kanpur',26.45,80.33,2],['Varanasi',25.32,82.97,2],['Patna',25.59,85.14,4],['Ranchi',23.34,85.31,2],
        ['Kolkata',22.57,88.36,12],['Guwahati',26.14,91.74,3],['Bhubaneswar',20.30,85.82,4],['Raipur',21.25,81.63,2],['Bhopal',23.26,77.41,4],
        ['Indore',22.72,75.86,8],['Nagpur',21.15,79.09,5],['Ahmedabad',23.02,72.57,10],['Surat',21.17,72.83,6],['Vadodara',22.31,73.18,4],
        ['Thane',19.22,72.98,6],['Navi Mumbai',19.03,73.03,7],['Pune',18.52,73.86,15],['Nashik',20.00,73.79,3],['Hyderabad',17.39,78.49,14],
        ['Visakhapatnam',17.69,83.22,4],['Vijayawada',16.51,80.65,3],['Bengaluru',12.97,77.59,20],['Mysuru',12.30,76.64,2],['Chennai',13.08,80.27,13],
        ['Coimbatore',11.02,76.96,4],['Madurai',9.93,78.12,2],['Kochi',9.93,76.27,6],['Thiruvananthapuram',8.52,76.94,3],['Panaji',15.50,73.83,3],['Mangaluru',12.91,74.86,2]];
    const out = demoMumbaiHubs();
    cities.forEach(([city, lat, lng, n]) => {
        for (let i = 0; i < n; i++) out.push({
            id: `demo-${city}-${i}`, status: 'Approved', city, area: city + ' ' + (i + 1), address: city + ' ' + (i + 1), pincode: '',
            fullName: `Demo Circle ${i + 1}`, displayName: `Demo Circle ${i + 1}`,
            lat: lat + ((i * 37) % 11 - 5) / 400, lng: lng + ((i * 53) % 11 - 5) / 400,
            capacity: '10 People', venueType: 'Office', membership: 'NFP ProMember', participantCount: i % 7, hostedBefore: 'No' });
    });
    return out;
}

async function fetchHubs() {
    const demo = new URLSearchParams(location.search).get('demo');
    if (demo === 'all') return demoAllHubs();
    if (demo === 'mumbai') return demoMumbaiHubs();
    try {
        const res = await fetch(`${API_BASE}/api/hubs?status=Approved`);
        if (!res.ok) throw new Error(`Request failed with status ${res.status}`);
        const data = await res.json();
        return Array.isArray(data) ? data : [];
    } catch (err) {
        console.warn('Could not load Circles from the server:', err);
        showToast('Could not load Circles. Please check your connection and try again.', 'error');
        return [];
    }
}

async function refreshMapMarkers() {
    // Only Approved circles are ever shown to participants — Pending and Rejected
    // hubs stay invisible until an admin approves them (server already filters by
    // status param, but we defensively filter again in case that ever changes).
    const hubs = await fetchHubs();
    allApprovedHubs = hubs.filter(r => r.status === 'Approved');
    filteredHubs    = [...allApprovedHubs];
    populateHubCityFilter(allApprovedHubs);

    const badge = document.getElementById('mapCountBadge');
    if (badge) badge.textContent = `${allApprovedHubs.length} circle${allApprovedHubs.length !== 1 ? 's' : ''}`;

    renderCityPins();
    renderHubCards(filteredHubs);
}

function getHubSpotsInfo(hub) {
    const limit = parseInt(hub.capacity, 10);
    if (isNaN(limit) || limit <= 0) return { isFull: false, spotsLabel: hub.capacity };
    const taken = hub.participantCount || 0;
    const left = limit - taken;
    if (left <= 0) return { isFull: true, spotsLabel: 'Full' };
    return { isFull: false, spotsLabel: `${left} spot${left === 1 ? '' : 's'} left` };
}

function populateHubCityFilter(hubs) {
    const el = document.getElementById('hubCityFilter');
    if (!el) return;
    const current = el.value;
    const cities = [...new Set(hubs.map(h => h.city).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    el.innerHTML = '<option value="">All Cities</option>' +
        cities.map(c => `<option value="${escHtml(c)}">${escHtml(c)}</option>`).join('');
    if (cities.includes(current)) el.value = current;
}

function filterHubs(keepFocus) {
    if (keepFocus !== true) focusCities = null;
    const q = (document.getElementById('hubCitySearch')?.value || '').toLowerCase().trim();
    const cityFilter = document.getElementById('hubCityFilter')?.value || '';
    const availabilityFilter = document.getElementById('hubAvailabilityFilter')?.value || '';

    filteredHubs = allApprovedHubs.filter(h => {
        if (q && !(
            h.city.toLowerCase().includes(q) ||
            h.area.toLowerCase().includes(q) ||
            h.fullName.toLowerCase().includes(q)
        )) return false;
        if (cityFilter && h.city !== cityFilter) return false;
        if (focusCities && !focusCities.includes(h.city)) return false;
        if (availabilityFilter) {
            const { isFull } = getHubSpotsInfo(h);
            if (availabilityFilter === 'open' && isFull) return false;
            if (availabilityFilter === 'full' && !isFull) return false;
        }
        return true;
    });

    // Every pin stays fully bright whatever the filter: only the card list narrows. (Faded
    // pins read as broken, and the map flies to the matching city anyway.)
    const badge = document.getElementById('mapCountBadge');
    if (badge) badge.textContent = `${filteredHubs.length} circle${filteredHubs.length !== 1 ? 's' : ''}`;
    renderHubCards(filteredHubs);
    refreshHubMarkerIcons();

    syncMapView();
}

function sortAndRenderHubs() {
    const sortBy = document.getElementById('hubSortBy')?.value || 'city';
    const sorted = [...filteredHubs].sort((a, b) => {
        if (sortBy === 'name')     return a.fullName.localeCompare(b.fullName);
        if (sortBy === 'capacity') return capacityOrder(a.capacity) - capacityOrder(b.capacity);
        return a.city.localeCompare(b.city);
    });
    renderHubCards(sorted);
}

function capacityOrder(cap) {
    // New capacities are definitive numbers like "5 People" .. "15 People",
    // so sort by the leading integer. Falls back for any legacy range labels.
    const n = parseInt(cap, 10);
    if (Number.isFinite(n)) return n;
    const legacy = { 'Up to 6 People': 6, '6-10 People': 10, '10-20 People': 20, 'More than 20 People': 21 };
    return legacy[cap] || 99;
}

// renderHubCards optionally shows a distance badge per hub when hub.distanceKm is present.
function renderHubCards(hubs) {
    const el       = document.getElementById('hubCardsList');
    const countPill = document.getElementById('hubCountPill');
    if (!el) return;
    if (countPill) countPill.textContent = hubs.length;
    if (!hubs.length) {
        const hasActiveFilter = document.getElementById('hubCitySearch')?.value ||
            document.getElementById('hubCityFilter')?.value ||
            document.getElementById('hubAvailabilityFilter')?.value;
        el.innerHTML = `<div class="no-hubs-msg"><p>No approved Circles found${hasActiveFilter ? ' for this filter' : ' yet'}. Check back soon!</p></div>`;
        return;
    }
    el.innerHTML = hubs.map(hub => {
        const isPending  = hub.status === 'Pending';
        const isSelected = hub.id === selectedHubId;
        const hasDistance = typeof hub.distanceKm === 'number';
        const { isFull, spotsLabel } = getHubSpotsInfo(hub);
        const badgeText = isPending ? 'Opening Soon' : isFull ? 'Full' : 'Open';
        const badgeStyle = isFull && !isPending ? ' style="background:#ef4444;color:#fff"' : '';
        return `
        <div class="hub-card-item${isSelected ? ' selected' : ''}${isPending ? ' pending-hub' : ''}"
             id="hubcard-${escHtml(hub.id)}"
             onclick="${isPending || isFull ? '' : `highlightHubOnMap('${escHtml(hub.id)}')`}">
            <div class="hci-top">
                <div>
                    <div class="hci-name">${circleName(hub)}</div>
                    <div class="hci-city">${formatHubAddress(hub)}</div>
                </div>
                <span class="hci-badge${isPending ? ' hci-badge-pending' : ''}"${badgeStyle}>
                    ${escHtml(badgeText)}
                </span>
            </div>
            <div class="hci-details">
                <span class="hci-tag">${escHtml(hub.venueType)}</span>
                <span class="hci-tag">${escHtml(spotsLabel)}</span>
                <span class="hci-tag">${escHtml(hub.membership)}</span>
                ${hasDistance ? `<span class="hci-tag hci-distance-tag">${hub.distanceKm.toFixed(1)} km away</span>` : ''}
            </div>
            <a class="hci-maplink" href="${googleMapsUrl(hub)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">Open in Google Maps &#8599;</a>
            ${isPending
                ? '<div class="hci-pending-note">Awaiting NFP approval — check back soon</div>'
                : isFull
                    ? '<div class="hci-pending-note" style="color:#ef4444">This Circle is fully booked.</div>'
                    : `<button class="hci-btn" onclick="event.stopPropagation(); selectHubById('${escHtml(hub.id)}')">
                        Join This Circle &rarr;
                       </button>`
            }
        </div>`;
    }).join('');
}

// Pan map to hub and highlight card — does NOT open the form
function highlightHubOnMap(hubId) {
    const hub = allApprovedHubs.find(h => h.id === hubId);
    if (!hub || hub.status === 'Pending') return;
    selectedHubId = hubId;
    refreshHubMarkerIcons();
    renderHubCards(filteredHubs);
    const coords = getHubCoords(hub);
    flyToCoords(coords, 14, hub.id);
}

// Called from map marker click — highlight card and pan, no form
function highlightHubCard(hubId) {
    highlightHubOnMap(hubId);
    const card = document.getElementById(`hubcard-${hubId}`);
    if (card) card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

// Called only from "Join This Circle" button — shows the form
function selectHubById(hubId) {
    const hub = allApprovedHubs.find(h => h.id === hubId);
    if (!hub) return;
    if (hub.status === 'Pending') return;
    selectedHubId = hubId;
    refreshHubMarkerIcons();
    // Show registration form panel
    const regPanel = document.getElementById('regFormPanel');
    const hubCard  = document.getElementById('selectedHubCard');

    if (regPanel) regPanel.classList.remove('hidden');

    if (hubCard) {
        hubCard.innerHTML = `
            <div class="shc-label">You're registering at</div>
            <div class="shc-name">${circleName(hub)}</div>
            <div class="shc-detail">${formatHubAddress(hub)} &mdash; ${escHtml(hub.venueType)}</div>
            <div class="shc-tags">
                <span class="shc-tag">${escHtml(hub.capacity)}</span>
                <span class="shc-tag">${escHtml(hub.membership)}</span>
                ${hub.hostedBefore === 'Yes' ? '<span class="shc-tag">Experienced Host</span>' : ''}
            </div>
            <button class="shc-change" onclick="deselectHub()">↩ Change Circle</button>
        `;
    }

    // Scroll to form
    setTimeout(() => regPanel?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);

    // Pan map to hub
    const coords = getHubCoords(hub);
    flyToCoords(coords, 14, hub.id);
}

function deselectHub() {
    selectedHubId = null;
    document.getElementById('regFormPanel')?.classList.add('hidden');
    refreshHubMarkerIcons();
    renderHubCards(filteredHubs);
}

function resetMapView() {
    focusCities = null;
    fitIndiaView();
    const searchEl = document.getElementById('hubCitySearch');
    if (searchEl) searchEl.value = '';
    const cityFilterEl = document.getElementById('hubCityFilter');
    if (cityFilterEl) cityFilterEl.value = '';
    const availabilityEl = document.getElementById('hubAvailabilityFilter');
    if (availabilityEl) availabilityEl.value = '';
    const sortEl = document.getElementById('hubSortBy');
    if (sortEl) sortEl.value = 'city';
    filteredHubs = [...allApprovedHubs];
    renderHubCards(filteredHubs);
    const badge = document.getElementById('mapCountBadge');
    if (badge) badge.textContent = `${allApprovedHubs.length} circle${allApprovedHubs.length !== 1 ? 's' : ''}`;
    syncMapView();
    refreshHubMarkerIcons();
}

// Approximate distance between two lat/lng points, in kilometers (Haversine formula).
function haversineKm(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) ** 2 +
        Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
        Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function findNearMe() {
    if (!navigator.geolocation) {
        showToast('Geolocation is not supported by your browser.', 'warning');
        return;
    }
    showToast('Detecting your location...', 'info');
    navigator.geolocation.getCurrentPosition(
        pos => {
            const { latitude, longitude } = pos.coords;
            flyToCoords([latitude, longitude], 12);

            // Compute distance to every hub and refresh the list, nearest first —
            // mirrors the live-update behaviour of the city/area search box.
            const withDistance = allApprovedHubs
                .map(hub => {
                    const coords = getHubCoords(hub);
                    if (!coords) return null;
                    return { ...hub, distanceKm: haversineKm(latitude, longitude, coords[0], coords[1]) };
                })
                .filter(Boolean)
                .sort((a, b) => a.distanceKm - b.distanceKm);

            if (withDistance.length === 0) {
                showToast('No Circles near you yet. Check back soon!', 'info');
                return;
            }

            // Clear the city/area text search so it doesn't conflict visually.
            const citySearchEl = document.getElementById('hubCitySearch');
            if (citySearchEl) citySearchEl.value = '';

            filteredHubs = withDistance;
            renderHubCards(filteredHubs);
            const badge = document.getElementById('mapCountBadge');
            if (badge) badge.textContent = `${filteredHubs.length} circle${filteredHubs.length !== 1 ? 's' : ''}`;

            const closest = withDistance[0];
            showToast(`Nearest Circle found in ${closest.city}!`, 'success');
        },
        () => showToast('Could not get your location. Please allow location access.', 'error')
    );
}

// ═══════════════════════════════════════════════════════════════
//  PARTICIPANT REGISTRATION
// ═══════════════════════════════════════════════════════════════

function setPartErr(fieldId, msg) {
    const errEl   = document.getElementById(fieldId + 'Err');
    const inputEl = document.getElementById(fieldId);
    if (errEl)   errEl.textContent = msg;
    if (inputEl) inputEl.classList.toggle('error', !!msg);
}

// Check a single field for duplicate registrations. Called on blur so the user
// sees "Email ID already registered!" immediately below the field — no toast popup.
async function checkParticipantDuplicate(field) {
    const email  = document.getElementById('pEmail')?.value.trim()  || '';
    const mobile = document.getElementById('pMobile')?.value.trim() || '';
    if (field === 'email'  && (!email  || !isValidEmail(email)))  return;
    if (field === 'mobile' && !/^\d{10}$/.test(mobile))           return;
    try {
        const params = new URLSearchParams();
        if (field === 'email')  params.set('email',  email);
        if (field === 'mobile') params.set('mobile', mobile);
        const res = await fetch(`${API_BASE}/api/participants/check?${params}`);
        if (!res.ok) return;
        const data = await res.json();
        if (field === 'email'  && data.emailExists)  setPartErr('pEmail',  'Email ID already registered!');
        if (field === 'mobile' && data.mobileExists) setPartErr('pMobile', 'Mobile number already registered!');
    } catch (e) { /* network error — silently ignore, server will catch on submit */ }
}

function validateParticipantForm() {
    let valid = true;
    const name       = document.getElementById('pName')?.value.trim() || '';
    const email      = document.getElementById('pEmail')?.value.trim() || '';
    const mobile     = document.getElementById('pMobile')?.value.trim() || '';
    const membership = document.getElementById('pMembership')?.value || '';

    ['pNameErr','pEmailErr','pMobileErr','pMembershipErr'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.textContent = '';
        const inputId = id.replace('Err','');
        document.getElementById(inputId)?.classList.remove('error');
    });

    if (!name || name.length < 2) {
        document.getElementById('pNameErr').textContent = 'Full name is required.';
        document.getElementById('pName')?.classList.add('error');
        valid = false;
    }
    if (!email || !isValidEmail(email)) {
        document.getElementById('pEmailErr').textContent = 'Please enter a valid email.';
        document.getElementById('pEmail')?.classList.add('error');
        valid = false;
    }
    if (!mobile || !/^\d{10}$/.test(mobile)) {
        document.getElementById('pMobileErr').textContent = 'Mobile must be exactly 10 digits.';
        document.getElementById('pMobile')?.classList.add('error');
        valid = false;
    }
    if (!membership) {
        document.getElementById('pMembershipErr').textContent = 'Please select your membership type.';
        document.getElementById('pMembership')?.classList.add('error');
        valid = false;
    }
    if (!selectedHubId) {
        showToast('Please select a Circle from the map or list first.', 'warning');
        valid = false;
    }
    return valid;
}

// Guard against double submission: ignore extra clicks while a request is in flight.
let participantSubmitting = false;

async function submitParticipant() {
    if (participantSubmitting) return;
    if (!validateParticipantForm()) return;

    const hub = allApprovedHubs.find(h => h.id === selectedHubId);
    if (!hub) { showToast('Selected Circle not found. Please choose again.', 'error'); return; }

    participantSubmitting = true;
    const submitBtn = document.getElementById('participantSubmitBtn');
    const originalLabel = submitBtn ? submitBtn.innerHTML : '';
    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = 'Registering…';
    }

    const note = document.getElementById('pNote')?.value.trim() || '';
    const payload = {
        fullName:   document.getElementById('pName').value.trim(),
        email:      document.getElementById('pEmail').value.trim(),
        mobile:     document.getElementById('pMobile').value.trim(),
        membership: document.getElementById('pMembership').value,
        note:       note,
        hubId:      hub.id,
    };

    let participant;
    try {
        const res = await fetch(`${API_BASE}/api/participants`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
        const body = await res.json().catch(() => ({}));
        if (res.status === 409) {
            // Duplicate email/mobile — show inline below the relevant field(s).
            try {
                const email  = document.getElementById('pEmail').value.trim();
                const mobile = document.getElementById('pMobile').value.trim();
                const ck = await fetch(`${API_BASE}/api/participants/check?email=${encodeURIComponent(email)}&mobile=${encodeURIComponent(mobile)}`);
                if (ck.ok) {
                    const d = await ck.json();
                    if (d.emailExists)  setPartErr('pEmail',  'Email ID already registered!');
                    if (d.mobileExists) setPartErr('pMobile', 'Mobile number already registered!');
                } else {
                    setPartErr('pEmail', 'Email or mobile already registered!');
                }
            } catch (e) {
                setPartErr('pEmail', 'Email or mobile already registered!');
            }
            return;
        }
        if (!res.ok) {
            showToast(body.error || 'Could not complete your registration. Please try again.', 'error');
            return;
        }
        participant = body;
    } catch (err) {
        console.warn('Participant registration failed:', err);
        showToast('Could not reach the server. Please check your connection and try again.', 'error');
        return;
    } finally {
        // Restore the label and re-apply the declaration gate (don't blindly enable).
        participantSubmitting = false;
        if (submitBtn) submitBtn.innerHTML = originalLabel;
        updateParticipantSubmitGate();
    }

    showParticipantSuccess(participant);
    resetParticipantForm();
}

// Whether the admin currently has Circle registrations open.
let participantFormOpen = true;

async function loadParticipantFormState() {
    try {
        const res = await fetch(`${API_BASE}/api/settings`);
        if (res.ok) { const s = await res.json(); participantFormOpen = s.participantFormOpen !== false; }
    } catch (e) { /* assume open if settings can't be read */ }
    const closedScreen = document.getElementById('participantClosedScreen');
    const openUI = document.getElementById('participantOpenUI');
    if (closedScreen) closedScreen.style.display = participantFormOpen ? 'none' : 'flex';
    if (openUI) openUI.style.display = participantFormOpen ? '' : 'none';
    updateParticipantSubmitGate();
}

// Enable Confirm only when registrations are open AND both declaration checkboxes are ticked.
function updateParticipantSubmitGate() {
    const btn = document.getElementById('participantSubmitBtn');
    if (!btn) return;
    const ok = participantFormOpen
        && document.getElementById('pDecl1')?.checked
        && document.getElementById('pDecl2')?.checked;
    btn.disabled = !ok;
}

function showParticipantSuccess(p) {
    const el = document.getElementById('pSuccessDetails');
    if (el) {
        el.innerHTML = `
            <div class="sd-row"><span class="sd-label">Participant ID</span><span class="sd-value sd-reg-id">${escHtml(p.id)}</span></div>
            <div class="sd-row"><span class="sd-label">Your Name</span><span class="sd-value">${escHtml(p.fullName)}</span></div>
            <div class="sd-row"><span class="sd-label">Circle Host</span><span class="sd-value">${escHtml(p.hubLeader)}</span></div>
            <div class="sd-row"><span class="sd-label">Circle Location</span><span class="sd-value">${escHtml(p.hubArea)}, ${escHtml(p.hubCity)}</span></div>
            <div class="sd-row"><span class="sd-label">Venue Type</span><span class="sd-value">${escHtml(p.hubVenue)}</span></div>
            <div class="sd-row"><span class="sd-label">Registered On</span><span class="sd-value">${formatDate(p.registeredAt || Date.now())}</span></div>
            <div class="sd-row"><span class="sd-label">Status</span><span class="sd-value"><span class="badge badge-approved">Confirmed</span></span></div>
        `;
    }
    document.getElementById('participantSuccessOverlay').classList.add('visible');
    showToast('You are successfully registered at this Circle!', 'success');
}

function closeParticipantSuccessModal() {
    document.getElementById('participantSuccessOverlay').classList.remove('visible');
}

function resetParticipantForm() {
    ['pName','pEmail','pMobile','pNote'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });
    const pm = document.getElementById('pMembership');
    if (pm) pm.value = '';
    // Reset declaration checkboxes and re-lock the submit button.
    ['pDecl1','pDecl2'].forEach(id => { const el = document.getElementById(id); if (el) el.checked = false; });
    updateParticipantSubmitGate();
    selectedHubId = null;
    document.getElementById('regFormPanel')?.classList.add('hidden');
    refreshHubMarkerIcons();
    renderHubCards(filteredHubs);
}

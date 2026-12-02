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
//  MAP — GOOGLE MAPS
// ═══════════════════════════════════════════════════════════════

// Browser key for the Maps JavaScript API. Browser keys are public by design: lock it
// down in Google Cloud Console (Application restriction = HTTP referrers for the
// circles.networkfp.com domain, API restriction = Maps JavaScript API only).
const GOOGLE_MAPS_API_KEY = 'AIzaSyB8BMwGPsoW1U860PRO0VnsHsc6aaiwh-o';
// Advanced Markers need a Map ID. Create one in Cloud Console > Map Management and
// paste it here; 'DEMO_MAP_ID' works for testing but has no custom styling.
const GOOGLE_MAP_ID = 'DEMO_MAP_ID';

let gMap            = null;
let infoWindow      = null;
let hubMarkers      = [];
let selectedHubId   = null;
let allApprovedHubs = [];
let filteredHubs    = [];
let AdvancedMarker  = null;
let gmapsPromise    = null;

const INDIA_BOUNDS = { south: 8, west: 68, north: 37, east: 97.5 };

function loadGoogleMaps() {
    if (window.google && google.maps && google.maps.importLibrary) return Promise.resolve();
    if (gmapsPromise) return gmapsPromise;
    gmapsPromise = new Promise((resolve, reject) => {
        if (!GOOGLE_MAPS_API_KEY) { reject(new Error('GOOGLE_MAPS_API_KEY is not set')); return; }
        window.__gmapsReady = resolve;
        const s = document.createElement('script');
        s.src = 'https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(GOOGLE_MAPS_API_KEY) +
                '&v=weekly&loading=async&callback=__gmapsReady';
        s.async = true;
        s.onerror = () => reject(new Error('Google Maps failed to load'));
        document.head.appendChild(s);
    });
    return gmapsPromise;
}

function fitIndiaView() {
    if (gMap) gMap.fitBounds(INDIA_BOUNDS, 16);
}

// Pan to a [lat, lng] pair and zoom, the Google equivalent of Leaflet's flyTo.
function flyToCoords(coords, zoom) {
    if (!gMap || !coords) return;
    gMap.panTo({ lat: coords[0], lng: coords[1] });
    gMap.setZoom(zoom);
}

async function initMap() {
    if (gMap) { refreshMapMarkers(); return; }

    const mapEl = document.getElementById('hubMap');
    try {
        await loadGoogleMaps();
        const { Map, InfoWindow } = await google.maps.importLibrary('maps');
        ({ AdvancedMarkerElement: AdvancedMarker } = await google.maps.importLibrary('marker'));

        gMap = new Map(mapEl, {
            mapId: GOOGLE_MAP_ID,
            center: { lat: 22.5, lng: 82.5 },
            zoom: 5,
            gestureHandling: 'greedy',   // scrolling over the map zooms it
            mapTypeControl: false,
            streetViewControl: false,
            fullscreenControl: false,
            clickableIcons: false,
        });
        infoWindow = new InfoWindow({ headerDisabled: true, minWidth: 260, maxWidth: 280 });
    } catch (err) {
        console.warn('Map unavailable:', err.message);
        if (mapEl) mapEl.innerHTML = '<div style="padding:24px;text-align:center;color:var(--muted)">The map is unavailable right now. You can still find a Circle in the list.</div>';
        // Still load the Circle cards so the list works without the map.
        refreshMapMarkers();
        return;
    }

    fitIndiaView();
    gMap.addListener('zoom_changed', refreshHubMarkerIcons);
    gMap.addListener('click', () => infoWindow.close());
    refreshMapMarkers();

    // Re-frame once the container has fully settled (a late layout shift could
    // otherwise frame India against a stale size).
    setTimeout(fitIndiaView, 300);
}

// Zoomed out, a 38px pin covers kilometres of ground, so nearby circles sit on top of each
// other. Below PIN_FULL_ZOOM each circle is a small dot centred on its real coordinate;
// zooming in swaps the dots for the full pins (whose tip marks the exact spot). The
// selected circle is always a full pin so it stands out. The dot sits inside a 32px
// invisible hit area so it is still easy to tap.
const PIN_FULL_ZOOM = 13;
function hubDotSize(zoom) { return zoom <= 7 ? 12 : zoom <= 10 ? 14 : 16; }

function createHubPinContent(isSelected, isPending) {
    const cls = isSelected ? ' selected-pin' : (isPending ? ' pending-pin' : '');
    const zoom = gMap ? Math.round(gMap.getZoom()) : 5;
    const el = document.createElement('div');
    if (!isSelected && zoom < PIN_FULL_ZOOM) {
        const size = hubDotSize(zoom);
        el.innerHTML = `<div class="hub-dot-hit"><div class="hub-dot${cls}" style="width:${size}px;height:${size}px"></div></div>`;
    } else {
        el.innerHTML = `<div class="hub-pin${cls}"><span class="hub-pin-inner">&#127968;</span></div>`;
    }
    return el.firstElementChild;
}

// Re-style every marker for the current zoom and selection (dot or full pin, selected on top).
function refreshHubMarkerIcons() {
    hubMarkers.forEach(m => {
        const selected = m._hubId === selectedHubId;
        m.content = createHubPinContent(selected, m._isPending);
        m.zIndex = selected ? 1000 : 0;
    });
}

// Fetch hubs from the backend API (replaces localStorage-based getRegistrations())
async function fetchHubs() {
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
    hubMarkers.forEach(m => { m.map = null; });
    hubMarkers = [];

    // Only Approved circles are ever shown to participants — Pending and Rejected
    // hubs stay invisible until an admin approves them (server already filters by
    // status param, but we defensively filter again in case that ever changes).
    const hubs = await fetchHubs();
    allApprovedHubs = hubs.filter(r => r.status === 'Approved');
    filteredHubs    = [...allApprovedHubs];
    populateHubCityFilter(allApprovedHubs);

    const badge = document.getElementById('mapCountBadge');
    if (badge) badge.textContent = `${allApprovedHubs.length} circle${allApprovedHubs.length !== 1 ? 's' : ''}`;

    const placed = new Map();

    allApprovedHubs.forEach(hub => {
        const coords = getHubCoords(hub);
        if (!coords) return;
        // Bucket by the hub's actual (rounded) coordinate, not by city name —
        // jitter should only kick in for hubs that land on essentially the same
        // point (e.g. several addresses that all geocoded to the city centroid),
        // not for every hub that merely shares a city with others. The old
        // per-city counter grew unboundedly (0.04 + count*0.015 degrees, tens of
        // km for a city with many circles), which is how pins ended up on
        // highways outside the city or in the sea for coastal cities like Mumbai.
        const bucketKey = `${coords[0].toFixed(4)},${coords[1].toFixed(4)}`;
        const count = placed.get(bucketKey) || 0;
        placed.set(bucketKey, count + 1);
        const angle  = count * (Math.PI * 2 / 6);
        // Small, capped spiral (max ~330m) — enough to make overlapping pins
        // individually clickable without flying them away from their real area.
        const radius = count === 0 ? 0 : Math.min(0.0008 + count * 0.0006, 0.003);
        const lat    = coords[0] + Math.sin(angle) * radius;
        const lng    = coords[1] + Math.cos(angle) * radius;

        const isPending = hub.status === 'Pending';
        const marker = gMap ? new AdvancedMarker({
            map: gMap,
            position: { lat, lng },
            content: createHubPinContent(hub.id === selectedHubId, isPending),
            gmpClickable: true,
        }) : null;
        if (!marker) return;
        marker.addListener('click', () => {
            infoWindow.setContent(buildHubPopupHTML(hub));
            infoWindow.open({ map: gMap, anchor: marker });
            highlightHubCard(hub.id);
        });
        marker._hubId    = hub.id;
        marker._isPending = isPending;
        hubMarkers.push(marker);
    });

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

function buildHubPopupHTML(hub) {
    const isPending = hub.status === 'Pending';
    const { isFull, spotsLabel } = getHubSpotsInfo(hub);
    return `
        <div class="hub-popup">
            <div class="hp-header">${circleName(hub)}
                ${isPending ? '<span class="hp-pending-badge">Opening Soon</span>' : ''}
                ${!isPending && isFull ? '<span class="hp-pending-badge" style="background:#ef4444">Full</span>' : ''}
            </div>
            <div class="hp-body">
                <div class="hp-row"><span>${formatHubAddress(hub)}</span></div>
                <div class="hp-row"><span>${escHtml(hub.venueType)}</span></div>
                <div class="hp-row"><span>${escHtml(spotsLabel)}</span></div>
                <div class="hp-row"><span>${escHtml(hub.membership)}</span></div>
            </div>
            ${isPending
                ? '<div class="hp-pending-note">This Circle is awaiting NFP approval. Registration will open shortly.</div>'
                : isFull
                    ? '<div class="hp-pending-note" style="color:#ef4444">This Circle is fully booked.</div>'
                    : `<button class="hp-btn" onclick="selectHubById('${escHtml(hub.id)}')">Join This Circle &rarr;</button>`
            }
        </div>
    `;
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

function filterHubs() {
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

    // If narrowed down by city/search, zoom there
    if (filteredHubs.length > 0 && (q || cityFilter)) {
        const coords = getHubCoords(filteredHubs[0]);
        flyToCoords(coords, 12);
    }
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
    flyToCoords(coords, 14);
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
    flyToCoords(coords, 14);
}

function deselectHub() {
    selectedHubId = null;
    document.getElementById('regFormPanel')?.classList.add('hidden');
    refreshHubMarkerIcons();
    renderHubCards(filteredHubs);
}

function resetMapView() {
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
    if (gMap) refreshHubMarkerIcons();
    renderHubCards(filteredHubs);
}

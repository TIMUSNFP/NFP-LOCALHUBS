/* ══════════════════════════════════════════════════════
   NFP Circles — Hub Leader Site JavaScript
   Features: Multi-step host application form, API submission,
             Gallery carousel, Toasts, Hero map pins
══════════════════════════════════════════════════════ */

'use strict';

// ═══════════════════ API CONFIG ═══════════════════
// Empty string = same origin. On Vercel the pages and the API share one domain,
// so requests go to /api/... directly (no CORS). For local testing against the
// backend on another port, set this to e.g. 'http://localhost:4000'.
const API_BASE = '';

// ═══════════════════ HERO MAP — CITY PIN POSITIONS (LOCKED — do not edit) ═══
// x/y are % position on Images/MapChart_Map.png. Same image and coordinates
// as the participant site, for a matching map. These were computed via an
// affine fit from each city's real lat/lng to the map's own pixel geometry
// (anchored on Kanyakumari, the Kutch/Gujarat western tip, and the Arunachal
// Pradesh eastern tip), then manually reviewed and confirmed correct in
// participant/map-pin-tool.html. This array is final — do not hand-edit or
// re-eyeball individual pins. If the map image itself is ever replaced,
// recalibrate via map-pin-tool.html rather than nudging numbers directly.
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
let currentStep = 1;
let hubEmailDuplicate  = false;
let hubMobileDuplicate = false;

// ═══════════════════ INIT ═══════════════════
// ═══════════════════ NEXT CIRCLE DATES (admin "Edition Schedule") ═══════════════════
// The banner, hero pill and "next circle" copy follow the schedule the admin saved, so they
// roll forward by themselves after each Circle. The dates written in the HTML are only the
// fallback shown if /api/settings can't be reached.
async function applyScheduleCopy() {
    try {
        const res = await fetch(`${API_BASE}/api/settings`);
        if (!res.ok) return;
        const s = await res.json();
        const today = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
        let dates = Array.isArray(s.upcomingDates) ? s.upcomingDates.slice(0, 4) : [];
        if (!dates.length && s.activeEditionEventDate && s.activeEditionEventDate >= today) dates = [s.activeEditionEventDate];
        if (!dates.length) return;

        const MON  = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        const LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
        const part = iso => { const [y, m, d] = iso.split('-').map(Number); return { y, m: m - 1, d }; };
        const ord  = n => n + ((n % 100 >= 11 && n % 100 <= 13) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th'));
        const short = iso => { const p = part(iso); return `${p.d} ${MON[p.m]}`; };
        const sameYear = dates.every(d => part(d).y === part(dates[0]).y);
        const list = sameYear
            ? dates.map(short).join(' · ') + ' ' + part(dates[0]).y
            : dates.map(d => `${short(d)} ${part(d).y}`).join(' · ');
        const p0 = part(dates[0]);
        const setAll = (sel, fn) => document.querySelectorAll(sel).forEach(fn);

        setAll('.top-banner strong', el => { el.textContent = dates.length > 1 ? 'Next NFP Circles' : 'Next NFP Circle'; });
        setAll('.top-banner-dates', el => { el.textContent = list; });
        setAll('.launch-banner-text', el => { el.innerHTML = `<strong>Next NFP Circle</strong> — ${p0.d} ${MON[p0.m]} ${p0.y}`; });
        setAll('.lh-next-circle-title', el => { el.textContent = `The Next NFP Circle is on ${p0.d} ${LONG[p0.m]} ${p0.y}`; });
        setAll('.rcs-pill', el => { el.textContent = `${p0.d} ${MON[p0.m].toUpperCase()} ${p0.y}`; });
        setAll('.js-next-long', el => { el.textContent = `${ord(p0.d)} ${LONG[p0.m]} ${p0.y}`; });
    } catch (e) { /* keep the copy already in the page */ }
}

document.addEventListener('DOMContentLoaded', () => {
    applyScheduleCopy();
    handleNavbarScroll();
    bindMobileInputs();
    initGallery();
    initGrowthBar();
    renderHeroMapPins();
    loadHubFormState();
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

// "A Growing Network" card — was static placeholder copy (always the same
// ~35% bar and the same two milestones marked done, regardless of reality).
// Now driven by the real approved-hub count and the same /api/settings the
// rest of the page already reads, so it actually reflects where the program
// is at whenever someone loads the page.
const GROWTH_TARGET = 100;

async function initGrowthBar() {
    const bar = document.getElementById('lhGrowthBarFill');
    const pctEl = document.getElementById('lhGrowthPct');
    const milestonesEl = document.getElementById('lhGrowthMilestones');
    if (!bar) return;

    let approvedCount = 0;
    let settings = { hubFormOpen: true, participantFormOpen: false };
    try {
        const [hubsRes, settingsRes] = await Promise.all([
            fetch(`${API_BASE}/api/hubs?status=Approved&edition=all`),
            fetch(`${API_BASE}/api/settings`),
        ]);
        if (hubsRes.ok) approvedCount = (await hubsRes.json()).length;
        if (settingsRes.ok) settings = await settingsRes.json();
    } catch (e) { /* fall back to the zero/open defaults above */ }

    const pct = Math.min(approvedCount / GROWTH_TARGET, 1);
    setTimeout(() => { bar.style.setProperty('--pct', pct); }, 600);
    if (pctEl) pctEl.textContent = `${approvedCount} / ${GROWTH_TARGET}`;

    // Each milestone is "reached" once its real condition is true. The first
    // one NOT yet reached is the current, in-progress step; everything
    // before it is done; everything after is still upcoming.
    const reached = {
        launched: true,
        applicationsOpen: approvedCount > 0 || settings.hubFormOpen,
        hundredCircles: approvedCount >= GROWTH_TARGET,
        memberPortal: !!settings.participantFormOpen,
    };
    const order = ['launched', 'applicationsOpen', 'hundredCircles', 'memberPortal'];
    // First not-yet-reached step in sequence is "active"; everything strictly
    // before it is "done" — based on position, not each key's own reached
    // flag alone, so a later milestone that happens to be true too (e.g.
    // the member portal opening before 100 circles are hit) doesn't render
    // as "done" while an earlier, still-unreached one sits active above it.
    const activeIndex = order.findIndex((key) => !reached[key]);
    if (milestonesEl) {
        milestonesEl.querySelectorAll('.lh-milestone').forEach((el, i) => {
            const isDone = activeIndex === -1 ? true : i < activeIndex;
            el.classList.toggle('lh-milestone-done', isDone);
            el.classList.toggle('lh-milestone-active', i === activeIndex);
        });
    }
}

// handleNavbarScroll, toggleMenu, closeMenu, isValidEmail, formatDate, escHtml,
// showToast now live in shared/common.js (loaded before this file).

function bindMobileInputs() {
    // Only allow digits in mobile & pincode fields
    const mobileEl  = document.getElementById('mobile');
    const pincodeEl = document.getElementById('pincode');
    if (mobileEl) {
        mobileEl.addEventListener('input', e => {
            e.target.value = e.target.value.replace(/\D/g, '');
            hubMobileDuplicate = false;
            clearErr('mobileErr');
        });
        mobileEl.addEventListener('blur', () => checkHubDuplicate('mobile'));
    }
    if (pincodeEl) pincodeEl.addEventListener('input', e => {
        e.target.value = e.target.value.replace(/\D/g, '');
        clearErr('pincodeErr');
    });
    // Live clear on valid inputs + blur duplicate check on email
    ['fullName','area'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('input', () => clearErr(id + 'Err'));
    });
    const emailEl = document.getElementById('email');
    if (emailEl) {
        emailEl.addEventListener('input', () => { hubEmailDuplicate = false; clearErr('emailErr'); });
        emailEl.addEventListener('blur', () => checkHubDuplicate('email'));
    }
    ['city','membership','venueType','capacity'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('change', () => clearErr(id + 'Err'));
    });
}

// Check a single field for duplicate registrations. Called on blur so the user
// sees "Email ID already registered!" immediately below the field — no toast popup.
async function checkHubDuplicate(field) {
    const email  = document.getElementById('email')?.value.trim() || '';
    const mobile = document.getElementById('mobile')?.value.trim() || '';
    if (field === 'email'  && (!email  || !isValidEmail(email)))   return;
    if (field === 'mobile' && !/^\d{10}$/.test(mobile))            return;
    try {
        const params = new URLSearchParams();
        if (field === 'email')  params.set('email',  email);
        if (field === 'mobile') params.set('mobile', mobile);
        const res = await fetch(`${API_BASE}/api/hubs/check?${params}`);
        if (!res.ok) return;
        const data = await res.json();
        if (field === 'email'  && data.emailExists)  { hubEmailDuplicate  = true; setErr('emailErr',  'Email ID already registered!'); }
        if (field === 'mobile' && data.mobileExists) { hubMobileDuplicate = true; setErr('mobileErr', 'Mobile number already registered!'); }
    } catch (e) { /* network error — silently ignore, server will catch on submit */ }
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

// ═══════════════════ GALLERY CAROUSEL ═══════════════════
let galleryIndex = 0;
let galleryTotal = 0;
let galleryAutoplay = null;

function initGallery() {
    const track = document.getElementById('galleryTrack');
    const dotsEl = document.getElementById('galleryDots');
    if (!track || !dotsEl) return;

    galleryTotal = track.querySelectorAll('.lh-gallery-slide').length;
    if (galleryTotal === 0) return;

    dotsEl.innerHTML = '';
    for (let i = 0; i < galleryTotal; i++) {
        const dot = document.createElement('button');
        dot.className = 'lh-gallery-dot' + (i === 0 ? ' active' : '');
        dot.setAttribute('aria-label', 'Go to slide ' + (i + 1));
        dot.addEventListener('click', () => goToSlide(i));
        dotsEl.appendChild(dot);
    }

    goToSlide(0);
    startGalleryAutoplay();
}

function goToSlide(idx) {
    const track = document.getElementById('galleryTrack');
    if (!track) return;
    galleryIndex = (idx + galleryTotal) % galleryTotal;
    track.style.transform = 'translateX(-' + (galleryIndex * 100) + '%)';
    document.querySelectorAll('.lh-gallery-dot').forEach((d, i) => {
        d.classList.toggle('active', i === galleryIndex);
    });
}

function galleryNext() {
    goToSlide(galleryIndex + 1);
    resetGalleryAutoplay();
}

function galleryPrev() {
    goToSlide(galleryIndex - 1);
    resetGalleryAutoplay();
}

function startGalleryAutoplay() {
    galleryAutoplay = setInterval(() => galleryNext(), 4500);
}

function resetGalleryAutoplay() {
    clearInterval(galleryAutoplay);
    startGalleryAutoplay();
}

// ═══════════════════ FORM STEP NAVIGATION ═══════════════════
function goToStep(step) {
    currentStep = step;
    document.getElementById('step1').classList.toggle('hidden', step !== 1);
    document.getElementById('step2').classList.toggle('hidden', step !== 2);
    // Update sidebar checklist
    updateStepIndicator(step);
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function updateStepIndicator(step) {
    const check1 = document.getElementById('rsCheck1');
    const check2 = document.getElementById('rsCheck2');
    const check3 = document.getElementById('rsCheck3');
    const line1  = document.getElementById('rsLine1');
    const line2  = document.getElementById('rsLine2');
    if (!check1) return;
    // Reset all
    [check1, check2, check3].forEach(el => el.classList.remove('active', 'done'));
    [line1, line2].forEach(el => el.classList.remove('active'));
    if (step === 1) {
        check1.classList.add('active');
    } else if (step === 2) {
        check1.classList.add('done');
        check2.classList.add('active');
        line1.classList.add('active');
    }
}

// ═══════════════════ VALIDATION ═══════════════════
function setErr(id, msg) {
    const el = document.getElementById(id);
    if (el) el.textContent = msg;
    // Mark input as error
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

function validateStep1() {
    let valid = true;
    const name       = document.getElementById('fullName').value.trim();
    const email      = document.getElementById('email').value.trim();
    const mobile     = document.getElementById('mobile').value.trim();
    const membership = document.getElementById('membership').value;
    // Clear all errors first
    ['fullNameErr','emailErr','mobileErr','membershipErr'].forEach(clearErr);
    if (!name) { setErr('fullNameErr', 'Full name is required.'); valid = false; }
    else if (name.length < 2) { setErr('fullNameErr', 'Please enter a valid name.'); valid = false; }
    if (!email) { setErr('emailErr', 'Email address is required.'); valid = false; }
    else if (!isValidEmail(email)) { setErr('emailErr', 'Please enter a valid email address.'); valid = false; }
    if (!mobile) { setErr('mobileErr', 'Mobile number is required.'); valid = false; }
    else if (!/^\d{10}$/.test(mobile)) { setErr('mobileErr', 'Mobile number must be exactly 10 digits.'); valid = false; }
    if (!membership) { setErr('membershipErr', 'Please select your membership type.'); valid = false; }
    // Block step 2 if a duplicate was detected on blur (flags survive the clearErr loop above).
    if (hubEmailDuplicate)  { setErr('emailErr',  'Email ID already registered!');        valid = false; }
    if (hubMobileDuplicate) { setErr('mobileErr', 'Mobile number already registered!'); valid = false; }
    if (valid) goToStep(2);
    else shakeFirstError();
    return valid;
}

// Show/hide the "specify your venue" text field when "Other" is chosen.
function toggleVenueOther() {
    const sel   = document.getElementById('venueType');
    const other = document.getElementById('venueOther');
    if (!sel || !other) return;
    const show = sel.value === 'Other';
    other.style.display = show ? 'block' : 'none';
    if (!show) { other.value = ''; clearErr('venueOtherErr'); }
}

// Whether the admin currently has the Hub Leader application form open.
let hubFormOpen = true;

async function loadHubFormState() {
    try {
        const res = await fetch(`${API_BASE}/api/settings`);
        if (res.ok) {
            const s = await res.json();
            hubFormOpen = s.hubFormOpen !== false;
            if (s.activeEditionEventDate) {
                const label = `Only host on ${formatDate(s.activeEditionEventDate)}`;
                const labelEl = document.getElementById('freqOnceLabel');
                const inputEl = document.getElementById('freqOnce');
                if (labelEl) labelEl.textContent = label;
                if (inputEl) inputEl.value = label;
            }
        }
    } catch (e) { /* assume open if settings can't be read */ }
    const closedScreen = document.getElementById('hubClosedScreen');
    const openUI = document.getElementById('hubOpenUI');
    if (closedScreen) closedScreen.style.display = hubFormOpen ? 'none' : 'flex';
    if (openUI) openUI.style.display = hubFormOpen ? '' : 'none';
    updateHubSubmitGate();
}

// Enable Submit only when the form is open AND both declaration checkboxes are ticked.
function updateHubSubmitGate() {
    const btn = document.getElementById('hubSubmitBtn');
    if (!btn) return;
    const ok = hubFormOpen
        && document.getElementById('hubDecl1')?.checked
        && document.getElementById('hubDecl2')?.checked;
    btn.disabled = !ok;
}

function validateStep2() {
    let valid = true;
    const city      = document.getElementById('city').value.trim();
    const area      = document.getElementById('area').value.trim();
    const address   = document.getElementById('address').value.trim();
    const pincode   = document.getElementById('pincode').value.trim();
    const venueType = document.getElementById('venueType').value;
    const venueOther = document.getElementById('venueOther').value.trim();
    const capacity  = document.getElementById('capacity').value;
    ['cityErr','areaErr','addressErr','pincodeErr','venueTypeErr','venueOtherErr','capacityErr'].forEach(clearErr);
    if (!city) { setErr('cityErr', 'City is required.'); valid = false; }
    if (!area) { setErr('areaErr', 'Area / Locality is required.'); valid = false; }
    if (!address) { setErr('addressErr', 'Full address is required so participants can find you.'); valid = false; }
    if (!pincode) { setErr('pincodeErr', 'PIN Code is required.'); valid = false; }
    else if (!/^\d{6}$/.test(pincode)) { setErr('pincodeErr', 'PIN Code must be exactly 6 digits.'); valid = false; }
    if (!venueType) { setErr('venueTypeErr', 'Please select a venue type.'); valid = false; }
    else if (venueType === 'Other' && !venueOther) { setErr('venueOtherErr', 'Please specify your venue.'); valid = false; }
    if (!capacity) { setErr('capacityErr', 'Please select hosting capacity.'); valid = false; }
    if (valid) submitRegistration();
    else shakeFirstError();
    return valid;
}

function shakeFirstError() {
    const errEl = document.querySelector('.err-msg:not(:empty)');
    if (errEl) {
        const input = errEl.previousElementSibling || errEl.parentElement.querySelector('.form-input');
        if (input) {
            input.style.animation = 'none';
            setTimeout(() => {
                input.style.animation = 'shake .4s ease';
                input.focus();
            }, 10);
        }
    }
}

// Add shake animation dynamically
const shakeStyle = document.createElement('style');
shakeStyle.textContent = `
@keyframes shake {
    0%,100%{transform:translateX(0)}
    20%{transform:translateX(-6px)}
    40%{transform:translateX(6px)}
    60%{transform:translateX(-4px)}
    80%{transform:translateX(4px)}
}`;
document.head.appendChild(shakeStyle);

// ═══════════════════ REGISTRATION SUBMISSION ═══════════════════
// Guard against double submission: once a submit is in flight, ignore further
// clicks until it finishes. This is what prevents the same hub registering twice.
let hubSubmitting = false;

async function submitRegistration() {
    if (hubSubmitting) return;
    hubSubmitting = true;

    const submitBtn = document.getElementById('hubSubmitBtn');
    const originalLabel = submitBtn ? submitBtn.innerHTML : '';
    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = 'Submitting…';
    }

    const hostedEl  = document.querySelector('input[name="hostedBefore"]:checked');
    const freqEl    = document.querySelector('input[name="hostingFrequency"]:checked');
    const pocAssign = document.getElementById('pocAssign').checked;
    const payload = {
        fullName:         document.getElementById('fullName').value.trim(),
        email:            document.getElementById('email').value.trim(),
        mobile:           document.getElementById('mobile').value.trim(),
        membership:       document.getElementById('membership').value,
        city:             document.getElementById('city').value.trim(),
        area:             document.getElementById('area').value.trim(),
        address:          document.getElementById('address').value.trim(),
        pincode:          document.getElementById('pincode').value.trim(),
        venueType:        (document.getElementById('venueType').value === 'Other'
                            ? (document.getElementById('venueOther').value.trim() || 'Other')
                            : document.getElementById('venueType').value),
        capacity:         document.getElementById('capacity').value,
        hostedBefore:     hostedEl ? hostedEl.value : 'No',
        hostingFrequency: freqEl   ? freqEl.value   : 'One Time Only',
        pocRole:          pocAssign ? 'assign' : 'self',
    };

    try {
        const res = await fetch(`${API_BASE}/api/hubs`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
        const body = await res.json().catch(() => ({}));
        if (res.status === 409) {
            // Duplicate email/mobile — show inline below the relevant field(s) on step 1.
            try {
                const email  = document.getElementById('email').value.trim();
                const mobile = document.getElementById('mobile').value.trim();
                const ck = await fetch(`${API_BASE}/api/hubs/check?email=${encodeURIComponent(email)}&mobile=${encodeURIComponent(mobile)}`);
                if (ck.ok) {
                    const d = await ck.json();
                    if (d.emailExists)  setErr('emailErr',  'Email ID already registered!');
                    if (d.mobileExists) setErr('mobileErr', 'Mobile number already registered!');
                } else {
                    setErr('emailErr', 'Email or mobile already registered!');
                }
            } catch (e) {
                setErr('emailErr', 'Email or mobile already registered!');
            }
            goToStep(1);
            shakeFirstError();
            return;
        }
        if (res.status !== 201) {
            showToast(body.error || 'Could not submit your application — please try again.', 'error');
            return;
        }
        showSuccessScreen(body);
        resetForm();
    } catch (err) {
        showToast('Could not submit your application — please try again.', 'error');
    } finally {
        // Always restore the button label and release the guard, so a genuine retry works.
        // Re-apply the declaration gate rather than blindly enabling.
        hubSubmitting = false;
        if (submitBtn) submitBtn.innerHTML = originalLabel;
        updateHubSubmitGate();
    }
}

function showSuccessScreen(reg) {
    const el = document.getElementById('successDetails');
    el.innerHTML = `
        <div class="sd-row">
            <span class="sd-label">Registration ID</span>
            <span class="sd-value sd-reg-id">${escHtml(reg.id)}</span>
        </div>
        <div class="sd-row">
            <span class="sd-label">Applicant Name</span>
            <span class="sd-value">${escHtml(reg.fullName)}</span>
        </div>
        <div class="sd-row">
            <span class="sd-label">Email</span>
            <span class="sd-value">${escHtml(reg.email)}</span>
        </div>
        <div class="sd-row">
            <span class="sd-label">City</span>
            <span class="sd-value">${escHtml(reg.city)}</span>
        </div>
        <div class="sd-row">
            <span class="sd-label">Membership</span>
            <span class="sd-value">${escHtml(reg.membership)}</span>
        </div>
        <div class="sd-row">
            <span class="sd-label">Application Date</span>
            <span class="sd-value">${formatDate(reg.submittedAt || Date.now())}</span>
        </div>
        <div class="sd-row">
            <span class="sd-label">Status</span>
            <span class="sd-value"><span class="badge badge-pending">Pending Approval</span></span>
        </div>
    `;
    document.getElementById('successOverlay').classList.add('visible');
    goToStep(1);
    showToast('Application submitted successfully!', 'success');
}

function closeSuccessModal() {
    document.getElementById('successOverlay').classList.remove('visible');
}

function resetForm() {
    ['fullName','email','mobile','city','area','pincode'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });
    ['membership','venueType','capacity'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });
    const hostedNo = document.getElementById('hostedNo');
    if (hostedNo) hostedNo.checked = true;
    // Reset venue "Other" field and the declaration checkboxes, then re-lock submit.
    const venueOther = document.getElementById('venueOther');
    if (venueOther) { venueOther.value = ''; venueOther.style.display = 'none'; }
    ['hubDecl1','hubDecl2'].forEach(id => { const el = document.getElementById(id); if (el) el.checked = false; });
    ['fullNameErr','emailErr','mobileErr','membershipErr','cityErr','areaErr','pincodeErr','venueTypeErr','venueOtherErr','capacityErr'].forEach(clearErr);
    hubEmailDuplicate  = false;
    hubMobileDuplicate = false;
    updateHubSubmitGate();
    goToStep(1);
}

function resetAndRegister() {
    resetForm();
    showSection('registration');
}


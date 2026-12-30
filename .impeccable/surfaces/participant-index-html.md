---
version: 1
slug: "participant-index-html"
primary_target: "participant/index.html"
related_targets: ["participant/styles.css","participant/script.js"]
---

# Surface brief - participant/ (NFP Circles participants page)

**Scope:** participant/index.html, participant/styles.css, participant/script.js and
participant/Images only. No API, schema, cron, admin, live-poll, video or nationals change.
**Mode:** Persuade.
**Audience:** An Indian Personal Finance Professional - an NFP ProMember or QPFP
certificant - deciding whether to give up one evening for a peer meetup in their city.
**Job:** Find whether a Circle is open near them, understand exactly what they would be
walking into, and register for one dated evening. If no Circle is open in their city, say
where they are so one can be opened.
**Proof available:** real photographs from past Circles (in repo), live Circle data from
/api/hubs, the real schedule from /api/settings. Figures confirmed by the owner (see PRODUCT.md).
**Constraints:** plain static HTML/CSS/JS, no build step; registration payload unchanged
(fullName, email, mobile, membership, note, hubId); brand faces and orange are pinned.

## Direction contract

**THESIS:** This page is one invitation to one dated evening in the visitor's own city, not
a brochure about a programme. It refuses the category default it currently is - a headline
over subcopy over a row of five equal icon cards - and it refuses the hero-metric template
that puts three unexamined numbers where the offer belongs.

**OWN-WORLD:** Network FP's pinned brand, rebuilt on ink and paper rather than the cream
ground borrowed from another product. Charcoal #303030 as a full-bleed ground that owns the
threshold and the close; white paper for everything read at length; #FF5000 reserved for the
action and for live state, never for decoration. The brand's own mountain mark becomes the
page's recurring rule: a thin drawn ridge that ends one passage and becomes the floor of the
next. The Youngest Serif sets the date and the passage headings; Lato sets everything a
visitor reads or operates. No cards anywhere. Passages separate by the ridge rule and by a
change of ground, never by a box, and never by a box inside a box.

**STORY:** The visitor understands in seconds that on one named Wednesday evening a peer in
their own city opens their door. They type their city and learn immediately whether a door is
open near them. They see who is hosting, where, how many seats are left, and what happens
between arriving and leaving. They register. If no door is open in their city, they leave
their city instead, and the page says plainly what happens next.

**FIRST VIEWPORT:** Full-bleed charcoal. "NFP Circles" runs vertically up the left jamb. The
date is the largest object on the page - "Wed 28 Apr 2027" in The Youngest Serif, with
"one evening" beneath it - set left, filling the upper two thirds. To its right, at the
optical centre, the one working action: a labelled city field and a single orange button,
"Find the Circle near me". One sentence under the date, no more. The ridge rule draws the
sill across the full width at the fold; the answer opens directly beneath it. No eyebrow,
no stat row, no second button, no scroll-cue arrow.

**FORM:** threshold - the invitation at a door. Position 4 of my ordered grounded list, which
Impeccable's roll dealt as lead; Taste's independent draw landed on the same form.
SEED REFERENCE: seed: b597282d4644e82645094ea98a12c30b

**FINISH:** unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Open decisions - all three answered, none left on the page

- Does attending cost anything? No: a Circle is free to attend. Owner, 29 Dec 2026.
- Meeting start and end time for the 28 Apr 2027 edition? 4 pm to 6 pm IST. Owner,
  30 Dec 2026. Both pages were reworded from "evening" to "afternoon" to match.
- Are Guests and Provisional Members genuinely eligible? The owner had the line
  raising this removed on 30 Dec 2026 rather than answered. The form still accepts
  both; the page still states only ProMembers and QPFP certificants. So the page
  remains narrower than the form, and now says nothing about the gap.

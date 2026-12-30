# NFP Circles - product truth

> Written during the participants-page redesign. Facts here are either verified
> against this repo and the live API, or marked as confirmed by the product owner.
> Nothing in this file is invented. Unconfirmed items carry [brackets].

## What it is

NFP Circles are Network FP's regional chapters. Personal Finance Professionals in a
city meet face to face, once per edition, hosted by one of their peers. Network FP
runs the programme; the meeting itself is hosted by a member in their own city.

Network FP is India's career accelerator for Personal Finance Professionals, built on
Competency, Credibility and Community. Mission: Financial Wellbeing for Every Family.

## The two audiences, two pages

- `participant/` - a PFP looking to attend a Circle near them. Serves
  https://circles.networkfp.com/participant/ . This is the site root (`/` redirects here).
- `circle-leaders/` - a PFP applying to host a Circle in their city. Serves
  https://circles.networkfp.com/circle-leaders/ .

## How an edition works (verified in backend/routes/settings.js)

1. Admin keeps an `edition_schedule` of event dates in Supabase.
2. Members apply to host. A host record is `Pending` until an admin approves it.
3. Approved hosts appear publicly as Circles. Participants register against one.
4. A participant registration is `Pending` until an admin approves it; the
   confirmation email fires on approval, not at signup.
5. An approved participant is added to their Circle's WhatsApp group by the host.
6. The day after the event, auto-rotation opens the next edition and both forms.

Capacity is per Circle, set by the host. Registration is refused when a Circle is full.
Registering does not guarantee a seat - the host confirms.

## Current state (live API, 28 Dec 2026)

- Active edition: 3. Event date 2027-04-28.
- Schedule: 2027-04-28, 2027-07-28, 2027-10-27. All three are the last Wednesday
  of their month (verified). Three events a year, not four.
- Both forms open: hub form and participant form.
- Approved Circles this edition: 1 - and the product owner confirms that single
  record is his own test registration. Effective state: no public Circles yet.
- Edition 1: 98 approved Circles. Edition 2: 81 approved Circles.
- Distinct cities across every approved Circle ever: 50.

So the participants page must read correctly with zero Circles AND with a hundred.

## Who may join (hard-coded in participant/index.html, not API driven)

- Active NFP Members (ProMembers)
- QPFP certificants

The registration form also offers "Provisional Member" and "Guest" as membership
types, so what the form accepts is wider than what the page states. The
participants page used to spell this out and ask whether a Guest could attend
uninvited; the product owner had that line removed on 30 Dec 2026. The form
options themselves are unchanged - they are submitted values, and dropping
them would stop those people registering.

## Cost

Attending an NFP Circle is free. Confirmed by the product owner on
29 Dec 2026. No source for this exists in the repository; it is carried on
the owner's authority, as the figures below are.

## Commitment

One afternoon per edition: 4 pm to 6 pm IST. Confirmed by the product owner on
30 Dec 2026, and now stated on both public pages.

Note that this is two hours. The October Second Edition ran "4:00 PM - 7:30 PM",
three and a half hours, so the Circle is now shorter than it used to be. That is
the owner's figure and is carried on their authority.

Because the time is 4 pm to 6 pm, both pages were reworded from "evening" to
"afternoon" on 30 Dec 2026 - 14 places, including the hero stat on each page,
which read "Three evenings a year".

The public pages carry this time as fixed text. The database also stores a start
and end time per edition (editions.event_time_start / event_time_end, set from
Edit Edition Details in the admin), and that is what the emails print; where it
is empty they say "To be announced". The two are not wired together, so a
change to one does not move the other.

## Figures confirmed by the product owner as fact

- 22,000+ PFPs
- 1,800+ NFP Members
- 150+ cities
- Serving India's PFP community since 1995
- 4x faster professional growth with peer community
- 87% of members credit community for their biggest breakthroughs

Note for future maintainers: no source for any of these exists in this repository.
They are carried on the product owner's authority, reaffirmed on 28 Dec 2026.

## Hard constraints

- Plain static HTML/CSS/JS. No build step. No framework. No bundler.
- Each site folder is self-contained: index.html + styles.css + script.js, with
  `shared/common.js` loaded as a plain script first.
- Same-origin API at /api. Never change the API, schema, cron, or admin from a
  page redesign.
- The registration payload must keep collecting exactly: fullName, email, mobile,
  membership, note, hubId.

/**
 * prisma/seed.ts
 * Run with: npx tsx prisma/seed.ts
 *
 * Dev/demo workspace for a home-services business (the launch beachhead):
 * dense, uneven, realistic data — missing fields, repeat customers,
 * stale leads, threads waiting hours and threads waiting weeks.
 * Deliberately NOT the old tell-tale seed (Acme Corp, +1 (555) numbers,
 * every row created in the same second, hot/warm/cold statuses).
 *
 * Deterministic (seeded RNG) and date-relative: timestamps are offsets
 * from run time, so "waiting 2h" is true whenever the seed runs.
 * Idempotent: removes only seed-owned rows (known legacy ids + the
 * `seed_` prefix) before inserting, never other workspace data.
 * Phone numbers use the reserved fictional 555-01xx range.
 */

import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

const db = new PrismaClient();

const WORKSPACE_ID = 'ws_default_stone_aio';
const OWNER_ID = 'user_dev_jack_stone';
const NOW = Date.now();
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(NOW - ms);
const fromNow = (ms: number) => new Date(NOW + ms);

// Deterministic RNG so every run produces the same workspace shape.
let state = 0x5eed1234;
const rand = () => {
  state |= 0; state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)];
const between = (lo: number, hi: number) => lo + rand() * (hi - lo);
const chance = (p: number) => rand() < p;

// ── Companies: property managers, realtors, GCs, HOAs ─────────────────────
const COMPANIES: [string, string, string, string, string][] = [
  // id suffix, name, domain, industry, location
  ['harborview', 'Harborview Property Group', 'harborviewpg.com', 'Property management', 'Oakland, CA'],
  ['lindqvist', 'Lindqvist Realty', 'lindqvistrealty.com', 'Real estate', 'Berkeley, CA'],
  ['marsh', 'Marsh & Delgado Construction', 'marshdelgado.com', 'General contracting', 'Richmond, CA'],
  ['cielo', 'Cielo Vista HOA', 'cielovistahoa.org', 'HOA', 'Walnut Creek, CA'],
  ['bayline', 'Bayline Facilities', 'baylinefacilities.com', 'Facilities', 'South San Francisco, CA'],
  ['okafor', 'Okafor Design Studio', 'okafordesign.com', 'Interior design', 'San Francisco, CA'],
  ['petrov', 'Petrov Rentals LLC', 'petrovrentals.com', 'Property management', 'Daly City, CA'],
  ['sunset', 'Sunset Terrace Apartments', 'sunsetterraceapts.com', 'Multifamily', 'San Leandro, CA'],
  ['hartwell', 'Hartwell Senior Living', 'hartwellliving.com', 'Senior living', 'Pleasanton, CA'],
  ['greystone', 'Greystone Commercial', 'greystonecommercial.com', 'Commercial real estate', 'San Jose, CA'],
  ['almaden', 'Almaden Hills HOA', 'almadenhillshoa.org', 'HOA', 'San Jose, CA'],
  ['foster', 'Foster & Sons Remodeling', 'fosterandsons.com', 'Remodeling', 'Fremont, CA'],
];

// ── People ─────────────────────────────────────────────────────────────────
// [first, last, companySuffix|null, title|null, city]
const PEOPLE: [string, string, string | null, string | null, string][] = [
  ['Marisol', 'Vega', null, null, 'Oakland, CA'],
  ['Daniel', 'Osei', null, null, 'Berkeley, CA'],
  ['Priya', 'Ramanathan', null, null, 'Fremont, CA'],
  ['Tom', 'Kowalski', null, null, 'Alameda, CA'],
  ['Grace', 'Liu', 'harborview', 'Property Manager', 'Oakland, CA'],
  ['Marcus', 'Bell', null, null, 'Richmond, CA'],
  ['Ingrid', 'Lindqvist', 'lindqvist', 'Broker Associate', 'Berkeley, CA'],
  ['Sofia', 'Delgado', 'marsh', 'Project Manager', 'Richmond, CA'],
  ['James', 'Whitfield', null, null, 'Walnut Creek, CA'],
  ['Amara', 'Okafor', 'okafor', 'Principal Designer', 'San Francisco, CA'],
  ['Victor', 'Petrov', 'petrov', 'Owner', 'Daly City, CA'],
  ['Hannah', 'Kim', null, null, 'San Jose, CA'],
  ['Robert', 'Alvarez Jr.', null, null, 'Hayward, CA'],
  ['Mei-Ling', 'Chen', null, null, 'Cupertino, CA'],
  ['David', "O'Brien", 'bayline', 'Facilities Director', 'South San Francisco, CA'],
  ['Fatima', 'Al-Sayed', null, null, 'San Leandro, CA'],
  ['George', 'Papadopoulos', null, null, 'Pleasanton, CA'],
  ['Karen', 'Doyle', 'cielo', 'HOA Board President', 'Walnut Creek, CA'],
  ['Luis', 'Herrera', null, null, 'San Pablo, CA'],
  ['Nadia', 'Rahman', null, null, 'Union City, CA'],
  ['Peter', 'Novak', 'greystone', 'Asset Manager', 'San Jose, CA'],
  ['Angela', 'Russo', null, null, 'Concord, CA'],
  ['Kevin', 'Tran', null, null, 'Milpitas, CA'],
  ['Sarah', 'Goldstein', 'lindqvist', 'Realtor', 'Albany, CA'],
  ['Omar', 'Haddad', null, null, 'Oakland, CA'],
  ['Julia', 'Kowalska', null, null, 'El Cerrito, CA'],
  ['Brian', 'Foster', 'foster', 'Owner', 'Fremont, CA'],
  ['Tanya', 'Mbeki', 'sunset', 'Community Manager', 'San Leandro, CA'],
  ['Chris', 'Donnelly', null, null, 'Martinez, CA'],
  ['Yuki', 'Tanaka', null, null, 'San Mateo, CA'],
  ['Miguel', 'Santos', null, null, 'Daly City, CA'],
  ['Laura', 'Fitzgerald', 'hartwell', 'Operations Manager', 'Pleasanton, CA'],
  ['Sam', 'Iyer', null, null, 'Sunnyvale, CA'],
  ['Elena', 'Vasquez', null, null, 'Redwood City, CA'],
  ['Josh', 'Mendelsohn', null, null, 'Palo Alto, CA'],
  ['Aisha', 'Bello', null, null, 'Oakland, CA'],
  ['Frank', 'DiMaggio', 'almaden', 'HOA Treasurer', 'San Jose, CA'],
  ['Ruth', 'Abramowitz', null, null, 'Berkeley, CA'],
  ['Carlos', 'Mendez', null, null, 'San Jose, CA'],
  ['Dana', 'Whitaker', 'harborview', 'Leasing Coordinator', 'Oakland, CA'],
  ['Henry', 'Cho', null, null, 'Santa Clara, CA'],
  ['Marta', 'Kowalczyk', null, null, 'San Francisco, CA'],
  ['Andre', 'Boateng', null, null, 'Richmond, CA'],
  ['Lisa', 'Nguyen', null, null, 'San Jose, CA'],
  ['Paul', 'Hendricks', null, null, 'Livermore, CA'],
  ['Rosa', 'Jimenez', null, null, 'Hayward, CA'],
  ['Steve', 'Marchetti', 'marsh', 'Estimator', 'Richmond, CA'],
  ['Irene', 'Park', null, null, 'Dublin, CA'],
  ['Ahmed', 'El-Amin', null, null, 'Oakland, CA'],
  ['Beth', 'Callahan', null, null, 'Orinda, CA'],
  ['Ravi', 'Chandran', null, null, 'Fremont, CA'],
  ['Monica', 'Salazar', null, null, 'San Leandro, CA'],
  ['Greg', 'Ostrowski', null, null, 'Pleasant Hill, CA'],
  ['Tina', 'Farkas', 'okafor', 'Design Assistant', 'San Francisco, CA'],
  ['Will', 'Abernathy', null, null, 'Castro Valley, CA'],
  ['June', 'Park', null, null, 'San Jose, CA'],
  ['Oscar', 'Lindgren', null, null, 'Berkeley, CA'],
  ['Dee', 'Washington', null, null, 'Oakland, CA'],
  ['Nils', 'Bergstrom', 'bayline', 'Maintenance Supervisor', 'South San Francisco, CA'],
  ['Carmen', 'Ortiz', null, null, 'Union City, CA'],
  ['Adam', 'Krol', null, null, 'San Mateo, CA'],
  ['Faith', 'Muthoni', null, null, 'Concord, CA'],
  ['Hugo', 'Barros', null, null, 'San Pablo, CA'],
  ['Gwen', 'Takahashi', null, null, 'Alameda, CA'],
];

const TAG_POOL = [
  'repeat-customer', 'referral', 'estimate-sent', 'follow-up', 'commercial',
  'hoa', 'realtor', 'warranty', 'exterior', 'interior', 'cabinet-refinish',
  'turnover', 'seasonal', 'price-sensitive', 'decision-maker',
] as const;
const SOURCES = [
  'Google', 'Referral', 'Website form', 'Yelp', 'Repeat customer',
  'Nextdoor', 'Angi', 'Door hanger', 'Realtor partner', 'Walk-in',
] as const;
const AREA_CODES = ['415', '510', '925', '408', '650', '669'] as const;
const MAIL_DOMAINS = ['gmail.com', 'yahoo.com', 'icloud.com', 'outlook.com', 'gmail.com', 'comcast.net'] as const;
const COLORS = ['#7dd3fc', '#c4b5fd', '#86efac', '#fde68a', '#93c5fd', '#fca5a5', '#fdba74', '#6ee7b7', '#f9a8d4', '#a5b4fc'] as const;

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
function phone(): string {
  const area = pick(AREA_CODES);
  const line = String(100 + Math.floor(rand() * 100)).padStart(4, '0'); // 555-01xx fictional range
  const style = rand();
  if (style < 0.55) return `(${area}) 555-${line}`;
  if (style < 0.85) return `${area}-555-${line}`;
  return `+1 ${area} 555 ${line}`;
}
function emailFor(first: string, last: string, companySuffix: string | null): string {
  const f = slug(first); const l = slug(last.replace(/ Jr\.$/, ''));
  if (companySuffix) {
    const domain = COMPANIES.find((c) => c[0] === companySuffix)![2];
    return chance(0.7) ? `${f}.${l}@${domain}` : `${f[0]}${l}@${domain}`;
  }
  const local = pick([`${f}.${l}`, `${f}${l}`, `${f[0]}.${l}`, `${f}.${l}${Math.floor(between(2, 98))}`, `${l}.${f}`]);
  return `${local}@${pick(MAIL_DOMAINS)}`;
}

const LEGACY_IDS = {
  companies: ['co_acme', 'co_techstart', 'co_global', 'co_nexus', 'co_bright'],
  contacts: ['ct_alice', 'ct_bob', 'ct_carol', 'ct_david', 'ct_elena', 'ct_frank', 'ct_grace', 'ct_henry', 'ct_irene', 'ct_jack', 'ct_karen', 'ct_liam'],
  deals: ['dl_1', 'dl_2', 'dl_3', 'dl_4', 'dl_5', 'dl_6', 'dl_7', 'dl_8'],
  tasks: ['tk_1', 'tk_2', 'tk_3', 'tk_4', 'tk_5', 'tk_6'],
  activities: ['ac_1', 'ac_2', 'ac_3', 'ac_4', 'ac_5', 'ac_6', 'ac_7', 'ac_8', 'ac_9', 'ac_10'],
  conversations: ['cv_1', 'cv_2', 'cv_3', 'cv_4', 'cv_5'],
};

async function cleanupSeedRows() {
  // Children first (FK order). Only seed-owned ids, scoped to the workspace.
  await db.conversationMessage.deleteMany({
    where: { OR: [{ id: { startsWith: 'seed_msg_' } }, { conversationId: { in: LEGACY_IDS.conversations } }] },
  });
  await db.conversation.deleteMany({
    where: { workspaceId: WORKSPACE_ID, OR: [{ id: { startsWith: 'seed_cv_' } }, { id: { in: LEGACY_IDS.conversations } }] },
  });
  await db.activity.deleteMany({
    where: { workspaceId: WORKSPACE_ID, OR: [{ id: { startsWith: 'seed_ac_' } }, { id: { in: LEGACY_IDS.activities } }] },
  });
  await db.task.deleteMany({
    where: { workspaceId: WORKSPACE_ID, OR: [{ id: { startsWith: 'seed_tk_' } }, { id: { in: LEGACY_IDS.tasks } }] },
  });
  await db.appointment.deleteMany({
    where: { workspaceId: WORKSPACE_ID, OR: [{ id: { startsWith: 'seed_apt_' } }, { id: { startsWith: 'apt_' } }] },
  });
  await db.deal.deleteMany({
    where: { workspaceId: WORKSPACE_ID, OR: [{ id: { startsWith: 'seed_dl_' } }, { id: { in: LEGACY_IDS.deals } }] },
  });
  await db.contact.deleteMany({
    where: { workspaceId: WORKSPACE_ID, OR: [{ id: { startsWith: 'seed_ct_' } }, { id: { in: LEGACY_IDS.contacts } }] },
  });
  await db.company.deleteMany({
    where: { workspaceId: WORKSPACE_ID, OR: [{ id: { startsWith: 'seed_co_' } }, { id: { in: LEGACY_IDS.companies } }] },
  });
  await db.tag.deleteMany({
    where: { workspaceId: WORKSPACE_ID, OR: [{ id: { startsWith: 'seed_tg_' } }, { id: { in: ['tg_1', 'tg_2', 'tg_3', 'tg_4'] } }] },
  });
  await db.smartList.deleteMany({
    where: { workspaceId: WORKSPACE_ID, OR: [{ id: { startsWith: 'seed_sl_' } }, { id: { in: ['sl_1', 'sl_2', 'sl_3'] } }] },
  });
}

// ── Conversation threads ───────────────────────────────────────────────────
// [personIndex, channel, subject, status, assignedToOwner, unread,
//  messages: [direction, body, minutesAgo][]]  (oldest first)
type Msg = ['inbound' | 'outbound', string, number];
const THREADS: [number, string, string | null, string, boolean, number, Msg[]][] = [
  [0, 'email', 'Exterior repaint — 4180 Lakeshore Ave', 'open', true, 1, [
    ['inbound', 'Hi, we got your number from our neighbor on Lakeshore. The stucco on the south side is peeling pretty badly and we would like a quote before the rains come back. Two-story, about 2,100 sq ft.', 60 * 26],
    ['outbound', 'Thanks Marisol — happy to take a look. I can stop by Thursday between 10 and noon to measure and check the stucco. Does that window work?', 60 * 25],
    ['inbound', 'Thursday works. Gate code is 4417, and the dog is friendly but loud. We are leaning toward a warm white, something like Swiss Coffee, with darker trim.', 60 * 3],
  ]],
  [4, 'email', 'Turnover paint — Unit 12B, 88 Bay Farm Rd', 'open', true, 2, [
    ['inbound', 'Tenant moves out on the 14th. Same spec as last time: walls Swiss Coffee eggshell, trim semi-gloss white, patch the living room where the TV mount was.', 60 * 50],
    ['outbound', 'Got it, Grace. Crew can start the morning of the 15th, two days. I will send the work order once you confirm the carpet is being replaced first.', 60 * 49],
    ['inbound', 'Carpet crew is in on the 14th afternoon, so paint on the 15th is perfect. Also the bathroom ceiling has a water stain — can your guys look and tell me if it is just cosmetic?', 60 * 5],
    ['inbound', 'Adding: new tenant signed, move-in is the 20th, so the 15th-16th window is firm.', 42],
  ]],
  [6, 'email', 'Listing prep — 1214 Euclid Ave', 'open', false, 1, [
    ['inbound', 'Ingrid Lindqvist here. Listing a Craftsman on Euclid in about three weeks. Interior needs a full repaint, and the front porch steps are peeling. Seller is price-sensitive but wants it to photograph well.', 60 * 30],
    ['outbound', 'Hi Ingrid — we did the Spruce St listing for Sarah last spring. I can walk Euclid tomorrow afternoon and give you a line-item quote the same evening.', 60 * 28],
    ['inbound', 'Tomorrow after 3 works, lockbox is on the side gate. Please quote the kitchen cabinets separately — seller may skip them if the number is high.', 60 * 7],
  ]],
  [2, 'live_chat', null, 'open', false, 1, [
    ['inbound', 'Hi, do you do cabinet painting? Our kitchen cabinets are oak and we want them white but not a full remodel.', 55],
    ['outbound', 'We do — spray finish in our shop or on site depending on the doors. How many doors and drawers, roughly?', 48],
    ['inbound', 'About 22 doors and 8 drawers. Island too. Can someone come measure this week?', 12],
  ]],
  [9, 'email', 'Color consult follow-up — Noe Valley project', 'open', true, 0, [
    ['outbound', 'Amara, samples are up on the living room wall: Farrow & Ball Strong White, Benjamin Moore White Dove, and the limewash option. Photos attached in daylight and evening light.', 60 * 72],
    ['inbound', 'White Dove wins, the Strong White reads pink at night. Let us lock it and schedule the bedrooms for the week of the 22nd.', 60 * 70],
    ['outbound', 'Locked. Crew is booked that Monday, I will confirm the exact start once the flooring crew gives me their finish date.', 60 * 69],
  ]],
  [12, 'email', 'Re: Invoice #1047 — fence staining', 'open', false, 1, [
    ['outbound', 'Robert, invoice #1047 for the fence staining is attached. Net 15 as agreed.', 60 * 24 * 6],
    ['inbound', 'Got it. Quick question — the back gate already looks lighter than the rest after two weeks. Is that normal or does it need another coat?', 60 * 9],
  ]],
  [17, 'email', 'Clubhouse repaint — board approval', 'snoozed', true, 0, [
    ['inbound', 'The board approved the clubhouse repaint at Tuesday\'s meeting, with the condition that work happens on weekdays only. Your bid from October still good?', 60 * 24 * 9],
    ['outbound', 'Still good through the end of the month, Karen. Weekdays only is fine. I will send the contract and the color confirmation form for the board to sign.', 60 * 24 * 8],
  ]],
  [21, 'live_chat', null, 'open', false, 1, [
    ['inbound', 'How much to paint a 3 bed 2 bath interior, walls only, about 1,400 sq ft? Moving in next month.', 60 * 4],
    ['inbound', 'Also — do you patch nail holes or is that extra?', 60 * 4 - 6],
  ]],
  [10, 'email', 'Three turnovers in January', 'open', true, 0, [
    ['inbound', 'Victor here. Three units turning in January: two 1-beds in Daly City, one 2-bed in Pacifica. Same paint spec as the Mission St building. Can you hold crew time?', 60 * 24 * 3],
    ['outbound', 'Holding the second and third weeks of January for you. Send me the unit addresses when the notices are firm and I will sequence them.', 60 * 24 * 3 + 40],
    ['inbound', 'Will do. The Pacifica one may slip to February, tenant is negotiating.', 60 * 24 * 2],
  ]],
  [26, 'email', 'Subcontract — drywall + paint, Foster remodel', 'open', false, 1, [
    ['inbound', 'Brian Foster. We are gutting a kitchen in Fremont, drywall hangs the week of the 12th. Need your crew for prime + paint after. 900 sq ft of new board plus the existing living room.', 60 * 24 * 4],
    ['inbound', 'Following up — GC schedule moved up, drywall might hang a week earlier. Can you flex?', 60 * 11],
  ]],
  [30, 'email', 'Warranty touch-up — hallway scuffs', 'open', false, 1, [
    ['inbound', 'Hi, you painted our place last March (Alvarado St). There are scuffs in the hallway from moving a dresser. Is touch-up covered or should we just book an hour?', 60 * 24 * 2],
    ['outbound', 'Scuffs from furniture are not warranty, Miguel, but we keep your leftover paint on file. A one-hour touch-up visit is $145 and we can usually fit it within the week.', 60 * 24 * 2 + 90],
    ['inbound', 'Book it. Any morning next week works, I work from home.', 60 * 20],
  ]],
  [33, 'email', 'Estimate for nursery + primary bedroom', 'open', true, 0, [
    ['inbound', 'We would like the nursery painted before the baby comes in March, and the primary bedroom at the same time. Low-VOC paint is a must. Can you estimate this week?', 60 * 24 * 5],
    ['outbound', 'Congratulations! We use zero-VOC lines for nurseries as standard. I can come by Wednesday at 5:30 to measure both rooms.', 60 * 24 * 5 + 55],
    ['inbound', 'Wednesday 5:30 confirmed. We have paint chips picked out already.', 60 * 24 * 4],
  ]],
  [14, 'email', 'Warehouse office repaint — 14k sq ft', 'open', true, 1, [
    ['inbound', 'David O\'Brien, Bayline Facilities. Repainting our office block inside the warehouse, roughly 14,000 sq ft of walls, nights and weekends only. Need your COI and a per-sq-ft number for procurement.', 60 * 24 * 7],
    ['outbound', 'David — COI attached. Night/weekend work we price per phase; I would like to walk it before quoting so procurement gets a firm number, not a range.', 60 * 24 * 6],
    ['inbound', 'Walk-through Thursday 6pm after the shift change. Bring your safety lead if you have one, procurement will ask about lift certification.', 60 * 24 * 1],
  ]],
  [38, 'live_chat', null, 'open', false, 0, [
    ['inbound', 'Do you paint exteriors in winter or should we wait for spring?', 60 * 24 * 12],
    ['outbound', 'We paint exteriors year-round here as long as it is dry and above 50 degrees. Stucco and siding are fine; we watch the forecast and cover everything nightly.', 60 * 24 * 12 + 30],
    ['inbound', 'Good to know. We will call in February once the roof is done.', 60 * 24 * 11],
  ]],
  [40, 'email', 'Re: Estimate — two-story exterior, Willow Glen', 'open', false, 1, [
    ['outbound', 'Henry, attached is the estimate for the exterior: prep, stucco repair on the chimney chase, two coats. The deck staining is line-itemed separately as requested.', 60 * 24 * 8],
    ['inbound', 'Thanks. The total is higher than the other bid by about $1,800. What accounts for the difference?', 60 * 24 * 6],
    ['outbound', 'Mostly prep: we are including full caulk replacement and the chimney stucco repair, which the other bid lists as exclusions. Happy to walk the house with you and show you both scopes side by side.', 60 * 24 * 6 + 120],
    ['inbound', 'That would help. Saturday morning?', 60 * 24 * 2],
  ]],
  [45, 'email', 'Thank you + referral', 'archived', false, 0, [
    ['inbound', 'The crew just left and the place looks incredible. The cabinet color is exactly what I pictured. I gave your number to my sister in Hayward, she needs her whole interior done.', 60 * 24 * 18],
    ['outbound', 'Rosa, that means a lot — thank you. We will take good care of your sister. Your leftover paint is labeled in the garage if you ever need touch-ups.', 60 * 24 * 17],
  ]],
  [36, 'email', 'HOA common-area repaint — phase 2', 'open', true, 1, [
    ['inbound', 'Frank DiMaggio, Almaden Hills HOA. Phase 1 (clubhouse + pool house) held up great. Board wants phase 2 pricing: entry monuments and the perimeter fence along Almaden Expy.', 60 * 24 * 10],
    ['inbound', 'Bumping this — board meets next Tuesday and I need at least a ballpark for the budget line.', 60 * 6],
  ]],
  [52, 'live_chat', null, 'open', false, 1, [
    ['inbound', 'my landlord said i can paint if i use neutral colors. 1 bedroom apt, how much and do i need to paint it back when i leave', 95],
  ]],
  [55, 'email', 'Exterior color change — HOA approval attached', 'open', false, 0, [
    ['inbound', 'HOA approved the color change (approval letter attached). Body: Sherwin-Williams Accessible Beige, trim: Alabaster. When is your next exterior slot?', 60 * 24 * 13],
    ['outbound', 'Thanks June — next exterior opening is three weeks out, weather permitting. I have penciled you in and will confirm once we are a week away.', 60 * 24 * 12],
  ]],
  [58, 'email', 'Re: Payment for Unit 4 turnover', 'archived', false, 0, [
    ['outbound', 'Nils, confirming payment received for the Unit 4 turnover. Receipt attached for your records.', 60 * 24 * 21],
    ['inbound', 'Received, thanks. Next turnover list comes out in February.', 60 * 24 * 20],
  ]],
  [23, 'email', 'Quick turnaround — condo listing photos Friday', 'open', true, 2, [
    ['inbound', 'Sarah Goldstein, Lindqvist Realty. Condo on College Ave needs walls + trim before photos Friday. 850 sq ft, empty unit, keys in lockbox. Is that even possible?', 60 * 8],
    ['inbound', 'Sorry to double-send — seller just confirmed budget. If you can do Wed/Thu we are a yes.', 60 * 2],
  ]],
  [35, 'email', 'Deck + fence staining quote', 'snoozed', false, 0, [
    ['inbound', 'Deck is about 400 sq ft, fence maybe 90 linear feet, both redwood, last stained four years ago. No rush, spring is fine.', 60 * 24 * 16],
    ['outbound', 'Aisha — ballpark $2,400–$2,900 depending on prep. I will firm it up with a site visit in February when we schedule spring exterior work.', 60 * 24 * 15],
  ]],
  [62, 'live_chat', null, 'open', false, 1, [
    ['inbound', 'Hello, we are closing on a house in Alameda next week and want the interior painted before furniture arrives. 4 bed, 2.5 bath. What is your availability?', 26],
  ]],
  [7, 'email', 'Paint schedule — Marsh & Delgado, Richmond job', 'open', true, 0, [
    ['inbound', 'Sofia here. Richmond job: drywall finishes Friday, we need prime Monday, finish coats Wed-Fri. Two units, same colors as the last phase.', 60 * 24 * 1 + 180],
    ['outbound', 'Crew confirmed for Monday prime. I will have the foreman text you when they are on site.', 60 * 24 * 1 + 60],
  ]],
];

async function main() {
  console.log('Seeding Stone AIO dev workspace (home-services demo data)…\n');
  await cleanupSeedRows();

  const workspace = await db.workspace.upsert({
    where: { id: WORKSPACE_ID },
    update: {},
    create: { id: WORKSPACE_ID, name: 'Stone AIO', ownerId: OWNER_ID, plan: 'pro' },
  });
  await db.workspaceMember.upsert({
    where: { workspaceId_userId: { workspaceId: WORKSPACE_ID, userId: OWNER_ID } },
    update: {},
    create: { workspaceId: WORKSPACE_ID, userId: OWNER_ID, role: 'admin' },
  });
  console.log(`Workspace: ${workspace.name}`);

  for (const [suffix, name, domain, industry, location] of COMPANIES) {
    await db.company.create({
      data: {
        id: `seed_co_${suffix}`, workspaceId: WORKSPACE_ID, name,
        website: domain, industry, location,
        employees: pick(['1-10', '11-50', '11-50', '51-200']),
        createdAt: ago(between(90, 420) * DAY), updatedAt: ago(between(1, 60) * DAY),
      },
    });
  }
  console.log(`Companies: ${COMPANIES.length}`);

  const contactIds: string[] = [];
  for (let i = 0; i < PEOPLE.length; i++) {
    const [first, last, companySuffix, title, city] = PEOPLE[i];
    const id = `seed_ct_${i}`;
    contactIds.push(id);
    const created = ago(between(3, 430) * DAY);
    // Last activity: a few today, most within weeks, some stale for months.
    const activityRoll = rand();
    const updated = activityRoll < 0.18 ? ago(between(0.2, 20) * HOUR)
      : activityRoll < 0.65 ? ago(between(1, 21) * DAY)
      : ago(between(22, 180) * DAY);
    // Tags mean something: commercial/hoa/realtor only where they apply.
    const pool = TAG_POOL.filter((t) =>
      t === 'commercial' ? !!companySuffix
      : t === 'hoa' ? companySuffix === 'cielo' || companySuffix === 'almaden'
      : t === 'realtor' ? companySuffix === 'lindqvist'
      : t === 'turnover' ? ['harborview', 'petrov', 'sunset'].includes(companySuffix ?? '')
      : true);
    const tagCount = chance(0.22) ? 0 : chance(0.45) ? 1 : chance(0.7) ? 2 : chance(0.9) ? 3 : 4;
    const shuffled = [...pool];
    for (let k = shuffled.length - 1; k > 0; k--) {
      const j = Math.floor(rand() * (k + 1));
      [shuffled[k], shuffled[j]] = [shuffled[j], shuffled[k]];
    }
    const tags: string[] = shuffled.slice(0, tagCount);
    if (companySuffix && chance(0.6) && !tags.includes('commercial')) tags.push('commercial');
    const status = companySuffix
      ? pick(['Client', 'Client', 'Prospect', 'Lead'] as const)
      : pick(['Lead', 'Lead', 'Prospect', 'Prospect', 'Client', 'Client'] as const);
    await db.contact.create({
      data: {
        id, workspaceId: WORKSPACE_ID,
        companyId: companySuffix ? `seed_co_${companySuffix}` : null,
        firstName: first, lastName: last, title,
        email: chance(0.09) ? null : emailFor(first, last, companySuffix),
        phone: chance(0.14) ? null : phone(),
        location: city, status, tagsJson: JSON.stringify(tags),
        source: pick(SOURCES), color: pick(COLORS),
        leadScore: Math.floor(between(5, 96)),
        ownerId: chance(0.7) ? OWNER_ID : null,
        lastContactedAt: updated,
        createdAt: created, updatedAt: updated > created ? updated : created,
      },
    });
  }
  console.log(`Contacts: ${PEOPLE.length}`);

  // Pipeline (kept from the original seed; stages are product defaults).
  await db.pipeline.upsert({
    where: { id: 'pl_standard' }, update: {},
    create: { id: 'pl_standard', workspaceId: WORKSPACE_ID, name: 'Standard Sales', isDefault: true },
  });
  const stages: [string, string, string, number, number][] = [
    ['ps_lead', 'Lead', '#64748b', 0, 10],
    ['ps_qualified', 'Qualified', '#818cf8', 1, 30],
    ['ps_proposal', 'Proposal', '#fbbf24', 2, 60],
    ['ps_negotiation', 'Negotiation', '#a78bfa', 3, 80],
    ['ps_won', 'Won', '#34d399', 4, 100],
    ['ps_lost', 'Lost', '#ef4444', 5, 0],
  ];
  for (const [id, name, color, order, probability] of stages) {
    await db.pipelineStage.upsert({
      where: { id },
      update: { isWon: id === 'ps_won', isLost: id === 'ps_lost' },
      create: { id, pipelineId: 'pl_standard', name, color, order, probability, isWon: id === 'ps_won', isLost: id === 'ps_lost' },
    });
  }

  const DEALS: [number, string, number, string, number][] = [
    // personIndex, title, amount, stageId, closeInDays
    [0, 'Exterior repaint — Lakeshore Ave', 11800, 'ps_proposal', 12],
    [4, 'Turnover paint — Unit 12B', 1650, 'ps_negotiation', 3],
    [6, 'Listing prep — Euclid Ave interior', 7400, 'ps_qualified', 18],
    [9, 'Noe Valley interior — bedrooms', 9200, 'ps_won', -6],
    [17, 'Clubhouse repaint — Cielo Vista HOA', 28400, 'ps_proposal', 24],
    [10, 'January turnovers (3 units)', 4950, 'ps_negotiation', 9],
    [14, 'Warehouse office repaint — Bayline', 46300, 'ps_qualified', 31],
    [40, 'Two-story exterior — Willow Glen', 13900, 'ps_proposal', 15],
    [36, 'HOA phase 2 — monuments + fence', 19750, 'ps_lead', 40],
    [2, 'Cabinet refinish — 22 doors', 6800, 'ps_lead', 21],
    [23, 'Condo listing paint — College Ave', 3100, 'ps_negotiation', 2],
    [55, 'Exterior color change — June Park', 10200, 'ps_won', -11],
    [26, 'Drywall prime + paint — Foster remodel', 5600, 'ps_qualified', 14],
    [33, 'Nursery + primary bedroom', 3900, 'ps_proposal', 8],
    [35, 'Deck + fence staining', 2650, 'ps_lost', -20],
    [21, 'Interior walls — 3 bed move-in', 4700, 'ps_lead', 26],
  ];
  for (let i = 0; i < DEALS.length; i++) {
    const [person, title, amount, stageId, closeInDays] = DEALS[i];
    await db.deal.create({
      data: {
        id: `seed_dl_${i}`, workspaceId: WORKSPACE_ID,
        contactId: contactIds[person],
        companyId: PEOPLE[person][2] ? `seed_co_${PEOPLE[person][2]}` : null,
        pipelineStageId: stageId, title, amount,
        probability: stages.find((s) => s[0] === stageId)![4],
        priority: pick(['low', 'medium', 'medium', 'high'] as const),
        closeDate: fromNow(closeInDays * DAY), ownerId: OWNER_ID,
        status: stageId === 'ps_won' ? 'won' : stageId === 'ps_lost' ? 'lost' : 'open',
        createdAt: ago(between(2, 45) * DAY), updatedAt: ago(between(0.1, 9) * DAY),
      },
    });
  }
  console.log(`Deals: ${DEALS.length}`);

  const TASKS: [number, string, string, string, number][] = [
    [0, 'Measure Lakeshore exterior + stucco check', 'meeting', 'high', 1],
    [4, 'Send Unit 12B work order to Grace', 'email', 'high', 0],
    [23, 'Confirm Wed/Thu crew for College Ave condo', 'task', 'high', 0],
    [36, 'Ballpark phase 2 numbers for HOA board', 'email', 'medium', 2],
    [40, 'Saturday walk-through — Willow Glen scope compare', 'meeting', 'medium', 3],
    [14, 'Bring COI + lift certs to Bayline walk-through', 'task', 'medium', 2],
    [30, 'Schedule hallway touch-up hour', 'call', 'low', 4],
    [6, 'Line-item quote — Euclid Ave (cabinets separate)', 'email', 'high', 1],
    [12, 'Inspect back gate stain fade', 'task', 'low', -1],
    [33, 'Order zero-VOC nursery paint', 'task', 'medium', 5],
  ];
  for (let i = 0; i < TASKS.length; i++) {
    const [person, title, type, priority, dueInDays] = TASKS[i];
    await db.task.create({
      data: {
        id: `seed_tk_${i}`, workspaceId: WORKSPACE_ID, contactId: contactIds[person],
        title, type, priority,
        status: dueInDays < 0 ? 'overdue' : 'pending',
        dueDate: fromNow(dueInDays * DAY + between(8, 17) * HOUR),
        assigneeId: OWNER_ID, createdAt: ago(between(0.2, 6) * DAY),
      },
    });
  }
  console.log(`Tasks: ${TASKS.length}`);

  let msgCount = 0;
  for (let i = 0; i < THREADS.length; i++) {
    const [person, channel, subject, status, assigned, unread, messages] = THREADS[i];
    const last = messages[messages.length - 1];
    await db.conversation.create({
      data: {
        id: `seed_cv_${i}`, workspaceId: WORKSPACE_ID, contactId: contactIds[person],
        channel, subject, status, unreadCount: unread,
        assignedUserId: assigned ? OWNER_ID : null,
        snoozedUntil: status === 'snoozed' ? fromNow(between(1, 4) * DAY) : null,
        lastMessageAt: ago(last[2] * MIN),
        createdAt: ago(messages[0][2] * MIN), updatedAt: ago(last[2] * MIN),
      },
    });
    for (let j = 0; j < messages.length; j++) {
      const [direction, body, minutesAgo] = messages[j];
      await db.conversationMessage.create({
        data: {
          id: `seed_msg_${i}_${j}`, conversationId: `seed_cv_${i}`,
          sender: direction === 'inbound' ? 'contact' : 'user',
          body, direction, channel, status: direction === 'inbound' ? 'received' : 'sent',
          createdAt: ago(minutesAgo * MIN),
        },
      });
      msgCount++;
    }
  }
  console.log(`Conversations: ${THREADS.length} (${msgCount} messages)`);

  const ACTIVITIES: [number, string, string][] = [
    [0, 'call', 'Intro call — exterior scope and timeline'],
    [4, 'email', 'Sent Unit 12B turnover confirmation'],
    [9, 'meeting', 'Color sample review — White Dove selected'],
    [17, 'note', 'Board approved clubhouse repaint, weekdays only'],
    [40, 'email', 'Sent Willow Glen exterior estimate'],
    [45, 'note', 'Referred sister in Hayward for interior'],
    [14, 'email', 'Sent COI to Bayline procurement'],
    [23, 'call', 'Rush listing paint — photos Friday'],
  ];
  for (let i = 0; i < ACTIVITIES.length; i++) {
    const [person, type, title] = ACTIVITIES[i];
    await db.activity.create({
      data: {
        id: `seed_ac_${i}`, workspaceId: WORKSPACE_ID, contactId: contactIds[person],
        type, title, createdAt: ago(between(0.3, 14) * DAY),
      },
    });
  }

  const APPOINTMENTS: [number, string, number, string][] = [
    [0, 'Estimate — Lakeshore exterior', 1, '4180 Lakeshore Ave, Oakland'],
    [6, 'Walk-through — Euclid Ave listing', 1, '1214 Euclid Ave, Berkeley'],
    [33, 'Measure nursery + primary bedroom', 2, 'Redwood City'],
    [14, 'Bayline warehouse walk-through', 2, 'South San Francisco'],
    [40, 'Scope compare walk — Willow Glen', 3, 'Willow Glen, San Jose'],
    [4, 'Turnover paint start — Unit 12B', 4, '88 Bay Farm Rd, Oakland'],
  ];
  for (let i = 0; i < APPOINTMENTS.length; i++) {
    const [person, title, inDays, location] = APPOINTMENTS[i];
    const start = fromNow(inDays * DAY);
    start.setHours(9 + i, i % 2 ? 30 : 0, 0, 0);
    await db.appointment.create({
      data: {
        id: `seed_apt_${i}`, workspaceId: WORKSPACE_ID, contactId: contactIds[person],
        title, type: 'meeting', status: 'scheduled', location,
        startTime: start, endTime: new Date(start.getTime() + HOUR),
      },
    });
  }

  const TAGS: [string, string][] = [
    ['repeat-customer', '#2E9163'], ['referral', '#4A7CC9'], ['estimate-sent', '#A8740E'],
    ['follow-up', '#D95D43'], ['commercial', '#587A9B'], ['hoa', '#8574BA'],
    ['realtor', '#D94F7A'], ['warranty', '#64829E'], ['exterior', '#5B7A99'],
    ['interior', '#6E8199'],
  ];
  for (let i = 0; i < TAGS.length; i++) {
    await db.tag.upsert({
      where: { workspaceId_name: { workspaceId: WORKSPACE_ID, name: TAGS[i][0] } },
      update: { color: TAGS[i][1] },
      create: { id: `seed_tg_${i}`, workspaceId: WORKSPACE_ID, name: TAGS[i][0], color: TAGS[i][1] },
    });
  }

  const LISTS: [string, string][] = [
    ['Estimate follow-ups', JSON.stringify([{ field: 'tags', operator: 'contains', value: 'estimate-sent' }])],
    ['Repeat customers', JSON.stringify([{ field: 'tags', operator: 'contains', value: 'repeat-customer' }])],
    ['Commercial accounts', JSON.stringify([{ field: 'tags', operator: 'contains', value: 'commercial' }])],
  ];
  for (let i = 0; i < LISTS.length; i++) {
    await db.smartList.create({
      data: { id: `seed_sl_${i}`, workspaceId: WORKSPACE_ID, name: LISTS[i][0], filtersJson: LISTS[i][1] },
    });
  }

  console.log('\nSeed complete.');
  console.log(`   Workspace ID : ${WORKSPACE_ID}`);
  console.log(`   Owner ID     : ${OWNER_ID}`);
}

main()
  .catch((e) => { console.error('Seed failed:', e); process.exit(1); })
  .finally(() => db.$disconnect());

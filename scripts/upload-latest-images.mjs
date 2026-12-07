/**
 * Upload every photo in latest-images/Images by Page/ to Sanity and place it in its slot.
 * Every file replaces the image currently in its slot (README: "replace every image on the site").
 *
 *   tsx --env-file=.env scripts/upload-latest-images.mjs --dry-run   # check the mapping, no writes
 *   tsx --env-file=.env scripts/upload-latest-images.mjs             # upload + patch
 *
 * Every photo is resized to max 2000px and compressed before upload (under 100 KB; heroes under 250 KB).
 * Every target path is checked against the live document before anything is uploaded.
 * Alt text: "NEW (swap)" photos get alt text from their README section; the others keep the alt
 * that is already set (same picture, full-size copy).
 */

import { createClient } from '@sanity/client';
import { elRancheroSanityProjectId } from './lib/sanity-project.ts';
import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = join(ROOT, 'latest-images', 'Images by Page');
const DRY_RUN = process.argv.includes('--dry-run');
const CONCURRENCY = 4;

const TOKEN = process.env.SANITY_WRITE_TOKEN || process.env.SANITY_API_TOKEN;
if (!TOKEN) {
  console.error('Set SANITY_WRITE_TOKEN in .env (Editor token) before running this script.');
  process.exit(1);
}

const client = createClient({
  projectId: elRancheroSanityProjectId(process.env.SANITY_PROJECT_ID),
  dataset: process.env.SANITY_DATASET || 'production',
  apiVersion: '2026-09-15',
  useCdn: false,
  token: TOKEN,
});

// ─── Slot map: folder/file → [document _id, path inside the document] ───────
// Paths use Sanity's keyed-array syntax: blocks[_key=="abc"].image
const k = (field, key, rest = '') => `${field}[_key=="${key}"]${rest}`;

const EXPLICIT = {
  // Homepage (home/)
  'home/home__hero.jpg': ['singleton-homepage', 'heroImage'],
  'home/home__mexican-breakfast-every-day-from-7-am.jpg': ['singleton-homepage', 'breakfastImage'],
  'home/home__molcajete-our-signature-dish.jpg': ['singleton-homepage', k('favoritesDishes', 'kmvum2yhq5', '.image')],
  'home/home__tacos-birria.jpg': ['singleton-homepage', k('favoritesDishes', 'kmvum2yhq6', '.image')],
  'home/home__burritos.jpg': ['singleton-homepage', k('favoritesDishes', 'kmvum2yhq7', '.image')],
  'home/home__wahiawa-mexican-restaurant.jpg': ['singleton-homepage', k('locationsList', 'kmvum2yhq16', '.image')],
  'home/home__kapolei-mexican-restaurant-at-ka-makana-alii.jpg': [
    'singleton-homepage',
    k('locationsList', 'kmvum2yhq19', '.image'),
  ],
  'home/home__mexican-catering-for-gatherings-on-oahu.jpg': ['singleton-homepage', 'cateringImage'],
  'home/home__host-your-private-event-at-el-ranchero-kapole.jpg': ['singleton-homepage', 'privateEventsImage'],

  // Menu hub (menu/)
  'menu/menu__hero.jpg': ['singleton-menu-hub', 'heroImage'],
  'menu/menu__breakfast-every-day-starting-at-7-am.jpg': ['singleton-menu-hub', 'breakfastImage'],
  'menu/menu__breakfast.jpg': ['menuCategory-breakfast', 'image'],
  'menu/menu__burritos.jpg': ['menuCategory-burritos', 'image'],
  'menu/menu__tacos-birria.jpg': ['menuCategory-tacos', 'image'],
  'menu/menu__entrees-fajitas.jpg': ['menuCategory-entrees', 'image'],
  'menu/menu__quesadillas-nachos.jpg': ['menuCategory-quesadillas-nachos', 'image'],
  'menu/menu__specials.jpg': ['menuCategory-specials', 'image'],
  'menu/menu__appetizers-sides.jpg': ['menuCategory-appetizers-sides', 'image'],
  'menu/menu__kids-menu.jpg': ['menuCategory-kids', 'image'],
  'menu/menu__drinks-margaritas.jpg': ['menuCategory-drinks', 'image'],
  'menu/menu__molcajete.jpg': ['singleton-menu-hub', k('featuredDishes', 'kmvuml38m1', '.image')],
  'menu/menu__taco.jpg': ['singleton-menu-hub', k('featuredDishes', 'kmvuml38m2', '.image')],
  'menu/menu__california-burrito.jpg': ['singleton-menu-hub', k('featuredDishes', 'kmvuml38m3', '.image')],

  // Shared "Explore More of Our Menu" tiles (00-shared/)
  '00-shared/menu-tile__burritos.jpg': ['menuCategory-burritos', 'exploreMoreImage'],
  '00-shared/menu-tile__tacos-birria.jpg': ['menuCategory-tacos', 'exploreMoreImage'],
  '00-shared/menu-tile__entrees-fajitas.jpg': ['menuCategory-entrees', 'exploreMoreImage'],
  '00-shared/menu-tile__quesadillas-nachos.jpg': ['menuCategory-quesadillas-nachos', 'exploreMoreImage'],
  '00-shared/menu-tile__specials.jpg': ['menuCategory-specials', 'exploreMoreImage'],
  '00-shared/menu-tile__appetizers-sides.jpg': ['menuCategory-appetizers-sides', 'exploreMoreImage'],
  '00-shared/menu-tile__kids-menu.jpg': ['menuCategory-kids', 'exploreMoreImage'],
  '00-shared/menu-tile__drinks-margaritas.jpg': ['menuCategory-drinks', 'exploreMoreImage'],
  '00-shared/menu-tile__breakfast.jpg': ['menuCategory-breakfast', 'exploreMoreImage'],
  // "More Catering Options" card, used on all four catering sub-pages
  '00-shared/catering__more-catering-options.jpg': [
    ['catering-page-corporate', k('blocks', 'kmvumwxie102', '.image')],
    ['catering-page-large-groups', k('blocks', 'kmvumx1sc189', '.image')],
    ['catering-page-parties', k('blocks', 'kmvumwzj3148', '.image')],
    ['catering-page-taco-bar', k('blocks', 'kmvumwvbe65', '.image')],
  ],

  // Catering home (catering/)
  'catering/catering__hero.jpg': ['singleton-catering', 'heroImage'],
  'catering/catering__tacos.jpg': ['singleton-catering', k('favoritesItems', 'kmvumwsof0', '.image')],
  'catering/catering__burritos.jpg': ['singleton-catering', k('favoritesItems', 'kmvumwsof1', '.image')],
  'catering/catering__mexican-favorites.jpg': ['singleton-catering', k('favoritesItems', 'kmvumwsof2', '.image')],
  'catering/catering__sides-more.jpg': ['singleton-catering', k('favoritesItems', 'kmvumwsof3', '.image')],
  'catering/catering__bring-ranchero-style-to-your-next-gathering.jpg': ['singleton-catering', 'occasionsImage'],
  'catering/catering__why-cater-with-taqueria-el-ranchero.jpg': ['singleton-catering', 'whyImage'],
  'catering/catering__planning-your-catering-order.jpg': ['singleton-catering', 'planningImage'],
  'catering/catering__explore-the-el-ranchero-menu.jpg': ['singleton-catering', 'exploreImage'],

  // Catering sub-pages
  'catering-corporate/catering-corporate__hero.jpg': ['catering-page-corporate', 'heroImage'],
  'catering-corporate/catering-corporate__office-lunch-catering.jpg': [
    'catering-page-corporate',
    k('blocks', 'kmvumwxie75', '.image'),
  ],
  'catering-corporate/catering-corporate__catering-for-meetings-workplace-gatherings.jpg': [
    'catering-page-corporate',
    k('blocks', 'kmvumwxie87', '.image'),
  ],
  'catering-corporate/catering-corporate__catering-that-fits-your-workday.jpg': [
    'catering-page-corporate',
    k('blocks', 'kmvumwxie97', '.image'),
  ],
  'catering-large-groups/catering-large-groups__hero.jpg': ['catering-page-large-groups', 'heroImage'],
  'catering-large-groups/catering-large-groups__feeding-a-bigger-crowd.jpg': [
    'catering-page-large-groups',
    k('blocks', 'kmvumx1sc161', '.image'),
  ],
  'catering-large-groups/catering-large-groups__choosing-food-for-a-large-group.jpg': [
    'catering-page-large-groups',
    k('blocks', 'kmvumx1sc166', '.image'),
  ],
  'catering-large-groups/catering-large-groups__need-a-space-for-your-gathering.jpg': [
    'catering-page-large-groups',
    k('blocks', 'kmvumx1sc179', '.image'),
  ],
  'catering-parties/catering-parties__hero.jpg': ['catering-page-parties', 'heroImage'],
  'catering-parties/catering-parties__birthday-party-catering.jpg': [
    'catering-page-parties',
    k('blocks', 'kmvumwzj3112', '.image'),
  ],
  'catering-parties/catering-parties__graduation-party-catering.jpg': [
    'catering-page-parties',
    k('blocks', 'kmvumwzj3120', '.image'),
  ],
  'catering-parties/catering-parties__baby-shower-catering.jpg': [
    'catering-page-parties',
    k('blocks', 'kmvumwzj3125', '.image'),
  ],
  'catering-parties/catering-parties__family-party-catering.jpg': [
    'catering-page-parties',
    k('blocks', 'kmvumwzj3135', '.image'),
  ],
  'catering-parties/catering-parties__sports-team-catering.jpg': [
    'catering-page-parties',
    k('blocks', 'kmvumwzj3143', '.image'),
  ],
  'catering-taco-bar/catering-taco-bar__hero.jpg': ['catering-page-taco-bar', 'heroImage'],
  'catering-taco-bar/catering-taco-bar__our-taco-bar-catering.jpg': [
    'catering-page-taco-bar',
    k('blocks', 'kmvumwvbe48', '.image'),
  ],
  'catering-taco-bar/catering-taco-bar__planning-your-taco-bar-catering.jpg': [
    'catering-page-taco-bar',
    k('blocks', 'kmvumwvbe60', '.image'),
  ],

  // Events home (events/)
  'events/events__hero.jpg': ['singleton-events', 'heroImage'],
  'events/events__instagram-tile-1.jpg': ['singleton-events', k('instagramTiles', 'tile0')],
  'events/events__instagram-tile-2.jpg': ['singleton-events', k('instagramTiles', 'tile1')],
  'events/events__instagram-tile-3.jpg': ['singleton-events', k('instagramTiles', 'tile2')],
  'events/events__instagram-tile-4.jpg': ['singleton-events', k('instagramTiles', 'tile3')],
  'events/events__instagram-tile-5.jpg': ['singleton-events', k('instagramTiles', 'tile4')],
  'events/events__instagram-tile-6.jpg': ['singleton-events', k('instagramTiles', 'tile5')],
  'events/events__next-headline-concert.jpg': ['singleton-events', k('blocks', 'kmvun2l8k8', '.image')],
  'events/events__friday-promoter-nights.jpg': ['singleton-events', k('blocks', 'kmvun2l8k14', '.image')],
  'events/events__private-gatherings-catering.jpg': ['singleton-events', k('blocks', 'kmvun2l8k19', '.image')],

  // Events sub-pages
  'events-taco-tuesday/events-taco-tuesday__hero.jpg': ['events-page-taco-tuesday', 'heroImage'],
  'events-taco-tuesday/events-taco-tuesday__good-tacos-make-a-good-tuesday.jpg': [
    'events-page-taco-tuesday',
    k('blocks', 'kmvun2nrx36', '.image'),
  ],
  'events-karaoke-wednesday/events-karaoke-wednesday__hero.jpg': ['events-page-karaoke-wednesday', 'heroImage'],
  'events-karaoke-wednesday/events-karaoke-wednesday__pick-your-song-and-grab-the-mic.jpg': [
    'events-page-karaoke-wednesday',
    k('blocks', 'kmvun2ql952', '.image'),
  ],
  'events-latin-night/events-latin-night__hero.jpg': ['events-page-latin-night', 'heroImage'],
  'events-latin-night/events-latin-night__keep-the-night-going-with-tacos.jpg': [
    'events-page-latin-night',
    k('blocks', 'kmvun2ss867', '.image'),
  ],
  'events-concerts/events-concerts__hero.jpg': ['events-page-concerts', 'heroImage'],
  'events-concerts/events-concerts__the-next-el-ranchero-concert.jpg': [
    'events-page-concerts',
    k('blocks', 'kmvun2uwl75', '.image'),
  ],
  'events-concerts/events-concerts__a-full-night-of-live-music.jpg': [
    'events-page-concerts',
    k('blocks', 'kmvun2uwl81', '.image'),
  ],
  'events-concerts/events-concerts__plan-your-concert-night.jpg': [
    'events-page-concerts',
    k('blocks', 'kmvun2uwl86', '.image'),
  ],
  'events-event-space-rental/events-event-space-rental__hero.jpg': ['events-page-event-space-rental', 'heroImage'],
  'events-event-space-rental/events-event-space-rental__a-place-for-your-next-gathering.jpg': [
    'events-page-event-space-rental',
    k('blocks', 'kmvun2wzz91', '.image'),
  ],
  'events-event-space-rental/events-event-space-rental__event-space-features.jpg': [
    'events-page-event-space-rental',
    k('blocks', 'kmvun2wzz96', '.image'),
  ],

  // Locations hub (locations/)
  'locations/locations__hero.jpg': ['singleton-locations', 'heroImage'],
  'locations/locations__taqueria-el-ranchero-wahiawa.jpg': ['singleton-locations', k('cards', 'kmvun8kj80', '.image')],
  'locations/locations__taqueria-el-ranchero-kapolei.jpg': ['singleton-locations', k('cards', 'kmvun8kj94', '.image')],
  'locations/locations__the-same-mexican-menu-at-both-locations.jpg': [
    'singleton-locations',
    k('blocks', 'kmvun8kj98', '.image'),
  ],
  'locations/locations__planning-a-group-meal.jpg': ['singleton-locations', k('blocks', 'kmvun8kj916', '.image')],

  // Wahiawa location page
  'locations-wahiawa/locations-wahiawa__hero.jpg': ['locations-page-wahiawa', 'heroImage'],
  'locations-wahiawa/locations-wahiawa__ranchero-style-mexican-food-in-wahiawa.jpg': [
    'locations-page-wahiawa',
    k('blocks', 'kmvun8mui30', '.image'),
  ],
  'locations-wahiawa/locations-wahiawa__tacos.jpg': [
    'locations-page-wahiawa',
    k('blocks', 'kmvun8muj44', '.' + k('items', 'kmvun8muj45', '.image')),
  ],
  'locations-wahiawa/locations-wahiawa__california-burrito.jpg': [
    'locations-page-wahiawa',
    k('blocks', 'kmvun8muj44', '.' + k('items', 'kmvun8muj46', '.image')),
  ],
  'locations-wahiawa/locations-wahiawa__birria.jpg': [
    'locations-page-wahiawa',
    k('blocks', 'kmvun8muj44', '.' + k('items', 'kmvun8muj47', '.image')),
  ],
  'locations-wahiawa/locations-wahiawa__quesadillas.jpg': [
    'locations-page-wahiawa',
    k('blocks', 'kmvun8muj44', '.' + k('items', 'kmvun8muj48', '.image')),
  ],
  'locations-wahiawa/locations-wahiawa__mexican-plates.jpg': [
    'locations-page-wahiawa',
    k('blocks', 'kmvun8muj44', '.' + k('items', 'kmvun8muj49', '.image')),
  ],
  'locations-wahiawa/locations-wahiawa__start-your-morning-ranchero-style.jpg': [
    'locations-page-wahiawa',
    k('blocks', 'kmvun8muj50', '.image'),
  ],
  'locations-wahiawa/locations-wahiawa__mexican-catering-in-wahiawa.jpg': [
    'locations-page-wahiawa',
    k('blocks', 'kmvun8muj64', '.image'),
  ],

  // Kapolei location page
  'locations-kapolei/locations-kapolei__hero.jpg': ['locations-page-kapolei', 'heroImage'],
  'locations-kapolei/locations-kapolei__ranchero-style-mexican-food-in-kapolei.jpg': [
    'locations-page-kapolei',
    k('blocks', 'kmvun8p8x105', '.image'),
  ],
  'locations-kapolei/locations-kapolei__why-visit-taqueria-el-ranchero-kapolei.jpg': [
    'locations-page-kapolei',
    k('blocks', 'kmvun8p8x110', '.image'),
  ],
  'locations-kapolei/locations-kapolei__tacos.jpg': [
    'locations-page-kapolei',
    k('blocks', 'kmvun8p8x117', '.' + k('items', 'kmvun8p8x118', '.image')),
  ],
  'locations-kapolei/locations-kapolei__california-burrito.jpg': [
    'locations-page-kapolei',
    k('blocks', 'kmvun8p8x117', '.' + k('items', 'kmvun8p8x119', '.image')),
  ],
  'locations-kapolei/locations-kapolei__birria.jpg': [
    'locations-page-kapolei',
    k('blocks', 'kmvun8p8x117', '.' + k('items', 'kmvun8p8x120', '.image')),
  ],
  'locations-kapolei/locations-kapolei__quesadillas.jpg': [
    'locations-page-kapolei',
    k('blocks', 'kmvun8p8x117', '.' + k('items', 'kmvun8p8x121', '.image')),
  ],
  'locations-kapolei/locations-kapolei__mexican-plates.jpg': [
    'locations-page-kapolei',
    k('blocks', 'kmvun8p8x117', '.' + k('items', 'kmvun8p8x122', '.image')),
  ],
  'locations-kapolei/locations-kapolei__start-your-morning-ranchero-style.jpg': [
    'locations-page-kapolei',
    k('blocks', 'kmvun8p8x123', '.image'),
  ],
  'locations-kapolei/locations-kapolei__find-us-at-ka-makana-alii.jpg': [
    'locations-page-kapolei',
    k('blocks', 'kmvun8p8x131', '.image'),
  ],
  'locations-kapolei/locations-kapolei__mexican-catering-in-kapolei.jpg': [
    'locations-page-kapolei',
    k('blocks', 'kmvun8p8x137', '.image'),
  ],
  'locations-kapolei/locations-kapolei__events-at-el-ranchero-kapolei.jpg': [
    'locations-page-kapolei',
    k('blocks', 'kmvun8p8x143', '.image'),
  ],

  // About (about/)
  'about/about__hero.jpg': ['singleton-about', 'heroImage'],
  'about/about__our-story.jpg': ['singleton-about', k('blocks', 'kmvunaxta0', '.image')],
  'about/about__ranchero-style.jpg': ['singleton-about', k('blocks', 'kmvunaxta13', '.image')],
  'about/about__made-fresh-daily.jpg': ['singleton-about', k('blocks', 'kmvunaxta23', '.image')],
  'about/about__the-murals.jpg': ['singleton-about', k('blocks', 'kmvunaxta37', '.image')],
  'about/about__a-gathering-place-for-the-community.jpg': ['singleton-about', k('blocks', 'kmvunaxta44', '.image')],

  // Order online (order-online/)
  'order-online/order-online__wahiawa.jpg': ['singleton-order-online', k('cards', 'kmvunmplr4', '.image')],
  'order-online/order-online__kapolei.jpg': ['singleton-order-online', k('cards', 'kmvunmplr7', '.image')],

  // Reviews (reviews/)
  'reviews/reviews__hero.jpg': ['singleton-reviews', 'heroImage'],

  // Menu pages: photos that are not menu items
  'menu-breakfast/menu-breakfast__breakfast-for-takeout-or-a-sit-down-meal.jpg': [
    'menu-page-breakfast',
    k('blocks', 'kmvuml5wb6', '.image'),
  ],
  'menu-drinks/menu-drinks__bar-kitchen-hours.jpg': ['menu-page-drinks', k('blocks', 'kmvumlpaz34', '.image')],
  'menu-appetizers-sides/menu-appetizers-sides__add-ons-for-your-order.jpg': [
    'menu-page-appetizers-sides',
    k('blocks', 'kmvumlkhj28', '.image'),
  ],
  'menu-entrees/menu-entrees__molcajete-our-signature-dish.jpg': [
    'menu-page-entrees',
    k('blocks', 'kmvumlda316', '.image'),
  ],
};

// Menu item photos follow the file name: menu-<cat>__<slug>.jpg → menuItem-<cat>-<slug>.photo.
// Each menu sub-page's "hero" file is that page's heroImage.
const MENU_PAGE_CATS = [
  'breakfast',
  'burritos',
  'tacos',
  'entrees',
  'quesadillas-nachos',
  'specials',
  'appetizers-sides',
  'kids',
  'drinks',
];

function slotFor(rel) {
  if (EXPLICIT[rel]) return EXPLICIT[rel];
  const m = rel.match(/^menu-([a-z-]+)\/menu-\1__([a-z0-9-]+)\.jpg$/);
  if (m && MENU_PAGE_CATS.includes(m[1])) {
    if (m[2] === 'hero') return [`menu-page-${m[1]}`, 'heroImage'];
    return [`menuItem-${m[1]}-${m[2]}`, 'photo'];
  }
  return null;
}

// ─── README: alt text + swap/keep status per file ───────────────────────────
const readme = new Map();
const README_PATH = join(SOURCE, 'README.txt');
for (const line of readFileSync(README_PATH, 'utf8').split('\n')) {
  const m = line.match(/^([\w.-]+\.jpg) \| page: .*? \| section: (.*?) \| box: \w+ \| (.+)$/);
  if (m) readme.set(m[1], { section: m[2].trim(), swap: /^NEW/.test(m[3].trim()) });
}

function altFor(file, existingAlt) {
  const info = readme.get(file);
  const section = info?.section || '';
  const name = (section.split('>').pop() || '').trim() || basename(file, '.jpg');
  const generated = /El Ranchero|Taqueria/i.test(name) ? name : `${name} at Taqueria El Ranchero`;
  if (info?.swap || !existingAlt) return generated;
  return existingAlt;
}

// ─── Walk the source folder ─────────────────────────────────────────────────
const photos = [];
for (const folder of readdirSync(SOURCE, { withFileTypes: true })) {
  if (!folder.isDirectory()) continue;
  for (const file of readdirSync(join(SOURCE, folder.name))) {
    if (/\.jpe?g$/i.test(file)) photos.push(`${folder.name}/${file}`);
  }
}
const onDisk = new Set(photos);

// ─── Build targets and validate each against the live document ──────────────
function resolvePath(doc, path) {
  // Returns { node, ok } — ok=false if a keyed element is missing.
  let node = doc;
  for (const seg of path.split('.')) {
    const m = seg.match(/^([A-Za-z0-9_]+)(?:\[_key=="([^"]+)"\])?$/);
    node = node?.[m[1]];
    if (m[2] !== undefined) {
      const found = Array.isArray(node) ? node.find((item) => item?._key === m[2]) : undefined;
      if (!found) return { node: undefined, ok: false };
      node = found;
    }
  }
  return { node, ok: true };
}

const problems = [];
const targets = []; // { file, docId, path, existingAlt }
const docs = new Map();

for (const rel of photos) {
  const slot = slotFor(rel);
  if (!slot) {
    problems.push(`no slot for ${rel}`);
    continue;
  }
  const list = Array.isArray(slot[0]) ? slot : [slot];
  for (const [docId, path] of list) {
    if (!docs.has(docId)) docs.set(docId, await client.getDocument(docId));
    const doc = docs.get(docId);
    if (!doc) {
      problems.push(`${rel} → ${docId} does not exist`);
      continue;
    }
    const { node, ok } = resolvePath(doc, path);
    if (!ok) {
      problems.push(`${rel} → ${docId} ${path}: keyed item not found`);
      continue;
    }
    const existingAlt = node?.alt;
    targets.push({ rel, docId, path, existingAlt });
  }
}

for (const name of readme.keys()) {
  if (!photos.some((p) => p.endsWith(`/${name}`))) problems.push(`README lists ${name} but file is missing`);
}

// ─── Report ─────────────────────────────────────────────────────────────────
console.log(`\nEl Ranchero — latest images → Sanity${DRY_RUN ? ' (dry run)' : ''}\n`);
console.log(`Photos on disk: ${photos.length}   Slots: ${targets.length}   Documents: ${docs.size}`);
for (const t of targets) {
  const mark = readme.get(basename(t.rel))?.swap ? 'NEW ' : 'same';
  console.log(`  ${mark}  ${t.rel.padEnd(78)} → ${t.docId} ${t.path}`);
}
if (problems.length) {
  console.log('\nProblems (fix before running):');
  for (const p of problems) console.log(`  ✗ ${p}`);
  process.exit(1);
}
const unplaced = photos.filter((p) => !targets.some((t) => t.rel === p));
if (unplaced.length) {
  console.log('\nPhotos with no slot:');
  for (const p of unplaced) console.log(`  - ${p}`);
  process.exit(1);
}
console.log('\nEvery photo maps to a live slot.');

if (DRY_RUN) {
  console.log('\nDry run — nothing uploaded or changed.\n');
  process.exit(0);
}

// ─── Upload each file once, then patch its slots ────────────────────────────
const assetByHash = new Map();
const assetByFile = new Map();

// Project image rule: max 2000px, under 100 KB (hero under 250 KB). Originals are 5–14 MB.
const MAX_BYTES = 100 * 1024;
const HERO_MAX_BYTES = 250 * 1024;
const MAX_SIDES = [2000, 1800, 1600, 1400, 1200];
const QUALITIES = [82, 76, 70, 64, 58, 52, 46, 40, 34];

async function shrink(path, maxBytes) {
  const base = await sharp(readFileSync(path))
    .rotate()
    .resize({ width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 92 })
    .toBuffer();
  let last = base;
  for (const side of MAX_SIDES) {
    const sized =
      side === 2000
        ? base
        : await sharp(base).resize({ width: side, height: side, fit: 'inside', withoutEnlargement: true }).toBuffer();
    for (const quality of QUALITIES) {
      const out = await sharp(sized).jpeg({ quality, mozjpeg: true, progressive: true }).toBuffer();
      last = out;
      if (out.length <= maxBytes) return out;
    }
  }
  console.warn(`  !  ${basename(path)} still ${(last.length / 1024).toFixed(0)} KB at smallest size`);
  return last;
}

async function uploadOnce(rel, maxBytes) {
  if (assetByFile.has(rel)) return assetByFile.get(rel);
  const path = join(SOURCE, rel);
  const buffer = await shrink(path, maxBytes);
  const hash = createHash('sha1').update(buffer).digest('hex');
  let assetId = assetByHash.get(hash);
  if (!assetId) {
    const asset = await client.assets.upload('image', buffer, {
      filename: basename(path),
      contentType: 'image/jpeg',
    });
    assetId = asset._id;
    assetByHash.set(hash, assetId);
  }
  assetByFile.set(rel, assetId);
  return assetId;
}

const files = [...new Set(targets.map((t) => t.rel))];
let next = 0;
const worker = async () => {
  while (next < files.length) {
    const rel = files[next++];
    const sizeMb = (statSync(join(SOURCE, rel)).size / 1e6).toFixed(1);
    const isHero = targets.some((t) => t.rel === rel && t.path === 'heroImage');
    const id = await uploadOnce(rel, isHero ? HERO_MAX_BYTES : MAX_BYTES);
    process.stdout.write(`  ↑  ${rel} (original ${sizeMb} MB) → ${id}\n`);
  }
};
await Promise.all(Array.from({ length: CONCURRENCY }, worker));

const patches = new Map(); // docId → { path: imageValue }
for (const t of targets) {
  const assetId = assetByFile.get(t.rel);
  const value = {
    _type: 'image',
    asset: { _type: 'reference', _ref: assetId },
    alt: altFor(basename(t.rel), t.existingAlt),
  };
  // Writing a keyed array element directly replaces it, so keep its _key (e.g. instagramTiles).
  const elementKey = t.path.match(/\]$/) ? t.path.match(/_key=="([^"]+)"\]$/)?.[1] : undefined;
  if (elementKey) value._key = elementKey;
  if (!patches.has(t.docId)) patches.set(t.docId, {});
  patches.get(t.docId)[t.path] = value;
}

for (const [docId, set] of patches) {
  await client.patch(docId).set(set).commit();
  console.log(`  ✓  ${docId} (${Object.keys(set).length} slots)`);
}

console.log(
  `\nDone — ${targets.length} slots updated from ${files.length} photos (${assetByHash.size} unique files).\n`
);

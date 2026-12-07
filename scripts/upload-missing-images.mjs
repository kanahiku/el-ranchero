/**
 * Upload the "Missing Images" batch (new-imgs/El Ranchero - Missing Images/) to Sanity.
 * Images go to the Sanity CDN only — nothing is copied into the codebase.
 *
 *   npm run upload:missing-images            # fills empty fields only
 *   npm run upload:missing-images -- --force # overwrites fields that already have an image
 *
 * Slots listed as NEEDS ASSET in _Missing_Images_Manifest.csv have no file yet and are skipped.
 */

import { createClient } from '@sanity/client';
import { elRancheroSanityProjectId } from './lib/sanity-project.ts';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = join(ROOT, 'new-imgs', 'El Ranchero - Missing Images');
const FORCE = process.argv.includes('--force');

const TOKEN = process.env.SANITY_WRITE_TOKEN;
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

const B = 'Menu - Breakfast/Explore Our Breakfast Menu';
const burritoDir = 'Menu - Burritos/Explore Our Burritos';
const kidsDir = 'Menu - Kids/Explore Our Kids Menu';

// [menuItem _id, file, alt, upgrade?]  — upgrade = replace an existing lower-res photo
const ITEMS = [
  ['menuItem-breakfast-breakfast-taco', `${B}/Breakfast_Taco.jpg`, 'Breakfast taco with eggs'],
  ['menuItem-breakfast-huevos-rancheros', `${B}/Huevos_Rancheros.jpg`, 'Huevos rancheros plate'],
  ['menuItem-breakfast-el-americano', `${B}/El_Americano.jpg`, 'Eggs, bacon and potatoes'],
  ['menuItem-breakfast-breakfast-burrito', `${B}/UPGRADE_Breakfast_Burrito.jpg`, 'Breakfast burrito', true],
  ['menuItem-breakfast-huevos-con-chorizo', `${B}/UPGRADE_Huevos_con_Chorizo.jpg`, 'Huevos con chorizo', true],
  ['menuItem-burritos-nino-burrito', `${burritoDir}/Nino_Burrito.jpg`, 'Niño burrito with rice, beans and cheese'],
  ['menuItem-kids-nino-burrito', `${kidsDir}/Nino_Burrito.jpg`, 'Niño burrito with rice, beans and cheese'],
  [
    'menuItem-tacos-veggie-taco',
    'Menu - Tacos & Birria/Explore Our Tacos/Veggie_Taco.jpg',
    'Veggie taco with black beans, lettuce and sour cream',
  ],
  [
    'menuItem-quesadillas-nachos-veggie-quesadilla',
    'Menu - Quesadillas & Nachos/Explore Our Quesadillas/Veggie_Quesadilla.jpg',
    'Veggie quesadilla with peppers, mushrooms and cheese',
  ],
  [
    'menuItem-entrees-chile-verde',
    'Menu - Entrees & Fajitas/Explore Our Entrees & Fajitas/Chile_Verde.jpg',
    'Chile verde pork in tomatillo sauce',
  ],
  [
    'menuItem-drinks-taqueria-el-ranchero-black-diamond-margarita',
    'Menu - Drinks & Margaritas/Signature Margaritas/Black_Diamond_Margarita.jpg',
    'Black Diamond margarita made with Maestro Dobel',
  ],
];

const assetCache = new Map();

async function uploadAsset(path) {
  const hash = createHash('sha1').update(readFileSync(path)).digest('hex');
  if (assetCache.has(hash)) return assetCache.get(hash);
  const asset = await client.assets.upload('image', createReadStream(path), {
    filename: basename(path),
    contentType: 'image/jpeg',
  });
  assetCache.set(hash, asset._id);
  return asset._id;
}

const BURRITO_ALT = 'California Burrito with fries, cheese and sour cream';
const tileDir = 'Events/The Latest from @rancheroevents';

// [singleton _id, [[file, field, alt], …]]
const SINGLETONS = [
  [
    'singleton-events',
    [
      ['Events - Live Concerts/Hero/Hero.jpg', 'concertsHeroImage', 'Band performing at El Ranchero'],
      ['Events - Karaoke Wednesday/Hero/Hero.jpg', 'karaokeHeroImage', 'Karaoke Wednesday at El Ranchero'],
      ['Events - Latin Night/Hero/Hero.jpg', 'latinNightHeroImage', 'Latin Night sign at El Ranchero'],
      [`${tileDir}/Instagram_Tile_1_Live_Band.jpg`, 'instagramTile1Image', 'Live band performing'],
      [`${tileDir}/Instagram_Tile_2_Concert_Crowd.jpg`, 'instagramTile2Image', 'Concert crowd'],
      [`${tileDir}/Instagram_Tile_3_Birria_Dip.jpg`, 'instagramTile3Image', 'Birria taco dipped in consomé'],
      [`${tileDir}/Instagram_Tile_4_Michelada_and_Margarita.jpg`, 'instagramTile4Image', 'Michelada and margarita'],
      [`${tileDir}/Instagram_Tile_5_Holiday_Cocktail.jpg`, 'instagramTile5Image', 'Holiday cocktail'],
      [`${tileDir}/Instagram_Tile_6_Outdoor_Mural.jpg`, 'instagramTile6Image', 'Outdoor mural at El Ranchero'],
    ],
  ],
  ['singleton-about', [['About/The Murals/The_Murals.jpg', 'muralsImage', 'Chalk mural inside Taqueria El Ranchero']]],
  [
    'singleton-menu-pages',
    [
      ['Menu - Appetizers & Sides/Hero/Hero.jpg', 'appetizersSidesHeroImage', 'Chips, guacamole and salsas'],
      ['Menu/Featured Dishes From Our Menu/California_Burrito.jpg', 'featuredCaliforniaBurritoImage', BURRITO_ALT],
    ],
  ],
  [
    'singleton-locations',
    [
      ['Locations - Wahiawa/Wahiawa Favorites/California_Burrito.jpg', 'wahiawaBurritoImage', BURRITO_ALT],
      ['Locations - Kapolei/Kapolei Favorites/California_Burrito.jpg', 'kapoleiBurritoImage', BURRITO_ALT],
    ],
  ],
];

let set = 0;
let kept = 0;

for (const [id, slots] of SINGLETONS) {
  const patch = {};
  for (const [rel, field, alt] of slots) {
    const path = join(SOURCE, rel);
    if (!existsSync(path)) {
      console.warn(`  !  ${rel} not found`);
      continue;
    }
    const assetId = await uploadAsset(path);
    patch[field] = { _type: 'image', asset: { _type: 'reference', _ref: assetId }, alt };
  }
  await client.patch(id).set(patch).commit();
  set += Object.keys(patch).length;
  console.log(`  ✓  ${id} ${Object.keys(patch).length}`);
}

// Menu items — new photos replace whatever is there (fresh client photos supersede old ones).
ITEMS.unshift(['menuItem-burritos-california-burrito', `${burritoDir}/California_Burrito.jpg`, BURRITO_ALT, true]);

for (const [id, rel, alt, upgrade] of ITEMS) {
  const path = join(SOURCE, rel);
  if (!existsSync(path)) {
    console.warn(`  !  ${rel} not found — ${id} skipped`);
    continue;
  }
  const existing = await client.getDocument(id);
  if (!existing) {
    console.warn(`  !  ${id} does not exist — skipped`);
    continue;
  }
  if (!FORCE && !upgrade && existing.photo?.asset?._ref) {
    kept++;
    continue;
  }
  const assetId = await uploadAsset(path);
  await client
    .patch(id)
    .set({ photo: { _type: 'image', asset: { _type: 'reference', _ref: assetId }, alt } })
    .commit();
  set++;
  console.log(`  ✓  ${id}`);
}

console.log(`\nDone — ${set} photos set, ${kept} kept, ${assetCache.size} unique assets.\n`);

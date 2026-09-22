#!/usr/bin/env node
/*
 * Regenerates data/iso-lookup.json.
 *
 *   node tools/build-data.js
 *
 * Needs the source datasets, which are NOT committed (they are large and only
 * used here). Install them first, from the repo root:
 *
 *   npm run data:setup
 *
 * Produces data/iso-lookup.json: ISO 3166-1 numeric -> alpha-3 + display name.
 * world-atlas identifies countries by NUMERIC id ("620"), not alpha-3, so
 * every join in the app goes through this file.
 *
 * data/places.json is hand-maintained and is never written by this script.
 */

const fs = require("fs");
const path = require("path");

const OUT = path.join(__dirname, "..", "data");

function load(mod, what) {
  try {
    return require(mod);
  } catch (e) {
    console.error(`\nMissing dataset: ${mod} (${what})`);
    console.error("Install the sources first:\n");
    console.error("  npm run data:setup\n");
    process.exit(1);
  }
}

// 50m, matching WORLD_URL in js/map.js. It carries more geometries than
// 110m, so a lookup built from the coarser file would miss some of them.
const topo = load("world-atlas/countries-50m.json", "country geometry");
const countries = load("world-countries/countries.json", "ISO codes");

/* ---------- iso-lookup.json ---------- */

// Keyed by the numeric id exactly as world-atlas writes it, so the join in
// js/map.js is a plain property read with no coercion.
const byNumeric = {};
for (const c of countries) {
  if (!c.ccn3) continue;
  byNumeric[c.ccn3] = { iso3: c.cca3, name: c.name.common };
}

// Natural Earth draws a few territories that ISO 3166-1 does not code. They
// arrive with no usable `id`, so key them by the name Natural Earth uses and
// give them the user-assigned alpha-3 that is conventional for each. Without
// this they are simply untintable.
const UNCODED = {
  "N. Cyprus": "CYN",
  "Somaliland": "SOL",
  "Kosovo": "XKX",
  "W. Sahara": "ESH"
};

const geoms = topo.objects.countries.geometries;
const synthesised = [];
for (const g of geoms) {
  const id = String(g.id);
  if (byNumeric[id]) continue;
  const name = (g.properties && g.properties.name) || null;
  const iso3 = name && UNCODED[name];
  if (!iso3) {
    console.error(`FATAL: uncoded geometry with no mapping: id=${id} name=${name}`);
    console.error("Add it to the UNCODED table above.");
    process.exit(1);
  }
  byNumeric[id] = { iso3, name };
  synthesised.push(`${name} -> ${iso3}`);
}

// The reverse direction is what the app actually needs most: iso3 -> numeric.
const lookup = {
  // Written as two maps so neither side needs a linear scan at runtime.
  numericToIso3: {},
  iso3ToNumeric: {},
  names: {}
};
for (const [num, rec] of Object.entries(byNumeric)) {
  lookup.numericToIso3[num] = rec.iso3;
  lookup.iso3ToNumeric[rec.iso3] = num;
  lookup.names[rec.iso3] = rec.name;
}

// Hard assertion: every geometry in the map must resolve to an alpha-3.
const missing = geoms.filter(g => !lookup.numericToIso3[String(g.id)]);
if (missing.length) {
  console.error("FATAL: geometries with no alpha-3:", missing.map(g => g.id));
  process.exit(1);
}

fs.writeFileSync(path.join(OUT, "iso-lookup.json"), JSON.stringify(lookup) + "\n");
console.log(
  `iso-lookup.json  ${geoms.length} geometries, all resolved` +
  (synthesised.length ? ` (uncoded: ${synthesised.join(", ")})` : "")
);

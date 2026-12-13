#!/usr/bin/env node
/**
 * Compiles Uganda's administrative units, region down to village, into the
 * files the API serves from api/data/geo/uganda/.
 *
 *   node scripts/build-gazetteer.mjs --source /path/to/uganda
 *
 * --source is a checkout of https://github.com/kakandemanwell/uganda (the
 * `uganda-locale` dataset). The npm release of that package stops at parish
 * and ships partial outlines, so the repository is the input, not the package:
 * its dist/ holds the village CSV and near-complete sub-county and parish
 * boundaries.
 *
 * What it writes:
 *
 *   gazetteer.json.gz          every unit with parent, kind, inner point, bounds
 *   boundaries/regions.geojson     \
 *   boundaries/districts.geojson    > simplified outlines, properties cut to id
 *   boundaries/subcounties.geojson.gz
 *   boundaries/parishes.geojson.gz /
 *
 * Simplification uses mapshaper (fetched with npx on first run). It keeps
 * shared borders shared, so neighbouring parishes still meet after the cut.
 *
 * Data: CC BY 4.0, uganda-locale project, compiled from the Electoral
 * Commission of Uganda's 2022 admin-units gazetteer; boundaries are processed
 * UBOS data. See api/data/geo/uganda/NOTICE.md.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(here, '../data/geo/uganda');

function arg(name) {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? null : process.argv[at + 1];
}

const source = arg('source');
if (!source) {
  console.error('Usage: node scripts/build-gazetteer.mjs --source <checkout of kakandemanwell/uganda>');
  process.exit(1);
}
const DIST = path.resolve(source, 'dist');
if (!fs.existsSync(path.join(DIST, 'uganda-locations-full.csv'))) {
  console.error(`No dist/uganda-locations-full.csv under ${source}`);
  process.exit(1);
}

const readJson = (file) => JSON.parse(fs.readFileSync(path.join(DIST, file), 'utf8'));

/** Minimal RFC 4180 reader; the file quotes names that contain commas. */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  const [header, ...body] = rows;
  return body.filter((r) => r.length === header.length).map((r) => Object.fromEntries(header.map((h, i) => [h, r[i]])));
}

// ---------------------------------------------------------------------------
// 1. Simplify outlines and read back an inner point and bounds per unit.
// ---------------------------------------------------------------------------

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gazetteer-'));
const LAYERS = [
  // [source file, output name, keep %]
  ['regions.geojson', 'regions', '6%'],
  ['districts.geojson', 'districts', '10%'],
  ['citys.geojson', 'cities', '20%'],
  ['countys.geojson', 'counties', '8%'],
  ['subcountys.geojson', 'subcounties', '8%'],
  ['parishs.geojson', 'parishes', '7%'],
];

/** id -> { lat, lng, bbox: [w, s, e, n] } */
const shape = new Map();
const outlines = {};

for (const [file, name, keep] of LAYERS) {
  const input = path.join(DIST, 'geo', file);
  const geo = path.join(tmp, `${name}.geojson`);
  const points = path.join(tmp, `${name}.json`);
  console.log(`simplifying ${file} to ${keep}`);
  execFileSync(
    'npx',
    [
      '-y', 'mapshaper@0.6',
      input,
      '-filter-fields', 'id',
      '-simplify', keep, 'keep-shapes',
      '-clean',
      '-o', geo, 'precision=0.00001',
      '-each', 'x=this.innerX, y=this.innerY, b=this.bounds',
      '-o', points, 'format=json',
    ],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  );
  outlines[name] = JSON.parse(fs.readFileSync(geo, 'utf8'));
  for (const rec of JSON.parse(fs.readFileSync(points, 'utf8'))) {
    if (!rec.id || rec.x == null) continue;
    const round = (n) => Math.round(n * 1e5) / 1e5;
    shape.set(rec.id, { lat: round(rec.y), lng: round(rec.x), bbox: rec.b.map(round) });
  }
}

// ---------------------------------------------------------------------------
// 2. The hierarchy. Every unit is one row; the API indexes it on load.
// ---------------------------------------------------------------------------

const LEVEL_FILES = [
  'regions.json',
  'districts.json',
  'citys.json',
  'countys.json',
  'subcountys.json',
  'town_councils.json',
  'divisions.json',
  'parishs.json',
  'wards.json',
];

/** The source's `type`, folded into the kinds the app shows. */
const KIND = {
  region: 'Region',
  district: 'District',
  capital_city: 'Capital city',
  city: 'City',
  county: 'County',
  municipality: 'Municipality',
  subcounty: 'Sub-county',
  town_council: 'Town council',
  division: 'Division',
  parish: 'Parish',
  ward: 'Ward',
};

const units = [];
for (const file of LEVEL_FILES) {
  for (const u of readJson(file)) {
    if (u.status && u.status !== 'operational') continue;
    units.push(u);
  }
}

const indexOf = new Map(units.map((u, i) => [u.id, i]));
const rows = units.map((u) => {
  const kind = KIND[u.type];
  if (!kind) throw new Error(`Unmapped unit type ${u.type} on ${u.id}`);
  const parent = u.parent_id ? indexOf.get(u.parent_id) : -1;
  if (parent === undefined) throw new Error(`Parent ${u.parent_id} of ${u.id} is missing`);
  const s = shape.get(u.id);
  // [id, name, kind, parentIndex, lat, lng, west, south, east, north]
  return s
    ? [u.id, u.name, kind, parent, s.lat, s.lng, ...s.bbox]
    : [u.id, u.name, kind, parent];
});

// Villages and cells: one row per village, pointing at its parish or ward.
const csv = parseCsv(fs.readFileSync(path.join(DIST, 'uganda-locations-full.csv'), 'utf8'));
const villages = [];
let skipped = 0;
for (const r of csv) {
  const parent = indexOf.get(r.parish_id);
  const name = r.village?.trim();
  if (parent === undefined || !name) {
    skipped += 1;
    continue;
  }
  villages.push([parent, name]);
}

const meta = JSON.parse(fs.readFileSync(path.join(source, 'package.json'), 'utf8'));
let commit = null;
try {
  commit = execFileSync('git', ['-C', source, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
} catch {
  /* not a git checkout */
}

const gazetteer = {
  format: 1,
  source: {
    name: 'uganda-locale',
    version: meta.version,
    commit,
    url: 'https://github.com/kakandemanwell/uganda',
    licence: 'CC BY 4.0',
    hierarchy: 'Electoral Commission of Uganda admin-units gazetteer, July 2022',
    boundaries: 'Processed UBOS data (Baseline Education Census 2025, NPHC 2024)',
  },
  units: rows,
  villages,
};

fs.mkdirSync(path.join(OUT, 'boundaries'), { recursive: true });
const gz = (data) => zlib.gzipSync(Buffer.from(JSON.stringify(data)), { level: 9 });

fs.writeFileSync(path.join(OUT, 'gazetteer.json.gz'), gz(gazetteer));
fs.writeFileSync(path.join(OUT, 'boundaries', 'regions.geojson'), JSON.stringify(outlines.regions));
fs.writeFileSync(path.join(OUT, 'boundaries', 'districts.geojson'), JSON.stringify(outlines.districts));
fs.writeFileSync(path.join(OUT, 'boundaries', 'cities.geojson'), JSON.stringify(outlines.cities));
fs.writeFileSync(path.join(OUT, 'boundaries', 'counties.geojson.gz'), gz(outlines.counties));
fs.writeFileSync(path.join(OUT, 'boundaries', 'subcounties.geojson.gz'), gz(outlines.subcounties));
fs.writeFileSync(path.join(OUT, 'boundaries', 'parishes.geojson.gz'), gz(outlines.parishes));

fs.rmSync(tmp, { recursive: true, force: true });

const count = (k) => rows.filter((r) => r[2] === k).length;
console.log(
  [
    `units ${rows.length}`,
    ...Object.values(KIND).map((k) => `${k} ${count(k)}`),
    `villages ${villages.length} (skipped ${skipped})`,
    `with outline ${rows.filter((r) => r.length > 4).length}`,
  ].join('\n'),
);

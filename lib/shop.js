// The shop: what focus and finished tasks earn, what they buy, and the rules that keep both honest.
// Shared by the API (rules, prices, the ledger) and the UI (swatches, sprites). No DOM in here.

// ── Earning (v2) ──────────────────────────────────────────────────────────────
// Lilies come from focus, one per finished block; pearls come from finished tasks, one bag per five.
// The server enforces every number here (lib/ledger.js). Nothing is minted by the client.
export const EARN = {
  focusMinMinutes: 20,   // a block must be at least this long to earn a lily (manual logs never earn)
  liliesPerBlock: 1,
  liliesPerDay: 8,       // the most lilies one day can pay out
  taskMinAgeMin: 10,     // a task must exist this long before finishing it counts
  tasksPerPearl: 5,
  pearlsPerDay: 2,
}
export const TASKS_PER_PEARL = EARN.tasksPerPearl

// colours: body / dark (wings, tail) / light (crest highlight) / belly / beak; chick colours follow the body
// ordered common → rare: free first, then lily-only, then pearl-gated, then prestige (v2 prices)
export const SKINS = [
  { id: 'bluebird', name: 'Bluebird',  price: { lilies: 0,   pearls: 0 }, c: { body: '#5f9bd1', dark: '#3b6f9f', light: '#9cc6ea', belly: '#f3c08c', beak: '#e8902e' }, chick: { body: '#f5d454', light: '#fdeb98', dark: '#d9a92c' } },
  { id: 'robin',    name: 'Robin',     price: { lilies: 25,  pearls: 0 }, c: { body: '#7c6a58', dark: '#54473a', light: '#a8957f', belly: '#d8613a', beak: '#e8b02e' }, chick: { body: '#c9b08e', light: '#e6d4b8', dark: '#9c8466' } },
  { id: 'goldfinch',name: 'Goldfinch', price: { lilies: 60,  pearls: 0 }, c: { body: '#f2cd36', dark: '#2f2c27', light: '#fae88a', belly: '#f6ecbd', beak: '#e89a3a' }, chick: { body: '#f8e06a', light: '#fdf2b4', dark: '#cfae2c' } },
  { id: 'jay',      name: 'Blue Jay',  price: { lilies: 120,  pearls: 0 }, c: { body: '#3d6fd6', dark: '#1f3f8f', light: '#8fb4f2', belly: '#e7edf6', beak: '#2b2b33' }, chick: { body: '#a9c4f0', light: '#d9e6fa', dark: '#6d90cf' } },
  { id: 'cardinal', name: 'Cardinal',  price: { lilies: 0,   pearls: 10 }, c: { body: '#c8322b', dark: '#8a1f1a', light: '#ec6d62', belly: '#d9493d', beak: '#f2a63a' }, chick: { body: '#ee8d80', light: '#f8c4bc', dark: '#c35c50' } },
  { id: 'sunset',   name: 'Sunset',    price: { lilies: 150,  pearls: 8 }, c: { body: '#ff8a3d', dark: '#c2502a', light: '#ffc46e', belly: '#ffe2a4', beak: '#8a3a20' }, chick: { body: '#ffb36e', light: '#ffd9a8', dark: '#d97a3c' } },
  { id: 'snowdrop', name: 'Snowdrop',  price: { lilies: 0,   pearls: 25 }, c: { body: '#eceff2', dark: '#b3bcc6', light: '#ffffff', belly: '#f7f2e6', beak: '#e8a33a' }, chick: { body: '#f4f4ee', light: '#ffffff', dark: '#c9cdd2' } },
  { id: 'midnight', name: 'Midnight',  price: { lilies: 300,   pearls: 20 }, c: { body: '#2c3150', dark: '#161a2c', light: '#6870a2', belly: '#a3abdc', beak: '#f2c442' }, chick: { body: '#6a71a0', light: '#a8aed6', dark: '#3c4270' } },
]
export const skinById = id => SKINS.find(s => s.id === id) || SKINS[0]

// ── Things to spend on ────────────────────────────────────────────────────────
// The scene grows with what you own: each of these is drawn in lib/decor.js. `when` is when it shows.
export const DECOR_GROUPS = [
  { id: 'garden',  name: 'Garden' },
  { id: 'pond',    name: 'Pond' },
  { id: 'sky',     name: 'Sky' },
  { id: 'friends', name: 'Friends' },
  { id: 'perks',   name: 'Trim' },
]
export const DECOR = [
  { id: 'wildflowers', group: 'garden',  name: 'Wildflowers',     price: { lilies: 45,  pearls: 0 },  when: 'always', blurb: 'Poppies and daisies sway in the grass by the path.' },
  { id: 'lanterns',    group: 'garden',  name: 'Paper lanterns',  price: { lilies: 60,  pearls: 0 },  when: 'always', blurb: 'A string of lanterns round the gazebo. They glow after dark.' },
  { id: 'butterflies', group: 'garden',  name: 'Butterflies',     price: { lilies: 110, pearls: 0 },  when: 'day',    blurb: 'Four butterflies drift over the lavender in daylight.' },
  { id: 'blossoms',    group: 'pond',    name: 'Blossom pads',    price: { lilies: 50,  pearls: 0 },  when: 'always', blurb: 'More lily pads, each with a blossom that bobs on the water.' },
  { id: 'dragonflies', group: 'pond',    name: 'Dragonflies',     price: { lilies: 90,  pearls: 0 },  when: 'day',    blurb: 'Three dragonflies hover and dart over the pool.' },
  { id: 'koi',         group: 'pond',    name: 'Koi pair',        price: { lilies: 160, pearls: 0 },  when: 'always', blurb: 'Two koi glide back and forth under the stepping stones.' },
  { id: 'ducks',       group: 'pond',    name: 'Duck family',     price: { lilies: 260, pearls: 6 },  when: 'always', blurb: 'A mother duck and three ducklings paddle in the pool.' },
  { id: 'clouds',      group: 'sky',     name: 'Drifting clouds', price: { lilies: 0,   pearls: 6 },  when: 'day',    blurb: 'Soft clouds slide across the valley all day.' },
  { id: 'balloon',     group: 'sky',     name: 'Hot-air balloon', price: { lilies: 0,   pearls: 18 }, when: 'day',    blurb: 'A striped balloon floats over the falls.' },
  { id: 'shooting',    group: 'sky',     name: 'Shooting stars',  price: { lilies: 0,   pearls: 10 }, when: 'night',  blurb: 'Now and then a star streaks across the night sky.' },
  { id: 'aurora',      group: 'sky',     name: 'Aurora',          price: { lilies: 0,   pearls: 30 }, when: 'night',  blurb: 'Green and violet ribbons shimmer high above the valley.' },
  { id: 'cat',         group: 'friends', name: 'Porch cat',       price: { lilies: 140, pearls: 4 },  when: 'always', blurb: 'A cat naps on the bench by the gazebo, tail flicking.' },
  { id: 'gilt',        group: 'perks',   name: 'Gilded panels',   price: { lilies: 0,   pearls: 40 }, when: 'always', blurb: 'Gold trim on every panel, the hotbar and the sheets.' },
]
export const decorById = id => DECOR.find(d => d.id === id) || null
// anything that can be bought: a bird colour or a piece of the scene
export const itemById = id => SKINS.find(s => s.id === id) || decorById(id)
export const isSkin = id => SKINS.some(s => s.id === id)

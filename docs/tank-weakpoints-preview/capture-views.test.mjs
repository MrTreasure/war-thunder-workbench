import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

// Exercise the page's actual render/click handlers with a minimal DOM; no
// browser, image decoding, screenshots, or visual acceptance is performed.
async function page(capture) {
  class Node {
    constructor() {
      this.children = []; this.dataset = {}; this.attributes = {}; this.listeners = {};
      this.style = { setProperty() {} }; this.classList = { toggle() {} };
      this.content = { cloneNode: () => new Node() };
    }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    setAttribute(key, value) { this.attributes[key] = value; }
    removeAttribute(key) { delete this.attributes[key]; }
    getAttribute(key) { return this.attributes[key]; }
    addEventListener(key, handler) { this.listeners[key] = handler; }
    querySelector(selector) { return selector === '.analysis-entry-label' ? new Node() : null; }
    after() {}
  }
  const nodes = new Map();
  const node = id => { if (!nodes.has(id)) nodes.set(id, new Node()); return nodes.get(id); };
  const model = { id: 'target', name: 'Target', source: null, vehicleCard: { html: '' } };
  node('current-vehicle-card').dataset.vehicle = model.id;
  const captures = { target: capture };
  const sandbox = { SAMPLE: { models: [model] }, LOCAL_GREEN: captures,
    document: { getElementById: node, createElement: () => new Node(), documentElement: { dataset: {} } },
    window: { addEventListener() {} }, location: { origin: 'https://example.invalid' },
    setTimeout: () => 1, clearTimeout() {}, URL, URLSearchParams };
  const source = await readFile(new URL('./preview.js', import.meta.url), 'utf8');
  runInNewContext(source.slice(0, source.indexOf('\ncreateFilter("countries"')) +
    '\nglobalThis.choose = select; globalThis.hasKnownGreen = () => hasGreen(SAMPLE.models[selected]);', sandbox);
  sandbox.choose(0);
  return { node, capture, choose: sandbox.choose, hasKnownGreen: sandbox.hasKnownGreen,
    click: label => { const button = node('image-views').children.find(item => item.textContent === label); assert(button); button.listeners.click(); },
    pressed: () => node('image-views').children.filter(item => item.attributes['aria-pressed'] === 'true').map(item => item.textContent) };
}
const dual = () => ({ kind: 'distribution', image: 'front.webp', width: 1536, height: 1152, marked: 20,
  scope: 'armor', attacker: { name: 'Attacker', source: 'https://wiki.warthunder.com/unit/attacker' },
  ammo: { name: 'Round', type: 'APFSDS', distanceM: 500, penetrationMm: 500 },
  views: [{ view: 'front', image: 'front.webp', width: 1536, height: 1152 },
    { view: 'oblique', image: 'oblique.webp', width: 1536, height: 1152 }] });

test('front default and view buttons switch image/full link while retaining fixed frontal conditions', async () => {
  const p = await page(dual());
  assert.equal(p.node('photo').src, 'front.webp');
  assert.deepEqual(p.pressed(), ['正面']);
  assert.equal(p.node('green-status').textContent, '防护分布');
  assert.equal(p.hasKnownGreen(), false, 'known red + green count alone cannot prove green coverage');
  const caption = p.node('figure-caption').textContent;
  for (const text of ['红色：不可穿', '绿色：可穿', '黄色：接近阈值', '未着色：未知', '500 米', '固定正面射击条件']) assert(caption.includes(text));
  p.click('斜前方');
  assert.equal(p.node('photo').src, 'oblique.webp');
  assert.equal(p.node('evidence-full').href, 'oblique.webp');
  assert.equal(p.node('photo').width, 1536);
  assert.equal(p.node('photo').height, 1152);
  assert.match(p.node('photo').alt, /斜前方防护分布图/);
  assert.doesNotMatch(p.node('photo').alt, /游戏内/);
  assert.equal(p.node('figure-caption').textContent, caption);
  assert.deepEqual(p.pressed(), ['斜前方']);
  p.choose(0);
  assert.equal(p.node('photo').src, 'front.webp');
  assert.deepEqual(p.pressed(), ['正面']);
});

test('zero known samples still explains unknowns; neutral views have no color legend', async () => {
  const capture = dual(); capture.marked = 0;
  const p = await page(capture);
  assert.match(p.node('figure-caption').textContent, /未着色：未知/);
  capture.kind = 'neutral-exterior'; delete capture.attacker; delete capture.ammo;
  p.choose(0);
  p.click('斜前方');
  assert.equal(p.node('figure-caption').textContent, '斜前方外观，无防护着色。');
  assert.doesNotMatch(p.node('figure-caption').textContent, /红色|绿色|黄色/);
  assert.equal(p.node('photo').src, 'oblique.webp');
});

test('legacy views and verified game capture retain their existing single-image behavior', async () => {
  const capture = dual(); delete capture.views;
  const p = await page(capture);
  assert.equal(p.node('photo').src, 'front.webp');
  assert.equal(p.node('image-views').hidden, true);
  capture.kind = 'game-capture'; capture.image = 'verified.webp';
  capture.width = 1641; capture.height = 1377;
  p.choose(0);
  assert.equal(p.node('photo').src, 'verified.webp');
  assert.equal(p.node('photo').width, 1641);
  assert.match(p.node('photo').alt, /游戏内防御分布图/);
  assert.equal(p.node('image-views').children.length, 1);
});

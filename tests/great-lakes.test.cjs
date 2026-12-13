const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');

const appPath = path.join(__dirname, '..', 'index.html');

const LAKE_NAMES = ['Lake Erie', 'Lake Huron', 'Lake Michigan', 'Lake Ontario', 'Lake Superior'];

async function boot() {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (error) => errors.push(error.message));
  const dom = await JSDOM.fromFile(appPath, {
    runScripts: 'dangerously',
    resources: 'usable',
    pretendToBeVisual: true,
    virtualConsole,
    beforeParse(window) {
      window.HTMLCanvasElement.prototype.getContext = () => ({
        clearRect() {}, save() {}, translate() {}, rotate() {}, fillRect() {}, restore() {}
      });
      window.SVGElement.prototype.getBBox = () => ({ x: 0, y: 0, width: 10, height: 10 });
    }
  });
  await new Promise((resolve) => {
    if (dom.window.document.readyState === 'complete') resolve();
    else dom.window.addEventListener('load', resolve, { once: true });
  });
  assert.deepEqual(errors, [], 'app initializes without browser errors');
  return dom;
}

function click(dom, element) {
  element.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
}

function currentLake(document) {
  return document.querySelector('#lakeTargetName').textContent;
}

function lakeShape(document, name) {
  return Array.from(document.querySelectorAll('#lakesWrap [data-lake]'))
    .find((el) => el.getAttribute('aria-label') === name);
}

test('Great Lakes SVG is embedded with five tagged lakes', async () => {
  const dom = await boot();
  const { document } = dom.window;

  assert.equal(document.querySelectorAll('#lakesWrap polygon').length, 55, 'all Commons polygons survive verbatim');
  const tagged = Array.from(document.querySelectorAll('#lakesWrap [data-lake]'));
  assert.equal(tagged.length, 5);
  assert.deepEqual(tagged.map((el) => el.getAttribute('aria-label')).sort(), LAKE_NAMES);
  assert.equal(document.querySelectorAll('#lakesWrap .lake').length, 5);
  dom.window.close();
});

test('Great Lakes tab swaps in the lake map and hides the state map', async () => {
  const dom = await boot();
  const { document } = dom.window;

  click(dom, document.querySelector('#tab-lakes'));
  assert.equal(document.querySelector('#pane-lakes').classList.contains('hidden'), false);
  assert.equal(document.querySelector('#lakesWrap').classList.contains('hidden'), false);
  assert.equal(document.querySelector('#map').classList.contains('hidden'), true);
  assert.equal(document.querySelector('#credit-lakes').classList.contains('hidden'), false);
  assert.equal(document.querySelector('#credit-states').classList.contains('hidden'), true);
  assert.equal(document.querySelector('#controls-lakes').classList.contains('hidden'), false);
  assert.equal(document.querySelector('#typebar-lakes').classList.contains('hidden'), true);
  assert.match(document.querySelector('#sub').textContent, /Click the lake/);

  click(dom, document.querySelector('#tab-find'));
  assert.equal(document.querySelector('#lakesWrap').classList.contains('hidden'), true);
  assert.equal(document.querySelector('#map').classList.contains('hidden'), false);
  dom.window.close();
});

test('Find the Lake counts wrong clicks and advances on the right one', async () => {
  const dom = await boot();
  const { document } = dom.window;
  click(dom, document.querySelector('#tab-lakes'));

  const first = currentLake(document);
  const wrong = LAKE_NAMES.find((name) => name !== first);
  click(dom, lakeShape(document, wrong));
  assert.equal(document.querySelector('#lakeAttempts').textContent, '1');
  assert.equal(document.querySelector('#lakeMisses').textContent, '1');
  assert.equal(document.querySelector('#lakeProgress').textContent, '0 / 5');
  assert.equal(currentLake(document), first);

  click(dom, lakeShape(document, first));
  assert.equal(document.querySelector('#lakeAttempts').textContent, '2');
  assert.equal(document.querySelector('#lakeMisses').textContent, '1');
  assert.equal(document.querySelector('#lakeProgress').textContent, '1 / 5');
  dom.window.close();
});

test('Find the Lake hard mode shares difficulty and accepts typed names', async () => {
  const dom = await boot();
  const { document } = dom.window;
  click(dom, document.querySelector('#tab-lakes'));
  click(dom, document.querySelector('#diff-lakes [data-diff="hard"]'));

  assert.equal(document.querySelector('#diff-find [data-diff="hard"]').classList.contains('active'), true);
  assert.equal(document.querySelector('#diff-travel [data-diff="hard"]').classList.contains('active'), true);
  assert.equal(document.querySelector('#typebar-lakes').classList.contains('hidden'), false);

  const ask = document.querySelector('#lakesWrap .lake.ask');
  assert.ok(ask, 'the current lake glows in hard mode');
  const answer = ask.getAttribute('aria-label').replace(/^Lake /, '').toLowerCase();
  document.querySelector('#input-lakes').value = answer;
  click(dom, document.querySelector('#btnSubmitLakes'));

  assert.equal(document.querySelector('#lakeProgress').textContent, '1 / 5');
  assert.equal(document.querySelector('#lakeMisses').textContent, '0');
  dom.window.close();
});

test('Find the Lake finishes with labels revealed', async () => {
  const dom = await boot();
  const { document } = dom.window;
  click(dom, document.querySelector('#tab-lakes'));

  for (let i = 0; i < 5; i++) click(dom, lakeShape(document, currentLake(document)));

  assert.equal(document.querySelector('#lakeProgress').textContent, '5 / 5');
  assert.equal(document.querySelector('#lakeTargetLead').textContent, 'All 5 Great Lakes found!');
  assert.equal(document.querySelector('#lakesWrap').classList.contains('show-labels'), true);
  assert.equal(document.querySelectorAll('#lakesWrap .lake.found').length, 5);
  dom.window.close();
});



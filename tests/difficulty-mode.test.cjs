const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');

const appPath = path.join(__dirname, '..', 'index.html');
const html = fs.readFileSync(appPath, 'utf8');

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

function isSelected(document, group, value) {
  return document.querySelector(`#${group} [data-diff="${value}"]`).classList.contains('active');
}

test('Find the State difficulty carries into Travel', async () => {
  const dom = await boot();
  const { document } = dom.window;
  document.querySelector('#diff-find [data-diff="hard"]').click();

  assert.equal(isSelected(document, 'diff-find', 'hard'), true);
  assert.equal(isSelected(document, 'diff-travel', 'hard'), true, 'Travel selector mirrors Find the State');
  document.querySelector('#tab-travel').click();
  assert.equal(document.querySelector('#typebar-travel').classList.contains('hidden'), false, 'Travel shows hard-mode input');
  dom.window.close();
});

test('Travel difficulty carries back into Find the State', async () => {
  const dom = await boot();
  const { document } = dom.window;
  document.querySelector('#tab-travel').click();
  document.querySelector('#diff-travel [data-diff="hard"]').click();

  assert.equal(isSelected(document, 'diff-find', 'hard'), true, 'Find selector mirrors Travel');
  document.querySelector('#tab-find').click();
  assert.equal(document.querySelector('#typebar-find').classList.contains('hidden'), false, 'Find uses hard mode');
  dom.window.close();
});

test('changing difficulty preserves Find the State progress', async () => {
  const dom = await boot();
  const { document } = dom.window;
  document.querySelector('.state').dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  assert.equal(document.querySelector('#attempts').textContent, '1');

  document.querySelector('#diff-find [data-diff="hard"]').click();
  assert.equal(document.querySelector('#attempts').textContent, '1');
  dom.window.close();
});

test('Find accepts a state name without spaces', async () => {
  const dom = await boot();
  const { document } = dom.window;
  document.querySelector('#diff-find [data-diff="hard"]').click();
  document.querySelector('#input-find').value = 'NewYork';
  document.querySelector('#btnSubmitFind').click();

  assert.doesNotMatch(document.querySelector('#msg').textContent, /not a state name/);
  dom.window.close();
});

test('Travel accepts a state name without spaces', async () => {
  const dom = await boot();
  const { document } = dom.window;
  document.querySelector('#tab-travel').click();
  document.querySelector('#diff-travel [data-diff="hard"]').click();
  document.querySelector('#input-travel').value = 'NewYork';
  document.querySelector('#btnSubmitTravel').click();

  assert.doesNotMatch(document.querySelector('#msg').textContent, /not a state name/);
  dom.window.close();
});

test('Find click and typed guesses retain their feedback and counters', async () => {
  const dom = await boot();
  const { document } = dom.window;
  const target = document.querySelector('#targetName').textContent;
  const clickCode = target === 'Alabama' ? 'AK' : 'AL';
  const clickName = clickCode === 'AL' ? 'Alabama' : 'Alaska';
  document.querySelector(`[data-code="${clickCode}"]`).dispatchEvent(
    new dom.window.MouseEvent('click', { bubbles: true })
  );
  assert.equal(document.querySelector('#attempts').textContent, '1');
  assert.equal(document.querySelector('#misses').textContent, '1');
  assert.match(document.querySelector('#msg').textContent, new RegExp(`That is ${clickName} — find ${target}`));

  document.querySelector('#diff-find [data-diff="hard"]').click();
  const typedName = target === 'Alabama' ? 'Alaska' : 'Alabama';
  document.querySelector('#input-find').value = typedName;
  document.querySelector('#btnSubmitFind').click();
  assert.equal(document.querySelector('#attempts').textContent, '2');
  assert.equal(document.querySelector('#misses').textContent, '2');
  assert.equal(document.querySelector('#msg').textContent, `${typedName} is not the glowing state.`);
  dom.window.close();
});

test('Travel clicks and typed guesses share route validation', async () => {
  const dom = await boot();
  const { document } = dom.window;
  const data = JSON.parse(document.querySelector('#mapData').textContent);
  document.querySelector('#tab-travel').click();
  const hereName = document.querySelector('#fromName').textContent;
  const hereCode = Object.keys(data.names).find((code) => data.names[code] === hereName);
  const neighborCodes = data.borders[hereCode];
  const wrongCode = Object.keys(data.names).find((code) =>
    data.borders[code] && code !== hereCode && !neighborCodes.includes(code)
  );

  document.querySelector(`[data-code="${wrongCode}"]`).dispatchEvent(
    new dom.window.MouseEvent('click', { bubbles: true })
  );
  assert.equal(document.querySelector('#wrongTurns').textContent, '1');
  assert.equal(document.querySelector('#msg').textContent, `${data.names[wrongCode]} does not touch ${hereName}.`);

  document.querySelector('#diff-travel [data-diff="hard"]').click();
  document.querySelector('#input-travel').value = data.names[wrongCode];
  document.querySelector('#btnSubmitTravel').click();
  assert.equal(document.querySelector('#wrongTurns').textContent, '2');
  assert.equal(document.querySelector('#msg').textContent, `${data.names[wrongCode]} does not touch ${hereName}.`);
  dom.window.close();
});

test('invalid-state feedback is capped at 40 characters', async () => {
  const dom = await boot();
  const { document } = dom.window;
  const raw = 'x'.repeat(60);
  document.querySelector('#diff-find [data-diff="hard"]').click();
  document.querySelector('#input-find').value = raw;
  document.querySelector('#btnSubmitFind').click();

  assert.ok(document.querySelector('#msg').textContent.includes(`"${raw.slice(0, 40)}"`));
  assert.ok(!document.querySelector('#msg').textContent.includes(raw.slice(0, 41)));
  dom.window.close();
});

test('correct clicks and typed guesses both advance Find the State', async () => {
  const dom = await boot();
  const { document } = dom.window;
  const names = JSON.parse(document.querySelector('#mapData').textContent).names;
  const firstName = document.querySelector('#targetName').textContent;
  const firstCode = Object.keys(names).find((code) => names[code] === firstName);

  document.querySelector(`[data-code="${firstCode}"]`).dispatchEvent(
    new dom.window.MouseEvent('click', { bubbles: true })
  );
  assert.equal(document.querySelector('#progress').textContent, '1 / 50');
  assert.equal(document.querySelector('#attempts').textContent, '1');
  assert.equal(document.querySelector('#misses').textContent, '0');

  const secondName = document.querySelector('#targetName').textContent;
  document.querySelector('#diff-find [data-diff="hard"]').click();
  document.querySelector('#input-find').value = secondName;
  document.querySelector('#btnSubmitFind').click();
  assert.equal(document.querySelector('#progress').textContent, '2 / 50');
  assert.equal(document.querySelector('#attempts').textContent, '2');
  assert.equal(document.querySelector('#misses').textContent, '0');
  dom.window.close();
});

test('page loads CSS and game logic from separate files', () => {
  assert.match(html, /<link\b[^>]*rel="stylesheet"[^>]*href="styles\.css"/);
  assert.match(html, /<script\b[^>]*src="app\.js"/);
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'styles.css')));
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'app.js')));
});

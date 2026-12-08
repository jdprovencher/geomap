const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');

const appPath = path.join(__dirname, '..', 'index.html');
const html = fs.readFileSync(appPath, 'utf8');

function boot() {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (error) => errors.push(error.message));
  const dom = new JSDOM(html, {
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    virtualConsole,
    beforeParse(window) {
      window.HTMLCanvasElement.prototype.getContext = () => ({ clearRect() {} });
      window.SVGElement.prototype.getBBox = () => ({ x: 0, y: 0, width: 10, height: 10 });
    }
  });
  assert.deepEqual(errors, [], 'app initializes without browser errors');
  return dom;
}

function isSelected(document, group, value) {
  return document.querySelector(`#${group} [data-diff="${value}"]`).classList.contains('active');
}

test('Find the State difficulty carries into Travel', () => {
  const dom = boot();
  const { document } = dom.window;
  document.querySelector('#diff-find [data-diff="hard"]').click();

  assert.equal(isSelected(document, 'diff-find', 'hard'), true);
  assert.equal(isSelected(document, 'diff-travel', 'hard'), true, 'Travel selector mirrors Find the State');
  document.querySelector('#tab-travel').click();
  assert.equal(document.querySelector('#typebar-travel').classList.contains('hidden'), false, 'Travel shows hard-mode input');
  dom.window.close();
});

test('Travel difficulty carries back into Find the State', () => {
  const dom = boot();
  const { document } = dom.window;
  document.querySelector('#tab-travel').click();
  document.querySelector('#diff-travel [data-diff="hard"]').click();

  assert.equal(isSelected(document, 'diff-find', 'hard'), true, 'Find selector mirrors Travel');
  document.querySelector('#tab-find').click();
  assert.equal(document.querySelector('#typebar-find').classList.contains('hidden'), false, 'Find uses hard mode');
  dom.window.close();
});

test('changing difficulty preserves Find the State progress', () => {
  const dom = boot();
  const { document } = dom.window;
  document.querySelector('.state').dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  assert.equal(document.querySelector('#attempts').textContent, '1');

  document.querySelector('#diff-find [data-diff="hard"]').click();
  assert.equal(document.querySelector('#attempts').textContent, '1');
  dom.window.close();
});

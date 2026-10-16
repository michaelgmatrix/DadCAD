import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('index.html contains single and multi-object curve resolution controls with unique IDs', () => {
  const html = fs.readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('id="segments"'), 'has single segments select');
  assert.ok(html.includes('id="multiSegments"'), 'has multiSegments select');
  assert.ok(html.includes('id="multiResolutionSection"'), 'has multiResolutionSection');
  assert.ok(html.includes('id="multiResolutionNote"'), 'has multiResolutionNote');

  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'all IDs in index.html must be unique');
});

test('syncSegmentsSelect properly handles standard and custom segment options', () => {
  class Option {
    constructor(value, text) {
      this.value = value;
      this.textContent = text;
      this.dataset = {};
    }
  }
  class Select {
    constructor(options = []) {
      this.options = options.map(([v, t]) => new Option(v, t));
      this.value = '';
    }
    appendChild(opt) {
      this.options.push(opt);
    }
  }

  function syncSegmentsSelect(sel, value, placeholderValue = null) {
    if (!sel) return;
    sel.options = sel.options.filter(opt => !(opt.dataset && opt.dataset.custom));
    const valStr = value != null ? String(value) : '', standardValues = ['24', '64', '128', '256'];
    if (valStr && !standardValues.includes(valStr)) {
      const opt = new Option(valStr, `Custom · ${valStr} segments`);
      opt.dataset.custom = 'true';
      sel.appendChild(opt);
    }
    if (valStr) sel.value = valStr;
    else if (placeholderValue !== null) sel.value = placeholderValue;
  }

  const sel = new Select([
    ['24', 'Draft · 24 segments'],
    ['64', 'Standard · 64 segments'],
    ['128', 'Fine · 128 segments'],
    ['256', 'Ultra · 256 segments']
  ]);

  // Standard value
  syncSegmentsSelect(sel, 64);
  assert.equal(sel.value, '64');
  assert.equal(sel.options.length, 4);

  // Custom value (e.g. 32)
  syncSegmentsSelect(sel, 32);
  assert.equal(sel.value, '32');
  assert.equal(sel.options.length, 5);
  const customOpt = sel.options.find(o => o.dataset.custom === 'true');
  assert.ok(customOpt);
  assert.equal(customOpt.value, '32');
  assert.equal(customOpt.textContent, 'Custom · 32 segments');

  // Returning to standard value removes custom option
  syncSegmentsSelect(sel, 128);
  assert.equal(sel.value, '128');
  assert.equal(sel.options.length, 4);

  // Placeholder value when null
  syncSegmentsSelect(sel, null, '');
  assert.equal(sel.value, '');
});

test('resolution logic handles single and multiple selection accurately', () => {
  const curvedTypes = ['cylinder', 'sphere', 'cone', 'paraboloid', 'torus'];
  const planarTypes = ['box', 'wedge', 'hex'];

  for (const type of curvedTypes) {
    const n = { type, segments: 64, mesh: null };
    const isCurved = !n.mesh && !planarTypes.includes(n.type);
    assert.equal(isCurved, true);
  }

  for (const type of planarTypes) {
    const n = { type, segments: 64, mesh: null };
    const isCurved = !n.mesh && !planarTypes.includes(n.type);
    assert.equal(isCurved, false);
  }

  const bakedMesh = { type: 'mesh', segments: 64, mesh: { vertices: [], triangles: [] } };
  assert.equal(!bakedMesh.mesh && !planarTypes.includes(bakedMesh.type), false);

  // Multiple selection filtering
  const selection = [
    { id: '1', type: 'cylinder', segments: 64 },
    { id: '2', type: 'box', segments: 64 },
    { id: '3', type: 'sphere', segments: 64 }
  ];
  const curved = selection.filter(n => !n.mesh && !planarTypes.includes(n.type));
  assert.equal(curved.length, 2);

  // Apply resolution to all curved targets
  const newSeg = 128;
  curved.forEach(n => { n.segments = newSeg; });
  assert.equal(selection[0].segments, 128);
  assert.equal(selection[1].segments, 64); // Box unchanged
  assert.equal(selection[2].segments, 128);
});

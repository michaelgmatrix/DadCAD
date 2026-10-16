import {planDistribution} from './distribute.js';
import * as THREE from 'three';

const $ = id => document.getElementById(id);
const format = value => Number(value.toFixed(3)).toLocaleString('en-US', {maximumFractionDigits: 3});
const names = {x: 'X spacing', y: 'Y spacing', z: 'Z spacing', grid: 'Grid', circle: 'Circle'};

function convexHull(points) {
  if (points.length <= 2) return points;
  const sorted = [...points].sort((a, b) => a.x === b.x ? a.y - b.y : a.x - b.x);
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

export function createDistributeTool({getSelection, getBox, getObject, apply}) {
  const dialog = $('distributeDialog');
  let plan = null;
  let automaticPattern = null;

  function refresh() {
    plan = null;
    $('distributeApply').disabled = true;
    $('distributePreview').replaceChildren();
    $('distributeStatus').classList.remove('error');
    const selectedPattern = $('distributePattern').value;
    try {
      const pattern = selectedPattern === 'auto' ? (automaticPattern ??= planDistribution(getSelection(), getBox).pattern) : selectedPattern;
      $('distributeColumnsField').hidden = pattern !== 'grid';
      $('distributeRadiusField').hidden = pattern !== 'circle';
      for (const id of ['distributeGap', ...(pattern === 'grid' ? ['distributeColumns'] : []), ...(pattern === 'circle' ? ['distributeRadius'] : [])]) {
        if ($(id).validity.badInput) throw Error('Enter a valid number.');
      }
      plan = planDistribution(getSelection(), getBox, {
        pattern,
        gap: $('distributeGap').value,
        columns: $('distributeColumns').value,
        radius: $('distributeRadius').value
      });
      const detail = plan.pattern === 'grid' ? `${plan.columns} columns · ${format(plan.gap)} mm minimum gap`
        : plan.pattern === 'circle' ? `${format(plan.radius)} mm radius · ${format(360 / plan.placements.length)}° steps`
        : `${format(plan.gap)} mm gaps`;
      $('distributeStatus').textContent = `${names[plan.pattern]} · ${detail}${plan.moved ? '' : ' · Already evenly spaced'}`;
      $('distributeApply').disabled = !plan.moved;
      renderPreview(plan);
    } catch (error) {
      plan = null;
      $('distributeStatus').textContent = error.message;
      $('distributeStatus').classList.add('error');
    }
  }

  function renderPreview(result) {
    const svg = $('distributePreview');
    const horizontal = 0;
    const vertical = result.pattern === 'z' ? 2 : 1;
    const boxes = result.placements.flatMap(p => [p.before, p.after]);
    const lowX = Math.min(...boxes.map(box => box.min.getComponent(horizontal)));
    const highX = Math.max(...boxes.map(box => box.max.getComponent(horizontal)));
    const lowY = Math.min(...boxes.map(box => box.min.getComponent(vertical)));
    const highY = Math.max(...boxes.map(box => box.max.getComponent(vertical)));
    const scale = Math.min(360 / Math.max(highX - lowX, .01), 190 / Math.max(highY - lowY, .01));
    const x = value => 200 + (value - (lowX + highX) / 2) * scale;
    const y = value => 115 - (value - (lowY + highY) / 2) * scale;
    const element = (tag, attributes) => {
      const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, value);
      return el;
    };
    for (const kind of ['before', 'after']) result.placements.forEach((placement, i) => {
      const box = placement[kind];
      const rect = element('rect', {x: x(box.min.getComponent(horizontal)), y: y(box.max.getComponent(vertical)), width: Math.max(.5, (box.max.getComponent(horizontal) - box.min.getComponent(horizontal)) * scale), height: Math.max(.5, (box.max.getComponent(vertical) - box.min.getComponent(vertical)) * scale), class: `distribute-${kind}`});
      const title = element('title', {});
      title.textContent = `${getSelection()[i]?.name || 'Object'} · ${kind === 'before' ? 'Current' : 'Proposed'}`;
      rect.append(title);
      svg.append(rect);

      const node = getSelection()[i];
      if (node && getObject) {
        const meshObj = getObject(node.id);
        const posAttr = meshObj?.geometry?.attributes?.position;
        if (posAttr && posAttr.count > 0) {
          const matrix = meshObj.matrix.clone();
          const dx = kind === 'after' ? (placement.position[0] - node.position[0]) : 0;
          const dy = kind === 'after' ? (placement.position[1] - node.position[1]) : 0;
          const dz = kind === 'after' ? (placement.position[2] - node.position[2]) : 0;
          const step = Math.max(1, Math.floor(posAttr.count / 160));
          const rawPoints = [];
          const v = new THREE.Vector3();
          for (let idx = 0; idx < posAttr.count; idx += step) {
            v.fromBufferAttribute(posAttr, idx).applyMatrix4(matrix);
            const px = v.getComponent(horizontal) + (horizontal === 0 ? dx : (horizontal === 1 ? dy : dz));
            const py = v.getComponent(vertical) + (vertical === 0 ? dx : (vertical === 1 ? dy : dz));
            rawPoints.push({x: x(px), y: y(py)});
          }
          const hull = convexHull(rawPoints);
          if (hull.length >= 3) {
            const poly = element('polygon', {
              points: hull.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' '),
              class: `distribute-shape distribute-shape-${kind}`,
              fill: kind === 'before' ? 'none' : (node.hole ? '#8da298' : (node.color || '#2d9d87')),
              'fill-opacity': kind === 'before' ? '0' : (node.hole ? '0.35' : '0.65'),
              stroke: kind === 'before' ? '#8c9991' : (node.hole ? '#61756b' : (node.color || '#12675e')),
              'stroke-width': kind === 'before' ? '1' : '1.5',
              ...(kind === 'before' ? {'stroke-dasharray': '4 3'} : {})
            });
            const shapeTitle = element('title', {});
            shapeTitle.textContent = `${node.name || 'Object'} (${node.type}) · ${kind === 'before' ? 'Current' : 'Proposed'}`;
            poly.append(shapeTitle);
            svg.append(poly);
          }
        }
      }
    });
    $('distributePreviewLabel').textContent = `Shapes preview · ${vertical === 2 ? 'XZ' : 'XY'} · dashed = current`;
  }

  for (const id of ['distributePattern', 'distributeGap', 'distributeColumns', 'distributeRadius']) $(id).addEventListener('input', refresh);
  $('distributeApply').onclick = async () => {
    refresh();
    if (!plan?.moved) return;
    const result = plan;
    dialog.close();
    await apply(result);
  };
  return {open() {
    if (getSelection().length < 2) return;
    automaticPattern = null;
    $('distributePattern').value = 'auto';
    for (const id of ['distributeGap', 'distributeColumns', 'distributeRadius']) $(id).value = '';
    refresh();
    dialog.showModal();
  }};
}

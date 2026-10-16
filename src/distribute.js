import * as THREE from 'three';

const axes = ['x', 'y', 'z'];
const round = value => Math.round(value * 1e6) / 1e6;

function optionalNumber(value, name, min, max, integer = false) {
  if (value === '' || value == null) return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max || (integer && !Number.isInteger(number))) {
    throw Error(`${name} must be ${integer ? 'a whole number ' : ''}between ${min} and ${max}.`);
  }
  return number;
}

function inferPattern(items, spread, center) {
  const order = [0, 1, 2].sort((a, b) => spread[b] - spread[a]);
  if (spread[order[0]] > 1e-6 && spread[order[0]] >= 3 * spread[order[1]]) return axes[order[0]];
  if (items.length >= 5 && spread[0] > 0 && spread[1] > 0) {
    const radii = items.map(item => Math.hypot(item.center[0] - center[0], item.center[1] - center[1]));
    const mean = radii.reduce((a, b) => a + b, 0) / radii.length;
    const angles = items.map(item => Math.atan2(item.center[1] - center[1], item.center[0] - center[0])).sort((a, b) => a - b);
    const gaps = angles.map((angle, i) => (i ? angle - angles[i - 1] : angle + 2 * Math.PI - angles.at(-1)));
    if (radii.every(r => Math.abs(r - mean) < mean * .2) && Math.max(...gaps) < Math.PI * .9) return 'circle';
  }
  return items.length < 4 ? axes[order[0]] : 'grid';
}

// Returns a complete, validated plan without mutating objects or their bounds.
// All placement uses world bounds, including rotated and off-center meshes.
export function planDistribution(nodes, getBox, options = {}) {
  if (!nodes || nodes.length < 2) throw Error('Select at least two objects.');
  const items = nodes.map((node, index) => {
    const box = getBox(node).clone();
    if (box.isEmpty() || [...box.min.toArray(), ...box.max.toArray(), ...node.position].some(v => !Number.isFinite(v))) throw Error('Object bounds must be finite.');
    return {node, index, box, center: box.getCenter(new THREE.Vector3()).toArray(), size: box.getSize(new THREE.Vector3()).toArray()};
  });
  const count = items.length;
  const min = axes.map((_, a) => Math.min(...items.map(item => item.center[a])));
  const max = axes.map((_, a) => Math.max(...items.map(item => item.center[a])));
  const spread = max.map((value, a) => value - min[a]);
  const center = min.map((value, a) => (value + max[a]) / 2);
  const maxSize = axes.map((_, a) => Math.max(...items.map(item => item.size[a])));
  const pattern = !options.pattern || options.pattern === 'auto' ? inferPattern(items, spread, center) : options.pattern;
  if (![...axes, 'grid', 'circle'].includes(pattern)) throw Error('Unknown distribution pattern.');
  const requestedGap = optionalNumber(options.gap, 'Gap (mm)', 0, 10000);
  let gap = requestedGap, columns, radius;
  const targets = items.map(item => [...item.center]);
  if (axes.includes(pattern)) {
    const axis = axes.indexOf(pattern);
    const sorted = [...items].sort((a, b) => a.center[axis] - b.center[axis] || a.index - b.index);
    const low = Math.min(...items.map(item => item.box.min.getComponent(axis)));
    const high = Math.max(...items.map(item => item.box.max.getComponent(axis)));
    const occupied = items.reduce((sum, item) => sum + item.size[axis], 0);
    const availableGap = (high - low - occupied) / (count - 1);
    gap ??= availableGap >= 0 ? availableGap : 5;
    const span = occupied + gap * (count - 1);
    let cursor = (low + high - span) / 2;
    for (const item of sorted) {
      targets[item.index][axis] = cursor + item.size[axis] / 2;
      cursor += item.size[axis] + gap;
    }
  } else if (pattern === 'grid') {
    // Match the current footprint's aspect ratio, while using equal-size cells.
    const aspect = spread[0] > 1e-6 && spread[1] > 1e-6 ? spread[0] / spread[1] : 1;
    columns = optionalNumber(options.columns, 'Columns', 1, count, true) ?? Math.max(1, Math.min(count, Math.round(Math.sqrt(count * aspect * (maxSize[1] || 1) / (maxSize[0] || 1)))));
    const rows = Math.ceil(count / columns);
    const inferred = [columns > 1 ? spread[0] / (columns - 1) - maxSize[0] : Infinity, rows > 1 ? spread[1] / (rows - 1) - maxSize[1] : Infinity];
    gap ??= Math.min(...inferred) >= 0 && Number.isFinite(Math.min(...inferred)) ? Math.min(...inferred) : 5;
    // Keep upper rows and left-to-right order close to the original arrangement.
    const sorted = [...items].sort((a, b) => b.center[1] - a.center[1] || a.center[0] - b.center[0] || a.index - b.index);
    for (let row = 0; row < rows; row++) {
      const rowItems = sorted.slice(row * columns, (row + 1) * columns).sort((a, b) => a.center[0] - b.center[0] || a.index - b.index);
      rowItems.forEach((item, col) => {
        targets[item.index][0] = center[0] + (col - (rowItems.length - 1) / 2) * (maxSize[0] + gap);
        targets[item.index][1] = center[1] + ((rows - 1) / 2 - row) * (maxSize[1] + gap);
      });
    }
  } else {
    gap ??= 5;
    const sorted = [...items].sort((a, b) => Math.atan2(a.center[1] - center[1], a.center[0] - center[0]) - Math.atan2(b.center[1] - center[1], b.center[0] - center[0]) || a.index - b.index);
    // Circumscribed XY disks give a conservative clearance for every pair,
    // including nonadjacent large parts. This is independent of part rotation.
    let minimumRadius = 0;
    for (let i = 0; i < count; i++) for (let j = i + 1; j < count; j++) {
      const separation = Math.min(j - i, count - (j - i));
      const diameter = Math.hypot(...sorted[i].size.slice(0, 2)) / 2 + Math.hypot(...sorted[j].size.slice(0, 2)) / 2 + gap;
      minimumRadius = Math.max(minimumRadius, diameter / (2 * Math.sin(Math.PI * separation / count)));
    }
    radius = optionalNumber(options.radius, 'Radius (mm)', .001, 100000);
    if (radius != null && radius < minimumRadius - 1e-6) throw Error(`Radius must be at least ${Math.ceil(minimumRadius * 1000) / 1000} mm for this clearance.`);
    radius ??= Math.max(minimumRadius, items.reduce((sum, item) => sum + Math.hypot(item.center[0] - center[0], item.center[1] - center[1]), 0) / count);
    // Choose the phase that best preserves the original angular arrangement.
    let sin = 0, cos = 0;
    sorted.forEach((item, i) => {
      const angle = Math.atan2(item.center[1] - center[1], item.center[0] - center[0]) - i * 2 * Math.PI / count;
      sin += Math.sin(angle); cos += Math.cos(angle);
    });
    const phase = Math.atan2(sin, cos);
    sorted.forEach((item, i) => {
      const angle = phase + i * 2 * Math.PI / count;
      targets[item.index][0] = center[0] + radius * Math.cos(angle);
      targets[item.index][1] = center[1] + radius * Math.sin(angle);
    });
  }
  const placements = items.map(item => {
    const position = item.node.position.map((value, a) => round(value + targets[item.index][a] - item.center[a]));
    if (position.some(value => !Number.isFinite(value) || Math.abs(value) > 100000)) throw Error('Distribution exceeds the ±100,000 mm position limit.');
    const delta = new THREE.Vector3(...position).sub(new THREE.Vector3(...item.node.position));
    return {id: item.node.id, position, before: item.box, after: item.box.clone().translate(delta)};
  });
  const moved = placements.some((placement, i) => placement.position.some((v, a) => Math.abs(v - nodes[i].position[a]) > 1e-6));
  return {pattern, gap, columns, radius, placements, moved};
}

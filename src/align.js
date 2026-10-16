import * as THREE from 'three';

export function getAxisIndex(axis) {
  if (typeof axis === 'number') return axis;
  const lower = String(axis).toLowerCase();
  return lower === 'x' ? 0 : lower === 'y' ? 1 : 2;
}

export function alignObjects(nodes, getBox, axisName, anchor) {
  if (!nodes || nodes.length < 2) return {moved: false, maxDelta: 0, target: 0};
  const axis = getAxisIndex(axisName);
  const allBox = new THREE.Box3();
  const boxes = nodes.map(n => {
    const b = getBox(n);
    allBox.union(b);
    return b;
  });
  const target = anchor === 'min' ? allBox.min.getComponent(axis)
               : anchor === 'max' ? allBox.max.getComponent(axis)
               : (allBox.min.getComponent(axis) + allBox.max.getComponent(axis)) / 2;

  let maxDelta = 0;
  nodes.forEach((n, i) => {
    const box = boxes[i];
    const val = anchor === 'min' ? box.min.getComponent(axis)
              : anchor === 'max' ? box.max.getComponent(axis)
              : (box.min.getComponent(axis) + box.max.getComponent(axis)) / 2;
    const diff = target - val;
    const absDiff = Math.abs(diff);
    if (absDiff > maxDelta) maxDelta = absDiff;
    n.position[axis] = Math.round((n.position[axis] + diff) * 1e6) / 1e6;
  });
  return {moved: maxDelta > 1e-4, maxDelta, target};
}

export function stackObjectsZ(nodes, getBox) {
  if (!nodes || nodes.length < 2) return {moved: false, maxDelta: 0};
  const boxes = new Map(nodes.map(n => [n, getBox(n)]));
  const sorted = [...nodes].sort((a, b) => boxes.get(a).min.z - boxes.get(b).min.z);
  let currentTop = boxes.get(sorted[0]).max.z;
  let maxDelta = 0;
  for (let i = 1; i < sorted.length; i++) {
    const n = sorted[i];
    const b = boxes.get(n);
    const height = b.max.z - b.min.z;
    const diff = currentTop - b.min.z;
    if (Math.abs(diff) > maxDelta) maxDelta = Math.abs(diff);
    n.position[2] = Math.round((n.position[2] + diff) * 1e6) / 1e6;
    currentTop += height;
  }
  return {moved: maxDelta > 1e-4, maxDelta};
}

export function isAligned(nodes, getBox, axisName, anchor) {
  if (!nodes || nodes.length < 2) return false;
  const axis = getAxisIndex(axisName);
  const allBox = new THREE.Box3();
  const boxes = nodes.map(n => {
    const b = getBox(n);
    allBox.union(b);
    return b;
  });
  const target = anchor === 'min' ? allBox.min.getComponent(axis)
               : anchor === 'max' ? allBox.max.getComponent(axis)
               : (allBox.min.getComponent(axis) + allBox.max.getComponent(axis)) / 2;

  return nodes.every((n, i) => {
    const box = boxes[i];
    const val = anchor === 'min' ? box.min.getComponent(axis)
              : anchor === 'max' ? box.max.getComponent(axis)
              : (box.min.getComponent(axis) + box.max.getComponent(axis)) / 2;
    return Math.abs(val - target) < 1e-4;
  });
}

export class AlignTracker {
  constructor() {
    this.history = new Map();
  }
  record(key, nodes, axisName) {
    const axis = getAxisIndex(axisName);
    const map = new Map();
    for (const n of nodes) {
      map.set(n.id ?? n, n.position[axis]);
    }
    this.clearAxis(axisName);
    this.history.set(key, {axis, map});
  }
  has(key) {
    return this.history.has(key);
  }
  clearAxis(axisName) {
    const axis = getAxisIndex(axisName);
    for (const [k, v] of this.history.entries()) {
      if (v.axis === axis) this.history.delete(k);
    }
  }
  clear() {
    this.history.clear();
  }
  restore(key, nodes) {
    if (!this.history.has(key)) return {moved: false};
    const {axis, map} = this.history.get(key);
    this.history.delete(key);
    let moved = false;
    for (const n of nodes) {
      const id = n.id ?? n;
      if (map.has(id)) {
        const prev = map.get(id);
        if (Math.abs(n.position[axis] - prev) > 1e-6) {
          n.position[axis] = prev;
          moved = true;
        }
      }
    }
    return {moved};
  }
}


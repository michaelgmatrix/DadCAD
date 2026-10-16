import * as THREE from 'three';

export function rectBounds(start, current) {
  const minX = Math.min(start[0], current[0]), maxX = Math.max(start[0], current[0]);
  const minY = Math.min(start[1], current[1]), maxY = Math.max(start[1], current[1]);
  return { minX, maxX, minY, maxY, path: `M ${minX} ${minY} H ${maxX} V ${maxY} H ${minX} Z` };
}

export function isObjectInMarquee(object3D, rect, viewportRect, camera) {
  if (!object3D) return false;
  const b = new THREE.Box3().setFromObject(object3D, true);
  const center = b.getCenter(new THREE.Vector3()).project(camera);
  const cx = (center.x + 1) * viewportRect.width / 2, cy = (1 - center.y) * viewportRect.height / 2;
  if (cx >= rect.minX && cx <= rect.maxX && cy >= rect.minY && cy <= rect.maxY) return true;

  let bMinX = Infinity, bMaxX = -Infinity, bMinY = Infinity, bMaxY = -Infinity;
  for (const x of [b.min.x, b.max.x]) {
    for (const y of [b.min.y, b.max.y]) {
      for (const z of [b.min.z, b.max.z]) {
        const p = new THREE.Vector3(x, y, z).project(camera);
        const px = (p.x + 1) * viewportRect.width / 2, py = (1 - p.y) * viewportRect.height / 2;
        if (px < bMinX) bMinX = px; if (px > bMaxX) bMaxX = px;
        if (py < bMinY) bMinY = py; if (py > bMaxY) bMaxY = py;
      }
    }
  }
  return !(bMaxX < rect.minX || bMinX > rect.maxX || bMaxY < rect.minY || bMinY > rect.maxY);
}

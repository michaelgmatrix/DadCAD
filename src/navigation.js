import * as THREE from 'three';

export function keyboardMoveDelta(camera, key, step, event = {}) {
  if ((event.ctrlKey || event.metaKey) && (key === 'arrowup' || key === 'arrowdown')) {
    return {dx: 0, dy: 0, dz: key === 'arrowup' ? step : -step};
  }
  return {...screenRelativeDelta(camera, key, step), dz: 0};
}

export function screenRelativeDelta(cam, key, delta) {
  cam.updateMatrixWorld(true);
  const camRight = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
  let rx = camRight.x, ry = camRight.y;
  const len = Math.hypot(rx, ry);
  if (len > 1e-4) {
    rx /= len;
    ry /= len;
  } else {
    rx = 1;
    ry = 0;
  }
  if (Math.abs(rx) < 1e-4) { rx = 0; ry = Math.sign(ry) || 1; }
  else if (Math.abs(ry) < 1e-4) { ry = 0; rx = Math.sign(rx) || 1; }
  let dx = 0, dy = 0;
  if (key === 'arrowright') { dx = rx * delta; dy = ry * delta; }
  else if (key === 'arrowleft') { dx = -rx * delta; dy = -ry * delta; }
  else if (key === 'arrowup') { dx = -ry * delta; dy = rx * delta; }
  else if (key === 'arrowdown') { dx = ry * delta; dy = -rx * delta; }
  return {
    dx: Object.is(dx, -0) ? 0 : dx,
    dy: Object.is(dy, -0) ? 0 : dy
  };
}

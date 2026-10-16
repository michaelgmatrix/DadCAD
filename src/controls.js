import * as THREE from 'three';

export const COLOR_UI_LIGHT = 0x12675e; // UI Theme Accent (Light mode: #12675e)
export const COLOR_UI_DARK = 0x2ba090;  // UI Theme Accent (Dark mode: #2ba090)
export const COLOR_ACTIVE = 0xf59e0b;   // Radiant Amber Gold highlight when active/dragging

export function getUiColor(isDark = false) {
  return isDark ? COLOR_UI_DARK : COLOR_UI_LIGHT;
}

export function updateGizmoTheme(transform, isDark = false) {
  const helper = transform.getHelper();
  const gizmoObj = helper.children.find(c => c.isTransformControlsGizmo);
  if (!gizmoObj) return;

  const color = getUiColor(isDark);

  if (typeof transform.setColors === 'function') {
    transform.setColors(color, color, color, COLOR_ACTIVE);
  }

  gizmoObj.materialLib.xAxis.color.setHex(color);
  gizmoObj.materialLib.yAxis.color.setHex(color);
  gizmoObj.materialLib.zAxis.color.setHex(color);
  gizmoObj.materialLib.active.color.setHex(COLOR_ACTIVE);

  gizmoObj.materialLib.xAxisTransparent.color.setHex(color);
  gizmoObj.materialLib.xAxisTransparent.opacity = isDark ? 0.35 : 0.28;
  gizmoObj.materialLib.xAxisTransparent.side = THREE.DoubleSide;

  gizmoObj.materialLib.yAxisTransparent.color.setHex(color);
  gizmoObj.materialLib.yAxisTransparent.opacity = isDark ? 0.35 : 0.28;
  gizmoObj.materialLib.yAxisTransparent.side = THREE.DoubleSide;

  gizmoObj.materialLib.zAxisTransparent.color.setHex(color);
  gizmoObj.materialLib.zAxisTransparent.opacity = isDark ? 0.35 : 0.28;
  gizmoObj.materialLib.zAxisTransparent.side = THREE.DoubleSide;

  gizmoObj.materialLib.activeTransparent.color.setHex(COLOR_ACTIVE);
  gizmoObj.materialLib.activeTransparent.opacity = 0.45;
  gizmoObj.materialLib.activeTransparent.side = THREE.DoubleSide;

  // Ensure handles render crisply without depth occlusion and use the UI color
  gizmoObj.traverse(child => {
    if (child.material) {
      child.material.depthTest = false;
      child.material.depthWrite = false;
      child.renderOrder = 999;
      if (['X', 'Y', 'Z', 'XY', 'YZ', 'XZ', 'XYZ', 'XYZE', 'E'].includes(child.name)) {
        child.material.color?.setHex(color);
        if (child.material._color) child.material._color.setHex(color);
      }
    }
  });
}

export function setupModernGizmo(transform, isDark = false) {
  const helper = transform.getHelper();
  const gizmoObj = helper.children.find(c => c.isTransformControlsGizmo);
  if (!gizmoObj) return;

  const effectiveDark = isDark || (typeof document !== 'undefined' && document.documentElement?.dataset?.theme === 'dark');

  // 1. Configure unified UI color materials (no clipart red/green/blue)
  updateGizmoTheme(transform, effectiveDark);

  function makeCone(pos, rot) {
    const g = new THREE.ConeGeometry(0.046, 0.13, 16);
    g.translate(0, 0.065, 0);
    const m = new THREE.Matrix4();
    if (rot) m.makeRotationFromEuler(new THREE.Euler(...rot));
    if (pos) m.setPosition(...pos);
    g.applyMatrix4(m);
    return g;
  }

  function makeSphereHandle(pos, radius = 0.052) {
    const g = new THREE.SphereGeometry(radius, 20, 20);
    if (pos) {
      const m = new THREE.Matrix4().setPosition(...pos);
      g.applyMatrix4(m);
    }
    return g;
  }

  function makeShaft(pos, rot) {
    const g = new THREE.CylinderGeometry(0.009, 0.009, 0.5, 12);
    g.translate(0, 0.25, 0);
    const m = new THREE.Matrix4();
    if (rot) m.makeRotationFromEuler(new THREE.Euler(...rot));
    if (pos) m.setPosition(...pos);
    g.applyMatrix4(m);
    return g;
  }

  function makeQuadrant(rot) {
    const g = new THREE.CircleGeometry(0.18, 24, 0, Math.PI / 2);
    if (rot) {
      const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot));
      g.applyMatrix4(m);
    }
    return g;
  }

  // 2. Translate mode graphics: Tactile precision spheres for moving (NO squares, NO cones)
  if (gizmoObj.gizmo.translate) {
    const translateSpheres = [
      [1, [-0.5, 0, 0]],
      [2, [0.5, 0, 0]],
      [4, [0, -0.5, 0]],
      [5, [0, 0.5, 0]],
      [7, [0, 0, -0.5]],
      [8, [0, 0, 0.5]],
    ];
    for (const [idx, pos] of translateSpheres) {
      const child = gizmoObj.gizmo.translate.children[idx];
      if (child) {
        child.geometry.dispose();
        child.geometry = makeSphereHandle(pos, 0.052);
      }
    }
    const translateShafts = [
      [0, null, [0, 0, -Math.PI / 2]],
      [3, null, null],
      [6, null, [Math.PI / 2, 0, 0]],
    ];
    for (const [idx, pos, rot] of translateShafts) {
      const child = gizmoObj.gizmo.translate.children[idx];
      if (child) {
        child.geometry.dispose();
        child.geometry = makeShaft(pos, rot);
      }
    }
    const translatePlanes = [
      [10, null],
      [11, [0, Math.PI / 2, Math.PI / 2]],
      [12, [Math.PI / 2, 0, 0]],
    ];
    for (const [idx, rot] of translatePlanes) {
      const child = gizmoObj.gizmo.translate.children[idx];
      if (child) {
        child.geometry.dispose();
        child.geometry = makeQuadrant(rot);
      }
    }
    const centerXYZ = gizmoObj.gizmo.translate.children[9];
    if (centerXYZ) {
      centerXYZ.geometry.dispose();
      centerXYZ.geometry = new THREE.SphereGeometry(0.048, 20, 20);
    }
  }

  // 3. Scale mode graphics: Directional ConeGeometry arrows for resizing (NO squares/cubes!)
  if (gizmoObj.gizmo.scale) {
    const scaleArrows = [
      [0, [-0.5, 0, 0], [0, 0, Math.PI / 2]],
      [2, [0.5, 0, 0], [0, 0, -Math.PI / 2]],
      [3, [0, -0.5, 0], [Math.PI, 0, 0]],
      [5, [0, 0.5, 0], null],
      [6, [0, 0, -0.5], [-Math.PI / 2, 0, 0]],
      [8, [0, 0, 0.5], [Math.PI / 2, 0, 0]],
    ];
    for (const [idx, pos, rot] of scaleArrows) {
      const child = gizmoObj.gizmo.scale.children[idx];
      if (child) {
        child.geometry.dispose();
        child.geometry = makeCone(pos, rot);
      }
    }
    const scaleShafts = [
      [1, null, [0, 0, -Math.PI / 2]],
      [4, null, null],
      [7, null, [Math.PI / 2, 0, 0]],
    ];
    for (const [idx, pos, rot] of scaleShafts) {
      const child = gizmoObj.gizmo.scale.children[idx];
      if (child) {
        child.geometry.dispose();
        child.geometry = makeShaft(pos, rot);
      }
    }
    const scalePlanes = [
      [9, null],
      [10, [0, Math.PI / 2, Math.PI / 2]],
      [11, [Math.PI / 2, 0, 0]],
    ];
    for (const [idx, rot] of scalePlanes) {
      const child = gizmoObj.gizmo.scale.children[idx];
      if (child) {
        child.geometry.dispose();
        child.geometry = makeQuadrant(rot);
      }
    }
    const centerXYZ = gizmoObj.gizmo.scale.children[12];
    if (centerXYZ) {
      centerXYZ.geometry.dispose();
      centerXYZ.geometry = new THREE.OctahedronGeometry(0.048, 0);
    }
  }

  function mergeBufferGeometries(geoms) {
    let totalPos = 0, totalNorm = 0, totalIdx = 0;
    for (const g of geoms) {
      totalPos += g.attributes.position.array.length;
      if (g.attributes.normal) totalNorm += g.attributes.normal.array.length;
      if (g.index) totalIdx += g.index.array.length;
      else totalIdx += g.attributes.position.count;
    }
    const posArr = new Float32Array(totalPos);
    const normArr = totalNorm ? new Float32Array(totalNorm) : null;
    const idxArr = new Uint32Array(totalIdx);

    let posOffset = 0, normOffset = 0, idxOffset = 0, vertexOffset = 0;

    for (const g of geoms) {
      const pos = g.attributes.position;
      posArr.set(pos.array, posOffset);
      posOffset += pos.array.length;

      if (normArr && g.attributes.normal) {
        normArr.set(g.attributes.normal.array, normOffset);
        normOffset += g.attributes.normal.array.length;
      }

      if (g.index) {
        for (let i = 0; i < g.index.count; i++) {
          idxArr[idxOffset++] = g.index.array[i] + vertexOffset;
        }
      } else {
        for (let i = 0; i < pos.count; i++) {
          idxArr[idxOffset++] = i + vertexOffset;
        }
      }
      vertexOffset += pos.count;
    }

    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    if (normArr) merged.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
    merged.setIndex(new THREE.BufferAttribute(idxArr, 1));
    return merged;
  }

  function makeTinkercadRotateIcon(radius = 0.52, rot = null) {
    const span = Math.PI * 0.45; // ~81 degrees arc
    const tube = new THREE.TorusGeometry(radius, 0.016, 12, 32, span);
    tube.rotateZ(-span / 2);

    const coneRadius = 0.045, coneHeight = 0.11;
    const makeArrow = (angle, dirSign) => {
      const p = new THREE.Vector3(radius * Math.cos(angle), radius * Math.sin(angle), 0);
      const tangent = new THREE.Vector3(-Math.sin(angle) * dirSign, Math.cos(angle) * dirSign, 0).normalize();
      const cone = new THREE.ConeGeometry(coneRadius, coneHeight, 16);
      cone.translate(0, coneHeight / 2, 0);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), tangent);
      const m = new THREE.Matrix4().compose(p, q, new THREE.Vector3(1, 1, 1));
      cone.applyMatrix4(m);
      return cone;
    };

    const arrowPos = makeArrow(span / 2, 1);
    const arrowNeg = makeArrow(-span / 2, -1);

    const merged = mergeBufferGeometries([tube, arrowPos, arrowNeg]);
    if (rot) {
      const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot));
      merged.applyMatrix4(m);
    }
    return merged;
  }

  // 4. Rotate mode graphics: Tinkercad-style separate curved rotate icons with directional arrows
  if (gizmoObj.gizmo.rotate) {
    // Hide outer trackball and screen-space gimbal rings (Tinkercad only uses per-axis rotate icons)
    const outerXYZE = gizmoObj.gizmo.rotate.children[0];
    if (outerXYZE) {
      outerXYZE.visible = false;
      outerXYZE.geometry.dispose();
      outerXYZE.geometry = new THREE.BufferGeometry();
    }
    const outerE = gizmoObj.gizmo.rotate.children[4];
    if (outerE) {
      outerE.visible = false;
      outerE.geometry.dispose();
      outerE.geometry = new THREE.BufferGeometry();
    }

    if (gizmoObj.picker?.rotate) {
      if (gizmoObj.picker.rotate.children[0]) gizmoObj.picker.rotate.children[0].visible = false;
      if (gizmoObj.picker.rotate.children[4]) gizmoObj.picker.rotate.children[4].visible = false;
    }
    transform.showXYZE = false;
    transform.showE = false;

    // Replace X, Y, Z with separate curved rotate icons with directional arrows
    const rotateIcons = [
      [1, [0, Math.PI / 2, 0]],   // X axis in YZ plane
      [2, [-Math.PI / 2, 0, 0]],  // Y axis in XZ plane
      [3, null],                  // Z axis in XY plane
    ];

    for (const [idx, rot] of rotateIcons) {
      const child = gizmoObj.gizmo.rotate.children[idx];
      if (child) {
        child.geometry.dispose();
        child.geometry = makeTinkercadRotateIcon(0.52, rot);
      }
    }
  }
}

export function createProtractorDial() {
  const group = new THREE.Group();
  group.name = 'tinkercadProtractor';
  group.visible = false;

  const discGeom = new THREE.CircleGeometry(0.72, 64);
  const discMat = new THREE.MeshBasicMaterial({
    color: COLOR_UI_LIGHT,
    transparent: true,
    opacity: 0.12,
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false
  });
  const disc = new THREE.Mesh(discGeom, discMat);
  disc.name = 'disc';
  group.add(disc);

  const ringGeom = new THREE.RingGeometry(0.68, 0.70, 64);
  const ringMat = new THREE.MeshBasicMaterial({
    color: COLOR_UI_LIGHT,
    transparent: true,
    opacity: 0.75,
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false
  });
  const ring = new THREE.Mesh(ringGeom, ringMat);
  ring.name = 'ring';
  group.add(ring);

  const tickPoints = [];
  for (let i = 0; i < 360; i += 5) {
    const rad = (i * Math.PI) / 180;
    const isMajor = i % 45 === 0;
    const isMid = i % 15 === 0;
    const innerR = isMajor ? 0.54 : isMid ? 0.60 : 0.64;
    const outerR = 0.68;
    tickPoints.push(
      innerR * Math.cos(rad), innerR * Math.sin(rad), 0.001,
      outerR * Math.cos(rad), outerR * Math.sin(rad), 0.001
    );
  }
  const tickGeom = new THREE.BufferGeometry();
  tickGeom.setAttribute('position', new THREE.Float32BufferAttribute(tickPoints, 3));
  const tickMat = new THREE.LineBasicMaterial({
    color: COLOR_UI_LIGHT,
    transparent: true,
    opacity: 0.7,
    depthTest: false
  });
  const ticks = new THREE.LineSegments(tickGeom, tickMat);
  ticks.name = 'ticks';
  group.add(ticks);

  const needlePoints = [0, 0, 0.002, 0.70, 0, 0.002];
  const needleGeom = new THREE.BufferGeometry();
  needleGeom.setAttribute('position', new THREE.Float32BufferAttribute(needlePoints, 3));
  const needleMat = new THREE.LineBasicMaterial({
    color: COLOR_ACTIVE,
    linewidth: 2,
    transparent: true,
    opacity: 1,
    depthTest: false
  });
  const needle = new THREE.Line(needleGeom, needleMat);
  needle.name = 'needle';
  group.add(needle);

  group.renderOrder = 998;
  return group;
}

export function updateProtractorDial(dial, axis, angleRad = 0, isDark = false) {
  if (!dial) return;
  const color = isDark ? COLOR_UI_DARK : COLOR_UI_LIGHT;
  const disc = dial.getObjectByName('disc');
  if (disc) disc.material.color.setHex(color);
  const ring = dial.getObjectByName('ring');
  if (ring) ring.material.color.setHex(color);
  const ticks = dial.getObjectByName('ticks');
  if (ticks) ticks.material.color.setHex(color);

  // Orient to plane perpendicular to axis
  const ax = (axis || 'Z').toUpperCase();
  if (ax === 'X') {
    dial.rotation.set(0, Math.PI / 2, 0);
  } else if (ax === 'Y') {
    dial.rotation.set(-Math.PI / 2, 0, 0);
  } else {
    dial.rotation.set(0, 0, 0);
  }

  const needle = dial.getObjectByName('needle');
  if (needle) {
    needle.rotation.set(0, 0, angleRad);
  }
}

// Clean no-ops for backward compatibility (labels removed as requested)
export function createAnchorBadges() {
  return { group: new THREE.Group() };
}

export function updateAnchorBadges() {}

export function updateTransformHud(el, info) {
  if (!el) return;
  if (!info) {
    el.hidden = true;
    return;
  }
  const { mode, axis, val, delta, prop } = info;
  el.hidden = false;
  const axisClass = (axis && ['x', 'y', 'z'].includes(axis.toLowerCase())) ? axis.toLowerCase() : 'all';
  const deltaSign = delta > 0 ? `+${delta}` : `${delta}`;
  el.innerHTML = `
    <span class="hud-axis ${axisClass}">${axis || mode}</span>
    <span>${prop}: <strong>${val} mm</strong></span>
    ${delta !== undefined && Math.abs(delta) > 0.001 ? `<span class="hud-delta">${deltaSign} mm</span>` : ''}
  `;
}

export function getModifierFactor(event) {
  if (!event) return 1;
  const shift = event.shiftKey ? 2 : 1;
  const ctrl = (event.ctrlKey || event.metaKey) ? 0.5 : 1;
  return shift * ctrl;
}

export function createTinkercadGizmo() {
  const root = new THREE.Group();
  root.name = 'tinkercadGizmoRoot';
  root.visible = false;

  // 1. Dashed bounding box lines
  const linesGeom = new THREE.BufferGeometry();
  const linesMat = new THREE.LineDashedMaterial({
    color: 0x475569,
    dashSize: 2,
    gapSize: 1.5,
    depthTest: false, depthWrite: false,
    transparent: true,
    opacity: 0.55
  });
  const linesMesh = new THREE.LineSegments(linesGeom, linesMat);
  linesMesh.name = 'dashedLines';
  linesMesh.renderOrder = 997;
  root.add(linesMesh);

  // 2. Interactive handles group
  const handles = new THREE.Group();
  handles.name = 'handles';
  root.add(handles);

  // Materials
  const cornerMat = new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, depthWrite: false });
  const midMat = new THREE.MeshBasicMaterial({ color: 0x1e293b, depthTest: false, depthWrite: false });
  const edgeMat = new THREE.LineBasicMaterial({ color: 0x0f172a, depthTest: false, depthWrite: false });

  function makeCornerBox(name, sign) {
    const boxG = new THREE.PlaneGeometry(2.8, 2.8);
    const mesh = new THREE.Mesh(boxG, cornerMat.clone());
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(boxG), edgeMat);
    edges.renderOrder = 1001;
    mesh.add(edges);
    mesh.name = name;
    mesh.userData = { type: 'resize-corner', sign };
    mesh.renderOrder = 1000;
    handles.add(mesh);
    return mesh;
  }

  function makeMidBox(name, axis, sign) {
    const boxG = new THREE.PlaneGeometry(2, 2);
    const mesh = new THREE.Mesh(boxG, midMat.clone());
    mesh.name = name;
    mesh.userData = { type: 'resize-mid', axis, sign };
    mesh.renderOrder = 1000;
    handles.add(mesh);
    return mesh;
  }

  // 4 corners on bed
  makeCornerBox('corner_0', [-1, -1]); // minX, minY
  makeCornerBox('corner_1', [1, -1]);  // maxX, minY
  makeCornerBox('corner_2', [1, 1]);   // maxX, maxY
  makeCornerBox('corner_3', [-1, 1]);  // minX, maxY

  // 4 midpoints on bed
  makeMidBox('mid_x0', 'x', -1); // minX, cy
  makeMidBox('mid_x1', 'x', 1);  // maxX, cy
  makeMidBox('mid_y0', 'y', -1); // cx, minY
  makeMidBox('mid_y1', 'y', 1);  // cx, maxY

  // Top height handle
  const topG = new THREE.PlaneGeometry(2.8, 2.8);
  const topMesh = new THREE.Mesh(topG, cornerMat.clone());
  const topOutline = new THREE.LineSegments(new THREE.EdgesGeometry(topG), edgeMat);
  topOutline.renderOrder = 1001;
  topMesh.add(topOutline);
  topMesh.name = 'top_z';
  topMesh.userData = { type: 'resize-top', axis: 'z' };
  topMesh.renderOrder = 1000;
  handles.add(topMesh);

  // Top elevation cone (points up)
  const coneG = new THREE.ConeGeometry(1.9, 4.2, 16);
  coneG.translate(0, 2.1, 0);
  coneG.rotateX(Math.PI / 2); // points along +Z
  const coneMesh = new THREE.Mesh(coneG, midMat.clone());
  coneMesh.name = 'elevate_z';
  coneMesh.userData = { type: 'elevate', axis: 'z', cone: true };
  coneMesh.renderOrder = 1000;
  handles.add(coneMesh);

  // Double-ended arcs lie in their actual rotation planes.
  function makeRotateIconMesh(name, axis, rotation) {
    const start = Math.PI * 0.15, end = Math.PI * 0.85;
    const shape = new THREE.Shape();
    shape.absarc(0, 0, 3.1, start, end, false);
    shape.lineTo(2.5 * Math.cos(end), 2.5 * Math.sin(end));
    shape.absarc(0, 0, 2.5, end, start, true);
    shape.closePath();
    const material = new THREE.MeshBasicMaterial({color:0x1e293b,depthTest:false,depthWrite:false,side:THREE.DoubleSide});
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape, 32), material);
    for (const [angle, direction] of [[start, -1], [end, 1]]) {
      const point = new THREE.Vector2(2.8 * Math.cos(angle), 2.8 * Math.sin(angle));
      const tangent = new THREE.Vector2(-Math.sin(angle), Math.cos(angle)).multiplyScalar(direction);
      const normal = new THREE.Vector2(Math.cos(angle), Math.sin(angle));
      const tip = point.clone().addScaledVector(tangent, 1.2);
      const base = point.clone().addScaledVector(tangent, -0.5);
      const arrow = new THREE.Shape();
      arrow.moveTo(tip.x, tip.y);
      arrow.lineTo(base.x + normal.x * 0.9, base.y + normal.y * 0.9);
      arrow.lineTo(base.x - normal.x * 0.9, base.y - normal.y * 0.9);
      arrow.closePath();
      const head = new THREE.Mesh(new THREE.ShapeGeometry(arrow), material);
      head.renderOrder = 1001;
      mesh.add(head);
    }
    // A spherical hit target remains usable when an axis is seen edge-on.
    mesh.add(new THREE.Mesh(new THREE.SphereGeometry(3.8, 12, 8), new THREE.MeshBasicMaterial({transparent:true,opacity:0,depthTest:false,depthWrite:false})));
    mesh.name = name;
    mesh.userData = {type:'rotate',axis};
    mesh.rotation.set(...rotation);
    mesh.renderOrder = 1000;
    handles.add(mesh);
  }
  makeRotateIconMesh('rot_z', 'Z', [0, 0, 0]);
  makeRotateIconMesh('rot_x', 'X', [0, Math.PI / 2, 0]);
  makeRotateIconMesh('rot_y', 'Y', [-Math.PI / 2, 0, 0]);

  return root;
}

export function updateTinkercadGizmo(gizmo, box3, isDark = false) {
  if (!gizmo) return;
  if (!box3 || box3.isEmpty()) {
    gizmo.visible = false;
    return;
  }
  gizmo.visible = true;

  const min = box3.min, max = box3.max;
  const cx = (min.x + max.x) / 2;
  const cy = (min.y + max.y) / 2;
  const cz = (min.z + max.z) / 2;
  if (!gizmo.userData.selectionCenter) gizmo.userData.selectionCenter = new THREE.Vector3();
  gizmo.userData.selectionCenter.set(cx, cy, cz);
  const sx = max.x - min.x;
  const sy = max.y - min.y;
  const sz = max.z - min.z;

  const bz = min.z; // base z
  const topZ = max.z;
  const elevZ = topZ + Math.max(9, sz * 0.18);
  const rotOffset = Math.max(7, Math.min(18, Math.hypot(sx, sy) * 0.16));

  // 1. Update dashed lines
  const lines = [
    // Base perimeter
    min.x, min.y, bz,  max.x, min.y, bz,
    max.x, min.y, bz,  max.x, max.y, bz,
    max.x, max.y, bz,  min.x, max.y, bz,
    min.x, max.y, bz,  min.x, min.y, bz,

  ];

  const dashedMesh = gizmo.getObjectByName('dashedLines');
  if (dashedMesh) {
    let positions = dashedMesh.geometry.getAttribute('position');
    if (!positions || positions.array.length !== lines.length) {
      positions = new THREE.Float32BufferAttribute(lines, 3);
      dashedMesh.geometry.setAttribute('position', positions);
    } else {
      positions.array.set(lines);
      positions.needsUpdate = true;
    }
    let distances = dashedMesh.geometry.getAttribute('lineDistance');
    if (!distances || distances.count !== positions.count) {
      distances = new THREE.Float32BufferAttribute(new Float32Array(positions.count), 1);
      dashedMesh.geometry.setAttribute('lineDistance', distances);
    }
    let distance = 0;
    for (let i = 0; i < positions.count; i += 2) {
      distances.setX(i, distance);
      distance += Math.hypot(lines[i*3+3]-lines[i*3], lines[i*3+4]-lines[i*3+1], lines[i*3+5]-lines[i*3+2]);
      distances.setX(i+1, distance);
    }
    distances.needsUpdate = true;
    dashedMesh.geometry.computeBoundingSphere();
    dashedMesh.material.color.setHex(isDark ? 0x64748b : 0x475569);
  }

  const handles = gizmo.getObjectByName('handles');
  if (!handles) return;

  const handleColor = isDark ? 0xd1d5db : 0x1e293b;

  // Position 4 corners
  const c0 = handles.getObjectByName('corner_0');
  if (c0) c0.position.set(min.x, min.y, bz);
  const c1 = handles.getObjectByName('corner_1');
  if (c1) c1.position.set(max.x, min.y, bz);
  const c2 = handles.getObjectByName('corner_2');
  if (c2) c2.position.set(max.x, max.y, bz);
  const c3 = handles.getObjectByName('corner_3');
  if (c3) c3.position.set(min.x, max.y, bz);

  // Position 4 midpoints
  const mx0 = handles.getObjectByName('mid_x0');
  if (mx0) { mx0.position.set(min.x, cy, bz); mx0.material.color.setHex(handleColor); }
  const mx1 = handles.getObjectByName('mid_x1');
  if (mx1) { mx1.position.set(max.x, cy, bz); mx1.material.color.setHex(handleColor); }
  const my0 = handles.getObjectByName('mid_y0');
  if (my0) { my0.position.set(cx, min.y, bz); my0.material.color.setHex(handleColor); }
  const my1 = handles.getObjectByName('mid_y1');
  if (my1) { my1.position.set(cx, max.y, bz); my1.material.color.setHex(handleColor); }

  // Top resize handle
  const top = handles.getObjectByName('top_z');
  if (top) top.position.set(cx, cy, topZ);

  // Elevation cone
  const elev = handles.getObjectByName('elevate_z');
  if (elev) { elev.position.set(cx, cy, elevZ); elev.material.color.setHex(handleColor); }

  // Rotate curved arrows
  const rz = handles.getObjectByName('rot_z');
  if (rz) { rz.position.set(cx, min.y - rotOffset, bz); rz.material.color.setHex(handleColor); }
  const rx = handles.getObjectByName('rot_x');
  if (rx) { rx.position.set(cx, max.y + rotOffset, topZ + rotOffset); rx.material.color.setHex(handleColor); }
  const ry = handles.getObjectByName('rot_y');
  if (ry) { ry.position.set(max.x + rotOffset, cy, topZ + rotOffset); ry.material.color.setHex(handleColor); }
}

const handlePlaneUp = new THREE.Vector3();
const handlePlaneRight = new THREE.Vector3();
const handlePlaneNormal = new THREE.Vector3();
const handleOrientation = new THREE.Matrix4();

// Keep controls legible and equally easy to grab at every zoom level.
export function orientTinkercadHandles(gizmo, camera, viewportHeight) {
  if (!gizmo.visible || !viewportHeight) return;
  const unit = (camera.top - camera.bottom) / camera.zoom / viewportHeight * 4;
  const handles = gizmo.getObjectByName('handles');
  for (const handle of handles.children) {
    handle.scale.setScalar(unit);
    if (handle.userData.type === 'rotate') {
      const axis = handle.userData.axis;
      handlePlaneNormal.set(axis === 'X' ? 1 : 0, axis === 'Y' ? 1 : 0, axis === 'Z' ? 1 : 0);
      // The arc bows along local +Y; point that away from the selection so
      // its open side faces the object, independent of camera orientation.
      handlePlaneUp.copy(handle.position).sub(gizmo.userData.selectionCenter);
      handlePlaneUp.addScaledVector(handlePlaneNormal, -handlePlaneUp.dot(handlePlaneNormal));
      if (handlePlaneUp.lengthSq() > 1e-8) {
        handlePlaneUp.normalize();
        handlePlaneRight.crossVectors(handlePlaneUp, handlePlaneNormal).normalize();
        handleOrientation.makeBasis(handlePlaneRight, handlePlaneUp, handlePlaneNormal);
        handle.quaternion.setFromRotationMatrix(handleOrientation);
      }
    } else if (!handle.userData.cone) handle.quaternion.copy(camera.quaternion);
  }
}

// Project pointer travel onto world Z. The top view uses upward screen travel
// because Z points directly into the camera and has no visible projection.
export function heightDragDelta(camera, viewportHeight, dx, dy) {
  const unitsPerPixel = (camera.top - camera.bottom) / camera.zoom / viewportHeight;
  const zInView = new THREE.Vector3(0, 0, 1).applyQuaternion(camera.quaternion.clone().invert());
  const lengthSquared = zInView.x * zInView.x + zInView.y * zInView.y;
  if (lengthSquared < 0.04) return -dy * unitsPerPixel;
  return (dx * zInView.x - dy * zInView.y) * unitsPerPixel / lengthSquared;
}

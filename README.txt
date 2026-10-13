ThinkerCAD — portable offline CAD

Open dist/ThinkerCAD.html in a current desktop browser. You can copy that one
HTML file to another computer. No installation, server, account, internet
connection, or neighboring files are needed to use it. WebGL2 and WebAssembly
must be available. Chrome on macOS was used for browser validation.

START
Click a shape on the left. Click a model or its object row to select it.
Shift-click selects multiple objects. Drag a part across the XY workplane,
or use Move and Rotate handles. Right-drag orbits; middle-drag pans;
Shift-right-drag also pans; scrolling zooms. F fits the selection or model.
The mounting-plate example creates an editable 70 x 44 x 6 mm plate with
four 6 mm through-holes. Ungroup it to adjust its individual parts.

PRECISION AND UNITS
All editor dimensions and positions are millimeters. The Dimensions fields
are the unrotated local-axis extents. Position is the object center. World
bounds show the rotated extents. Rotation applies about global X, then Y,
then Z. Numeric entries bypass movement and angle snapping. Drop to bed
places the lowest point of each selected object at Z = 0.

Dimensions are supported from 0.01 to 10,000 mm. Center positions are limited
to +/-100,000 mm. This is a finite-precision triangle-mesh tool, not an exact
analytic CAD kernel. Curves are faceted at 24, 64, or 128 segments; use Fine
before grouping when you need smoother surfaces. Grouped and imported meshes
have baked topology. Standard binary STL stores 32-bit floating-point
coordinates; absolute precision decreases at very large coordinates. Keep
small parts near the origin. The fractional-size regression case is tested
within 0.00001 mm, not a universal accuracy guarantee for every model.

SOLIDS AND HOLES
Group unites selected solids and subtracts selected holes. Export performs
the same operation for all included objects, even ungrouped ones. A hole
preview is a transparent cutting tool, not part of the exported object.
Ungroup restores the source parts. When a group has been scaled or rotated,
the restored parts are baked meshes that preserve the group's transformation.
Nested groups retain their immediate parts; deeper histories are flattened.
Overlapping solids become a union. Disconnected solids can share a file.
Parts touching only at an edge or point are rejected: overlap them to join,
or separate them. Empty cuts and open/inconsistently oriented meshes are
rejected. Export checks the resulting mesh's status, oriented edge pairs,
vertex connectivity, and positive volume.

EXPORT
STL: binary STL, coordinates in millimeters, Z up. STL does not formally
store units. Select millimeters in the slicer and disable automatic scaling.
The export dialog reports physical bounds, volume, triangle count, and shells.
It warns about geometry below the bed and outside the displayed bed.

OBJ: geometry in meters, Y up. A 100 mm object exports as 0.1 units.
Coordinates are rotated (x,y,z) -> (x,z,-y) and divided by 1000, preserving
face winding. Verify Unity's model import scale and resulting bounds.
OBJ export does not include UVs, textures, materials, or authored normals.
No Unity Editor import or physical print was performed during validation.

SAVE AND REOPEN
Save project downloads an editable .thinkercad.json file. Open restores it.
STL import accepts binary and ASCII files; explicitly select millimeters,
inches, or meters. Import preserves size and centers the part on the bed.
Local workspace recovery is best-effort and browser-dependent. Save project
files before moving the HTML, switching browsers, or closing your workspace.
Downloads are local; no models or account data are uploaded.

LIMITS
300 objects; imported STL up to 30 MB and 500,000 triangles; project files
up to 50 MB. Undo retains at most 40 entries, trimming older entries against
an approximate 25 MB serialized-history budget. A single large entry may
exceed that budget. Complex boolean work can take time but runs in a worker.
The renderer redraws on changes, not in a permanent animation loop.
The desktop layout is intended for windows at least 850 pixels wide.
This is a mesh solid modeler: no sketch constraints, text tools, fillets,
assemblies, or automatic print support generation are included.

KEYBOARD
M Move; R Rotate; D Drop to bed; F Fit; Escape Clear selection.
Delete/Backspace Delete. Arrow keys Move in XY by the move-snap interval;
Shift multiplies that interval by ten. With snap off, arrows move 0.1 mm.
Ctrl/Cmd A Select all; Ctrl/Cmd D Duplicate; Ctrl/Cmd G Group;
Ctrl/Cmd S Save; Ctrl/Cmd Z Undo; Ctrl/Cmd Shift Z Redo.

DEVELOPMENT
Source is in src/. Node.js is required only to rebuild or run tests:
  npm ci
  npm test
  npm run build
The distributable is dist/ThinkerCAD.html. There are no runtime HTTP imports.
The build embeds Three.js, Manifold WASM, a geometry worker, styles, and code.
Pinned dependency versions and dependency licenses are retained. Bundled
library licenses are also embedded in the HTML file.

Browser checks are in tests/browser.mjs and use Playwright with desktop
Chrome. Set PLAYWRIGHT_MODULE to a resolvable Playwright module if it is not
installed in the project, then run node tests/browser.mjs. The test opens
file:// directly with the browser context offline, exercises the UI, checks
exported dimensions, and saves screenshots and sample outputs in test-results.

Geometry tests cover exact boxes, fractional dimensions, 90-degree and
arbitrary Euler rotations, overlapping unions, through-hole volume, all
seven primitive meshes, STL round trips and unit conversion, OBJ scale and
winding, disconnected shells, malformed input, and edge/point-only contact.

LIBRARIES
Three.js 0.186.1 — MIT license — https://threejs.org/
Manifold 3.5.4 — Apache-2.0 license — https://manifoldcad.org/
Geometry API reference: https://manifoldcad.org/docs/jsapi/

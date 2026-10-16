DadCAD — portable offline CAD

Open dist/DadCAD.html in a current desktop browser. You can copy that one
HTML file to another computer. No installation, server, account, internet
connection, or neighboring files are needed to use it. WebGL2 and WebAssembly
must be available. Chrome on macOS was used for browser validation.

START
Click a shape on the left. Click a model or its object row to select it.
Shift-click selects multiple objects. Drag a part across the XY workplane,
or use the square resize handles, lift cone, and curved rotation arrows. Rotation is free; hold Shift to snap to 15 degrees. Right-drag orbits; middle-drag pans;
Shift-right-drag also pans; scrolling zooms. F fits the selection or model.
The mounting-plate example creates an editable 70 x 44 x 6 mm plate with
four 6 mm through-holes. Ungroup it to adjust its individual parts.

DISTRIBUTE
Select two or more objects and click Distribute next to Align. Auto detects
an elongated axis or an existing ring; other arrangements use an XY grid.
Choose Along X/Y/Z, Grid, or Circle to override the suggestion. Axis spacing
uses equal edge gaps and leaves the other coordinates unchanged. Grids use
equal-size cells and center the final incomplete row. Circles use equal angles.
Grid and circle preserve each object's Z position, size, and rotation.

Enter a gap in millimeters, or leave it blank to reuse available spacing
where possible (overlapping layouts default to 5 mm). Grid columns and circle
radius can also be set explicitly. Circle clearance uses conservative bounds
and may leave extra room around irregular shapes. The bounds preview shows
current positions dashed and proposed positions solid. Apply makes one undoable
change; Cancel or Escape leaves the model unchanged. Only selected objects move.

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
Save project downloads an editable .dadcad.json file. Open restores it.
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
This is a mesh solid modeler: no sketch constraints, text tools, recessed fillets,
assemblies, or automatic print support generation are included.

KEYBOARD
R Ruler; L Align; T Day / Night toggle; D Drop to bed; F Fit; Escape Clear selection / close align.
Delete/Backspace Delete. Arrow keys move screen-relative in XY by the move-snap interval;
Cmd/Ctrl + Up/Down moves vertically by that interval. Shift doubles the interval. With snap off, arrows move 0.1 mm.
Ctrl/Cmd A Select all; Ctrl/Cmd D Duplicate; Ctrl/Cmd G Group;
Ctrl/Cmd S Save; Ctrl/Cmd Z Undo; Ctrl/Cmd Shift Z Redo.

DEVELOPMENT
Source is in src/. Node.js is required only to rebuild or run tests:
  npm ci
  npm test
  npm run build
The distributable is dist/DadCAD.html. There are no runtime HTTP imports.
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
eight primitive meshes, STL round trips and unit conversion, OBJ scale and
winding, disconnected shells, malformed input, and edge/point-only contact.

LIBRARIES
Three.js 0.186.1 — MIT license — https://threejs.org/
Manifold 3.5.4 — Apache-2.0 license — https://manifoldcad.org/
Geometry API reference: https://manifoldcad.org/docs/jsapi/

HOLE CUT PREVIEW AND LAY FLAT
Show hole cuts is enabled by default. Overlapping holes preview the actual subtraction continuously while dragging; red translucent cutters remain editable. Group commits the cut. Disable Show hole cuts to inspect the original solids.
Lay flat automatically rotates the most downward-facing supporting mesh face onto the build plate using the smallest rotation and drops the object to Z = 0. It works on each selected object and supports Undo. Curved shapes use a mesh facet. Drop to bed preserves rotation.

EDGE TREATMENTS AND RULER
Size, position, and rotation are in a collapsed inspector panel.
Select one object and choose Edges. Click individual highlighted edges,
choose rounded Bevel or flat Chamfer, adjust radius/face width and bevel
smoothness, then Apply. The original shape is retained for later adjustments
through Edges, including after moving, rotating, or scaling. Applying a
further mesh deformation discards this edge history; Undo restores it.
Only exterior supporting straight edges are supported, up to 128 selected
edges and source meshes up to 20,000 triangles. Recessed fillets and continuous
curved-edge treatments are not supported. Invalid amounts are rejected.
Treating a group bakes its geometry; Undo restores its ungroupable sources.

Ruler places a draggable origin on the workplane. Select minimum endpoint,
midpoint, or maximum endpoint, then edit signed offsets or world dimensions
in the ruler panel or beside the object. Both single objects and selections
are supported. World resizing holds the selected reference fixed and can
keep proportions; rotated geometry is baked to preserve world-axis scaling.
Millimeter/inch display conversion does not change project or export units.
Ruler settings are saved in project files and local recovery.

The edge and ruler changes were checked with Node geometry/UI tests and the
standalone build. Chrome was not launched for this validation.

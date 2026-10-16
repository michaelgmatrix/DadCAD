import {createStudioPreview} from './studio-preview.js';
import {initWorkspaceLayout} from './workspace-layout.js';
import * as THREE from 'three';
import {exactWorldBounds} from './world-bounds.js';
import {findPlacement,findDuplicatePlacement} from './placement.js';
import {Ruler,rulerMeasurement,rulerGapMeasurement,resizeWorldNode} from './ruler.js';
import {EdgeEditor,edgeSignature} from './edge-editor.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {prepareHeightResize,resizeHeightFromStart} from './height-resize.js';
import {createHoleOutline} from './hole-outline.js';
import {createHoleMaterial,markSolidSurface} from './hole-material.js';
import {CutPreview} from './cut-preview.js';
import {layLowestFaceOnBed} from './surface.js';
import {screenRelativeDelta,keyboardMoveDelta} from './navigation.js';
import {rectBounds,isObjectInMarquee} from './marquee.js';
import {alignObjects,isAligned,stackObjectsZ,AlignTracker} from './align.js';
import {createDistributeTool} from './distribute-ui.js';
import {createProtractorDial,updateProtractorDial,createTinkercadGizmo,updateTinkercadGizmo,orientTinkercadHandles,heightDragDelta,getModifierFactor} from './controls.js';
import {exportGLTF,exportGLB,exportGLTFText} from './gltf-export.js';

const $=id=>document.getElementById(id), clone=x=>structuredClone(x), axes=['X','Y','Z'], rad=Math.PI/180;
const fmt=(n,d=3)=>Number(n.toFixed(d)).toLocaleString('en-US',{maximumFractionDigits:d,useGrouping:false});
const escapeHTML=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let savedColors=[], nodes=[], selected=new Set(), undoStack=[],redoStack=[], dirty=false, busy=false, savedTitle='Untitled project', alignMode=false;
const alignTracker=new AlignTracker();
let lastAlignSelection=new Set();
let edgeEditor=null,ruler=null;
let pendingPointerMove=null;
let renderPending=false, toastTimer, recoveryTimer, currentView='iso', exportResult=null, exportSequence=0, engineFailed=false;
const workerURL=URL.createObjectURL(new Blob([WORKER_SOURCE],{type:'text/javascript'}));
const worker=new Worker(workerURL);URL.revokeObjectURL(workerURL);
let requestID=0;const pending=new Map();
function engine(op,...args){if(engineFailed)return Promise.reject(Error('Geometry engine unavailable. Reload the app.'));return new Promise((resolve,reject)=>{const id=++requestID;pending.set(id,{resolve,reject});worker.postMessage({id,op,args})})}
worker.onmessage=({data})=>{const p=pending.get(data.id);if(!p)return;pending.delete(data.id);data.error?p.reject(Error(data.error)):p.resolve(data.result)};
worker.onerror=e=>{engineFailed=true;for(const p of pending.values())p.reject(Error('Geometry worker failed: '+e.message));pending.clear();$('kernelStatus').textContent='Geometry engine unavailable';toast('Geometry engine failed. Use a current desktop browser.',true)};
function toast(message,error=false){$('toast').textContent=message;$('toast').classList.toggle('error',error);$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,error?8500:3600)}
async function task(label,fn){if(busy)return;if(edgeEditor?.active)edgeEditor.close();busy=true;$('busyText').textContent=label;$('busy').hidden=false;updateButtons();try{return await fn()}catch(e){toast(e.message,true)}finally{busy=false;$('busy').hidden=true;updateButtons()}}
function snapshot(){return {nodes:clone(nodes),selected:[...selected],savedColors:[...savedColors],name:$('projectName').value,ruler:ruler?.getState()}}
function pushUndo(s){undoStack.push(s);while(undoStack.length>40)undoStack.shift();let bytes=0;for(let i=undoStack.length-1;i>=0;i--){bytes+=JSON.stringify(undoStack[i]).length;if(bytes>25000000&&i>0){undoStack.splice(0,i);break}}redoStack=[]}
function changed(){dirty=true;$('saveState').textContent='Unsaved changes';clearTimeout(recoveryTimer);recoveryTimer=setTimeout(()=>{try{localStorage.setItem('dadcad.recovery.v1',JSON.stringify(project()));$('saveState').textContent=dirty?'Recovery stored · save a file':'Project file saved'}catch{$('saveState').textContent='Save project to keep your work'}},800);updateButtons()}
function project(){return {format:'dadcad',version:1,units:'mm',name:$('projectName').value.trim()||'Untitled project',nodes:clone(nodes),savedColors:[...savedColors],bed:Number($('bedSize').value),ruler:ruler?.getState()}}
async function restore(s){await ensureAll(s.nodes);nodes=clone(s.nodes);savedColors=cleanColors(s.savedColors);selected=new Set(s.selected.filter(id=>nodes.some(n=>n.id===id)));$('projectName').value=s.name;ruler?.loadState(s.ruler);rebuild();changed()}
async function commit(fn){const before=snapshot();try{await fn();for(const n of nodes){if(n.size.some(v=>!Number.isFinite(v)||v<.01||v>10000)||n.position.some(v=>!Number.isFinite(v)||Math.abs(v)>100000)||n.rotation.some(v=>!Number.isFinite(v)))throw Error('Dimensions must be 0.01–10,000 mm and positions within ±100,000 mm.')}await ensureAll(nodes);pushUndo(before);rebuild();changed()}catch(e){nodes=before.nodes;savedColors=cleanColors(before.savedColors);selected=new Set(before.selected);rebuild();throw e}}
function selection(){return nodes.filter(n=>selected.has(n.id))}
function newNode(type,overrides={}){return {id:crypto.randomUUID(),type,name:({box:'Box',cylinder:'Cylinder',sphere:'Sphere',cone:'Cone',paraboloid:'Paraboloid',wedge:'Wedge',torus:'Torus',hex:'Hexagon',mesh:'Imported mesh',group:'Group'})[type],size:type==='torus'?[30,30,9]:[20,20,20],position:type==='torus'?[0,0,4.5]:[0,0,10],rotation:[0,0,0],segments:64,color:'#e6a06b',hole:false,...overrides}}
const geometryCache=new Map(), meshCacheSource=new Map(), objects=new Map();
function key(n){return n.mesh?n.id+':mesh':n.type+':'+n.segments}
async function ensure(n){const k=key(n),source=n.mesh?JSON.stringify(n.mesh):null;if(geometryCache.has(k)&&(!n.mesh||meshCacheSource.get(k)===source))return;if(geometryCache.has(k)){geometryCache.get(k).dispose();geometryCache.delete(k)}const data=n.mesh||await engine('primitive',n.type,n.segments);if(n.mesh)meshCacheSource.set(k,source);storeGeometry(n,data)}
function storeGeometry(n,data){const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(data.vertices,3));g.setIndex(data.triangles);g.computeVertexNormals();g.computeBoundingBox();geometryCache.set(key(n),g);if(n.mesh)meshCacheSource.set(key(n),JSON.stringify(n.mesh));}

async function ensureAll(items){await Promise.all(items.map(ensure))}

const scene=new THREE.Scene();scene.background=new THREE.Color('#edf1eb');
let renderer;try{renderer=new THREE.WebGLRenderer({antialias:true,alpha:false,stencil:true,powerPreference:'low-power'})}catch(e){$('emptyState').replaceChildren();const title=document.createElement('h1');title.textContent='WebGL2 is unavailable';const message=document.createElement('p');message.textContent='Enable hardware acceleration in your browser, then reopen this file in a current desktop browser.';$('emptyState').append(title,message);$('kernelStatus').textContent='Graphics initialization failed';worker.terminate();throw e}renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.setSize(600,600);$('canvasHost').appendChild(renderer.domElement);
const camera=new THREE.OrthographicCamera(-100,100,100,-100,0.1,1000000);camera.up.set(0,0,1);camera.position.set(180,-230,210);
const orbit=new OrbitControls(camera,renderer.domElement);orbit.target.set(0,0,0);orbit.enableDamping=false;orbit.mouseButtons={LEFT:null,MIDDLE:THREE.MOUSE.PAN,RIGHT:THREE.MOUSE.ROTATE};orbit.screenSpacePanning=true;orbit.minZoom=.0001;orbit.maxZoom=2000;orbit.addEventListener('change',()=>{invalidate()});
scene.add(new THREE.HemisphereLight(0xffffff,0x7d897c,2.6));const light=new THREE.DirectionalLight(0xffffff,3.2);light.position.set(-150,-170,350);scene.add(light);const fill=new THREE.DirectionalLight(0xc7e3ff,1);fill.position.set(150,100,50);scene.add(fill);
const modelGroup=new THREE.Group();scene.add(modelGroup);let bedGroup;
const studioPreview=createStudioPreview({renderer,scene,keyLight:light,fillLight:fill,getMeshes:()=>objects.values(),getBed:()=>bedGroup,invalidate});
const holeOutlines=new Map();
function clearHoleOutlines(){for(const outline of holeOutlines.values()){scene.remove(outline);outline.geometry.dispose();outline.material.dispose();}holeOutlines.clear();}
const cutPreview=new CutPreview({scene,getNodes:()=>nodes.filter(n=>!n.hidden),getObjects:()=>objects,invalidate,pixelRatio:renderer.getPixelRatio()});
function pickableModels(){return [...objects.values()].filter(o=>o.visible);}

const alignGuideGroup=new THREE.Group();scene.add(alignGuideGroup);
const protractorDial=createProtractorDial();scene.add(protractorDial);
const tinkercadGizmo=createTinkercadGizmo();tinkercadGizmo.traverse(o=>{if(o.material){o.material.transparent=true;o.material.depthWrite=false;}});scene.add(tinkercadGizmo);
function invalidate(){if(renderPending)return;renderPending=true;requestAnimationFrame(()=>{flushPointerMove();renderPending=false;orientTinkercadHandles(tinkercadGizmo,camera,renderer.domElement.clientHeight);for(const [id,outline]of holeOutlines){const n=nodes.find(x=>x.id===id);if(n?.hidden){outline.visible=false;continue;}outline.userData.update(camera,document.documentElement.dataset.theme==='dark',selected.has(id),selected.has(id)?0x477b9e:(document.documentElement.dataset.theme==='dark'?0xa6b4be:0x526575));}if(edgeEditor?.active)tinkercadGizmo.visible=false;edgeEditor?.render();ruler?.render();cutPreview.update();renderer.render(scene,camera)})}
function resize(){const {width,height}=$('canvasHost').getBoundingClientRect();renderer.setSize(width,height);const aspect=width/height;camera.left=-100*aspect;camera.right=100*aspect;camera.top=100;camera.bottom=-100;camera.updateProjectionMatrix();invalidate()}
new ResizeObserver(resize).observe($('canvasHost'));
function labelSprite(text,color='#758773'){const c=document.createElement('canvas');c.width=192;c.height=64;const cx=c.getContext('2d');cx.fillStyle=color;cx.font='24px sans-serif';cx.textAlign='center';cx.fillText(text,96,39);const texture=new THREE.CanvasTexture(c);const mat=new THREE.SpriteMaterial({map:texture,transparent:true,depthTest:false});const s=new THREE.Sprite(mat);s.scale.set(13,4.3,1);return s}
function makeBed(){if(bedGroup){scene.remove(bedGroup);bedGroup.traverse(o=>{o.geometry?.dispose();o.material?.map?.dispose();o.material?.dispose()})}bedGroup=new THREE.Group();scene.add(bedGroup);const size=Number($('bedSize').value),h=size/2;const isDark=document.documentElement.dataset.theme==='dark';const bg=new THREE.Mesh(new THREE.PlaneGeometry(size,size),new THREE.MeshBasicMaterial({color:isDark?0x1d231f:0xe4eadd,side:THREE.FrontSide}));markSolidSurface(bg.material,false);bg.position.z=-.15;bedGroup.add(bg);const points=[],major=[];for(let x=-h;x<=h+.001;x+=5){const dest=Math.abs(x%10)<.01?major:points;dest.push(-h,x,0,h,x,0,x,-h,0,x,h,0)}for(const [p,color,opacity] of [[points,isDark?0x2d3a33:0xb6c5ae,isDark?.35:.30],[major,isDark?0x3e5246:0xa5b99c,isDark?.6:.48]]){const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));bedGroup.add(new THREE.LineSegments(g,new THREE.LineBasicMaterial({color,transparent:true,opacity})))}const outline=new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-h,-h,.01),new THREE.Vector3(h,-h,.01),new THREE.Vector3(h,h,.01),new THREE.Vector3(-h,h,.01)]),new THREE.LineBasicMaterial({color:isDark?0x4a6a57:0x93ad88}));bedGroup.add(outline);for(let v=Math.ceil(-h/50)*50;v<=h;v+=50){const a=labelSprite(String(v),isDark?'#8ca395':'#758773');a.position.set(v,-h-5,0);bedGroup.add(a);const b=labelSprite(String(v),isDark?'#8ca395':'#758773');b.position.set(-h-7,v,0);bedGroup.add(b)}for(const [to,c] of [[new THREE.Vector3(20,0,.04),0xb8796c],[new THREE.Vector3(0,20,.04),0x699565]]){const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0,0,.04),to]),new THREE.LineBasicMaterial({color:c}));bedGroup.add(line)}studioPreview.applyBed();invalidate()}
function nodeMatrix(n){return new THREE.Matrix4().compose(new THREE.Vector3(...n.position),new THREE.Quaternion().setFromEuler(new THREE.Euler(...n.rotation.map(x=>x*rad),'ZYX')),new THREE.Vector3(...n.size))}
function applyObject(n){const o=objects.get(n.id);if(!o)return;o.position.fromArray(n.position);o.rotation.set(...n.rotation.map(x=>x*rad),'ZYX');o.scale.fromArray(n.size);o.updateMatrixWorld(true);}
function bounds(items=selection()){const b=new THREE.Box3();for(const n of items){if(n.hidden)continue;const o=objects.get(n.id);if(o)b.union(exactWorldBounds(o))}return b}
function rebuild(){clearHoleOutlines();for(const o of objects.values()){for(const child of o.children){child.geometry?.dispose();child.material?.dispose()}o.material.dispose();modelGroup.remove(o)}objects.clear();for(const n of nodes){const g=geometryCache.get(key(n));if(!g)continue;const material=n.hole?createHoleMaterial(renderer.getPixelRatio()):markSolidSurface(new THREE.MeshStandardMaterial({color:n.color,roughness:.67,metalness:.03,flatShading:true,side:THREE.FrontSide}));const o=new THREE.Mesh(g,material);studioPreview.applyMesh(o);o.userData.id=n.id;o.userData.color=n.color;if(n.hidden)o.visible=false;if(n.hole){const outline=createHoleOutline(o,0x526575);if(n.hidden)outline.visible=false;holeOutlines.set(n.id,outline);scene.add(outline)}modelGroup.add(o);objects.set(n.id,o);applyObject(n)}const needed=new Set(nodes.map(key));for(const [k,g]of geometryCache){if(k.endsWith(':mesh')&&!needed.has(k)){g.dispose();geometryCache.delete(k);meshCacheSource.delete(k)}}cutPreview.rebuild();updateSelection();$('emptyState').hidden=nodes.length>0;$('objectCount').textContent=nodes.length;invalidate()}
function updateSelection(){if(edgeEditor?.active&&(selected.size!==1||!selected.has(edgeEditor.node.id)))edgeEditor.close();for(const n of nodes){const o=objects.get(n.id);if(o?.material.emissive)o.material.emissive.set(selected.has(n.id)&&!n.hole?'#153b29':'#000000')}const b=bounds();updateTinkercadGizmo(tinkercadGizmo,selected.size?b:null,document.documentElement.dataset.theme==='dark');const selSame=selected.size===lastAlignSelection.size&&[...selected].every(id=>lastAlignSelection.has(id));if(!selSame){alignTracker.clear();lastAlignSelection=new Set(selected)}if(selected.size<2&&alignMode)toggleAlignMode(false);else if(alignMode)updateAlignHud();updateObjectList();updateInspector();updateButtons();invalidate()}
function updateObjectList(){$('objects').replaceChildren();if(!nodes.length){const p=document.createElement('p');p.className='emptyobjects';p.textContent='Your parts will appear here.';$('objects').append(p);return}for(const n of nodes){const b=document.createElement('button');b.className='objectrow'+(selected.has(n.id)?' selected':'')+(n.hidden?' is-hidden':'');const swatch=document.createElement('span');swatch.className='swatch'+(n.hole?' ishole':'');swatch.style.background=n.color;const label=document.createElement('span');label.textContent=n.name+(n.hidden?' (hidden)':'');label.title='Double-click to rename';label.ondblclick=e=>{e.stopPropagation();const val=prompt('Rename component or group:',n.name);if(val!==null&&val.trim()){task('Renaming…',()=>commit(()=>n.name=val.trim().slice(0,80)))}};const hideBtn=document.createElement('button');hideBtn.type='button';hideBtn.className='hiderow';hideBtn.textContent=n.hidden?'👁️‍🗨️':'👁';hideBtn.title=(n.hidden?'Show ':'Hide ')+n.name;hideBtn.onclick=e=>{e.stopPropagation();task(n.hidden?'Showing object…':'Hiding object…',()=>commit(()=>{n.hidden=!n.hidden;if(n.hidden)selected.delete(n.id);else selected.add(n.id)}))};const renameBtn=document.createElement('button');renameBtn.type='button';renameBtn.className='renamerow';renameBtn.textContent='✏️';renameBtn.title='Rename '+n.name;renameBtn.onclick=e=>{e.stopPropagation();const val=prompt('Rename component or group:',n.name);if(val!==null&&val.trim()){task('Renaming…',()=>commit(()=>n.name=val.trim().slice(0,80)))}};const type=document.createElement('small');type.textContent=n.hole?'HOLE':n.type==='group'?'GROUP':'';b.append(swatch,label,hideBtn,renameBtn,type);b.title=n.name+(n.hidden?' (hidden)':'');b.onclick=e=>{if(busy)return;if(n.hidden){task('Showing object…',()=>commit(()=>{n.hidden=false;if(e.shiftKey)selected.add(n.id);else selected=new Set([n.id])}));return;}if(e.shiftKey){selected.has(n.id)?selected.delete(n.id):selected.add(n.id)}else selected=new Set([n.id]);updateSelection()};$('objects').append(b)}}
function isCurvedNode(n){if(!n)return false;if(['box','wedge','hex'].includes(n.type))return false;if(['cylinder','sphere','cone','paraboloid','torus'].includes(n.type))return true;const name=(n.name||'').toLowerCase();for(const t of ['cylinder','sphere','cone','paraboloid','torus'])if(name.includes(t))return true;return !n.mesh}
function syncSegmentsSelect(sel,value,placeholderValue=null){if(!sel)return;Array.from(sel.options).forEach(opt=>{if(opt.dataset&&opt.dataset.custom)opt.remove()});const valStr=value!=null?String(value):'',standardValues=['24','64','128','256'];if(valStr&&!standardValues.includes(valStr)){const opt=document.createElement('option');opt.value=valStr;opt.textContent=`Custom · ${valStr} segments`;opt.dataset.custom='true';sel.appendChild(opt)}if(valStr)sel.value=valStr;else if(placeholderValue!==null)sel.value=placeholderValue}
function updateInspector(transformOnly=false){const s=selection(),one=s.length===1,n=s[0];$('noSelection').hidden=!!s.length;$('inspector').hidden=!one;$('multiInspector').hidden=s.length<2;$('selectionCount').textContent=s.length?`${s.length} SELECTED`:'NO SELECTION';if(!s.length)return;const b=bounds(),size=b.getSize(new THREE.Vector3()).toArray(),dim=size.map(v=>fmt(v)).join(' × ');if(one){$('objectName').value=n.name;$('color').value=n.color;if(!transformOnly)updateColors();$('solid').classList.toggle('active',!n.hole);$('hole').classList.toggle('active',n.hole);$('holeNote').hidden=!n.hole;for(const kind of ['size','position','rotation'])for(let i=0;i<3;i++)$(`${kind}${i}`).value=Number(n[kind][i].toFixed(6));syncSegmentsSelect($('segments'),n.segments);if(isCurvedNode(n)){$('segments').disabled=false;$('resolutionNote').textContent='Curves export as the facets shown.'}else if(['box','wedge','hex'].includes(n.type)){$('segments').disabled=true;$('resolutionNote').textContent='Planar shape; curve resolution does not apply.'}else{$('segments').disabled=true;$('resolutionNote').textContent='Baked mesh; curve resolution is fixed.'}$('worldBounds').textContent=dim;$('zRange').textContent=`Z ${fmt(b.min.z)} to ${fmt(b.max.z)}${b.min.z<-.001?' · below bed':''}`}else{$('multiTitle').textContent=`${s.length} objects selected`;$('multiBounds').textContent=dim;const curved=s.filter(isCurvedNode),multiSel=$('multiSegments'),multiNote=$('multiResolutionNote');if(multiSel){if(!curved.length){multiSel.disabled=true;syncSegmentsSelect(multiSel,null,'');if(multiNote)multiNote.textContent='No adjustable curved objects selected.'}else{multiSel.disabled=false;const allSame=curved.every(n=>n.segments===curved[0].segments);if(allSame){syncSegmentsSelect(multiSel,curved[0].segments);if(multiNote)multiNote.textContent=`Applies to ${curved.length} curved object${curved.length>1?'s':''}.`}else{syncSegmentsSelect(multiSel,null,'');if(multiNote)multiNote.textContent=`Mixed resolutions · applies to ${curved.length} curved object${curved.length>1?'s':''}.`}}}}}
function updateButtons(){const count=selected.size;$('edgeTool').disabled=busy||count!==1;$('rulerToggle').disabled=busy;for(const id of ['duplicate','delete','drop','layFlat','customColor'])if($(id))$(id).disabled=busy||!count;if($('hide'))$('hide').disabled=busy||!count;if($('showAll'))$('showAll').disabled=busy||!nodes.some(n=>n.hidden);$('group').disabled=busy||count<2||!selection().some(n=>!n.hole);$('ungroup').disabled=busy||!selection().some(n=>n.sources?.length);$('align').disabled=busy||count<2;$('distribute').disabled=busy||count<2;$('align').classList.toggle('active',alignMode);$('undo').disabled=busy||!undoStack.length;$('redo').disabled=busy||!redoStack.length;$('export').disabled=busy||!nodes.some(n=>!n.hole&&!n.hidden);for(const id of ['newProject','openProject','saveProject','importSTL'])$(id).disabled=busy;document.querySelectorAll('.shape').forEach(b=>b.disabled=busy);}
for(const kind of ['size','position','rotation'])for(let i=0;i<3;i++){const label=document.createElement('label');const axis=document.createElement('span');axis.textContent=axes[i];axis.className=axes[i].toLowerCase();const input=document.createElement('input');input.type='number';input.id=`${kind}${i}`;input.setAttribute('aria-label',`${kind} ${axes[i]}`);input.step=kind==='rotation'?'1':'.1';if(kind==='size'){input.min='.01';input.max='10000'}label.append(axis,input);$(`${kind}Fields`).append(label);input.addEventListener('change',()=>{const n=selection()[0],value=Number(input.value);if(busy||!n)return;if(input.value.trim()===''||!Number.isFinite(value)||(kind==='size'&&(value<.01||value>10000))||(kind==='position'&&Math.abs(value)>100000)){toast('Enter a valid value. Dimensions: 0.01–10,000 mm; positions: ±100,000 mm.',true);updateInspector();return}task('Updating dimensions…',()=>commit(()=>{if(kind==='size'&&$('lockRatio').checked){const ratio=value/n.size[i];const next=n.size.map(v=>v*ratio);if(next.some(v=>v<.01||v>10000))throw Error('Proportional size is outside 0.01–10,000 mm.');n.size=next}else n[kind][i]=value}))})}

ruler=new Ruler({viewport:$('viewport'),canvas:renderer.domElement,camera,getBedSize:()=>Number($('bedSize').value),getBounds:()=>{const b=bounds();if(!b.isEmpty())return b;const vis=nodes.filter(n=>!n.hidden);return bounds(vis);},getOccluders:()=>Array.from(objects.values()),getTargets:()=>nodes.filter(n=>!selected.has(n.id)&&!n.hidden).map(n=>({id:n.id,name:n.name,object:objects.get(n.id)})).filter(n=>n.object),invalidate,setOrbit:value=>orbit.enabled=value,snap:()=>Number($('snap').value),onChange:changed,onToggle:(enabled)=>{if(enabled&&!selected.size){const vis=nodes.find(n=>!n.hidden);if(vis){selected=new Set([vis.id]);updateSelection();}}},onEdit:(kind,axis,value)=>{
  if(busy)return;
  if(!selected.size){const vis=nodes.find(n=>!n.hidden);if(vis){selected=new Set([vis.id]);updateSelection();}else return;}
  task('Updating ruler measurement…',()=>commit(()=>{
    const b=bounds(),measurement=rulerMeasurement(b,ruler.origin,ruler.reference);
    if(kind==='Offset'){const delta=value-measurement.offset[axis];for(const n of selection())n.position[axis]+=delta;}
    else if(kind==='Gap'){
      if(value<0)throw Error('Enter a gap of zero or greater. Negative readings indicate overlap.');
      const target=ruler.targetBounds();if(!target)throw Error('Choose another part to measure against.');
      const gap=rulerGapMeasurement(b,target)[axis],delta=gap.direction*(value-gap.value);
      for(const n of selection())n.position[axis]+=delta;
    }else{
      if(value<.01||value>10000)throw Error('Dimensions must be 0.01–10,000 mm.');
      const factors=[1,1,1],ratio=value/measurement.size[axis];if($('rulerProportions').checked)factors.fill(ratio);else factors[axis]=ratio;
      for(const n of selection()){const resized=resizeWorldNode(n,objects.get(n.id).geometry,measurement.anchor.toArray(),factors);delete n.edgeTreatment;Object.assign(n,resized);}
    }
  }));
}});
edgeEditor=new EdgeEditor({scene,camera,canvas:renderer.domElement,engine,invalidate,onActive:active=>{
  document.querySelector('.rightpanel').classList.toggle('editing-edges',active);ruler.suspend(active);
  if(active){document.querySelector('.rightpanel').scrollTop=0;cutPreview.setEnabled(false);tinkercadGizmo.visible=false;}
  else{renderer.domElement.style.cursor='default';updateInspector();cutPreview.setEnabled(true);updateTinkercadGizmo(tinkercadGizmo,selected.size?bounds():null,document.documentElement.dataset.theme==='dark');}
},onApply:(id,result,settings)=>task('Applying edge treatment…',()=>commit(()=>{
  const n=nodes.find(n=>n.id===id);if(!n)throw Error('The selected object no longer exists.');
  delete n.sources;delete n.sourceSize;delete n.sourceCenter;delete n.sourceTransform;
  Object.assign(n,{type:'mesh',mesh:result.mesh,size:result.size,position:result.center,rotation:[0,0,0]});
  n.edgeTreatment={...settings,frame:{size:[...n.size],position:[...n.position],rotation:[...n.rotation]},signature:edgeSignature(n)};
}))});
$('edgeTool').onclick=async()=>{
  if(edgeEditor.active){edgeEditor.close();return;}if(busy||selected.size!==1)return;
  const n=selection()[0],base=n.edgeTreatment&&n.edgeTreatment.signature===edgeSignature(n)?n.edgeTreatment.base:n;
  $('edgeTool').textContent='Opening…';$('edgeTool').disabled=true;
  try{const raw=base.mesh||await engine('primitive',base.type,base.segments);if(raw.triangles.length>60000)throw Error('Edge editing supports meshes up to 20,000 triangles. Use a lower-resolution source shape.');if(selected.size===1&&selected.has(n.id)&&!busy)edgeEditor.open(n,objects.get(n.id),raw);}catch(e){toast(e.message,true);}finally{$('edgeTool').textContent='Edges';updateButtons();}
};

const shapeSVG={box:'<path d="M8 15 31 5 52 16 29 27Z" fill="#efbc92"/><path d="M8 15v25l21 12V27Z" fill="#d59b71"/><path d="M29 27v25l23-12V16Z" fill="#bf7f59"/>',cylinder:'<path d="M10 15v27c0 13 40 13 40 0V15" fill="#89a5ba"/><ellipse cx="30" cy="15" rx="20" ry="9" fill="#aec5d4"/>',sphere:'<circle cx="30" cy="29" r="23" fill="#bbaa86"/><ellipse cx="25" cy="23" rx="15" ry="17" fill="#d0c3a8"/>',cone:'<path d="M30 4 7 45Q30 60 53 45Z" fill="#9cac8c"/><path d="M30 4 7 45Q19 52 30 51Z" fill="#bac8a8"/>',paraboloid:'<path d="M8 44Q8 20 30 5Q52 20 52 44C52 56 8 56 8 44Z" fill="#8aaab8"/><path d="M8 44Q8 20 30 5V53C18 53 8 50 8 44Z" fill="#b4ced8"/><ellipse cx="30" cy="44" rx="22" ry="9" fill="#7193a4"/>',wedge:'<path d="m7 43 25-36 21 34-23 13Z" fill="#be9ca0"/><path d="m7 43 25-36-2 47Z" fill="#d9b7bc"/>',torus:'<ellipse cx="30" cy="31" rx="21" ry="14" fill="none" stroke="#89aaa5" stroke-width="12"/><path d="M9 28C10 10 50 10 51 28" fill="none" stroke="#accbc5" stroke-width="10"/>',hex:'<path d="m9 14 20-9 21 10-2 27-19 11L8 41Z" fill="#ac9ab7"/><path d="m9 14 20-9 21 10-20 13Z" fill="#ccbdd3"/><path d="M30 28v25l18-11 2-27Z" fill="#9585a2"/>'};
function placementObstacles(){return [...objects.values()].filter(o=>o.visible).map(o=>{const b=exactWorldBounds(o);return {min:b.min.toArray(),max:b.max.toArray()};});}
function createPaletteShape(type,preferred){
  return task('Creating shape…',()=>commit(()=>{
    if(nodes.length>=300)throw Error('The workspace limit is 300 objects.');
    const n=newNode(type),center=preferred||(selected.size?bounds().getCenter(new THREE.Vector3()).toArray():[0,0]);
    const position=findPlacement(n.size,center,placementObstacles(),Number($('bedSize').value),Number($('snap').value));
    if(!position)throw Error('No clear space for this shape. Move existing objects or increase the grid size.');
    n.position=position;nodes.push(n);selected=new Set([n.id]);
  }));
}
let paletteDrag=null;
const paletteDragImage=document.createElement('canvas');
paletteDragImage.width=paletteDragImage.height=1;
function clearPaletteDrag(){
  if(paletteDrag?.preview){scene.remove(paletteDrag.preview);paletteDrag.preview.geometry.dispose();paletteDrag.preview.material.dispose();}
  paletteDrag=null;invalidate();
}
for(const type of Object.keys(shapeSVG)){
  const btn=document.createElement('button');btn.className='shape';btn.dataset.shape=type;btn.draggable=true;
  btn.title='Click to add, or drag onto the workplane';
  btn.innerHTML=`<svg viewBox="0 0 60 60" aria-hidden="true">${shapeSVG[type]}</svg><span>${newNode(type).name}</span>`;
  btn.onclick=()=>createPaletteShape(type);
  btn.addEventListener('dragstart',e=>{
    if(busy){e.preventDefault();return;}clearPaletteDrag();
    e.dataTransfer.setData('text/plain',type);e.dataTransfer.effectAllowed='copy';
    e.dataTransfer.setDragImage(paletteDragImage,0,0);
    const size=newNode(type).size,box=new THREE.BoxGeometry(...size),preview=new THREE.LineSegments(new THREE.EdgesGeometry(box),new THREE.LineBasicMaterial({color:0x12675e,depthTest:false,transparent:true,opacity:.8}));
    box.dispose();preview.visible=false;preview.renderOrder=1000;scene.add(preview);
    paletteDrag={type,size,preview,occupied:placementObstacles()};
  });
  btn.addEventListener('dragend',clearPaletteDrag);$('palette').append(btn);
}
function paletteDropPosition(e){
  setRay(e);
  const point=raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0,0,1),0),new THREE.Vector3());
  if(!point)return null;
  return findPlacement(paletteDrag.size,point.toArray(),paletteDrag.occupied,Number($('bedSize').value),Number($('snap').value));
}
renderer.domElement.addEventListener('dragover',e=>{
  if(!paletteDrag||busy)return;e.preventDefault();
  const position=paletteDropPosition(e);e.dataTransfer.dropEffect=position?'copy':'none';
  paletteDrag.preview.visible=!!position;if(position)paletteDrag.preview.position.set(...position);invalidate();
});
renderer.domElement.addEventListener('dragleave',()=>{if(paletteDrag){paletteDrag.preview.visible=false;invalidate();}});
renderer.domElement.addEventListener('drop',e=>{
  if(!paletteDrag)return;e.preventDefault();
  const type=paletteDrag.type,position=paletteDropPosition(e);clearPaletteDrag();
  if(busy)return;
  if(!position){toast('No clear placement here. Use the 3D or Top view and leave space on the workplane.',true);return;}
  createPaletteShape(type,position);
});

let dragState=null,lassoState=null,tinkercadDrag=null;
const lasso=document.createElementNS('http://www.w3.org/2000/svg','svg');lasso.id='lassoOverlay';const lassoPath=document.createElementNS('http://www.w3.org/2000/svg','path');lasso.append(lassoPath);$('viewport').append(lasso);
function moveLasso(e){const r=$('viewport').getBoundingClientRect(),rect=rectBounds(lassoState.start,[e.clientX-r.left,e.clientY-r.top]);lassoPath.setAttribute('d',rect.path);selected=new Set(lassoState.base);if(rect.maxX-rect.minX>2||rect.maxY-rect.minY>2)for(const n of nodes){if(n.hidden)continue;const o=objects.get(n.id);if(isObjectInMarquee(o,rect,r,camera))selected.add(n.id)}updateSelection(false)}
function endLasso(){if(!lassoState)return;lassoState=null;lassoPath.setAttribute('d','');orbit.enabled=true;updateSelection()}

function startTinkercadDrag(e,handleObj){
  orbit.enabled=false;
  renderer.domElement.setPointerCapture(e.pointerId);
  const sel=selection(),b=bounds(),center=b.getCenter(new THREE.Vector3()),size=b.getSize(new THREE.Vector3()),uData=handleObj.userData,isDark=document.documentElement.dataset.theme==='dark';
  if(handleObj.material?.color){
    handleObj.userData._origColor=handleObj.material.color.getHex();
    handleObj.material.color.setHex(0xf59e0b);
  }
  let plane;
  if(uData.type==='resize-corner'||uData.type==='resize-mid'){
    plane=new THREE.Plane(new THREE.Vector3(0,0,1),-handleObj.position.z);
  }else if(uData.type==='resize-top'||uData.type==='elevate'){
    const camDir=camera.getWorldDirection(new THREE.Vector3());
    camDir.z=0;
    if(camDir.lengthSq()<1e-4)camDir.set(0,-1,0);
    else camDir.normalize();
    const normal=camDir.clone().negate();
    plane=new THREE.Plane(normal,-normal.dot(center));
  }else if(uData.type==='rotate'){
    const ax=(uData.axis||'Z').toUpperCase();
    const normal=ax==='X'?new THREE.Vector3(1,0,0):ax==='Y'?new THREE.Vector3(0,1,0):new THREE.Vector3(0,0,1);
    plane=new THREE.Plane(normal,-normal.dot(center));
    protractorDial.position.copy(center);
    updateProtractorDial(protractorDial,ax,0,isDark);
    protractorDial.visible=true;
  }
  const startPt=new THREE.Vector3();
  if(!raycaster.ray.intersectPlane(plane,startPt)&&uData.type!=='resize-top'&&uData.type!=='elevate'){orbit.enabled=true;protractorDial.visible=false;return;}
  tinkercadDrag={handle:handleObj,type:uData.type,userData:uData,plane,startPt,startX:e.clientX,startY:e.clientY,initialBounds:{min:b.min.clone(),max:b.max.clone(),center:center.clone(),size:size.clone()},initialNodes:sel.map(n=>({id:n.id,size:[...n.size],position:[...n.position],rotation:[...n.rotation]})),snapshot:snapshot(),moving:false};
}

const raycaster=new THREE.Raycaster(),pointer=new THREE.Vector2();
function setRay(e){const r=renderer.domElement.getBoundingClientRect();pointer.set((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1);raycaster.setFromCamera(pointer,camera)}
renderer.domElement.addEventListener('pointerdown',e=>{
  pendingPointerMove=null;
  if(e.button!==0||busy)return;
  setRay(e);
  if(edgeEditor?.pick(e))return;
  if(ruler?.pointerDown(raycaster.ray,e))return;
  if(selected.size&&tinkercadGizmo.visible){
    const handleGroup=tinkercadGizmo.getObjectByName('handles');
    if(handleGroup){
      const hits=raycaster.intersectObjects(handleGroup.children,true);
      if(hits.length>0){
        let h=hits[0].object;
        while(h&&h!==handleGroup){if(h.userData?.type)break;h=h.parent}
        if(h?.userData?.type){
          startTinkercadDrag(e,h);
          return;
        }
      }
    }
  }
  const hit=raycaster.intersectObjects(pickableModels(),false)[0];
  if(!hit){
    const r=$('viewport').getBoundingClientRect();
    lassoState={start:[e.clientX-r.left,e.clientY-r.top],base:e.shiftKey?[...selected]:[]};
    if(!e.shiftKey){selected.clear();updateSelection()}
    orbit.enabled=false;
    renderer.domElement.setPointerCapture(e.pointerId);
    return;
  }
  const id=hit.object.userData.id;
  if(e.shiftKey){
    selected.has(id)?selected.delete(id):selected.add(id);
    updateSelection();
    return;
  }
  if(!selected.has(id)){
    selected=new Set([id]);
    updateSelection();
  }
  const plane=new THREE.Plane(new THREE.Vector3(0,0,1),-hit.point.z),start=raycaster.ray.intersectPlane(plane,new THREE.Vector3());
  if(!start)return;
  dragState={x:e.clientX,y:e.clientY,start,plane,initial:selection().map(n=>({id:n.id,position:[...n.position]})),snapshot:snapshot(),moving:false};
  renderer.domElement.setPointerCapture(e.pointerId);
});
function processPointerMove(e){
  if(edgeEditor?.active){edgeEditor.hover(e);return;}
  if(lassoState){moveLasso(e);return}
  if(tinkercadDrag){
    const td=tinkercadDrag;
    if(!td.moving&&Math.hypot(e.clientX-td.startX,e.clientY-td.startY)<3)return;
    if(!td.moving&&td.type==='resize-top'){
      let preparedAny=false;
      for(const initial of td.initialNodes){
        const n=nodes.find(n=>n.id===initial.id),prepared=prepareHeightResize(n,objects.get(n.id).geometry);
        if(prepared){const oldKey=key(n),oldGeometry=geometryCache.get(oldKey);Object.assign(n,prepared);storeGeometry(n,n.mesh);if(oldKey===key(n))oldGeometry.dispose();preparedAny=true;}
      }
      if(preparedAny){rebuild();td.initialNodes=selection().map(n=>({id:n.id,size:[...n.size],position:[...n.position],rotation:[...n.rotation]}));}
    }
    td.moving=true;
    setRay(e);
    const curPt=new THREE.Vector3();
    if(!raycaster.ray.intersectPlane(td.plane,curPt)&&td.type!=='resize-top'&&td.type!=='elevate')return;
    const snap=Number($('snap').value),isDark=document.documentElement.dataset.theme==='dark';
    if(td.type==='resize-corner'){
      const isProportional=Boolean(e.shiftKey);
      const speedFactor=(e.ctrlKey||e.metaKey)?0.5:1;
      let deltaX=(curPt.x-td.startPt.x)*speedFactor;
      let deltaY=(curPt.y-td.startPt.y)*speedFactor;
      const [signX,signY]=td.userData.sign;
      const W0=td.initialBounds.size.x, D0=td.initialBounds.size.y, H0=td.initialBounds.size.z;
      let sFactorX, sFactorY, sFactorZ;
      const anchorX=signX===1?td.initialBounds.min.x:td.initialBounds.max.x;
      const anchorY=signY===1?td.initialBounds.min.y:td.initialBounds.max.y;
      const anchorZ=td.initialBounds.min.z;
      if(isProportional){
        const changeX=(deltaX*signX)/W0, changeY=(deltaY*signY)/D0;
        const rel=Math.abs(changeX)>Math.abs(changeY)?changeX:changeY;
        let s=Math.max(0.01/Math.min(W0,D0),1+rel);
        if(snap){
          let newW=Math.max(0.01,Math.round((W0*s)/snap)*snap);
          s=newW/W0;
        }
        sFactorX=s; sFactorY=s; sFactorZ=s;
      }else{
        let newW=W0+deltaX*signX, newD=D0+deltaY*signY;
        if(snap){
          newW=Math.round(newW/snap)*snap;
          newD=Math.round(newD/snap)*snap;
        }
        newW=Math.max(0.01,Math.min(10000,newW));
        newD=Math.max(0.01,Math.min(10000,newD));
        sFactorX=newW/W0; sFactorY=newD/D0; sFactorZ=1;
      }
      for(const item of td.initialNodes){
        const n=nodes.find(n=>n.id===item.id);
        n.size[0]=Math.max(0.01,Math.min(10000,Math.round(item.size[0]*sFactorX*100)/100));
        n.size[1]=Math.max(0.01,Math.min(10000,Math.round(item.size[1]*sFactorY*100)/100));
        if(isProportional) n.size[2]=Math.max(0.01,Math.min(10000,Math.round(item.size[2]*sFactorZ*100)/100));
        n.position[0]=anchorX+(item.position[0]-anchorX)*sFactorX;
        n.position[1]=anchorY+(item.position[1]-anchorY)*sFactorY;
        if(isProportional) n.position[2]=anchorZ+(item.position[2]-anchorZ)*sFactorZ;
        applyObject(n);
      }
      updateTinkercadGizmo(tinkercadGizmo,bounds(),isDark);
      updateInspector(true);

      invalidate();
    }else if(td.type==='resize-mid'){
      const isProportional=Boolean(e.shiftKey);
      const speedFactor=(e.ctrlKey||e.metaKey)?0.5:1;
      const axis=td.userData.axis, sign=td.userData.sign;
      const W0=td.initialBounds.size.x, D0=td.initialBounds.size.y;
      let delta=((axis==='x'?curPt.x-td.startPt.x:curPt.y-td.startPt.y)*speedFactor);
      if(isProportional){
        const origDim=axis==='x'?W0:D0;
        let newDim=origDim+delta*sign;
        if(snap)newDim=Math.max(0.01,Math.round(newDim/snap)*snap);
        const s=Math.max(0.01,newDim)/origDim;
        const anchorX=axis==='x'?(sign===1?td.initialBounds.min.x:td.initialBounds.max.x):td.initialBounds.center.x;
        const anchorY=axis==='y'?(sign===1?td.initialBounds.min.y:td.initialBounds.max.y):td.initialBounds.center.y;
        for(const item of td.initialNodes){
          const n=nodes.find(n=>n.id===item.id);
          n.size[0]=Math.max(0.01,Math.min(10000,Math.round(item.size[0]*s*100)/100));
          n.size[1]=Math.max(0.01,Math.min(10000,Math.round(item.size[1]*s*100)/100));
          n.position[0]=anchorX+(item.position[0]-anchorX)*s;
          n.position[1]=anchorY+(item.position[1]-anchorY)*s;
          applyObject(n);
        }
        updateTinkercadGizmo(tinkercadGizmo,bounds(),isDark);
        updateInspector(true);

      }else if(axis==='x'){
        let newW=W0+delta*sign;
        if(snap)newW=Math.round(newW/snap)*snap;
        newW=Math.max(0.01,Math.min(10000,newW));
        const s=newW/W0, anchorX=sign===1?td.initialBounds.min.x:td.initialBounds.max.x;
        for(const item of td.initialNodes){
          const n=nodes.find(n=>n.id===item.id);
          n.size[0]=Math.max(0.01,Math.min(10000,Math.round(item.size[0]*s*100)/100));
          n.position[0]=anchorX+(item.position[0]-anchorX)*s;
          applyObject(n);
        }
        updateTinkercadGizmo(tinkercadGizmo,bounds(),isDark);
        updateInspector(true);

      }else{
        let newD=D0+delta*sign;
        if(snap)newD=Math.round(newD/snap)*snap;
        newD=Math.max(0.01,Math.min(10000,newD));
        const s=newD/D0, anchorY=sign===1?td.initialBounds.min.y:td.initialBounds.max.y;
        for(const item of td.initialNodes){
          const n=nodes.find(n=>n.id===item.id);
          n.size[1]=Math.max(0.01,Math.min(10000,Math.round(item.size[1]*s*100)/100));
          n.position[1]=anchorY+(item.position[1]-anchorY)*s;
          applyObject(n);
        }
        updateTinkercadGizmo(tinkercadGizmo,bounds(),isDark);
        updateInspector(true);

      }
      invalidate();
    }else if(td.type==='resize-top'){
      const isProportional=Boolean(e.shiftKey);
      const speedFactor=(e.ctrlKey||e.metaKey)?0.5:1;
      let delta=heightDragDelta(camera,renderer.domElement.clientHeight,e.clientX-td.startX,e.clientY-td.startY)*speedFactor;
      const H0=td.initialBounds.size.z;
      let newH=H0+delta;
      if(snap)newH=Math.round(newH/snap)*snap;
      newH=Math.max(0.01,Math.min(10000,newH));
      const updates=td.initialNodes.map(item=>resizeHeightFromStart(item,td.initialBounds,newH,isProportional));
      if(updates.some(update=>!update))return;
      for(let i=0;i<td.initialNodes.length;i++){
        const n=nodes.find(n=>n.id===td.initialNodes[i].id);
        Object.assign(n,updates[i]);applyObject(n);
      }
      updateTinkercadGizmo(tinkercadGizmo,bounds(),isDark);
      updateInspector(true);

      invalidate();
    }else if(td.type==='elevate'){
      const factor=getModifierFactor(e);
      let delta=heightDragDelta(camera,renderer.domElement.clientHeight,e.clientX-td.startX,e.clientY-td.startY)*factor;
      if(snap)delta=Math.round(delta/snap)*snap;
      for(const item of td.initialNodes){
        const n=nodes.find(n=>n.id===item.id);
        n.position[2]=Math.round((item.position[2]+delta)*1e6)/1e6;
        applyObject(n);
      }
      updateTinkercadGizmo(tinkercadGizmo,bounds(),isDark);
      updateInspector(true);

      invalidate();
    }else if(td.type==='rotate'){
      const factor=(e.ctrlKey||e.metaKey)?0.5:1, ax=td.userData.axis.toUpperCase(), center=td.initialBounds.center;
      const v0=td.startPt.clone().sub(center), v1=curPt.clone().sub(center);
      let a0=0,a1=0;
      if(ax==='Z'){a0=Math.atan2(v0.y,v0.x);a1=Math.atan2(v1.y,v1.x)}
      else if(ax==='X'){a0=Math.atan2(v0.z,v0.y);a1=Math.atan2(v1.z,v1.y)}
      else if(ax==='Y'){a0=Math.atan2(v0.x,v0.z);a1=Math.atan2(v1.x,v1.z)}
      let deltaAngle=(a1-a0)*factor;
      const angleSnap=e.shiftKey?15*rad:0;
      if(angleSnap)deltaAngle=Math.round(deltaAngle/angleSnap)*angleSnap;
      updateProtractorDial(protractorDial,ax,deltaAngle,isDark);
      const rotM=new THREE.Matrix4();
      if(ax==='X')rotM.makeRotationX(deltaAngle);
      else if(ax==='Y')rotM.makeRotationY(deltaAngle);
      else rotM.makeRotationZ(deltaAngle);
      const qDelta=new THREE.Quaternion().setFromRotationMatrix(rotM);
      for(const item of td.initialNodes){
        const n=nodes.find(n=>n.id===item.id);
        const pos=new THREE.Vector3(...item.position).sub(center).applyMatrix4(rotM).add(center);
        n.position=[Math.round(pos.x*1e6)/1e6,Math.round(pos.y*1e6)/1e6,Math.round(pos.z*1e6)/1e6];
        const qInit=new THREE.Quaternion().setFromEuler(new THREE.Euler(...item.rotation.map(x=>x*rad),'ZYX'));
        const qNew=qDelta.clone().multiply(qInit);
        const eNew=new THREE.Euler().setFromQuaternion(qNew,'ZYX');
        n.rotation=[Math.round(eNew.x/rad*100)/100,Math.round(eNew.y/rad*100)/100,Math.round(eNew.z/rad*100)/100];
        applyObject(n);
      }
      updateTinkercadGizmo(tinkercadGizmo,bounds(),isDark);
      updateInspector(true);
      const deg=Math.round(deltaAngle/rad*10)/10;

      invalidate();
    }
    return;
  }
  if(!dragState){
    if(!dragState&&!lassoState&&selected.size&&tinkercadGizmo.visible){
      setRay(e);
      const handleGroup=tinkercadGizmo.getObjectByName('handles');
      if(handleGroup){
        const hits=raycaster.intersectObjects(handleGroup.children,true);
        if(hits.length>0){
          let h=hits[0].object;
          while(h&&h!==handleGroup){if(h.userData?.type)break;h=h.parent}
          if(h?.userData?.type){
            const t=h.userData.type;
            renderer.domElement.title=t==='rotate'?`Rotate around ${h.userData.axis} axis`:t==='resize-top'?'Drag up to stretch height; bottom stays fixed':t==='elevate'?'Drag to raise or lower the whole object':'Drag to resize';
            renderer.domElement.style.cursor=t==='rotate'?'grab':(t==='elevate'||t==='resize-top')?'ns-resize':'crosshair';
            return;
          }
        }
      }
      renderer.domElement.style.cursor='default';
      renderer.domElement.title='Drag object to move';
    }
    return;
  }
  const s=dragState;
  if(!s.moving&&Math.hypot(e.clientX-s.x,e.clientY-s.y)<4)return;
  s.moving=true;
  orbit.enabled=false;
  setRay(e);
  const p=raycaster.ray.intersectPlane(s.plane,new THREE.Vector3());
  if(!p)return;
  const factor=getModifierFactor(e);
  const delta=p.sub(s.start);
  delta.x*=factor;
  delta.y*=factor;
  const snap=Number($('snap').value);
  if(snap){delta.x=Math.round(delta.x/snap)*snap;delta.y=Math.round(delta.y/snap)*snap}
  for(const item of s.initial){
    const n=nodes.find(n=>n.id===item.id);
    n.position=[item.position[0]+delta.x,item.position[1]+delta.y,item.position[2]];
    applyObject(n);
  }
  const b=bounds();
  updateTinkercadGizmo(tinkercadGizmo,b,document.documentElement.dataset.theme==='dark');
  updateInspector(true);

  invalidate();
}
function flushPointerMove(){const e=pendingPointerMove;pendingPointerMove=null;if(e)processPointerMove(e);}
renderer.domElement.addEventListener('pointermove',e=>{if(lassoState||(!dragState&&!tinkercadDrag)){processPointerMove(e);return;}pendingPointerMove=e;invalidate();});
function endDrag(){flushPointerMove();
  if(lassoState){endLasso();return}
  if(tinkercadDrag){
    const td=tinkercadDrag;
    protractorDial.visible=false;

    if(td.handle?.material?.color&&td.handle.userData._origColor!==undefined){
      td.handle.material.color.setHex(td.handle.userData._origColor);
      delete td.handle.userData._origColor;
    }
    if(td.moving){
      if(selection().some(n=>n.position.some(v=>Math.abs(v)>100000)||n.size.some(v=>v<.01||v>10000))){
        nodes=td.snapshot.nodes;rebuild();toast('Size must be 0.01–10,000 mm, position within ±100,000 mm.',true);
      }else{
        pushUndo(td.snapshot);changed();
      }
    }
    tinkercadDrag=null;
    orbit.enabled=true;
    updateSelection(false);
    return;
  }
  if(!dragState)return;

  if(dragState.moving){
    if(selection().some(n=>n.position.some(v=>Math.abs(v)>100000))){
      nodes=dragState.snapshot.nodes;rebuild();toast('Position exceeds ±100,000 mm.',true);
    }else{
      pushUndo(dragState.snapshot);changed();
    }
  }
  dragState=null;
  orbit.enabled=true;
  updateSelection();
}
renderer.domElement.addEventListener('pointerup',endDrag);renderer.domElement.addEventListener('pointercancel',endDrag);window.addEventListener('pointerup',endDrag);window.addEventListener('pointercancel',endDrag);

$('bedSize').onchange=()=>{makeBed();changed()};
function fit(view=currentView){currentView=view;let b=bounds(selected.size?selection():nodes);if(b.isEmpty())b=new THREE.Box3(new THREE.Vector3(-75,-75,0),new THREE.Vector3(75,75,0));const center=b.getCenter(new THREE.Vector3()),size=b.getSize(new THREE.Vector3());const radius=Math.max(10,size.length()/2),directions={iso:[1,-1.35,1.12],top:[0,0,1],front:[0,-1,0],right:[1,0,0]};camera.up.set(...(view==='top'?[0,1,0]:[0,0,1]));camera.position.copy(center).add(new THREE.Vector3(...directions[view]).normalize().multiplyScalar(Math.max(500,radius*4)));orbit.target.copy(center);camera.zoom=Math.min((camera.right-camera.left)/(radius*2.6),200/(radius*2.6));camera.updateProjectionMatrix();orbit.update();document.querySelectorAll('[data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view===view));invalidate()}
$('fit').onclick=()=>fit();document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>fit(b.dataset.view));
$('undo').onclick=()=>task('Restoring…',async()=>{if(!undoStack.length)return;const target=undoStack.pop();redoStack.push(snapshot());await restore(target)});$('redo').onclick=()=>task('Restoring…',async()=>{if(!redoStack.length)return;const target=redoStack.pop();undoStack.push(snapshot());await restore(target)});
function getDuplicateName(sourceName,existingNames){
  const clean=(sourceName||'Object').replace(/(?:\s+copy)+$/i,'').trim()||'Object';
  let base=clean,startNum=2;
  const match=clean.match(/^(.*?)\s+(\d+)$/);
  if(match&&match[1].trim()){base=match[1].trim();startNum=parseInt(match[2],10)+1;}
  const esc=base.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const numRegex=new RegExp(`^${esc}\\s+(\\d+)$`,'i'),exactRegex=new RegExp(`^${esc}$`,'i');
  const used=new Set();
  for(const name of existingNames){if(!name)continue;const m=name.match(numRegex);if(m)used.add(parseInt(m[1],10));else if(exactRegex.test(name))used.add(1);}
  let counter=startNum;
  while(used.has(counter))counter++;
  return `${base} ${counter}`;
}
$('duplicate').onclick=()=>task('Duplicating…',()=>commit(()=>{
  if(!selected.size)return;
  const sourceBounds=bounds(),center=sourceBounds.getCenter(new THREE.Vector3()),size=sourceBounds.getSize(new THREE.Vector3());
  const position=findDuplicatePlacement(size.toArray(),center.toArray(),placementObstacles(),Number($('bedSize').value),Number($('snap').value));
  if(!position)throw Error('No clear position is available for the duplicate.');
  const dx=position[0]-center.x,dy=position[1]-center.y;
  if(selected.size===1&&$('objectName')){const val=$('objectName').value.trim();if(val&&selection()[0])selection()[0].name=val;}
  const existingNames=nodes.map(n=>n.name);
  const copy=selection().map(n=>{
    const newName=getDuplicateName(n.name,existingNames);
    existingNames.push(newName);
    return {...clone(n),id:crypto.randomUUID(),name:newName,position:[n.position[0]+dx,n.position[1]+dy,n.position[2]]};
  });
  if(nodes.length+copy.length>300)throw Error('The workspace limit is 300 objects.');
  nodes.push(...copy);
  selected=new Set(copy.map(n=>n.id));
}));
$('delete').onclick=()=>task('Deleting…',()=>commit(()=>{nodes=nodes.filter(n=>!selected.has(n.id));selected.clear()}));
$('drop').onclick=()=>task('Placing on bed…',()=>commit(()=>{for(const n of selection()){const b=bounds([n]);n.position[2]-=b.min.z}}));
$('layFlat').onclick=()=>task('Laying the downward-facing side on the bed…',()=>commit(()=>{for(const n of selection())Object.assign(n,layLowestFaceOnBed(n,objects.get(n.id).geometry));toast('Downward-facing side placed flat on the build plate.')}));
$('objectName').onchange=()=>{const n=selection()[0];if(n&&!busy)task('Renaming…',()=>commit(()=>n.name=$('objectName').value.trim()||'Object'))};
const presetColors=['#e6a06b','#e85d5d','#ed963f','#edce58','#8bb665','#329878','#48a8ac','#588dc8','#7868bb','#bb79a7','#f0eee7','#394650'];
function cleanColors(colors){return Array.isArray(colors)?[...new Set(colors.filter(c=>typeof c==='string'&&/^#[0-9a-f]{6}$/i.test(c)).map(c=>c.toLowerCase()))].slice(0,128):[]}
function setColor(color){if(!selection().length||busy)return;task('Updating color…',()=>commit(()=>selection().forEach(n=>n.color=color)))}
function updateColors(){const current=selection()[0]?.color?.toLowerCase();for(const [id,colors] of [['presetColors',presetColors],['projectColors',cleanColors([...savedColors,...nodes.map(n=>n.color)])]]){const host=$(id);host.replaceChildren();for(const color of colors){const b=document.createElement('button');b.type='button';b.className='colorSwatch'+(color===current?' chosen':'');b.style.background=color;b.title=color;b.setAttribute('aria-label','Use color '+color);b.setAttribute('aria-pressed',String(color===current));b.onclick=()=>setColor(color);host.append(b)}}$('saveColor').disabled=savedColors.includes(current)||savedColors.length>=128}
$('color').onchange=()=>setColor($('color').value);
if($('customColor'))$('customColor').onclick=()=>{try{if(typeof $('color').showPicker==='function')$('color').showPicker();else $('color').click();}catch{$('color').click();}};
$('saveColor').onclick=()=>task('Saving color…',()=>commit(()=>{savedColors=cleanColors([...savedColors,$('color').value]);toast('Color saved in this project palette.')}));
for(const isHole of [false,true])$(isHole?'hole':'solid').onclick=()=>task('Updating shape…',()=>commit(()=>selection().forEach(n=>n.hole=isHole)));
function applyResolution(val){if(busy)return;const seg=Number(val);if(!Number.isInteger(seg)||seg<12||seg>256||seg%4!==0){toast('Curve resolution must be a multiple of 4 between 12 and 256.',true);updateInspector();return}const targets=selection().filter(isCurvedNode);if(!targets.length||targets.every(n=>n.segments===seg&&!n.mesh))return;task('Refining curve…',()=>commit(()=>{targets.forEach(n=>{n.segments=seg;if(n.mesh){const name=(n.name||'').toLowerCase();for(const t of ['cylinder','sphere','cone','paraboloid','torus']){if(name.includes(t)||n.type===t){n.type=t;delete n.mesh;delete n.edgeTreatment;break;}}}});}))}
for(const id of ['segments','multiSegments']){const el=$(id);if(!el)continue;const handler=()=>{if(el.value)applyResolution(el.value);};el.onchange=handler;el.addEventListener('change',handler);el.addEventListener('input',handler);}
$('group').onclick=()=>task('Joining solids and cutting holes…',async()=>{const source=clone(selection());const result=await engine('combine',source);await commit(()=>{const n=newNode('group',{name:'Group',mesh:result.mesh,size:result.size,position:result.center,color:(source.find(n=>!n.hole)||source[0]||{}).color||'#e6a06b',sources:clone(source),sourceCenter:[...result.center],sourceSize:[...result.size]});nodes=nodes.filter(n=>!selected.has(n.id));nodes.push(n);selected=new Set([n.id])});toast(`Grouped · ${result.stats.triangles.toLocaleString()} triangles · ${result.stats.shells} solid shell${result.stats.shells===1?'':'s'}`)});
$('ungroup').onclick=()=>task('Restoring source objects…',async()=>{const targets=selection().filter(n=>n?.sources?.length);if(!targets.length)return;const newCount=nodes.length-targets.length+targets.reduce((sum,n)=>sum+n.sources.length,0);if(newCount>300)throw Error('Ungroup would exceed 300 objects.');const allChildren=[];for(const n of targets){let children;if(!n.sourceTransform&&n.rotation.every(v=>v===0)&&n.size.every((v,i)=>v===n.sourceSize[i])){children=n.sources.map(s=>({...clone(s),id:crypto.randomUUID(),position:s.position.map((v,i)=>v+n.position[i]-n.sourceCenter[i])}))}else{const parent=nodeMatrix(n).multiply(new THREE.Matrix4().makeScale(...n.sourceSize.map(v=>1/v))).multiply(new THREE.Matrix4().makeTranslation(...n.sourceCenter.map(v=>-v)));if(n.sourceTransform)parent.multiply(new THREE.Matrix4().fromArray(n.sourceTransform));children=[];for(const s of n.sources){const geom=s.mesh||await engine('primitive',s.type,s.segments),matrix=parent.clone().multiply(nodeMatrix(s)),v=new THREE.Vector3(),verts=[];for(let i=0;i<geom.vertices.length;i+=3){v.fromArray(geom.vertices,i).applyMatrix4(matrix);verts.push(v.x,v.y,v.z)}const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];verts.forEach((v,i)=>{min[i%3]=Math.min(min[i%3],v);max[i%3]=Math.max(max[i%3],v)});const size=max.map((v,i)=>v-min[i]),position=max.map((v,i)=>(v+min[i])/2);const childProps={name:s.name,color:s.color,hole:s.hole,size,position,mesh:{vertices:verts.map((v,i)=>(v-position[i%3])/size[i%3]),triangles:geom.triangles}};if(s.sources){childProps.sources=clone(s.sources);childProps.sourceCenter=position;childProps.sourceSize=size;}children.push(newNode(s.type==='group'?'group':'mesh',childProps))}}allChildren.push(...children)}const targetIds=new Set(targets.map(n=>n.id));await commit(()=>{nodes=nodes.filter(x=>!targetIds.has(x.id));nodes.push(...allChildren);selected=new Set(allChildren.map(n=>n.id))})});
if($('hide'))$('hide').onclick=()=>task('Hiding selected…',()=>commit(()=>{for(const n of selection())n.hidden=true;selected.clear();}));
if($('showAll'))$('showAll').onclick=()=>task('Showing all objects…',()=>commit(()=>{const unhidden=[];for(const n of nodes){if(n.hidden){n.hidden=false;unhidden.push(n.id);}}selected=new Set(unhidden);toast(`Showing all · ${unhidden.length} object${unhidden.length===1?'':'s'} revealed`);}));
function setAlignGuide(axisName,anchor){alignGuideGroup.clear();if(!axisName||!anchor||selected.size<2){invalidate();return}const all=bounds(),axis=axisName==='x'?0:axisName==='y'?1:2;const target=anchor==='min'?all.min.getComponent(axis):anchor==='max'?all.max.getComponent(axis):(all.min.getComponent(axis)+all.max.getComponent(axis))/2;const color=axis===0?0xc77164:axis===1?0x69946c:0x5486ad;const sx=Math.max((all.max.x-all.min.x)*1.3+12,40),sy=Math.max((all.max.y-all.min.y)*1.3+12,40),sz=Math.max((all.max.z-all.min.z)*1.3+12,40);const planeGeom=axis===0?new THREE.PlaneGeometry(sy,sz):axis===1?new THREE.PlaneGeometry(sx,sz):new THREE.PlaneGeometry(sx,sy);if(axis===0)planeGeom.rotateY(Math.PI/2);else if(axis===1)planeGeom.rotateX(Math.PI/2);const cx=(all.min.x+all.max.x)/2,cy=(all.min.y+all.max.y)/2,cz=(all.min.z+all.max.z)/2;const planePos=[axis===0?target:cx,axis===1?target:cy,axis===2?target:cz];const planeMesh=new THREE.Mesh(planeGeom,new THREE.MeshBasicMaterial({color,transparent:true,opacity:.35,side:THREE.DoubleSide,depthWrite:false,depthTest:false}));planeMesh.renderOrder=20;planeMesh.position.set(...planePos);const edges=new THREE.LineSegments(new THREE.EdgesGeometry(planeGeom),new THREE.LineBasicMaterial({color,transparent:true,opacity:.95,depthTest:false}));edges.renderOrder=21;edges.position.set(...planePos);alignGuideGroup.add(planeMesh,edges);invalidate()}
let alignHudCustomPos=null;
function positionAlignHud(){
  const hud=$('alignHud');if(!hud||hud.hidden)return;
  if(alignHudCustomPos){
    hud.style.left=alignHudCustomPos.x+'px';hud.style.top=alignHudCustomPos.y+'px';hud.style.transform='none';return;
  }
  const vp=$('viewport').getBoundingClientRect(),hudW=hud.offsetWidth||340,hudH=hud.offsetHeight||190;
  const b=bounds();let objBox=null;
  if(!b.isEmpty()){
    const corners=[
      new THREE.Vector3(b.min.x,b.min.y,b.min.z),new THREE.Vector3(b.min.x,b.min.y,b.max.z),
      new THREE.Vector3(b.min.x,b.max.y,b.min.z),new THREE.Vector3(b.min.x,b.max.y,b.max.z),
      new THREE.Vector3(b.max.x,b.min.y,b.min.z),new THREE.Vector3(b.max.x,b.min.y,b.max.z),
      new THREE.Vector3(b.max.x,b.max.y,b.min.z),new THREE.Vector3(b.max.x,b.max.y,b.max.z)
    ];
    let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
    for(const c of corners){
      const v=c.project(camera);
      const sx=vp.left+(v.x+1)*vp.width/2,sy=vp.top+(1-v.y)*vp.height/2;
      minX=Math.min(minX,sx);maxX=Math.max(maxX,sx);minY=Math.min(minY,sy);maxY=Math.max(maxY,sy);
    }
    objBox={minX:minX-15,maxX:maxX+15,minY:minY-15,maxY:maxY+15};
  }
  const candidates=[
    {x:vp.left+(vp.width-hudW)/2,y:vp.top+16},
    {x:vp.right-hudW-20,y:vp.top+16},
    {x:vp.left+20,y:vp.top+55},
    {x:vp.left+(vp.width-hudW)/2,y:vp.bottom-hudH-24},
    {x:vp.right-hudW-20,y:vp.bottom-hudH-24},
    {x:vp.left+20,y:vp.bottom-hudH-40},
    {x:12,y:70},
    {x:window.innerWidth-hudW-12,y:70}
  ];
  let best=candidates[0],minOverlap=Infinity;
  for(const c of candidates){
    const cx=Math.max(6,Math.min(window.innerWidth-hudW-6,c.x));
    const cy=Math.max(6,Math.min(window.innerHeight-hudH-6,c.y));
    const hBox={minX:cx,maxX:cx+hudW,minY:cy,maxY:cy+hudH};
    let overlap=0;
    if(objBox){
      const ox=Math.max(0,Math.min(hBox.maxX,objBox.maxX)-Math.max(hBox.minX,objBox.minX));
      const oy=Math.max(0,Math.min(hBox.maxY,objBox.maxY)-Math.max(hBox.minY,objBox.minY));
      overlap=ox*oy;
    }
    if(overlap<minOverlap){minOverlap=overlap;best={x:cx,y:cy};if(overlap===0)break;}
  }
  hud.style.left=best.x+'px';hud.style.top=best.y+'px';hud.style.transform='none';
}
const alignHudEl=$('alignHud');
const alignHeader=alignHudEl?.querySelector('.alignhud-header');
if(alignHeader){
  let dragOffset=null;
  alignHeader.addEventListener('pointerdown',e=>{
    if(e.target.closest('button,input,select'))return;
    e.preventDefault();
    const r=alignHudEl.getBoundingClientRect();
    dragOffset={x:e.clientX-r.left,y:e.clientY-r.top,hudW:r.width,hudH:r.height};
    alignHeader.setPointerCapture(e.pointerId);
  });
  alignHeader.addEventListener('pointermove',e=>{
    if(!dragOffset)return;
    const nx=Math.max(6,Math.min(window.innerWidth-dragOffset.hudW-6,e.clientX-dragOffset.x));
    const ny=Math.max(6,Math.min(window.innerHeight-dragOffset.hudH-6,e.clientY-dragOffset.y));
    alignHudCustomPos={x:nx,y:ny};
    alignHudEl.style.left=nx+'px';alignHudEl.style.top=ny+'px';alignHudEl.style.transform='none';
  });
  const endDrag=e=>{
    if(dragOffset){
      try{alignHeader.releasePointerCapture(e.pointerId);}catch{}
      dragOffset=null;
    }
  };
  alignHeader.addEventListener('pointerup',endDrag);
  alignHeader.addEventListener('pointercancel',endDrag);
}
function updateAlignHud(){if(!alignMode||selected.size<2){alignMode=false;$('alignHud').hidden=true;setAlignGuide(null);alignHudCustomPos=null;alignTracker.clear();updateButtons();return}$('alignHud').hidden=false;positionAlignHud();const b=bounds();if($('alignHudZRange'))$('alignHudZRange').textContent=`Z: ${fmt(b.min.z,1)}–${fmt(b.max.z,1)} mm`;document.querySelectorAll('#alignHud [data-axis]').forEach(btn=>{btn.classList.toggle('aligned',isAligned(selection(),n=>bounds([n]),btn.dataset.axis,btn.dataset.anchor))});if($('alignStackZ'))$('alignStackZ').classList.toggle('aligned',alignTracker.has('stack:z'));updateButtons()}
function toggleAlignMode(val){alignMode=val!==undefined?val:!alignMode;if(selected.size<2)alignMode=false;updateAlignHud()}
$('align').onclick=()=>{if(selected.size>=2)toggleAlignMode()};
const distributeTool=createDistributeTool({
  getSelection:selection,
  getBox:n=>bounds([n]),
  getObject:id=>objects.get(id),
  apply:plan=>task('Distributing…',async()=>{
    await commit(()=>{
      const positions=new Map(plan.placements.map(p=>[p.id,p.position]));
      for(const n of selection())if(positions.has(n.id))n.position=[...positions.get(n.id)];
    });
    toast(`Distributed ${plan.placements.length} objects`);
  })
});
$('distribute').onclick=()=>{if(!busy&&selected.size>=2){toggleAlignMode(false);distributeTool.open()}};

$('closeAlign').onclick=()=>toggleAlignMode(false);
document.querySelectorAll('#alignHud [data-axis]').forEach(b=>{b.onpointerenter=()=>setAlignGuide(b.dataset.axis,b.dataset.anchor);b.onpointerleave=()=>setAlignGuide(null);b.onclick=()=>{const key=`${b.dataset.axis}:${b.dataset.anchor}`;const axisIdx=b.dataset.axis==='x'?0:b.dataset.axis==='y'?1:2;const axisLabel=b.dataset.axis.toUpperCase();const anchorLabel=b.dataset.anchor==='min'?(b.dataset.axis==='z'?'bottom (bed)':(b.dataset.axis==='y'?'front':'left')):b.dataset.anchor==='max'?(b.dataset.axis==='z'?'top':(b.dataset.axis==='y'?'back':'right')):(b.dataset.axis==='x'?'X mid':b.dataset.axis==='y'?'Y mid':'center');if(alignTracker.has(key)){return task('Reversing alignment…',async()=>{await commit(()=>{alignTracker.restore(key,selection())});setAlignGuide(b.dataset.axis,b.dataset.anchor);updateAlignHud();toast(`Reversed ${axisLabel} ${anchorLabel} alignment`)})}const prevMap=new Map();for(const n of selection())prevMap.set(n.id,n.position[axisIdx]);task('Aligning…',async()=>{let stats;await commit(()=>{stats=alignObjects(selection(),n=>bounds([n]),b.dataset.axis,b.dataset.anchor)});if(stats?.moved){alignTracker.clearAxis(b.dataset.axis);alignTracker.history.set(key,{axis:axisIdx,map:prevMap})}setAlignGuide(b.dataset.axis,b.dataset.anchor);updateAlignHud();if(stats&&!stats.moved){toast(`${axisLabel} ${anchorLabel}: already aligned (${fmt(stats.target,1)} mm)`)}else if(stats){toast(`Aligned ${axisLabel} ${anchorLabel} (shifted ${fmt(stats.maxDelta,1)} mm)`)}else{toast(`Aligned ${axisLabel} ${anchorLabel}`)}})}});
const stackBtn=$('alignStackZ');if(stackBtn){stackBtn.onclick=()=>{if(alignTracker.has('stack:z')){return task('Reversing stack…',async()=>{await commit(()=>{alignTracker.restore('stack:z',selection())});updateAlignHud();toast('Reversed Z stack')})}const prevMap=new Map();for(const n of selection())prevMap.set(n.id,n.position[2]);task('Stacking…',async()=>{let stats;await commit(()=>{stats=stackObjectsZ(selection(),n=>bounds([n]))});if(stats?.moved){alignTracker.clearAxis('z');alignTracker.history.set('stack:z',{axis:2,map:prevMap})}updateAlignHud();if(stats&&!stats.moved){toast('Objects already stacked along Z')}else if(stats){toast(`Stacked along Z (shifted ${fmt(stats.maxDelta,1)} mm)`)}else{toast('Stacked along Z')}})}}


function download(data,filename,type){const blob=data instanceof Blob?data:new Blob([data],{type}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000)}
function filename(){return ($('projectName').value.trim()||'Untitled project').replace(/[^a-z0-9 _.-]/gi,'_')}
$('saveProject').onclick=()=>{download(JSON.stringify(project(),null,2),filename()+'.dadcad.json','application/json');dirty=false;savedTitle=$('projectName').value;$('saveState').textContent='Project file downloaded';toast('Project downloaded. Keep the file to reopen your editable model.')};
$('projectName').onchange=changed;
function randomProjectName(){const a=['Wobbly','Suspicious','Bouncy','Disco','Confused','Turbo','Sneaky','Majestic','Grumpy','Cosmic','Pickled','Dramatic'],b=['Waffle','Potato','Platypus','Teapot','Noodle','Penguin','Turnip','Walrus','Pickle','Muffin','Toaster','Hamster'],c=['Factory','Contraption','Laboratory','Machine','Workshop','Adventure','Experiment','Emporium'];const pick=xs=>xs[Math.floor(Math.random()*xs.length)];return `${pick(a)} ${pick(b)} ${pick(c)}`}
$('generateName').onclick=()=>{let name;do{name=randomProjectName()}while(name===$('projectName').value);$('projectName').value=name;changed()};

function confirmAction(title,message){return new Promise(resolve=>{$('confirmTitle').textContent=title;$('confirmMessage').textContent=message;const d=$('confirmDialog');d.showModal();const finish=v=>{d.close();d.oncancel=null;resolve(v)};$('confirmYes').onclick=()=>finish(true);$('confirmCancel').onclick=()=>finish(false);d.oncancel=e=>{e.preventDefault();finish(false)}})}
$('newProject').onclick=async()=>{if(dirty&&nodes.length&&!await confirmAction('Start a new project?','Save a project file first if you want to keep this model. Undo can restore this workspace until you close the app.'))return;task('Starting a new project…',async()=>{await commit(()=>{nodes=[];savedColors=[];selected.clear();ruler.loadState(null);$('projectName').value=randomProjectName()});fit()})};
$('openProject').onclick=()=>$('projectFile').click();
$('projectFile').onchange=async e=>{const file=e.target.files[0];e.target.value='';if(!file)return;if(file.size>50000000){toast('Project file limit is 50 MB.',true);return}if(dirty&&nodes.length&&!await confirmAction('Replace this workspace?','Save a project file first if you want to keep the current model. The open operation can be undone.'))return;task('Checking and opening project…',async()=>{const p=JSON.parse(await file.text());await engine('validate',p);const cleaned=p.nodes.map(n=>({...n,color:/^#[0-9a-f]{6}$/i.test(n.color)?n.color:'#e6a06b',name:String(n.name||'Object').slice(0,80)}));await ensureAll(cleaned);await commit(()=>{nodes=cleaned;savedColors=cleanColors(p.savedColors);selected.clear();$('projectName').value=String(p.name||'Untitled project').slice(0,80);ruler.loadState(p.ruler);if([200,220,256,300,500].includes(p.bed))$('bedSize').value=p.bed});makeBed();fit();toast('Project opened · all geometry checked')})};
$('importSTL').onclick=()=>$('importDialog').showModal();$('chooseSTL').onclick=()=>$('stlFile').click();
$('stlFile').onchange=e=>{const file=e.target.files[0];e.target.value='';if(!file)return;$('importDialog').close();task('Validating STL and creating solid…',async()=>{if(nodes.length>=300)throw Error('The workspace limit is 300 objects.');if(file.size>30000000)throw Error('STL limit is 30 MB.');const result=await engine('import',await file.arrayBuffer(),Number($('importUnits').value));if(result.size.some(v=>v<.01||v>10000))throw Error('Imported dimensions must be between 0.01 and 10,000 mm. Check source units.');await commit(()=>{const n=newNode('mesh',{name:file.name.replace(/\.stl$/i,''),mesh:result.mesh,size:result.size,position:[0,0,result.size[2]/2]});nodes.push(n);selected=new Set([n.id])});fit();toast(`STL imported · ${result.size.map(v=>fmt(v)).join(' × ')} mm`)})};
$('help').onclick=()=>$('helpDialog').showModal();document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>$(b.dataset.close).close());
$('export').onclick=()=>{$('exportScope').value=selected.size?'selection':'all';$('exportDialog').showModal();prepareExport()};
async function prepareExport(){const sequence=++exportSequence;exportResult=null;$('downloadExport').disabled=true;$('exportReport').textContent='Checking closed solids and calculating export…';const format=$('exportFormat').value,items=$('exportScope').value==='selection'?selection():nodes.filter(n=>!n.hidden);$('downloadExport').textContent='Download '+format.toUpperCase();$('exportUnits').textContent=format==='stl'?'STL has no unit metadata. Import this file as millimeters in your slicer. Binary STL stores 32-bit coordinates; do not enable automatic rescaling.':format==='obj'?'OBJ coordinates are converted from mm to meters and rotated to Y-up. In Unity, verify import scale 1 and the resulting bounds. Geometry only; no UVs or materials.':format==='glb'?'GLB coordinates are converted from mm to meters and rotated to Y-up for direct import into Unity, with embedded PBR materials.':'glTF (JSON) coordinates are converted from mm to meters and rotated to Y-up for direct import into Unity, with embedded PBR materials.';try{const result=await engine('combine',clone(items),format);if(sequence!==exportSequence)return;let exportData={};const name=(items.find(n=>!n.hole)||{}).name||filename()||'Model';if(format==='glb'){const color=(items.find(n=>!n.hole)||{}).color||'#e6a06b';const buffer=await exportGLB(result.mesh,{material:{color},name});exportData={buffer};}else if(format==='gltf'){const color=(items.find(n=>!n.hole)||{}).color||'#e6a06b';const text=await exportGLTFText(result.mesh,{material:{color},name});exportData={text};}exportResult={...result,...exportData,format};const s=result.stats,warnings=[];if(s.min[2]<-.001)warnings.push('Geometry extends below Z = 0. Use Drop to bed if needed.');if(s.shells>1)warnings.push(`${s.shells} disconnected solid shells will be included.`);const half=Number($('bedSize').value)/2;if(s.min[0]<-half||s.max[0]>half||s.min[1]<-half||s.max[1]>half)warnings.push('Geometry extends outside the displayed bed.');$('exportReport').innerHTML=`<strong>${s.size.map(v=>fmt(v,6)).join(' × ')} mm</strong>Closed solid geometry verified<br>${s.triangles.toLocaleString()} triangles · ${fmt(s.volume,3)} mm³<br>${s.shells} solid shell${s.shells===1?'':'s'}${warnings.length?'<p class="warn">'+warnings.map(escapeHTML).join('<br>')+'</p>':''}`;$('downloadExport').disabled=false}catch(e){if(sequence!==exportSequence)return;$('exportReport').textContent=e.message}}
$('exportScope').onchange=prepareExport;$('exportFormat').onchange=prepareExport;$('downloadExport').onclick=()=>{if(!exportResult)return;const r=exportResult;let data,mime;if(r.format==='stl'){data=r.buffer;mime='model/stl'}else if(r.format==='glb'){data=r.buffer;mime='model/gltf-binary'}else if(r.format==='gltf'){data=r.text;mime='model/gltf+json'}else{data=r.text;mime='text/plain'}download(data,filename()+'.'+r.format,mime);toast(`${r.format.toUpperCase()} downloaded · ${r.stats.size.map(v=>fmt(v)).join(' × ')} mm`);$('exportDialog').close()};
window.addEventListener('keydown',e=>{if(e.target?.closest?.('input,select,textarea')||document.querySelector('dialog[open]'))return;const mod=e.ctrlKey||e.metaKey,key=e.key.toLowerCase(),vertical=mod&&(key==='arrowup'||key==='arrowdown');if((mod&&['s','z','y','d','g','a','h'].includes(key))||(vertical&&selected.size))e.preventDefault();if(busy)return;if(mod&&!vertical){if(key==='s')$('saveProject').click();else if(key==='z')$(e.shiftKey?'redo':'undo').click();else if(key==='y')$('redo').click();else if(key==='d')$('duplicate').click();else if(key==='g')$(e.shiftKey?'ungroup':'group').click();else if(key==='h')$(e.shiftKey?'showAll':'hide')?.click();else if(key==='a'){selected=new Set(nodes.filter(n=>!n.hidden).map(n=>n.id));updateSelection()}return}if(key==='escape'){if(edgeEditor?.active){edgeEditor.close();updateSelection()}else if(ruler?.picking){ruler.picking=false;ruler.status();invalidate()}else if(lassoState){selected=new Set(lassoState.base);endLasso()}else if(alignMode){toggleAlignMode(false)}else{selected.clear();updateSelection()}}else if(key==='delete'||key==='backspace'){e.preventDefault();$('delete').click()}else if(key==='r')$('rulerToggle').click();else if(key==='t')$('themeToggle').click();else if(key==='l'&&selected.size>=2){e.preventDefault();toggleAlignMode()}else if(key==='f')fit();else if(key==='d')$('drop').click();else if(key==='h'){e.preventDefault();if(e.shiftKey)$('showAll')?.click();else if(selected.size)$('hide')?.click();else if(nodes.some(n=>n.hidden))$('showAll')?.click()}else if(['arrowleft','arrowright','arrowup','arrowdown'].includes(key)&&selected.size){e.preventDefault();const factor=vertical?(e.shiftKey?2:1):getModifierFactor(e);const delta=(Number($('snap').value)||.1)*factor;const {dx,dy,dz}=keyboardMoveDelta(camera,key,delta,e);task('Moving…',()=>commit(()=>{for(const n of selection()){const next=n.position.map((value,i)=>Math.round((value+[dx,dy,dz][i])*1e6)/1e6);if(next.some(value=>Math.abs(value)>100000))throw Error('Position exceeds ±100,000 mm.');n.position=next}}))}});
window.addEventListener('beforeunload',()=>{if(dirty){try{localStorage.setItem('dadcad.recovery.v1',JSON.stringify(project()));}catch{}}});
// A small read-only diagnostics surface makes physical export checks reproducible.
window.DadCAD={getProject:()=>clone(project()),getRenderCount:()=>renderer.info.render.frame,getRenderStats:()=>({calls:renderer.info.render.calls,triangles:renderer.info.render.triangles,textures:renderer.info.memory.textures,geometries:renderer.info.memory.geometries,surface:studioPreview.getMode()}),projectPoint:point=>{const v=new THREE.Vector3(...point).project(camera),r=renderer.domElement.getBoundingClientRect();return {x:r.left+(v.x+1)*r.width/2,y:r.top+(1-v.y)*r.height/2}},getBounds:()=>{const b=bounds(nodes);return {min:b.min.toArray(),max:b.max.toArray()}},screenRelativeDelta:(cam,key,delta)=>screenRelativeDelta(cam,key,delta),exportGLTF:(input=modelGroup,opts)=>exportGLTF(input,opts),exportGLB:(input=modelGroup,opts)=>exportGLB(input,opts),exportGLTFText:(input=modelGroup,opts)=>exportGLTFText(input,opts),ready:false};
window.ThinkerCAD=window.DadCAD;
function setTheme(t){document.documentElement.dataset.theme=t;const isDark=t==='dark';if($('themeToggle')){$('themeToggle').setAttribute('aria-checked',String(isDark));$('themeDay').classList.toggle('active',!isDark);$('themeNight').classList.toggle('active',isDark);$('themeToggle').title=`${isDark?'Night':'Day'} active · Toggle with T`;}scene.background.set(isDark?'#171b18':'#edf1eb');updateTinkercadGizmo(tinkercadGizmo,bounds(),isDark);makeBed();try{localStorage.setItem('dadcad.theme',t)}catch{}invalidate()}
$('themeToggle').onclick=e=>setTheme(e.target.closest('[data-theme-choice]')?.dataset.themeChoice||(document.documentElement.dataset.theme==='dark'?'light':'dark'));
setTheme(localStorage.getItem('dadcad.theme')||localStorage.getItem('thinkercad.theme')||(window.matchMedia?.('(prefers-color-scheme: dark)').matches?'dark':'light'));
$('projectName').value=randomProjectName();makeBed();resize();fit();updateButtons();
(async()=>{try{await engine('ready');$('kernelStatus').textContent='Solid geometry engine ready';let p;try{const raw=localStorage.getItem('dadcad.recovery.v1')||localStorage.getItem('thinkercad.recovery.v1');if(raw&&raw.length<50000000)p=JSON.parse(raw)}catch{}if(p?.nodes?.length){await task('Recovering workspace…',async()=>{await engine('validate',p);savedColors=cleanColors(p.savedColors);nodes=p.nodes.map(n=>({...n,color:/^#[0-9a-f]{6}$/i.test(n.color)?n.color:'#e6a06b',name:String(n.name||'Object').slice(0,80)}));$('projectName').value=String(p.name||'Recovered project').slice(0,80);ruler.loadState(p.ruler);if([200,220,256,300,500].includes(p.bed))$('bedSize').value=p.bed;await ensureAll(nodes);rebuild();makeBed();fit();changed();toast('Workspace recovered. Save a project file to keep it.')})}window.DadCAD.ready=true;window.ThinkerCAD.ready=true;}catch(e){window.DadCAD.ready=true;window.ThinkerCAD.ready=true;toast(e.message,true);$('kernelStatus').textContent='Geometry engine failed'}})();

initWorkspaceLayout();
studioPreview.start();

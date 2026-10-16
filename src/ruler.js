import * as THREE from 'three';
import {rulerDimensionLayout} from './ruler-layout.js';
import {exactWorldBounds} from './world-bounds.js';
const axes=['X','Y','Z'];
export function rulerMeasurement(box,origin,reference='min'){
  const anchor=reference==='center'?box.getCenter(new THREE.Vector3()):box[reference].clone();
  return {size:box.getSize(new THREE.Vector3()).toArray(),offset:anchor.toArray().map((v,i)=>v-origin[i]),anchor};
}
export function resizeWorldNode(node,geometry,anchor,factors){
  if(factors.some(v=>!Number.isFinite(v)||v<=0))throw Error('Enter positive dimensions.');
  const transform=new THREE.Matrix4().compose(new THREE.Vector3(...node.position),new THREE.Quaternion().setFromEuler(new THREE.Euler(...node.rotation.map(v=>v*Math.PI/180),'ZYX')),new THREE.Vector3(...node.size));
  const stretch=new THREE.Matrix4().makeTranslation(...anchor).multiply(new THREE.Matrix4().makeScale(...factors)).multiply(new THREE.Matrix4().makeTranslation(...anchor.map(v=>-v)));
  const final=stretch.clone().multiply(transform),p=new THREE.Vector3(),box=new THREE.Box3(),vertices=[],attr=geometry.getAttribute('position');
  for(let i=0;i<attr.count;i++){p.fromBufferAttribute(attr,i).applyMatrix4(final);vertices.push(...p.toArray());box.expandByPoint(p);}
  const size=box.getSize(new THREE.Vector3()).toArray(),position=box.getCenter(new THREE.Vector3()).toArray();
  if(size.some(v=>v<.01||v>10000))throw Error('Dimensions must be 0.01–10,000 mm.');
  // Preserve editable primitives whenever world scaling introduces no shear.
  // The previous implementation baked every resize, disabling curve resolution.
  if(!node.mesh&&!node.edgeTreatment&&!node.sources){
    const columns=[0,1,2].map(i=>new THREE.Vector3().setFromMatrixColumn(final,i).normalize());
    if(Math.abs(columns[0].dot(columns[1]))<1e-8&&Math.abs(columns[0].dot(columns[2]))<1e-8&&Math.abs(columns[1].dot(columns[2]))<1e-8){
      const center=new THREE.Vector3(),quaternion=new THREE.Quaternion(),scale=new THREE.Vector3();final.decompose(center,quaternion,scale);
      if(scale.toArray().some(v=>v<.01||v>10000))throw Error('Dimensions must be 0.01–10,000 mm.');
      const euler=new THREE.Euler().setFromQuaternion(quaternion,'ZYX');
      return {...node,position:center.toArray(),size:scale.toArray(),rotation:[euler.x,euler.y,euler.z].map(v=>v*180/Math.PI)};
    }
  }
  const out={...node,type:node.sources?'group':'mesh',size,position,rotation:[0,0,0],mesh:{vertices:vertices.map((v,i)=>(v-position[i%3])/size[i%3]),triangles:geometry.index?Array.from(geometry.index.array):Array.from({length:attr.count},(_,i)=>i)}};
  delete out.edgeTreatment;
  if(node.sources){const source=final.clone().multiply(new THREE.Matrix4().makeScale(...node.sourceSize.map(v=>1/v))).multiply(new THREE.Matrix4().makeTranslation(...node.sourceCenter.map(v=>-v)));if(node.sourceTransform)source.multiply(new THREE.Matrix4().fromArray(node.sourceTransform));out.sourceTransform=source.toArray();out.sourceSize=[...size];out.sourceCenter=[...position];}
  return out;
}
// Signed axis clearance: positive = gap, zero = touching, negative = the
// translation needed to separate overlapping bounding intervals.
export function rulerGapMeasurement(box,target){
  return [0,1,2].map(axis=>{
    const lo=box.min.getComponent(axis),hi=box.max.getComponent(axis),tlo=target.min.getComponent(axis),thi=target.max.getComponent(axis);
    const positive=lo-thi,negative=tlo-hi;
    const direction=positive>=negative?1:-1;
    return {value:direction===1?positive:negative,direction,from:direction===1?thi:tlo,to:direction===1?lo:hi};
  });
}
export function rulerSegment(box,origin,reference,kind,axis,target){
  const measurement=rulerMeasurement(box,origin,reference),a=box.min.clone(),b=box.min.clone();
  if(kind==='Size')b.setComponent(axis,box.max.getComponent(axis));
  else if(kind==='Offset'){a.copy(measurement.anchor);b.copy(a);a.setComponent(axis,origin[axis]);}
  else {const gap=rulerGapMeasurement(box,target)[axis];a.setComponent(axis,gap.from);b.setComponent(axis,gap.to);}
  return {a,b};
}
export class Ruler{
  constructor({viewport,canvas,camera,getBounds,getBedSize=()=>200,getTargets=()=>[],getOccluders=()=>[],onEdit,invalidate,setOrbit,snap,onChange=()=>{},onToggle=()=>{}}){
    Object.assign(this,{viewport,canvas,camera,getBounds,getBedSize,getTargets,getOccluders,onEdit,invalidate,setOrbit,snap,onChange,onToggle});
    this.suspended=false;this.enabled=false;this.picking=false;this.origin=[0,0,0];this.reference='min';this.unit=1;this.mode='Size';this.activeAxis=0;this.targetId='';this.targetSignature='';
    this.$=id=>document.getElementById(id);this.overlay=document.createElement('div');this.overlay.className='ruler-overlay';this.overlay.hidden=true;viewport.append(this.overlay);
    this.svg=document.createElementNS('http://www.w3.org/2000/svg','svg');this.svg.classList.add('ruler-lines');this.overlay.append(this.svg);
    this.faces=Array.from({length:2},(_,i)=>{const p=document.createElementNS(this.svg.namespaceURI,'path');p.setAttribute('class','ruler-face '+(i?'measured-face':'reference-face'));this.svg.append(p);return p;});
    this.paths=Array.from({length:3},(_,i)=>{const p=document.createElementNS(this.svg.namespaceURI,'path');p.setAttribute('class','ruler-axis axis-'+i);this.svg.append(p);return p;});
    this.inputs={};this.rows={};this.names={};this.units={};
    for(const kind of ['Offset','Size','Gap'])for(let i=0;i<3;i++){
      const label=document.createElement('label'),span=document.createElement('span'),input=document.createElement('input'),unit=document.createElement('span');
      span.textContent=axes[i];span.className='measure-name '+axes[i].toLowerCase();input.type='number';input.step='any';input.setAttribute('aria-label',`Ruler ${kind.toLowerCase()} ${axes[i]}`);unit.className='measure-unit';
      label.append(span,input);if(kind!=='Origin')label.append(unit);this.$('ruler'+kind).append(label);this.inputs[kind+i]=input;this.rows[kind+i]=label;this.names[kind+i]=span;this.units[kind+i]=unit;
      input.onchange=()=>this.edit(kind,i,input.value);
      input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();input.blur();}else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();input.value=input.dataset.current||'';input.blur();}};
      if(kind!=='Origin'){const activate=()=>{this.activeAxis=i;this.invalidate();};input.onfocus=activate;label.onpointerenter=()=>{if(!Object.values(this.inputs).includes(document.activeElement))activate();};}
    }
    this.inline={};this.inlinePaths={};this.inlineBands={};this.inlineArrows={};
    for(const kind of ['Size','Offset','Gap'])for(let axis=0;axis<3;axis++){
      const key=kind+axis,label=document.createElement('label'),name=document.createElement('span'),input=document.createElement('input');
      label.className='ruler-inline '+kind.toLowerCase();label.hidden=true;name.textContent='';
      input.type='number';input.step='any';input.setAttribute('aria-label',`Inline ${kind.toLowerCase()} ${axes[axis]}`);
      input.onfocus=()=>{input.value=this.inputs[key].dataset.current;input.select();};input.onchange=()=>this.edit(kind,axis,input.value,input);
      input.onkeydown=e=>{e.stopPropagation();if(e.key==='Enter'){e.preventDefault();input.blur();}else if(e.key==='Escape'){input.value=this.inputs[key].dataset.current||'';input.blur();}};
      label.append(name,input);this.overlay.append(label);this.inline[key]={label,input};
      const path=document.createElementNS(this.svg.namespaceURI,'path');path.setAttribute('class','ruler-guide '+kind.toLowerCase());this.svg.append(path);this.inlinePaths[key]=path;
      for(const [map,cls]of [[this.inlineBands,'ruler-band'],[this.inlineArrows,'ruler-arrows']]){const shape=document.createElementNS(this.svg.namespaceURI,'path');shape.setAttribute('class',cls+' '+kind.toLowerCase());this.svg.append(shape);map[key]=shape;}
    }
    this.originAxes=document.createElementNS(this.svg.namespaceURI,'path');this.originAxes.setAttribute('class','ruler-guide offset ruler-origin-axes');this.svg.append(this.originAxes);
    this.$('rulerToggle').onclick=()=>this.toggle();this.$('rulerRemove').onclick=()=>this.toggle(false);
    for(const kind of ['Size','Offset','Gap'])this.$('rulerMode'+kind).onclick=()=>this.setMode(kind);
    this.$('rulerPick').onclick=()=>{this.picking=true;this.status();};
    this.$('rulerTarget').onchange=e=>{this.targetId=e.target.value;this.picking=false;this.invalidate();this.onChange();};
    this.$('rulerReference').onchange=e=>{this.reference=e.target.value;this.invalidate();this.onChange();};
    this.$('rulerUnits').onchange=e=>{this.unit=Number(e.target.value);this.invalidate();this.onChange();};
    // Keep screen-space ruler graphics behind actual mesh silhouettes.
    this.occlusionCache=new WeakMap();
    const ns=this.svg.namespaceURI,defs=document.createElementNS(ns,'defs'),mask=document.createElementNS(ns,'mask');
    mask.setAttribute('id','ruler-object-mask');mask.setAttribute('maskUnits','userSpaceOnUse');
    this.maskBackground=document.createElementNS(ns,'rect');this.maskBackground.setAttribute('fill','white');mask.append(this.maskBackground);
    this.maskObjects=document.createElementNS(ns,'path');this.maskObjects.setAttribute('fill','black');mask.append(this.maskObjects);defs.append(mask);
    const graphics=document.createElementNS(ns,'g');
    // children is live in a browser; copy it before moving nodes.
    for(const child of Array.from(this.svg.children))graphics.append(child);
    graphics.setAttribute('mask','url(#ruler-object-mask)');
    this.svg.append(graphics,defs);this.objectMask=mask;
    this.setMode('Size',false);
  }
  setMode(mode,changed=true){
    this.mode=mode;this.picking=false;
    for(const kind of ['Size','Offset','Gap']){this.$('ruler'+kind).hidden=kind==='Gap'?mode!=='Gap':mode==='Gap';const button=this.$('rulerMode'+kind);button.setAttribute('aria-pressed',String(mode===kind));button.classList.toggle('active',mode===kind);}
    this.$('rulerGapTarget').hidden=mode!=='Gap';this.$('rulerProportionsRow').hidden=mode==='Gap';
    this.$('rulerExplanation').textContent=mode==='Size'?'Blue: dimensions. Green: position relative to the workplane origin. Click a number beside the object to edit it.':mode==='Offset'?'Signed position of the chosen reference point. With the default origin, Bottom Z is height above the bed.':'Clearance between bounding faces along each axis, not the shortest surface distance. Negative = overlap. Enter 0 to touch, or a positive gap to separate.';
    this.status();this.invalidate();if(changed)this.onChange();
  }
  target(){return this.getTargets().find(t=>t.id===this.targetId);}
  targetBounds(){const target=this.target();return target?exactWorldBounds(target.object).clone():null;}
  suspend(value){this.suspended=value;this.overlay.hidden=value||!this.enabled;this.invalidate();}
  status(){this.$('rulerStatus').textContent=this.picking?'Click another part to measure against. Escape cancels.':this.getBounds().isEmpty()?'Select one or more parts to measure.':this.mode==='Gap'?(this.target()?'Selection relative to '+this.target().name:'Choose another part as the reference.'):'Editing the selected parts · '+(this.unit===1?'millimeters':'inches');}
  toggle(value=!this.enabled){
    if(value&&!this.enabled){
      this.onToggle?.(true);

    }
    this.enabled=value;this.picking=false;
    this.overlay.hidden=!value;this.$('rulerPanel').hidden=!value;
    this.$('rulerToggle').classList.toggle('active',value);
    this.$('rulerToggle').setAttribute('aria-pressed',String(value));
    this.status();this.invalidate();this.onChange();
    if(value){
      const rp=typeof document.querySelector==='function'?document.querySelector('.rightpanel'):null;
      if(rp)rp.scrollTop=0;
      else this.$('rulerPanel').scrollIntoView?.({block:'start'});
    }
  }
  getState(){return {enabled:this.enabled,origin:[...this.origin],reference:this.reference,unit:this.unit,mode:this.mode,targetId:this.targetId};}
  loadState(state){
    const valid=state&&Array.isArray(state.origin)&&state.origin.length===3&&state.origin.every(v=>Number.isFinite(v)&&Math.abs(v)<=100000);
    this.origin=[0,0,0];this.reference=valid&&['min','center','max'].includes(state.reference)?state.reference:'min';this.unit=valid&&state.unit===25.4?25.4:1;this.enabled=!!(valid&&state.enabled);this.targetId=valid&&typeof state.targetId==='string'?state.targetId:'';
    this.setMode(valid&&['Size','Offset','Gap'].includes(state.mode)?state.mode:'Size',false);this.overlay.hidden=!this.enabled;this.$('rulerPanel').hidden=!this.enabled;this.$('rulerToggle').classList.toggle('active',this.enabled);this.$('rulerToggle').setAttribute('aria-pressed',String(this.enabled));this.$('rulerReference').value=this.reference;this.$('rulerUnits').value=String(this.unit);this.status();this.invalidate();
  }
  edit(kind,axis,text,input=this.inputs[kind+axis]){
    if(kind==='Origin')return;
    const value=Number(text)*this.unit;
    const invalid=!text.trim()||!Number.isFinite(value)||(kind==='Size'&&(value<.01||value>10000))||(kind==='Gap'&&value<0)||((kind==='Origin'||kind==='Offset')&&Math.abs(value)>100000);
    if(invalid){input.setCustomValidity?.(kind==='Gap'?'Enter zero or a positive gap.':'Enter a valid measurement.');input.reportValidity?.();this.invalidate();return;}
    input.setCustomValidity?.('');
    this.onEdit(kind,axis,value);
  }
  pointerDown(ray,e){
    if(this.suspended||!this.enabled)return false;
    if(this.picking){const targets=this.getTargets(),caster=new THREE.Raycaster();caster.ray.copy(ray);for(const t of targets)t.object.updateWorldMatrix(true,false);const hit=caster.intersectObjects(targets.map(t=>t.object),true)[0];if(hit){let obj=hit.object;while(obj&&!targets.some(t=>t.object===obj))obj=obj.parent;if(obj){this.targetId=targets.find(t=>t.object===obj).id;this.$('rulerTarget').value=this.targetId;this.picking=false;this.status();this.invalidate();this.onChange();}}return true;}
    return false;
  }
  render(){
    if(!this.enabled||this.suspended)return;
    const w=this.canvas.clientWidth,h=this.canvas.clientHeight,box=this.getBounds(),valid=!box.isEmpty(),target=this.targetBounds();this.camera.updateMatrixWorld();
    this.maskBackground.setAttribute('width',w);this.maskBackground.setAttribute('height',h);
    this.objectMask.setAttribute('x',0);this.objectMask.setAttribute('y',0);this.objectMask.setAttribute('width',w);this.objectMask.setAttribute('height',h);
    const occlusion=[],objectMeshes=[],objectBoxes=[];
    for(const object of this.getOccluders()){
      if(!object.visible||!object.geometry)continue;
      object.updateWorldMatrix(true,false);
      const matrix=new THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix,this.camera.matrixWorldInverse).multiply(object.matrixWorld);
      const geometry=object.geometry,positions=geometry.getAttribute('position');if(!positions)continue;
      const key=matrix.elements.join(',')+','+w+','+h+','+positions.version;
      let cached=this.occlusionCache.get(object);
      if(!cached||cached.key!==key||cached.geometry!==geometry){
        const projected=[],point=new THREE.Vector3();
        let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
        for(let i=0;i<positions.count;i++){
          point.fromBufferAttribute(positions,i).applyMatrix4(matrix);
          const px=(point.x+1)*w/2,py=(1-point.y)*h/2;
          projected.push([px,py,point.z]);
          if(Number.isFinite(px)&&Number.isFinite(py)){if(px<minX)minX=px;if(px>maxX)maxX=px;if(py<minY)minY=py;if(py>maxY)maxY=py;}
        }
        const index=geometry.index,count=index?index.count:positions.count,parts=[],tris=[];
        for(let i=0;i<count;i+=3){
          const a=projected[index?index.getX(i):i],b=projected[index?index.getX(i+1):i+1],c=projected[index?index.getX(i+2):i+2];
          if(!a||!b||!c||[a,b,c].some(p=>!p.every(Number.isFinite))||[a,b,c].every(p=>p[2]<-1||p[2]>1))continue;
          // Equal winding prevents overlapping triangles from punching holes in the mask.
          const area=(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);if(Math.abs(area)<.01)continue;
          const triangle=area>0?[a,b,c]:[a,c,b];parts.push('M '+triangle.map(p=>p[0].toFixed(1)+' '+p[1].toFixed(1)).join(' L ')+' Z');
          tris.push([triangle[0][0],triangle[0][1],triangle[1][0],triangle[1][1],triangle[2][0],triangle[2][1],Math.min(a[0],b[0],c[0]),Math.min(a[1],b[1],c[1]),Math.max(a[0],b[0],c[0]),Math.max(a[1],b[1],c[1])]);
        }
        cached={key,geometry,path:parts.join(' '),tris,bounds:{left:minX,right:maxX,top:minY,bottom:maxY}};this.occlusionCache.set(object,cached);
      }
      occlusion.push(cached.path);
      if(cached.tris.length){objectMeshes.push(cached);objectBoxes.push(cached.bounds);}
    }
    const uiObstacles=[],vpRect=this.viewport.getBoundingClientRect?.()||{left:0,top:0,width:w,height:h};
    if(typeof document.querySelectorAll==='function'){
      for(const el of document.querySelectorAll('.leftpanel,.rightpanel,.workspace-tray,.viewbuttons,.surface-preview-control,#alignHud,#toast,.cut-preview-status,.modelegend,.axislegend')){
        if(el.hidden)continue;
        const style=typeof getComputedStyle==='function'?getComputedStyle(el):null;
        if(style&&(style.display==='none'||style.visibility==='hidden'||Number(style.opacity)===0))continue;
        const r=el.getBoundingClientRect?.();if(!r||r.width<=0||r.height<=0)continue;
        const left=Math.max(0,r.left-vpRect.left),right=Math.min(w,r.right-vpRect.left),top=Math.max(0,r.top-vpRect.top),bottom=Math.min(h,r.bottom-vpRect.top);
        if(right>left&&bottom>top){
          uiObstacles.push({left:left-4,right:right+4,top:top-4,bottom:bottom+4});
          occlusion.push(`M ${left.toFixed(1)} ${top.toFixed(1)} L ${right.toFixed(1)} ${top.toFixed(1)} L ${right.toFixed(1)} ${bottom.toFixed(1)} L ${left.toFixed(1)} ${bottom.toFixed(1)} Z`);
        }
      }
    }
    this.maskObjects.setAttribute('d',occlusion.join(' '));
    const rectHitsTriangle=(l,r,t,b,tri)=>{
      if(tri[8]<l||tri[6]>r||tri[9]<t||tri[7]>b)return false;
      const [x0,y0,x1,y1,x2,y2]=tri;
      for(const [ex,ey]of [[x1-x0,y1-y0],[x2-x1,y2-y1],[x0-x2,y0-y2]]){
        const nx=-ey,ny=ex,p0=nx*x0+ny*y0,p1=nx*x1+ny*y1,p2=nx*x2+ny*y2,tmin=Math.min(p0,p1,p2),tmax=Math.max(p0,p1,p2);
        const c0=nx*l+ny*t,c1=nx*r+ny*t,c2=nx*r+ny*b,c3=nx*l+ny*b,rmin=Math.min(c0,c1,c2,c3),rmax=Math.max(c0,c1,c2,c3);
        if(tmax<=rmin||tmin>=rmax)return false;
      }
      return true;
    };
    const labelBlocked=(cx,cy,hw=44,hh=18)=>{
      const l=cx-hw,r=cx+hw,t=cy-hh,b=cy+hh;
      if(uiObstacles.some(o=>r>o.left&&l<o.right&&b>o.top&&t<o.bottom))return true;
      for(const mesh of objectMeshes){
        const ob=mesh.bounds;if(r<=ob.left||l>=ob.right||b<=ob.top||t>=ob.bottom)continue;
        if(mesh.tris.some(tri=>rectHitsTriangle(l,r,t,b,tri)))return true;
      }
      return false;
    };
    const targets=this.getTargets(),signature=JSON.stringify(targets.map(t=>[t.id,t.name]));
    if(signature!==this.targetSignature){this.targetSignature=signature;const select=this.$('rulerTarget');select.replaceChildren();const empty=document.createElement('option');empty.value='';empty.textContent='Choose another part';select.append(empty);for(const t of targets){const option=document.createElement('option');option.value=t.id;option.textContent=t.name;select.append(option);}select.value=targets.some(t=>t.id===this.targetId)?this.targetId:'';}
    this.status();const measure=valid?rulerMeasurement(box,this.origin,this.reference):null,gaps=valid&&target?rulerGapMeasurement(box,target):null;
    const names={Size:['Width X','Depth Y','Height Z'],Offset:this.reference==='center'?['Center X','Center Y','Center Z']:this.reference==='max'?['Right X','Back Y','Top Z']:['Left X','Front Y','Bottom Z']};
    for(const kind of ['Offset','Size','Gap'])for(let axis=0;axis<3;axis++){
      const input=this.inputs[kind+axis],available=kind==='Origin'||(valid&&(kind!=='Gap'||!!gaps));input.disabled=!available;
      const v=kind==='Origin'?this.origin[axis]:!available?null:kind==='Gap'?gaps[axis].value:measure[kind.toLowerCase()][axis];
      input.dataset.current=v===null?'':this.format(v);if(document.activeElement!==input)input.value=input.dataset.current;
      if(kind!=='Origin'){
        const name=kind==='Gap'?(!gaps?'Gap ':gaps[axis].value<0?'Overlap ':Math.abs(gaps[axis].value)<1e-8?'Touching ':'Gap ')+axes[axis]:names[kind][axis];
        this.names[kind+axis].textContent=name;input.setAttribute('aria-label',name);this.units[kind+axis].textContent=this.unit===1?'mm':'in';this.rows[kind+axis].classList.toggle('active-measure',this.mode===kind&&axis===this.activeAxis);
      }
    }
    const screen=p=>{const v=p.clone().project(this.camera);return [(v.x+1)*w/2,(1-v.y)*h/2];},origin=new THREE.Vector3(...this.origin);
    this.paths.forEach(p=>p.setAttribute('d',''));this.faces.forEach(p=>p.setAttribute('d',''));
    for(const key in this.inline){this.inline[key].label.hidden=true;this.inlinePaths[key].setAttribute('d','');this.inlineBands[key].setAttribute('d','');this.inlineArrows[key].setAttribute('d','');}
    const q=p=>p.map(v=>v.toFixed(2)).join(' ');
    // A real workplane ruler: every tick and dimension is projected from world space.
    const pixelScale=Math.max(.01,Math.hypot(...screen(origin.clone().add(new THREE.Vector3(1,0,0))).map((v,i)=>v-screen(origin)[i])));
    const margin=30/pixelScale,bandWidth=14/pixelScale;
    const half=this.getBedSize()/2;
    const step=this.unit===1?5:2.54;
    let rulerPath='';
    // Fixed X/Y rulers occupy the same two workplane edges for every selection and view.
    for(let axis=0;axis<2;axis++){
      const other=1-axis,start=new THREE.Vector3(-half,-half,0),end=start.clone();end.setComponent(axis,half);
      const aScreen=screen(start),bScreen=screen(end),scale=Math.max(.01,Math.hypot(aScreen[0]-bScreen[0],aScreen[1]-bScreen[1])/(2*half));
      const tickStep=step*Math.max(1,Math.ceil(5/(step*scale)));
      rulerPath+=`M ${q(aScreen)} L ${q(bScreen)} `;
      for(let t=Math.ceil(-half/tickStep);t<=Math.floor(half/tickStep);t++){
        const a=start.clone();a.setComponent(axis,t*tickStep);const b=a.clone();b.setComponent(other,-half+(t%2===0?2:1));
        rulerPath+=`M ${q(screen(a))} L ${q(screen(b))} `;
      }
    }
    this.originAxes.setAttribute('d',rulerPath);
    const dimensionObstacles=[...uiObstacles,...objectBoxes];
    // Object dimensions remain visible in every ruler mode, including a missing gap reference.
    if(valid){
      const center=box.getCenter(new THREE.Vector3()),cameraPosition=this.camera.position;
      const sideX=cameraPosition.x>=center.x?1:-1,sideY=cameraPosition.y>=center.y?1:-1;
      const edgeX=sideX>0?box.max.x:box.min.x,edgeY=sideY>0?box.max.y:box.min.y;
      const occupied=[];
      const maxSearch=Math.max(192,Math.hypot(w,h));
      for(const kind of (this.mode==='Gap'?['Size']:['Size','Offset']))for(let axis=0;axis<3;axis++){
        const key=kind+axis,field=this.inline[key];
        let a,b,ac,bc,bandAxis,bandSign=1;
        if(kind==='Size'){
          a=box.min.clone();b=box.min.clone();b.setComponent(axis,box.max.getComponent(axis));
          if(axis===0){a.y=b.y=edgeY;a.z=b.z=box.min.z;bandAxis=1;bandSign=sideY;}
          else if(axis===1){a.x=b.x=edgeX;a.z=b.z=box.min.z;bandAxis=0;bandSign=sideX;}
          else {
            const corners=[[box.min.x,box.min.y],[box.min.x,box.max.y],[box.max.x,box.min.y],[box.max.x,box.max.y]];
            const right=corners.sort((u,v)=>screen(new THREE.Vector3(...v,box.min.z))[0]-screen(new THREE.Vector3(...u,box.min.z))[0])[0];
            a.x=b.x=right[0];a.y=b.y=right[1];bandAxis=0;bandSign=right[0]===box.min.x?-1:1;
          }
          ac=a.clone();bc=b.clone();ac.setComponent(bandAxis,ac.getComponent(bandAxis)+margin*bandSign);bc.setComponent(bandAxis,bc.getComponent(bandAxis)+margin*bandSign);
        }else{
          a=origin.clone();b=origin.clone();
          if(axis<2){b.setComponent(axis,measure.anchor.getComponent(axis));bandAxis=1-axis;bandSign=-1;ac=a.clone();bc=b.clone();}
          else {a=measure.anchor.clone();a.z=origin.z;b=measure.anchor.clone();bandAxis=0;bandSign=-sideX;ac=a.clone();bc=b.clone();ac.x+=bandSign*margin*1.8;bc.x+=bandSign*margin*1.8;}
        }
        const aa=ac.clone(),ab=bc.clone(),ba=bc.clone(),bb=ac.clone();
        aa.setComponent(bandAxis,aa.getComponent(bandAxis)-bandWidth/2);ab.setComponent(bandAxis,ab.getComponent(bandAxis)-bandWidth/2);ba.setComponent(bandAxis,ba.getComponent(bandAxis)+bandWidth/2);bb.setComponent(bandAxis,bb.getComponent(bandAxis)+bandWidth/2);
        const pa=screen(ac),pb=screen(bc),dx=pb[0]-pa[0],dy=pb[1]-pa[1],length=Math.hypot(dx,dy);
        let normal=length>1?[-dy/length,dx/length]:[0,1];
        const mid=[(pa[0]+pb[0])/2,(pa[1]+pb[1])/2],centerScreen=screen(center);
        if(normal[0]*(mid[0]-centerScreen[0])+normal[1]*(mid[1]-centerScreen[1])<0)normal=normal.map(v=>-v);
        let label=mid.map((v,i)=>v+normal[i]*26),shift=0,visible=false;
        // Move the whole dimension with its label so each number stays beside its arrow.
        // Avoid placing labels over 3D objects, UI controls, or other labels.
        placement:for(let distance=0;distance<=maxSearch;distance+=24)for(const side of [1,-1]){
          const candidate=mid.map((v,i)=>v+normal[i]*side*(26+distance));
          if(!candidate.every(Number.isFinite)||candidate[0]<46||candidate[0]>w-46||candidate[1]<20||candidate[1]>h-20)continue;
          if(occupied.some(r=>Math.abs(candidate[0]-r[0])<86&&Math.abs(candidate[1]-r[1])<38))continue;
          if(labelBlocked(candidate[0],candidate[1]))continue;
          label=candidate;shift=side*distance;visible=true;break placement;
        }
        const offset=p=>p.map((v,i)=>v+normal[i]*shift);
        for(let i=0;i<2;i++){pa[i]+=normal[i]*shift;pb[i]+=normal[i]*shift;}
        this.inlineBands[key].setAttribute('d',`M ${[aa,ab,ba,bb].map(p=>q(offset(screen(p)))).join(' L ')} Z`);
        this.inlinePaths[key].setAttribute('d',`M ${q(screen(a))} L ${q(pa)} L ${q(pb)} L ${q(screen(b))}`);
        // Never clamp a label into an unrelated corner of the viewport.
        field.label.hidden=!visible;
        if(visible){occupied.push(label);dimensionObstacles.push({left:label[0]-43,right:label[0]+43,top:label[1]-19,bottom:label[1]+19});}
        field.label.style.left=label[0]+'px';field.label.style.top=label[1]+'px';field.label.title=this.names[key].textContent+' ('+(this.unit===1?'mm':'in')+')';
        if(document.activeElement!==field.input)field.input.value=(measure[kind.toLowerCase()][axis]/this.unit).toFixed(2);
        if(length>=8){
          const u=[dx/length,dy/length],n=[-u[1],u[0]],size=Math.min(11,length/3);
          const arrow=(tip,sign)=>`M ${q(tip)} L ${q(tip.map((v,i)=>v+u[i]*size*sign+n[i]*size*.45))} L ${q(tip.map((v,i)=>v+u[i]*size*sign-n[i]*size*.45))} Z`;
          this.inlineArrows[key].setAttribute('d',arrow(pa,1)+' '+arrow(pb,-1));
        }
      }
    }

    if(!valid||this.mode!=='Gap'||!target)return;
    const corners=[];for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])for(const z of [box.min.z,box.max.z])corners.push(screen(new THREE.Vector3(x,y,z)));
    const min=[Math.min(...corners.map(p=>p[0])),Math.min(...corners.map(p=>p[1]))],max=[Math.max(...corners.map(p=>p[0])),Math.max(...corners.map(p=>p[1]))];
    const axis=this.activeAxis,segment=rulerSegment(box,this.origin,this.reference,this.mode,axis,target),a=screen(segment.a),b=screen(segment.b);
    if(this.mode==='Gap'){
      const other=[0,1,2].filter(i=>i!==axis),gap=gaps[axis];
      for(const [index,bounds,coordinate]of [[0,target,gap.from],[1,box,gap.to]]){
        const face=[[0,0],[1,0],[1,1],[0,1]].map(([u,v])=>{
          const p=bounds.min.clone();p.setComponent(axis,coordinate);p.setComponent(other[0],bounds[u?'max':'min'].getComponent(other[0]));p.setComponent(other[1],bounds[v?'max':'min'].getComponent(other[1]));return screen(p).map(x=>x.toFixed(2)).join(' ');
        });
        this.faces[index].setAttribute('d','M '+face.join(' L ')+' Z');
      }
    }
    const layout=rulerDimensionLayout({a,b,min,max,width:w,height:h,halfW:43,halfH:19,obstacles:dimensionObstacles});if(!layout)return;
    const {a2,b2,normal,midpoint}=layout;
    let path=`M ${q(a)} L ${q(a2)} M ${q(b)} L ${q(b2)} M ${q(a2)} L ${q(b2)}`;
    for(const p of [a2,b2])path+=` M ${q([p[0]-normal[0]*5,p[1]-normal[1]*5])} L ${q([p[0]+normal[0]*5,p[1]+normal[1]*5])}`;
    for(const p of [a,b])path+=` M ${p[0]-2} ${p[1]} a 2 2 0 1 0 4 0 a 2 2 0 1 0 -4 0`;
    const key='Gap'+axis,field=this.inline[key],dx=b2[0]-a2[0],dy=b2[1]-a2[1],length=Math.hypot(dx,dy),u=[dx/length,dy/length],size=Math.min(11,length/3);
    const arrow=(tip,sign)=>`M ${q(tip)} L ${q(tip.map((v,i)=>v+u[i]*size*sign+normal[i]*size*.45))} L ${q(tip.map((v,i)=>v+u[i]*size*sign-normal[i]*size*.45))} Z`;
    this.inlinePaths[key].setAttribute('d',path);
    this.inlineArrows[key].setAttribute('d',arrow(a2,1)+' '+arrow(b2,-1));
    const band=[a2.map((v,i)=>v-normal[i]*7),b2.map((v,i)=>v-normal[i]*7),b2.map((v,i)=>v+normal[i]*7),a2.map((v,i)=>v+normal[i]*7)];
    this.inlineBands[key].setAttribute('d',`M ${band.map(q).join(' L ')} Z`);
    field.label.hidden=false;field.label.style.left=midpoint[0]+'px';field.label.style.top=midpoint[1]+'px';field.label.title=this.names[key].textContent+' ('+(this.unit===1?'mm':'in')+')';
    if(document.activeElement!==field.input)field.input.value=(gaps[axis].value/this.unit).toFixed(2);

  }
  format(v){return String(Number((v/this.unit).toFixed(this.unit===1?6:7)));}
}

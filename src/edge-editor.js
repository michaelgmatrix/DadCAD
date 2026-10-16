import * as THREE from 'three';
import {LineSegments2} from 'three/addons/lines/LineSegments2.js';
import {LineSegmentsGeometry} from 'three/addons/lines/LineSegmentsGeometry.js';
import {LineMaterial} from 'three/addons/lines/LineMaterial.js';
import {worldMesh,sharpEdges} from './edge-treatment.js';
export const edgeSignature=n=>JSON.stringify(n.mesh);
const matrix=n=>new THREE.Matrix4().compose(new THREE.Vector3(...n.position),new THREE.Quaternion().setFromEuler(new THREE.Euler(...n.rotation.map(v=>v*Math.PI/180),'ZYX')),new THREE.Vector3(...n.size));
export function treatmentBase(node,raw){
  const saved=node.edgeTreatment;
  if(!saved||saved.signature!==edgeSignature(node))return {base:structuredClone(node),raw,saved:null};
  const base=structuredClone(saved.base),original=worldMesh(base,base.mesh||raw);
  const delta=matrix(node).multiply(matrix(saved.frame).invert()),p=new THREE.Vector3(),box=new THREE.Box3(),vertices=[];
  for(let i=0;i<original.vertices.length;i+=3){p.fromArray(original.vertices,i).applyMatrix4(delta);box.expandByPoint(p);vertices.push(...p.toArray());}
  const size=box.getSize(new THREE.Vector3()).toArray(),position=box.getCenter(new THREE.Vector3()).toArray();
  Object.assign(base,{type:'mesh',size,position,rotation:[0,0,0],mesh:{vertices:vertices.map((v,i)=>(v-position[i%3])/size[i%3]),triangles:original.triangles}});
  delete base.sources;delete base.sourceSize;delete base.sourceCenter;delete base.sourceTransform;delete base.edgeTreatment;
  return {base,raw:base.mesh,saved};
}
export class EdgeEditor{
  constructor({scene,camera,canvas,engine,invalidate,onApply,onActive}){
    Object.assign(this,{scene,camera,canvas,engine,invalidate,onApply,onActive});this.active=false;this.version=0;this.running=false;this.timer=null;this.$=id=>document.getElementById(id);
    this.group=new THREE.Group();scene.add(this.group);
    this.$('edgeClose').onclick=()=>this.close();this.$('edgeClear').onclick=()=>{this.ids.clear();this.updateLines();this.schedule();};
    for(const id of ['edgeKind','edgeAmount','edgeSegments'])this.$(id).addEventListener('input',()=>{if(id==='edgeAmount'){this.$('edgeSlider').max=Math.max(Number(this.$('edgeSlider').max),Number(this.$(id).value));this.$('edgeSlider').value=this.$(id).value;}this.schedule();});
    this.$('edgeSlider').oninput=()=>{this.$('edgeAmount').value=this.$('edgeSlider').value;this.schedule();};
    this.$('edgeApply').onclick=()=>{if(!this.result||this.readyVersion!==this.version)return;const result=this.result,settings={base:structuredClone(this.base),edges:[...this.ids],kind:this.$('edgeKind').value,amount:Number(this.$('edgeAmount').value),segments:Number(this.$('edgeSegments').value)};const id=this.node.id;this.close();this.onApply(id,result,settings);};
  }
  open(node,object,raw){
    this.close();this.node=node;this.source=object;this.sourceVisible=true;this.ids=new Set();this.hovered=null;this.base=structuredClone(node);
    const prepared=treatmentBase(node,raw),saved=prepared.saved;this.base=prepared.base;raw=prepared.raw;
    if(saved){this.ids=new Set(saved.edges);this.$('edgeKind').value=saved.kind;this.$('edgeAmount').value=saved.amount;this.$('edgeSegments').value=saved.segments;}
    delete this.base.edgeTreatment;
    this.mesh=worldMesh(this.base,raw);this.edges=sharpEdges(this.mesh);
    const baseGeometry=new THREE.BufferGeometry();baseGeometry.setAttribute('position',new THREE.Float32BufferAttribute(this.mesh.vertices,3));baseGeometry.setIndex(this.mesh.triangles);baseGeometry.computeVertexNormals();this.baseDisplay=new THREE.Mesh(baseGeometry,object.material.clone());this.baseDisplay.material.polygonOffset=true;this.baseDisplay.material.polygonOffsetFactor=1;this.baseDisplay.material.polygonOffsetUnits=1;this.group.add(this.baseDisplay);
    this.$('edgeSlider').max=Math.max(Number(this.$('edgeAmount').value),Math.min(...this.base.size)/2);this.$('edgeSlider').value=this.$('edgeAmount').value;
    this.active=true;this.$('edgePanel').hidden=false;this.$('edgeTool').classList.add('active');this.onActive(true);this.source.visible=false;this.updateLines();this.schedule();
  }
  dispose(o){if(!o)return;this.group.remove(o);o.geometry.dispose();o.material.dispose();}
  close(){if(!this.active)return;this.active=false;this.version++;clearTimeout(this.timer);this.timer=null;for(const o of [...this.group.children])this.dispose(o);this.preview=null;this.lines=null;this.result=null;this.source.visible=this.sourceVisible;this.$('edgePanel').hidden=true;this.$('edgeTool').classList.remove('active');this.onActive(false);this.invalidate();}
  updateLines(){
    this.dispose(this.lines);const positions=[],colors=[];
    for(const e of this.edges){positions.push(...e.a,...e.b);const color=new THREE.Color(this.ids.has(e.id)?'#00c6ff':this.hovered===e.id?'#fff1a6':'#cf8a19');colors.push(color.r,color.g,color.b,color.r,color.g,color.b);}
    if(!positions.length){this.lines=null;return;}
    const geometry=new LineSegmentsGeometry();geometry.setPositions(positions);geometry.setColors(colors);this.lines=new LineSegments2(geometry,new LineMaterial({vertexColors:true,linewidth:3,depthTest:true,depthWrite:false}));this.lines.renderOrder=9;this.group.add(this.lines);this.invalidate();
  }
  render(){if(this.active&&this.lines)this.lines.material.resolution.set(this.canvas.clientWidth,this.canvas.clientHeight);}
  edgeAt(e){
    if(!this.active)return null;
    const rect=this.canvas.getBoundingClientRect(),mouse=new THREE.Vector2(e.clientX-rect.left,e.clientY-rect.top);this.camera.updateMatrixWorld();
    const view=this.camera.getWorldDirection(new THREE.Vector3()),project=p=>{const v=new THREE.Vector3(...p).project(this.camera);return new THREE.Vector2((v.x+1)*rect.width/2,(1-v.y)*rect.height/2);};
    let best=null,distance=14;
    for(const edge of this.edges){if(edge.normals.every(n=>new THREE.Vector3(...n).dot(view)>=0))continue;const a=project(edge.a),b=project(edge.b),ab=b.clone().sub(a),t=THREE.MathUtils.clamp(mouse.clone().sub(a).dot(ab)/Math.max(1e-10,ab.lengthSq()),0,1),d=mouse.distanceTo(a.addScaledVector(ab,t));if(d<distance){distance=d;best=edge;}}
    return best;
  }
  hover(e){
    const edge=this.edgeAt(e),id=edge?.id??null;
    if(this.hovered!==id){this.hovered=id;this.updateLines();}
    this.canvas.style.cursor=edge?'pointer':'default';
    this.canvas.title=edge?`Click to ${this.ids.has(edge.id)?'deselect':'select'} edge · ${Number(edge.length.toFixed(2))} mm`:'Click a highlighted edge; right-drag to see another side';
  }
  pick(e){
    if(!this.active)return false;
    const best=this.edgeAt(e);
    if(best){this.ids.has(best.id)?this.ids.delete(best.id):this.ids.add(best.id);this.updateLines();this.schedule();}
    return true;
  }
  schedule(){
    this.version++;this.result=null;this.$('edgeApply').disabled=true;
    const kind=this.$('edgeKind').value;this.$('edgeAmountLabel').textContent=kind==='bevel'?'Radius (mm)':'Width along each face (mm)';this.$('edgeSegmentsLabel').hidden=kind!=='bevel';
    this.dispose(this.preview);this.preview=null;this.source.visible=false;this.baseDisplay.visible=true;
    this.$('edgeStatus').textContent=this.ids.size?`${this.ids.size} edge(s) selected · calculating preview…`:this.edges.length?'Click highlighted edges to select them.':'No sharp exterior edges on this shape.';
    clearTimeout(this.timer);this.timer=setTimeout(()=>{this.timer=null;this.calculate();},120);this.invalidate();
  }
  async calculate(){
    if(!this.active||this.running||!this.ids.size)return;
    this.running=true;const version=this.version;
    try{
      const result=await this.engine('treatEdges',this.base,[...this.ids],this.$('edgeKind').value,Number(this.$('edgeAmount').value),Number(this.$('edgeSegments').value));
      if(!this.active||version!==this.version)return;
      const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(result.mesh.vertices,3));geometry.setIndex(result.mesh.triangles);geometry.computeVertexNormals();
      this.preview=new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({color:this.node.hole?'#ef6666':this.node.color,roughness:.67,flatShading:true,transparent:this.node.hole,opacity:this.node.hole?.5:1}));this.preview.position.fromArray(result.center);this.preview.scale.fromArray(result.size);this.group.add(this.preview);this.source.visible=false;this.baseDisplay.visible=false;
      this.result=result;this.readyVersion=version;this.$('edgeApply').disabled=false;this.$('edgeStatus').textContent=`${this.ids.size} edge(s) · preview ready. Adjust or Apply.`;this.invalidate();
    }catch(error){if(this.active&&version===this.version)this.$('edgeStatus').textContent=error.message;}
    finally{this.running=false;if(this.active&&version!==this.version&&!this.timer)this.calculate();}
  }
}

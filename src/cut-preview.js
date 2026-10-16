import * as THREE from 'three';
import {CUT_COUNT_MASK,CUT_BIT,createHatchMaterial} from './hole-material.js';

// Count cutter faces behind the opaque depth surface (z-fail stencil).
// The low six bits are a temporary winding count for ONE cutter; the high
// bit accumulates their union. No booleans, readback, timers, or mesh uploads
// on a transform. All proxies share the original cutter's GPU geometry.
export class CutPreview {
  constructor({scene,getNodes,getObjects,invalidate,pixelRatio=1}) {
    Object.assign(this,{getNodes,getObjects,invalidate});
    this.enabled=true;this.entries=[];
    this.group=new THREE.Group();this.group.renderOrder=-10;scene.add(this.group);
    this.screenGeometry=new THREE.BufferGeometry();
    this.screenGeometry.setAttribute('position',new THREE.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3));
    const screenVertex='void main(){gl_Position=vec4(position.xy,0.0,1.0);}';
    const stencil={transparent:true,colorWrite:false,depthWrite:false,stencilWrite:true,stencilFail:THREE.KeepStencilOp,stencilZPass:THREE.KeepStencilOp};
    const fullscreen={...stencil,vertexShader:screenVertex,fragmentShader:'void main(){gl_FragColor=vec4(0.0);}',depthTest:false};
    this.clearMaterial=new THREE.ShaderMaterial({...fullscreen,stencilWriteMask:CUT_COUNT_MASK,stencilRef:0,stencilFunc:THREE.AlwaysStencilFunc,stencilZPass:THREE.ReplaceStencilOp});
    this.backMaterial=new THREE.MeshBasicMaterial({...stencil,depthTest:true,side:THREE.BackSide,stencilWriteMask:CUT_COUNT_MASK,stencilFunc:THREE.AlwaysStencilFunc,stencilZFail:THREE.IncrementWrapStencilOp});
    this.frontMaterial=new THREE.MeshBasicMaterial({...stencil,depthTest:true,side:THREE.FrontSide,stencilWriteMask:CUT_COUNT_MASK,stencilFunc:THREE.AlwaysStencilFunc,stencilZFail:THREE.DecrementWrapStencilOp});
    // ref & countMask == 0: nonzero counts set the union bit, without erasing
    // the solid bit or the union accumulated from earlier cutters.
    this.unionMaterial=new THREE.ShaderMaterial({...fullscreen,stencilWriteMask:CUT_BIT,stencilRef:CUT_BIT,stencilFuncMask:CUT_COUNT_MASK,stencilFunc:THREE.NotEqualStencilFunc,stencilZPass:THREE.ReplaceStencilOp});
    this.shadeMaterial=createHatchMaterial(pixelRatio,true);
  }
  makeMesh(geometry,material,order) {
    const mesh=new THREE.Mesh(geometry,material);
    mesh.renderOrder=order;mesh.frustumCulled=false;mesh.matrixAutoUpdate=false;
    mesh.raycast=()=>{};this.group.add(mesh);return mesh;
  }
  rebuild() {
    this.group.clear();this.entries.length=0;
    const nodes=this.getNodes();
    if(nodes.some(n=>!n.hole))for(const node of nodes){
      if(!node.hole)continue;
      const source=this.getObjects().get(node.id);if(!source)continue;
      const order=this.entries.length*4;
      this.makeMesh(this.screenGeometry,this.clearMaterial,order);
      const back=this.makeMesh(source.geometry,this.backMaterial,order+1);
      const front=this.makeMesh(source.geometry,this.frontMaterial,order+2);
      this.makeMesh(this.screenGeometry,this.unionMaterial,order+3);
      this.entries.push({source,back,front});
    }
    if(this.entries.length)this.makeMesh(this.screenGeometry,this.shadeMaterial,this.entries.length*4);
    this.update();
  }
  update() {
    this.group.visible=this.enabled&&this.entries.length>0;
    if(!this.group.visible)return;
    for(const {source,back,front} of this.entries){
      source.updateWorldMatrix(true,false);
      back.matrix.copy(source.matrixWorld);front.matrix.copy(source.matrixWorld);
      back.matrixWorldNeedsUpdate=true;front.matrixWorldNeedsUpdate=true;
    }
  }
  setEnabled(value){this.enabled=value;this.update();this.invalidate();}
  dispose(){
    this.group.removeFromParent();this.group.clear();this.entries.length=0;
    this.screenGeometry.dispose();
    for(const name of ['clearMaterial','backMaterial','frontMaterial','unionMaterial','shadeMaterial'])this[name].dispose();
  }
}

import * as THREE from 'three';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';

export const SURFACE_PRESETS=[
  ['original','Original',null],
  ['painted','Painted metal',{pattern:'fine',roughness:.43,metalness:.12,env:.7,scale:'8.0',roughMod:'.16',bump:'.022',tint:'0.0'}],
  ['brushed','Brushed metal',{pattern:'brushed',roughness:.48,metalness:.72,env:1.05,scale:'12.0',roughMod:'.22',bump:'.028',tint:'0.04'}],
  ['anodized','Anodized aluminum',{pattern:'fine',roughness:.34,metalness:.62,env:.95,scale:'4.5',roughMod:'.14',bump:'.018',tint:'0.03'}],
  ['polished','Polished chrome',{pattern:'fine',roughness:.12,metalness:.92,env:1.35,scale:'16.0',roughMod:'.05',bump:'.006',tint:'0.0'}],
  ['cast','Cast iron',{pattern:'coarse',roughness:.68,metalness:.48,env:.65,scale:'5.5',roughMod:'.28',bump:'.042',tint:'0.08'}],
  ['matte','Matte plastic',{pattern:'fine',roughness:.76,metalness:.02,env:.45,scale:'6.0',roughMod:'.12',bump:'.016',tint:'0.02'}],
  ['glossy','Glossy plastic',{pattern:'fine',roughness:.16,metalness:.04,env:1.1,scale:'14.0',roughMod:'.06',bump:'.008',tint:'0.0'}],
  ['printed','3D printed (PLA)',{pattern:'layered',roughness:.46,metalness:.05,env:.75,scale:'2.4',roughMod:'.24',bump:'.038',tint:'0.07'}],
  ['carbon','Carbon fiber',{pattern:'weave',roughness:.28,metalness:.25,env:1.0,scale:'4.0',roughMod:'.26',bump:'.032',tint:'0.12'}],
  ['wood','Sanded wood',{pattern:'wood',roughness:.58,metalness:.02,env:.55,scale:'18.0',roughMod:'.20',bump:'.024',tint:'0.10'}],
  ['ceramic','Glazed ceramic',{pattern:'fine',roughness:.14,metalness:.06,env:1.2,scale:'10.0',roughMod:'.08',bump:'.010',tint:'0.02'}]
];
const PRESET_MAP=new Map(SURFACE_PRESETS.map(([id,,cfg])=>[id,cfg]));

// Shared, mipmapped surface maps. Generated locally once; no network or added vertices.
function grainTexture(pattern){
  const size=128,data=new Uint8Array(size*size*4);let seed=981723;
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  const rows=Array.from({length:size},()=>random());
  const coarseGrid=Array.from({length:32*32},()=>random());
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    let unit=random();
    if(pattern==='brushed')unit=rows[y]*.82+unit*.18;
    else if(pattern==='layered'){
      const layer=.5+.5*Math.sin(y/size*Math.PI*32);
      unit=layer*.78+rows[y]*.12+unit*.10;
    }else if(pattern==='weave'){
      const cellX=x>>2,cellY=y>>2,twill=((cellX+cellY)&3)<2?1:0;
      const ridge=twill?(x&3)/3:(y&3)/3;
      unit=(.25+.55*ridge+(twill?.12:-.08))+unit*.12;
    }else if(pattern==='wood'){
      const wave=Math.sin(x/size*Math.PI*8+Math.sin(y/size*Math.PI*2)*1.8)*.5+.5;
      unit=wave*.65+rows[x]*.2+unit*.15;
    }else if(pattern==='coarse'){
      const gx=(x>>2)&31,gy=(y>>2)&31,g1=coarseGrid[gy*32+gx],g2=coarseGrid[((gy+1)&31)*32+((gx+1)&31)];
      unit=g1*.55+g2*.25+unit*.20;
    }
    const value=Math.max(0,Math.min(255,Math.round(85+85*unit))),i=(y*size+x)*4;
    data[i]=data[i+1]=data[i+2]=value;data[i+3]=255;
  }
  const texture=new THREE.DataTexture(data,size,size);texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
  texture.magFilter=THREE.LinearFilter;texture.minFilter=THREE.LinearMipmapLinearFilter;texture.generateMipmaps=true;texture.needsUpdate=true;return texture;
}
export function createStudioPreview({renderer,scene,keyLight,fillLight,getMeshes,getBed,invalidate}){
  let mode='original',environment=null;
  const textures={};
  const getTexture=pattern=>textures[pattern]||(textures[pattern]=grainTexture(pattern));
  const hemisphere=scene.children.find(o=>o.isHemisphereLight);
  const original={key:keyLight.intensity,fill:fillLight.intensity,hemi:hemisphere.intensity,environment:scene.environment,toneMapping:renderer.toneMapping,exposure:renderer.toneMappingExposure};
  const control=document.createElement('label');control.className='surface-preview-control';control.textContent='Surface ';
  const select=document.createElement('select');select.id='surfacePreview';select.setAttribute('aria-label','Surface preview');
  for(const [value,text]of SURFACE_PRESETS){const option=document.createElement('option');option.value=value;option.textContent=text;select.append(option);}control.append(select);
  document.querySelector('.viewbuttons').prepend(control);
  const originalMaterials=new WeakMap();
  function decorate(material){
    if(!originalMaterials.has(material))originalMaterials.set(material,{roughness:material.roughness,metalness:material.metalness,envMapIntensity:material.envMapIntensity??1,onBeforeCompile:material.onBeforeCompile,customProgramCacheKey:material.customProgramCacheKey});
    const saved=originalMaterials.get(material),cfg=PRESET_MAP.get(mode);
    if(!cfg){Object.assign(material,saved);material.needsUpdate=true;return;}
    material.roughness=cfg.roughness;material.metalness=cfg.metalness;material.envMapIntensity=cfg.env;
    const activeMode=mode,tex=getTexture(cfg.pattern);
    material.onBeforeCompile=shader=>{
      shader.uniforms.studioGrain={value:tex};
      shader.vertexShader='varying vec3 vStudioPosition;\n'+shader.vertexShader;
      shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvStudioPosition=position*vec3(length(modelMatrix[0].xyz),length(modelMatrix[1].xyz),length(modelMatrix[2].xyz));');
      shader.fragmentShader='uniform sampler2D studioGrain;\nvarying vec3 vStudioPosition;\n'+shader.fragmentShader;
      shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        vec3 weights=abs(cross(dFdx(vStudioPosition),dFdy(vStudioPosition)));weights/=max(dot(weights,vec3(1.0)),0.00001);
        vec3 grainPosition=vStudioPosition/${cfg.scale};
        float grain=dot(weights,vec3(texture2D(studioGrain,grainPosition.yz).r,texture2D(studioGrain,grainPosition.xz).r,texture2D(studioGrain,grainPosition.xy).r));
        diffuseColor.rgb*=1.0+(grain-.5)*${cfg.tint};
        roughnessFactor=clamp(roughnessFactor+(grain-.5)*${cfg.roughMod},.08,.92);
      `);
      shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
        vec3 sx=dFdx(-vViewPosition),sy=dFdy(-vViewPosition);
        vec3 r1=cross(sy,normal),r2=cross(normal,sx);float determinant=dot(sx,r1);
        normal=normalize(abs(determinant)*normal-sign(determinant)*(dFdx(grain)*r1+dFdy(grain)*r2)*${cfg.bump});
      `);
    };
    material.customProgramCacheKey=()=>'dadcad-studio-'+activeMode+'-v1';material.needsUpdate=true;
  }
  function applyMesh(mesh){if(!mesh.material?.isMeshStandardMaterial)return;decorate(mesh.material);mesh.castShadow=mode!=='original';mesh.receiveShadow=mode!=='original';}
  function applyBed(){
    const bed=getBed();if(!bed)return;
    for(const child of bed.children){if(!child.isMesh||!child.geometry?.isPlaneGeometry&&child.geometry?.type!=='PlaneGeometry')continue;
      const old=child.material,color=old.color.clone();
      if(mode==='original'&&old.isMeshStandardMaterial){const material=new THREE.MeshBasicMaterial({color,side:old.side});copyStencil(old,material);old.dispose();child.material=material;}
      else if(mode!=='original'&&!old.isMeshStandardMaterial){const material=new THREE.MeshStandardMaterial({color,roughness:1,metalness:0,side:old.side});copyStencil(old,material);old.dispose();child.material=material;}
      child.receiveShadow=mode!=='original';
      const size=child.geometry.parameters.width;keyLight.shadow.camera.left=keyLight.shadow.camera.bottom=-size*.8;keyLight.shadow.camera.right=keyLight.shadow.camera.top=size*.8;keyLight.shadow.camera.updateProjectionMatrix();
    }
  }
  function copyStencil(a,b){for(const key of ['stencilWrite','stencilWriteMask','stencilFunc','stencilRef','stencilFail','stencilZFail','stencilZPass'])b[key]=a[key];}
  function setMode(value){
    mode=PRESET_MAP.has(value)?value:'original';select.value=mode;
    if(mode!=='original'&&!environment){if(renderer.getContext){const room=new RoomEnvironment(),pmrem=new THREE.PMREMGenerator(renderer);environment=pmrem.fromScene(room,.04);room.dispose();pmrem.dispose();}else environment={texture:new THREE.Texture()};}
    scene.environment=mode==='original'?original.environment:environment.texture;
    renderer.toneMapping=mode==='original'?original.toneMapping:THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=mode==='original'?original.exposure:1;
    hemisphere.intensity=mode==='original'?original.hemi:.85;keyLight.intensity=mode==='original'?original.key:2.7;fillLight.intensity=mode==='original'?original.fill:.5;
    renderer.shadowMap.enabled=mode!=='original';renderer.shadowMap.type=THREE.PCFSoftShadowMap;keyLight.castShadow=mode!=='original';
    keyLight.shadow.mapSize.set(1024,1024);keyLight.shadow.camera.up.set(0,0,1);keyLight.shadow.camera.near=1;keyLight.shadow.camera.far=1500;keyLight.shadow.bias=-.00015;keyLight.shadow.normalBias=.12;
    for(const mesh of getMeshes())applyMesh(mesh);applyBed();
    try{localStorage.setItem('dadcad.surface-preview',mode);}catch{}invalidate();
  }
  select.onchange=()=>setMode(select.value);
  return {applyMesh,applyBed,setMode,getMode:()=>mode,start(){let stored='painted';try{stored=localStorage.getItem('dadcad.surface-preview')||stored;}catch{}setMode(stored);}};
}


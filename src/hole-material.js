import * as THREE from 'three';

export const CUT_COUNT_MASK=0x3f;
export const SOLID_BIT=0x40;
export const CUT_BIT=0x80;
export const SHADED_BITS=SOLID_BIT|CUT_BIT;

// The opaque depth winner identifies whether this pixel belongs to a solid.
export function markSolidSurface(material,solid=true) {
  material.stencilWrite=true;
  material.stencilWriteMask=SOLID_BIT;
  material.stencilFunc=THREE.AlwaysStencilFunc;
  material.stencilRef=solid?SOLID_BIT:0;
  material.stencilFail=THREE.KeepStencilOp;
  material.stencilZFail=THREE.KeepStencilOp;
  material.stencilZPass=THREE.ReplaceStencilOp;
  return material;
}

export const hatchFragment=`
  uniform float pixelRatio;
  uniform vec3 shade;
  uniform vec2 opacityRange;
  void main() {
    float phase=(gl_FragCoord.x+gl_FragCoord.y)/(12.0*pixelRatio);
    float edge=abs(fract(phase)-0.5);
    float aa=max(fwidth(phase),0.001);
    float band=1.0-smoothstep(0.25-aa,0.25+aa,edge);
    gl_FragColor=vec4(shade,mix(opacityRange.x,opacityRange.y,band));
    #include <colorspace_fragment>
  }
`;
export function createHatchMaterial(pixelRatio=1,screen=false) {
  return new THREE.ShaderMaterial({
    uniforms:{pixelRatio:{value:pixelRatio},shade:{value:new THREE.Color(screen?0x52616c:0x71808b)},opacityRange:{value:new THREE.Vector2(...(screen?[.32,.53]:[.09,.18]))}},
    vertexShader:screen?'void main(){gl_Position=vec4(position.xy,0.0,1.0);}':'void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
    fragmentShader:hatchFragment,transparent:true,depthWrite:false,depthTest:!screen,
    side:THREE.FrontSide,toneMapped:false,
    stencilWrite:true,stencilWriteMask:0,stencilFuncMask:SHADED_BITS,
    stencilRef:SHADED_BITS,stencilFunc:screen?THREE.EqualStencilFunc:THREE.NotEqualStencilFunc,
    stencilFail:THREE.KeepStencilOp,stencilZFail:THREE.KeepStencilOp,stencilZPass:THREE.KeepStencilOp
  });
}
export function createHoleMaterial(pixelRatio=1) {return createHatchMaterial(pixelRatio,false);}

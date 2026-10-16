import {initGeometry,primitive,combine,importSTL,validateProject,previewCuts,treatEdges} from './geometry.js';
const ready=initGeometry(Uint8Array.from(atob(WASM_BASE64),c=>c.charCodeAt(0)));
self.onmessage=async({data:{id,op,args}})=>{
  try{
    await ready;
    let result;
    if(op==='ready')result=true;
    else if(op==='primitive')result=primitive(...args);
    else if(op==='treatEdges')result=treatEdges(...args);
    else if(op==='previewCuts')result=previewCuts(...args);
    else if(op==='combine')result=combine(...args);
    else if(op==='import')result=importSTL(...args);
    else if(op==='validate') {validateProject(args[0]);for(const n of args[0].nodes) combine([{...n,hole:false}]);result=true;}
    else throw Error('Unknown geometry operation.');
    self.postMessage({id,result},result?.buffer?[result.buffer]:[]);
  }catch(e){self.postMessage({id,error:e.message||String(e)})}
};

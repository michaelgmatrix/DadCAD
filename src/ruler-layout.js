// Offset the entire projected segment perpendicular to itself. Its direction
// and endpoints stay faithful to the measured world axis in any camera view.
export function rulerDimensionLayout({a,b,min,max,width,height,obstacles=[],halfW=90,halfH=14}){
  if(![...a,...b,...min,...max,width,height].every(Number.isFinite))return null;
  const dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
  if(length<6)return null; // End-on axes and zero distances remain in the panel.
  const normal=[-dy/length,dx/length],mid=[(a[0]+b[0])/2,(a[1]+b[1])/2];
  const rect={left:min[0]-22,right:max[0]+22,top:min[1]-22,bottom:max[1]+22};
  const intersects=(p,r)=>p[0]+halfW>r.left&&p[0]-halfW<r.right&&p[1]+halfH>r.top&&p[1]-halfH<r.bottom;
  for(let distance=32;distance<=Math.max(width,height);distance+=24)for(const sign of [1,-1]){
    const offset=normal.map(v=>v*distance*sign),midpoint=mid.map((v,i)=>v+offset[i]);
    if(midpoint[0]-halfW<8||midpoint[0]+halfW>width-8||midpoint[1]-halfH<74||midpoint[1]+halfH>height-54)continue;
    if([rect,...obstacles].some(r=>intersects(midpoint,r)))continue;
    return {a2:a.map((v,i)=>v+offset[i]),b2:b.map((v,i)=>v+offset[i]),midpoint,normal};
  }
  return null;
}

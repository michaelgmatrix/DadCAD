// Find a clear footprint on the bed. World bounds include rotated/imported parts.
export function findPlacement(size, preferred, occupied, bedSize, snap=1, gap=2) {
  const half=size.slice(0,2).map(v=>v/2),limit=half.map(v=>bedSize/2-v);
  if(limit.some(v=>v<0))return null;
  const round=(v,mode='round')=>snap>0?Math[mode](v/snap)*snap:v;
  const low=limit.map(v=>round(-v,'ceil')),high=limit.map(v=>round(v,'floor'));
  if(low.some((v,i)=>v>high[i]))return null;
  const target=preferred.slice(0,2).map((v,i)=>Math.max(low[i],Math.min(high[i],round(v))));
  const candidates=[0,1].map(axis=>{
    const values=[target[axis],low[axis],high[axis]];
    for(const box of occupied)values.push(round(box.min[axis]-half[axis]-gap,'floor'),round(box.max[axis]+half[axis]+gap,'ceil'));
    return [...new Set(values)].filter(v=>v>=low[axis]&&v<=high[axis]).sort((a,b)=>Math.abs(a-target[axis])-Math.abs(b-target[axis]));
  });
  let best=null,bestDistance=Infinity;
  for(const x of candidates[0])for(const y of candidates[1]){
    const distance=(x-target[0])**2+(y-target[1])**2;
    if(distance>=bestDistance)continue;
    if(occupied.some(b=>x+half[0]+gap>b.min[0]+1e-8&&x-half[0]-gap<b.max[0]-1e-8&&y+half[1]+gap>b.min[1]+1e-8&&y-half[1]-gap<b.max[1]-1e-8))continue;
    best=[x,y,size[2]/2];bestDistance=distance;
    if(distance===0)return best;
  }
  return best;
}

// Prefer the bed; when it is full, minimize overhang before cursor distance.
export function findDuplicatePlacement(size, preferred, occupied, bedSize, snap=1) {
  const inside=findPlacement(size,preferred,occupied,bedSize,snap)
    ||findPlacement(size,preferred,occupied,bedSize,0,0);
  if(inside)return inside;
  const half=size.slice(0,2).map(v=>v/2),limit=half.map(v=>Math.max(0,bedSize/2-v));
  const target=preferred.slice(0,2).map((v,i)=>Math.max(-limit[i],Math.min(limit[i],v)));
  const axes=[0,1].map(i=>[...new Set([target[i],-limit[i],limit[i],...occupied.flatMap(b=>[b.min[i]-half[i]-2,b.max[i]+half[i]+2])])]);
  let best=null,bestOverhang=Infinity,bestDistance=Infinity;
  for(const x of axes[0])for(const y of axes[1]){
    const overhang=Math.max(0,Math.abs(x)-limit[0])**2+Math.max(0,Math.abs(y)-limit[1])**2;
    const distance=(x-target[0])**2+(y-target[1])**2;
    if(overhang>bestOverhang||(overhang===bestOverhang&&distance>=bestDistance))continue;
    if(occupied.some(b=>x+half[0]+2>b.min[0]+1e-8&&x-half[0]-2<b.max[0]-1e-8&&y+half[1]+2>b.min[1]+1e-8&&y-half[1]-2<b.max[1]-1e-8))continue;
    best=[x,y,size[2]/2];bestOverhang=overhang;bestDistance=distance;
  }
  return best;
}

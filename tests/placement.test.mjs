import test from 'node:test';
import assert from 'node:assert/strict';
import {findPlacement,findDuplicatePlacement} from '../src/placement.js';

const box=(x,y,w=20,d=20)=>({min:[x-w/2,y-d/2,0],max:[x+w/2,y+d/2,20]});
test('empty bed uses requested location and rests on bed',()=>{
  assert.deepEqual(findPlacement([30,30,9],[12.3,-4.8],[],200,1),[12,-5,4.5]);
});
test('overlapping drop shifts to a clear location with a two mm gap',()=>{
  const p=findPlacement([20,20,20],[0,0],[box(0,0)],200);
  assert.equal(Math.hypot(p[0],p[1]),22);
  assert.equal(p[2],10);
});
test('repeated additions never overlap any existing footprint',()=>{
  const occupied=[];
  for(let i=0;i<64;i++){
    const p=findPlacement([20,20,20],[0,0],occupied,200);
    assert.ok(p,`placement ${i}`);
    for(const b of occupied)assert.ok(p[0]-10>=b.max[0]+2||p[0]+10<=b.min[0]-2||p[1]-10>=b.max[1]+2||p[1]+10<=b.min[1]-2);
    assert.ok(Math.abs(p[0])<=90&&Math.abs(p[1])<=90);
    occupied.push(box(p[0],p[1]));
  }
});
test('bed edges clamp placement and a full bed refuses placement',()=>{
  assert.deepEqual(findPlacement([20,20,20],[500,-500],[],200),[90,-90,10]);
  assert.equal(findPlacement([20,20,20],[0,0],[box(0,0,200,200)],200),null);
  assert.equal(findPlacement([220,20,20],[0,0],[],200),null);
});
test('fractional obstacle boundaries retain clearance with coarse snapping',()=>{
  const p=findPlacement([20,20,20],[0,0],[box(.3,.3)],200,5);
  assert.ok(p[0]%5===0&&p[1]%5===0);
  assert.ok(Math.abs(p[0]-.3)>=22||Math.abs(p[1]-.3)>=22);
});

 test('duplicates fill the bed instead of walking off its edge',()=>{
  const occupied=[box(80,80)];let previous=[80,80];
  for(let i=0;i<50;i++){
    const p=findDuplicatePlacement([20,20,20],previous,occupied,200);
    assert.ok(Math.abs(p[0])<=90&&Math.abs(p[1])<=90);
    for(const b of occupied)assert.ok(p[0]-10>=b.max[0]||p[0]+10<=b.min[0]||p[1]-10>=b.max[1]||p[1]+10<=b.min[1]);
    occupied.push(box(p[0],p[1]));previous=p;
  }
});
test('full bed places a duplicate immediately beside it',()=>{
  const p=findDuplicatePlacement([20,20,20],[1000,1000],[box(0,0,200,200)],200);
  assert.equal(Math.max(Math.abs(p[0]),Math.abs(p[1])),112);
  assert.ok(Math.min(Math.abs(p[0]),Math.abs(p[1]))<=90);
});
test('oversized duplicates minimize overhang without shrinking',()=>{
  const p=findDuplicatePlacement([240,20,20],[500,0],[],200);
  assert.deepEqual(p,[0,0,10]);
});

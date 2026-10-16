import test from 'node:test';
import assert from 'node:assert/strict';
import {rulerDimensionLayout} from '../src/ruler-layout.js';
const frame={min:[210,160],max:[440,400],width:800,height:650};
test('dimension guides remain parallel to horizontal, vertical and oblique projected axes',()=>{
  for(const [a,b]of [[[220,180],[430,260]],[[220,180],[430,180]],[[220,180],[220,380]]]){
    const p=rulerDimensionLayout({...frame,a,b});assert.ok(p);
    assert.ok(Math.abs((p.b2[0]-p.a2[0])-(b[0]-a[0]))<1e-8);
    assert.ok(Math.abs((p.b2[1]-p.a2[1])-(b[1]-a[1]))<1e-8);
    const [x,y]=p.midpoint;assert.ok(x+90<=frame.min[0]-22||x-90>=frame.max[0]+22||y+14<=frame.min[1]-22||y-14>=frame.max[1]+22);
    assert.ok(x>=98&&x<=702&&y>=88&&y<=582);
  }
});
test('zoomed-in or end-on dimensions stay in the panel rather than covering the model',()=>{
  assert.equal(rulerDimensionLayout({min:[0,0],max:[600,600],width:600,height:600,a:[10,10],b:[500,400]}),null);
  assert.equal(rulerDimensionLayout({...frame,a:[220,180],b:[220,180]}),null);
});
test('active dimension label avoids the draggable origin and other reserved regions',()=>{
  const obstacle={left:300,right:550,top:420,bottom:520};
  const p=rulerDimensionLayout({...frame,a:[220,180],b:[430,260],obstacles:[obstacle]});assert.ok(p);
  const [x,y]=p.midpoint;assert.ok(x+90<=obstacle.left||x-90>=obstacle.right||y+14<=obstacle.top||y-14>=obstacle.bottom);
});

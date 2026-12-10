import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {sampleRecording,fieldAt,advanceClock,validateRecording} from '../web/viewer/3d/indoor-exposure-state.mjs';
const root=new URL('../data/indoor-demo/',import.meta.url);
const env=JSON.parse(fs.readFileSync(new URL('environment.json',root))),rec=JSON.parse(fs.readFileSync(new URL('recording.json',root)));
test('indoor clock preserves original model samples independently of display',()=>{
 assert(validateRecording(env,rec));
 assert.equal(sampleRecording(rec,299.999).prediction.seconds,0);
 assert.equal(sampleRecording(rec,300).prediction.seconds,300);
 assert.equal(sampleRecording(rec,1799.9).prediction.seconds,1500);
 assert.equal(sampleRecording(rec,1800).prediction.seconds,1800);
 assert.throws(()=>sampleRecording(rec,1801));
 assert.equal(advanceClock(1790,1,30,1800),1800);
});
test('smooth playback stays between exact samples and preserves both traces',()=>{
 for(let k=0;k<6;k++){
  const a=rec.predictions[k],b=rec.predictions[k+1];
  for(const f of [0,.001,.5,.999,1]){
   const state=sampleRecording(rec,a.seconds+300*f);
   for(const key of ['breathing','uniform_comparison'])assert(Math.abs(state.display[key]-(a[key]+(b[key]-a[key])*f))<1e-10);
   assert.equal(state.display.interpolated,f>0&&f<1);
  }
 }
 assert.equal(sampleRecording(rec,1800).display.breathing,rec.predictions[6].breathing);
 assert.equal(sampleRecording(rec,0).display.breathing,16);
});
test('renderer field samples agree with predictor route samples',()=>{
 for(const row of rec.trajectory.filter((_,i)=>i%13===0))for(const key of ['temperature','humidity','pm25'])
  assert(Math.abs(fieldAt(env,key,...row.position)-row.environment[key])<1e-8);
});
test('recorded inputs preserve exposure averaging and activity at model boundaries',()=>{
 for(let k=0;k<6;k++){
  const rows=rec.trajectory.slice(k*300,(k+1)*300);
  for(const [j,key] of ['pm25','temperature','humidity'].entries())assert(Math.abs(rec.features[k][j]-rows.reduce((s,r)=>s+r.environment[key],0)/300)<1e-8);
  assert.equal(rec.predictions[k+1].seconds,(k+1)*300);
 }
 assert(env.geometry_check.all_route_cells_clear);
});

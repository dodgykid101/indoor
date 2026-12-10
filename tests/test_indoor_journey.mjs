import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {IndoorJourney,planRoute,DEFAULT_ROOM,adjustedFieldValue} from '../web/viewer/3d/indoor-journey.mjs';
const base=new URL('../data/indoor-demo/',import.meta.url);
const env=JSON.parse(fs.readFileSync(new URL('environment.json',base))),nav=JSON.parse(fs.readFileSync(new URL('navigation.json',base)));
const start=env.route_paths[0][0],goal=env.stops[1].position;

test('click routes use connected cells without cutting obstacle corners',()=>{
 const route=planRoute(nav,start,goal);
 assert(route.cells.every(i=>nav.walkable[i]===1));
 for(let k=1;k<route.cells.length;k++){
  const a=route.cells[k-1],b=route.cells[k];assert([1,nav.grid.cols].includes(Math.abs(a-b)));
  if(Math.abs(a-b)===1)assert.equal(Math.floor(a/nav.grid.cols),Math.floor(b/nav.grid.cols));
 }
 assert.throws(()=>planRoute(nav,start,[0,0]));
});
test('stop rests in place but exposure continues; redirects never teleport',()=>{
 const j=new IndoorJourney(env,nav,start);j.moveTo(goal);j.advance(30);const p=j.position.slice();
 j.moveTo(env.stops[2].position);assert.deepEqual(j.position,p);j.rest();j.advance(270);
 assert.deepEqual(j.position,p);assert.equal(j.activity,'Resting');assert.equal(j.features.length,1);
 assert(Math.abs(j.features[0][4]-70.4*.1)<1e-8);assert(Math.abs(j.features[0][5]-.8*.1)<1e-8);
 assert(j.features[0][0]>0);assert.equal(j.time,300);assert(j.waiting);
 j.advance(300);assert.equal(j.time,300);assert.equal(j.features.length,1);
});
test('completed-route inference is causal and display smooths only received results',()=>{
 const j=new IndoorJourney(env,nav,start);j.advance(300);
 assert.equal(j.display().breathing,16);j.acceptPredictions([{seconds:0,breathing:16,uniform_comparison:16},{seconds:300,breathing:18,uniform_comparison:17}]);
 assert.equal(j.display().breathing,16);j.advance(15);assert.equal(j.display().breathing,17);assert(j.display().smoothed);
 j.advance(15);assert.equal(j.display().breathing,18);assert(!j.display().smoothed);
 assert.throws(()=>j.acceptPredictions([{seconds:0,breathing:20,uniform_comparison:16},{seconds:300,breathing:18,uniform_comparison:17}]));
});
test('different routes produce different exposure bins while repeated routes agree',()=>{
 const resting=new IndoorJourney(env,nav,start),walking=new IndoorJourney(env,nav,start),repeated=new IndoorJourney(env,nav,start);
 resting.advance(300);walking.moveTo(goal);walking.advance(300);repeated.moveTo(goal);
 for(let i=0;i<300;i++)repeated.advance(1);
 assert(walking.features[0][0]>resting.features[0][0]+20);
 assert(walking.features[0][3]>resting.features[0][3]);
 walking.features[0].forEach((x,i)=>assert(Math.abs(x-repeated.features[0][i])<1e-8));
 assert.deepEqual(walking.position,goal);
});
test('six completed bins stop at 30 minutes and preserve exact final result',()=>{
 const j=new IndoorJourney(env,nav,start);
 for(let k=1;k<=6;k++){
  j.advance(1000);assert.equal(j.time,k*300);assert(j.waiting);
  j.acceptPredictions([...j.predictions,{seconds:k*300,breathing:16+k*.1,uniform_comparison:16+k*.2}]);
 }
 assert.equal(j.display().breathing,16.6);assert(!j.display().smoothed);
 j.advance(100);assert.equal(j.time,1800);assert.equal(j.features.length,6);
});
test('room changes affect only subsequent exposure, preserving past samples and bins',()=>{
 const j=new IndoorJourney(env,nav,start),base=j.snapshot().environment;
 j.advance(150);const past=JSON.stringify(j.history),original=JSON.stringify(env.fields);
 j.setRoom({temperature:6,humidity:20,pm25:2});
 assert.equal(JSON.stringify(j.history.slice(0,151)),past);
 assert.equal(j.snapshot().environment.temperature,base.temperature+6);
 j.advance(150);
 assert(Math.abs(j.features[0][0]-base.pm25*1.5)<1e-8);
 assert(Math.abs(j.features[0][1]-(base.temperature+3))<1e-8);
 assert(Math.abs(j.features[0][2]-(base.humidity+10))<1e-8);
 const completed=JSON.stringify(j.features);j.setRoom(DEFAULT_ROOM);
 assert.equal(JSON.stringify(j.features),completed);assert.equal(JSON.stringify(env.fields),original);
});
test('slider extremes stay in the declared demo bounds without modifying activity',()=>{
 assert.equal(adjustedFieldValue('temperature',34,{...DEFAULT_ROOM,temperature:6}),38);
 assert.equal(adjustedFieldValue('humidity',28,{...DEFAULT_ROOM,humidity:-20}),20);
 assert.equal(adjustedFieldValue('pm25',95,{...DEFAULT_ROOM,pm25:2}),110);
 const j=new IndoorJourney(env,nav,start,{temperature:-6,humidity:-20,pm25:0});j.advance(300);
 [0,18,20].forEach((x,i)=>assert(Math.abs(j.features[0][i]-x)<1e-8));
 assert.equal(j.features[0][4],0);assert.throws(()=>j.setRoom({...DEFAULT_ROOM,temperature:100}));
});
test('preview fills only the unelapsed part of a bin and never commits its hypothesis',()=>{
 const j=new IndoorJourney(env,nav,start);j.advance(150);j.setRoom({temperature:6,humidity:20,pm25:2});
 const original=JSON.stringify({time:j.time,features:j.features,totals:j.totals,history:j.history,predictions:j.predictions});
 const preview=j.previewFeatures();assert.equal(preview.seconds,300);assert.equal(preview.from,150);
 assert.equal(JSON.stringify({time:j.time,features:j.features,totals:j.totals,history:j.history,predictions:j.predictions}),original);
 j.advance(150);preview.features[0].forEach((x,i)=>assert(Math.abs(x-j.features[0][i])<1e-8));
 assert.equal(j.previewFeatures().seconds,600);
 preview.features[0][0]=999;assert.notEqual(j.features[0][0],999);
});
test('preview respects activity, time encoding and the 30-minute limit',()=>{
 const j=new IndoorJourney(env,nav,start);j.moveTo(goal);
 assert.equal(j.previewFeatures().features[0][4],70.4);
 j.rest();assert.equal(j.previewFeatures().features[0][4],0);
 for(let k=1;k<=6;k++){j.advance(300);j.acceptPredictions([...j.predictions,{seconds:k*300,breathing:16,uniform_comparison:16}]);}
 assert.equal(j.previewFeatures(),null);
});

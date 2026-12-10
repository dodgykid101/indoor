import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {IndoorJourney} from '../web/viewer/3d/indoor-journey.mjs';
import {compareRouteScenarios,compareStayAndMove} from '../web/viewer/3d/indoor-route-options.mjs';
const base=new URL('../data/indoor-demo/',import.meta.url);
const env=JSON.parse(fs.readFileSync(new URL('environment.json',base))),nav=JSON.parse(fs.readFileSync(new URL('navigation.json',base)));

test('preview preserves live history and adopted paths reproduce complete exposure',()=>{
 const j=new IndoorJourney(env,nav,env.route_paths[0][0]);j.advance(300);j.acceptPredictions([{seconds:0,breathing:16,uniform_comparison:16},{seconds:300,breathing:17,uniform_comparison:17}]);j.advance(37.25);
 const before=JSON.stringify(j),r=compareRouteScenarios(j,env.stops[1].position);
 assert.equal(JSON.stringify(j),before);assert(r.lower.travel_pm_exposure<=r.shortest.travel_pm_exposure+1e-7);
 assert.equal(r.shortest.seconds,r.lower.seconds);
 for(const key of ['shortest','lower']){
  const clone=new IndoorJourney(env,nav,j.position);clone.time=j.time;clone.nextHistory=j.nextHistory;clone.features=structuredClone(j.features);clone.totals=j.totals.slice();clone.moveAlong(r[key].plan);
  while(clone.time<r.seconds-1e-7)clone.advance(Math.min(.37,r.seconds-clone.time),{integrateOnly:true});
  assert.equal(clone.activity,'Resting');assert.deepEqual(clone.position,r[key].position);
  for(let i=0;i<clone.features.length;i++)for(let k=0;k<8;k++)assert(Math.abs(clone.features[i][k]-r[key].features[i][k])<.003);
  assert.deepEqual(r[key].features[0],j.features[0]);
 }
});

test('pollution search finds a longer clean detour, and zero pollution keeps shortest distance',()=>{
 const grid={cols:9,rows:5,x0:0,z0:0,cell_m:.25},mask=Array(45).fill(1);
 const e={grid,geometry_sha256:'fixture',fields:{temperature:mask.map(()=>24),humidity:mask.map(()=>45),pm25:mask.map((_,i)=>Math.floor(i/9)===2&&i%9>1&&i%9<7?100:1)}};
 const n={format:'canopy-indoor-navigation-v1',geometry_sha256:'fixture',grid,walkable:mask};
 const j=new IndoorJourney(e,n,[.125,.625]),r=compareRouteScenarios(j,[2.125,.625]);
 assert(!r.same);assert(r.lower.distance>r.shortest.distance);assert(r.lower.travel_pm_exposure<r.shortest.travel_pm_exposure*.5);
 j.setRoom({temperature:0,humidity:0,pm25:0});const z=compareRouteScenarios(j,[2.125,.625]);assert.equal(z.lower.travel_pm_exposure,0);assert.equal(z.shortest.distance,z.lower.distance);
});

test('invalid destination and insufficient simulation time fail without changing live journey',()=>{
 const j=new IndoorJourney(env,nav,env.route_paths[0][0]);assert.throws(()=>compareRouteScenarios(j,[NaN,0]));
 j.time=1799;j.features=Array.from({length:5},()=>Array(8).fill(0));assert.throws(()=>compareRouteScenarios(j,env.stops[1].position),/simulation time/);
});

test('stay versus move includes travel, rest, a shared horizon and preserved partial history',()=>{
 const j=new IndoorJourney(env,nav,env.route_paths[0][0]);j.advance(41.5);const before=JSON.stringify(j);
 const r=compareStayAndMove(j,env.stops[1].position);assert.equal(JSON.stringify(j),before);
 assert.equal(r.stay.seconds,r.move.seconds);assert.equal(r.reference.seconds,r.seconds);
 assert.equal(r.stay.distance,0);assert(r.move.distance>0);assert(r.move.features[0][4]>0);assert.equal(r.stay.features[0][4],0);
 assert.deepEqual(r.stay.position,j.position);assert.deepEqual(r.move.position,r.move.plan.destination);
 assert(Math.abs(r.reference.features[0][1]-(j.totals[1]+24*(300-j.time))/300)<1e-8);
 const clone=new IndoorJourney(env,nav,j.position,j.settings);clone.time=j.time;clone.nextHistory=j.nextHistory;clone.totals=j.totals.slice();clone.moveAlong(r.move.plan);
 while(clone.time<r.seconds)clone.advance(r.seconds-clone.time,{integrateOnly:true});assert.deepEqual(clone.features,r.move.features);
});

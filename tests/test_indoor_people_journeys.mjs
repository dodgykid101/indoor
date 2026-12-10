import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {IndoorPeopleJourneys} from '../web/viewer/3d/indoor-people-journeys.mjs';
import {DEFAULT_ROOM} from '../web/viewer/3d/indoor-journey.mjs';
const base=new URL('../data/indoor-demo/',import.meta.url);
const env=JSON.parse(fs.readFileSync(new URL('environment.json',base))),nav=JSON.parse(fs.readFileSync(new URL('navigation.json',base)));
const profiles=['a','b','c','d','e','f'].map((id,i)=>({id,name:id,breathing:[13+i]}));
const make=()=>new IndoorPeopleJourneys(env,nav,env.route_paths[0][0],profiles,DEFAULT_ROOM);
test('independent movement and resting preserve other people while clock stays aligned',()=>{
 const group=make(),{a,b,c,d}=group.journeys,positions=Object.fromEntries(Object.entries(group.journeys).map(([id,j])=>[id,j.position.slice()]));
 assert.equal(new Set(Object.values(positions).map(JSON.stringify)).size,6);
 a.moveTo(env.stops[1].position);group.advance(10);
 assert.notDeepEqual(a.position,positions.a);for(const id of ['b','c','d','e','f'])assert.deepEqual(group.journeys[id].position,positions[id]);
 b.moveTo(env.stops[2].position);const aBefore=a.position.slice();a.rest();group.advance(10);
 assert.deepEqual(a.position,aBefore);assert.notDeepEqual(b.position,positions.b);assert.equal(c.activity,'Resting');
 group.advance(1000);assert(group.waiting);for(const j of [a,b,c,d])assert.equal(j.time,300);
 assert(a.features[0][4]>0);assert(b.features[0][4]>0);assert.equal(c.features[0][4],0);
 assert.notDeepEqual(a.features,c.features);group.advance(50);assert.equal(group.time,300);
});
test('room previews are individual and commits are all-or-none',()=>{
 const group=make();group.journeys.a.moveTo(env.stops[1].position);group.advance(40);
 const before=JSON.stringify(group.features);group.setRoom({...DEFAULT_ROOM,temperature:5});
 const previews=group.previewFeatures();assert.notDeepEqual(previews.a,previews.b);assert.equal(JSON.stringify(group.features),before);
 group.advance(300);const results=Object.fromEntries(Object.entries(group.predictions).map(([id,p])=>[id,[...p,{seconds:300,breathing:17,uniform_comparison:16}]]));
 const invalid=structuredClone(results);invalid.d[0].breathing=99;
 assert.throws(()=>group.acceptPredictions(invalid));for(const p of Object.values(group.predictions))assert.equal(p.length,1);
 group.acceptPredictions(results);group.advance(15);assert.equal(group.time,315);for(const j of Object.values(group.journeys))assert.equal(j.time,315);
});

/** Independent exposure/route histories on one simulation clock. No inference here. */
import {IndoorJourney,planRoute} from './indoor-journey.mjs';

export class IndoorPeopleJourneys{
 constructor(env,nav,start,profiles,settings){
  const g=nav.grid,positions=[],candidates=[];
  for(let i=0;i<nav.walkable.length;i++)if(nav.walkable[i]){
   const point=[g.x0+(i%g.cols+.5)*g.cell_m,g.z0+(Math.floor(i/g.cols)+.5)*g.cell_m];
   const distance=Math.hypot(point[0]-start[0],point[1]-start[1]);
   if(distance<=8)candidates.push({point,distance});
  }
  candidates.sort((a,b)=>a.distance-b.distance);
  this.journeys={};
  for(const profile of profiles){
   let position;
   for(const {point} of candidates){
    if(positions.some(p=>Math.hypot(p[0]-point[0],p[1]-point[1])<1.4))continue;
    try{planRoute(nav,start,point);position=point;break;}catch{}
   }
   if(!position)throw Error('No reachable starting position for '+profile.name);
   positions.push(position);
   const journey=new IndoorJourney(env,nav,position,settings),initial=profile.breathing.at(-1);
   journey.predictions=[{seconds:0,breathing:initial,uniform_comparison:initial}];journey.blendFrom=initial;
   this.journeys[profile.id]=journey;
  }
 }
 get waiting(){return Object.values(this.journeys).some(j=>j.waiting);}
 get time(){return Object.values(this.journeys)[0].time;}
 get predictions(){return Object.fromEntries(Object.entries(this.journeys).map(([id,j])=>[id,j.predictions]));}
 get features(){return Object.fromEntries(Object.entries(this.journeys).map(([id,j])=>[id,j.features.map(r=>r.slice())]));}
 previewFeatures(){
  const hypotheses=Object.fromEntries(Object.entries(this.journeys).map(([id,j])=>[id,j.previewFeatures()]));
  if(Object.values(hypotheses).some(h=>!h))return null;
  return Object.fromEntries(Object.entries(hypotheses).map(([id,h])=>[id,h.features]));
 }
 setRoom(settings){for(const j of Object.values(this.journeys))j.setRoom(settings);}
 advance(seconds){if(!this.waiting)for(const j of Object.values(this.journeys))j.advance(seconds);}
 acceptPredictions(predictions){
  // Validate all people before committing any of them.
  for(const [id,j] of Object.entries(this.journeys))j.validatePredictions(predictions[id]);
  for(const [id,j] of Object.entries(this.journeys))j.acceptPredictions(predictions[id]);
 }
}

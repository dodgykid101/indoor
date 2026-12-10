/** Route planning and exposure integration only. CVAE inference stays in Python. */
import {fieldAt} from './indoor-exposure-state.mjs';

export const ROOM_CONTROLS={
 temperature:{label:'Temperature shift',unit:'°C',min:-6,max:6,step:.5,initial:0,bounds:[18,38]},
 humidity:{label:'Humidity shift',unit:'percentage points',min:-20,max:20,step:1,initial:0,bounds:[20,80]},
 pm25:{label:'Pollution level',unit:'× original PM2.5',min:0,max:2,step:.1,initial:1,bounds:[0,110]},
};
export const DEFAULT_ROOM=Object.fromEntries(Object.entries(ROOM_CONTROLS).map(([k,v])=>[k,v.initial]));
export function adjustedFieldValue(key,value,settings){
 const [low,high]=ROOM_CONTROLS[key].bounds;
 return Math.max(low,Math.min(high,key==='pm25'?value*settings[key]:value+settings[key]));
}
function checkedSettings(settings){
 if(!settings||Object.keys(settings).length!==3||!Object.entries(ROOM_CONTROLS).every(([k,c])=>Number.isFinite(settings[k])&&settings[k]>=c.min&&settings[k]<=c.max))throw Error('Invalid room adjustments');
 return {...settings};
}

export function validateNavigation(env,nav){
 const g=env.grid;
 if(nav.format!=='canopy-indoor-navigation-v1'||nav.geometry_sha256!==env.geometry_sha256||
    ['x0','z0','cell_m','cols','rows'].some(k=>nav.grid[k]!==g[k])||
    nav.walkable.length!==g.cols*g.rows||!nav.walkable.every(x=>x===0||x===1)||!nav.walkable.includes(1))throw Error('Invalid indoor navigation grid');
}
export function planRoute(nav,from,to){
 if(![...from,...to].every(Number.isFinite))throw Error('Invalid destination');
 const g=nav.grid,world=i=>[g.x0+(i%g.cols+.5)*g.cell_m,g.z0+(Math.floor(i/g.cols)+.5)*g.cell_m];
 function nearest(p,maxDistance){
  let best=-1,distance=maxDistance;
  for(let i=0;i<nav.walkable.length;i++)if(nav.walkable[i]){const w=world(i),d=Math.hypot(w[0]-p[0],w[1]-p[1]);if(d<=distance){distance=d;best=i;}}
  return best;
 }
 const start=nearest(from,.5),end=nearest(to,.8);
 if(start<0||end<0)throw Error('Choose an open floor area, away from walls and furniture.');
 const parent=new Int32Array(nav.walkable.length).fill(-1),queue=new Int32Array(nav.walkable.length);
 let head=0,tail=1;queue[0]=start;parent[start]=start;
 while(head<tail&&parent[end]<0){const i=queue[head++],c=i%g.cols;
  for(const n of [i-g.cols,i+g.cols,c>0?i-1:-1,c<g.cols-1?i+1:-1])if(n>=0&&n<parent.length&&nav.walkable[n]&&parent[n]<0){parent[n]=i;queue[tail++]=n;}
 }
 if(parent[end]<0)throw Error('That floor area is not reachable.');
 const indices=[end];while(indices.at(-1)!==start)indices.push(parent[indices.at(-1)]);
 return {points:[from.slice(),...indices.reverse().map(world)],cells:indices,destination:world(end)};
}

export class IndoorJourney{
 constructor(env,nav,start,settings=DEFAULT_ROOM){
  validateNavigation(env,nav);this.env=env;this.nav=nav;this.time=0;this.position=start.slice();this.route=[];
  this.settings=checkedSettings(settings);this.adjustmentEvents=[];
  this.features=[];this.predictions=[{seconds:0,breathing:16,uniform_comparison:16}];this.totals=Array(6).fill(0);
  this.history=[this.snapshot()];this.nextHistory=1;this.blendFrom=16;this.blendAt=0;
 }
 get activity(){return this.route.length?'Walking':'Resting';}
 get waiting(){return this.features.length>=this.predictions.length;}
 moveTo(destination){const result=planRoute(this.nav,this.position,destination);this.route=result.points.slice(1);return result;}
 moveAlong(plan){
  const g=this.nav.grid;
  if(!plan||plan.points.length!==plan.cells.length+1||Math.hypot(...plan.points[0].map((x,k)=>x-this.position[k]))>1e-7)throw Error('Route preview is no longer current');
  for(let k=0;k<plan.cells.length;k++){
   const i=plan.cells[k],p=plan.points[k+1];
   if(!Number.isInteger(i)||this.nav.walkable[i]!==1||Math.abs(p[0]-(g.x0+(i%g.cols+.5)*g.cell_m))>1e-7||Math.abs(p[1]-(g.z0+(Math.floor(i/g.cols)+.5)*g.cell_m))>1e-7)throw Error('Invalid planned route');
   if(k){const previous=plan.cells[k-1],difference=Math.abs(i-previous);if(!(difference===g.cols||(difference===1&&Math.floor(i/g.cols)===Math.floor(previous/g.cols))))throw Error('Route crosses an obstacle');}
  }
  if(!plan.cells.length||Math.hypot(...plan.points[1].map((x,k)=>x-this.position[k]))>.5)throw Error('Invalid route start');
  this.route=plan.points.slice(1).map(p=>p.slice());return plan;
 }
 rest(){this.route=[];}
 setRoom(settings){
  const next=checkedSettings(settings),before=this.snapshot();this.settings=next;
  this.adjustmentEvents.push({seconds:this.time,settings:{...next}});
  if(this.time===0)this.history[0]=this.snapshot();
  else this.history.push({...before,adjustment:true},{...this.snapshot(),adjustment:true});
 }
 exposure(key,position){return adjustedFieldValue(key,fieldAt(this.env,key,...position),this.settings);}
 previewFeatures(){
  if(this.time>=1800||this.features.length>=6)return null;
  const target=(this.features.length+1)*300,remaining=target-this.time,walking=this.activity==='Walking';
  const values=[this.exposure('pm25',this.position),this.exposure('temperature',this.position),this.exposure('humidity',this.position),walking?.0865311:.0160488,walking?70.4:0,walking?.8:0];
  const hour=12+target/3600;
  const row=[...values.map((v,k)=>(this.totals[k]+v*remaining)/300),Math.sin(hour*Math.PI/12),Math.cos(hour*Math.PI/12)];
  return {features:[...this.features.map(r=>r.slice()),row],seconds:target,from:this.time,activity:this.activity};
 }
 snapshot(){return {seconds:this.time,position:this.position.slice(),activity:this.activity,
  environment:Object.fromEntries(['temperature','humidity','pm25'].map(k=>[k,this.exposure(k,this.position)]))};}
 advance(seconds,{integrateOnly=false}={}){
  if(!Number.isFinite(seconds)||seconds<0)throw Error('Invalid elapsed time');
  if((this.waiting&&!integrateOnly)||this.time>=1800)return;
  const boundary=(this.features.length+1)*300,end=Math.min(this.time+seconds,boundary,1800);
  while(this.time<end-1e-9){
   while(this.route.length&&Math.hypot(this.route[0][0]-this.position[0],this.route[0][1]-this.position[1])<1e-8)this.route.shift();
   const walking=this.route.length>0,target=this.route[0];
   const distance=walking?Math.hypot(target[0]-this.position[0],target[1]-this.position[1]):0;
   const dt=Math.min(end-this.time,this.nextHistory-this.time,walking?distance/.65:Infinity);
   const next=walking?this.position.map((v,k)=>v+(target[k]-v)*Math.min(1,.65*dt/distance)):this.position.slice();
   const mid=this.position.map((v,k)=>(v+next[k])/2);
   const values=[this.exposure('pm25',mid),this.exposure('temperature',mid),this.exposure('humidity',mid),walking?.0865311:.0160488,walking?70.4:0,walking?.8:0];
   values.forEach((v,k)=>this.totals[k]+=v*dt);this.position=next;this.time+=dt;
   if(walking&&distance-.65*dt<1e-8)this.route.shift();
   if(this.time>=this.nextHistory-1e-8){this.time=this.nextHistory;this.history.push(this.snapshot());this.nextHistory++;}
  }
  if(this.time>=boundary-1e-8){this.time=boundary;const hour=12+boundary/3600;this.features.push([...this.totals.map(v=>v/300),Math.sin(hour*Math.PI/12),Math.cos(hour*Math.PI/12)]);this.totals.fill(0);}
 }
 validatePredictions(predictions){
  if(!Array.isArray(predictions)||predictions.length!==this.features.length+1||!predictions.every((p,i)=>p.seconds===i*300&&[p.breathing,p.uniform_comparison].every(v=>Number.isFinite(v)&&v>0)))throw Error('Invalid model response');
  for(let i=0;i<this.predictions.length;i++)for(const k of ['breathing','uniform_comparison'])if(Math.abs(predictions[i][k]-this.predictions[i][k])>1e-5)throw Error('Model response changed past predictions');
 }
 acceptPredictions(predictions){
  this.validatePredictions(predictions);
  this.blendFrom=this.display().breathing;this.blendAt=this.time;this.predictions=predictions;
 }
 display(){
  const latest=this.predictions.at(-1),f=this.time>=1800?1:Math.min(1,Math.max(0,(this.time-this.blendAt)/30));
  return {breathing:this.blendFrom+(latest.breathing-this.blendFrom)*f,smoothed:f<1&&latest.seconds>0,latest};
 }
}

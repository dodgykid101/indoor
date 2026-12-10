/** Obstacle-aware route candidates and hypothetical exposure integration only. */
import {IndoorJourney,planRoute,adjustedFieldValue} from './indoor-journey.mjs';
import {fieldAt} from './indoor-exposure-state.mjs';

class MinHeap{
 constructor(){this.items=[];}
 push(item){const a=this.items;a.push(item);let k=a.length-1;while(k){const p=(k-1)>>1;if(a[p][0]<=item[0])break;a[k]=a[p];k=p;}a[k]=item;}
 pop(){const a=this.items,first=a[0],last=a.pop();if(a.length){let k=0;while(2*k+1<a.length){let c=2*k+1;if(c+1<a.length&&a[c+1][0]<a[c][0])c++;if(a[c][0]>=last[0])break;a[k]=a[c];k=c;}a[k]=last;}return first;}
}
function pollutionRoute(journey,shortest){
 const {nav,env,settings}=journey,g=nav.grid,start=shortest.cells[0],end=shortest.cells.at(-1);
 const point=i=>[g.x0+(i%g.cols+.5)*g.cell_m,g.z0+(Math.floor(i/g.cols)+.5)*g.cell_m];
 const distance=new Float64Array(nav.walkable.length).fill(Infinity),parent=new Int32Array(nav.walkable.length).fill(-1),heap=new MinHeap();
 distance[start]=0;parent[start]=start;heap.push([0,start]);
 while(heap.items.length){const [cost,i]=heap.pop();if(cost>distance[i])continue;if(i===end)break;const c=i%g.cols,a=point(i);
  for(const n of [i-g.cols,i+g.cols,c?i-1:-1,c<g.cols-1?i+1:-1])if(n>=0&&n<nav.walkable.length&&nav.walkable[n]){
   const b=point(n),pm=adjustedFieldValue('pm25',fieldAt(env,'pm25',(a[0]+b[0])/2,(a[1]+b[1])/2),settings);
   const next=cost+(pm+1e-6)*g.cell_m/.65;
   if(next<distance[n]){distance[n]=next;parent[n]=i;heap.push([next,n]);}
  }
 }
 if(parent[end]<0)throw Error('No reachable alternative');
 const cells=[end];while(cells.at(-1)!==start)cells.push(parent[cells.at(-1)]);cells.reverse();
 return {cells,points:[journey.position.slice(),...cells.map(point)],destination:point(end)};
}
export function routeDistance(plan){return plan.points.slice(1).reduce((sum,p,k)=>sum+Math.hypot(p[0]-plan.points[k][0],p[1]-plan.points[k][1]),0);}
function integrals(j){return j.totals.map((v,k)=>v+j.features.reduce((sum,r)=>sum+r[k]*300,0));}
function integrateTo(j,end){while(j.time<end-1e-8){const before=j.time;j.advance(end-j.time,{integrateOnly:true});if(j.time<=before)throw Error('Route exceeds simulation coverage');}}
export function simulateRoute(journey,plan,end){
 const j=new IndoorJourney(journey.env,journey.nav,journey.position,journey.settings);
 j.time=journey.time;j.nextHistory=Math.floor(j.time)+1;j.totals=journey.totals.slice();j.features=journey.features.map(r=>r.slice());if(plan)j.moveAlong(plan);
 const before=integrals(j),distance=plan?routeDistance(plan):0,duration=distance/.65,arrival=j.time+duration;
 if(arrival>end+1e-7||end>1800||end%300!==0)throw Error('Invalid forecast horizon');
 integrateTo(j,arrival);const travelled=integrals(j).map((v,k)=>v-before[k]);
 integrateTo(j,end);const total=integrals(j).map((v,k)=>v-before[k]);
 return {features:j.features,distance,duration,arrival,seconds:end,
  travel_pm_exposure:travelled[0]/60,mean_pm:duration>1e-8?travelled[0]/duration:j.exposure('pm25',journey.position),
  horizon_pm_exposure:total[0]/60,position:j.position.slice()};
}
export function compareStayAndMove(journey,destination){
 const plan=planRoute(journey.nav,journey.position,destination),arrival=journey.time+routeDistance(plan)/.65;
 if(arrival>1800+1e-7)throw Error('Too little simulation time remains. Choose a closer location or restart.');
 const seconds=Math.max((journey.features.length+1)*300,Math.ceil(arrival/300)*300);
 const stay=simulateRoute(journey,null,seconds),move=simulateRoute(journey,plan,seconds);
 // A resting reference uses normal illustrative conditions only in the future;
 // completed and partial exposure bins remain untouched.
 const env={...journey.env,fields:Object.fromEntries(Object.entries({pm25:6,temperature:24,humidity:45}).map(([k,v])=>[k,journey.env.fields[k].map(()=>v)]))};
 const reference=simulateRoute({...journey,env,settings:{temperature:0,humidity:0,pm25:1}},null,seconds);
 return {stay,move:{...move,plan},reference,seconds};
}
export function compareRouteScenarios(journey,destination){
 const shortest=planRoute(journey.nav,journey.position,destination);let lower=pollutionRoute(journey,shortest),note='';
 if(journey.time+routeDistance(shortest)/.65>1800+1e-7)throw Error('Too little simulation time remains to reach this destination. Choose a closer point or restart.');
 if(journey.time+routeDistance(lower)/.65>1800+1e-7){lower=shortest;note='The lower-pollution detour exceeds the remaining time; no alternative is offered.';}
 let end=Math.max((journey.features.length+1)*300,Math.ceil((journey.time+Math.max(routeDistance(shortest),routeDistance(lower))/.65)/300)*300);
 const a=simulateRoute(journey,shortest,end);let b=simulateRoute(journey,lower,end);
 // Report actual integrated exposure, never promise a reduction from search cost alone.
 if(b.travel_pm_exposure>a.travel_pm_exposure+1e-7){lower=shortest;b={...a,features:a.features.map(r=>r.slice())};note='No lower-exposure alternative was found; both options use the shortest route.';}
 const same=shortest.cells.length===lower.cells.length&&shortest.cells.every((c,i)=>c===lower.cells[i]);
 if(same&&!note)note='Both objectives choose the same walkway; no lower-exposure detour was found.';
 return {shortest:{plan:shortest,...a},lower:{plan:lower,...b},seconds:end,same,note};
}

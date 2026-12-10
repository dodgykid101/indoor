import {compareRouteScenarios} from './indoor-route-options.mjs';

export function installPersonalAnalysis({shell,getState,pause,request,showRoutes,clearRoutes,walk}){
 const $=id=>shell.querySelector('#'+id),panel=document.createElement('section');
 panel.id='id-analysis-panel';panel.className='id-analysis-panel';panel.hidden=true;
 panel.innerHTML=`<div class="id-analysis-head"><strong id="id-analysis-title"></strong><button id="id-analysis-close">Close</button></div>
 <p id="id-analysis-status" role="status"></p>
 <div id="id-response-results" hidden><label class="id-analysis-activity">Compare activity <select id="id-response-activity"><option>Resting</option><option>Walking</option></select></label>
 <div class="id-chart-head">Temperature &amp; humidity <small>Predicted breaths/min</small></div>
 <svg id="id-response-heatmap" viewBox="0 0 300 204" role="img" aria-label="Personal temperature and humidity response heatmap"></svg>
 <p id="id-response-optimum"></p><small>Outlined cells: within 0.10 breaths/min of the sampled minimum. Circle: current room conditions. Cross: sampled minimum.</small>
 <div class="id-chart-head">Pollution sensitivity <small>Predicted breaths/min</small></div>
 <svg id="id-pollution-curve" viewBox="0 0 300 132" role="img" aria-label="Predicted breathing response to PM2.5"></svg>
 <p id="id-response-sensitivity"></p><small id="id-response-held"></small>
 <p class="id-analysis-caveat">Exploratory model estimates, not measured comfort or health vulnerability. A small or negative response does not mean pollution is safe. The demo ranges are not validated comfort limits.</p></div>
 <div id="id-route-results" hidden><small>Blue solid: shortest · orange dashed: lower pollution</small><div class="id-route-cards">${['shortest','lower'].map((key,i)=>`<div class="id-route-option ${key}"><strong>${i?'Lower-pollution route':'Shortest route'}</strong><p id="id-route-metrics-${key}"></p><button id="id-walk-${key}">Walk this route</button></div>`).join('')}</div>
 <p id="id-route-note"></p><small id="id-route-horizon"></small><p class="id-analysis-caveat">Same destination, same forecast time. Arrive earlier → rest until that time. Fields are held fixed. Exposure is concentration × time, not inhaled dose or a health score. Route choice uses PM2.5 and distance, not unmeasured comfort preferences.</p></div>`;
 $('id-people-panel').after(panel);
 let serial=0,kind=null,routing=false,surface=null,routes=null,timer=null,activity=null,busy=false;
 const clock=t=>`${String(Math.floor(t/60)).padStart(2,'0')}:${String(Math.floor(t%60)).padStart(2,'0')}`;
 const eligible=()=>{const s=getState();return s.cohort&&s.time<1800&&!s.pending&&!s.journey.waiting;};
 function sync(){const disabled=!eligible();$('id-response').disabled=disabled;$('id-route-options').disabled=disabled;$('id-route-options').setAttribute('aria-pressed',String(routing));}
 function clear(){serial++;clearTimeout(timer);timer=null;kind=null;routing=false;surface=null;routes=null;busy=false;panel.hidden=true;$('id-response-results').hidden=true;$('id-route-results').hidden=true;clearRoutes();sync();}
 function change(reason){const refresh=kind==='response'&&['selection','room'].includes(reason);clear();if(refresh&&eligible())timer=setTimeout(showResponse,180);}
 function open(title){panel.hidden=false;$('id-analysis-title').textContent=title;panel.scrollIntoView({block:'start'});}
 function scan(s){return {history:s.journey.features.map(r=>r.slice()),partial:s.journey.totals.slice(),time:s.time,settings:{...s.settings},activity:s.journey.activity,person:s.person};}
 async function query(endpoint,payload,token,check){
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),50000);
  try{return await request(endpoint,payload,controller.signal,()=>token===serial,check);}finally{clearTimeout(timeout);}
 }
 function responseCheck(r,s){
  if(r.person!==s.person||r.from_seconds!==s.time||r.seconds!==(s.journey.features.length+1)*300||r.temperatures?.length!==21||r.humidities?.length!==13||r.pm25?.length!==23)throw Error('Invalid response surface');
  for(const key of ['Resting','Walking']){const a=r.activities?.[key];if(!a||a.heatmap.length!==273||a.pollution.length!==23||![...a.heatmap,...a.pollution,a.current].every(v=>Number.isFinite(v)&&v>0))throw Error('Invalid response values');}
 }
 async function showResponse(){
  if(!eligible())return;clear();kind='response';pause();const s=getState(),token=serial;busy=true;
  open(`${s.name} · personal response`);$('id-analysis-status').textContent='Comparing temperature, humidity and PM2.5…';
  try{const result=await query('/api/indoor/response',{scan:scan(s),environment:s.journey.snapshot().environment},token,r=>responseCheck(r,s));
   if(token!==serial||!result)return;surface=result;activity=activity||s.journey.activity;$('id-response-activity').value=activity;
   $('id-analysis-status').textContent=`Paused at ${clock(s.time)} · forecast at ${clock(result.seconds)}. Past exposure is preserved; new conditions fill the remaining ${Math.round(result.remaining_seconds)} seconds.`;
   $('id-response-results').hidden=false;drawResponse();
  }catch(error){if(token===serial)$('id-analysis-status').textContent='Response unavailable. Select Personal response to retry.';}
  finally{if(token===serial){busy=false;sync();}}
 }
 function colour(value,low,high){const f=Math.max(0,Math.min(1,(value-low)/Math.max(high-low,1e-8)));return `rgb(${Math.round(48+173*f)},${Math.round(119+25*f)},${Math.round(177-114*f)})`;}
 function drawResponse(){
  if(!surface)return;const a=surface.activities[activity],t=surface.temperatures,rh=surface.humidities,lo=Math.min(...a.heatmap),hi=Math.max(...a.heatmap),near=new Set(a.near_minimum);
  const left=35,top=18,width=252,height=130,cw=width/t.length,ch=height/rh.length;
  const x=v=>left+cw/2+(v-18)/20*(width-cw),y=v=>top+height-ch/2-(v-20)/60*(height-ch);
  let html=`<text x="${left}" y="10" font-size="9">Relative humidity (%)</text>`;
  a.heatmap.forEach((v,i)=>{const row=Math.floor(i/t.length),col=i%t.length;html+=`<rect data-response-cell x="${left+col*cw}" y="${top+(rh.length-1-row)*ch}" width="${cw}" height="${ch}" fill="${colour(v,lo,hi)}" stroke="${near.has(i)?'#28353d':'none'}" stroke-width=".55"><title>${t[col]}°C, ${rh[row]}% RH: ${v.toFixed(3)} breaths/min</title></rect>`;});
  html+=[20,40,60,80].map(v=>`<text x="30" y="${y(v)+3}" text-anchor="end" font-size="9">${v}</text>`).join('');
  html+=[18,23,28,33,38].map(v=>`<text x="${x(v)}" y="163" text-anchor="middle" font-size="9">${v}</text>`).join('');
  html+=`<text x="160" y="178" text-anchor="middle" font-size="9">Temperature (°C)</text><circle cx="${x(surface.environment.temperature)}" cy="${y(surface.environment.humidity)}" r="4" fill="white" stroke="#182833" stroke-width="1.5"/><text x="${x(a.minimum.temperature)}" y="${y(a.minimum.humidity)+4}" text-anchor="middle" font-size="15" fill="#111">×</text><rect x="36" y="190" width="9" height="9" fill="${colour(lo,lo,hi)}"/><text x="48" y="198" font-size="9">${lo.toFixed(2)} lower</text><rect x="180" y="190" width="9" height="9" fill="${colour(hi,lo,hi)}"/><text x="192" y="198" font-size="9">${hi.toFixed(2)} higher</text>`;
  $('id-response-heatmap').innerHTML=html;
  $('id-response-optimum').textContent=a.flat?'No distinct model-favoured region: the sampled range changes predicted breathing by less than 0.10 breaths/min.':a.boundary?`No clear optimum within the tested range: the lowest sampled prediction is at an edge (${a.minimum.temperature}°C, ${a.minimum.humidity}% RH).`:`Lowest sampled prediction: ${a.minimum.temperature}°C, ${a.minimum.humidity}% RH. This is not a measured comfort preference.`;
  const values=a.pollution,min=Math.min(...values)-.05,max=Math.max(...values)+.05,px=v=>35+v/110*252,py=v=>101-(v-min)/(max-min)*85;
  let curve=[min,(min+max)/2,max].map(v=>`<path d="M35 ${py(v)}H287" stroke="#dce0e2"/><text x="30" y="${py(v)+3}" text-anchor="end" font-size="9">${v.toFixed(2)}</text>`).join('');
  curve+=`<path d="${values.map((v,i)=>`${i?'L':'M'}${px(surface.pm25[i])},${py(v)}`).join(' ')}" fill="none" stroke="#356f94" stroke-width="2"/><circle cx="${px(surface.environment.pm25)}" cy="${py(a.current)}" r="3" fill="#b65c3b"/>`;
  curve+=[0,55,110].map(v=>`<text x="${px(v)}" y="114" text-anchor="middle" font-size="9">${v}</text>`).join('')+'<text x="160" y="129" text-anchor="middle" font-size="9">PM2.5 (µg/m³)</text>';
  $('id-pollution-curve').innerHTML=curve;const delta=a.sensitivity;
  $('id-response-sensitivity').textContent=`${delta.delta_breathing>=0?'+':''}${delta.delta_breathing.toFixed(3)} breaths/min for PM2.5 ${delta.from_pm25.toFixed(1)} → ${delta.to_pm25.toFixed(1)} µg/m³ over the remainder of this interval.`;
  $('id-response-held').textContent=`${activity}. Heatmap holds PM2.5 at ${surface.environment.pm25.toFixed(1)} µg/m³; pollution curve holds ${surface.environment.temperature.toFixed(1)}°C and ${surface.environment.humidity.toFixed(1)}% RH. Same past history and random draws throughout.`;
 }
 function armRoutes(){if(!eligible())return;const was=routing;clear();if(was)return;kind='routes';routing=true;pause();open(`${getState().name} · route options`);$('id-analysis-status').textContent='Click a destination on the floor, or choose a place from Go to. This previews routes before anyone moves.';sync();}
 async function compareRoutes(destination){
  if(!eligible())return;clear();kind='routes';routing=true;pause();const s=getState(),token=serial;busy=true;
  open(`${s.name} · route options`);$('id-analysis-status').textContent='Finding walkways and forecasting breathing…';sync();
  try{
   const candidates=compareRouteScenarios(s.journey,destination);showRoutes(candidates);
   const variants=Object.fromEntries(['shortest','lower'].map(k=>[k,candidates[k].features]));
   const result=await query('/api/indoor/routes',{person:s.person,variants},token,r=>{
    if(r.person!==s.person||!['shortest','lower'].every(k=>r.variants?.[k]?.length===variants[k].length+1&&r.variants[k].every((p,i)=>p.seconds===i*300&&Number.isFinite(p.breathing)&&p.breathing>0)))throw Error('Invalid route forecast');
   });
   if(token!==serial||!result)return;routes={...candidates,forecasts:result.variants,person:s.person,from:s.time};
   $('id-analysis-status').textContent=`Paused at ${clock(s.time)}. Both routes reach the same destination. Choose a route to start ${s.name}.`;
   for(const key of ['shortest','lower']){const r=routes[key],b=result.variants[key].at(-1).breathing;
    $('id-route-metrics-'+key).textContent=`${r.distance.toFixed(1)} m · ${(r.duration/60).toFixed(2)} min walking\nMean PM2.5: ${r.mean_pm.toFixed(1)} µg/m³\nWalk exposure: ${r.travel_pm_exposure.toFixed(1)} µg·min/m³\nBreathing at ${clock(routes.seconds)}: ${b.toFixed(2)} /min`;
   }
   const reduction=routes.shortest.travel_pm_exposure-routes.lower.travel_pm_exposure;
   $('id-route-note').textContent=routes.note||`Lower-pollution route reduces integrated exposure during the walk by ${reduction.toFixed(1)} µg·min/m³. It may take longer.`;
   $('id-route-horizon').textContent=`Forecast horizon: ${clock(routes.seconds)}. Exposure including any rest until then: shortest ${routes.shortest.horizon_pm_exposure.toFixed(1)}, lower-pollution ${routes.lower.horizon_pm_exposure.toFixed(1)} µg·min/m³.`;
   $('id-route-results').hidden=false;
  }catch(error){if(token===serial){clearRoutes();routes=null;$('id-analysis-status').textContent=error.message.includes('simulation time')?error.message:'Route comparison unavailable. Choose a reachable floor point to retry.';}}
  finally{if(token===serial){busy=false;sync();}}
 }
 $('id-response').onclick=showResponse;$('id-route-options').onclick=armRoutes;$('id-analysis-close').onclick=clear;
 $('id-response-activity').onchange=e=>{activity=e.target.value;drawResponse();};
 for(const key of ['shortest','lower'])$('id-walk-'+key).onclick=()=>{if(routes){const plan=routes[key].plan;walk(plan);}};
 sync();
 return {clear,change,sync,showResponse,compareRoutes,get routing(){return routing;},get surface(){return surface;},get routes(){return routes;},get busy(){return busy;}};
}

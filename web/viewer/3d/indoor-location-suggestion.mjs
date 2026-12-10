import {compareStayAndMove} from './indoor-route-options.mjs';

export function installLocationSuggestion({shell,getState,pause,request,showMap,clearMap,showRoute,clearRoute,walk}){
 const $=id=>shell.querySelector('#'+id),panel=document.createElement('section');
 panel.id='id-suggestion-panel';panel.className='id-analysis-panel';panel.hidden=true;
 panel.innerHTML=`<div class="id-analysis-head"><strong id="id-suggestion-title">Suggested location</strong><button id="id-suggestion-close">Close</button></div>
 <p id="id-suggestion-status" role="status"></p>
 <label class="id-analysis-activity">Activity for map <select id="id-suggestion-activity"><option>Resting</option><option>Walking</option></select></label>
 <label class="id-analysis-activity">Illustrative band ± <span><input id="id-suggestion-width" type="number" min="0.5" max="8" step="0.5" value="2" aria-label="Illustrative reference half-width"> /min</span></label>
 <label class="id-support-filter"><input id="id-suggestion-support" type="checkbox" checked> Limit to more-sampled T/RH cells</label>
 <small>Filter: ≥20 past bins from ≥3 people near an audited T/RH grid point. This is a descriptive filter, not proof of model validity.</small>
 <button id="id-suggestion-refresh">Update suggestion</button>
 <div id="id-suggestion-results" hidden>
 <p id="id-suggestion-verdict"></p><small id="id-suggestion-reference"></small>
 <div class="id-probability-legend"><span>Probability outside illustrative band</span><div></div><small>0% · blue <span>100% · orange</span></small></div>
 <small>Muted / hatched cells: sparse samples or outside the saved support audit. Purple marker: best eligible candidate. Map excludes travel.</small>
 <div class="id-chart-head" id="id-suggestion-chart-title">Current vs candidate <small>Conditional density</small></div>
 <svg id="id-suggestion-density" viewBox="0 0 300 162" role="img" aria-label="Conditional breathing distributions with illustrative reference band"></svg>
 <small id="id-suggestion-density-key">Blue: current · purple: candidate · shaded: illustrative reference band</small>
 <div id="id-suggestion-stats" class="id-suggestion-stats"></div>
 <p id="id-suggestion-coverage"></p><button id="id-suggestion-preview">Preview walk and rest</button>
 </div>
 <div id="id-suggestion-route" hidden><div class="id-chart-head">Stay vs walk and rest</div><p id="id-suggestion-route-verdict"></p><small id="id-suggestion-route-reference"></small><svg id="id-suggestion-route-density" viewBox="0 0 300 162" role="img" aria-label="Conditional breathing distributions after staying or walking and resting"></svg><small>Blue: stay · purple: walk and rest · shaded: route-horizon reference band</small><div id="id-suggestion-route-stats" class="id-suggestion-stats"></div><small id="id-suggestion-route-note"></small><button id="id-suggestion-walk">Walk this route</button><button id="id-suggestion-back">Back to location map</button></div>
 <p class="id-analysis-caveat">Illustrative model reference, not a measured personal normal range or a medical threshold. Uncalibrated probabilities; lower is not necessarily healthier. Final-step decoder noise is included; earlier observation noise and all sources of uncertainty are not propagated. Room-air transfer is unvalidated.</p>`;
 $('id-people-panel').after(panel);
 let serial=0,timer=null,result=null,route=null,busy=false,active=false;
 const clock=t=>`${String(Math.floor(t/60)).padStart(2,'0')}:${String(Math.floor(t%60)).padStart(2,'0')}`;
 const eligible=()=>{const s=getState();return s.cohort&&s.time<1800&&!s.pending&&!s.journey.waiting;};
 function sync(){$('id-suggest').disabled=!eligible();$('id-suggestion-refresh').disabled=!eligible();}
 function clear(){serial++;clearTimeout(timer);timer=null;result=null;route=null;busy=false;active=false;panel.hidden=true;$('id-suggestion-results').hidden=true;$('id-suggestion-route').hidden=true;clearMap();clearRoute();sync();}
 function change(reason){const refresh=active&&['selection','room'].includes(reason);clear();if(refresh&&eligible())timer=setTimeout(()=>run(false),400);}
 function validDistribution(d){return d&&[d.mean,d.sd,d.outside,...(d.interval90||[])].every(Number.isFinite)&&d.sd>0&&d.outside>=0&&d.outside<=1&&d.interval90.length===2&&d.interval90[0]<=d.interval90[1];}
 async function query(endpoint,payload,token,check){const c=new AbortController(),timeout=setTimeout(()=>c.abort(),50000);try{return await request(endpoint,payload,c.signal,()=>serial===token,check);}finally{clearTimeout(timeout);}}
 function plot(data,band,first,second,target='id-suggestion-density'){
  const x=data.x,left=34,right=289,top=18,bottom=123,low=x[0],high=x.at(-1),peak=Math.max(...data[first],...(data[second]||[]))*1.1;
  const px=v=>left+(v-low)/(high-low)*(right-left),py=v=>bottom-v/peak*(bottom-top);
  let html=`<rect x="${px(band[0])}" y="${top}" width="${px(band[1])-px(band[0])}" height="${bottom-top}" fill="#e8eded"/><text x="${left}" y="10" font-size="9">Density (per breath/min)</text>`;
  for(const v of [0,peak/2,peak])html+=`<path d="M${left} ${py(v)}H${right}" stroke="#dce0e2"/><text x="30" y="${py(v)+3}" text-anchor="end" font-size="9">${v.toFixed(2)}</text>`;
  for(const [key,color] of [[first,'#356f94'],[second,'#7655a2']])if(data[key])html+=`<path data-density="${key}" d="${data[key].map((v,i)=>`${i?'L':'M'}${px(x[i])},${py(v)}`).join(' ')}" fill="none" stroke="${color}" stroke-width="2"/>`;
  for(const v of [low,(low+high)/2,high])html+=`<text x="${px(v)}" y="139" text-anchor="middle" font-size="9">${v.toFixed(1)}</text>`;
  html+='<text x="160" y="156" font-size="9" text-anchor="middle">Breathing rate (breaths/min)</text>';$(target).innerHTML=html;
 }
 function stats(title,d,extra=''){return `<div><strong>${title}</strong><p>Mean: ${d.mean.toFixed(2)} /min<br>Central 90% model range: ${d.interval90.map(v=>v.toFixed(2)).join('–')} /min<br>Outside band: ${(d.outside*100).toFixed(2)}%${extra}</p></div>`;}
 function supportText(d){const a=d.support;return a.bins===null?a.label:`${a.label}: ${a.bins} bins / ${a.people} people near ${a.temperature}°C, ${a.humidity}% RH.`;}
 function draw(){
  if(!result)return;const r=result,c=r.candidate;
  $('id-suggestion-results').hidden=false;$('id-suggestion-route').hidden=true;
  $('id-suggestion-verdict').textContent=!c?'No eligible suggestion. Try another activity or inspect all cells by clearing the support filter.':r.clear_advantage?`Model-suggested candidate: ${(r.improvement*100).toFixed(2)} percentage points lower probability outside the illustrative band.`:`No clear model advantage. Best eligible candidate changes the probability by ${(-r.improvement*100).toFixed(2)} percentage points.`;
  $('id-suggestion-reference').textContent=`Reference band: ${r.band.map(v=>v.toFixed(2)).join('–')} breaths/min. Centre: same person's forecast at 24°C / 45% RH / PM2.5 6 µg/m³, with the same history and ${r.activity.toLowerCase()} activity. Width is illustrative. “Clear” requires ≥1 percentage point improvement; this is a display rule, not statistical significance.`;
  const local=d=>`<br>${d.environment.temperature.toFixed(1)}°C · ${d.environment.humidity.toFixed(1)}% RH · PM2.5 ${d.environment.pm25.toFixed(1)} µg/m³`;
  $('id-suggestion-stats').innerHTML=stats('Current location',r.current,local(r.current))+(c?stats('Best eligible candidate',c,local(c)):'');
  $('id-suggestion-coverage').textContent=`${r.eligible.toLocaleString()} eligible / ${r.evaluated.toLocaleString()} reachable grid cells. Current: ${supportText(r.current)}${c?' Candidate: '+supportText(c):''} Counts use nearby audited T/RH points only, not full history or pollution coverage.`;
  $('id-suggestion-preview').disabled=!c;$('id-suggestion-chart-title').innerHTML='Current vs candidate <small>Conditional density</small>';
  $('id-suggestion-density-key').textContent='Blue: current · purple: candidate · shaded: illustrative reference band';plot(r.density,r.band,'current','candidate');showMap(r);
 }
 async function run(resetActivity=true){
  if(!eligible())return;const width=Number($('id-suggestion-width').value);
  if(!Number.isFinite(width)||width<.5||width>8){$('id-suggestion-width').reportValidity();return;}
  const activity=resetActivity?getState().journey.activity:$('id-suggestion-activity').value,supported=$('id-suggestion-support').checked;
  clear();active=true;pause();const s=getState(),token=serial;busy=true;
  panel.hidden=false;$('id-suggestion-activity').value=activity;$('id-suggestion-title').textContent=`${s.name} · suggested location`;
  $('id-suggestion-status').textContent='Comparing conditional breathing distributions across reachable floor cells…';panel.scrollIntoView({block:'start'});
  const scan={history:s.journey.features.map(r=>r.slice()),partial:s.journey.totals.slice(),time:s.time,settings:{...s.settings},person:s.person,activity};
  try{
   const r=await query('/api/indoor/suggest',{scan,position:s.journey.position.slice(),half_width:width,supported_only:supported},token,r=>{
    if(r.person!==s.person||r.from_seconds!==s.time||r.seconds!==(scan.history.length+1)*300||r.activity!==activity||!validDistribution(r.current)||r.candidate&&!validDistribution(r.candidate)||r.cells.length!==r.probabilities.length||r.cells.length!==r.support_levels.length||!r.probabilities.every(v=>Number.isFinite(v)&&v>=0&&v<=1)||!r.cells.every(i=>s.journey.nav.walkable[i]===1))throw Error('Invalid location distribution');
   });
   if(token!==serial||!r)return;result=r;$('id-suggestion-status').textContent=`Paused at ${clock(s.time)} · ${activity} forecast at ${clock(r.seconds)}. Current conditions or each candidate fill the remaining ${Math.round(r.remaining_seconds)} seconds; past exposure is preserved.`;draw();
  }catch(e){if(token===serial)$('id-suggestion-status').textContent='Suggestion unavailable. Select Update suggestion to retry.';}
  finally{if(token===serial){busy=false;sync();}}
 }
 async function preview(){
  if(!result?.candidate||!eligible())return;const s=getState(),token=++serial;busy=true;route=null;clearRoute();$('id-suggestion-route').hidden=true;
  $('id-suggestion-status').textContent='Comparing staying here with walking to the candidate and resting…';
  try{
   const plans=compareStayAndMove(s.journey,result.candidate.position);showRoute(plans.move.plan);
   const variants=Object.fromEntries(['stay','move','reference'].map(k=>[k,plans[k].features]));
   const r=await query('/api/indoor/location-route',{person:s.person,variants,half_width:result.half_width},token,r=>{if(r.person!==s.person||r.seconds!==plans.seconds||!validDistribution(r.variants?.stay)||!validDistribution(r.variants?.move))throw Error('Invalid route distribution');});
   if(token!==serial||!r)return;route={...plans,result:r,person:s.person};
   const gain=r.variants.stay.outside-r.variants.move.outside;
   $('id-suggestion-route-verdict').textContent=gain>=.01?`Walking reduces the model probability outside the reference band by ${(gain*100).toFixed(2)} percentage points.`:`No clear model advantage from moving: ${(-gain*100).toFixed(2)} percentage point change versus staying.`;
   $('id-suggestion-route-stats').innerHTML=['stay','move'].map(k=>stats(k==='stay'?'Stay here and rest':'Walk to candidate, then rest',r.variants[k],`<br>${plans[k].distance.toFixed(1)} m · ${(plans[k].duration/60).toFixed(2)} min walking<br>Total PM exposure: ${plans[k].horizon_pm_exposure.toFixed(1)} µg·min/m³`)).join('');
   $('id-suggestion-route-note').textContent=`Both end at ${clock(r.seconds)}. Actual walking exposure and activity are included. Reference band ${r.band.map(v=>v.toFixed(2)).join('–')} /min is recalculated for resting in the reference room at this horizon. Exposure is concentration × time, not inhaled dose. Choosing the route resumes everyone's existing movement.`;
   $('id-suggestion-route').hidden=false;
   $('id-suggestion-route-reference').textContent=`Reference band at ${clock(r.seconds)}: ${r.band.map(v=>v.toFixed(2)).join('–')} breaths/min. Same past, then resting in the reference room.`;
   plot(r.density,r.band,'stay','move','id-suggestion-route-density');
   $('id-suggestion-status').textContent=`Route preview · ${s.name} · forecast at ${clock(r.seconds)}. Nothing has moved.`;
   $('id-suggestion-route').scrollIntoView({block:'nearest'});
  }catch(e){if(token===serial){clearRoute();$('id-suggestion-status').textContent=e.message.includes('simulation time')?e.message:'Route preview unavailable. Select Preview walk and rest to retry.';}}
  finally{if(token===serial){busy=false;sync();}}
 }
 $('id-suggest').onclick=()=>run(true);$('id-suggestion-refresh').onclick=()=>run(false);$('id-suggestion-activity').onchange=()=>run(false);$('id-suggestion-support').onchange=()=>run(false);
 $('id-suggestion-close').onclick=clear;$('id-suggestion-preview').onclick=preview;
 $('id-suggestion-back').onclick=()=>{serial++;route=null;busy=false;clearRoute();draw();};
 $('id-suggestion-walk').onclick=()=>{if(route)walk(route.move.plan);};sync();
 return {clear,change,sync,run,preview,get result(){return result;},get route(){return route;},get busy(){return busy;},get active(){return active;}};
}

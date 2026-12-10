export function installThermalRecommendations({shell,getState,pause,request,selectPerson}){
 const $=id=>shell.querySelector('#'+id),panel=document.createElement('section');
 panel.id='id-thermal-panel';panel.className='id-analysis-panel';
 panel.innerHTML=`<div class="id-analysis-head"><strong>Temperature & humidity</strong><span>Model suggestions</span></div>
 <p>Find individual settings and a shared compromise for all six people.</p>
 <label class="id-analysis-activity">Compare everyone <select id="id-thermal-activity"><option value="Resting">Sitting / resting</option><option>Walking</option></select></label>
 <label class="id-support-filter"><input id="id-thermal-support" type="checkbox" checked> More-sampled T/RH cells only</label>
 <button id="id-thermal-calculate">Find settings</button>
 <p id="id-thermal-status" role="status">Pause and compare the next model forecast.</p>
 <div id="id-thermal-results" hidden>
  <div class="id-thermal-group"><span>Shared group setting</span><strong id="id-thermal-group-value"></strong><small id="id-thermal-group-cost"></small></div>
  <table class="id-thermal-table"><caption>Individual best settings</caption><thead><tr><th>Person</th><th>°C</th><th>RH</th><th>Trade-off*</th></tr></thead><tbody id="id-thermal-rows"></tbody></table>
  <small>*Extra probability outside their reference band at the shared setting, in percentage points (pp). Click a person for details.</small>
  <p id="id-thermal-person"></p><p id="id-thermal-limits"></p>
 </div>
 <details><summary>How the settings are chosen</summary><p>Individual: lowest model probability outside that person's illustrative breathing reference band. Group: smallest worst trade-off relative to each person's own best; everyone has equal standing. Average trade-off breaks ties.</p>
 <p>Reference: the same history and activity at 24°C, 45% RH and PM2.5 6 µg/m³, with a ±2 breaths/min band. It stays fixed during each sweep. Candidate pollution is held at the average of the six current locations. All six use the activity selected above for the remaining forecast period.</p>
 <p>Search: 18–38°C in 1°C steps, 20–80% RH in 5-point steps. The default filter requires ≥20 past bins from ≥3 people near an audited T/RH point; it does not validate the full input combination. Ties favour settings nearest 24°C / 45% RH in grid steps.</p>
 <p>Illustrative, uncalibrated predictions, not measured comfort or medical thresholds. Final-step decoder noise is included; earlier observation noise is not propagated. Settings are hypothetical absolute room values and do not change the sliders.</p></details>`;
 $('id-people-panel').after(panel);
 let serial=0,timer=null,result=null,busy=false,active=false;
 const eligible=()=>{const s=getState();return s.cohort&&s.time<1800&&!s.pending&&Object.values(s.journeys).every(j=>!j.waiting);};
 const clock=t=>`${Math.floor(t/60)}:${String(Math.floor(t%60)).padStart(2,'0')}`;
 const percent=x=>(100*x).toFixed(2)+'%';
 const penalty=x=>x>0&&x<.0001?'<0.01':(100*x).toFixed(2);
 function sync(){panel.hidden=!getState().cohort;$('id-thermal-calculate').disabled=!eligible()||busy;}
 function clear(){serial++;clearTimeout(timer);result=null;busy=false;active=false;$('id-thermal-results').hidden=true;$('id-thermal-calculate').textContent='Find settings';$('id-thermal-status').textContent='Find settings for the current histories. The simulation will pause.';sync();}
 function drawSelection(){
  if(!result?.group)return;const id=getState().person,p=result.people.find(p=>p.person===id),a=p.individual,b=p.shared;
  for(const row of $('id-thermal-rows').children){const selected=row.dataset.thermalPerson===id;row.classList.toggle('selected',selected);row.querySelector('button').setAttribute('aria-pressed',String(selected));}
  $('id-thermal-person').textContent=`Person ${id.toUpperCase()}: own setting ${a.temperature}°C / ${a.humidity}% RH → predicted ${a.mean.toFixed(2)} breaths/min; outside band ${percent(a.outside)}. Shared setting → ${b.mean.toFixed(2)} breaths/min; outside band ${percent(b.outside)}. Reference band ${p.band.map(v=>v.toFixed(2)).join('–')} breaths/min. ${p.near_best_count} eligible settings are within 1 pp of their best.${p.flat?' Response is nearly flat: no distinct preference.':''}${a.boundary?' Individual best lies on the search boundary.':''}`;
 }
 function draw(){
  const r=result,g=r.group;$('id-thermal-results').hidden=!g;
  if(!g){$('id-thermal-status').textContent='No eligible settings for this activity. Clear the support filter to inspect the full exploratory grid.';return;}
  $('id-thermal-group-value').textContent=`${g.temperature}°C · ${g.humidity}% RH`;
  $('id-thermal-group-cost').textContent=`Largest trade-off: +${penalty(g.worst_penalty)} pp · average: +${penalty(g.mean_penalty)} pp`;
  $('id-thermal-rows').innerHTML=r.people.map(p=>`<tr data-thermal-person="${p.person}"><th><button aria-label="Select Person ${p.person.toUpperCase()}">${p.person.toUpperCase()}</button></th><td>${p.individual.temperature}</td><td>${p.individual.humidity}%</td><td>+${penalty(p.penalty)} pp</td></tr>`).join('');
  for(const row of $('id-thermal-rows').children)row.querySelector('button').onclick=()=>selectPerson(row.dataset.thermalPerson);
  $('id-thermal-status').textContent=`Paused at ${clock(r.from_seconds)} · ${r.activity} forecast at ${clock(r.seconds)}. Common PM2.5: ${r.pm25.toFixed(1)} µg/m³ (average of six current locations). Past exposure preserved.`;
  $('id-thermal-limits').textContent=`${r.eligible} / ${r.evaluated} settings eligible. ${g.boundary?'Shared setting lies on the search boundary. ':''}${!r.supported_only?'Full exploratory grid includes sparse and unaudited conditions. ':''}Best on this grid, not a proven comfort optimum. Similar histories may produce the same setting.`;
  drawSelection();
 }
 async function run(){
  if(!eligible())return;const activity=$('id-thermal-activity').value,supported=$('id-thermal-support').checked;
  clear();pause();active=true;busy=true;sync();const s=getState(),token=serial;
  const scans=s.profiles.map(p=>{const j=s.journeys[p.id];return {person:p.id,history:j.features.map(r=>r.slice()),partial:j.totals.slice(),time:s.time,settings:{...s.settings},activity};});
  const pm25=s.profiles.reduce((sum,p)=>sum+s.journeys[p.id].snapshot().environment.pm25,0)/s.profiles.length;
  $('id-thermal-status').textContent='Comparing all six people and finding a shared compromise…';
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),50000);
  try{
   const r=await request('/api/indoor/thermal',{scans,pm25,half_width:2,supported_only:supported},controller.signal,()=>serial===token,r=>{
    const point=p=>p&&Number.isFinite(p.temperature)&&p.temperature>=18&&p.temperature<=38&&Number.isFinite(p.humidity)&&p.humidity>=20&&p.humidity<=80;
    if(r.from_seconds!==s.time||r.activity!==activity||r.pm25!==pm25||r.people?.length!==6||r.people.some((p,i)=>p.person!==s.profiles[i].id)||r.group&&(!point(r.group)||r.people.some(p=>!point(p.individual)||!point(p.shared)||!Number.isFinite(p.penalty)||p.penalty<0)))throw Error('Invalid thermal comparison');
   });
   if(token!==serial||!r)return;result=r;draw();$('id-thermal-calculate').textContent='Update settings';
  }catch(e){if(token===serial)$('id-thermal-status').textContent='Settings unavailable. Select Find settings to retry.';}
  finally{clearTimeout(timeout);if(token===serial){busy=false;sync();}}
 }
 function change(reason){if(reason==='selection'){drawSelection();return;}const refresh=active&&reason==='room';clear();if(refresh&&eligible())timer=setTimeout(run,450);}
 $('id-thermal-calculate').onclick=run;$('id-thermal-activity').onchange=()=>{if(active)run();};$('id-thermal-support').onchange=()=>{if(active)run();};sync();
 return {run,clear,change,sync,get result(){return result;},get busy(){return busy;}};
}

import * as THREE from 'three';
import {IndoorJourney,ROOM_CONTROLS,DEFAULT_ROOM,adjustedFieldValue} from './indoor-journey.mjs';
import {IndoorPeopleJourneys} from './indoor-people-journeys.mjs';
import {installPersonalAnalysis} from './indoor-personal-analysis.mjs';
import {installLocationSuggestion} from './indoor-location-suggestion.mjs';
import {installThermalRecommendations} from './indoor-thermal.mjs';
import {FIELD_INFO,fieldAt,sampleRecording,validateRecording,advanceClock} from './indoor-exposure-state.mjs';

// Presentation-only stories. These labels never enter inference requests.
const ILLUSTRATIVE_BACKGROUNDS={
 a:{label:'Younger adult',title:'Younger adult, resting quietly',
    description:'A fictional adult with a low, steady resting breathing history of about 13 breaths/min. This is compatible with an adult resting rate; it does not establish athletic fitness.',
    note:'Age and fitness are not inferred from this history.',source:'Adult resting ranges · MedlinePlus',url:'https://medlineplus.gov/ency/article/002341.htm'},
 b:{label:'Older adult',title:'Older adult with settled breathing',
    description:'A fictional older adult whose breathing has stayed near 16 breaths/min. Studies of older adults report overlapping resting rates, so older age does not automatically imply rapid breathing.',
    note:'The age is assigned for illustration, not identified by the model.',source:'Older-adult respiratory rates · Takayama et al.',url:'https://pubmed.ncbi.nlm.nih.gov/31633291/'},
 c:{label:'Higher body mass',title:'Adult with higher body mass, settling after exertion',
    description:'A fictional adult whose breathing falls from 23 to 16 breaths/min. The story suggests recovery from an earlier effort; higher body mass is an assumed background, not something demonstrated by the curve.',
    note:'Story only: past activity inputs still specify resting. The model does not simulate prior exercise or body-mass effects, and this recovery duration is invented.',source:'Body mass and breathing · KORA study',url:'https://pubmed.ncbi.nlm.nih.gov/40067853/'},
 d:{label:'School-age child',title:'School-age child with faster breathing',
    description:'A fictional child with a breathing history around 21–24 breaths/min. Children generally breathe faster than adults, with rates decreasing as they grow. The fluctuations here are invented.',
    note:'This label does not make the model a validated predictor for children.',source:'Child respiratory-rate ranges · Fleming et al.',url:'https://pubmed.ncbi.nlm.nih.gov/21411136/'},
 e:{label:'Busy office worker',title:'Working adult with gradually rising breathing',
    description:'A fictional office worker whose invented breathing history rises gradually from 14 to 19 breaths/min. This profile lets you compare an upward trend with the steady and recovering histories.',
    note:'The busy-day background is a story, not an explanation established by the rate. Stress and occupation are not model inputs; past activity remains resting.',source:'Background reading · adult vital signs',url:'https://medlineplus.gov/ency/article/002341.htm'},
 f:{label:'Adult on a quiet break',title:'Adult on a quiet break with fluctuating breathing',
    description:'A fictional adult taking a quiet break, with an invented history that fluctuates between about 14 and 18 breaths/min and ends at 14.5. This provides a moderate, changing pattern rather than a steady rate or a continuous trend.',
    note:'The fluctuations do not identify a condition or fitness level. The background is illustrative and does not alter the model.',source:'Background reading · adult vital signs',url:'https://medlineplus.gov/ency/article/002341.htm'},
};

export async function installIndoorExposure(viewer,{interior,invalidate,recordingBase}){
 const fetchJSON=async name=>{const r=await fetch(new URL(name,recordingBase),{cache:'no-store'});if(!r.ok)throw Error(`Indoor demo ${name}: HTTP ${r.status}`);return r.json();};
 const [env,rec,nav]=await Promise.all([fetchJSON('environment.json'),fetchJSON('recording.json'),fetchJSON('navigation.json')]);
 validateRecording(env,rec);
 const profileResponse=await fetch('/api/indoor/profiles',{cache:'no-store'});
 if(!profileResponse.ok)throw Error('Restart the local indoor server to load people comparison.');
 const {profiles}=await profileResponse.json();
 if(!Array.isArray(profiles)||profiles.length!==Object.keys(ILLUSTRATIVE_BACKGROUNDS).length||new Set(profiles.map(p=>p.id)).size!==profiles.length||!profiles.every(p=>Object.hasOwn(ILLUSTRATIVE_BACKGROUNDS,p.id)&&/^#[0-9a-f]{6}$/i.test(p.color)&&p.breathing.length===12&&p.breathing.every(Number.isFinite)))throw Error('Invalid synthetic histories');
 let selectedPerson=profiles[0].id,peoplePredictions={},previewPeople=null;
 const {scene,camera,controls,renderer}=viewer,baseY=env.floor_m+interior.group.position.y;
 const root=new THREE.Group();root.name='Indoor exposure demonstration';scene.add(root);
 scene.background=new THREE.Color('#f3f4f5');scene.fog=null;
 for(const child of scene.children)if(child!==root&&child!==interior.group&&!child.isLight)child.visible=false;
 interior.setVisible(true);interior.building.visible=false;
 interior.group.getObjectByName('Retained v10 continuous ceiling')?.removeFromParent();
 // Authored cutaway: clip only office partitions above 1.7m, preserving furniture.
 const plane=new THREE.Plane(new THREE.Vector3(0,-1,0),baseY+1.7);
 interior.office.traverse(o=>{if(o.name==='facade')o.visible=false;if(o.isMesh&&o.name.startsWith('upper')){
   o.material=Array.isArray(o.material)?o.material.map(m=>m.clone()):o.material.clone();
   for(const m of Array.isArray(o.material)?o.material:[o.material]){m.clippingPlanes=[plane];m.clipShadows=true;m.needsUpdate=true;}
 }});
 const bounds=new THREE.Box3().setFromObject(interior.office),center=bounds.getCenter(new THREE.Vector3());center.y=baseY;
 camera.near=.1;camera.far=3000;controls.enabled=true;controls.maxPolarAngle=Math.PI/2-.1;controls.minDistance=5;controls.maxDistance=130;
 let field='temperature',time=0,playing=false,speed=30,following=false,last=null,lastUI=-1;
 let mode='cohort',journey=new IndoorJourney(env,nav,rec.trajectory[0].position),pending=false,modelError='',epoch=0,requestController=null,lastHistory=-1;
 const isLive=()=>mode!=='replay',isCohort=()=>mode==='cohort';
 let roomSettings={...DEFAULT_ROOM};
 let peopleJourneys=new IndoorPeopleJourneys(env,nav,rec.trajectory[0].position,profiles,roomSettings);
 journey=peopleJourneys.journeys[selectedPerson];peoplePredictions=peopleJourneys.predictions;
 let preview=null,previewBusy=false,previewError='',previewSerial=0,previewGeneration=0,previewRunning=false,previewTimer=null,inferenceTail=Promise.resolve();
 let extrema=null,extremaActive=false,extremaBusy=false,extremaSerial=0,extremaTimer=null;
 let analysis=null,suggestion=null,thermal=null;
 const fieldRange=key=>isLive()?ROOM_CONTROLS[key].bounds:FIELD_INFO[key].range;
 const floorGroup=new THREE.Group();root.add(floorGroup);
 const g=env.grid,bytes=new Uint8Array(g.cols*g.rows*4),texture=new THREE.DataTexture(bytes,g.cols,g.rows);
 texture.colorSpace=THREE.SRGBColorSpace;texture.magFilter=THREE.LinearFilter;texture.minFilter=THREE.LinearFilter;
 const floor=new THREE.Mesh(new THREE.PlaneGeometry(g.cols*g.cell_m,g.rows*g.cell_m),new THREE.MeshBasicMaterial({map:texture,transparent:true,opacity:.62,depthWrite:false,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-2}));
 floor.rotation.x=Math.PI/2;floor.position.set(g.x0+g.cols*g.cell_m/2,baseY+.095,g.z0+g.rows*g.cell_m/2);floor.renderOrder=3;floorGroup.add(floor);
 const pathPoints=[];for(const path of env.route_paths)for(const p of path)pathPoints.push(new THREE.Vector3(p[0],baseY+.13,p[1]));
 const path=new THREE.Line(new THREE.BufferGeometry().setFromPoints(pathPoints),new THREE.LineDashedMaterial({color:'#ffffff',dashSize:.6,gapSize:.35,transparent:true,opacity:.7,depthTest:false}));path.computeLineDistances();path.renderOrder=4;root.add(path);
 const person=new THREE.Group();person.name='indoor-demo-person';root.add(person);
 const bodyMat=new THREE.MeshStandardMaterial({color:'#ee7247',roughness:.7}),darkMat=new THREE.MeshStandardMaterial({color:'#263d43'}),skin=new THREE.MeshStandardMaterial({color:'#d9a97d'});
 function part(geometry,material,x,y,z){const o=new THREE.Mesh(geometry,material);o.position.set(x,y,z);person.add(o);return o;}
 part(new THREE.CapsuleGeometry(.19,.46,5,10),bodyMat,0,1.05,0);
 part(new THREE.SphereGeometry(.15,12,10),skin,0,1.59,0);
 const legs=[part(new THREE.CapsuleGeometry(.07,.48,4,8),darkMat,-.11,.4,0),part(new THREE.CapsuleGeometry(.07,.48,4,8),darkMat,.11,.4,0)];
 const arms=[part(new THREE.CapsuleGeometry(.055,.4,4,8),bodyMat,-.27,1.02,0),part(new THREE.CapsuleGeometry(.055,.4,4,8),bodyMat,.27,1.02,0)];
 const halo=new THREE.Mesh(new THREE.RingGeometry(.55,.85,48),new THREE.MeshBasicMaterial({color:'#ea623b',side:THREE.DoubleSide,depthTest:false}));halo.rotation.x=-Math.PI/2;halo.position.y=.14;halo.renderOrder=8;person.add(halo);
 function labelSprite(text,color){
   const c=document.createElement('canvas'),ctx=c.getContext('2d'),badge=text.length===1,font=badge?'700 42px system-ui':'600 30px system-ui';
   ctx.font=font;const width=badge?64:Math.ceil(ctx.measureText(text).width+36),height=badge?64:56;
   c.width=width*2;c.height=height*2;ctx.scale(2,2);ctx.font=font;
   ctx.beginPath();ctx.roundRect(3,3,width-6,height-6,7);ctx.fillStyle=color;ctx.fill();ctx.fillStyle='rgba(0,0,0,.22)';ctx.fill();ctx.strokeStyle='#fff';ctx.lineWidth=2;ctx.stroke();
   ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#fff';ctx.fillText(text,width/2,height/2+1);
   const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.minFilter=THREE.LinearFilter;
   const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:t,depthTest:false,depthWrite:false}));sprite.renderOrder=20;sprite.userData.aspect=height/width;sprite.userData.labelText=text;return sprite;
 }
 const personLabel=labelSprite('Person 01','#163c37');personLabel.position.y=2.7;person.add(personLabel);
 const labels=[personLabel],stopLabels=[];
 const peopleActors=profiles.map((profile,i)=>{
   const actor=person.clone(true);actor.name='indoor-person-'+profile.id;actor.userData.personId=profile.id;
   actor.children.filter(c=>c.isSprite).forEach(c=>actor.remove(c));
   actor.traverse(o=>{if(o.isMesh){o.material=o.material.clone();if(o.material.color.getHexString()===bodyMat.color.getHexString())o.material.color.set(profile.color);}});
   const label=labelSprite(profile.name.slice(-1),profile.color);label.userData.person=true;label.position.y=2.7+(i%2)*1.1;actor.add(label);labels.push(label);root.add(actor);
   return actor;
 });
 for(const [i,s] of env.stops.entries()){
   const marker=new THREE.Mesh(new THREE.CylinderGeometry(.75,.75,.05,32),new THREE.MeshBasicMaterial({color:['#359fb5','#e47748','#7770bb'][i],depthTest:false}));marker.position.set(s.position[0],baseY+.14,s.position[1]);marker.renderOrder=6;root.add(marker);
   const l=labelSprite(s.name,['#246f80','#9d4d2c','#5b568d'][i]);l.scale.multiplyScalar(.8);l.position.set(s.position[0],baseY+2.4,s.position[1]);root.add(l);labels.push(l);stopLabels.push(l);
 }
 const extremaGroup=new THREE.Group();extremaGroup.name='Predicted breathing extrema';extremaGroup.visible=false;root.add(extremaGroup);
 const extremaMarkers={};
 for(const [key,text,color] of [['minimum','MIN BREATHING','#287dba'],['maximum','MAX BREATHING','#bd6b36']]){
   const group=new THREE.Group();extremaGroup.add(group);
   const ring=new THREE.Mesh(new THREE.RingGeometry(.95,1.3,48),new THREE.MeshBasicMaterial({color,side:THREE.DoubleSide,depthTest:false}));ring.rotation.x=-Math.PI/2;ring.position.y=.17;ring.renderOrder=12;group.add(ring);
   const pole=new THREE.Mesh(new THREE.CylinderGeometry(.035,.035,2.7,8),new THREE.MeshBasicMaterial({color,depthTest:false}));pole.position.y=1.5;pole.renderOrder=12;group.add(pole);
   const label=labelSprite(text,color);label.position.y=3.5;group.add(label);labels.push(label);extremaMarkers[key]=group;
 }
 document.body.classList.add('indoor-experiment');
 const css=document.createElement('link');css.rel='stylesheet';css.href=new URL('./indoor-exposure.css',import.meta.url);document.head.append(css);
 const shell=document.createElement('div');shell.id='indoor-demo-ui';shell.innerHTML=`
 <header class="id-header"><div class="id-brand">Canopy <span>Indoor exposure · I-HUB</span></div><span class="id-badge">Synthetic fields</span><span>Indoor package</span></header>
 <aside class="id-panel">
 <section id="id-people-panel" class="id-people-panel">
  <div class="id-section-title">People <small id="id-people-kind">Synthetic histories</small></div>
  <p class="id-background-disclaimer">Illustrative backgrounds · fictional descriptions, not inferred characteristics or model inputs.</p>
  <div class="id-people-grid">${profiles.map(p=>`<button data-person="${p.id}" style="--person-color:${p.color}" aria-pressed="${p.id===selectedPerson}"><span class="id-person-rate" id="id-person-rate-${p.id}">${p.breathing.at(-1).toFixed(1)}</span><span>${p.name}<small>${ILLUSTRATIVE_BACKGROUNDS[p.id].label}</small><small>${p.label}</small><small id="id-person-change-${p.id}">Starting value</small><small id="id-person-activity-${p.id}">Resting</small></span></button>`).join('')}</div>
  <section class="id-background" aria-label="Selected person's illustrative background"><span>Illustrative background</span><strong id="id-background-title"></strong><p id="id-background-description"></p><small id="id-background-note"></small><a id="id-background-source" target="_blank" rel="noopener noreferrer"></a></section>
  <p>Select a card or a person in the room, then click the floor to move them. Stop / Rest affects the selected person only; Pause stops everyone. Each person breathes according to their own route and exposure.</p>
  <details><summary>View invented breathing histories</summary><svg id="id-history-chart" viewBox="0 0 300 96" role="img" aria-label="Synthetic past breathing histories"></svg><small>Twelve past 5-minute bins. Shared past: 24°C, 45% RH, PM2.5 6 µg/m³, resting. The assigned backgrounds do not change these inputs or add age, body-size or medical effects.</small></details>
 </section>
 <section class="id-extrema-panel" id="id-extrema-panel" hidden aria-label="Predicted breathing extrema"><div class="id-extrema-head"><b>Predicted locations</b><button id="id-extrema-hide">Hide</button></div><p id="id-extrema-status" role="status"></p><div class="id-extrema-results" id="id-extrema-results" hidden><button id="id-go-min"><span>MINIMUM</span><strong id="id-min-br"></strong><small>Go to minimum ↗</small></button><button id="id-go-max"><span>MAXIMUM</span><strong id="id-max-br"></strong><small>Go to maximum ↗</small></button></div><small>Breaths/min · grid estimate. Travel excluded.<br>Lower predicted breathing does not mean healthier air.</small></section>
 <section class="id-person-card"><div class="id-card-top"><span><i class="id-person-dot"></i> <span id="id-selected-person">Person 01</span></span><b id="id-activity">Resting</b></div><div class="id-breath-visual"><div id="id-breath-gauge" role="meter" aria-label="Breathing rate on the demo scale"><svg viewBox="0 0 128 128" aria-hidden="true"><circle class="id-gauge-wash" cx="64" cy="64" r="48"/><circle class="id-gauge-track" cx="64" cy="64" r="56"/><circle id="id-gauge-arc" cx="64" cy="64" r="56" pathLength="100"/><circle id="id-gauge-dot" r="5"/><path class="id-lungs" d="M64 33v17m0-8-7 8m7-8 7 8M56 42c-6-1-16 13-17 25-1 8 7 11 16 6 4-2 3-6 3-10V47q0-5-2-5Zm16 0c6-1 16 13 17 25 1 8-7 11-16 6-4-2-3-6-3-10V47q0-5 2-5Z"/><text id="id-gauge-level" x="64" y="96" text-anchor="middle">Lower</text></svg></div><div class="id-gauge-caption"><div class="id-gauge-title">BREATHING</div><div class="id-gauge-reading"><strong id="id-br">16.00</strong><span>breaths / min</span></div><span id="id-br-kind">initial state</span></div></div><div class="id-breath-scale"><div class="id-breath-gradient"></div><div><span id="id-br-low"></span><span id="id-br-high"></span></div><small>Demo scale · not health thresholds</small></div><div id="id-preview-note" hidden><span id="id-preview-detail"></span><button id="id-preview-close">Show journey value</button></div><div class="id-update" id="id-update">Initial state · next update at 05:00</div></section>
 <section class="id-adjustments" aria-label="Room environment adjustments"><div class="id-adjustments-heading"><span>Environment</span><button id="id-room-defaults">Restore defaults</button></div>${Object.entries(ROOM_CONTROLS).map(([key,c])=>`<label class="id-room-slider" for="id-room-${key}"><span>${c.label}</span><output id="id-room-value-${key}" for="id-room-${key}"></output><input id="id-room-${key}" type="range" min="${c.min}" max="${c.max}" step="${c.step}" value="${c.initial}" aria-label="${c.label}" aria-describedby="id-room-help"></label>`).join('')}<p id="id-room-help">Drag a slider to preview breathing at the next model boundary.</p></section>
 <div class="id-section-title">Local exposure</div><div class="id-readings"><div><span>Temperature</span><b id="id-temp"></b><small>°C</small></div><div><span>Humidity</span><b id="id-rh"></b><small>% RH</small></div><div><span>PM2.5</span><b id="id-pm"></b><small>µg/m³</small></div></div>
 <div class="id-chart-head"><span id="id-breath-title">Predicted breathing</span><small>Dots: 5-min samples</small></div><svg id="id-breath-chart" viewBox="0 0 300 112" role="img" aria-label="Model breathing predictions at five-minute sample times, shown as dots"></svg>
 <div class="id-chart-key" id="id-chart-key"><i></i> Current route <i class="comparison"></i> Uniform room</div>
 <div class="id-chart-head"><span id="id-exposure-title">Temperature exposure</span><small id="id-exposure-unit">°C</small></div><svg id="id-exposure-chart" viewBox="0 0 300 96" role="img" aria-label="Exposure along the person's route"></svg>
 <details class="id-notes"><summary>Model notes</summary><p>Independent people warms the same frozen model with twelve invented past breathing samples per person and identical past environmental/activity inputs. Each person has their own route, position, exposure and activity history. The model weights and latent random draws are shared. Differences reflect their histories and routes, not learned age, body size or disease effects. Cards show change from the final past sample; this includes history-dependent dynamics as well as environmental effects. The main chart shows all six people in comparison mode; the uniform-room line is available in One person mode.</p><p>The three fields are invented for illustration. Breathing is generated by the unchanged existing CVAE using averaged exposure and activity over each five-minute interval. Click-to-move uses your completed exposure and walking/resting history for local inference. The clock waits while a prediction is calculated. The circle eases toward each new result over 30 simulated seconds, labelled smoothed; chart dots show exact model outputs. No future breathing result is assumed. Guided replay instead interpolates its saved samples. Slider previews pause the journey and forecast the next boundary, assuming current exposure and activity continue for the remainder of the bin. These what-if results never enter the recorded chart. Neither mode provides new second-by-second inference.</p><p>The dashed comparison uses the same activity and starting state in a uniform 24°C / 45% RH / 6 µg/m³ room. A lower prediction does not establish better air or health.</p><p>Temperature was learned from personal-sensor data. This indoor transfer is exploratory; the model does not predict comfort or recommend ventilation.</p></details></aside>
 <section class="id-route-controls" aria-label="Person navigation"><div class="id-route-row"><label>Mode <select id="id-mode"><option value="cohort">Independent people</option><option value="interactive">One person</option><option value="replay">Guided replay</option></select></label><button id="id-rest">Stop / Rest</button><button id="id-find-extrema">Min / Max</button><button id="id-response">Personal response</button><button id="id-suggest">Suggested location</button><button id="id-route-options" aria-pressed="false">Compare routes</button><label class="id-destination-label">Go to <select id="id-destination"><option value="">Choose a place…</option>${env.stops.map((stop,i)=>`<option value="${i}">${stop.name}</option>`).join('')}</select></label><button id="id-retry" hidden>Retry prediction</button></div><p id="id-route-status" role="status">Click an open floor area to walk. Drag to rotate the view.</p></section>
 <section class="id-scene-controls" aria-label="Environmental layers"><div class="id-segments">${Object.entries(FIELD_INFO).map(([k,v])=>`<button data-indoor-field="${k}" aria-pressed="${k===field}">${v.label}</button>`).join('')}</div><div class="id-camera"><button id="id-room">Room view</button><button id="id-follow" aria-pressed="false">Follow person</button><button id="id-overlay" aria-pressed="true">Field on</button></div></section>
 <div class="id-legend"><span id="id-legend-title">Temperature · °C</span><div id="id-gradient"></div><div class="id-legend-values"><span id="id-min"></span><span id="id-max"></span></div><small>Illustrative scalar field · no airflow model</small></div>
 <footer class="id-playback"><button id="id-play" aria-label="Play demonstration">▶</button><button id="id-restart" aria-label="Restart demonstration">↺</button><div class="id-clock"><b id="id-time">00:00</b><span>/ 30:00</span></div><input id="id-seek" type="range" min="0" max="1800" step="0.1" value="0" aria-label="Simulation time"><label>Speed <select id="id-speed"><option value="10">10×</option><option value="30" selected>30×</option><option value="60">60×</option></select></label><span class="id-clock-note">Accelerated simulation time</span></footer>`;
 document.body.append(shell);
 const $=id=>shell.querySelector('#'+id);
 function formatTime(t){return `${String(Math.floor(t/60)).padStart(2,'0')}:${String(Math.floor(t%60)).padStart(2,'0')}`;}
 function lineChart(id,series,{min,max,markers=false,start=0,end=1800}){
   const h=id==='id-breath-chart'?112:96,left=30,right=294,top=8,bottom=h-20;
   const x=t=>left+(t-start)/(end-start)*(right-left),y=v=>bottom-(v-min)/(max-min)*(bottom-top);
   let html=[min,(min+max)/2,max].map(v=>`<path d="M${left},${y(v)}H${right}" stroke="#dce3df" stroke-width=".7"/><text x="${left-5}" y="${y(v)+3}" text-anchor="end" fill="#74827b" font-size="9">${v.toFixed(id==='id-breath-chart'?1:0)}</text>`).join('');
   for(const s of series){let path='';for(let i=0;i<s.points.length;i++){const [t,v]=s.points[i];path+=i?`L${x(t)},${y(v)}`:`M${x(t)},${y(v)}`;}html+=`<path d="${path}" fill="none" stroke="${s.color}" stroke-width="2" ${s.dashed?'stroke-dasharray="4 3"':''}/>`;if(markers)html+=s.points.map(([t,v])=>`<circle data-model-sample cx="${x(t)}" cy="${y(v)}" r="2.6" fill="${s.color}" stroke="#fff" stroke-width=".7"/>`).join('');}
   html+=`<line data-cursor x1="${x(time)}" x2="${x(time)}" y1="${top}" y2="${bottom}" stroke="#d06943" stroke-width="1.3"/><circle data-cursor-dot r="3" fill="#d06943" cx="${x(time)}" cy="${top}"/>`;
   html+=[start,(start+end)/2,end].map(t=>`<text x="${x(t)}" y="${h-3}" text-anchor="middle" fill="#74827b" font-size="9">${start<0?(t/60)+' min':formatTime(t)}</text>`).join('');
   $(id).innerHTML=html;$(id).dataset.min=min;$(id).dataset.max=max;$(id).dataset.height=h;
 }
 const allBR=rec.predictions.flatMap(p=>[p.breathing,p.uniform_comparison]);let brMin=Math.floor((Math.min(...allBR)-.15)*2)/2,brMax=Math.ceil((Math.max(...allBR)+.15)*2)/2;
 const gaugeColors=['#408bc5','#51b3aa','#dc9553'].map(c=>new THREE.Color(c));
 $('id-br-low').textContent=`${brMin.toFixed(1)} · Lower`;$('id-br-high').textContent=`Higher · ${brMax.toFixed(1)}`;
 $('id-breath-gauge').setAttribute('aria-valuemin',brMin);$('id-breath-gauge').setAttribute('aria-valuemax',brMax);
 function updateBreathingGauge(value){
   const f=Math.max(0,Math.min(1,(value-brMin)/(brMax-brMin))),segment=Math.min(1,Math.floor(f*2));
   const color='#'+gaugeColors[segment].clone().lerp(gaugeColors[segment+1],f*2-segment).getHexString();
   const gauge=$('id-breath-gauge');gauge.style.setProperty('--breath-color',color);gauge.setAttribute('aria-valuenow',value.toFixed(2));
   gauge.setAttribute('aria-valuetext',`${value.toFixed(2)} breaths per minute; ${$('id-br-kind').textContent}; demo scale, not health thresholds`);
   $('id-gauge-arc').setAttribute('stroke-dasharray',`${f*100} 100`);
   const angle=f*Math.PI*2-Math.PI/2;$('id-gauge-dot').setAttribute('cx',64+56*Math.cos(angle));$('id-gauge-dot').setAttribute('cy',64+56*Math.sin(angle));
   $('id-gauge-level').textContent=f<1/3?'Lower':f<2/3?'Mid-range':'Higher';
 }
 function peopleValue(id){
   if(isCohort())return peopleJourneys.journeys[id].display().breathing;
   const rows=peoplePredictions[id],p=rows.at(-1),previous=rows.at(-2)||p;
   const f=time>=1800?1:Math.max(0,Math.min(1,(time-p.seconds)/30));
   return previous.breathing+(p.breathing-previous.breathing)*f;
 }
 function refreshPeople(){
   analysis?.sync();suggestion?.sync();thermal?.sync();
   $('id-people-panel').hidden=!isCohort();
   $('id-rest').textContent=isCohort()?'Stop / Rest '+selectedPerson.toUpperCase():'Stop / Rest';
   if($('id-background-title').dataset.backgroundPerson!==selectedPerson){
     const background=ILLUSTRATIVE_BACKGROUNDS[selectedPerson];
     $('id-background-title').textContent=background.title;$('id-background-title').dataset.backgroundPerson=selectedPerson;
     $('id-background-description').textContent=background.description;$('id-background-note').textContent=background.note;
     $('id-background-source').textContent=background.source+' ↗';$('id-background-source').href=background.url;
   }
   $('id-selected-person').textContent=isCohort()?profiles.find(p=>p.id===selectedPerson).name:'Person 01';
   $('id-people-kind').textContent=previewBusy?'Updating preview':previewError?'Preview unavailable':previewPeople?'What-if preview':'Synthetic histories';
   for(const p of profiles){
     const value=previewPeople?.[p.id]?.at(-1).breathing??peopleValue(p.id),change=value-p.breathing.at(-1);
     $('id-person-rate-'+p.id).textContent=value.toFixed(2);
     $('id-person-activity-'+p.id).textContent=peopleJourneys.journeys[p.id].activity;
     $('id-person-change-'+p.id).textContent=`${change>=0?'+':''}${change.toFixed(2)} from start`;
     shell.querySelector(`[data-person="${p.id}"]`).setAttribute('aria-pressed',String(p.id===selectedPerson));
   }
 }
 function selectPerson(id){
   if(!profiles.some(p=>p.id===id))return;
   if(!isCohort()||selectedPerson===id)return;
   const wasPreview=previewBusy||preview||previewError,wasExtrema=extremaActive;
   clearPreview();clearExtrema();selectedPerson=id;
   journey=peopleJourneys.journeys[id];lastHistory=-1;
   analysis?.change('selection');suggestion?.change('selection');thermal?.change('selection');
   showPath([journey.position,...journey.route]);drawExposure();
   $('id-route-status').textContent=modelError||`${profiles.find(p=>p.id===id).name} selected · click the floor to set their destination.`;
   lastUI=-1;drawBreathing();update();invalidate();
   if(wasPreview)schedulePreview();if(wasExtrema)scheduleExtrema();
 }
 shell.querySelectorAll('[data-person]').forEach(b=>b.onclick=()=>selectPerson(b.dataset.person));
 lineChart('id-history-chart',profiles.map(p=>({color:p.color,points:p.breathing.map((v,k)=>[(k-11)*300,v])})),{min:12,max:25,start:-3300,end:0});
 $('id-history-chart').querySelectorAll('[data-cursor],[data-cursor-dot]').forEach(e=>e.remove());
 function drawBreathing(){
   const predictions=isLive()?journey.predictions:rec.predictions,values=predictions.flatMap(p=>[p.breathing,p.uniform_comparison]);if(isLive()&&preview)values.push(preview.breathing);
   if(isCohort())for(const p of profiles){values.push(...peoplePredictions[p.id].map(p=>p.breathing));if(previewPeople)values.push(previewPeople[p.id].at(-1).breathing);}
   brMin=Math.min(brMin,Math.floor((Math.min(...values)-.15)*2)/2);brMax=Math.max(brMax,Math.ceil((Math.max(...values)+.15)*2)/2);
   $('id-br-low').textContent=`${brMin.toFixed(1)} · Lower`;$('id-br-high').textContent=`Higher · ${brMax.toFixed(1)}`;
   $('id-breath-gauge').setAttribute('aria-valuemin',brMin);$('id-breath-gauge').setAttribute('aria-valuemax',brMax);
   $('id-breath-title').textContent=isCohort()?'People · predicted breathing':'Predicted breathing';
   $('id-chart-key').innerHTML=isCohort()?profiles.map(p=>`<i style="background:${p.color}"></i> ${p.name.slice(-1)}`).join(''):'<i></i> Current route <i class="comparison"></i> Uniform room';
   if(isCohort())lineChart('id-breath-chart',profiles.map(p=>({color:p.color,points:peoplePredictions[p.id].map(r=>[r.seconds,r.breathing])})),{min:brMin,max:brMax,markers:true});
   else lineChart('id-breath-chart',[{points:predictions.map(p=>[p.seconds,p.breathing]),color:'#237b69'},{points:predictions.map(p=>[p.seconds,p.uniform_comparison]),color:'#8c9b92',dashed:true}],{min:brMin,max:brMax,markers:true});
 }
 function drawExposure(){
   const info=FIELD_INFO[field],range=fieldRange(field),rows=isLive()?journey.history:rec.trajectory;
   lineChart('id-exposure-chart',[{points:rows.filter((r,i)=>r.adjustment||i%5===0||i===rows.length-1).map(p=>[p.seconds,p.environment[field]]),color:info.colors[2]}],{min:range[0],max:range[1]});
 }
 drawBreathing();
 function changeField(key){
   field=key;const info=FIELD_INFO[key],range=fieldRange(key),stops=info.colors.map(c=>new THREE.Color(c));
   for(let i=0;i<g.cols*g.rows;i++){const v=Math.max(0,Math.min(1,((isLive()?adjustedFieldValue(key,env.fields[key][i],roomSettings):env.fields[key][i])-range[0])/(range[1]-range[0])))*(stops.length-1),n=Math.min(stops.length-2,Math.floor(v));const c=stops[n].clone().lerp(stops[n+1],v-n).convertLinearToSRGB();bytes.set([Math.round(c.r*255),Math.round(c.g*255),Math.round(c.b*255),g.mask[i]?220:0],i*4);}
   texture.needsUpdate=true;
   shell.querySelectorAll('[data-indoor-field]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.indoorField===key)));
   $('id-legend-title').textContent=info.label+' · '+info.unit;$('id-min').textContent=range[0];$('id-max').textContent=range[1];$('id-gradient').style.background=`linear-gradient(90deg,${info.colors.join(',')})`;
   $('id-exposure-title').textContent=info.label+' exposure';$('id-exposure-unit').textContent=info.unit;
   drawExposure();lastUI=-1;update();invalidate();
 }
 function cursor(id,value){const svg=$(id),h=+svg.dataset.height,min=+svg.dataset.min,max=+svg.dataset.max,x=30+time/1800*264,y=h-20-(value-min)/(max-min)*(h-28);const line=svg.querySelector('[data-cursor]');line.setAttribute('x1',x);line.setAttribute('x2',x);const dot=svg.querySelector('[data-cursor-dot]');dot.setAttribute('cx',x);dot.setAttribute('cy',y);}
 function roomView(){following=false;$('id-follow').setAttribute('aria-pressed','false');const scale=innerWidth<800?1:1.08;controls.target.set(center.x,baseY,center.z);camera.position.set(center.x+20*scale,baseY+57*scale,center.z+43*scale);camera.lookAt(controls.target);controls.update();invalidate();}
 function update(){
   const state=isLive()?{...journey.snapshot(),display:journey.display(),prediction:journey.predictions.at(-1)}:sampleRecording(rec,time),before=person.position.clone();person.position.set(state.position[0],baseY,state.position[1]);
   const future=isLive()?{position:journey.route[0]||state.position}:sampleRecording(rec,Math.min(1800,time+.5));const dx=future.position[0]-state.position[0],dz=future.position[1]-state.position[1];if(Math.hypot(dx,dz)>.001)person.rotation.y=Math.atan2(dx,dz);
   person.visible=!isCohort();
   stopLabels.forEach((l,i)=>l.visible=!extremaGroup.visible&&(!isCohort()||Math.hypot(env.stops[i].position[0]-state.position[0],env.stops[i].position[1]-state.position[1])>6));
   for(const [i,actor] of peopleActors.entries()){
     actor.visible=isCohort();const own=peopleJourneys.journeys[profiles[i].id];
     actor.position.set(own.position[0],baseY,own.position[1]);
     const destination=own.route[0],swing=own.activity==='Walking'?Math.sin(time*6)*.38:0;
     if(destination)actor.rotation.y=Math.atan2(destination[0]-own.position[0],destination[1]-own.position[1]);
     actor.children[2].rotation.x=swing;actor.children[3].rotation.x=-swing;actor.children[4].rotation.x=-swing;actor.children[5].rotation.x=swing;
     actor.scale.setScalar(profiles[i].id===selectedPerson?1.12:1);
     const rate=previewPeople?.[profiles[i].id]?.at(-1).breathing??peopleValue(profiles[i].id),f=Math.max(0,Math.min(1,(rate-brMin)/(brMax-brMin))),segment=Math.min(1,Math.floor(f*2));
     actor.children[6].material.color.copy(gaugeColors[segment]).lerp(gaugeColors[segment+1],f*2-segment);
   }
   const walking=state.activity==='Walking',swing=walking?Math.sin(time*6)*.38:0;
   legs[0].rotation.x=swing;legs[1].rotation.x=-swing;arms[0].rotation.x=-swing;arms[1].rotation.x=swing;
   if(following){const delta=person.position.clone().sub(before);camera.position.add(delta);controls.target.copy(person.position).add(new THREE.Vector3(0,.6,0));}
   if(Math.abs(time-lastUI)>.15||lastUI<0){lastUI=time;$('id-br').textContent=state.display.breathing.toFixed(2);$('id-br-kind').textContent=isLive()?(state.display.smoothed?'smoothed':journey.predictions.length===1?'initial state':'predicted'):state.display.interpolated?'interpolated':time===0?'initial state':'predicted';$('id-activity').textContent=state.activity;$('id-temp').textContent=state.environment.temperature.toFixed(1);$('id-rh').textContent=state.environment.humidity.toFixed(1);$('id-pm').textContent=state.environment.pm25.toFixed(1);
    $('id-time').textContent=formatTime(time);$('id-seek').value=time;$('id-update').textContent=isLive()?(pending?'Calculating from your completed route…':modelError?'Prediction paused · retry to continue':journey.predictions.length===1?'First route prediction at 05:00':`Model result at ${formatTime(state.prediction.seconds)}${state.display.smoothed?' · smoothing display':''}`):state.display.interpolated?`Between ${formatTime(state.display.from)} and ${formatTime(state.display.to)} samples`:time===0?'Initial state · smooth replay':`Recorded prediction at ${formatTime(time)}`;
    if(isLive()&&lastHistory!==Math.floor(time/5)){lastHistory=Math.floor(time/5);drawExposure();}
    let shownBreathing=state.display.breathing;
    const previewActive=isLive()&&(previewBusy||preview||previewError);
    $('id-preview-note').hidden=!previewActive;shell.querySelector('.id-person-card').dataset.preview=String(Boolean(previewActive));
    if(previewActive){
      if(preview)shownBreathing=preview.breathing;
      $('id-br').textContent=shownBreathing.toFixed(2);$('id-br-kind').textContent=previewBusy?'updating preview':previewError?'preview unavailable':'what-if preview';
      $('id-update').textContent=previewBusy?'Calculating forecast for the current sliders…':previewError||`Forecast at ${formatTime(preview.seconds)} · exposure & activity held`;
      $('id-preview-detail').textContent=`Journey value: ${state.display.breathing.toFixed(2)} breaths/min. Simulation paused.`;
    }
    refreshPeople();updateBreathingGauge(shownBreathing);cursor('id-breath-chart',state.display.breathing);cursor('id-exposure-chart',state.environment[field]);}
   $('id-play').textContent=playing?'Ⅱ':'▶';$('id-play').setAttribute('aria-label',playing?'Pause demonstration':'Play demonstration');
 }
 function showPath(points){path.material.color.set(isCohort()?profiles.find(p=>p.id===selectedPerson).color:'#ffffff');path.geometry.dispose();path.geometry=new THREE.BufferGeometry().setFromPoints(points.map(p=>new THREE.Vector3(p[0],baseY+.13,p[1])));path.computeLineDistances();path.visible=points.length>1;}
 function resetJourney(){
   analysis?.clear();suggestion?.clear();thermal?.clear();
   clearExtrema();clearPreview();epoch++;requestController?.abort();requestController=null;pending=false;modelError='';playing=false;last=null;lastUI=-1;lastHistory=-1;time=0;
   journey=new IndoorJourney(env,nav,rec.trajectory[0].position,roomSettings);
   peopleJourneys=new IndoorPeopleJourneys(env,nav,rec.trajectory[0].position,profiles,roomSettings);
   peoplePredictions=peopleJourneys.predictions;
   if(isCohort())journey=peopleJourneys.journeys[selectedPerson];
   brMin=isCohort()?12:Math.floor((Math.min(...allBR)-.15)*2)/2;brMax=isCohort()?25:Math.ceil((Math.max(...allBR)+.15)*2)/2;
   showPath(isLive()?[]:env.route_paths.flat());
   $('id-seek').disabled=isLive();$('id-seek').title=isLive()?'Live progress: restart to begin a new journey':'Seek recorded replay';
   $('id-rest').disabled=!isLive();$('id-destination').disabled=!isLive();$('id-destination').value='';$('id-retry').hidden=true;
   $('id-route-status').textContent=isCohort()?`${profiles.find(p=>p.id===selectedPerson).name} selected · click the floor to move them.`:isLive()?'Click the floor to move · drag to rotate.':'Guided replay uses the original saved route and breathing recording.';
   syncRoomControls();drawBreathing();changeField(field);update();invalidate();
 }
 function syncRoomControls(){
   for(const [key,c] of Object.entries(ROOM_CONTROLS)){
     const value=roomSettings[key],text=key==='pm25'?`${value.toFixed(1)}×`:`${value>0?'+':''}${value.toFixed(key==='temperature'?1:0)} ${key==='humidity'?'pp':'°C'}`;
     $('id-room-'+key).value=value;$('id-room-'+key).disabled=!isLive()||time>=1800;
     $('id-room-'+key).setAttribute('aria-valuetext',`${value} ${c.unit}`);$('id-room-value-'+key).textContent=text;
   }
   $('id-room-defaults').disabled=!isLive()||time>=1800;$('id-find-extrema').disabled=!isLive()||time>=1800||extremaBusy;
   $('id-room-help').textContent=!isLive()?'Sliders are available in Click to move mode. Replay uses its saved room.':time>=1800?'Journey complete. Restart to try another room.':'Drag to preview the next five-minute boundary now. Exposure and activity are held for the forecast; Play resumes your journey. pp = percentage points.';
 }
 function setRoom(settings){if(isCohort())peopleJourneys.setRoom(settings);else journey.setRoom(settings);}
 function adjustRoom(key,value){
   if(!isLive()||time>=1800)return;
   const next={...roomSettings,[key]:value};setRoom(next);roomSettings=next;syncRoomControls();changeField(key);
   analysis?.change('room');suggestion?.change('room');thermal?.change('room');
   schedulePreview();if(extremaActive)scheduleExtrema(650);
 }
 for(const key of Object.keys(ROOM_CONTROLS))$('id-room-'+key).oninput=e=>adjustRoom(key,+e.target.value);
 $('id-room-defaults').onclick=()=>{if(!isLive()||time>=1800)return;roomSettings={...DEFAULT_ROOM};setRoom(roomSettings);analysis?.change('room');suggestion?.change('room');thermal?.change('room');syncRoomControls();changeField(field);schedulePreview();if(extremaActive)scheduleExtrema(650);};
 function clearPreview(){
   previewSerial++;previewGeneration++;clearTimeout(previewTimer);previewTimer=null;preview=null;previewPeople=null;previewBusy=false;previewError='';lastUI=-1;
 }
 function requestModel(endpoint,payload,signal,valid,check){
   const task=inferenceTail.then(async()=>{
     if(!valid())return null;
     const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal});
     const result=await response.json();if(!response.ok)throw Error(result.error||'Prediction failed');
     if(result.model_sha256!==rec.provenance.model.files['state_cvae.pt'])throw Error('Unexpected model checkpoint');
     check(result);return result;
   });
   inferenceTail=task.catch(()=>{});return task;
 }
 function requestPrediction(features,signal,valid=()=>true,personFeatures=null){
   const cohort=isCohort();
   return requestModel('/api/indoor/predict',cohort?{person_features:personFeatures||peopleJourneys.features}:{features},signal,valid,result=>{
     if(cohort){
       if(!Array.isArray(result.people)||result.people.length!==profiles.length||!profiles.every(p=>result.people.some(r=>r.id===p.id)))throw Error('Invalid people result');
       for(const p of result.people)if(!Array.isArray(p.predictions)||p.predictions.length!==features.length+1||!p.predictions.every((r,i)=>r.seconds===i*300&&[r.breathing,r.uniform_comparison].every(v=>Number.isFinite(v)&&v>0)))throw Error('Invalid person prediction');
       result.predictions=result.people.find(p=>p.id===selectedPerson).predictions;
     }
     if(!Array.isArray(result.predictions)||result.predictions.length!==features.length+1||!result.predictions.every((p,i)=>p.seconds===i*300&&[p.breathing,p.uniform_comparison].every(v=>Number.isFinite(v)&&v>0)))throw Error('Invalid model response');
   });
 }
 function clearExtrema(){
   extremaSerial++;clearTimeout(extremaTimer);extremaTimer=null;extrema=null;extremaActive=false;extremaBusy=false;extremaGroup.visible=false;stopLabels.forEach(l=>l.visible=true);
   $('id-extrema-panel').hidden=true;$('id-extrema-results').hidden=true;$('id-find-extrema').disabled=!isLive()||time>=1800;
 }
 function scheduleExtrema(delay=0){
   if(!isLive()||time>=1800)return;
   playing=false;last=null;extremaActive=true;extrema=null;extremaBusy=true;extremaGroup.visible=false;stopLabels.forEach(l=>l.visible=true);
   const serial=++extremaSerial,version=epoch;clearTimeout(extremaTimer);
   $('id-extrema-panel').hidden=false;$('id-extrema-results').hidden=true;$('id-find-extrema').disabled=true;
   $('id-route-status').textContent='Room comparison paused · press Play to resume.';
   $('id-extrema-status').textContent='Comparing reachable locations…';lastUI=-1;update();invalidate();
   extremaTimer=setTimeout(async()=>{
     extremaTimer=null;
     const payload={history:journey.features.map(r=>r.slice()),partial:journey.totals.slice(),time:journey.time,settings:{...roomSettings},activity:journey.activity,...(isCohort()?{person:selectedPerson}:{})};
     const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),50000);
     const valid=()=>extremaActive&&serial===extremaSerial&&version===epoch&&isLive();
     try{
       const result=await requestModel('/api/indoor/extrema',payload,controller.signal,valid,r=>{
         if((isCohort()&&r.person!==selectedPerson)||r.from!==payload.time||r.seconds!==(payload.history.length+1)*300||r.activity!==payload.activity||r.evaluated!==nav.walkable.reduce((a,b)=>a+b,0)||r.minimum.breathing>r.maximum.breathing)throw Error('Invalid location comparison');
         for(const key of ['minimum','maximum']){const p=r[key];if(!Number.isFinite(p.breathing)||p.breathing<=0||nav.walkable[p.cell]!==1||p.position.length!==2||!p.position.every(Number.isFinite))throw Error('Invalid location result');}
       });
       if(!valid()||!result)return;
       extrema=result;extremaGroup.visible=true;stopLabels.forEach(l=>l.visible=false);
       for(const key of ['minimum','maximum'])extremaMarkers[key].position.set(result[key].position[0],baseY,result[key].position[1]);
       $('id-min-br').textContent=result.minimum.breathing.toFixed(3);$('id-max-br').textContent=result.maximum.breathing.toFixed(3);
       $('id-extrema-results').hidden=false;
       $('id-extrema-status').textContent=`${isCohort()?profiles.find(p=>p.id===selectedPerson).name+' · ':''}${result.activity} · forecast at ${formatTime(result.seconds)}. ${result.evaluated.toLocaleString()} reachable points compared from ${formatTime(result.from)}.`;
     }catch(error){if(valid())$('id-extrema-status').textContent='Comparison unavailable. Select Min / Max to retry.';}
     finally{clearTimeout(timeout);if(valid()){extremaBusy=false;$('id-find-extrema').disabled=false;lastUI=-1;update();invalidate();}}
   },delay);
 }
 $('id-find-extrema').onclick=()=>{analysis?.clear();suggestion?.clear();thermal?.clear();clearPreview();scheduleExtrema();};
 $('id-extrema-hide').onclick=()=>{clearExtrema();invalidate();};
 $('id-go-min').onclick=()=>{if(extrema)moveTo(extrema.minimum.position);};
 $('id-go-max').onclick=()=>{if(extrema)moveTo(extrema.maximum.position);};
 function schedulePreview(){
   playing=false;last=null;previewError='';previewBusy=true;previewSerial++;
   $('id-route-status').textContent='Preview paused · press Play to resume.';lastUI=-1;update();invalidate();
   if(!previewTimer&&!previewRunning)previewTimer=setTimeout(runPreview,120);
 }
 async function runPreview(){
   previewTimer=null;const serial=previewSerial,version=epoch,generation=previewGeneration;
   const hypothesis=journey.previewFeatures();if(!hypothesis){clearPreview();update();invalidate();return;}
   previewRunning=true;
   const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),50000);
   const valid=()=>generation===previewGeneration&&version===epoch&&isLive();
   try{
     const personFeatures=isCohort()?peopleJourneys.previewFeatures():null;
     const result=await requestPrediction(hypothesis.features,controller.signal,()=>valid()&&serial===previewSerial,personFeatures);
     if(!valid()||!result)return;
     if(result.people)previewPeople=Object.fromEntries(result.people.map(p=>[p.id,p.predictions]));
     const p=result.predictions.at(-1);preview={...p,from:hypothesis.from,activity:hypothesis.activity};
     previewBusy=serial!==previewSerial;drawBreathing();
   }catch(error){if(valid()){
     preview=null;previewPeople=null;previewBusy=serial!==previewSerial;
     previewError=previewBusy?'':error.name==='AbortError'?'Preview timed out; move a slider to retry.':'Preview unavailable; move a slider to retry.';
   }}finally{
     clearTimeout(timeout);previewRunning=false;
     if(valid()){lastUI=-1;update();invalidate();}
     if(previewBusy&&isLive()&&!previewTimer)previewTimer=setTimeout(runPreview,120);
   }
 }
 $('id-preview-close').onclick=()=>{clearPreview();$('id-route-status').textContent='Showing the journey value. Press Play to continue.';drawBreathing();update();invalidate();};
 const seek=value=>{if(isLive())return;time=Math.max(0,Math.min(1800,value));lastUI=-1;update();invalidate();};
 async function predictJourney(){
   if(!isLive()||!journey.waiting||pending||modelError)return;
   const version=epoch,active=journey,activePeople=isCohort()?peopleJourneys:null;pending=true;$('id-route-status').textContent='Updating breathing from your route; simulation time is briefly paused.';const controller=new AbortController();requestController=controller;lastUI=-1;update();invalidate();
   const timeout=setTimeout(()=>controller.abort(),50000);
   try{
     const result=await requestPrediction(active.features,controller.signal,()=>version===epoch,activePeople?.features);
     if(version!==epoch||!result)return;
     if(result.people){
       const next=Object.fromEntries(result.people.map(p=>[p.id,p.predictions]));
       for(const p of profiles)for(const [i,old] of peoplePredictions[p.id].entries())if(Math.abs(old.breathing-next[p.id][i].breathing)>1e-5)throw Error('Model changed a person’s past');
       activePeople.acceptPredictions(next);peoplePredictions=activePeople.predictions;
     }else active.acceptPredictions(result.predictions);
     drawBreathing();$('id-route-status').textContent=journey.activity==='Walking'?'Walking to your destination. Click elsewhere to redirect.':'Resting here. Click an open floor area to walk again.';
     if(time===1800){playing=false;syncRoomControls();$('id-route-status').textContent='Journey complete. Restart for a new route.';}
   }catch(error){if(version!==epoch)return;modelError=error.name==='AbortError'?'Model request timed out':error.message;playing=false;$('id-route-status').textContent=modelError;$('id-retry').hidden=false;}
   finally{clearTimeout(timeout);if(version===epoch){pending=false;requestController=null;last=null;lastUI=-1;update();invalidate();}}
 }
 function moveTo(destination,planned=null){
   if(!isLive())return false;
   if(!planned&&isCohort()&&analysis?.routing){analysis.compareRoutes(destination);return true;}
   if(time>=1800){$('id-route-status').textContent='This journey is complete. Restart before choosing a new destination.';return false;}
   try{const result=planned?journey.moveAlong(planned):journey.moveTo(destination);analysis?.clear();suggestion?.clear();thermal?.clear();clearExtrema();clearPreview();showPath(result.points);playing=!modelError;last=null;lastUI=-1;
    $('id-route-status').textContent=isCohort()?`${profiles.find(p=>p.id===selectedPerson).name} walking to the selected point. Others keep their routes.`:'Walking to the selected point.';update();invalidate();return true;
   }catch(error){$('id-route-status').textContent=error.message;return false;}
 }
 function stopRest(){if(!isLive()||time>=1800)return;analysis?.clear();suggestion?.clear();thermal?.clear();clearExtrema();clearPreview();journey.rest();showPath([]);playing=!modelError;last=null;lastUI=-1;$('id-route-status').textContent=isCohort()?`${profiles.find(p=>p.id===selectedPerson).name} resting. Others continue; Pause stops everyone.`:'Resting. Exposure continues; Pause stops the clock.';update();invalidate();}
 $('id-rest').onclick=stopRest;
 $('id-retry').onclick=()=>{analysis?.clear();suggestion?.clear();thermal?.clear();clearExtrema();clearPreview();modelError='';$('id-retry').hidden=true;playing=true;predictJourney();};
 $('id-mode').onchange=e=>{mode=e.target.value;resetJourney();};
 $('id-destination').onchange=e=>{if(e.target.value!=='')moveTo(env.stops[+e.target.value].position);e.target.value='';};
 $('id-play').onclick=()=>{analysis?.clear();suggestion?.clear();thermal?.clear();clearExtrema();clearPreview();if(time===1800)resetJourney();playing=!playing;last=null;update();invalidate();};
 $('id-restart').onclick=resetJourney;$('id-seek').oninput=e=>seek(+e.target.value);
 const raycaster=new THREE.Raycaster(),floorPlane=new THREE.Plane(new THREE.Vector3(0,1,0),-baseY-.13);let pointerStart=null,gesture=false,pointers=new Set();
 renderer.domElement.addEventListener('pointerdown',e=>{pointers.add(e.pointerId);if(pointers.size>1)gesture=true;if(e.button===0&&pointers.size===1){pointerStart={x:e.clientX,y:e.clientY,id:e.pointerId};gesture=false;}});
 renderer.domElement.addEventListener('pointermove',e=>{if(pointerStart&&Math.hypot(e.clientX-pointerStart.x,e.clientY-pointerStart.y)>6)gesture=true;});
 renderer.domElement.addEventListener('pointercancel',e=>{pointers.delete(e.pointerId);pointerStart=null;gesture=true;});
 renderer.domElement.addEventListener('pointerup',e=>{
   pointers.delete(e.pointerId);const start=pointerStart;pointerStart=null;if(!start||start.id!==e.pointerId||gesture||!isLive()||e.button!==0)return;
   const rect=renderer.domElement.getBoundingClientRect(),mouse=new THREE.Vector2((e.clientX-rect.left)/rect.width*2-1,-(e.clientY-rect.top)/rect.height*2+1);
   raycaster.setFromCamera(mouse,camera);
   if(isCohort()){
     const hit=raycaster.intersectObjects(peopleActors,true)[0];
     if(hit){let actor=hit.object;while(actor&&!actor.userData.personId)actor=actor.parent;if(actor){selectPerson(actor.userData.personId);return;}}
   }
   const point=raycaster.ray.intersectPlane(floorPlane,new THREE.Vector3());if(point)moveTo([point.x,point.z]);
 });
 $('id-speed').onchange=e=>{speed=+e.target.value;};$('id-room').onclick=roomView;
 $('id-follow').onclick=()=>{following=!following;$('id-follow').setAttribute('aria-pressed',String(following));if(following){camera.position.copy(person.position).add(new THREE.Vector3(8,13,12));controls.target.copy(person.position);}invalidate();};
 $('id-overlay').onclick=()=>{floor.visible=!floor.visible;$('id-overlay').textContent=floor.visible?'Field on':'Field off';$('id-overlay').setAttribute('aria-pressed',String(floor.visible));invalidate();};
 shell.querySelectorAll('[data-indoor-field]').forEach(b=>b.onclick=()=>{suggestion?.clear();changeField(b.dataset.indoorField);});
 controls.addEventListener('start',()=>{following=false;$('id-follow').setAttribute('aria-pressed','false');});
 document.addEventListener('visibilitychange',()=>{last=null;});
 function layout(){const mobile=innerWidth<800,left=mobile?0:320,top=mobile?Math.max(210,Math.ceil(shell.querySelector('.id-route-controls').getBoundingClientRect().bottom)+12):48,width=innerWidth-left,height=mobile?Math.round(innerHeight*.26):innerHeight-top-54;renderer.setSize(width,height,false);Object.assign(renderer.domElement.style,{left:left+'px',top:top+'px',width:width+'px',height:height+'px'});shell.querySelector('.id-panel').style.top=mobile?(top+height+12)+'px':'';shell.querySelector('.id-legend').style.top=mobile?(top+8)+'px':'';camera.aspect=width/height;camera.updateProjectionMatrix();if(!following)roomView();invalidate();}
 function routeRibbon(points,dashed){
   const vertices=[],half=dashed?.11:.19,y=baseY+.2+(dashed?.02:0);
   for(let i=1;i<points.length;i++){
     const a=points[i-1],b=points[i],dx=b[0]-a[0],dz=b[1]-a[1],length=Math.hypot(dx,dz);if(length<1e-8)continue;
     const nx=-dz/length*half,nz=dx/length*half;
     // Each navigation edge is 25 cm; a gap on every other edge distinguishes overlaps.
     if(dashed&&i%2===0)continue;
     const p=[a[0]+nx,y,a[1]+nz],q=[a[0]-nx,y,a[1]-nz],r=[b[0]+nx,y,b[1]+nz],s=[b[0]-nx,y,b[1]-nz];
     vertices.push(...p,...q,...r,...r,...q,...s);
   }
   const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));return geometry;
 }
 const candidateLines=['#356f94','#d47a28'].map((color,i)=>{
   const material=new THREE.MeshBasicMaterial({color,depthTest:false,depthWrite:false,side:THREE.DoubleSide});
   const line=new THREE.Mesh(new THREE.BufferGeometry(),material);line.name=i?'Lower-pollution candidate':'Shortest candidate';line.visible=false;line.renderOrder=15+i;root.add(line);return line;
 });
 analysis=installPersonalAnalysis({shell,
   getState:()=>({cohort:isCohort(),time,pending,person:selectedPerson,name:profiles.find(p=>p.id===selectedPerson).name,journey,settings:roomSettings}),
   pause:()=>{suggestion?.clear();playing=false;last=null;clearPreview();clearExtrema();$('id-route-status').textContent='Analysis paused · choose a route or press Play to resume.';lastUI=-1;update();invalidate();},request:requestModel,
   showRoutes:candidates=>{['shortest','lower'].forEach((key,i)=>{const line=candidateLines[i];line.geometry.dispose();line.geometry=routeRibbon(candidates[key].plan.points,Boolean(i));line.visible=true;});invalidate();},
   clearRoutes:()=>{candidateLines.forEach(line=>line.visible=false);invalidate();},walk:plan=>moveTo(plan.destination,plan)
 });
 const probabilityBytes=new Uint8Array(g.cols*g.rows*4),probabilityTexture=new THREE.DataTexture(probabilityBytes,g.cols,g.rows);
 probabilityTexture.colorSpace=THREE.SRGBColorSpace;probabilityTexture.magFilter=THREE.NearestFilter;probabilityTexture.minFilter=THREE.NearestFilter;
 const probabilityFloor=new THREE.Mesh(floor.geometry.clone(),new THREE.MeshBasicMaterial({map:probabilityTexture,transparent:true,opacity:.82,depthWrite:false,side:THREE.DoubleSide}));
 probabilityFloor.rotation.copy(floor.rotation);probabilityFloor.position.copy(floor.position);probabilityFloor.position.y+=.015;probabilityFloor.renderOrder=5;probabilityFloor.visible=false;probabilityFloor.name='Personal probability map';root.add(probabilityFloor);
 const candidateMarker=new THREE.Group();candidateMarker.name='Suggested location marker';candidateMarker.visible=false;root.add(candidateMarker);
 const candidateRing=new THREE.Mesh(new THREE.RingGeometry(.8,1.25,40),new THREE.MeshBasicMaterial({color:'#7655a2',side:THREE.DoubleSide,depthTest:false}));candidateRing.rotation.x=-Math.PI/2;candidateRing.position.y=.18;candidateRing.renderOrder=14;candidateMarker.add(candidateRing);
 const candidateLabel=labelSprite('MODEL CANDIDATE','#7655a2');candidateLabel.position.y=3.1;labels.push(candidateLabel);candidateMarker.add(candidateLabel);
 let probabilityActive=false;
 const hideSuggestionRoute=()=>{candidateLines.forEach(line=>line.visible=false);invalidate();};
 suggestion=installLocationSuggestion({shell,
   getState:()=>({cohort:isCohort(),time,pending,person:selectedPerson,name:profiles.find(p=>p.id===selectedPerson).name,journey,settings:roomSettings}),
   pause:()=>{analysis.clear();playing=false;last=null;clearPreview();clearExtrema();$('id-route-status').textContent='Location comparison paused · preview a route or press Play to resume.';lastUI=-1;update();invalidate();},request:requestModel,
   showMap:r=>{probabilityBytes.fill(0);for(let j=0;j<r.cells.length;j++){const i=r.cells[j],v=r.probabilities[j];let rgb=[Math.round(48+173*v),Math.round(119+25*v),Math.round(177-114*v)];if(r.support_levels[j]<2){const stripe=(i%g.cols+Math.floor(i/g.cols))%4<2;rgb=rgb.map(c=>Math.round(c*.35+(stripe?150:220)*.65));}probabilityBytes.set([...rgb,230],i*4);}probabilityTexture.needsUpdate=true;probabilityActive=true;probabilityFloor.visible=floor.visible;candidateMarker.visible=Boolean(r.candidate);if(r.candidate)candidateMarker.position.set(r.candidate.position[0],baseY,r.candidate.position[1]);shell.querySelector('.id-legend').hidden=true;invalidate();},
   clearMap:()=>{probabilityActive=false;probabilityFloor.visible=false;candidateMarker.visible=false;shell.querySelector('.id-legend').hidden=false;invalidate();},
   showRoute:plan=>{hideSuggestionRoute();candidateLines[0].geometry.dispose();candidateLines[0].geometry=routeRibbon(plan.points,false);candidateLines[0].visible=true;invalidate();},clearRoute:hideSuggestionRoute,walk:plan=>moveTo(plan.destination,plan)
 });
 $('id-overlay').onclick=()=>{floor.visible=!floor.visible;probabilityFloor.visible=probabilityActive&&floor.visible;$('id-overlay').textContent=floor.visible?'Field on':'Field off';$('id-overlay').setAttribute('aria-pressed',String(floor.visible));invalidate();};
 thermal=installThermalRecommendations({shell,
   getState:()=>({cohort:isCohort(),time,pending,person:selectedPerson,profiles,journeys:peopleJourneys.journeys,settings:roomSettings}),
   pause:()=>{analysis.clear();suggestion.clear();playing=false;last=null;clearPreview();clearExtrema();$('id-route-status').textContent='Settings comparison paused · press Play to resume.';lastUI=-1;update();invalidate();},
   request:requestModel,selectPerson
 });
 function layoutOfficeLabels(){
   const width=renderer.domElement.clientWidth,height=renderer.domElement.clientHeight,mobile=innerWidth<800,occupied=[];
   const canvasRect=renderer.domElement.getBoundingClientRect();
   for(const selector of ['.id-legend','.id-scene-controls','.id-route-controls']){
     const element=shell.querySelector(selector);if(element.hidden)continue;const rect=element.getBoundingClientRect();
     const x=Math.max(0,rect.left-canvasRect.left),y=Math.max(0,rect.top-canvasRect.top),right=Math.min(width,rect.right-canvasRect.left),bottom=Math.min(height,rect.bottom-canvasRect.top);
     if(right>x&&bottom>y)occupied.push({x,y,w:right-x,h:bottom-y});
   }
   camera.updateMatrixWorld();root.updateMatrixWorld(true);
   for(const label of [...labels.filter(l=>!l.userData.person),...labels.filter(l=>l.userData.person)]){
     let visible=true;for(let parent=label;parent;parent=parent.parent)if(!parent.visible)visible=false;
     if(!label.userData.anchor)label.userData.anchor=label.position.clone();
     if(!label.userData.leader){const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(),new THREE.Vector3()]),new THREE.LineBasicMaterial({color:'#425563',transparent:true,opacity:.8,depthTest:false,depthWrite:false}));line.renderOrder=19;line.raycast=()=>{};label.parent.add(line);label.userData.leader=line;}
     const leader=label.userData.leader;leader.visible=false;if(!visible)continue;
     const anchor=label.userData.anchor.clone().applyMatrix4(label.parent.matrixWorld),projected=anchor.clone().project(camera),depth=-anchor.clone().applyMatrix4(camera.matrixWorldInverse).z;
     if(depth<=0)continue;
     const pixelHeight=label.userData.person?(mobile?32:36):(mobile?30:34),pixelWidth=pixelHeight/label.userData.aspect;
     const ax=(projected.x+1)*width/2,ay=(1-projected.y)*height/2;
     let best=null;
     // Keep nearby badges apart; leader lines retain the link to their actual anchors.
     for(let ring=0;ring<7&&!best;ring++)for(let row=-ring;row<=ring&&!best;row++)for(let col=-ring;col<=ring&&!best;col++){
       if(Math.max(Math.abs(row),Math.abs(col))!==ring)continue;
       const x=Math.max(pixelWidth/2+4,Math.min(width-pixelWidth/2-4,ax+col*(pixelWidth+5))),y=Math.max(pixelHeight/2+4,Math.min(height-pixelHeight/2-4,ay+row*(pixelHeight+5)));
       const box={x:x-pixelWidth/2,y:y-pixelHeight/2,w:pixelWidth,h:pixelHeight};
       if(!occupied.some(b=>box.x<b.x+b.w+4&&box.x+box.w+4>b.x&&box.y<b.y+b.h+4&&box.y+box.h+4>b.y))best={x,y,box};
     }
     best=best||{x:ax,y:ay,box:{x:ax-pixelWidth/2,y:ay-pixelHeight/2,w:pixelWidth,h:pixelHeight}};occupied.push(best.box);
     const world=new THREE.Vector3(best.x/width*2-1,1-best.y/height*2,projected.z).unproject(camera),parentScale=label.parent.getWorldScale(new THREE.Vector3()),worldHeight=2*Math.tan(THREE.MathUtils.degToRad(camera.fov/2))*depth*pixelHeight/height;
     label.position.copy(label.parent.worldToLocal(world));label.scale.set(worldHeight/label.userData.aspect/parentScale.x,worldHeight/parentScale.y,1);
     label.userData.screenBox=best.box;
     if(Math.hypot(best.x-ax,best.y-ay)>5){const a=label.userData.anchor,b=label.position,positions=leader.geometry.attributes.position;positions.setXYZ(0,a.x,a.y,a.z);positions.setXYZ(1,b.x,b.y,b.z);positions.needsUpdate=true;leader.geometry.computeBoundingSphere();leader.visible=true;}
   }
 }
 window.addEventListener('resize',layout);layout();roomView();changeField('temperature');resetJourney();
 return {env,recording:rec,person,root,get time(){return time;},get playing(){return playing;},get field(){return field;},get position(){return person.position.toArray();},get journey(){return journey;},get mode(){return mode;},get people(){return profiles;},get peoplePredictions(){return peoplePredictions;},get peopleJourneys(){return peopleJourneys;},get selectedPerson(){return selectedPerson;},get previewPeople(){return previewPeople;},peopleActors,selectPerson,get analysis(){return analysis;},get suggestion(){return suggestion;},get thermal(){return thermal;},get pending(){return pending;},get roomSettings(){return {...roomSettings};},get preview(){return preview;},get previewBusy(){return previewBusy;},get extrema(){return extrema;},get extremaBusy(){return extremaBusy;},extremaGroup,moveTo,stopRest,seek,
   tick(now){if(last===null)last=now;const dt=Math.min(.25,Math.max(0,(now-last)/1000));last=now;if(playing){if(isLive()){const wasWalking=journey.activity==='Walking';const moving=isCohort()?peopleJourneys:journey;moving.advance(dt*speed);time=moving.time;if(wasWalking&&journey.activity==='Resting')$('id-route-status').textContent='Arrived and resting. Click an open floor area to walk again.';if(journey.waiting&&!pending&&!modelError)predictJourney();if(time===1800&&!journey.waiting)playing=false;}else{time=advanceClock(time,dt,speed,1800);if(time===1800)playing=false;}update();invalidate();}
    layoutOfficeLabels();
    return playing;}};
}

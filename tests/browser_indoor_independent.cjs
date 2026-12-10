const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CANOPY_BROWSER_PATH,headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));await page.goto((process.env.INDOOR_URL||'http://127.0.0.1:8837/'));await page.waitForFunction(()=>window.canopyIndoorDemo,{timeout:60000});
  const snapshot=()=>page.evaluate(()=>Object.fromEntries(Object.entries(canopyIndoorDemo.peopleJourneys.journeys).map(([id,j])=>[id,{position:j.position.slice(),route:j.route.map(p=>p.slice()),activity:j.activity,time:j.time,features:j.features}])));
  const pause=async()=>{if(await page.evaluate(()=>canopyIndoorDemo.playing))await page.click('#id-play');};
  const advance=async seconds=>{await pause();await page.evaluate(seconds=>{const d=canopyIndoorDemo;d.peopleJourneys.advance(seconds);document.querySelector('#id-play').click();d.tick(performance.now()+10);document.querySelector('#id-play').click();},seconds);};
  const floorClick=async index=>{
   const point=await page.evaluate(index=>{const d=canopyIndoorDemo,v=d.person.position.clone(),p=d.env.stops[index].position;v.set(p[0],v.y+.13,p[1]).project(viewer.camera);const r=viewer.renderer.domElement.getBoundingClientRect();return {x:r.left+(v.x+1)*r.width/2,y:r.top+(1-v.y)*r.height/2};},index);
   await page.mouse.click(point.x,point.y);
  };
  const initial=await snapshot();await floorClick(1);await pause();
  assert((await snapshot()).a.route.length>0);for(const id of ['b','c','d','e','f'])assert.deepEqual((await snapshot())[id].position,initial[id].position);
  await advance(15);const aMoved=await snapshot();assert.notDeepEqual(aMoved.a.position,initial.a.position);
  await page.click('[data-person="b"]');assert.equal(await page.evaluate(()=>canopyIndoorDemo.selectedPerson),'b');
  await page.selectOption('#id-destination','2');await pause();
  assert((await snapshot()).a.route.length>0);assert((await snapshot()).b.route.length>0);
  await advance(15);const bothMoved=await snapshot();assert.notDeepEqual(bothMoved.a.position,aMoved.a.position);assert.notDeepEqual(bothMoved.b.position,initial.b.position);
  for(const id of ['c','d','e','f'])assert.deepEqual(bothMoved[id].position,initial[id].position);
  // Pick A by its actual scene marker, without changing either route.
  const marker=await page.evaluate(()=>{const actor=canopyIndoorDemo.peopleActors[0],label=actor.children.find(c=>c.isSprite),v=label.getWorldPosition(actor.position.clone()).project(viewer.camera),r=viewer.renderer.domElement.getBoundingClientRect();return {x:r.left+(v.x+1)*r.width/2,y:r.top+(1-v.y)*r.height/2};});
  await page.mouse.click(marker.x,marker.y);assert.equal(await page.evaluate(()=>canopyIndoorDemo.selectedPerson),'a');
  assert.deepEqual((await snapshot()).a.route,bothMoved.a.route);
  await page.click('#id-rest');await pause();const stopped=await snapshot();assert.equal(stopped.a.activity,'Resting');assert.equal(stopped.b.activity,'Walking');
  await advance(10);const afterRest=await snapshot();assert.deepEqual(afterRest.a.position,stopped.a.position);assert.notDeepEqual(afterRest.b.position,stopped.b.position);
  await page.click('[data-person="e"]');await page.selectOption('#id-destination','2');await pause();
  await page.click('[data-person="f"]');await page.selectOption('#id-destination','1');await pause();
  const newPeopleStart=await snapshot();await advance(10);const newPeopleMoved=await snapshot();
  for(const id of ['e','f'])assert.notDeepEqual(newPeopleMoved[id].position,newPeopleStart[id].position);
  assert.deepEqual(newPeopleMoved.a.position,stopped.a.position);
  await page.click('[data-person="a"]');
  // Preview payloads must contain each person's own partial exposure and activity.
  let previewRequest;page.on('request',r=>{if(r.url().endsWith('/api/indoor/predict'))previewRequest=r.postDataJSON();});
  const before=await page.evaluate(()=>JSON.stringify(canopyIndoorDemo.peoplePredictions));
  await page.locator('#id-room-temperature').fill('4');await page.waitForFunction(()=>canopyIndoorDemo.previewPeople&&!canopyIndoorDemo.previewBusy,{timeout:60000});
  assert.equal(Object.keys(previewRequest.person_features).length,6);
  assert.notDeepEqual(previewRequest.person_features.a,previewRequest.person_features.b);
  assert.equal(await page.evaluate(()=>JSON.stringify(canopyIndoorDemo.peoplePredictions)),before);
  await page.locator('#id-preview-close').click();
  await advance(300);await page.waitForFunction(()=>canopyIndoorDemo.peoplePredictions.a.length===2&&!canopyIndoorDemo.pending,{timeout:60000});
  const atBoundary=await snapshot();for(const j of Object.values(atBoundary))assert.equal(j.time,300);
  assert.notDeepEqual(atBoundary.a.features,atBoundary.b.features);assert.equal(atBoundary.c.features[0][4],0);
  // Switch during a pending inference: every trajectory must still receive its result.
  let release;const gate=new Promise(r=>release=r);
  await page.route('**/api/indoor/predict',async route=>{await gate;await route.continue();});
  await advance(300);await page.waitForFunction(()=>canopyIndoorDemo.pending);
  await page.click('[data-person="d"]');release();await page.waitForFunction(()=>!canopyIndoorDemo.pending&&canopyIndoorDemo.peoplePredictions.d.length===3,{timeout:60000});
  await page.unroute('**/api/indoor/predict');
  assert(await page.evaluate(()=>Object.values(canopyIndoorDemo.peoplePredictions).every(p=>p.length===3)));
  assert.equal(await page.evaluate(()=>canopyIndoorDemo.journey===canopyIndoorDemo.peopleJourneys.journeys.d),true);
  await page.screenshot({path:'test-output/independent-desktop.png'});
  await page.click('#id-find-extrema');await page.waitForFunction(()=>canopyIndoorDemo.extrema?.person==='d'&&!canopyIndoorDemo.extremaBusy,{timeout:60000});
  assert.equal(await page.evaluate(()=>canopyIndoorDemo.extrema.from),600);
  await page.click('#id-extrema-hide');await page.setViewportSize({width:390,height:844});await page.locator('#id-people-panel').scrollIntoViewIfNeeded();
  await page.screenshot({path:'test-output/independent-mobile.png'});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.click('#id-restart');const reset=await snapshot();for(const id of ['a','b','c','d','e','f']){assert.deepEqual(reset[id].position,initial[id].position);assert.equal(reset[id].time,0);assert.equal(reset[id].route.length,0);}
  assert.deepEqual(errors,[]);fs.writeFileSync('test-output/independent-validation.json',JSON.stringify({passed:true,initial,atBoundary,errors},null,2));
  console.log('PASS independent click movement, scene selection, stop/rest, per-person inputs, pending selection, extrema, mobile and reset');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

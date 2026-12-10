const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict'),fs=require('node:fs');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CANOPY_BROWSER_PATH,headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],results=[];
  page.on('pageerror',e=>errors.push(e.message));await page.goto((process.env.INDOOR_URL||'http://127.0.0.1:8837/'));await page.waitForFunction(()=>window.canopyIndoorDemo,{timeout:60000});
  const snap=()=>page.evaluate(()=>JSON.stringify(canopyIndoorDemo.peopleJourneys.features));const initial=await snap();
  const wait=async id=>page.waitForFunction(id=>canopyIndoorDemo.suggestion.result?.person===id&&!canopyIndoorDemo.suggestion.busy,id,{timeout:60000});
  for(const id of 'abcdef'){
   await page.click(`[data-person="${id}"]`);await page.click('#id-suggest');await wait(id);
   const r=await page.evaluate(()=>canopyIndoorDemo.suggestion.result);
   assert.equal(r.cells.length,r.evaluated);assert(r.candidate);assert.equal(r.candidate.support.level,2);
   assert.equal(await page.locator('[data-density]').count(),2);assert.equal(await snap(),initial);
   assert.equal(await page.evaluate(()=>canopyIndoorDemo.playing),false);
   results.push({person:id,mean:r.current.mean,probability:r.current.outside,candidateProbability:r.candidate.outside,clearAdvantage:r.clear_advantage,eligible:r.eligible});
  }
  assert.equal(new Set(results.map(r=>r.mean)).size,6);
  await page.selectOption('#id-suggestion-activity','Walking');await page.waitForFunction(()=>canopyIndoorDemo.suggestion.result?.activity==='Walking'&&!canopyIndoorDemo.suggestion.busy,{timeout:60000});
  await page.locator('#id-suggestion-width').fill('1.5');await page.click('#id-suggestion-refresh');await page.waitForFunction(()=>canopyIndoorDemo.suggestion.result?.half_width===1.5&&!canopyIndoorDemo.suggestion.busy,{timeout:60000});
  await page.uncheck('#id-suggestion-support');await page.waitForFunction(()=>canopyIndoorDemo.suggestion.result?.supported_only===false&&!canopyIndoorDemo.suggestion.busy,{timeout:60000});
  assert(await page.evaluate(()=>canopyIndoorDemo.suggestion.result.eligible===canopyIndoorDemo.suggestion.result.evaluated));
  // Slider changes refresh the open suggestion and discard the old route/map.
  await page.locator('#id-room-temperature').fill('2');await page.waitForFunction(()=>canopyIndoorDemo.suggestion.result?.current.environment.temperature===canopyIndoorDemo.journey.snapshot().environment.temperature&&!canopyIndoorDemo.suggestion.busy,{timeout:60000});
  await page.click('[data-person="a"]');await wait('a');
  await page.selectOption('#id-suggestion-activity','Resting');await page.waitForFunction(()=>canopyIndoorDemo.suggestion.result?.activity==='Resting'&&!canopyIndoorDemo.suggestion.busy,{timeout:60000});
  // Pause at a non-integer partial-bin time, preserving a pre-existing route for B.
  await page.click('#id-suggestion-close');await page.evaluate(()=>{const d=canopyIndoorDemo;d.peopleJourneys.journeys.b.moveTo(d.env.stops[1].position);d.peopleJourneys.advance(37.25);document.querySelector('#id-play').click();d.tick(performance.now()+1);document.querySelector('#id-play').click();});
  const before=await snap();await page.click('#id-suggest');await wait('a');assert.equal(await snap(),before);
  await page.locator('#id-suggestion-panel').evaluate(el=>el.scrollIntoView({block:'start'}));await page.screenshot({path:'test-output/suggested-location-desktop.png'});
  await page.click('#id-suggestion-preview');await page.waitForFunction(()=>canopyIndoorDemo.suggestion.route&&!canopyIndoorDemo.suggestion.busy,{timeout:60000});
  const route=await page.evaluate(()=>canopyIndoorDemo.suggestion.route);assert.equal(route.person,'a');assert.equal(route.stay.seconds,route.move.seconds);assert.equal(await snap(),before);
  await page.screenshot({path:'test-output/suggested-location-route.png'});
  const bRoute=await page.evaluate(()=>canopyIndoorDemo.peopleJourneys.journeys.b.route);
  await page.evaluate(()=>{document.querySelector('#id-suggestion-walk').click();document.querySelector('#id-play').click();});
  assert.deepEqual(await page.evaluate(()=>canopyIndoorDemo.journey.route),route.move.plan.points.slice(1));assert.deepEqual(await page.evaluate(()=>canopyIndoorDemo.peopleJourneys.journeys.b.route),bRoute);
  while(await page.evaluate(()=>canopyIndoorDemo.time)<route.seconds){
   await page.evaluate(()=>{const d=canopyIndoorDemo;d.peopleJourneys.advance(300);document.querySelector('#id-play').click();d.tick(performance.now()+1);document.querySelector('#id-play').click();});
   await page.waitForFunction(()=>!canopyIndoorDemo.pending&&!canopyIndoorDemo.journey.waiting,{timeout:60000});
  }
  const actual=await page.evaluate(()=>canopyIndoorDemo.journey.predictions.at(-1).breathing);assert(Math.abs(actual-route.result.variants.move.mean)<1e-5);
  await page.click('#id-restart');
  // Delay a request and switch person: its result must never overwrite the new selection.
  let release;const gate=new Promise(r=>release=r);let held=false;
  await page.route('**/api/indoor/suggest',async r=>{if(!held){held=true;await gate;}await r.continue();});
  await page.click('#id-suggest');await page.waitForFunction(()=>canopyIndoorDemo.suggestion.busy);await page.click('[data-person="c"]');release();await wait('c');await page.unroute('**/api/indoor/suggest');
  assert((await page.locator('#id-suggestion-title').textContent()).includes('Person C'));
  // Error and retry keep live state intact.
  await page.route('**/api/indoor/suggest',r=>r.fulfill({status:503,contentType:'application/json',body:'{"error":"test unavailable"}'}));
  await page.click('#id-suggestion-refresh');await page.waitForFunction(()=>document.querySelector('#id-suggestion-status').textContent.startsWith('Suggestion unavailable'));
  await page.unroute('**/api/indoor/suggest');await page.click('#id-suggestion-refresh');await wait('c');
  await page.setViewportSize({width:390,height:844});await page.locator('#id-suggestion-panel').evaluate(el=>el.scrollIntoView({block:'start'}));
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  const bounds=await page.evaluate(()=>({controls:document.querySelector('.id-route-controls').getBoundingClientRect().bottom,canvas:viewer.renderer.domElement.getBoundingClientRect().top,panel:document.querySelector('.id-panel').getBoundingClientRect().top,canvasBottom:viewer.renderer.domElement.getBoundingClientRect().bottom}));
  assert(bounds.controls<bounds.canvas);assert(bounds.panel>bounds.canvasBottom);
  await page.screenshot({path:'test-output/suggested-location-mobile.png'});
  await page.selectOption('#id-mode','interactive');assert(await page.locator('#id-suggest').isDisabled());assert.equal(await page.locator('#id-suggestion-panel').isVisible(),false);
  assert.deepEqual(errors,[]);fs.writeFileSync('test-output/suggested-location-validation.json',JSON.stringify({results,actualRouteMean:actual,forecastRouteMean:route.result.variants.move.mean,bounds,errors},null,2));
  console.log('PASS suggestions: all six distributions, activity/band/support controls, partial history, adopted route, stale request, retry, mobile.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

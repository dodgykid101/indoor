const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict'),fs=require('node:fs');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CANOPY_BROWSER_PATH,headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],results=[];
  page.on('pageerror',e=>errors.push(e.message));await page.goto((process.env.INDOOR_URL||'http://127.0.0.1:8837/'));await page.waitForFunction(()=>window.canopyIndoorDemo,{timeout:60000});
  const snap=()=>page.evaluate(()=>JSON.stringify(canopyIndoorDemo.peopleJourneys.features));
  const original=await snap();
  for(const id of 'abcdef'){
   await page.click(`[data-person="${id}"]`);await page.click('#id-response');
   await page.waitForFunction(id=>canopyIndoorDemo.analysis.surface?.person===id&&!canopyIndoorDemo.analysis.busy,id,{timeout:60000});
   assert.equal(await page.locator('[data-response-cell]').count(),273);assert.equal(await page.evaluate(()=>canopyIndoorDemo.playing),false);
   const resting=await page.locator('#id-response-sensitivity').textContent();await page.selectOption('#id-response-activity','Walking');
   assert((await page.locator('#id-response-held').textContent()).startsWith('Walking.'));
   results.push({id,resting,walking:await page.locator('#id-response-sensitivity').textContent()});
   await page.selectOption('#id-response-activity','Resting');
  }
  assert.equal(await snap(),original);
  await page.locator('#id-room-temperature').fill('4');
  await page.waitForFunction(()=>canopyIndoorDemo.analysis.surface?.environment.temperature===canopyIndoorDemo.journey.snapshot().environment.temperature&&!canopyIndoorDemo.analysis.busy,{timeout:60000});
  await page.click('[data-person="a"]');await page.waitForFunction(()=>canopyIndoorDemo.analysis.surface?.person==='a',{timeout:60000});
  await page.locator('#id-analysis-panel').scrollIntoViewIfNeeded();await page.screenshot({path:'test-output/personal-response-desktop.png'});
  await page.click('#id-route-options');await page.selectOption('#id-destination','1');
  await page.waitForFunction(()=>canopyIndoorDemo.analysis.routes&&!canopyIndoorDemo.analysis.busy,{timeout:60000});
  assert.equal(await snap(),original);assert.equal(await page.evaluate(()=>canopyIndoorDemo.playing),false);
  const r=await page.evaluate(()=>canopyIndoorDemo.analysis.routes);assert.equal(r.person,'a');assert(r.lower.travel_pm_exposure<=r.shortest.travel_pm_exposure+1e-7);
  assert(await page.evaluate(()=>canopyIndoorDemo.root.children.filter(x=>x.name.endsWith('candidate')&&x.visible).length===2));
  await page.locator('#id-analysis-panel').scrollIntoViewIfNeeded();await page.screenshot({path:'test-output/route-options-desktop.png'});
  await page.evaluate(()=>{document.querySelector('#id-walk-lower').click();document.querySelector('#id-play').click();});
  assert.deepEqual(await page.evaluate(()=>canopyIndoorDemo.journey.route),r.lower.plan.points.slice(1));
  assert(await page.evaluate(()=>Object.values(canopyIndoorDemo.peopleJourneys.journeys).slice(1).every(j=>!j.route.length)));
  // Run the adopted route to the shared forecast horizon and compare real model output.
  while(await page.evaluate(()=>canopyIndoorDemo.time)<r.seconds){
   await page.evaluate(()=>{const d=canopyIndoorDemo;d.peopleJourneys.advance(300);document.querySelector('#id-play').click();d.tick(performance.now()+1);document.querySelector('#id-play').click();});
   await page.waitForFunction(()=>!canopyIndoorDemo.pending&&!canopyIndoorDemo.journey.waiting,{timeout:60000});
  }
  const actual=await page.evaluate(()=>canopyIndoorDemo.journey.predictions.at(-1).breathing);assert(Math.abs(actual-r.forecasts.lower.at(-1).breathing)<1e-4);
  // Every person can preview either route using their own history.
  await page.click('#id-restart');
  for(const id of 'abcdef'){
   await page.click(`[data-person="${id}"]`);await page.click('#id-route-options');await page.selectOption('#id-destination','2');
   await page.waitForFunction(id=>canopyIndoorDemo.analysis.routes?.person===id&&!canopyIndoorDemo.analysis.busy,id,{timeout:60000});
   results.find(x=>x.id===id).routeBreathing=await page.evaluate(()=>canopyIndoorDemo.analysis.routes.forecasts.lower.at(-1).breathing);
  }
  await page.locator('#id-room-humidity').fill('10');assert.equal(await page.locator('#id-analysis-panel').isVisible(),false);
  await page.selectOption('#id-mode','interactive');assert(await page.locator('#id-response').isDisabled());assert(await page.locator('#id-route-options').isDisabled());
  await page.selectOption('#id-mode','cohort');
  // A failed response is visible and can be retried without committing history.
  await page.route('**/api/indoor/response',r=>r.fulfill({status:503,contentType:'application/json',body:'{"error":"test unavailable"}'}));
  await page.click('#id-response');await page.waitForFunction(()=>document.querySelector('#id-analysis-status').textContent.startsWith('Response unavailable'));
  await page.unroute('**/api/indoor/response');await page.click('#id-response');await page.waitForFunction(()=>canopyIndoorDemo.analysis.surface,{timeout:60000});
  await page.setViewportSize({width:390,height:844});await page.locator('#id-analysis-panel').scrollIntoViewIfNeeded();
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  const bounds=await page.evaluate(()=>({controls:document.querySelector('.id-route-controls').getBoundingClientRect().bottom,canvas:viewer.renderer.domElement.getBoundingClientRect().top}));
  assert(bounds.controls<=bounds.canvas,JSON.stringify(bounds));
  await page.screenshot({path:'test-output/personal-response-mobile.png'});
  assert.deepEqual(errors,[]);fs.writeFileSync('test-output/personal-analysis-validation.json',JSON.stringify({results,actualRouteBreathing:actual,forecastRouteBreathing:r.forecasts.lower.at(-1).breathing,bounds,errors},null,2));
  console.log('PASS: all six response surfaces and route previews, real route forecast, slider/selection refresh, retry, mobile.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

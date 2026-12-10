const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const out=path.resolve('test-output');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CANOPY_BROWSER_PATH,headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));await page.goto((process.env.INDOOR_URL||'http://127.0.0.1:8837/'));await page.waitForFunction(()=>window.canopyIndoorDemo);
  await page.selectOption('#id-mode','interactive');
  const predictions=await page.evaluate(()=>canopyIndoorDemo.journey.predictions);
  await page.locator('#id-room-temperature').focus();await page.locator('#id-room-temperature').press('End');
  await page.waitForFunction(()=>canopyIndoorDemo.preview&&!canopyIndoorDemo.previewBusy,{timeout:60000});
  const first=await page.evaluate(()=>canopyIndoorDemo.preview);
  assert.equal(first.seconds,300);assert.equal(await page.evaluate(()=>canopyIndoorDemo.time),0);
  assert.equal(await page.locator('#id-br').textContent(),first.breathing.toFixed(2));
  assert.equal(await page.locator('#id-br-kind').textContent(),'what-if preview');
  assert.deepEqual(await page.evaluate(()=>canopyIndoorDemo.journey.predictions),predictions);
  assert.equal(await page.locator('#id-breath-chart [data-model-sample]').count(),2);
  const warmStart=Date.now();
  await page.locator('#id-room-humidity').focus();await page.locator('#id-room-humidity').press('End');
  await page.waitForFunction(old=>canopyIndoorDemo.preview&&!canopyIndoorDemo.previewBusy&&canopyIndoorDemo.preview.breathing!==old,first.breathing,{timeout:15000});
  const warmLatencyMs=Date.now()-warmStart,second=await page.evaluate(()=>canopyIndoorDemo.preview);
  await page.screenshot({path:path.join(out,'preview-desktop.png')});
  // Rapid successive inputs must settle on the last value, with no hypothetical samples recorded.
  await page.locator('#id-room-pm25').focus();await page.locator('#id-room-pm25').press('End');await page.locator('#id-room-pm25').press('Home');
  await page.waitForFunction(()=>canopyIndoorDemo.preview&&!canopyIndoorDemo.previewBusy);
  const finalInputs=await page.evaluate(()=>canopyIndoorDemo.journey.previewFeatures());
  const exact=await page.request.post(new URL('/api/indoor/predict',process.env.INDOOR_URL||'http://127.0.0.1:8837/').href,{headers:{Origin:new URL(process.env.INDOOR_URL||'http://127.0.0.1:8837/').origin},data:{features:finalInputs.features}});
  assert.equal(exact.status(),200);const expected=await exact.json();
  assert(Math.abs((await page.evaluate(()=>canopyIndoorDemo.preview.breathing))-expected.predictions.at(-1).breathing)<1e-8);
  assert.equal(await page.evaluate(()=>canopyIndoorDemo.journey.features.length),0);
  const duringDrag=[];
  for(let i=0;i<14;i++){
   await page.locator('#id-room-pm25').press('ArrowRight');await page.waitForTimeout(35);
   duringDrag.push(await page.evaluate(()=>canopyIndoorDemo.preview?.breathing));
  }
  assert(new Set(duringDrag.filter(Number.isFinite)).size>1,'preview should update during continuous adjustment');
  await page.waitForFunction(()=>canopyIndoorDemo.preview&&!canopyIndoorDemo.previewBusy);
  await page.click('#id-play');assert.equal(await page.evaluate(()=>canopyIndoorDemo.preview),null);await page.click('#id-play');
  assert((await page.evaluate(()=>canopyIndoorDemo.time))>0);
  // Slider input pauses an already-playing journey and allows a forecast without advancing it.
  await page.click('#id-play');await page.locator('#id-room-temperature').focus();await page.locator('#id-room-temperature').press('Home');
  assert.equal(await page.evaluate(()=>canopyIndoorDemo.playing),false);const paused=await page.evaluate(()=>canopyIndoorDemo.time);
  await page.waitForFunction(()=>canopyIndoorDemo.preview&&!canopyIndoorDemo.previewBusy);assert.equal(await page.evaluate(()=>canopyIndoorDemo.time),paused);
  await page.click('#id-preview-close');assert.equal(await page.evaluate(()=>canopyIndoorDemo.preview),null);
  // A stale response from before restart must never take over the new circle.
  let release;const delayed=new Promise(r=>release=r);
  await page.route('**/api/indoor/predict',async route=>{await delayed;await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(expected)});});
  await page.locator('#id-room-humidity').focus();await page.locator('#id-room-humidity').press('Home');await page.waitForTimeout(250);
  await page.click('#id-restart');release();await page.waitForTimeout(150);assert.equal(await page.evaluate(()=>canopyIndoorDemo.preview),null);
  await page.unroute('**/api/indoor/predict');
  await page.route('**/api/indoor/predict',route=>route.fulfill({status:503,contentType:'application/json',body:'{"error":"Test unavailable"}'}));
  await page.locator('#id-room-temperature').focus();await page.locator('#id-room-temperature').press('End');
  await page.waitForFunction(()=>document.querySelector('#id-br-kind').textContent==='preview unavailable');
  assert.equal(await page.evaluate(()=>canopyIndoorDemo.journey.predictions.length),1);await page.unroute('**/api/indoor/predict');
  await page.setViewportSize({width:390,height:844});await page.locator('#id-room-temperature').press('Home');
  await page.waitForFunction(()=>canopyIndoorDemo.preview&&!canopyIndoorDemo.previewBusy);
  await page.locator('#id-breath-gauge').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(out,'preview-mobile.png')});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[]);
  fs.writeFileSync(path.join(out,'preview-validation.json'),JSON.stringify({passed:true,warmLatencyMs,first,second,errors},null,2));
  console.log('PASS live previews, isolation, rapid changes, resume, failures and mobile; warm latency '+warmLatencyMs+' ms');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const out=path.resolve('test-output');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CANOPY_BROWSER_PATH,headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000},deviceScaleFactor:1}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto((process.env.INDOOR_URL||'http://127.0.0.1:8837/'),{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.canopyIndoorDemo,{timeout:60000});
  await page.selectOption('#id-mode','interactive');
  assert.equal(await page.evaluate(()=>canopyIndoorDemo.mode),'interactive');
  assert(await page.locator('#id-seek').isDisabled());
  assert.equal(await page.locator('#id-breath-chart [data-model-sample]').count(),2);
  const destination=await page.evaluate(()=>{
   const d=canopyIndoorDemo.env.stops[1].position,p=canopyIndoorDemo.person.position.clone();p.set(d[0],p.y+.13,d[1]).project(viewer.camera);
   const rect=viewer.renderer.domElement.getBoundingClientRect();return {x:rect.left+(p.x+1)*rect.width/2,y:rect.top+(1-p.y)*rect.height/2};
  });
  await page.mouse.click(destination.x,destination.y);
  await page.waitForFunction(()=>canopyIndoorDemo.playing&&canopyIndoorDemo.journey.activity==='Walking');
  await page.click('#id-play');
  const position=await page.evaluate(()=>canopyIndoorDemo.position);
  await page.waitForTimeout(150);assert.deepEqual(await page.evaluate(()=>canopyIndoorDemo.position),position);
  await page.click('#id-rest');assert(await page.evaluate(()=>canopyIndoorDemo.playing));
  const rested=await page.evaluate(()=>canopyIndoorDemo.position);await page.waitForTimeout(150);
  assert.deepEqual(await page.evaluate(()=>canopyIndoorDemo.position),rested);assert.equal(await page.locator('#id-activity').textContent(),'Resting');
  await page.click('#id-restart');await page.selectOption('#id-speed','60');await page.click('#id-play');
  await page.waitForFunction(()=>canopyIndoorDemo.journey.predictions.length===2,{timeout:60000});
  await page.click('#id-play');
  const resting=await page.evaluate(()=>({features:canopyIndoorDemo.journey.features,predictions:canopyIndoorDemo.journey.predictions}));
  assert.equal(resting.features[0][4],0);
  assert.equal(await page.locator('#id-breath-chart [data-model-sample]').count(),4);
  await page.click('#id-restart');await page.selectOption('#id-destination','1');
  await page.waitForFunction(()=>canopyIndoorDemo.journey.predictions.length===2,{timeout:60000});
  await page.click('#id-play');
  const walked=await page.evaluate(()=>({features:canopyIndoorDemo.journey.features,predictions:canopyIndoorDemo.journey.predictions}));
  assert(walked.features[0][0]>resting.features[0][0]+20);assert(walked.features[0][4]>0);
  assert(Math.abs(walked.predictions[1].breathing-resting.predictions[1].breathing)>1e-5);
  await page.screenshot({path:path.join(out,'interactive-desktop.png')});
  // An invalid destination leaves the person in place and reports an actionable message.
  const before=await page.evaluate(()=>canopyIndoorDemo.position);
  assert.equal(await page.evaluate(()=>canopyIndoorDemo.moveTo([0,0])),false);
  assert.deepEqual(await page.evaluate(()=>canopyIndoorDemo.position),before);
  // Server rejects non-local origins and malformed bins, rather than launching inference.
  const denied=await page.request.post(new URL('/api/indoor/predict',process.env.INDOOR_URL||'http://127.0.0.1:8837/').href,{headers:{Origin:'https://example.com'},data:{features:resting.features}});
  assert.equal(denied.status(),403);
  const malformed=await page.request.post(new URL('/api/indoor/predict',process.env.INDOOR_URL||'http://127.0.0.1:8837/').href,{headers:{Origin:new URL(process.env.INDOOR_URL||'http://127.0.0.1:8837/').origin},data:{features:[]}});
  assert.equal(malformed.status(),400);
  const original=await page.evaluate(()=>canopyIndoorDemo.recording);
  const full=await page.request.post(new URL('/api/indoor/predict',process.env.INDOOR_URL||'http://127.0.0.1:8837/').href,{headers:{Origin:new URL(process.env.INDOOR_URL||'http://127.0.0.1:8837/').origin},data:{features:original.features}});
  assert.equal(full.status(),200);const fullResult=await full.json();
  for(let i=0;i<7;i++)assert(Math.abs(fullResult.predictions[i].breathing-original.predictions[i].breathing)<1e-8);
  // A failed update freezes the clock and keeps existing samples; retry remains available.
  await page.click('#id-restart');await page.route('**/api/indoor/predict',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Test model unavailable'})}));
  await page.click('#id-play');await page.locator('#id-retry').waitFor({state:'visible',timeout:30000});
  assert.equal(await page.evaluate(()=>canopyIndoorDemo.time),300);assert.equal(await page.evaluate(()=>canopyIndoorDemo.journey.predictions.length),1);
  await page.unroute('**/api/indoor/predict');await page.click('#id-retry');
  await page.waitForFunction(()=>canopyIndoorDemo.journey.predictions.length===2,{timeout:60000});
  await page.click('#id-play');
  // Restart during an outstanding response cannot insert predictions into the new journey.
  await page.click('#id-restart');let release;
  const delayed=new Promise(resolve=>release=resolve);
  await page.route('**/api/indoor/predict',async route=>{await delayed;try{await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({predictions:walked.predictions,model_sha256:await page.evaluate(()=>canopyIndoorDemo.recording.provenance.model.files['state_cvae.pt'])})});}catch{}});
  await page.click('#id-play');await page.waitForFunction(()=>canopyIndoorDemo.pending,{timeout:30000});
  await page.click('#id-restart');release();await page.waitForTimeout(200);
  assert.equal(await page.evaluate(()=>canopyIndoorDemo.time),0);assert.equal(await page.evaluate(()=>canopyIndoorDemo.journey.predictions.length),1);
  await page.unroute('**/api/indoor/predict');
  await page.setViewportSize({width:390,height:844});await page.waitForTimeout(200);
  await page.screenshot({path:path.join(out,'interactive-mobile.png')});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert(await page.locator('#id-rest').isVisible());assert(await page.locator('#id-restart').isVisible());
  await page.selectOption('#id-destination','2');assert(await page.evaluate(()=>canopyIndoorDemo.playing));await page.click('#id-rest');
  assert.equal(await page.locator('#id-activity').textContent(),'Resting');
  assert.deepEqual(errors,[]);
  fs.writeFileSync(path.join(out,'interactive-validation.json'),JSON.stringify({passed:true,resting,walked,errors,checks:['actual floor click','pause','stop and rest with exposure','route-dependent model output','no future samples','invalid destination','origin and input checks','failure retry','stale response discard','mobile controls']},null,2));
  console.log('PASS interactive route and actual model checks');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

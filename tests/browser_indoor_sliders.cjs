const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const out=path.resolve('test-output');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CANOPY_BROWSER_PATH,headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto((process.env.INDOOR_URL||'http://127.0.0.1:8837/'));await page.waitForFunction(()=>window.canopyIndoorDemo);
  await page.selectOption('#id-mode','interactive');
  await page.selectOption('#id-speed','60');await page.click('#id-play');
  await page.waitForFunction(()=>canopyIndoorDemo.journey.predictions.length===2,{timeout:60000});await page.click('#id-play');
  const baseline=await page.evaluate(()=>({features:canopyIndoorDemo.journey.features,predictions:canopyIndoorDemo.journey.predictions}));
  // Range controls through their keyboard API; each slider selects its map layer.
  await page.locator('#id-room-temperature').focus();await page.locator('#id-room-temperature').press('End');
  assert.equal(await page.locator('#id-temp').textContent(),'26.0');assert.equal(await page.evaluate(()=>canopyIndoorDemo.field),'temperature');
  await page.locator('#id-room-humidity').focus();await page.locator('#id-room-humidity').press('End');
  assert.equal(await page.locator('#id-rh').textContent(),'56.0');assert.equal(await page.evaluate(()=>canopyIndoorDemo.field),'humidity');
  await page.locator('#id-room-pm25').focus();await page.locator('#id-room-pm25').press('End');
  assert.equal(await page.locator('#id-pm').textContent(),'12.0');assert.equal(await page.evaluate(()=>canopyIndoorDemo.field),'pm25');
  assert.deepEqual(await page.evaluate(()=>canopyIndoorDemo.journey.features),baseline.features);
  assert.deepEqual(await page.evaluate(()=>canopyIndoorDemo.journey.predictions),baseline.predictions);
  assert.equal(await page.evaluate(()=>canopyIndoorDemo.playing),false);
  await page.screenshot({path:path.join(out,'sliders-desktop.png')});
  // Restart retains settings, so the same activity can be compared under another room.
  await page.click('#id-restart');assert.equal(await page.locator('#id-room-temperature').inputValue(),'6');
  await page.click('#id-play');await page.waitForFunction(()=>canopyIndoorDemo.journey.predictions.length===2,{timeout:60000});await page.click('#id-play');
  const changed=await page.evaluate(()=>({features:canopyIndoorDemo.journey.features,predictions:canopyIndoorDemo.journey.predictions}));
  assert(Math.abs(changed.features[0][0]-12)<1e-8);assert(Math.abs(changed.features[0][1]-26)<1e-8);assert(Math.abs(changed.features[0][2]-56.0001)<1e-6);
  assert(Math.abs(changed.predictions[1].breathing-baseline.predictions[1].breathing)>1e-5);
  // All three factors independently reach the real model (same activity and random draws).
  const individual=[];
  for(const [index,value] of [[0,12],[1,26],[2,56.0001]]){
   const row=baseline.features[0].slice();row[index]=value;
   const response=await page.request.post(new URL('/api/indoor/predict',process.env.INDOOR_URL||'http://127.0.0.1:8837/').href,{headers:{Origin:new URL(process.env.INDOOR_URL||'http://127.0.0.1:8837/').origin},data:{features:[row]}});
   assert.equal(response.status(),200);const result=await response.json();individual.push({index,value,breathing:result.predictions[1].breathing});
   assert(Math.abs(result.predictions[1].breathing-baseline.predictions[1].breathing)>1e-7);
  }
  await page.click('#id-room-defaults');assert.equal(await page.locator('#id-temp').textContent(),'20.0');
  assert.deepEqual(await page.evaluate(()=>canopyIndoorDemo.journey.features),changed.features);
  await page.selectOption('#id-mode','replay');assert(await page.locator('#id-room-temperature').isDisabled());assert.equal(await page.locator('#id-temp').textContent(),'20.0');
  await page.selectOption('#id-mode','interactive');assert(await page.locator('#id-room-temperature').isEnabled());
  await page.setViewportSize({width:390,height:844});await page.locator('#id-room-temperature').scrollIntoViewIfNeeded();
  await page.locator('#id-room-temperature').focus();await page.locator('#id-room-temperature').press('Home');
  assert.equal(await page.locator('#id-temp').textContent(),'18.0');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.screenshot({path:path.join(out,'sliders-mobile.png')});
  assert.deepEqual(errors,[]);
  fs.writeFileSync(path.join(out,'sliders-validation.json'),JSON.stringify({passed:true,baseline,changed,individual,errors},null,2));
  console.log('PASS sliders, history preservation and actual breathing responses');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

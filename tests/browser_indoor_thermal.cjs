const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict'),fs=require('node:fs');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CANOPY_BROWSER_PATH,headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));await page.goto((process.env.INDOOR_URL||'http://127.0.0.1:8837/'));
  await page.waitForFunction(()=>window.canopyIndoorDemo,{timeout:60000});
  const snapshot=()=>page.evaluate(()=>JSON.stringify(Object.values(canopyIndoorDemo.peopleJourneys.journeys).map(j=>({features:j.features,totals:j.totals,position:j.position,route:j.route}))));
  const before=await snapshot();
  const wait=()=>page.waitForFunction(()=>canopyIndoorDemo.thermal.result&&!canopyIndoorDemo.thermal.busy,null,{timeout:60000});
  await page.click('#id-thermal-calculate');await wait();
  assert.equal(await snapshot(),before);assert.equal(await page.evaluate(()=>canopyIndoorDemo.playing),false);
  const initial=await page.evaluate(()=>canopyIndoorDemo.thermal.result);
  assert.equal(initial.people.length,6);assert.equal(await page.locator('[data-thermal-person]').count(),6);
  assert((await page.locator('#id-thermal-group-value').textContent()).includes(initial.group.temperature+'°C'));
  for(const id of 'abcdef'){
   await page.click(`[data-thermal-person="${id}"] button`);
   assert.equal(await page.evaluate(()=>canopyIndoorDemo.selectedPerson),id);
   assert((await page.locator('#id-thermal-person').textContent()).startsWith('Person '+id.toUpperCase()+':'));
  }
  assert.deepEqual(await page.evaluate(()=>canopyIndoorDemo.thermal.result),initial);
  await page.locator('#id-thermal-panel').scrollIntoViewIfNeeded();await page.screenshot({path:'test-output/thermal-desktop.png'});
  await page.selectOption('#id-thermal-activity','Walking');await wait();
  assert.equal(await page.evaluate(()=>canopyIndoorDemo.thermal.result.activity),'Walking');
  await page.uncheck('#id-thermal-support');await wait();assert.equal(await page.evaluate(()=>canopyIndoorDemo.thermal.result.eligible),273);
  await page.selectOption('#id-thermal-activity','Resting');await wait();await page.check('#id-thermal-support');await wait();
  await page.locator('#id-room-pm25').fill('0');await wait();assert.equal(await page.evaluate(()=>canopyIndoorDemo.thermal.result.pm25),0);
  assert.equal(await snapshot(),before);
  // Invalid input is rejected before worker use.
  assert.equal(await page.evaluate(async()=>{const r=await fetch('/api/indoor/thermal',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});return r.status;}),400);
  // A slow old result cannot overwrite the newer activity choice.
  await page.route('**/api/indoor/thermal',async route=>{const payload=route.request().postDataJSON();const response=await route.fetch();if(payload.scans[0].activity==='Walking')await new Promise(r=>setTimeout(r,900));await route.fulfill({response});});
  await page.selectOption('#id-thermal-activity','Walking');await page.waitForTimeout(100);await page.selectOption('#id-thermal-activity','Resting');await wait();
  assert.equal(await page.evaluate(()=>canopyIndoorDemo.thermal.result.activity),'Resting');await page.unroute('**/api/indoor/thermal');
  await page.route('**/api/indoor/thermal',route=>route.fulfill({status:503,contentType:'application/json',body:'{"error":"test"}'}));
  await page.click('#id-thermal-calculate');await page.waitForFunction(()=>!canopyIndoorDemo.thermal.busy&&document.querySelector('#id-thermal-status').textContent.startsWith('Settings unavailable'));
  assert.equal(await page.locator('#id-thermal-results').isVisible(),false);await page.unroute('**/api/indoor/thermal');await page.click('#id-thermal-calculate');await wait();
  await page.setViewportSize({width:390,height:844});await page.locator('#id-thermal-group-value').scrollIntoViewIfNeeded();
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert(await page.locator('.id-thermal-table').evaluate(el=>el.getBoundingClientRect().right<=innerWidth));
  await page.screenshot({path:'test-output/thermal-mobile.png'});
  // Starting a route invalidates recommendations; new calculations retain partial exposure.
  await page.setViewportSize({width:1440,height:1000});
  await page.selectOption('#id-destination','1');await page.waitForTimeout(150);await page.click('#id-play');
  assert.equal(await page.evaluate(()=>canopyIndoorDemo.thermal.result),null);
  const movingBefore=await snapshot();await page.click('#id-thermal-calculate');await wait();assert.equal(await snapshot(),movingBefore);
  assert(await page.evaluate(()=>canopyIndoorDemo.thermal.result.from_seconds>0));
  await page.selectOption('#id-mode','interactive');assert.equal(await page.locator('#id-thermal-panel').isVisible(),false);
  await page.selectOption('#id-mode','cohort');assert.equal(await page.evaluate(()=>canopyIndoorDemo.thermal.result),null);
  await page.click('#id-thermal-calculate');await wait();
  assert.deepEqual(errors,[]);fs.writeFileSync('test-output/thermal-browser-validation.json',JSON.stringify({initial,errors},null,2));
  console.log('PASS thermal: six people, group compromise, activity/support/PM controls, selection, stale response, retry, mobile, route/history preservation and modes.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

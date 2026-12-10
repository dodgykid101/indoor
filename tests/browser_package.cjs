const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict'),fs=require('node:fs');
(async()=>{
 const base=process.env.INDOOR_URL||'http://127.0.0.1:8837/';
 const browser=await chromium.launch({executablePath:process.env.CANOPY_BROWSER_PATH,headless:true,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],remote=[],failed=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>{const url=new URL(r.request().url());if(url.origin!==new URL(base).origin){remote.push(url.href);return r.abort();}return r.continue();});
  page.on('response',r=>{if(r.status()>=400)failed.push([r.status(),r.url()]);});
  await page.goto(base);await page.waitForFunction(()=>window.canopyIndoorDemo,null,{timeout:60000});
  await page.click('#id-thermal-calculate');await page.waitForFunction(()=>canopyIndoorDemo.thermal.result&&!canopyIndoorDemo.thermal.busy,null,{timeout:60000});
  assert.deepEqual(errors,[]);assert.deepEqual(failed,[]);
  // Some Windows antivirus installations inject this URL into localhost HTML.
  // It is still aborted above: the app must work with every remote request blocked.
  const injected=remote.filter(u=>new URL(u).hostname==='me.kis.v2.scr.kaspersky-labs.com');
  assert.deepEqual(remote.filter(u=>!injected.includes(u)),[]);
  if(injected.length)console.log('Blocked '+injected.length+' antivirus-injected request(s); no app resource depended on them.');
  for(const path of ['/model/src/healthy_route/assets/state_cvae.pt','/server.py','/.git/config','/data/indoor-demo/','/vendor/']){
   assert.equal((await page.request.get(new URL(path,base).href)).status(),404,path);
  }
  const payload=JSON.parse(fs.readFileSync('examples/prediction.json'));
  assert.equal((await page.request.post(new URL('/api/indoor/predict',base).href,{headers:{Origin:'https://example.com'},data:payload})).status(),403);
  assert.equal((await page.request.post(new URL('/api/indoor/predict',base).href,{headers:{Origin:new URL(base).origin},data:{features:[]}})).status(),400);
  const response=await page.request.post(new URL('/api/indoor/predict',base).href,{headers:{Origin:new URL(base).origin},data:payload});
  assert.equal(response.status(),200);const prediction=await response.json();assert.equal(prediction.predictions.length,4);
  console.log('PASS package: local assets/inference with all external requests blocked, source/weights/directory listing inaccessible over HTTP, origin and input checks, prediction API.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

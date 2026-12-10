import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {createInteriorLayer} from './interior.js';
import {installIndoorExposure} from './indoor-exposure.mjs';
const status=document.querySelector('#loading');
try{
 const renderer=new THREE.WebGLRenderer({canvas:document.querySelector('#gl'),antialias:true,powerPreference:'high-performance',logarithmicDepthBuffer:true});
 renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.setSize(innerWidth,innerHeight);
 renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.localClippingEnabled=true;
 renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.05;
 const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(45,innerWidth/innerHeight,.1,3000);
 const controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;controls.dampingFactor=.08;
 scene.add(new THREE.HemisphereLight(0xdfe8f5,0x3b3f46,1.1));
 const sun=new THREE.DirectionalLight(0xfff2e0,2.2);sun.position.set(-1200,2200,1500);scene.add(sun);scene.add(new THREE.AmbientLight(0xffffff,.25));
 const viewer={scene,camera,controls,renderer};window.viewer=viewer;
 let dirty=true;const invalidate=()=>{dirty=true;};controls.addEventListener('change',invalidate);
 const config=await(await fetch('/interior.json')).json();
 const interior=await createInteriorLayer({scene,renderer,config,url:p=>new URL('/'+p,location.origin)});window.ihubInterior=interior;
 const demo=await installIndoorExposure(viewer,{interior,invalidate,recordingBase:new URL('/indoor-demo/',location.origin)});window.canopyIndoorDemo=demo;
 status.hidden=true;
 function animate(now){requestAnimationFrame(animate);const active=demo.tick(now);controls.update();if(dirty||active){renderer.render(scene,camera);dirty=false;}}
 requestAnimationFrame(animate);
}catch(error){status.hidden=false;status.textContent='The indoor demo could not load: '+error.message+'. Check the server terminal, then reload.';console.error(error);}

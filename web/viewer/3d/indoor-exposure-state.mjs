/** Pure playback utilities; values are read from a completed local recording. */
export const FIELD_INFO={
 temperature:{label:'Temperature',unit:'°C',range:[20,34],colors:['#2875b3','#43c7ba','#f6cf69','#e96a45']},
 humidity:{label:'Humidity',unit:'% RH',range:[28,65],colors:['#e4cc94','#8bd4c7','#419fc6','#615ab6']},
 pm25:{label:'PM2.5',unit:'µg/m³',range:[6,100],colors:['#58cbb3','#dbd866','#ee9b3a','#d94947']},
};
export function fieldAt(data,key,x,z){
 const g=data.grid,v=data.fields[key];
 if(!v||!Number.isFinite(x)||!Number.isFinite(z))throw Error('Invalid field sample');
 const c=Math.max(0,Math.min(g.cols-1.001,(x-g.x0)/g.cell_m-.5));
 const r=Math.max(0,Math.min(g.rows-1.001,(z-g.z0)/g.cell_m-.5));
 const j=Math.floor(c),i=Math.floor(r),a=c-j,b=r-i,idx=i*g.cols+j;
 return v[idx]*(1-a)*(1-b)+v[idx+1]*a*(1-b)+v[idx+g.cols]*(1-a)*b+v[idx+g.cols+1]*a*b;
}
export function sampleRecording(recording,time){
 if(!Number.isFinite(time)||time<0||time>recording.duration_s)throw Error('Time outside indoor recording');
 const i=Math.min(recording.trajectory.length-1,Math.floor(time));
 const a=recording.trajectory[i],b=recording.trajectory[Math.min(i+1,recording.trajectory.length-1)],f=time-i;
 const prediction=recording.predictions.findLast(p=>p.seconds<=time);
 const nextPrediction=recording.predictions.find(p=>p.seconds>time)||prediction;
 const fraction=nextPrediction===prediction?0:(time-prediction.seconds)/(nextPrediction.seconds-prediction.seconds);
 // Presentation only: interpolate the completed recording, retaining exact model samples.
 const display={interpolated:fraction>0,from:prediction.seconds,to:nextPrediction.seconds,
   breathing:prediction.breathing+(nextPrediction.breathing-prediction.breathing)*fraction,
   uniform_comparison:prediction.uniform_comparison+(nextPrediction.uniform_comparison-prediction.uniform_comparison)*fraction};
 return {position:a.position.map((v,k)=>v+(b.position[k]-v)*f),activity:a.activity,prediction,display,
   environment:Object.fromEntries(Object.keys(a.environment).map(k=>[k,a.environment[k]+(b.environment[k]-a.environment[k])*f]))};
}
export function validateRecording(env,rec){
 if(env.format!=='canopy-indoor-experiment-v1'||rec.format!=='canopy-indoor-breathing-recording-v1'||!env.synthetic||!rec.synthetic)throw Error('Expected explicit synthetic indoor recording');
 const g=env.grid,n=g.cols*g.rows;
 if(!Number.isInteger(n)||n<1||g.mask.length!==n)throw Error('Invalid field grid');
 for(const key of Object.keys(FIELD_INFO))if(env.fields[key]?.length!==n||!env.fields[key].every(Number.isFinite))throw Error('Incomplete environmental field');
 if(rec.duration_s!==1800||rec.trajectory.length!==1801||rec.predictions.length!==7)throw Error('Incomplete 30-minute recording');
 if(!rec.trajectory.every((r,i)=>r.seconds===i&&r.position.length===2&&r.position.every(Number.isFinite)))throw Error('Invalid trajectory clock');
 if(!rec.predictions.every((r,i)=>r.seconds===i*300&&Number.isFinite(r.breathing)&&r.breathing>0))throw Error('Invalid breathing clock');
 return true;
}
export function advanceClock(time,elapsed,speed,duration){return Math.min(duration,Math.max(0,time+Math.max(0,elapsed)*speed));}

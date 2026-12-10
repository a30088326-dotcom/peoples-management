const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process');
const p=path.resolve(__dirname,'..','..');
const backend=path.join(p,'backend'),frontend=path.join(p,'frontend');
const config=require(path.join(backend,'node_modules','dotenv')).parse(fs.readFileSync(path.join(backend,'.env')));
const db=new URL(config.DATABASE_URL);
if(db.protocol!=='mysql:'||!['127.0.0.1','localhost','[::1]'].includes(db.hostname)||
   !/^\/[a-z][a-z0-9_]*$/i.test(db.pathname)||
   ['/mysql','/information_schema','/performance_schema','/sys'].includes(db.pathname.toLowerCase())){
 console.error('Set DATABASE_URL in backend/.env to a dedicated database on local MySQL.');process.exit(1);
}
if(process.argv.includes('--check-config')) {console.log('Local MySQL configuration validated.'); process.exit(0);}
const api='http://127.0.0.1:3002';
const ui='http://127.0.0.1:5175';
const logs=path.join(process.env.LOCALAPPDATA,'PixelTechIT','PeoplesManagement','RestoredLocal');
fs.mkdirSync(logs,{recursive:true});
async function check(url){
 try{return await fetch(url,{signal:AbortSignal.timeout(1500)});}catch{return null;}
}
async function healthy(){
 const health=await check(api+'/health');
 if(!health?.ok)return false;
 const data=await health.json();
 return data.service==='HR API' && (await check(api+'/api/offboarding/requests'))?.status===401;
}
function launch(name,cwd,args,options){
 const out=fs.openSync(path.join(logs,name+'.log'),'a');
 try{
  const child=spawn(process.execPath,args,{cwd,env:{...process.env,...options},detached:true,windowsHide:true,stdio:['ignore',out,out]});
  child.once('error',()=>{console.error(name+' could not start.');process.exitCode=1;});
  child.unref();
  return child.pid;
 }finally{fs.closeSync(out);}
}
async function waitFor(fn){for(let i=0;i<90;i++){if(await fn())return true;await new Promise(r=>setTimeout(r,500));}return false;}
async function main(){
 if(await check(api+'/health')){
  if(!await healthy())throw Error('Port 3002 is occupied by a different backend.');
 }else{
  launch('backend',backend,['node_modules/tsx/dist/cli.mjs','src/server.ts'],{
   DATABASE_URL:config.DATABASE_URL,DATABASE_PROVIDER:'mysql',PORT:'3002',FRONTEND_URL:ui,HR_BIND_LOOPBACK:'1'
  });
  if(!await waitFor(healthy))throw Error('Correct HR API did not start on port 3002.');
 }
 const index=await check(ui+'/');
 if(index){
  if(!index.ok||!(await index.text()).includes('Peoples Management'))throw Error('Port 5175 is occupied by another app.');
 }else{
  launch('frontend',frontend,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','5175','--strictPort'],{VITE_API_URL:api});
  if(!await waitFor(async()=>(await check(ui+'/'))?.ok))throw Error('Restored frontend did not start on port 5175.');
 }
 console.log('RESTORED LOCAL HR READY: '+ui);
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});

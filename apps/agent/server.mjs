import http from 'node:http';
import {spawn} from 'node:child_process';
import {randomBytes,timingSafeEqual} from 'node:crypto';

const HOST='127.0.0.1';
const PORT=Number(process.env.MIFASK_AGENT_PORT||47821);
const ALLOWED_ORIGIN=process.env.MIFASK_WEB_ORIGIN||'http://localhost:5173';
const ADB=process.env.MIFASK_ADB_PATH||'adb';
const PAIRING_TTL_MS=3*60*1000;
const SESSION_TTL_MS=15*60*1000;
const MAX_BODY=1024;
const MAX_OUTPUT=1024*1024;
const PROTOCOL_VERSION=1;
let pairingCode=randomBytes(5).toString('hex').toUpperCase();
let pairingExpiresAt=Date.now()+PAIRING_TTL_MS;
let pairingAttempts=0;
let sessionToken=null;
let sessionExpiresAt=0;
const requests=new Map();

function safeEqual(a,b){
  try{const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y)}catch{return false}
}
function rateAllowed(key,limit=30,windowMs=60000){
  const now=Date.now();const current=requests.get(key);
  if(!current||now-current.started>windowMs){requests.set(key,{started:now,count:1});return true}
  current.count++;return current.count<=limit;
}
function send(res,status,payload){
  const body=JSON.stringify(payload);
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Length':Buffer.byteLength(body)});
  res.end(body);
}
function readBody(req){
  return new Promise((resolve,reject)=>{
    let body='';let size=0;
    req.on('data',chunk=>{size+=chunk.length;if(size>MAX_BODY){reject(Object.assign(new Error('Request body too large.'),{status:413}));req.destroy();return}body+=chunk.toString('utf8')});
    req.on('end',()=>{try{resolve(body?JSON.parse(body):{})}catch{reject(Object.assign(new Error('Invalid JSON body.'),{status:400}))}});
    req.on('error',reject);
  });
}
function adb(args){
  return new Promise((resolve,reject)=>{
    const child=spawn(ADB,args,{windowsHide:true,shell:false,stdio:['ignore','pipe','pipe']});
    let out='',err='',finished=false;
    const timer=setTimeout(()=>{if(!finished){child.kill();reject(new Error('ADB request timed out.'))}},8000);
    const collect=(target,stream)=>stream.on('data',chunk=>{if(target==='out')out+=chunk;else err+=chunk;if(Buffer.byteLength(out)+Buffer.byteLength(err)>MAX_OUTPUT){child.kill();if(!finished){finished=true;clearTimeout(timer);reject(new Error('ADB response exceeded the size limit.'))}}});
    collect('out',child.stdout);collect('err',child.stderr);
    child.on('error',error=>{if(!finished){finished=true;clearTimeout(timer);reject(error)}});
    child.on('close',code=>{if(!finished){finished=true;clearTimeout(timer);code===0?resolve(out):reject(new Error(err.slice(0,2000)||'ADB exited with code '+code))}});
  });
}
async function listDevices(){
  const output=await adb(['devices','-l']);
  return output.trim().split(/\r?\n/).slice(1).filter(Boolean).slice(0,32).map(line=>{
    const parts=line.trim().split(/\s+/);const serial=parts.shift();const state=parts.shift()||'unknown';
    return {serial,state,model:parts.find(x=>x.startsWith('model:'))?.slice(6),product:parts.find(x=>x.startsWith('product:'))?.slice(8)};
  });
}
function parseProps(raw){
  const props={};for(const line of raw.split(/\r?\n/)){const m=line.match(/^\[([^\]]+)\]: \[(.*)\]$/);if(m)props[m[1]]=m[2]}return props;
}
function parseBattery(raw){
  const pick=k=>raw.split(/\r?\n/).map(line=>line.trim()).find(line=>line.startsWith(k+':'))?.slice(k.length+1).trim();
  const num=v=>{if(v===undefined||v==='')return null;const n=Number(v);return Number.isFinite(n)?n:null};
  const level=num(pick('level')),status=num(pick('status')),tenths=num(pick('temperature'));
  return {level:level!==null&&level>=0&&level<=100?level:null,chargingStatus:({1:'Unknown',2:'Charging',3:'Discharging',4:'Not charging',5:'Full'})[status??0]||'Unknown',temperatureC:tenths!==null&&tenths>0&&tenths<1000?tenths/10:null};
}
function parseStorage(raw){
  const row=raw.trim().split(/\r?\n/).slice(1).find(x=>x.includes('/data'));if(!row)return null;
  const p=row.trim().split(/\s+/);const total=Number(p[1]),used=Number(p[2]),available=Number(p[3]);
  if(!Number.isFinite(total)||total<=0||![used,available].every(Number.isFinite))return null;
  return {totalBytes:total*1024,usedBytes:used*1024,availableBytes:available*1024,usedPercent:Math.round(used/total*100)};
}
async function deviceInfo(serial){
  const devices=await listDevices();const found=devices.find(d=>d.serial===serial);
  if(!found)throw Object.assign(new Error('Device is no longer connected.'),{status:404});
  if(found.state!=='device')throw Object.assign(new Error('Device is not authorised for USB debugging.'),{status:409});
  const [propRaw,batteryRaw,storageRaw,packagesRaw,userPackagesRaw,systemPackagesRaw,metadataRaw]=await Promise.all([
    adb(['-s',serial,'shell','getprop']),adb(['-s',serial,'shell','dumpsys','battery']),adb(['-s',serial,'shell','df','-k','/data']),
    adb(['-s',serial,'shell','pm','list','packages']),adb(['-s',serial,'shell','pm','list','packages','-3']),
    adb(['-s',serial,'shell','pm','list','packages','-s']),adb(['-s',serial,'shell','pm','list','packages','-f','-i','--show-versioncode'])
  ]);
  const p=parseProps(propRaw);
  const parseSet=raw=>new Set(raw.split(/\r?\n/).map(x=>x.trim().replace(/^package:/,'')).filter(Boolean));
  const userPackages=parseSet(userPackagesRaw),systemPackages=parseSet(systemPackagesRaw),metadata=new Map();
  for(const line of metadataRaw.split(/\r?\n/)){
    const clean=line.trim();if(!clean.startsWith('package:'))continue;
    const body=clean.slice(8),split=body.indexOf('=');if(split<0)continue;
    const apkPath=body.slice(0,split),rest=body.slice(split+1),name=rest.split(/\s+/)[0];
    metadata.set(name,{apkPath,installer:rest.match(/\binstaller=([^\s]+)/)?.[1]||null,versionCode:(()=>{const v=rest.match(/\bversionCode:(\d+)/)?.[1];return v?Number(v):null})()});
  }
  const packages=packagesRaw.split(/\r?\n/).map(x=>x.trim().replace(/^package:/,'')).filter(Boolean).sort().slice(0,2000);
  return {protocolVersion:PROTOCOL_VERSION,device:{serial,manufacturer:p['ro.product.manufacturer']||'Unknown',model:p['ro.product.marketname']||p['ro.product.model']||found.model||'Unknown',product:p['ro.build.product']||found.product||'Unknown',androidVersion:p['ro.build.version.release']||'Unknown',sdk:p['ro.build.version.sdk']||'Unknown',build:p['ro.build.display.id']||'Unknown',securityPatch:p['ro.build.version.security_patch']||'Unknown'},battery:parseBattery(batteryRaw),storage:parseStorage(storageRaw),applications:packages.map(packageName=>({packageName,category:userPackages.has(packageName)?'user':systemPackages.has(packageName)?'system':'unknown',...(metadata.get(packageName)||{apkPath:null,installer:null,versionCode:null})})),applicationCount:packages.length,applicationCategories:{user:userPackages.size,system:systemPackages.size,unknown:packages.filter(n=>!userPackages.has(n)&&!systemPackages.has(n)).length},readOnly:true};
}
function originAndHostValid(req){
  const host=req.headers.host;
  const origin=req.headers.origin;
  return host===`${HOST}:${PORT}` && origin===ALLOWED_ORIGIN;
}
function authorised(req){
  const auth=req.headers.authorization||'';
  if(!sessionToken||Date.now()>sessionExpiresAt){sessionToken=null;return false}
  return auth.startsWith('Bearer ')&&safeEqual(auth.slice(7),sessionToken);
}
const server=http.createServer(async(req,res)=>{
  if(req.socket.remoteAddress!=='127.0.0.1'&&req.socket.remoteAddress!=='::ffff:127.0.0.1'){return send(res,403,{error:'Loopback clients only.'})}
  if(!originAndHostValid(req))return send(res,403,{error:'Origin or Host not allowed.'});
  if(!rateAllowed(req.socket.remoteAddress,60))return send(res,429,{error:'Too many requests.'});
  res.setHeader('Access-Control-Allow-Origin',ALLOWED_ORIGIN);
  res.setHeader('Vary','Origin');
  res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type');
  res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS');
  if(req.method==='OPTIONS'){res.writeHead(204);return res.end()}
  const url=new URL(req.url,'http://127.0.0.1');
  if(req.method==='GET'&&url.pathname==='/health')return send(res,200,{ok:true,service:'MIFASK Local Companion',protocolVersion:PROTOCOL_VERSION});
  if(req.method==='POST'&&url.pathname==='/api/pair'){
    if(!rateAllowed('pair:'+req.socket.remoteAddress,8,60000))return send(res,429,{error:'Pairing rate limit exceeded.'});
    try{
      const body=await readBody(req);
      if(pairingAttempts>=5||Date.now()>pairingExpiresAt)return send(res,410,{error:'Pairing code expired. Restart the companion to generate a new code.'});
      pairingAttempts++;
      if(typeof body.code!=='string'||!safeEqual(body.code.trim().toUpperCase(),pairingCode))return send(res,401,{error:'Pairing code not accepted.'});
      pairingCode=null;sessionToken=randomBytes(32).toString('base64url');sessionExpiresAt=Date.now()+SESSION_TTL_MS;
      return send(res,200,{protocolVersion:PROTOCOL_VERSION,token:sessionToken,expiresInSeconds:SESSION_TTL_MS/1000});
    }catch(e){return send(res,e.status||400,{error:e.message||'Pairing failed.'})}
  }
  if(!authorised(req))return send(res,401,{error:'Not paired or session expired. Pair this browser again.'});
  try{
    if(req.method==='GET'&&url.pathname==='/api/devices'){
      const devices=await listDevices();return send(res,200,{protocolVersion:PROTOCOL_VERSION,devices});
    }
    if(req.method==='GET'&&url.pathname==='/api/device-info'){
      const serial=url.searchParams.get('serial')||'';
      if(!serial||serial.length>256||/[\r\n\0]/.test(serial))return send(res,400,{error:'A valid device serial is required.'});
      const info=await deviceInfo(serial);return send(res,200,info);
    }
    return send(res,404,{error:'Not found.'});
  }catch(e){return send(res,e.status||503,{error:e instanceof Error?e.message:'ADB request failed'})}
});
server.listen(PORT,HOST,()=>{
  console.log(`MIFASK Local Companion listening at http://${HOST}:${PORT}`);
  console.log('Allowed browser origin: '+ALLOWED_ORIGIN);
  console.log('One-time pairing code (valid for 3 minutes; 5 attempts): '+pairingCode);
  console.log('Paired sessions expire after 15 minutes. Restart to issue a new pairing code.');
  console.log('Read-only ADB discovery and device inspection only; no write operations are exposed.');
});

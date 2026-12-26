import {dotnet} from './_framework/dotnet.js';
import {unpackFrame,rules,commandBase,blocked,storyCode,sameScene} from './link-rules.js';
let api,last,linked=false;
const submitted=new Set();
const status=text=>postMessage({status:text});
const stamps=new Map(),slots=new Map();
let hydrated=0;
function readSlot(path){
 const file=slots.get(path);
 if(!file)return new Uint8Array();
 hydrated++;
 return new Uint8Array(new FileReaderSync().readAsArrayBuffer(file));
}
async function restore(path,data){
 if(data instanceof Blob){
   // Slot menus only inspect the ERA header, game id, version and description.
   if(data.size>16384&&typeof FileReaderSync==='function'&&/^sav\/save\d+\.sav$/.test(path)){
     const prefix=await data.slice(0,16384).arrayBuffer(),v=new DataView(prefix);
     let pos=33+v.getUint32(12,true)*4,length=0,shift=0;
     if(v.getUint32(0)===0x89455241&&v.getUint32(8,true)===1808&&pos<16379){
       for(let i=0;i<5;i++){
        const b=v.getUint8(pos++);length+=(b&127)*2**shift;shift+=7;
        if(b<128){
         if(pos+length<=16384){
           slots.set(path,data);api.Restore(path,new Uint8Array(prefix));return;
         }
         break;
        }
       }
     }
   }
   data=await data.arrayBuffer();
 }
 api.Restore(path,new Uint8Array(data));
}
function listing(){
 return new Map(api.ListFiles().split('\n').filter(Boolean).map(line=>{
  const [key,time]=line.split('\t');return [key,time];
 }));
}
async function load(bytes,saves,fonts){
 linked=bytes.byteLength>=15&&new TextDecoder().decode(bytes.slice(-15))==='WebERA-story-v1';
 status('启动 WebAssembly');
 const runtime=await dotnet.withConfigSrc(new URL('./_framework/blazor.boot.json',self.location.href).href).create();
 runtime.setModuleImports('webera-saves',{readSlot});
 const exports=await runtime.getAssemblyExports('WebERA.dll');
 api=exports.EngineBridge;
 status('读取剧本和角色数据');
 api.Mount(new Uint8Array(bytes));
 api.SetFontNames((fonts||[]).join('\n'));
 for(const [name,data] of saves||[])await restore(name,data);
 for(const [k,v] of listing())stamps.set(k,v);
 status('执行标题脚本');
 return api.Boot();
}
onmessage=async({data})=>{
 try{
  const ticket=data.type==='settle'?data.ticket:null;
  let rule;
  if(data.type==='settle'){
    const state=last?.roomState;
    rule=rules.find(r=>r.code===data.code);
    if(!linked||!rule||!state||!sameScene(state,data.before)||last.revision!==data.revision||
       blocked(state,rule)||typeof ticket!=='string'||!/^[a-f0-9]{32}$/.test(ticket)||submitted.has(ticket)){
      postMessage({rejected:true,ticket});return;
    }
    submitted.add(ticket);
    data.input=String(storyCode(state,rule));
  }else if(linked&&last?.roomState&&Number(data.input)>commandBase&&Number(data.input)<commandBase+1000000){
    postMessage({rejected:true});return;
  }
  const json=data.type==='boot'?await load(data.bytes,data.saves,data.fonts):
    data.type==='advance'?api.Advance(data.revision):api.Submit(data.revision,data.input??'',!!data.timer,data.x??0,data.y??0,data.button??0);
  const changes=[],entries=listing();
  for(const [path,stamp] of entries){
   if(stamps.get(path)!==stamp){slots.delete(path);changes.push([path,api.ReadFile(path).slice().buffer]);stamps.set(path,stamp)}
  }
  for(const path of stamps.keys())if(!entries.has(path)){slots.delete(path);changes.push([path,null]);stamps.delete(path)}
  const frame=JSON.parse(json);
  const receipt=linked?unpackFrame(frame):undefined;
  const result={frame,changes,deferred:slots.size,hydrated};
  if(ticket){
    result.ticket=ticket;
    if(receipt?.line>last.lastLine&&receipt.target===data.before.target&&receipt.code===rule.code&&frame.revision!==data.revision&&
       receipt.minute===data.before.minute+rule.minutes&&receipt.health===data.before.health-rule.cost&&
       receipt.affinity===Math.min(999999,Math.max(0,data.before.affinity+rule.bond))&&receipt.ok===1){
      result.receipt=receipt;
    }
  }
  last={revision:frame.revision,roomState:frame.roomState,lastLine:frame.lines.at(-1)?.id??-1};
  postMessage(result,changes.map(c=>c[1]).filter(Boolean));
 }catch(e){postMessage({error:String(e)+'\n'+(e.stack??'')})}
};

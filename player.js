import {backup} from './backup.js';
import * as db from './library.js';
import {showMedia,disconnect} from './media.js';
import {render} from './render.js';
const el=id=>document.getElementById(id);
let game,worker,frame,grid=false,expanded=false,timer,busy=false,uncommitted,op=0;
const status=t=>el('progress').textContent=t;
function problem(e){
 el('error').textContent=e?.name==='QuotaExceededError'?'本机空间不足，请导出存档并清理旧资源。':e?.message??String(e);
}
function run(fn){return async(...args)=>{
 try{el('error').textContent='';await fn(...args)}
 catch(e){problem(e)}
}}
function select(id,fn){
 el(id).onchange=run(async e=>{
  const files=Array.from(e.target.files);e.target.value='';
  if(!files.length||busy||worker)return;
  busy=true;el('play').disabled=true;
  try{await fn(files)}finally{busy=false;el('play').disabled=false}
 });
}
async function library(){
 game=await db.current();
 if(!game)return;
 el('title').textContent=game.game;
 const titleOnly=game.scope==='title';
 el('edition').textContent='EEv52  /  '+game.version;
 el('subtitle').textContent=({title:'标题测试包',core:'核心测试包',full:'完整脚本包'})[game.scope]+'　·　'+await db.assetCount(game)+' 张本机图片';
 el('play').hidden=false;el('saves').hidden=false;
 el('importText').textContent='导入游戏或图片分卷';el('loadLabel').classList.remove('primary');
 el('description').textContent=titleOnly?'仅测试标题、确认和存档菜单，未包含后续剧本。':'使用本机资源。导入配套图片分卷可补全缺少的图片。';
 await listSaves();await showMedia(game,status,run);
}
function download(name,data){
 const url=URL.createObjectURL(new Blob([data],{type:'application/octet-stream'}));
 const a=document.createElement('a');a.download=name;a.href=url;document.body.append(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),60000);
}
async function persistPending(){
 if(!uncommitted)return true;
 try{
   await db.saveBatch(game,uncommitted);
   uncommitted=null;el('rescue').hidden=true;el('pending').replaceChildren();
   status('本机存档已更新。');el('error').textContent='';
   return true;
 }catch(e){
   pause();status('存档写入失败，本次操作暂停。');problem(e);
   el('pending').replaceChildren();
   for(const [key,bytes] of uncommitted){
     if(!bytes)continue;
     const name=key.split('/').pop(),button=document.createElement('button');
     button.textContent='导出 '+name;button.onclick=()=>download(name,bytes);el('pending').append(button);
   }
   el('rescue').hidden=false;el('rescue').scrollIntoView({block:'nearest'});
   return false;
 }
}
el('retry').onclick=run(async()=>{
 if(busy||!uncommitted)return;
 busy=true;
 try{if(await persistPending())await draw()}finally{busy=false;schedule()}
});
window.addEventListener('beforeunload',e=>{if(uncommitted){e.preventDefault();e.returnValue=''}});
async function listSaves(){
 const list=el('saveList');list.replaceChildren();
 const paths=await db.saveList(game),backup=await db.saveList(game,'previous');
 el('backupAll').hidden=!paths.length;
 for(const path of new Set([...paths,...backup])){
  const row=document.createElement('div');row.className='saved';
  const label=document.createElement('span');label.textContent=path.split('/').pop();row.append(label);
  for(const version of ['live','previous']){
    if(!(version==='live'?paths:backup).includes(path))continue;
    const b=document.createElement('button');
    b.textContent=version==='live'?'导出':'导出上版';
    b.onclick=run(async()=>{
      const data=await db.saveData(game,path,version);
      download(label.textContent,data);
    });
    row.append(b);
  }
  list.append(row);
 }
}
select('pack',async files=>{
 files.sort((a,b)=>Number(!a.name.endsWith('.webera'))-Number(!b.name.endsWith('.webera')));
 if(files.filter(f=>f.name.endsWith('.webera')).length>1)throw Error('一次只能导入一个主包');
 try{
  await navigator.storage?.persist?.().catch(()=>false);
  for(const [i,f] of files.entries()){
    const update=n=>status('导入 '+(i+1)+' / '+files.length+'　'+f.name+'　'+n+'%');
    update(0);
    await db.install(f,update);
  }
  status('导入完成，已存入本机。');
 }finally{await library()}
});
select('importSave',async files=>{
 status('正在检查存档内容');
 try{
   const ok=await db.importSaves(game,files);
   if(ok)await listSaves();
   status(ok?'存档已导入，启动游戏后选择读取存档。':'已取消导入。');
 }catch(e){status('');throw e}
});
el('backupAll').onclick=run(async()=>{
 if(!game||busy||worker)return;
 busy=el('backupAll').disabled=el('play').disabled=true;
 status('正在打包本机存档');
 try{
   const entries=await db.allSaves(game);
   if(entries.reduce((n,row)=>n+row[1].byteLength,0)>128*1048576)throw Error('存档合计超过 128 MiB，请按存档位导出。');
   const data=await backup({action:'pack',entries});
   download('WebERA-'+game.code+'-'+new Date().toISOString().slice(0,10)+'.zip',data);
   status('备份已生成，包含当前各存档和卡组。');
 }catch(e){status('');throw e}
 finally{busy=el('backupAll').disabled=el('play').disabled=false}
});
el('openHelp').onclick=()=>{el('help').open=true;el('help').scrollIntoView()};
el('purge').onclick=run(async()=>{
 if(!game||busy||worker)return;
 if(confirm('只清理非当前版本的游戏包和图片？存档会保留。'))status('清理了 '+await db.purgeInactive()+' 个旧版本。');
});
function pause(){
 if(timer)clearTimeout(timer);
 timer=0;
}
function schedule(){
 pause();
 if(!frame||busy||uncommitted||frame.state!=='WaitInput'||frame.time<0||document.hidden)return;
 timer=setTimeout(()=>send('',null,true),Math.max(20,frame.time));
}
document.addEventListener('visibilitychange',schedule);
function send(input,e,timed=false){
 if(busy||uncommitted||!worker||!frame||frame.state!=='WaitInput')return;
 let x=0,y=0;
 if(e){
  const sheet=el('screen').firstElementChild;
  const r=sheet.getBoundingClientRect();
  x=Math.round((e.clientX-r.left)*frame.width/r.width);
  y=Math.round(e.clientY-r.top);
 }
 pause();busy=true;
 worker.postMessage({revision:frame.revision,input,timer:timed,x,y,button:e?1048576:0});
}
async function draw(scroll=true){
 if(!frame)return;
 const f=frame;
 const serial=++op;
 const screen=el('screen');
 const holder=document.createElement('div');
 await render(holder,f,game,send,{grid,expanded});
 if(op!==serial||!worker)return;
 screen.replaceChildren(...holder.children);
 screen.dataset.mode=f.mode;screen.dataset.revision=f.revision;
 if(scroll){
   screen.scrollTop=screen.scrollHeight;
   const options=screen.querySelectorAll('button.option');
   if(!grid&&!expanded&&options.length>=6){
    const first=options[0].getBoundingClientRect().top-screen.getBoundingClientRect().top;
    if(first<0)screen.scrollTop+=first-68;
   }
 }

 const numeric=['IntButton','IntValue'].includes(f.mode);
 const field=['IntValue','StrValue','AnyValue'].includes(f.mode);
 el('answer').hidden=!field;
 el('answer').inputMode=numeric?'numeric':'text';el('answer').value=f.prefill||'';
 el('answer').placeholder=numeric?'输入选项编号':'输入文字';
 el('controls').hidden=f.state!=='WaitInput'||f.mode==='Void'||f.mode.endsWith('Button')||f.mode==='PrimitiveMouseKey';
 el('advance').hidden=f.time>=0||!['AnyKey','EnterKey'].includes(f.mode);
 el('submit').textContent=field?'确认':'继续 →';
 el('stats').textContent=f.chars+' 个角色　·　托管内存 '+f.memory+' MiB　·　'+(f.mode==='Error'?'脚本中止':f.mode==='Quit'?'已结束':f.time>=0?'等待计时':field?'等待输入':f.mode.endsWith('Button')?'点击选项':'点击继续');
 if(f.state==='Error')problem('脚本执行中止。上方保留了引擎的最后输出。');
}
el('advance').onclick=()=>{
 if(busy||uncommitted||!frame||!worker||el('advance').hidden)return;
 pause();busy=true;status('正在跳过连续对话');
 worker.postMessage({type:'advance',revision:frame.revision});
};
el('controls').onsubmit=e=>{e.preventDefault();send(el('answer').hidden?'':el('answer').value)};
el('layout').onclick=run(async()=>{grid=!grid;el('layout').textContent=grid?'手机排版':'原排版';await draw()});
el('history').onclick=run(async()=>{expanded=!expanded;el('history').textContent=expanded?'收起':'历史';await draw()});
el('play').onclick=run(async()=>{
 if(!game||worker||busy)return;
 busy=true;status('正在打开本机游戏包');
 document.body.classList.add('active');
 el('home').hidden=el('media').hidden=el('saves').hidden=el('help').hidden=true;el('running').hidden=false;
 el('sessionName').textContent=game.game;
 try{
   const bytes=await db.bytesFor(game,'core.zip');
   if(!bytes)throw Error('游戏包已被清理，请重新导入');
   const saves=await db.allSaves(game,true);
   const w=worker=new Worker('./engine-worker.js',{type:'module'});

   w.onerror=e=>{if(worker===w){busy=false;status('');problem(e.message||'引擎线程已退出，请检查浏览器可用内存。')}};
   w.onmessage=async({data})=>{
    if(w!==worker)return;
    if(data.status){status(data.status);return}
    try{
     if(data.error)throw Error(data.error);
     el('screen').dataset.deferred=data.deferred;
     el('screen').dataset.hydrated=data.hydrated;
     const invalid=frame?.revision===data.frame.revision;
     frame=data.frame;
     if(data.changes?.length){
       uncommitted=data.changes;
       if(!await persistPending())return;
     }
     if(w!==worker)return;
     await draw();
     if(w!==worker)return;
     if(invalid)problem('请输入有效选项');
     else if(frame.state!=='Error')el('error').textContent='';
     status(data.changes?.length?'本机存档已更新。':'');
    }catch(e){status('');problem(e)}
    finally{if(w===worker){busy=false;schedule()}}
   };
   w.postMessage({type:'boot',bytes,saves},[bytes]);
 }catch(e){busy=false;throw e}
});
el('brand').onclick=e=>{if(worker||busy){e.preventDefault();if(worker)el('back').click()}};
el('back').onclick=run(async()=>{
 if(uncommitted){if(!busy)el('retry').click();return}
 if(busy&&!worker)return;
 if((busy||frame?.state==='WaitInput')&&!confirm('返回游戏库会结束当前运行，请确认已在游戏内保存。'))return;
 op++;pause();disconnect();worker?.terminate();worker=null;frame=null;busy=false;
 document.body.classList.remove('active');
 el('home').hidden=el('help').hidden=false;el('running').hidden=true;
 el('screen').replaceChildren();el('stats').textContent='';el('controls').hidden=true;status('');
 await library();
});
run(library)();
if('serviceWorker' in navigator)run(async()=>{
 await navigator.serviceWorker.register('./sw.js');
 await navigator.serviceWorker.ready;
 el('ready').textContent='离线就绪';el('ready').className='ok';
})();

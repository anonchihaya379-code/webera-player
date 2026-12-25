import {backup} from './backup.js';
import * as db from './library.js';
import {showMedia,disconnect} from './media.js';
import {installLanguage,loadLanguage,changeLanguage,clearLanguage,localize} from './language.js';
import {render,releaseArt} from './render.js';
const el=id=>document.getElementById(id);
let game,worker,frame,grid=false,expanded=false,timer,busy=false,uncommitted,op=0;
const fonts=new Map();
function clearFonts(){
 for(const {font} of fonts.values())document.fonts.delete(font);
 fonts.clear();
}
async function loadFonts(meta){
 clearFonts();
 if(!window.FontFace||!document.fonts)return;
 const entries=await db.preference(['faces',meta.id])||[];
 for(const [name,key] of entries){
    try{
      const bytes=await db.bytesFor(meta,key);
      if(!bytes)continue;
      const family='WebERAFace'+fonts.size;
      const font=await new FontFace(family,bytes).load();
      document.fonts.add(font);
      fonts.set(name,{font,family});
    }catch{ /* A bad font should not prevent loading a game. */ }
 }
}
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
 const home=el('home');
 home.dataset.loaded='false';
 game=await db.current();
 if(!game){home.dataset.loaded='true';return}
 el('title').textContent=game.game;
 const titleOnly=game.scope==='title';
 el('edition').textContent='EEv52  /  '+game.version;
 el('subtitle').textContent=({title:'标题测试包',core:'核心测试包',full:'完整脚本包'})[game.scope]+'　·　'+await db.assetCount(game)+' 张本机图片';
 el('saves').hidden=false;
 el('importText').textContent='导入游戏、图片或语言包';
 const strings=await db.preference(['language-count',game.id]);
 const guideCount=strings&&(await db.preference(['interaction-guide',game.id]))?.length;
 el('languageStatus').hidden=!strings;
 el('languageStatus').textContent=strings?'已装本机语言包 · '+strings.toLocaleString()+' 条译文'+(guideCount?' · '+guideCount+' 项互动':''):'';el('loadLabel').classList.remove('primary');
 const installed=(await db.preference(['faces',game.id]))?.length||0;
 el('description').textContent=titleOnly?'仅测试标题、确认和存档菜单，未包含后续剧本。':(installed?'已装 '+installed+' 个本机字体。':'使用本机资源。')+'导入配套图片分卷可补全缺少的图片。';
 await listSaves();await showMedia(game,status,run);
 home.dataset.loaded='true';el('play').hidden=false;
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
  const label=document.createElement('span');const filename=path.split('/').pop();label.textContent=/^(sav|Deck)\//.test(path)?filename:path;row.append(label);
  for(const version of ['live','previous']){
    if(!(version==='live'?paths:backup).includes(path))continue;
    const b=document.createElement('button');
    b.textContent=version==='live'?'导出':'导出上版';
    b.onclick=run(async()=>{
      const data=await db.saveData(game,path,version);
      download(filename,data);
    });
    row.append(b);
  }
  list.append(row);
 }
}
select('pack',async selected=>{
 const main=f=>/\.webera$/i.test(f.name),files=[],grouped=new Set();
 let saves,message='',stop=false,existing,awake;
 const pauseButton=el('stopInstall');
 pauseButton.onclick=()=>{
   stop=true;pauseButton.disabled=true;pauseButton.textContent='正在完成当前分卷';
 };
 try{
  status('正在读取文件目录');
  await navigator.storage?.persist?.().catch(()=>false);
  for(const f of selected){
    if(!/\.zip$/i.test(f.name)){files.push(f);continue}
    const bundle=await db.bundle(f);
    if(bundle.game){files.push(bundle.game);saves=bundle.backup}
    for(const volume of bundle.images){files.push(volume);grouped.add(volume)}
  }
  files.sort((a,b)=>Number(!main(a))-Number(!main(b)));
  if(files.filter(main).length>1)throw Error('一次只能导入一个主包或首装 ZIP');
  if(files.length>1){
   pauseButton.hidden=false;
   el('activity').classList.add('batch');
   awake=await navigator.wakeLock?.request?.('screen').catch(()=>null);
  }
  for(const [i,f] of files.entries()){
    if(stop){message='导入已暂停，已完成的分卷已保留。重新选择整组 ZIP 可接着装。';break}
    const update=n=>status('导入 '+(i+1)+' / '+files.length+'　'+f.name+'　'+n+'%');
    update(0);
    if(/\.eralang$/i.test(f.name)){
      const n=await installLanguage(f);
      message='简体中文语言包已安装，共 '+n.toLocaleString()+' 条。游戏内可切换中文和原文。';
      continue;
    }
    if(grouped.has(f)&&!existing){
      const active=await db.current();
      if(!active)throw Error('请先导入游戏主包，再导入图片。');
      existing=await db.localNames(active);
    }
    await db.install(f,update,grouped.has(f)?existing:null);
    if(saves&&main(f)){
      status('游戏已安装，正在检查附带的存档');
      try{
        const imported=await db.importSaves(await db.current(),[saves]);
        message=imported?'首装完成，存档和卡组已导入。':'游戏已安装，保留了本机已有存档。';
      }catch(err){
        message='游戏已安装，附带存档未能导入。';
        throw err;
      }
    }
  }
  status(message||'导入完成，已存入本机。');
 }catch(err){
   status(message);
   throw err;
 }finally{
   pauseButton.hidden=true;pauseButton.disabled=false;pauseButton.textContent='本卷结束后暂停';
   pauseButton.onclick=null;el('activity').classList.remove('batch');
   await awake?.release().catch(()=>{});
   await library();
 }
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
   status('备份已生成，包含本机存档、卡组和预设等文本。');
 }catch(e){status('');throw e}
 finally{busy=el('backupAll').disabled=el('play').disabled=false}
});
el('openHelp').onclick=()=>{el('help').open=true;el('help').scrollIntoView()};
el('purge').onclick=run(async()=>{
 if(!game||busy||worker)return;
 if(confirm('只清理非当前版本的游戏包和图片？存档会保留。'))status('清理了 '+await db.purgeInactive()+' 个旧版本。');
});
let pendingTimer;
function clearWorking(){
 clearInterval(pendingTimer);pendingTimer=0;
 el('running').removeAttribute('aria-busy');
 if(game)el('sessionName').textContent=game.game;
}
function working(){
 clearWorking();
 const start=performance.now();
 pendingTimer=setInterval(()=>{
    const seconds=Math.floor((performance.now()-start)/1000);
    if(!busy||!worker||uncommitted){clearWorking();return}
    el('running').setAttribute('aria-busy','true');
    el('sessionName').textContent=seconds<1?'正在处理…':'正在处理 · '+seconds+' 秒';
 },500);
}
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
function send(input,e,timed=false,key=0){
 if(busy||uncommitted||!worker||!frame||frame.state!=='WaitInput')return;
 let x=0,y=0;
 if(e){
  const sheet=el('screen').firstElementChild;
  const r=sheet.getBoundingClientRect();
  x=Math.round((e.clientX-r.left)*frame.width/r.width);
  y=Math.round(e.clientY-r.top);
 }
 pause();busy=true;working();
 worker.postMessage({revision:frame.revision,input,timer:timed,x,y,button:key?-key:e?(e.button===2?2097152:1048576):0});
}
el('screen').addEventListener('click',e=>{
 if(frame?.mode==='PrimitiveMouseKey'&&!e.target.closest('.option'))send('',e);
});
el('screen').addEventListener('contextmenu',e=>{
 if(frame?.mode!=='PrimitiveMouseKey')return;
 e.preventDefault();
 send(e.target.closest('.option')?.dataset.input??'',e);
});
document.addEventListener('keydown',e=>{
 if(frame?.mode!=='PrimitiveMouseKey'||e.metaKey||e.altKey||e.ctrlKey||e.isComposing||!e.keyCode||
   e.target.closest?.('button,input,a'))return;
 e.preventDefault();send('',null,false,e.keyCode);
});
async function draw(scroll=true){
 if(!frame)return;
 const f=frame;
 const serial=++op;
 const screen=el('screen');
 const previousProfile=screen.querySelector('.profile')?.dataset.profile;
 const oldChoices=screen.querySelector('.choice-page');
 const previousTop=screen.scrollTop;
 const holder=document.createElement('div');
 await render(holder,grid?f:localize(f),game,send,{grid,expanded,fonts});
 if(op!==serial||!worker)return;
 screen.replaceChildren(...holder.children);
 const board=screen.querySelector('.table-active');
 const mobile=screen.querySelector('.phone-page');
 el('running').classList.toggle('playing-table',!!board);
 screen.dataset.mode=f.mode;screen.dataset.revision=f.revision;
 const repeat=oldChoices&&mobile?.dataset.choices===oldChoices.dataset.choices;
 if(repeat){
   const groups=oldChoices.querySelectorAll('details');
   mobile.querySelectorAll('details').forEach((d,i)=>{
     if(groups[i]?.firstChild.textContent===d.firstChild.textContent)d.open=groups[i].open;
   });
   const query=oldChoices.querySelector('input').value;
   if(query){
     const input=mobile.querySelector('input');input.value=query;input.oninput();
   }
 }
 if(scroll){
   screen.scrollTop=repeat||previousProfile&&mobile?.dataset.profile===previousProfile?previousTop:board||mobile?0:screen.scrollHeight;
   if(!grid)screen.scrollLeft=0;
   const options=screen.querySelectorAll('button.option');
   const prompt=screen.querySelector('.table-pending .field-menu>.row.options');
   const card=screen.querySelector('.prompt-card-art');
   if(card){
    screen.scrollTop+=card.getBoundingClientRect().top-screen.getBoundingClientRect().top-44;
   }else if(prompt){
    const offset=prompt.getBoundingClientRect().top-screen.getBoundingClientRect().top;
    if(offset<60)screen.scrollTop+=offset-60;
   }else if(!board&&!mobile&&!grid&&!expanded&&options.length>=6){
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
 el('stats').textContent=f.chars+' 个角色　·　托管内存 '+f.memory+' MiB　·　'+(f.mode==='Error'?'脚本中止':f.mode==='Quit'?'已结束':f.mode==='PrimitiveMouseKey'?(f.time>=0?'等待计时 · 可轻触画面':'轻触画面或按键'):f.time>=0?'等待计时':field?'等待输入':f.mode.endsWith('Button')?'点击选项':'点击继续');
 if(f.state==='Error')problem('脚本执行中止。上方保留了引擎的最后输出。');
}
el('advance').onclick=()=>{
 if(busy||uncommitted||!frame||!worker||el('advance').hidden)return;
 pause();busy=true;working();status('正在跳过连续对话');
 worker.postMessage({type:'advance',revision:frame.revision});
};
el('controls').onsubmit=e=>{e.preventDefault();send(el('answer').hidden?'':el('answer').value)};
function showLanguage(on){
 const toggle=el('language');
 toggle.textContent=on?'中文':'原文';
 toggle.setAttribute('aria-label',on?'已启用中文，点按查看原文':'已显示原文，点按切换中文');
 toggle.setAttribute('aria-pressed',String(on));toggle.hidden=grid;
}
el('language').onclick=run(async()=>{
 if(busy||!game||!worker)return;
 showLanguage(await changeLanguage(game));await draw(false);
});
el('layout').onclick=run(async()=>{grid=!grid;el('language').hidden=grid;el('layout').textContent=grid?'手机排版':'原排版';await draw()});
el('history').onclick=run(async()=>{expanded=!expanded;el('history').textContent=expanded?'收起':'历史';await draw()});
el('play').onclick=run(async()=>{
 if(!game||worker||busy||el('home').dataset.loaded!=='true')return;
 busy=true;status('正在打开本机游戏包');
 document.body.classList.add('active');
 el('home').hidden=el('media').hidden=el('saves').hidden=el('help').hidden=true;el('running').hidden=false;
 el('sessionName').textContent=game.game;
 try{
   const bytes=await db.bytesFor(game,'core.zip');
   if(!bytes)throw Error('游戏包已被清理，请重新导入');
   const saves=await db.allSaves(game,true);
   await loadFonts(game);
   showLanguage(await loadLanguage(game));
   const w=worker=new Worker('./engine-worker.js',{type:'module'});working();

   w.onerror=e=>{if(worker===w){busy=false;clearWorking();status('');problem(e.message||'引擎线程已退出，请检查浏览器可用内存。')}};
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
    finally{if(w===worker){busy=false;clearWorking();schedule()}}
   };
   w.postMessage({type:'boot',bytes,saves,fonts:[...fonts.keys()]},[bytes]);
 }catch(e){busy=false;clearWorking();throw e}
});
el('brand').onclick=e=>{if(worker||busy){e.preventDefault();if(worker)el('back').click()}};
el('back').onclick=run(async()=>{
 if(uncommitted){if(!busy)el('retry').click();return}
 if(busy&&!worker)return;
 if((busy||frame?.state==='WaitInput')&&!confirm('返回游戏库会结束当前运行，请确认已在游戏内保存。'))return;
 op++;pause();clearWorking();releaseArt();clearFonts();clearLanguage();disconnect();worker?.terminate();worker=null;frame=null;busy=false;
 document.body.classList.remove('active');
 el('play').hidden=true;el('home').hidden=el('help').hidden=false;el('running').hidden=true;
 el('running').classList.remove('playing-table');
 el('screen').replaceChildren();el('stats').textContent='';el('controls').hidden=true;status('');
 await library();
});
run(library)();
function askWorker(w,message){
 return new Promise((resolve,reject)=>{
  const channel=new MessageChannel();
  const clock=setTimeout(()=>{channel.port1.close();reject(Error('播放器缓存检查超时，请联网后重新打开'))},45000);
  channel.port1.onmessage=e=>{clearTimeout(clock);channel.port1.close();resolve(e.data)};
  w.postMessage(message,[channel.port2]);
 });
}
async function enableOffline(){
 const nav=navigator.serviceWorker;
 const label=el('ready');
 label.textContent='检查离线资源';
 let applying=false,reg;
 const pending=()=>{if(reg.waiting&&nav.controller)el('update').hidden=false};
 const observe=()=>{
  const next=reg.installing;
  next?.addEventListener('statechange',()=>{
    if(next.state==='installed')setTimeout(pending,20);
    if(next.state==='redundant'&&!reg.active)label.textContent='离线安装未完成';
  });
 };
 nav.addEventListener('controllerchange',()=>{if(applying)location.reload()});
 el('applyUpdate').onclick=run(async()=>{
    if(busy||worker||uncommitted||!reg.waiting||applying)return;
    busy=applying=el('play').disabled=el('applyUpdate').disabled=true;
    el('updateText').textContent='正在应用…';
    try{
      if(await askWorker(reg.waiting,'apply-update')){
        setTimeout(()=>{if(applying)location.reload()},2000);
        return;
      }
      el('updateText').textContent='请先关闭其他播放器页面，再点更新。';
    }catch(err){el('updateText').textContent=err.message}
    busy=applying=el('play').disabled=el('applyUpdate').disabled=false;
 });
 const report=async()=>{
    try{
      const active=(await nav.ready).active;
      const complete=active&&await askWorker(active,'verify-cache');
      label.textContent=complete?'离线就绪':'联网修复缓存';
      label.classList.toggle('ok',!!complete);
    }catch{label.textContent='离线待确认';label.classList.remove('ok')}
 };
 try{
    reg=await nav.register('./sw.js',{updateViaCache:'none'});
    pending();observe();
    reg.addEventListener('updatefound',observe);
    window.addEventListener('online',()=>{report();reg.update().catch(()=>{})});
    document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!worker){pending();report()}});
    await report();
 }catch{label.textContent='离线未启用'}
}
if('serviceWorker' in navigator)enableOffline();

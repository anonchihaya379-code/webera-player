import {createStoryLink} from './story-link.js';
import {backup} from './backup.js';
import * as db from './library.js';
import {showMedia,disconnect} from './media.js';
import {installLanguage,loadLanguage,changeLanguage,clearLanguage,localize} from './language.js';
import {render,releaseArt} from './render.js';
const el=id=>document.getElementById(id);
let game,worker,frame,expanded=false,timer,busy=false,uncommitted,op=0;
const fonts=new Map();
const hasBridge=bytes=>bytes?.byteLength>=15&&new TextDecoder().decode(bytes.slice(-15))==='WebERA-story-v1';
async function beforeLink(){
 const key=['story-backup-v1',game.id];
 if(await db.hasPreference(key))return;
 const entries=await db.allSaves(game);
 if(!entries.length){
   if(!confirm('还没有本机存档可备份。要在当前未保存的游戏中启用联动吗？'))throw Error('请先在游戏内存档。');
   return;
 }
 if(entries.reduce((n,[,v])=>n+v.byteLength,0)>128*1048576)throw Error('备份超过 128 MiB，请先导出、整理存档。');
 await db.setPreference(key,await backup({action:'pack',entries}));
}
async function modInfo(){
 el('linkBackup').hidden=!await db.hasPreference(['story-backup-v1',game.id]);
 el('modStatus').textContent=el('modOff').hidden?'从家庭传输页下载新版扩展，在这里导入，即可在同室角色旁开启剧情互动。':
   await db.preference(['story-capable',game.id])?'已安装剧情联动版。进入房间，选择同室角色旁的「开启剧情」或「剧情互动」。':'如需剧情联动，请从家庭传输页重新下载并导入新版扩展。';
}
const links=createStoryLink({
 role:()=>activeName,valid:f=>!!worker&&frame===f&&!uncommitted&&!expanded,
 busy:()=>busy||!!request||!!uncommitted||!worker,
 report:problem,backup:beforeLink,invite:roomInvite,submit:data=>{
   if(busy||!worker||uncommitted||frame.revision!==data.revision)throw Error('当前操作已失效。');
   pause();busy=true;working();
   try{worker.postMessage(data)}catch(e){busy=false;clearWorking();throw e}
 }
});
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
 home.dataset.loaded='false';el('mods').hidden=true;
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
 el('mods').hidden=false;
 el('modOff').hidden=!await db.preference(['mod-on',game.id]);
 el('modBackup').hidden=!await db.hasPreference(['mod-backup',game.id]);
 await modInfo();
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
 const meter=el('timebar');meter.hidden=true;
 for(const animation of meter.getAnimations())animation.cancel();
 if(timer)clearTimeout(timer);
 timer=0;
}
function schedule(){
 pause();
 if(!frame||busy||uncommitted||frame.state!=='WaitInput'||frame.time<0||document.hidden)return;
 if(frame.time>=500){
   const meter=el('timebar');
   meter.hidden=false;
   meter.animate([{transform:'scaleX(1)'},{transform:'scaleX(0)'}],{duration:frame.time,fill:'forwards'});
 }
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
 const [storyRecord]=await Promise.all([links.prepare(f),render(holder,localize(f),game,send,{expanded,fonts})]);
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
   screen.scrollLeft=0;
   const options=screen.querySelectorAll('button.option');
   const prompt=screen.querySelector('.table-pending .field-menu>.row.options');
   const card=screen.querySelector('.prompt-card-art');
   if(card){
    screen.scrollTop+=card.getBoundingClientRect().top-screen.getBoundingClientRect().top-44;
   }else if(prompt){
    const offset=prompt.getBoundingClientRect().top-screen.getBoundingClientRect().top;
    if(offset<60)screen.scrollTop+=offset-60;
   }else if(!board&&!mobile&&!expanded&&options.length>=6){
    const first=(screen.querySelector('.ui-index')||options[0]).getBoundingClientRect().top-screen.getBoundingClientRect().top;
    if(first<0)screen.scrollTop+=first-68;
   }
 }

 el('talkOpen').hidden=f.state!=='WaitInput'||f.time>=0||f.mode==='PrimitiveMouseKey';
 const companion=screen.querySelector('.target-info button[data-input="803"]');
 if(companion&&!el('talkOpen').hidden){
   const chat=document.createElement('button');
   chat.type='button';chat.className='room-chat';chat.textContent='与'+companion.textContent+'对话';
   companion.parentElement.append(chat);
   roomInvite(companion,screen);
 }
 links.mount(f,screen,companion,storyRecord);
 const numeric=['IntButton','IntValue'].includes(f.mode);
 const field=['IntValue','StrValue','AnyValue'].includes(f.mode);
 el('answer').hidden=!field;
 el('answer').enterKeyHint='done';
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
 toggle.setAttribute('aria-pressed',String(on));toggle.hidden=false;
}
el('language').onclick=run(async()=>{
 if(busy||!game||!worker)return;
 showLanguage(await changeLanguage(game));await draw(false);
});
el('history').onclick=run(async()=>{expanded=!expanded;el('history').textContent=expanded?'收起':'历史';await draw()});
el('modFile').onchange=run(async()=>{
 const f=el('modFile').files[0];el('modFile').value='';
 if(!game||worker||busy||!f)return;
 if(!/\.eramod$/i.test(f.name)||f.size>64000000)throw Error('请选择本机 .eramod 文件');
 if(!confirm('启用本机脚本扩展？仅使用可信来源。'))return;
 const current=game;busy=el('play').disabled=true;
 try{
  const bytes=await f.slice(128).arrayBuffer();
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
  if(await f.slice(0,128).text()!==current.sha256+hash)throw Error('扩展损坏或与主包版本不符');
  const id=current.id,updates=[[['mod',id],bytes],[['mod-on',id],true],[['story-capable',id],hasBridge(bytes)],[['story-enabled-v1',id],false]];
  if(!await db.hasPreference(['mod-backup',id])){
   const entries=await db.allSaves(current);
   if(entries.length)updates.push([['mod-backup',id],await backup({action:'pack',entries})]);
  }
  await db.setPreferences(updates);
  el('modOff').hidden=false;el('modBackup').hidden=!await db.hasPreference(['mod-backup',id]);
  await modInfo();status('扩展已启用，启动游戏后生效。');
 }finally{busy=el('play').disabled=false}
});
el('linkBackup').onclick=run(async()=>download('before-story.zip',await db.preference(['story-backup-v1',game.id])));
el('modBackup').onclick=run(async()=>download('before-mod.zip',await db.preference(['mod-backup',game.id])));
el('modOff').onclick=run(async()=>{
 if(worker||busy)return;
 busy=el('play').disabled=true;
 try{
   await db.setPreferences([[['mod-on',game.id],false],[['mod',game.id],null],[['story-enabled-v1',game.id],false],[['story-capable',game.id],false]]);
   el('modOff').hidden=true;await modInfo();status('已恢复原版脚本。');
 }finally{busy=el('play').disabled=false}
});
el('play').onclick=run(async()=>{
 if(!game||worker||busy||el('home').dataset.loaded!=='true')return;
 busy=true;status('正在打开本机游戏包');
 document.body.classList.add('active');
 el('home').hidden=el('media').hidden=el('saves').hidden=el('help').hidden=true;el('running').hidden=false;
 el('sessionName').textContent=game.game;
 try{
   const bytes=await db.preference(['mod-on',game.id])?await db.preference(['mod',game.id]):await db.bytesFor(game,'core.zip');
   if(!bytes)throw Error('游戏包已被清理，请重新导入');
   await links.boot(game,hasBridge(bytes));
   const saves=await db.allSaves(game,true);
   await loadFonts(game);
   showLanguage(await loadLanguage(game));
   const w=worker=new Worker('./engine-worker.js',{type:'module'});working();

   w.onerror=e=>{if(worker===w){links.reject();busy=false;clearWorking();status('');problem(e.message||'引擎线程已退出，请检查浏览器可用内存。')}};
   w.onmessage=async({data})=>{
    if(w!==worker)return;
    if(data.status){status(data.status);return}
    try{
     if(data.rejected){
       if(!links.reject(data.ticket))problem('当前输入不可用，请从画面上的选项操作。');
       return;
     }
     if(data.error){links.reject();throw Error(data.error)}
     el('screen').dataset.deferred=data.deferred;
     el('screen').dataset.hydrated=data.hydrated;
     const invalid=frame?.revision===data.frame.revision;
     frame=data.frame;
     await links.observe(data);
     if(w!==worker)return;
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
 if(links.claiming||busy&&!worker)return;
 if((busy||frame?.state==='WaitInput')&&!confirm('返回游戏库会结束当前运行，请确认已在游戏内保存。'))return;
 links.reset();resetChat();op++;pause();clearWorking();releaseArt();clearFonts();clearLanguage();disconnect();worker?.terminate();worker=null;frame=null;busy=false;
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

// The model sees chat and the selected context. No engine commands are fetched.
// Story proposals are parsed locally and never executed by a network response.
const talk=el('talk'),prefs=el('talkConfig'),log=el('talkLog');
let request=null,activeName='',historyRows=[],opening=0,consent='';
const branchKey=name=>['chat-branch',game.id,name];
const talkKey=name=>['chat-v1',game.id,name];
const notifyChat=t=>el('talkStatus').textContent=t;
function renderChat(){
 log.replaceChildren();
 for(const {role,content} of historyRows){
   const p=document.createElement('p');
   p.className=role==='assistant'?'theirs':'mine';p.textContent=content;log.append(p);
 }
 const last=historyRows.at(-1);
 if(activeName&&el('storyMode').value&&el('storyNote').value){
   const recap=document.createElement('div');recap.className='story-note';
   recap.textContent='剧情进度 · '+el('storyNote').value;
   log.append(recap);
 }
 if(last?.role==='assistant'){
   const options=last.options||[],memory=last.memory;
   const addChoice=(caption,fn)=>{
     const b=document.createElement('button');b.type='button';b.textContent=caption;
     b.onclick=fn;log.append(b);
   };
   for(const choice of options.slice(0,3))addChoice(choice,()=>{
     if(el('talkText').value&&!confirm('替换当前草稿？'))return;
     el('talkText').value=choice;el('talkText').focus();
   });
   if(memory)addChoice('记住 · '+memory,async e=>{
     if(request||!confirm('把这条内容加入该角色的长期记忆？'))return;
     const field=el('talkMemory'),next=[field.value,memory].filter(Boolean).join('\n');
     if(next.length>field.maxLength){notifyChat('记忆空间不足，请先整理。');return}
     field.value=next;last.memory='';e.currentTarget.remove();
     try{await saveChat();notifyChat('已加入长期记忆。')}catch{notifyChat('记忆未保存，请打开设置重试。')}
   });
 }
 links.showProposal();
 el('talkTitle').textContent=activeName||'角色对话';
 log.scrollTop=log.scrollHeight;
}
// Offline invitations only use actions the current room already exposes.
const invitations=new Map(),lastBond=new Map();
function roomInvite(companion,screen){
 const name=companion.textContent.trim();
 const room=screen.querySelector('.room');
 if(!room)return;
 const rank=companion.parentElement.querySelector('.meter-note')?.textContent.trim();
 const value=Number(rank?.match(/-?\d+$/)?.[0]);
 if(Number.isFinite(value)){
   const prior=lastBond.get(name);
   const delta=prior?.revision===frame.revision&&prior.value===value?prior.delta:value-(prior?.value??value);
   lastBond.set(name,{revision:frame.revision,value,delta});
   if(delta)companion.parentElement.querySelector('.meter-note').append('（'+(delta>0?'+':'')+delta+'）');
 }
 const stamp=name+'|'+room.querySelector('.room-meta')?.textContent;
 const state=invitations.get(name);
 if(state?.stamp===stamp&&state.dismissed)return;
 const lines={'泡茶':'要不要坐下来喝杯茶？','聊天':'能陪我聊一会儿吗？','玩会游戏':'一起玩会儿游戏吧？','决斗':'来一场练习决斗怎么样？'};
 const list=[...room.querySelectorAll('.room-actions button')].filter(b=>Object.hasOwn(lines,b.textContent.trim())&&!b.disabled);
 if(!list.length)return;
 const i=state?.stamp===stamp?state.i:((state?.i??-1)+1)%list.length;
 const target=list[i%list.length],label=target.textContent.trim();
 invitations.set(name,{stamp,i});
 const box=document.createElement('div');box.className='room-invite';
 const title=document.createElement('span');title.textContent=name+'：'+lines[label];box.append(title);
 for(const [text,accept] of [[label,true],['稍后',false]]){
   const b=document.createElement('button');b.type='button';b.textContent=text;
   b.onclick=()=>{
     if(busy||!target.isConnected||target.disabled)return;
     invitations.set(name,{stamp,i,dismissed:true});box.remove();
     if(accept)target.click();
   };
   box.append(b);
 }
 companion.closest('.target-hero').after(box);
}
function showBond(){
 const person=el('screen').querySelector('.target-info button[data-input="803"]');
 const rank=person?.parentElement.querySelector('.meter-note')?.textContent.trim();
 el('shareBond').checked=false;
 el('bondPreview').textContent=person?.textContent.trim()===activeName&&rank?rank:'';
 el('bondHint').hidden=!el('bondPreview').textContent;
}
function resetChat(){
 invitations.clear();lastBond.clear();
 opening++;request?.abort();talk.close();
 activeName='';historyRows=[];consent='';
 for(const id of ['talkUrl','talkModel','talkKey','talkName','talkText','talkPersona','talkMemory','roleTone','storyMode','storyNote'])el(id).value='';
 renderChat();
}
async function selectRole(name){
 el('talkNext').hidden=true;
 const turn=++opening;
 const [data,branch]=name?await Promise.all([db.preference(talkKey(name)),db.preference(branchKey(name))]):[];
 if(turn!==opening)return;
 el('branchLoad').hidden=!branch;
 el('branchLoad').textContent=branch?'回到存点 · '+new Date(branch.time).toLocaleString('zh-CN'):'回到剧情存点';
 if(turn!==opening)return;
 activeName=name;showBond();links.chatState(name);
 el('talkName').value=name;
 el('talkText').placeholder=name?'给'+name+'发消息…':'输入想说的话…';
 el('talkPersona').value=data?.persona||'';
 el('talkMemory').value=data?.memory||'';
 el('roleTone').value=data?.tone||'';
 el('storyMode').value=data?.story||'';
 el('storyNote').value=data?.recap||'';
 el('autoRemember').checked=data?.auto===true;
 el('talkText').value='';
 historyRows=data?.messages||[];renderChat();
}
async function openChat(){
 if(links.claiming||!game||request||busy||!frame||frame.time>=0||frame.mode==='PrimitiveMouseKey')return;
 el('talkNext').hidden=true;
 el('talkSuggest').checked=false;
 el('freePlay').checked=false;
 el('shareScene').checked=false;
 const scene=[...el('screen').querySelectorAll('.room-meta span')].map(n=>n.textContent.trim()).filter(Boolean).slice(0,5).join(' · ');
 el('scenePreview').textContent=scene;
 el('sceneHint').hidden=!scene;
 el('talkHint').hidden=!el('screen').querySelector('.interact-available');
 const turn=++opening;
 const config=await db.preference(['chat-settings',game.id])||{};
 if(turn!==opening)return;
 const found=[...el('screen').querySelectorAll('.target-info button[data-input="803"],.roster-row strong,.profile .room-summary strong')].map(n=>n.textContent.trim()).filter(Boolean);
 el('talkNames').replaceChildren(...[...new Set([...found,...(config.names||[])])].map(n=>new Option(n,n)));
 if(!el('talkUrl').value){el('talkUrl').value=config.url||'';el('talkModel').value=config.model||''}
 const name=found.length===1?found[0]:activeName||config.last||'';
 if(!activeName||name!==activeName)await selectRole(name);
 if(!worker)return;
 showBond();links.chatState(activeName);
 prefs.open=!activeName||!el('talkUrl').value||!el('talkModel').value;
 notifyChat(links.linked?'点剧情选项会执行行动。发送前可预览要附上的状态。':'独立对话。只在你点击发送并确认后联网。');
 talk.showModal();log.scrollTop=log.scrollHeight;
}
el('screen').addEventListener('click',e=>{
 if(e.target.closest('.room-chat'))el('talkOpen').click();
});
el('talkOpen').onclick=()=>openChat().catch(()=>problem('无法读取本机对话资料。'));
el('talkClose').onclick=()=>talk.close();
talk.onclose=()=>request?.abort();
prefs.ontoggle=()=>{
 if(prefs.open)prefs.scrollTop=0;
 else if(talk.open)log.scrollTop=log.scrollHeight;
};
el('talkAbort').onclick=()=>request?.abort();
el('talkName').onchange=()=>selectRole(el('talkName').value.trim()).catch(()=>notifyChat('读取资料失败。'));
el('talkUrl').oninput=()=>{el('talkKey').value='';consent=''};
el('forgetKey').onclick=()=>{el('talkKey').value='';consent='';notifyChat('已清除当前密钥。')};
function endpoint(){
 const raw=el('talkUrl').value.trim();
 if(!raw)return '';
 const u=new URL(raw);
 if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash)throw Error();
 return u.href;
}
async function saveChat(rows=historyRows,remove=false,checkpoint=false){
 const key=['chat-settings',game.id],name=activeName,record=talkKey(name);
 const prev=await db.preference(key);
 if(name!==activeName||key[1]!==game?.id)throw Error();
 const names=(prev?.names||[]).filter(n=>n!==activeName);
 if(!remove)names.unshift(activeName);
 const config=remove?{...prev,last:'',names}:{url:endpoint(),model:el('talkModel').value.trim(),last:activeName,names};
 const data=remove?null:{tone:el('roleTone').value,story:el('storyMode').value,recap:el('storyNote').value,auto:el('autoRemember').checked,persona:el('talkPersona').value,memory:el('talkMemory').value,messages:rows};
 const writes=[[key,config],[record,data]];
 if(remove||checkpoint)writes.push([branchKey(name),remove?null:{data,time:Date.now()}]);
 await db.setPreferences(writes);
}
function readyRole(){
 if(!activeName||activeName!==el('talkName').value.trim()){
   prefs.open=true;notifyChat('先选定角色并等待资料载入。');return false;
 }
 return true;
}
el('branchSave').onclick=async()=>{
 if(request||!readyRole()||(!el('branchLoad').hidden&&!confirm('覆盖这个角色上次保存的剧情存点？')))return;
 const name=activeName;
 try{
   await saveChat(historyRows,false,true);
   if(name!==activeName)return;
   el('branchLoad').hidden=false;
   el('branchLoad').textContent='回到存点 · '+new Date().toLocaleString('zh-CN');
   notifyChat('已保存本机剧情存点。');
 }catch{notifyChat('未能保存存点，请检查接口地址和本机空间。')}
};
el('branchLoad').onclick=async()=>{
 if(request||!readyRole()||!confirm('回到「'+activeName+'」的存点？之后的聊天、记忆、设定修改和草稿会丢失。游戏进度保留。'))return;
 const name=activeName,id=game.id;
 try{
   const branch=await db.preference(branchKey(name));
   if(!branch||activeName!==name||game?.id!==id||request)return;
   links.clearProposal();await db.setPreference(talkKey(name),branch.data);
   if(activeName!==name||game?.id!==id)return;
   await selectRole(name);prefs.open=false;
   notifyChat('对话和记忆已回到存点，游戏进度保留。');
 }catch{notifyChat('无法恢复剧情存点。')}
};
el('talkSave').onclick=async()=>{
 if(!readyRole())return;
 try{await saveChat();renderChat();prefs.open=false;notifyChat('资料已保存在本机，密钥不会写入存档。')}
 catch{notifyChat('保存失败，请检查 HTTPS 地址和本机空间。')}
};
el('talkErase').onclick=async()=>{
 if(!readyRole()||!confirm('删除本机「'+activeName+'」的资料、剧情存点和聊天记录？'))return;
 try{await saveChat([],true);await selectRole('');notifyChat('已清除本机角色资料。')}
 catch{notifyChat('清除失败。')}
};
el('talkForm').onsubmit=async e=>{
 e.preventDefault();
 const first=e.submitter===el('talkFirst');
 const text=first?'请你先开口，主动发起一个和之前不同的话题或邀请。':el('talkText').value.trim(),model=el('talkModel').value.trim();
 if(request||!text||!readyRole())return;
 let url;
 try{url=endpoint()}catch{}
 if(!url||!model){prefs.open=true;notifyChat('请填写模型和完整 HTTPS 地址，不要在网址中放密钥或参数。');return}
 const turn=links.prompt(activeName,first,el('talkSuggest').checked);
 const actions=el('talkSuggest').checked&&!links.linked?[...el('screen').querySelectorAll('.interact-available')]:[];
 const names=turn?turn.names:actions.map(b=>b.querySelector('.interact-name').textContent);
 const scene=el('shareScene').checked?el('scenePreview').textContent:'';
 const story=el('storyMode').value;
 const free=!!turn||first||el('freePlay').checked||!!story;
 const bond=el('shareBond').checked?el('bondPreview').textContent:'';
 const approval=JSON.stringify([url,activeName,names,scene,bond,!!story,!!turn,turn?.preview||'']);
 if(consent!==approval){
   if(!confirm('发送到 '+url+'？\n将发送角色名、人格、记忆、最近 12 条对话及本条消息'+(story?'、剧情题材和进度':'')+(bond?'、好感度':'')+(scene?'、场景（'+scene+'）':'')+(names.length?'、当前可用互动名称':'')+(turn?.preview?'\n附上联动状态：\n'+turn.preview+'\n':'')+'，并使用填写的密钥。服务商可能收费。本次运行中，发送范围或联动状态变化时会重新询问。'))return;
   consent=approval;
 }
 el('talkNext').hidden=true;
 links.clearProposal();
 const ctrl=request=new AbortController(),timeout=setTimeout(()=>ctrl.abort(),60000);
 const controls=[...talk.querySelectorAll('input,textarea,select,button:not(#talkAbort):not(#talkClose)')].filter(node=>!node.disabled);
 const lock=on=>{
   for(const node of controls)node.disabled=on;
   el('talkAbort').hidden=!on;
 };
 lock(true);prefs.open=false;notifyChat('正在等待回复…');
 try{
   const key=el('talkKey').value.trim();
   const headers={'Content-Type':'application/json'};
   if(key)headers.Authorization='Bearer '+key;
   const user={role:'user',content:text};
   const system={role:'system',content:'请以角色身份用简体中文自然回应。不能执行游戏指令或声称修改过存档。角色名：'+activeName+'\n人格：'+el('talkPersona').value+'\n记忆：'+el('talkMemory').value};
   if(el('roleTone').value)system.content+='\n性格基调（自定义设定优先）：'+el('roleTone').value;
   if(story)system.content+='\n连续剧情：'+story+'。上次进度：'+JSON.stringify(el('storyNote').value||'尚未开始')+'。每轮只推进一个情节，承接玩家的实际选择，让不同选择带来不同后果。不要把备选回应当作已经发生。兑现约定后自然收尾，不重复开场。正文后、回应选项前单列【进度：用不超过180字更新完整摘要，涵盖已发生的关键行动、后果和未决事项】。';
   if(turn)system.content+='\n把我的输入当作尝试的行动或对白。尊重角色的意愿。用自然回应推进一个情节，允许角色拒绝。如果有行动、分支、建议或约定标签，本轮省略进度、记忆和回应标签，让玩家先做决定。纯对话时可以另写一行【回应：第一句｜第二句】，只在确有新事实时才加【记忆：一句话】。';
   else if(free)system.content+='\n即兴角色互动。把我的输入当作尝试的行动或对白。结合记忆与场景，用动作、对话和一个主动提议推进情节。允许角色拒绝或提出自己的愿望，不替玩家行动。不要虚构已经发生的游戏结算。正文后另起一行给出两种不同的可选回应，格式【回应：第一句｜第二句】。有值得长期记住的新约定时再另写一行【记忆：一句话】。这两行放在任何游戏建议之前。';
   if(bond)system.content+='\n当前游戏关系：'+bond+'。括号内是与上次见面相比的变化。用态度和措辞自然体现亲疏，不念出数字，不推断未确认的恋爱关系。';
   if(scene)system.content+='\n当前游戏场景（仅供参考）：'+JSON.stringify(scene);
   if(names.length)system.content+='\n可用互动：'+JSON.stringify(names)+'。可在回复末尾另起一行用【建议：互动名称】推荐一项，名称必须完全一致。没有合适选项时省略。';
   if(turn)system.content+=turn.text;
   const r=await fetch(url,{method:'POST',credentials:'omit',redirect:'error',cache:'no-store',signal:ctrl.signal,headers,
     body:JSON.stringify({model,messages:[system,...historyRows.slice(-12).map(({role,content})=>({role,content})),user],stream:false})});
   if(!r.ok){notifyChat('接口返回 HTTP '+r.status+'，请核对设置。');return}
   const answer=(await r.json()).choices?.[0]?.message?.content;
   if(typeof answer!=='string'||!answer.trim()||answer.length>30000){notifyChat('接口未返回可用的文字回复。');return}
   if(ctrl.signal.aborted||request!==ctrl)return;
   let reply=answer.trim();
   let progress='';
   if(story)reply=reply.replace(/^【进度：([^【】\n]{1,300})】\s*$/gm,(_,v)=>{progress=v.trim();return ''}).trim();
   const options=[];
   let memory='';
   if(free){
     reply=reply.replace(/^【回应：([^【】\n]{1,150})】\s*$/gm,(_,v)=>{
       options.push(...v.split(/[｜|]/).map(s=>s.trim()).filter(Boolean));return '';
     }).replace(/^【记忆：([^【】\n]{1,180})】\s*$/gm,(_,v)=>{memory=v.trim();return ''}).trim()||'你想接下来怎么做？';
   }
   const match=reply.match(/(?:^|\n)【建议：([^】\n]{1,48})】$/);
   if(turn){
     // Unconfirmed proposals must not change the recap or become a remembered fact.
     if(/【(?:分支|行动|约定|建议)[：:]/.test(reply)){progress='';memory=''}
     reply=links.reply(turn,reply)||'你想怎么做？';
   }
   const idx=!turn&&match?names.indexOf(match[1]):-1;
   if(idx>=0){
     const target=actions[idx],name=names[idx],next=el('talkNext');
     reply=reply.slice(0,match.index).trim()||'我建议'+name+'。';
     next.textContent='建议 · '+name+' ›';next.hidden=false;
     next.onclick=()=>{
       if(request||busy||!target.isConnected||target.disabled||!el('screen').contains(target))return;
       if(confirm('现在执行游戏中的「'+name+'」？')){
         talk.close();target.click();
       }
     };
   }
   if(progress)el('storyNote').value=progress;
   const field=el('talkMemory');
   if(memory&&field.value.split('\n').some(m=>m.trim()===memory))memory='';
   let remembered=false;
   if(memory&&el('autoRemember').checked){
     const next=[field.value,memory].filter(Boolean).join('\n');
     if(next.length<=field.maxLength){field.value=next;memory='';remembered=true}
   }
   historyRows=[...historyRows,...(first?[]:[user]),{role:'assistant',content:reply,options:options.slice(0,3),memory}].slice(-100);
   if(!first)el('talkText').value='';
   renderChat();
   log.scrollTop=log.scrollHeight;
   try{await saveChat();notifyChat((remembered?'已记下新约定 · ':'')+(links.hasChoice?'等待选择 · 尚未执行':progress?'剧情已更新':story?'本轮未更新剧情进度':'对话已保存')+' · '+new URL(url).hostname)}
   catch{notifyChat('回复仅在本次运行可见，本机保存失败。')}
 }catch{notifyChat(ctrl.signal.aborted?'已停止或超时。':'连接失败，请检查网络、地址和接口跨域设置。')}
 finally{clearTimeout(timeout);request=null;lock(false)}
};

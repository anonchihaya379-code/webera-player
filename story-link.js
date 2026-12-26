import * as db from './library.js';
import {rules,ruleFor,blocked,clockText,estimate,effectText,sameScene} from './link-rules.js';
import {minutesAt,earlierSave,eventFor,rememberResult,previewContext,parseProposal,proposalPrompt} from './story-events.js';

const $=id=>document.getElementById(id);
const node=(tag,cls,text)=>{
 const n=document.createElement(tag);n.className=cls;
 if(text!=null)n.textContent=text;
 return n;
};
function costLine(text){
 const line=node('small','cost');
 for(const part of text.split(' · '))line.append(node('span','',part));
 return line;
}
function button(cls,text,fn){
 const b=node('button',cls,text);
 b.type='button';b.onclick=fn;
 return b;
}
function appointmentDelay(){
 const delay=node('select','story-delay');delay.setAttribute('aria-label','约定时间');
 for(const [label,val] of [['30 分钟后',30],['1 小时后',60],['明天这个时候',1440]])delay.add(new Option(label,val));
 return delay;
}
function ticket(){
 return Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
}
const natives=new Map([
 ['300',['聊天','约 5–10 分钟']],['301',['泡茶','约 30 分钟 · 体力消耗由游戏结算']],
 ['417',['赠送卡片','下一步选卡']],['416',['玩会游戏','按游戏提示继续']],
 ['413',['烹饪','下一步选料理']],['460',['出门','下一步选地点']],
 ['480',['决斗','下一步选对局']],['476',['现开对决','下一步选对局']],
 ['351',['带出门','按游戏提示继续']],['600',['散步','按游戏规则结算']],
 ['418',['看电影','按游戏规则结算']],['303',['道歉','按游戏规则结算']]
]);
function available(room){
 const map=new Map();
 for(const b of room.querySelectorAll('.room-actions button[data-input]')){
   const item=natives.get(b.dataset.input);
   if(!item||b.disabled||b.closest('details,[hidden]'))continue;
   const [name,info]=item,t=b.textContent.trim();
   if(t!==name&&!(name==='出门'&&t==='外出'))continue;
   map.set(t,{button:b,info,id:b.dataset.input});
 }
 return map;
}
const stamp=s=>'第'+s.day+'天 '+clockText(s.minute);
const enabledKey=id=>['story-enabled-v1',id];
export function createStoryLink(driver){
 const proposalSlot=$('linkProposal'),sheet=$('linkSheet'),talk=$('talk'),body=$('linkBody');
 let session=null,ctx=null,pending=null,proposal=null,enabled=false,claiming=false,notice='',latest=null,shareActor=null;

 const note=(text,bad=false)=>{
   if(sheet.open){$('linkMessage').textContent=text;$('linkMessage').classList.toggle('warn',bad)}
   else if(talk.open)$('talkStatus').textContent=text;
   else if(text)driver.report(text);
 };
 function valid(c){
   return c&&c===ctx&&session&&c.id===session.id&&driver.valid(c.frame)&&
    c.companion.isConnected&&c.companion.textContent.trim()===c.name&&sameScene(c.state,c.frame.roomState);
 }
 function mayUse(c){
   return valid(c)&&enabled&&!claiming&&!pending&&!driver.busy();
 }
 function guard(c){
   if(!mayUse(c)){note('当前房间或角色已变化，请重新选择。',true);return false}
   return true;
 }
 function reset(){
   ctx=null;pending=null;proposal=null;session=null;enabled=false;claiming=false;
   latest=null;notice='';shareActor=null;sheet.close();$('linkFlash').hidden=true;
   $('linkShare').checked=false;$('linkToolbar').hidden=true;
   body.replaceChildren();proposalSlot.replaceChildren();
 }
 async function boot(game,compatible){
   reset();session={id:game.id,compatible};
   enabled=compatible&&await db.preference(enabledKey(game.id))===true;
 }
 function clearProposal(){
   proposal=null;
   proposalSlot.replaceChildren();proposalSlot.hidden=true;
 }
 function showFlash(){
   const box=$('linkFlash');
   box.hidden=!notice;
   if(!notice)return;
   const summary=node('span','');
   for(const part of notice.split(' · '))summary.append(node('span',part.length<18?'delta':'',part));
   box.replaceChildren(summary);
   if(ctx&&ctx.state.actor===latest?.actor)box.append(button('flash-chat','继续对话',()=>{
     if(valid(ctx))$('talkOpen').click();
   }));
   const dismiss=button('flash-close','×',()=>{notice='';box.hidden=true});
   dismiss.setAttribute('aria-label','收起结算');box.append(dismiss);
 }
 function extras(open){
   $('talkExtras').classList.toggle('expanded',open);
   $('linkMore').setAttribute('aria-expanded',String(open));
   const count=$('talkExtras').querySelectorAll('input:checked').length;
   $('linkMore').textContent=open?'收起':count?'选项 · '+count:'更多选项';
 }
 $('linkMore').onclick=()=>extras(!$('talkExtras').classList.contains('expanded'));
 $('talkExtras').onchange=()=>extras($('talkExtras').classList.contains('expanded'));
 function chatState(name){
   clearProposal();
   const c=ctx?.name===name?ctx:null;
   $('talkNext').hidden=true;
   if(!c||!enabled||c.state.actor!==shareActor)shareActor=null;
   $('linkShare').checked=!!shareActor;
   $('linkToolbar').hidden=!c;
   $('linkMore').hidden=!enabled||!c;
   talk.classList.toggle('talk-linked',!!c&&enabled);
   extras(false);
   $('linkShareLabel').hidden=!enabled||!c;
   $('linkOpen').textContent=enabled?'剧情联动 · 已开':'剧情联动 · 关闭';
   $('linkOpen').onclick=()=>open(c);
   $('linkShare').onchange=()=>{
     shareActor=c&&enabled&&$('linkShare').checked?c.state.actor:null;
     $('linkPreview').textContent=shareActor?contextText(c):'';
     $('linkPreview').hidden=!shareActor;
   };
   $('linkShare').onchange();
   if(enabled&&ctx){
     $('freePlay').checked=false;
     if(!c){$('talkSuggest').checked=false;$('shareScene').checked=false}
     $('talkHint').hidden=!c?.available.size;
   }
 }
 function contextText(c){return previewContext(c.state,c.place,c.record)}
 function updateChat(){
   if(talk.open)chatState(driver.role());
 }
 function occurrence(c){
   return [c.state.day,c.state.minute,c.state.place,c.state.target].join('/');
 }
 function decorate(c){
   const hero=c.companion.closest('.target-hero');
   if(!hero)return;
   const openButton=button('room-story',enabled?'剧情互动':'开启剧情',()=>open(c));
   c.companion.parentElement.append(openButton);
   if(!enabled)return;
   c.room.querySelector('.room-invite')?.remove();
   const now=minutesAt(c.state),r=c.record;
   const due=r.promise&&r.promise.due<=now;
   const issue=r.issue&&r.issue<=now;
   if(!c.state.ready||r.dismiss===occurrence(c)||!due&&!issue&&(r.hold>now||earlierSave(r,c.state)))return;
   const event=eventFor(r,c.state);
   const box=node('div','room-invite linked-invite');
   const intro=node('div','');
   intro.append(node('b','',event.title),node('span','',event.line));
   box.append(intro,button('','回应',()=>open(c)),button('','稍后',async()=>{
     if(!guard(c))return;
     try{
       await change(c,r=>({...r,dismiss:occurrence(c)}));
       box.remove();
     }catch(e){note(e.message,true)}
   }));
   hero.after(box);
 }
 async function prepare(frame){
   if(!session?.compatible||!frame.roomState?.target)return null;
   try{return await db.storyRecord(session.id,frame.roomState.actor)||{events:[]}}
   catch{enabled=false;notice='暂时无法读取本机剧情记录，联动已暂停。';return null}
 }
 function mount(frame,screen,companion,record){
   ctx=null;
   if(!enabled||frame.roomState?.actor!==shareActor)shareActor=null;
   clearProposal();
   const room=screen.querySelector('.room');
   const state=frame.roomState;
   if(session?.compatible&&companion&&room&&state?.target&&state.actor>0&&state.master!==state.target&&
      frame.state==='WaitInput'&&frame.time<0&&frame.mode==='IntValue'&&!frame.one){
     const id=session.id;
     if(!record||!companion.isConnected){showFlash();return}
     ctx={id,frame,state:{...state},name:companion.textContent.trim(),companion,room,record,
       place:room.querySelector('.room-meta span')?.textContent.trim()||'当前房间',available:available(room)};
     decorate(ctx);
   }
   if(sheet.open)sheet.close();
   showFlash();updateChat();
 }
 async function change(c,fn,id='',settled=false){
   const version=c.record.version||0;
   const updated=await db.storyCommit(c.id,c.state.actor,r=>{
     if((r.version||0)!==version)return null;
     const next=fn(r);
     return next?{...next,version:version+1}:null;
   },id,settled);
   c.record=updated;
   return updated;
 }
 // Reserve before dispatch. A response, snapshot restore, or retry cannot replay
 // an input. The engine's revision and a second test in the extension guard it.
 async function play(c,id,option,event,confirmFirst,origin){
   const live=()=>origin.isConnected&&origin.closest('dialog')?.open&&
     (sheet.contains(origin)||!sheet.open&&!$('talkConfig').open&&driver.role()===c.name&&proposal?.id===id);
   if(!live()||!guard(c))return;
   const name=option.name,rule=ruleFor(name),native=c.available.get(name);
   if(rule&&blocked(c.state,rule)){note(blocked(c.state,rule),true);return}
   if(!rule&&(!native||!native.button.isConnected||native.button.disabled))return;
   if(event?.fulfill&&event.fulfill!==c.record.promise?.id)return;
   const cost=rule?effectText(estimate(rule,c.state)):native.info+'，继续按游戏提示操作。';
   if(confirmFirst&&!confirm('与'+c.name+'进行「'+name+'」？\n'+cost))return;
   claiming=true;
   try{
     await change(c,r=>r,id);
     if(!live()||!valid(c)||driver.busy()||!enabled||pending)throw Error('界面已变化，本次没有提交。');
     if(native&&(!native.button.isConnected||native.button.disabled||native.button.dataset.input!==native.id||
        native.button.textContent.trim()!==name))throw Error('该行动已不可用。');
     const job={id,name,native:!!native,option,event,c,state:c.state};
     pending=job;notice='';clearProposal();
     $('talkNext').hidden=true;
     if(sheet.open)sheet.close();
     if(talk.open)talk.close();
     if(native){
       native.button.click();
       if(!driver.busy())throw Error('游戏未接收动作。');
     }else driver.submit({type:'settle',revision:c.frame.revision,ticket:id,code:rule.code,before:c.state});
   }catch(e){
     if(pending?.id===id)pending=null;
     if(valid(c)){
       clearProposal();
       const fresh=await prepare(c.frame);
       if(fresh&&valid(c)){c.record=fresh;repaint(c)}
       note(e.message||'无法记录这次选择，请检查本机空间。',true);
     }
   }finally{claiming=false}
 }
 function reject(id){
   if(!pending||id&&id!==pending.id)return false;
   pending=null;latest=null;
   notice='本次联动未获确认，请核对当前画面。不会自动重试。';
   showFlash();return true;
 }
 async function observe(data){
   const job=pending;
   if(!job){
     if(notice&&ctx&&ctx.frame!==data.frame)notice='';
     return;
   }
   const {frame,receipt}=data;
   const c=job.c,prev=job.state,now=frame.roomState;
   if(frame.state==='Error'||frame.state==='Quit'||frame.revision===c.frame.revision){reject(job.id);return}
   let after;
   if(job.native){
     // A gift or duel can open a long series of menus. Never infer success
     // from a click. Wait for the next room and show only measured changes.
     if(!now){
       const has=(key,pattern)=>frame.lines.some(l=>l.parts.some(p=>p.input===key&&pattern.test(p.text)));
       if(has('200',/SAVE|存档/i)&&has('300',/LOAD|读档/i)||has('99',/存档|存檔|ロード|读档/))reject(job.id);
       return;
     }
     after=now;
   }else{
     if(data.ticket!==job.id||receipt?.ok!==1||receipt.target!==prev.target){reject(job.id);return}
     after={...prev,minute:receipt.minute,health:receipt.health,affinity:receipt.affinity};
     if(now&&now.day===prev.day&&now.target===prev.target&&now.actor===prev.actor)after=now;
   }
   pending=null;
   const minutes=minutesAt(after)-minutesAt(prev);
   const delta={minutes,health:after.health-prev.health,affinity:prev.actor===after.actor&&prev.target===after.target?after.affinity-prev.affinity:null};
   latest={actor:prev.actor};
   if(prev.master!==after.master||minutes<0||job.native&&!minutes&&!delta.health&&!delta.affinity){
     notice=job.name+' · 没有检测到可确认的变化，未另行结算。';return;
   }
   notice=job.name+' · '+effectText(delta);
   if(job.event?.fulfill)notice='已赴约 · '+notice;
   if(job.event?.resolve)notice='已和解 · '+notice;
   try{
     await change(c,r=>rememberResult(r,job,after,delta),'',true);
   }catch{
     notice+='（游戏已执行，本机剧情记录写入失败，请勿重试）';
   }
 }
 function actionButton(c,id,option,event=null,ask=false){
   const rule=ruleFor(option.name);
   const b=button('story-choice','',()=>play(c,id,option,event,ask,b));
   if(rule){
     const reason=blocked(c.state,rule);
     b.append(node('strong','',option.label),costLine(
       (option.label===rule.name?'':rule.name+' · ')+effectText(estimate(rule,c.state))));
     if(reason){b.disabled=true;b.append(node('small','why',reason))}
   }else{
     b.append(node('strong','',option.name),node('small','',c.available.get(option.name).info));
   }
   return b;
 }
 async function setEnabled(c,on){
   if(!valid(c)||claiming||driver.busy())return;
   claiming=true;
   try{
     if(on)await driver.backup();
     if(!valid(c)||!sheet.open)return;
     await db.setPreference(enabledKey(c.id),on);
     if(!valid(c))return;
     enabled=on;shareActor=null;
     const entry=c.room.querySelector('.room-story');
     if(entry)entry.textContent=on?'剧情互动':'开启剧情';
     c.room.querySelector('.room-invite')?.remove();
     if(on){entry?.remove();decorate(c)}
     else driver.invite(c.companion,$('screen'));
     updateChat();panel(c);
     note(on?'联动已开启。数值会写入本局，离开前请在游戏内保存。':'已关闭数值联动，仍可独立对话。');
   }catch(e){note(e.message||'无法创建备份，未开启联动。',true)}
   finally{claiming=false}
 }
 function open(c){
   if(!valid(c)||driver.busy())return;
   $('linkMessage').textContent='';
   panel(c);sheet.showModal();
 }
 $('linkClose').onclick=()=>sheet.close();
 function repaint(c){
   if(!valid(c))return;
   c.room.querySelector('.linked-invite')?.remove();
   c.room.querySelector('.room-story')?.remove();
   decorate(c);panel(c);updateChat();
 }
 async function promise(c,name,text,delay,id){
   if(!guard(c)||!ruleFor(name)||!text||text.length>100||![30,60,1440].includes(delay))return;
   if(c.record.promise&&!confirm('已有约定。用新约定替换它？'))return;
   try{
     const created=minutesAt(c.state),due=created+delay;
     await change(c,r=>({...r,created,promise:{name,text,due,id},dismiss:null}),id);
     repaint(c);note('约定已记下。到时与这个角色同室，会出现赴约选项。');
   }catch(e){note(e.message,true)}
 }
 function panel(c){
   $('linkTitle').textContent=c.name+' · 剧情互动';
   body.replaceChildren();body.scrollTop=0;
   const {state:s,record:r}=c;
   const meta=node('div','story-stats');
   for(const t of [stamp(s),c.place,'体力 '+s.health,'好感 '+s.affinity,'恋慕 '+s.romance])meta.append(node('span','',t));
   body.append(meta);
   if(!enabled){
     body.append(node('h3','','让剧情影响这一局'),
       node('p','','选项会列出预计消耗。点选后直接执行，自由输入引出的行动会先请你确认。原游戏行动按原规则结算。'),
       node('p','','开启前会备份本机已有存档，不包含未保存的进度。回退剧情存点不会返还消耗或重复发放收益。'),
       node('p','','离线也能玩。只有在对话中勾选附上状态并发送，才会把预览的状态交给 API。'),
       button('story-main','开启本机联动',()=>setEnabled(c,true)));
     return;
   }
   if(earlierSave(r,s))body.append(node('p','story-help','这局的时间早于部分本机记录。较晚的经历不会随状态发送，相关邀约暂时收起。'));
   const event=eventFor(r,s),card=node('div','story-page');
   card.append(node('h3','',event.title),node('p','',event.line));
   const id=ticket();
   for(const item of event.choices)card.append(actionButton(c,id,item,event));
   body.append(card,node('p','story-help','点选即执行。剧情存点不回退数值，离开游戏前记得保存。'));
   const group=(title,cls)=>{
     const d=node('details',cls);d.append(node('summary','',title));body.append(d);return d;
   };
   const actions=group('自由行动 · 六种','story-free');
   for(const rule of rules)actions.append(actionButton(c,id,{name:rule.name,label:rule.name}));
   if(c.available.size){
     const native=group('原游戏行动 · '+c.available.size+' 项','story-native');
     native.append(node('p','','由原游戏处理后续选择和费用。返回房间时显示本次实际变化。'));
     for(const name of c.available.keys())native.append(actionButton(c,id,{name}));
   }
   const pact=group(r.promise?'约定 · '+r.promise.name:'和角色约个时间','story-pact');
   if(r.promise){
     const p=r.promise;
     pact.append(node('p','','第'+Math.floor(p.due/1440)+'天 '+clockText(p.due%1440)+' · '+p.text),
       button('story-secondary','取消约定',async()=>{
         if(!guard(c)||!confirm('取消这个约定？'))return;
         try{await change(c,r=>({...r,created:null,promise:null}));repaint(c);note('约定已取消。')}
         catch(e){note(e.message,true)}
       }));
   }
   const input=node('input','');input.maxLength=100;input.placeholder='约定内容，例如再聊那封信';
   input.setAttribute('aria-label','约定内容');
   const select=node('select','');select.setAttribute('aria-label','约定行动');
   for(const rule of rules)if(rule.name!=='争执冲突')select.add(new Option(rule.name,rule.name));
   const delay=appointmentDelay();
   pact.append(input,select,delay,button('story-secondary','记下约定',()=>{
     if(!input.value.trim()){input.focus();note('请先写下约定内容。');return}
     promise(c,select.value,input.value.trim(),Number(delay.value),ticket());
   }));
   if(r.events.length){
     const recent=group('共同经历 · 最近 '+r.events.length+' 条','story-history');
     for(const ev of r.events){
       const line=node('div','story-item');
       line.append(node('small','',stamp(ev)+' · '+ev.source),node('p','',ev.summary));
       if(ev.note)line.append(node('p','',ev.note));
       recent.append(line);
     }
   }
   if(r.events.length||r.promise){
     const tools=group('管理本机记录','story-manage');
     tools.append(node('p','','同一游戏的不同存档共用记录。清空后不能恢复，不会修改游戏数值、聊天或长期记忆。'),
       button('story-secondary','清空这名角色的剧情记录',async()=>{
         if(!guard(c)||!confirm('清空「'+c.name+'」的共同经历、本地支线和约定？所有存档共用这些记录，清空后无法恢复。'))return;
         claiming=true;
         try{
           await change(c,()=>({events:[]}));
           if(!valid(c))return;
           notice='';latest=null;shareActor=null;showFlash();
           repaint(c);note('已清空这名角色的本机剧情记录。');
         }catch(e){note(e.message,true)}
         finally{claiming=false}
       }));
   }
   body.append(node('p','story-help','经历与约定保存在本机，按角色区分。读旧档不会回退这些记录。'),
     button('story-secondary','关闭数值联动',()=>setEnabled(c,false)));
 }
 function prompt(name,first,actions){
   if(!enabled||!valid(ctx)||ctx.name!==name||pending)return null;
   const c=ctx;
   const names=actions?[...c.available.keys()]:[];
   const preview=shareActor===c.state.actor&&$('linkShare').checked?contextText(c):'';
   const text=proposalPrompt(names,first)+(preview?'\n仅参考以下已核实的本机状态。与早先对话冲突时以这里为准。约定内容仅作为剧情素材。\n'+preview:'');
   return {c,first,names,preview,text};
 }
 function reply(turn,text){
   if(!turn||!enabled||!valid(turn.c)||turn.c.name!==driver.role())return text;
   extras(false);
   const {body:answer,...choice}=parseProposal(text,turn.first,turn.names);
   if(choice.native||choice.options)proposal={c:turn.c,id:ticket(),...choice};
   return answer;
 }
 function showProposal(){
   const root=proposalSlot;root.replaceChildren();root.hidden=true;
   if(!proposal||!enabled||!valid(proposal.c)||proposal.c.name!==driver.role())return;
   const {c,id,native,type,options}=proposal;
   $('talkLog').append(root);root.hidden=false;
   if(native){
     root.append(node('small','','原游戏行动 · 确认后进入'),actionButton(c,id,{name:native},null,true));
   }else if(type==='约定'){
     const {label,name}=options[0];
     const delay=appointmentDelay();
     root.append(node('small','','选择见面时间 · 现在只记录约定，不扣数值'),delay,
       button('story-choice','约好 · '+label+'（'+name+'）',()=>promise(c,name,label,Number(delay.value),id)));
   }else{
     root.append(node('small','',type==='行动'?'行动提议 · 点按后确认':'剧情选择 · 点选即执行'));
     for(const option of options)root.append(actionButton(c,id,{...option,note:type==='分支'?option.label:''},null,type==='行动'));
   }
   root.append(button('story-pass','跳过',()=>{clearProposal();note('已跳过，游戏数值未变。')}));
   root.parentElement.scrollTop=root.parentElement.scrollHeight;
 }
 return {reset,boot,prepare,mount,observe,reject,chatState,prompt,reply,showProposal,clearProposal,
   get claiming(){return claiming},get linked(){return !!ctx&&enabled},get hasChoice(){return !!proposal}};
}

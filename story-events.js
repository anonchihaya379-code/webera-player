import {rules,ruleFor,clockText,effectText} from './link-rules.js';

// Local scenes are authored alternatives to an online turn. They never create
// inventory, jump the clock or run a command on their own.
const arcs=[
 {start:{title:'迟到的挑战书',line:'我写好了挑战书，临到门口又把名字涂掉了。你愿意先帮我看看吗？',
   choices:[['听听犹豫的原因','深入交流','你知道了对方害怕失败。','practice'],['提议先来一场小游戏','共同娱乐','你们把挑战改成了合作练习。','team']]},
  practice:{title:'第一步',line:'上次那张纸还在我口袋里。要是第一回合就出错呢？',
   choices:[['说说自己输过的那一场','安慰鼓励','你们约好，输掉也一起复盘。'],['一起练习最难的一步','共同娱乐','反复练习后，挑战书终于署了名。']]},
  team:{title:'默契考验',line:'上回我们一起玩的时候，你是怎么猜到我下一步的？',
   choices:[['交换彼此的思路','深入交流','你们学会了一个只有彼此懂的手势。'],['再试一次，换我来猜','共同娱乐','猜错三次后，你们笑得停不下来。']]}},
 {start:{title:'两张路线图',line:'如果只能留下一张地图，你会选熟悉的小路，还是这条没写名字的？',
   choices:[['一起走一段熟悉的路','自由约会','你们沿熟悉的小路散步，发现一块旧路牌。','sign'],['坐下聊聊未知的路线','日常闲聊','两个人在地图上画出了想象的终点。','map']]},
  sign:{title:'旧路牌上的字',line:'那块路牌上有两个模糊的字。我总觉得很像我们的名字。',
   choices:[['一起回去辨认','自由约会','原来是旧地名，你们多了一个共同的秘密。'],['说起自己记忆里的地名','深入交流','你们交换了各自难忘的地方。']]},
  map:{title:'地图的背面',line:'我在背面画了个小小的终点。你猜，那里有什么？',
   choices:[['把答案编成故事','共同娱乐','你们轮流接龙，写完了这趟想象的旅程。'],['问为什么选了那里','深入交流','聊起终点，你们发现彼此都想有个能安心歇脚的地方。']]}},
 {start:{title:'没说完的一句',line:'有件事我排练过好几次，可一见到你就忘了要怎么开头。',
   choices:[['等对方慢慢说','安慰鼓励','你们约好下次认真听完这件事。','listen'],['先讲个轻松的笑话','日常闲聊','紧张稍微缓解了，对方还藏着半句真心话。','answer']]},
  listen:{title:'留给你的时间',line:'上次你没有催我。现在，我想把事情说完。',
   choices:[['关掉手边的东西，专心听','深入交流','这一次，对方终于把心事说完了。'],['一起走一走，边走边聊','自由约会','散步回来时，你们都轻松了不少。']]},
  answer:{title:'这次轮到我',line:'上次的笑话我记住了。今天换我来逗你笑，怎么样？',
   choices:[['认真当一次听众','日常闲聊','一个蹩脚的笑话，换来了两个人的笑声。'],['比比谁先笑出来','共同娱乐','你们给这场比赛定了一个平局。']]}}
];
export const minutesAt=s=>s.day*1440+s.minute;
export const earlierSave=(record,state)=>record.created>minutesAt(state)||record.events.some(e=>minutesAt(e)>minutesAt(state));
const choice=([label,name,note,next])=>({label,name,note,next});
export function eventFor(record,state){
 const now=minutesAt(state);
 if(record.issue&&record.issue<=now){
   return {title:'把话说开',line:'上次我们都没把话说清楚。现在能重新谈谈吗？',
     choices:[choice(['先听听对方的感受','安慰鼓励','你们终于愿意听完彼此的话。']),choice(['一起梳理分歧','深入交流','彼此把分歧说清楚了。'])],resolve:true};
 }
 const promise=record.promise;
 if(promise&&now>=promise.due){
   return {title:'到了约好的时间',line:promise.text,fulfill:promise.id,
     choices:[choice(['兑现约定',promise.name,'兑现了约定：'+promise.text])]};
 }
 const arc=record.arc?.since>now?null:record.arc;
 const index=arc?.index??((state.actor+state.day+Math.floor(state.minute/360)+Math.max(0,state.romance)+Math.floor(state.affinity/100)+(record.finished||0))%arcs.length);
 const stage=arc?.next||'start',scene=arcs[index][stage];
 return {...scene,index,stage,choices:scene.choices.map(choice)};
}
export function rememberResult(record,job,after,delta){
 const {state,name,option,event,id}=job,when=minutesAt(after);
 const note=option?.note||'';
 if(name==='争执冲突')record.issue=when;
 if(event?.resolve)record.issue=false;
 if(event?.fulfill&&record.promise?.id===event.fulfill){delete record.promise;delete record.created}
 if(event?.stage){
   if(option.next)record.arc={index:event.index,next:option.next,since:when};
   else{delete record.arc;record.finished=(record.finished||0)+1}
 }
 record.hold=when+30;
 const summary=name+' · '+effectText(delta);
 record.events=[{id,summary,note,day:after.day,minute:after.minute,source:job.native?'游戏':'剧情'},...record.events].slice(0,24);
 return record;
}
export function previewContext(state,place,record){
 return [
   '第'+state.day+'天 '+clockText(state.minute)+' · '+place,
   '玩家体力 '+state.health+' · 好感 '+state.affinity+' · 恋慕等级 '+state.romance,
   record.issue&&record.issue<=minutesAt(state)?'还有一次争执没有和解。':'',
   record.promise&&record.created<=minutesAt(state)?'约定 · 第'+Math.floor(record.promise.due/1440)+'天 '+clockText(record.promise.due%1440)+' · '+record.promise.name+' · '+record.promise.text:'',
   ...record.events.filter(e=>minutesAt(e)<=minutesAt(state)).slice(0,2).map(e=>'第'+e.day+'天 '+clockText(e.minute)+' '+e.summary+' '+e.note)
 ].filter(Boolean).join('\n');
}
export function proposalPrompt(nativeNames,first){
 return '\n只有本地引擎可以结算。下列标签只提议行动，不意味着玩家接受。不要报告点数、提前写入进度或记忆。'+
   '可选剧情类型：'+rules.map(x=>x.name).join('、')+'。'+
   (nativeNames.length?'原游戏优先使用【建议：可用互动名称】，不要为同一件事附加剧情类型。':'')+
   (first?'':'玩家已经描述明确行动时可单列【行动：类型】，等玩家确认。')+
   '如果是需要选择的下一步，可另起一行写【分支：选项文字｜类型】，最多两行，每行一个。也可提出未来约定【约定：内容｜类型】（仅限非冲突类型，具体时间由玩家定）。每轮只能选一种标签形式。普通对话、拒绝或不确定时省略这些标签。不接受数字或命令。';
}
// Parse only complete lines. Mixed/extra commands degrade to dialogue.
export function parseProposal(text,first,nativeNames){
 const matches=[];
 const body=text.replace(/^【(行动|分支|约定|建议)：([^【】\n\r]{1,180})】[ \t]*\r?$/gm,(all,type,raw)=>{
   matches.push([type,raw.trim()]);return '';
 }).trim();
 const plain={body};
 if(!matches.length||matches.length>2||/【(?:行动|分支|约定|建议)[：:]/.test(body))return plain;
 const type=matches[0][0];
 if(matches.some(([t])=>t!==type)||type!=='分支'&&matches.length!==1)return plain;
 if(type==='建议')return nativeNames.includes(matches[0][1])?{body,native:matches[0][1]}:plain;
 if(first&&type==='行动')return plain;
 const options=[];
 for(const [,raw] of matches){
   const parts=raw.split(/[｜|]/).map(s=>s.trim());
   if(parts.length!==(type==='行动'?1:2))return plain;
   const name=parts.at(-1),label=parts[0];
   if(!ruleFor(name)||!label||/[<>]|^[+\-\d.\s]+$/.test(label)||label.length>(type==='约定'?100:42)||/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(label))return plain;
   if(type==='约定'&&name==='争执冲突'||options.some(o=>o.label===label))return plain;
   options.push({name,label});
 }
 return {body,type,options};
}

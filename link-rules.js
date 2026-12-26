// Public bridge v1. The local extension builds its numeric cases from this table.
// The model may choose a label. It can never supply an input code or an amount.
const rates=[["日常闲聊",5,5,1],["深入交流",15,15,3],["安慰鼓励",10,10,4],["共同娱乐",30,40,6],["自由约会",60,80,10],["争执冲突",10,10,-3]];
export const rules=Object.freeze(rates.map(([name,minutes,cost,bond],i)=>Object.freeze({name,minutes,cost,bond,code:i+1})));
export const ruleFor=name=>rules.find(x=>x.name===name);
export const signed=n=>n>0?'+'+n:String(n);
export function clockText(minute){
 return Math.floor(minute/60)+':'+String(minute%60).padStart(2,'0');
}
export function estimate(rule,state){
 const delta=Math.max(0,Math.min(999999,state.affinity+rule.bond))-state.affinity;
 return {minutes:rule.minutes,health:-rule.cost,affinity:delta};
}
export function effectText({minutes,health,affinity}){
 return ['时间 '+signed(minutes)+' 分钟','体力 '+signed(health),affinity==null?'':('好感 '+signed(affinity))].filter(Boolean).join(' · ');
}
export function blocked(state,rule){
 if(!state?.target||!state.ready)return '请在同室角色清醒、可交谈时使用';
 if(state.minute+rule.minutes>=1440)return '跨日请先结束一天';
 if(state.health<=rule.cost)return '体力不足，请先休息';
 return '';
}
export const commandBase=977000000;
export function storyCode(state,rule){
 return commandBase+state.target*10+rule.code;
}
export function sameScene(a,b){
 return !!a&&!!b&&['target','actor','master','day','minute','place','health','affinity','romance','ready'].every(k=>a[k]===b[k]);
}
const numeric=s=>/^-?\d{1,10}$/.test(s)&&Number.isSafeInteger(Number(s));
function snapshot(fields){
 if(fields.length!==10||!fields.every(numeric))return;
 const [master,target,actor,day,minute,place,health,affinity,romance,ready]=fields.map(Number);
 if(master<0||target<0||target>99999||actor<0||day<0||minute<0||minute>1440||health<0||affinity<0||affinity>999999||![0,1].includes(ready))return;
 return {master,target,actor,day,minute,place,health,affinity,romance,ready:!!ready};
}
// Only the live menu generation carries an input. Historical markers are
// removed before rendering and can never authorize a stale command.
export function unpackFrame(frame){
 let current,receipt,ambiguous=false;
 frame.lines=frame.lines.filter(line=>{
   if(line.parts.length!==1)return true;
   const part=line.parts[0],t=(part.text||'').trim();
   if(t.startsWith('~W9~')){
     if(part.input==='98764'){
       if(current)ambiguous=true;
       current=snapshot(t.slice(4).split(':'));
     }
     return false;
   }
   if(t.startsWith('~R9~')){
     const fields=t.slice(4).split(':');
     if(fields.length===6&&fields.every(numeric)){
       const [target,code,ok,minute,health,affinity]=fields.map(Number);
       receipt={target,code,ok,minute,health,affinity,line:line.id};
     }
     return false;
   }
   return true;
 });
 if(current&&!ambiguous&&frame.state==='WaitInput'&&frame.time<0&&frame.mode==='IntValue'&&!frame.one)frame.roomState=current;
 return receipt;
}

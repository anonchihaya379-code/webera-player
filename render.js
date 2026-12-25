import {interactions} from './language.js';
import {compactStatus,rosterRow} from './dashboard.js';
import {phonePage} from './phone.js';
import {renderBoard,fightPanel} from './board.js';
import {imageBytes,usesNetwork} from './media.js';
const make=(tag,cls,text)=>{
 const node=document.createElement(tag);
 if(cls)node.className=cls;
 if(text!=null)node.textContent=text;
 return node;
};
const recent=new Map();
async function asset(meta,key){
 const id=meta.id+'/'+key;
 if(recent.has(id)){const hit=recent.get(id);recent.delete(id);recent.set(id,hit);return hit}
 const task=(async()=>{
   const data=await imageBytes(meta,key);
   if(!data)return null;
   const url=URL.createObjectURL(new Blob([data],{type:'image/'+key.split('.').pop().toLowerCase().replace('jpg','jpeg')}));
   try{
     const image=new Image();
     image.src=url;
     await image.decode();
     return image;
   }finally{URL.revokeObjectURL(url)}
 })();
 recent.set(id,task);
 if(recent.size>6)recent.delete(recent.keys().next().value);
 let img;
 try{img=await task}catch(e){if(recent.get(id)===task)recent.delete(id);throw e}
 if((!img||img.width*img.height>2500000)&&recent.get(id)===task)recent.delete(id);
 return img;
}
async function paint(node,p,meta,alive){
 const rect=p.rect||[0,0,p.w,1],w=Math.max(1,Math.abs(rect[2])),h=Math.max(1,Math.abs(rect[3]));
 const canvas=make('canvas','art');
 const scale=Math.min(2,1400/w,1400/h);
 canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
 canvas.setAttribute('aria-label',p.sprite);
 canvas.style.width=w+'px';
 node.append(canvas);
 const ctx=canvas.getContext('2d');
 if(!ctx)throw Error('图片内存不足');
 ctx.scale(scale,scale);
 if(!p.layers?.length)throw Error('图片未导入');
 await paintLayers(ctx,p.layers,meta,alive);
}
async function masked(ctx,l,meta,alive){
 if(!l.content||!l.mask)throw Error('遮罩层数超限');
 const [x,y,w,h]=l.dst,[sx,sy,sw,sh]=l.src;
 const t=ctx.getTransform(),ox=t.e+t.a*x,oy=t.f+t.d*y;
 if(w<=0||h<=0||sw<=0||sh<=0)return;
 const left=Math.max(0,Math.round(ox)),top=Math.max(0,Math.round(oy));
 const width=Math.min(ctx.canvas.width,Math.round(ox+t.a*w))-left;
 const height=Math.min(ctx.canvas.height,Math.round(oy+t.d*h))-top;
 if(width<=0||height<=0)return;
 const temp=make('canvas');
 temp.width=width;temp.height=height;
 const g=temp.getContext('2d',{willReadFrequently:true});
 if(!g)throw Error('遮罩绘图内存不足');
 try{
    const ax=t.a*w/sw,ay=t.d*h/sh;
    const getPixels=async layers=>{
       g.resetTransform();g.clearRect(0,0,width,height);
       g.setTransform(ax,0,0,ay,ox-left-ax*sx,oy-top-ay*sy);
       await paintLayers(g,layers,meta,alive);
       if(!alive())return;
       return g.getImageData(0,0,width,height).data;
    };
    const src=await getPixels(l.content);
    if(!alive())return;
    const mask=await getPixels(l.mask);
    if(!alive())return;
    // EEv52 uses the blue byte of BGRA mask pixels and 8-bit fixed point blending.
    const result=ctx.getImageData(left,top,width,height),dst=result.data;
    for(let i=0;i<src.length;i+=4){
       const blue=mask[i+2];
       if(!blue)continue;
       const mix=Math.round((blue+1)*ctx.globalAlpha);
       for(let k=i;k<i+4;k++)dst[k]=(src[k]*mix+dst[k]*(256-mix))>>8;
    }
    ctx.putImageData(result,left,top);
 }finally{temp.width=1;temp.height=1}
}
function paintPixels(ctx,l){
 // One immutable 64 x 64 RGBA tile per batch of script pixel writes.
 const tmp=make('canvas'),side=64,bytes=atob(l.value);
 if(bytes.length!==side*side*4)throw Error('图像数据错误');
 tmp.width=tmp.height=side;
 try{
    const g=tmp.getContext('2d');
    if(!g)throw Error('图片内存不足');
    const data=g.createImageData(side,side);
    for(let i=0;i<bytes.length;i++)data.data[i]=bytes.charCodeAt(i);
    g.putImageData(data,0,0);
    ctx.save();
    try{ctx.imageSmoothingEnabled=false;ctx.drawImage(tmp,...l.src,...l.dst)}
    finally{ctx.restore()}
 }finally{tmp.width=tmp.height=1}
}
async function paintLayers(ctx,layers,meta,alive){
 for(const l of layers){
   if(!alive())return;
   const [x,y,width,height]=l.dst;
   ctx.globalAlpha=Math.max(0,Math.min(1,l.alpha));
   if(l.kind==='masked')await masked(ctx,l,meta,alive);
   else if(l.kind==='pixels')paintPixels(ctx,l);
   else if(l.kind==='image'){
     const img=await asset(meta,l.value);
     if(!alive())return;
     if(!img)throw Error('缺少图片包');
     ctx.drawImage(img,...l.src,...l.dst);
   }else if(l.kind==='text'){
     ctx.font=height+'px sans-serif';ctx.textBaseline='top';
     ctx.fillStyle='#'+(l.weight&0xffffff).toString(16).padStart(6,'0');
     ctx.fillText(l.value,x,y);
   }else{
     ctx.fillStyle=ctx.strokeStyle=l.value;ctx.lineWidth=l.weight||1;
     if(l.kind==='line'){ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+width,y+height);ctx.stroke()}
     if(l.kind==='rect')ctx.strokeRect(...l.dst);
     if(l.kind==='fill')ctx.fillRect(...l.dst);
   }
 }
}
// Release old backing stores on iOS instead of waiting for garbage collection.
let stop=()=>{};
export function releaseArt(){stop();recent.clear()}
function free(node){
 for(const c of node.querySelectorAll('canvas')){c.width=1;c.height=1}
 node.replaceChildren();
}
function paintQueue(tasks,meta,defer){
 let disposed=false,observer,working=0;
 const queue=new Set(),lookup=new Map();
 stop=()=>{
    disposed=true;observer?.disconnect();queue.clear();
    for(const {node} of tasks)free(node);
 };
 async function draw(job){
    const alive=()=>!disposed&&job.visible;
    try{await paint(job.node,job.part,meta,alive)}
    catch(err){
       if(!alive())return;
       free(job.node);
       if(job.onMissing)job.onMissing(err.message);
       else if(job.node.closest('.target-hero,.contacts')){
         job.node.title=err.message;
         job.node.append(make('small','missing','暂无图片'));
       }
       else job.node.append(make('small','missing',err.message+' · '+job.part.sprite));
    }
 }
 if(!defer||!('IntersectionObserver' in window)){
    let i=0;
    async function pump(){
       while(!disposed&&i<tasks.length){const job=tasks[i++];job.visible=true;await draw(job)}
    }
    return Promise.all([pump(),pump(),pump()]);
 }
 function pump(){
    while(!disposed&&working<3&&queue.size){
       const job=queue.values().next().value;
       queue.delete(job);
       working++;job.busy=true;
       draw(job).finally(()=>{
          if(!job.visible||disposed)free(job.node);
          working--;job.busy=false;pump();
       });
    }
 }
 observer=new IntersectionObserver(entries=>{
    for(const e of entries){
       const job=lookup.get(e.target);
       job.visible=e.isIntersecting;
       if(e.isIntersecting){
          if(!job.busy&&!job.node.firstChild)queue.add(job);
       }else{
          queue.delete(job);
          if(!job.busy)free(job.node);
       }
    }
    pump();
 },{root:document.getElementById('screen'),rootMargin:'100px'});
 for(const job of tasks){
    const [,,w,h]=job.part.rect||[0,0,job.part.w,1];
    job.node.style.width=Math.max(1,Math.abs(w))+'px';
    job.node.style.aspectRatio=Math.max(1,Math.abs(w))+' / '+Math.max(1,Math.abs(h));
    job.node.classList.add('reserved');
    // Small generated controls are cheap and need to remain available when
    // their buttons scroll in and out of the viewport during adjustments.
    if(tasks.length<=12&&Math.abs(h)<=40&&Math.abs(w)<=640&&job.part.layers?.every(l=>['fill','pixels'].includes(l.kind))){
       job.visible=true;queue.add(job);continue;
    }
    lookup.set(job.node,job);
    observer.observe(job.node);
 }
 pump();
}
function legible(hex){
 if(!hex?.startsWith('#'))return '';
 const rgb=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
 if(Math.max(...rgb)<115)return '#afbdc2';
 if(Math.min(...rgb)>170&&Math.max(...rgb)-Math.min(...rgb)<15)return '';
 return hex;
}
const textFor=p=>p.text??'';
const divider=/^[─—━=－―＿￣\-]{6,}$/;
const trimRule=t=>t.replace(/[─—━－―]{4,}/g,'').replace(/[ \t\u3000]{3,}/g,' ');
function currentRows(rows,expanded){
 if(expanded||rows.length<=34)return rows;
 const first=rows.findIndex(l=>l.parts.some(p=>p.input!=null));
 // Keep the context just above a prompt, including the picture that belongs to it.
 let start=first<0?rows.length-38:Math.max(0,first-14);
 if(first>0){
   for(let j=first-1;j>start;j--){
     const raw=rows[j].parts.map(textFor).join('').trim();
     if(/^[-+]?\d{1,6}$/.test(raw)&&/^\s*\[\s*\d+\s*\]/.test(rows[j-1].parts.map(textFor).join(''))){
       start=j+1;break;
     }
   }
 }
 if(rows.length<=65&&first>=32&&rows[2]?.parts.some(p=>p.sprite))start=Math.max(start,31);
 return rows.slice(Math.max(0,start));
}
function compactButtons(row){
 const buttons=[...row.children];
 if(!buttons.length||!buttons.every(b=>b.tagName==='BUTTON'&&!b.querySelector('.illustration,[data-face]')))return;
 const labels=buttons.map(b=>{
    const raw=b.textContent.trim().replace(/\s+/g,' ');
    const m=raw.match(/^\[\s*(-?\d+)\s*\]\s*(?:[-－]\s+)?(.+)$/)||raw.match(/^(.+?)\s*\[\s*(-?\d+)\s*\]$/);
    if(!m)return null;
    const value=b.dataset.input;
    const text=(m[1]===value?m[2]:m[2]===value?m[1]:'').trim();
    if(!text||/^-+$/.test(text)||text.length>22||/^\[/.test(text))return null;
    return [value,text];
 });
 if(!labels.every(Boolean)||!buttons.length)return;
 if(buttons.length===1){
    row.classList.add('standalone');
    buttons[0].replaceChildren(make('small','shortcut',labels[0][0]),make('span','caption',labels[0][1]));
    return;
 }
 row.classList.add('choices');
 if(labels.some(([,t])=>t.length>9))row.classList.add('long-choices');
 buttons.forEach((b,i)=>b.replaceChildren(make('small','shortcut',labels[i][0]),make('span','caption',labels[i][1])));
}
export async function render(container,frame,meta,send,{expanded=false,fonts=new Map()}={}){
 const views=make('div','sheet');
 const tasks=[];
 let empty=0;
 function row(line,parent){
  const text=line.parts.map(textFor).join('');
  const button=line.parts.some(p=>p.input!=null);
  const media=line.parts.some(p=>p.sprite||p.children||p.box);
  if(!text.trim()&&!button&&!media){empty++;return}
  if(!button&&!media){
    if(divider.test(text.trim())){
      if(parent.childElementCount&&!['HR','H3'].includes(parent.lastElementChild.tagName))parent.append(make('hr'));
      empty=0;return;
    }
    const clean=trimRule(text).trim();
    if(!clean||/^[┏┓┗┛┃│─━\s]+$/.test(clean))return;
    if(clean.length<32&&/[─—━－―]{4,}/.test(text)){
       if(parent.lastElementChild?.tagName==='HR')parent.lastElementChild.remove();
       parent.append(make('h3','subhead',clean));empty=0;return;
    }
  }
  const el=make('div','row'+(button?' options':''));
  if(empty>0&&empty<6)el.style.marginTop='0.5rem';
  empty=0;
  el.style.textAlign=['left','center','right'][line.align]||'left';
  let target,previous;
  for(const part of line.parts){
    if(part.children){
       const box=make('div','inner');
       for(const child of part.children)row(child,box);
       el.append(box);continue;
    }
    if(part.input==null&&!part.sprite&&!part.box&&!trimRule(textFor(part)).trim()&&button)continue;
    if(part.input!=null){
      if(!target||previous!==part.input){
        target=make('button','option');target.type='button';target.dataset.input=part.input;
        target.onclick=e=>send(part.input,e);
        el.append(target);
      }
      previous=part.input;
    }else{target=el;previous=undefined}
    if(part.hint)target.title=part.hint;
    const span=make('span');
    if(part.sprite){
      span.className='illustration';
      tasks.push({node:span,part});
    }else if(part.box){
      span.className='swatch';span.style.backgroundColor=part.color;
      span.style.width=Math.abs(part.box[2])+'px';span.style.height=Math.abs(part.box[3])+'px';
    }else{
      if(part.face&&fonts.has(part.face)){
        span.style.fontFamily=fonts.get(part.face).family+',sans-serif';
        span.dataset.face='local';
      }
      span.textContent=(part.face)?(part.text||''):trimRule(part.text||'');
      if(part.color&&(target===el))span.style.color=legible(part.color);
      if(part.style&1)span.style.fontWeight=700;
      if(part.style&2)span.style.fontStyle='italic';
      if(part.style&4)span.style.textDecoration='underline';
      if(part.style&8)span.style.textDecoration='line-through';
    }
    target.append(span);
  }
  for(const b of el.querySelectorAll('button'))if(!b.textContent.trim()&&!b.querySelector('.illustration,[data-face]'))b.textContent=b.dataset.input;
  if(button){
    compactButtons(el);
    if(el.querySelectorAll('button').length===5&&line.parts.some(p=>p.sprite&&p.rect?.[2]>=220&&p.rect[3]<=40)){
      el.classList.add('color-ramp');
    }
  }
  parent.append(el);
 }
 const rows=currentRows(frame.lines,expanded);
 const ctx={make,send,tasks,fonts,row};
 if(expanded||frame.mode==='PrimitiveMouseKey'||(!renderBoard(views,frame.lines,rows,ctx)&&!phonePage(views,rows,ctx))){
   const adapt=frame.mode!=='PrimitiveMouseKey';
   for(let i=0;i<rows.length;i++){
     if(adapt&&fightPanel(rows,i,views,make)){i+=9;empty=0;continue}
     const count=adapt&&compactStatus(rows,i,views,ctx);
     if(count){i+=count-1;empty=0;continue}
     if(adapt&&rosterRow(rows[i],views,ctx)){empty=0;continue}
     row(rows[i],views);
   }
 }
 stop();
 await paintQueue(tasks,meta,expanded||tasks.length>5||usesNetwork());
 if(!expanded&&frame.mode!=='PrimitiveMouseKey')compactPrompt(views);
 if(!expanded&&views.querySelector('.roster-row'))rosterSearch(views,make);
 if(!expanded&&frame.mode!=='PrimitiveMouseKey'&&!views.querySelector('.table-panel'))mountInteractions(views,make);
 if(!expanded&&frame.time<0&&frame.mode!=='PrimitiveMouseKey'&&!views.querySelector('.prompt-sticky-actions'))mobileIndex(views,make);
 container.replaceChildren(views);
}

function compactPrompt(root) {
  if (!root || !root.classList || !root.classList.contains('sheet')) return;
  if (root.matches('.table-active') || root.querySelector('.table-active')) return;
  const text = root.textContent || '';
  const isCardDetail = text.includes('卡片詳細画面') || text.includes('卡片详情');
  const isEffectConfirm = /确认.{0,6}诱发效果/.test(text) || text.includes('待机效果确认');
  if (!isCardDetail && !isEffectConfirm) return;
  if (isCardDetail) {
    const artButtons = Array.from(root.querySelectorAll('.row.options button.option')).filter(btn => {
      const ill = btn.querySelector('.illustration');
      return !!ill && !btn.querySelector('[data-face]');
    });
    if (artButtons.length === 1) {
      artButtons[0].classList.add('prompt-card-art');
    }
  }
  const rows = root.querySelectorAll('.row.options');
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i];
    const hasAction = Array.from(row.querySelectorAll('button')).some(btn => {
      const label = btn.textContent || '';
      return label.includes('返回') || label.includes('确定发动');
    });
    if (hasAction) {
      const choices=row.previousElementSibling;
      if(isCardDetail&&choices?.matches('.row.options')&&!choices.querySelector('.illustration')&&
         choices.querySelectorAll('button').length<=2&&row.querySelectorAll('button').length===1){
        row.prepend(...choices.childNodes);
        choices.remove();
      }
      row.classList.add('prompt-sticky-actions');
      break;
    }
  }
}

function rosterSearch(root,make){
 if(!root||!make||root.querySelector('.roster-search'))return;
 const rows=[...root.children].filter(el=>el.classList?.contains('roster-row'));
 if(rows.length<3)return;
 const groups=rows.map(row=>{
  const btns=[...row.querySelectorAll('button')];
  const isArrow=b=>!b.querySelector('strong');
  const arrows=btns.filter(isArrow);
  const items=btns.filter((b,i)=>!isArrow(b,i)).map(el=>({el,text:(el.textContent||'').replace(/\s+/g,' ').trim().toLowerCase()}));
  return{row,arrows,items};
 });
 const total=groups.reduce((n,g)=>n+g.items.length,0);
 if(!total)return;
 const bar=make('div','roster-search'),input=make('input','roster-search-input'),count=make('span','roster-search-count');
 input.type='search';input.autocomplete='off';input.placeholder='本页姓名、编号或属性';input.setAttribute('aria-label','搜索当前页');
 count.setAttribute('aria-live','polite');bar.append(input,count);root.insertBefore(bar,rows[0]);
 const apply=()=>{
  const terms=input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  let shown=0;
  for(const {row,arrows,items} of groups){
   let rowShown=0;
   for(const {el,text} of items){
    const hit=!terms.length||terms.every(t=>text.includes(t));
    el.hidden=!hit;el.classList.toggle('roster-search-hide',!hit);
    if(hit){rowShown++;shown++;}
   }
   const hideRow=!!(terms.length&&!rowShown&&!arrows.length);
   row.hidden=hideRow;row.classList.toggle('roster-search-hide',hideRow);
   row.classList.toggle('roster-search-arrows',!!(terms.length&&!rowShown&&arrows.length));
  }
  count.textContent=terms.length?(shown?`匹配 ${shown}/${total}`:`无匹配 0/${total}`):`共 ${total} 项`;
 };
 input.addEventListener('input',apply);input.addEventListener('search',apply);apply();
}


// Only point to visible game choices whose numeric key AND name agree.
// A guide cannot create inputs, override dispatch, or supply executable text.
function mountInteractions(root,make){
 const rules=interactions();
 if(!rules.length)return;
 const room=root.querySelector('.room');
 const buttons=[...(room||root).querySelectorAll('button[data-input]')].filter(b=>!b.closest('details,[hidden]'));
 const entries=rules.map(([group,id,name,rule])=>{
   const button=buttons.find(b=>{
     if(b.dataset.input!==id)return false;
     const text=(b.querySelector('.caption')||b).textContent.replace(/\s+/g,'')
       .replace(/^\[\d+\][-－]?|\[\d+\]$/g,'');
     return text===name;
   });
   return {group,name,rule,button};
 });
 if(!room&&entries.filter(e=>e.button).length<2)return;
 const panel=interactionPanel(make,entries);
 if(room)room.querySelector('.gauges').after(panel);
 else{
   const first=buttons.find(b=>entries.some(e=>e.button===b));
   const row=first.closest('.row,.room-actions');
   if(row)row.before(panel);
 }
}
function interactionPanel(make,entries){
 const list=Array.isArray(entries)?entries.filter(Boolean):[],total=list.length;
 const isAvail=e=>Boolean(e.button&&!e.button.disabled);
 const available=list.filter(isAvail).length;
 const details=make('details','interact-panel');
 const summary=make('summary','interact-summary');
 summary.append(make('span','interact-title','角色互动'),make('span','interact-total',`${available}/${total}`));
 const body=make('div','interact-body'),toolbar=make('div','interact-toolbar');
 const search=make('input','interact-search'),count=make('span','interact-count');
 search.type='search';search.autocomplete='off';search.placeholder='筛选互动 / 组别 / 条件';search.setAttribute('aria-label','筛选角色互动');
 count.setAttribute('aria-live','polite');toolbar.append(search,count);body.append(toolbar,make('p','interact-note','可用项直接执行当前菜单指令。灰色项列出主要条件，也可能因菜单收起而暂不可用。时间均为游戏内时间。'));
 const groups=new Map();
 for(const e of list){
  const k=String(e.group||'').trim()||'其他';
  if(!groups.has(k))groups.set(k,[]);
  groups.get(k).push(e);
 }
 const groupNodes=[];
 for(const [gn,items] of groups){
  const sec=make('div','interact-group'),wrap=make('div','interact-list'),rows=[];
  sec.append(make('h4','interact-heading',gn));
  for(const e of items){
   const name=String(e.name||'').trim()||'未命名互动',rule=String(e.rule||'').trim(),avail=isAvail(e),orig=e.button;
   const node=make(avail?'button':'div',`interact-item ${avail?'interact-available':'interact-unavailable'}`);
   if(avail){node.type='button';node.onclick=()=>orig.click();}else node.setAttribute('aria-disabled','true');
   const top=make('span','interact-top');top.append(make('span','interact-name',name));
   top.append(make('span','interact-badge',avail?'可执行 ›':'暂不可用'));
   node.append(top);if(rule)node.append(make('small','interact-rule',rule));
   wrap.append(node);rows.push({node,text:`${gn} ${name} ${rule} ${avail?'可用':'暂不可用'}`.toLowerCase()});
  }
  sec.append(wrap);body.append(sec);groupNodes.push({sec,rows});
 }
 const empty=make('p','interact-empty',total?'未找到匹配的互动项':'暂无互动项');body.append(empty);
 const filter=()=>{
  body.scrollTop=0;
  const terms=search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);let shown=0;
  for(const g of groupNodes){
   let gs=0;
   for(const r of g.rows){const h=!terms.length||terms.every(t=>t==='可用'?r.node.tagName==='BUTTON':r.text.includes(t));r.node.hidden=!h;r.node.classList.toggle('interact-hide',!h);if(h){gs++;shown++;}}
   g.sec.hidden=!gs;g.sec.classList.toggle('interact-hide',!gs);
  }
  empty.hidden=shown>0;empty.classList.toggle('interact-hide',shown>0);
  count.textContent=terms.length?`匹配 ${shown}/${total}`:`可用 ${available}/${total}`;
 };
 search.addEventListener('input',filter);search.addEventListener('search',filter);filter();
 details.append(summary,body);return details;
}

function mobileIndex(root,make){
 if(!root||!make||!root.classList?.contains('sheet')||root.querySelector('.ui-index'))return;
 const optRows=[...root.children].filter(el=>el.classList?.contains('row')&&el.classList.contains('options'));
 const norm=s=>String(s||'').replace(/\s+/g,' ').trim();
 const allBtns=optRows.flatMap(r=>[...r.querySelectorAll('button.option[data-input]')]).filter(b=>norm(b.textContent));
 if(allBtns.length<8&&!(allBtns.length>=5&&/词典|图鉴|设施|商店|委托|种族|属性/.test(root.textContent)))return;
 if(root.querySelector('.color-ramp,.roster-row,.phone-page,.table-panel,.interact-panel'))return;
 if(/委托受理|全部任务|新任务/.test(root.textContent)){
   for(const r of optRows){
     for(const span of r.querySelectorAll('span:not([data-face]):not(.illustration)')){
       if(span.children.length)continue;
       span.textContent=span.textContent.replace(/^[┃│\s]+|[┃│\s]+$/g,'').replace(/^－$/,'');
       if(!span.textContent&&!span.closest('button'))span.remove();
     }
     r.classList.add('quest-line');
   }
   for(const r of root.querySelectorAll('.subhead,.row:not(.options)')){
     if(!r.querySelector('button,.illustration')&&/^[\s─-╿－]+$/.test(r.textContent))r.remove();
   }
 }
 const navRe=/(返回|戻る|取消|关闭|离开|退出|确定|确认|決定|决定|完成|提交|下一页|上一页|前页|后页|下页|上页|首页|末页|前へ|次へ|翻页|\b(?:back|return|cancel|close|done|ok|confirm|next|prev|previous)\b|[△▽◁▷◀▶◄►←→‹›«»])/i;
 const rowsData=optRows.map(row=>{
  const btns=[...row.querySelectorAll('button.option[data-input]')].filter(b=>norm(b.textContent));
  if(!btns.length)return null;
  const single=btns.length===1;
  const items=btns.map(btn=>{
   const extras=[];
   if(!single){
    for(let s=btn.nextElementSibling;s&&s.tagName!=='BUTTON'&&!s.querySelector?.('button.option[data-input]');s=s.nextElementSibling)extras.push(s);
   }
   const label=norm(btn.textContent),nav=navRe.test(label);
   const text=norm(single?row.textContent:label+' '+extras.map(x=>x.textContent).join(' ')).toLowerCase();
   return{btn,extras,nav,text};
  });
  return{row,single,items,hasNav:items.some(i=>i.nav)};
 }).filter(Boolean);
 const filterItems=rowsData.flatMap(r=>r.items).filter(i=>!i.nav);
 const total=filterItems.length;if(!total)return;
 const bar=make('div','ui-index'),searchRow=make('div','ui-index-search'),actRow=make('div','ui-index-actions');
 const input=make('input','ui-index-input'),clearBtn=make('button','ui-index-btn','清空');
 const count=make('span','ui-index-count'),jumpBtn=make('button','ui-index-btn','直达操作');
 input.type='search';input.autocomplete='off';input.placeholder='筛选本页选项';input.setAttribute('aria-label','快速搜索列表');
 clearBtn.type='button';clearBtn.setAttribute('aria-label','清空搜索并重置');
 jumpBtn.type='button';jumpBtn.setAttribute('aria-label','跳到底部操作按钮');
 count.setAttribute('aria-live','polite');
 searchRow.append(input,clearBtn);actRow.append(count,jumpBtn);bar.append(searchRow,actRow);
 const foot=make('div','ui-index-foot'),topBtn=make('button','ui-index-btn','回到顶部');
 topBtn.type='button';topBtn.setAttribute('aria-label','回到列表顶部');foot.append(topBtn);
 root.insertBefore(bar,optRows[0]);root.append(foot);
 const setVis=(el,show)=>{el.hidden=!show;el.classList.toggle('ui-index-hide',!show);};
 const jumpTarget=[...rowsData].reverse().find(r=>r.hasNav)?.row||rowsData[rowsData.length-1]?.row||foot;
 const apply=()=>{
  const terms=norm(input.value).toLowerCase().split(' ').filter(Boolean);
  let shown=0;
  for(const rd of rowsData){
   let rowShown=0;
   for(const it of rd.items){
    const hit=!terms.length||it.nav||terms.every(t=>it.text.includes(t));
    if(!it.nav&&hit)shown++;
    if(hit)rowShown++;
    if(!rd.single){setVis(it.btn,hit);for(const ex of it.extras)setVis(ex,hit);}
    else setVis(it.btn,true);
   }
   setVis(rd.row,!terms.length||rowShown>0);
  }
  const n=filterItems.length?shown:allBtns.length;
  count.textContent=terms.length?(n?`匹配 ${n}/${total}`:`无匹配 0/${total}`):`共 ${total} 项`;
 };
 clearBtn.onclick=()=>{input.value='';apply();input.focus?.();};
 jumpBtn.onclick=()=>(jumpTarget?.hidden?foot:jumpTarget)?.scrollIntoView?.({behavior:'smooth',block:'end'});
 topBtn.onclick=()=>bar.scrollIntoView?.({behavior:'smooth',block:'start'});
 input.addEventListener('input',apply);input.addEventListener('search',apply);
 apply();
}

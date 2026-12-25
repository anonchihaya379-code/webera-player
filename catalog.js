import {plain,label,joined,live,tokens,action} from './touch.js';

// A text-mode catalog mixes an inspector, a numbered list and a collection on
// each physical line. Use cell syntax to keep wrapped collection items intact.
let nextTab='list';
const positions={list:0,pool:0,info:0};
function remember(el){
 const screen=el.closest('#screen');
 if(screen)positions[nextTab]=screen.scrollTop;
}
function unpack(lines){
 const start=lines.findIndex(l=>l.parts.some(live));
 if(start<0||!lines[start+1])return;
 const header=lines.slice(start,start+2).map(joined).join(' ');
 if(!/■.*\(\s*\d+\s*\/\s*\d+\s*\).*■/.test(header)||!header.includes('收藏'))return;
 const end=lines.findIndex((l,i)=>i>start&&/￣{8}/.test(joined(l)));
 if(end<start+4||!lines[end+1]||lines.slice(end+2).some(l=>l.parts.some(live)))return;
 const headerKeys=lines.slice(start,start+2).flatMap(tokens).filter(live);
 const done=tokens(lines[end+1]).filter(live);
 if(!done.length||headerKeys.length<3)return;
 const data={done,headerKeys,header,art:[],notes:[],list:[],pool:[],tools:[],secret:[],turns:[[],[]]};
 const leftEdge=lines[start+2].parts.find(p=>p.text?.includes('|'))?.x;
 const width=Math.max(...lines[start].parts.map(p=>p.x+p.w));
 const divide=width*.63;
 const body=lines.slice(start+2,end);
 const bodyRows=body.map(tokens);
 for(let k=0;k<bodyRows.length;k++){
   const items=bodyRows[k];
   const info=[];
   for(let i=0;i<items.length;i++){
     const p=items[i],t=plain(p.text);
     if(p.children){data.art.push(p);continue}
     if(!live(p)){
       if(p.x<=leftEdge&&t&&!/^[|＿￣│　\s―─━—]+$/.test(t)){
         const note=t.split('|')[0].trim();
         if(note&&!/^[【】\s/]+$/.test(note))info.push(note);
       }
       continue;
     }
     if(/^[△▽]$/.test(t)){
       data.turns[p.x>divide?1:0].push(p);continue;
     }
     if(/^\|\s*\|$/.test(t)){data.secret.push(p);continue}
     const num=t.match(/^\[\s*(\d+)\s*\]\s*(.*)$/);
     if(num){data.list.push({p,n:num[1],name:num[2]});continue}
     const next=items[i+1];
     const count=!next||live(next)?null:next.text.match(/\[\s*[x×ｘ]\s*(\d+)\s*\]/i);
     if(count||p.x>divide*.68||i===0&&p.hint&&!items.some(v=>/^\[\s*\d+\s*\]/.test(plain(v.text)))){
       data.pool.push({p,n:count?.[1],name:t});continue;
     }
     data.tools.push(p);
   }
   if(info.length)data.notes.push(info.join(' '));
 }
 return data;
}
function switcher(ctx,root,tab,panels){
 const nav=ctx.make('div','catalog-tabs');
 function select(key){
   nextTab=key;
   for(const [id,,panel] of panels)panel.hidden=id!==key;
   for(const button of nav.children)button.setAttribute('aria-pressed',String(button.dataset.view===key));
 }
 for(const [id,title] of panels){
   const button=ctx.make('button','',title);
   button.type='button';button.dataset.view=id;
   button.onclick=()=>{
     remember(root);select(id);
     const screen=root.closest('#screen');
     if(screen)screen.scrollTop=positions[id]||0;
   };
   nav.append(button);
 }
 root.append(nav);
 for(const [,,panel] of panels)root.append(panel);
 select(tab);
}
export function catalog(parent,lines,ctx){
 const data=unpack(lines);
 if(!data)return false;
 const {make,row}=ctx;
 const {header,headerKeys,art,notes,tools,done,list,pool,turns,secret}=data;
 const root=make('div','catalog phone-page');
 const main=make('div','catalog-pane'),collection=make('div','catalog-pane'),info=make('div','catalog-pane');
 const name=headerKeys[0];
 const title=make('div','catalog-title');
 title.append(action(ctx,name,plain(name.text).replace(/【|】|\[✎\]/g,'').trim()+' ✎'));
 const counts=Array.from(header.matchAll(/\(\s*(\d+)\s*\/\s*(\d+)\s*\)/g),m=>m[1]+'/'+m[2]);
 const swap=headerKeys.find(k=>/^\[\s*(?:主卡组|额外)/.test(plain(k.text)));
 const secondary=swap&&/主卡组/.test(swap.text);
 const deckName=secondary?'额外':'主卡组';
 if(swap)title.append(action(ctx,swap,'切换至'+plain(swap.text).replace(/[[\]]/g,''),'',()=>nextTab='list'));
 root.append(title);
 const commands=make('div','catalog-actions');
 for(const p of done)commands.append(action(ctx,p,label(p.text),'',()=>{
   nextTab='list';positions.list=positions.pool=positions.info=0;
 }));
 root.append(commands);
 const filters=make('div','catalog-filters');
 let last='';
 for(const p of headerKeys.slice(1)){
   if(p===swap)continue;
   let t=label(p.text).replace(/^\[|\]$/g,'').trim();
   t=({'NEW CARD':'新卡','★FAVORITE':'★ 收藏夹','UR GROUP':'UR 分组','ソート':'排序'})[t]||t;
   t=t.replace(/^-+|-+$/g,'');
   if(!t)t='输入关键词';
   if(/^x$/i.test(t))t=/筛选/.test(last)?'清空筛选':'清空搜索';
   last=t;
   filters.append(action(ctx,p,t,'',()=>nextTab='pool'));
 }
 collection.append(filters);
 function cards(panel,entries,pager,kind){
   if(pager.length){
     const nav=make('div','catalog-arrows');
     pager.forEach((p,i)=>nav.append(action(ctx,p,pager.length===4?['≪','‹','›','≫'][i]:p.text,'',()=>nextTab=kind)));
     panel.append(nav);
   }
   const grid=make('div','catalog-grid');
   for(const {p,n,name} of entries){
     const button=action(ctx,p,'','catalog-item',()=>{
       remember(root);positions.info=0;nextTab='info';
     });
     if(kind==='list')button.append(make('small','',n));
     button.append(make('span','',name||'空位'));
     if(n&&kind==='pool')button.append(make('small','','×'+n));
     grid.append(button);
   }
   panel.append(grid);
 }
 cards(main,list,turns[0],'list');cards(collection,pool,turns[1],'pool');
 const inspector=make('div','catalog-info');
 if(art.length&&tools.length>3)row({parts:art},inspector);
 const choices=make('div','catalog-tools');
 for(const p of tools){
   const name=label(p.text)||plain(p.text);
   const cls=name.startsWith('《')?'card-title':/添加卡片|取出卡片/.test(name)?'move-card':'';
   choices.append(action(ctx,p,/^\d+$/.test(name)?'ID '+name:name.replace(/^CHARA:/,'角色 '),cls,()=>nextTab='info'));
 }
 if(tools.length<3)inspector.append(make('p','','点选卡组或收藏中的卡片查看详情。'));
 inspector.append(choices);
 for(const note of notes){
   if(/^(?:ID[:：]?|[【】/|\s]+|[-―—━]+)$/.test(note))continue;
   inspector.append(make('div','catalog-note',note));
 }
 info.append(inspector);
 if(secret.length){
   const other=make('details','catalog-other');
   other.append(make('summary','','其他操作'));
   for(const p of secret)other.append(action(ctx,p));
   info.append(other);
 }
 switcher(ctx,root,nextTab,[['list',deckName+' '+(counts[secondary?1:0]||''),main],['pool','收藏',collection],['info','卡片信息',info]]);
 parent.append(root);
 return true;
}

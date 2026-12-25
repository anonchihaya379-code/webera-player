import {plain,joined,live,tokens,action,appendRows} from './touch.js';

const strip=s=>plain(s.replace(/[┃┏┓┗┛━─—]{1,}/g,' ').replace(/【\s*】/g,''));
const bracket=s=>s.replace(/【\s*([^】]*?)\s*】/g,' $1 ').trim();
function gauges(ctx,lines){
 const {make}=ctx;
 const box=make('div','gauges');
 const matches=lines.map(joined).join('').matchAll(/【\s*([^】]+?)\s*】[^\d【(]*\(\s*(\d+)\s*\/\s*(\d+)\s*\)/g);
 for(const [,name,value,max] of matches){
   const cell=make('div','gauge');
   cell.append(make('b','',plain(name)),make('span','',value+'/'+max));
   const rail=make('div','gauge-track'),bar=make('div');
   bar.style.width=Math.min(100,Number(value)*100/Math.max(1,Number(max)))+'%';
   rail.append(bar);cell.append(rail);box.append(cell);
 }
 return box;
}
function fold(ctx,title,lines){
 const el=ctx.make('details','phone-fold');
 el.append(ctx.make('summary','',title));
 for(const line of lines){
   if(line.parts.some(live)){ctx.row(line,el);continue}
   const t=strip(joined(line));
   if(!t||/^[□\s]+$/.test(t))continue;
   el.append(ctx.make('div','fold-line',t));
 }
 return el;
}
function extraValue(lines){
 const text=lines.map(joined).join('');
 return Array.from(text.matchAll(/【\s*([^】]+?)\s*】\s*[（(]\s*([^()/）]+)\s*[)）]/g),m=>plain(m[1])+' '+plain(m[2])).join('　');
}
function home(parent,lines,ctx){
 const stats=lines.findIndex(l=>joined(l).includes('▅'));
 const start=lines.findIndex(l=>l.parts.some(live));
 if(stats<0||start<stats||!lines.slice(stats,start).some(l=>/【主菜单】/.test(joined(l))))return false;
 const barEnd=lines.findIndex((l,i)=>i>stats&&/^[─━—―-]{6,}/.test(joined(l)));
 const title=lines.findIndex(l=>/【主菜单】/.test(joined(l)));
 if(barEnd<=stats||title<barEnd)return false;
 const block=lines.slice(stats,barEnd);
 const bars=gauges(ctx,block);
 if(!bars.childElementCount)return false;
 const page=ctx.make('div','phone-page dashboard');
 const top=ctx.make('div','status-top');
 const date=lines.slice(0,stats).map(l=>plain(joined(l))).filter(t=>t&&!/^[—─━―-]+$/.test(t)).pop();
 top.append(ctx.make('strong','',date||'状态'),ctx.make('span','',extraValue(block)));
 page.append(top,bars);
 const notes=lines.slice(barEnd,title).filter(l=>strip(joined(l)));
 if(notes.length)page.append(fold(ctx,'物品与其他信息',notes));
 appendRows(page,lines.slice(title),ctx);
 parent.append(page);return true;
}
function room(parent,lines,ctx,first){
 const {make,tasks}=ctx;
 const top=lines[first];
 const box=lines.findIndex((l,i)=>i>first&&/┏━+┓/.test(joined(l)));
 const end=lines.findIndex((l,i)=>i>box&&/┗━+┛/.test(joined(l)));
 if(box<0||end<0||!/\[MASTER\]/i.test(joined(top)))return false;
 const avatar=lines[box+1].parts.find(p=>p.sprite&&live(p));
 const person=lines[box+1].parts.find(p=>live(p)&&!p.sprite);
 const details=lines.slice(box+2,end);
 const bars=gauges(ctx,details);
 if(!avatar||!person||!bars.childElementCount||lines.slice(first+1,box).some(l=>l.parts.some(live)))return false;
 const page=make('div','phone-page dashboard room');
 const hero=make('div','room-profile');
 const thumb=action(ctx,avatar,'','avatar');
 const image=make('span','illustration');
 thumb.append(image);thumb.setAttribute('aria-label',plain(person.text)+' 角色信息');
 tasks.push({part:avatar,node:image,onMissing:()=>thumb.append(make('span','',bracket(person.text).slice(0,1)))});
 const body=make('div','room-summary');
 const name=action(ctx,person,bracket(person.text),'profile-name');
 const banner=make('div','room-heading');
 banner.append(name,make('span','',extraValue(details)));
 const raw=strip(top.parts.filter(p=>!live(p)).map(p=>p.text).join(''));
 const main=raw.match(/【([^】]*\d[^】]*)】\s*([^【\[\s]*)/);
 const meta=main?plain(main[2]+' · '+main[1]).replace(/(\d+)点\s*(\d+)分/,(_,h,m)=>h+':'+m.padStart(2,'0'))
   .replace(/第 (\d+)/,'第$1').replace(/天气[(（](.+?)[)）]/,'$1').replace(/\[(.+?)\]/g,' · $1'):raw;
 const summary=make('div','room-meta');
 for(const piece of meta.replace(/ · /g,' ').split(' '))summary.append(make('span','',piece));
 body.append(banner,summary);
 hero.append(thumb,body);page.append(hero,bars);
 const all=fold(ctx,'房间与角色详情',[]);
 const bg=lines.slice(0,first).filter(l=>l.parts.some(p=>p.sprite)).slice(-2);
 if(bg.length){
   const scenery=make('div','room-photo');
   const scene=bg[0].parts.find(p=>p.sprite);
   const node=make('span','illustration');
   scenery.append(node);all.append(scenery);tasks.push({node,part:scene,onMissing:()=>scenery.hidden=true});
 }
 all.append(make('div','fold-line',raw));
 const opts=make('div','profile-opts');
 for(const p of top.parts.filter(live))opts.append(action(ctx,p));
 all.append(opts);
 for(const line of details){
   if(line.parts.some(live)){ctx.row(line,all);continue}
   const t=strip(joined(line));
   if(t&&!t.includes('▅')&&!/^[\d/ ()]+$/.test(t))all.append(make('div','fold-line',t));
 }
 page.append(all);
 let list;
 for(let i=end+1;i<lines.length;i++){
   const line=lines[i];
   const consumed=targetStatus(lines,i,page,ctx);
   if(consumed){i+=consumed-1;list=null;continue}
   const keys=tokens(line).filter(live);
   const switcher=keys.length===1&&/^[▼＞▽>].*\[.*\]/.test(plain(keys[0].text));
   if(switcher){
     list=null;
     const p=keys[0],t=plain(p.text);
     const title=t.replace(/^.*\[([^\]]+)\]$/,'$1');
     const desc=({EX_COM:'更多行动',OPTION:'其他选项'})[title]||title;
     const header=make('div','action-section');
     header.append(action(ctx,p,t[0]+' '+desc));
     page.append(header);continue;
   }
   if(keys.some(p=>p.input==='2003'&&p.text.includes('[TARGET]'))){
     const settings=make('details','phone-fold target-settings');
     settings.append(make('summary','','角色显示设置'));
     const choices=make('div','room-actions');
     for(const p of keys)choices.append(action(ctx,p,plain(p.text).replace(/^(▼|▽).*TARGET\]/,(_,v)=>v==='▼'?'收起角色':'展开角色').replace(/[【】]/g,'')));
     settings.append(choices);page.append(settings);list=null;continue;
   }
   if(line.parts.some(p=>p.children?.some(l=>l.parts.some(live)))){
     const hero=make('div','target-hero');
     ctx.row(line,hero);page.append(hero);list=null;continue;
   }
   if(keys.some(p=>p.input==='803')&&joined(line).includes('好感度')){
     let hero=page.lastElementChild;
     if(!hero?.matches('.target-hero')){hero=make('div','target-hero');page.append(hero)}
     const body=make('div','target-info');
     const rank=joined(line).match(/好感度[:：][^)]*/)?.[0];
     for(const p of keys){
       const name=plain(p.text).replace(/[【】\[\]]/g,'');
       body.append(action(ctx,p,p.input==='2001'?name+' 详情':name));
     }
     if(rank)body.prepend(make('div','meter-note',plain(rank)));
     hero.append(body);list=null;continue;
   }
   if(!keys.length&&/^[\s—━─└┘┴]+$/.test(joined(line))&&/[└┘┴]/.test(joined(line)))continue;
   if(!keys.length||keys.some(p=>p.sprite||!plain(p.text))){
     if(strip(joined(line))||keys.length){ctx.row(line,page);list=null}
     continue;
   }
   if(!list){list=make('div','room-actions');page.append(list)}
   for(const p of keys){
     const t=plain(p.text);
     const label=t.replace(/\[\s*\d+\s*\]$/,'').replace(/^\[\s*\d+\s*\]\s*[-－]?\s*/,'').trim();
     const button=action(ctx,p,label||t);
     if(/上次/.test(t))button.classList.add('repeat-action');
     else if(/^(决斗|移动|结束一天)$/.test(label))button.classList.add('room-key');
     list.append(button);
   }
 }
 parent.append(page);return true;
}
export function dashboard(parent,lines,ctx){
 const first=lines.findIndex(l=>l.parts.some(live));
 if(first<0)return false;
 if(/\[MASTER\]/i.test(joined(lines[first])))return room(parent,lines,ctx,first);
 return home(parent,lines,ctx);
}

// Profile boxes use the same framed portrait as a room. Retain all their
// controls, but let the player choose which long stat lists to open.
export function profile(parent,lines,ctx){
 const input=lines.findIndex(l=>l.parts.some(live));
 if(input<0)return false;
 const framed=l=>l&&/┏━+┓.*ID\s*[:：]/i.test(joined(l));
 const first=framed(lines[input])?input+1:input;
 if(!framed(lines[first-1])||!lines[first])return false;
 const cover=lines[first-1].parts.filter(live);
 if(cover.some(p=>!p.sprite))return false;
 const avatar=lines[first].parts.find(p=>p.sprite&&live(p));
 const end=lines.findIndex((l,i)=>i>first&&/┗━+┛/.test(joined(l)));
 if(!avatar||end<=first||lines[first].parts.filter(live).length!==1)return false;
 const box=lines.slice(first+1,end);
 if(box.some(l=>l.parts.some(live)))return false;
 const bars=gauges(ctx,box);
 if(!bars.childElementCount)return false;
 const {make}=ctx;
 const page=make('div','phone-page profile');
 const hero=make('div','room-profile'),body=make('div','room-summary');
 const name=bracket(strip(joined(lines[first])));
 const thumb=action(ctx,avatar,'','avatar'),pic=make('span','illustration');
 thumb.setAttribute('aria-label',name);
 thumb.append(pic);
 ctx.tasks.push({node:pic,part:avatar,onMissing:()=>thumb.append(make('span','',name.slice(0,1)))});
 body.append(make('strong','',name),make('div','room-meta',bracket(strip(joined(lines[first-1])))));
 const brief=box.map(l=>strip(joined(l))).filter(s=>s&&!s.includes('▅')&&!/^[\s\d()/]+$/.test(s));
 if(brief.length)body.append(make('div','room-meta',brief.map(s=>s.replace(/^•/,'')).join(' · ')));
 hero.append(thumb,body);page.append(hero,bars);
 page.dataset.profile=plain(joined(lines[first-1]));
 if(cover.length){
   const poster=fold(ctx,'角色立绘',[]);
   ctx.row({parts:cover},poster);page.append(poster);
 }
 const lower=lines[end];
 const opts=make('div','profile-opts');
 for(const p of tokens(lower)){
   if(live(p))opts.append(action(ctx,p,plain(p.text).replace(/^[•\[]+|\]$/g,'')));
   else if(strip(p.text))opts.append(make('span','',strip(p.text)));
 }
 if(opts.childElementCount)page.append(opts);
 let section;
 for(const line of lines.slice(end+1)){
   const t=strip(joined(line));
   const match=t.match(/^□\s*(.+?)\s*□$/);
   if(match&&!line.parts.some(live)){
     section=fold(ctx,match[1],[]);page.append(section);continue;
   }
   if(line.parts.some(live)||/^─{4,}/.test(joined(line))&&t)section=null;
   if(section){
     if(t)section.append(make('div','fold-line',t));
   }else ctx.row(line,page);
 }
 for(const details of page.querySelectorAll('details'))if(details.childElementCount<2)details.remove();
 parent.append(page);return true;
}

// A waiting screen may have no active controls. Join only complete, passive
// meter groups, including counters split by the script's desktop line width.
// The side panel prints level names across line breaks and places five
// progress bars on the line before their labels. Never consume active rows.
function targetStatus(lines,start,parent,ctx){
 if(!/【\s*(?:情调|体力)\s*】/.test(joined(lines[start])))return 0;
 const block=[];
 for(const l of lines.slice(start,start+20)){
   if(l.parts.some(p=>live(p)||p.sprite||p.children||p.face||p.box||p.hint)||
      !/[▅▄│]|Lv\s*\d/i.test(joined(l)))break;
   block.push(l);
 }
 const raw=block.map(joined).join('');
 if(!raw.includes('▄')||!raw.includes('Lv'))return 0;
 const bars=gauges(ctx,block);
 if(bars.childElementCount!==4)return 0;
 const {make}=ctx;
 const details=make('details','phone-fold level-summary');
 details.append(make('summary','','角色状态详情'));
 const grid=make('div','level-grid');
 const spans=[];
 let offset=0;
 for(const p of block.flatMap(l=>l.parts)){
   const str=p.text||'';
   for(const m of str.matchAll(/▄+/g))spans.push([offset+m.index,m[0].length,p.color]);
   offset+=str.length;
 }
 const spare=[...raw.matchAll(/\|(▄+)\|/g)];
 let j=0;
 const notes=raw.replace(/【[^】]+】[▅\s]+\(\s*\d+\s*\/\s*\d+\s*\)/g,'');
 const levels=[...raw.matchAll(/([^\s│|【】()▅▄]+?)Lv\s*(\d+)\s*(▄*)/gi)];
 for(const full of levels){
   const [,name,value,track]=full;
   const item=make('div','level-item',name+' Lv '+value);
   const prior=track?null:spare[j++];
   const pos=track?full.index+full[0].length-track.length:(prior?.index??-1)+1;
   const size=track.length||prior?.[1].length||0;
   const rail=make('div','level-track');
   for(const [i,len,color] of spans)if(i>=pos&&i<pos+size){
     const seg=make('i');seg.style.flex=String(len);seg.style.backgroundColor=color;rail.append(seg);
   }
   item.append(rail);grid.append(item);
 }
 const note=plain(notes.replace(/([^\s│|【】()▅▄]+?)Lv\s*\d+/gi,'').replace(/[▅▄│|]/g,' '));
 if(note)details.append(make('div','meter-note',note));
 details.append(grid);parent.append(bars,details);
 return block.length;
}
export function compactStatus(lines,start,parent,ctx){
 const count=targetStatus(lines,start,parent,ctx);
 if(count)return count;
 const passive=l=>l&&!l.parts.some(p=>live(p)||p.sprite||p.face||p.children||p.box||p.hint);
 const first=lines[start];
 if(!passive(first)||!/^\s*[┃│\s]*【[^】]+】\s*▅/.test(joined(first)))return 0;
 const block=[];
 let text='';
 for(let i=start;i<lines.length&&passive(lines[i]);i++){
   const t=joined(lines[i]);
   if(!/^\s*(?:[┃│\s]*【[^】]+】\s*▅|[▅\d/(])/.test(t))break;
   if(i>start&&text.trim().endsWith(')')&&!t.includes('▅'))break;
   block.push(lines[i]);text+=t;
 }
 const rest=text.replace(/【[^】]+】[▅\s]+\(\s*\d+\s*\/\s*\d+\s*\)/g,'')
   .replace(/【[^】]+】\s*\(\s*[^()/]+\)/g,'');
 if(/[^┃│\s]/.test(rest))return 0;
 const bars=gauges(ctx,block);
 if(!bars.childElementCount)return 0;
 const extra=extraValue(block);
 if(extra)parent.append(ctx.make('div','meter-note',extra));
 parent.append(bars);
 return block.length;
}

export function rosterRow(line,parent,ctx){
 if(!joined(line).includes('┃')||line.parts.some(p=>p.sprite||p.face||p.children||p.box))return false;
 const parts=tokens(line);
 if(parts.some(p=>!live(p)&&/[^┃－\s]/.test(p.text)))return false;
 const entries=parts.filter(live);
 const arrow=entries.length===3&&/^[△▽]$/.test(plain(entries[2].text))?entries.pop():null;
 if(!entries.length||entries.length>2)return false;
 const labels=entries.map(p=>plain(p.text).match(/^\[\s*(\d+)\s*\]\s*(.+?)\s*(❤.*)$/));
 if(!labels.every(Boolean))return false;
 const list=ctx.make('div','roster-row');
 entries.forEach((p,i)=>{
   const [,id,name,detail]=labels[i];
   const button=action(ctx,p,'');
   button.append(ctx.make('strong','',name),ctx.make('small','',id+' · '+detail.replace(/\s*:\s*/, ' ')));
   list.append(button);
 });
 if(arrow){
   list.classList.add('with-arrow');
   list.append(action(ctx,arrow));
 }
 parent.append(list);
 return true;
}

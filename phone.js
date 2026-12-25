import {dashboard,profile} from './dashboard.js';
import {catalog} from './catalog.js';
import {live,plain,label,joined,tokens,action,heading,appendRows} from './touch.js';

function savePage(parent,lines,ctx){
 const i=lines.findIndex(l=>/^(?:保存|加载|读取|读档|存档|セーブ|ロード)(?:画面|页面|界面)$/.test(plain(joined(l))));
 if(i<0||lines.slice(0,i).some(l=>l.parts.some(live)))return false;
 const pages=lines.slice(i+1);
 const keys=pages.flatMap(tokens).filter(live);
 const slots=[],other=[];
 for(const p of keys){
    const m=plain(p.text).match(/^\[\s*(\d+)\s*\]\s*(.*)$/);
    if(m&&!/^[-－]\s/.test(m[2]))slots.push([p,m[1],m[2]]);
    else other.push(p);
 }
 if(slots.length<2)return false;
 const {make}=ctx;
 const page=make('div','phone-page slot-page'),filled=make('div','save-filled'),empty=make('div','save-empty');
 const toolbar=make('div','save-actions');
 page.append(heading(ctx,plain(joined(lines[i]))),toolbar);
 for(const p of other)toolbar.append(action(ctx,p,label(p.text)));
 for(const [p,n,status] of slots){
   const blank=/^[-ー－]{2,}$/.test(status);
   const button=action(ctx,p,'');
   button.append(make('strong','',n),make('span','',status));
   if(blank)button.setAttribute('aria-label','空存档位 '+n);
   (blank?empty:filled).append(button);
 }
 if(filled.childElementCount)page.append(heading(ctx,'已有存档'),filled);
 if(empty.childElementCount)page.append(heading(ctx,'空存档位'),empty);
 for(const line of pages){
   if(!line.parts.some(live)&&plain(joined(line)).replace(/[─—━―-]/g,''))ctx.row(line,page);
 }
 parent.append(page);return true;
}
function pagedList(parent,lines,ctx){
 const marker=lines.findIndex(l=>/PAGES\s*[(（]\s*\d+\s*\/\s*\d+/i.test(joined(l)));
 const first=lines.findIndex(l=>l.parts.some(live));
 if(marker<1||first<0||first>=marker||!/■\s*【/.test(joined(lines[first])))return false;
 const {make}=ctx;
 const main=lines.slice(first+1,marker);
 const entries=main.flatMap(tokens).filter(live);
 if(!entries.length||!entries.every(p=>/^\s*(?:\[★\])?\s*\[\s*\d+\s*\]\s*[-－]/.test(p.text)))return false;
 const page=make('div','phone-page paged-list');
 const toolbar=make('div','save-actions');
 const title=lines[first].parts.filter(p=>!live(p)).map(p=>p.text).join('').replace(/[■【】]/g,'').trim();
 const pages=joined(lines[marker]).match(/(\d+)\s*\/\s*(\d+)/);
 page.append(heading(ctx,title+' · '+pages[1]+' / '+pages[2]),toolbar);
 for(const p of [lines[first],...lines.slice(marker)].flatMap(tokens).filter(live)){
   toolbar.append(action(ctx,p,label(p.text).replace(/^\[\s*|\s*\]$/g,'')));
 }
 const list=make('div','page-entries');
 for(const p of entries){
   const match=plain(p.text).match(/^(\[★\])?\s*\[\s*(\d+)\s*\]\s*[-－]\s*(.*)$/);
   const item=action(ctx,p,'');
   const pieces=match[3].split(/\s*\[/);
   item.append(make('b','',(match[1]?'★ ':'')+match[2]+'　'+pieces.shift()));
   if(pieces.length)item.append(make('small','',pieces.map(s=>s.replace(/\s*\]/g,'').trim()).join(' · ')));
   list.append(item);
 }
 const selection=main.find(l=>!l.parts.some(live)&&/【.*】/.test(joined(l)));
 if(selection&&list.lastElementChild){
   page.append(heading(ctx,plain(joined(selection))),list.lastElementChild,heading(ctx,'列表'));
 }
 page.append(list);parent.append(page);return true;
}
function mapPage(parent,lines,ctx){
 const start=lines.findIndex(l=>/^┌[─┬┰┯┳]{5,}[┐┬┰]$/.test(plain(joined(l))));
 const end=lines.findIndex((l,i)=>i>start&&/^└[─┴┸┷┻]{5,}[┘┴┸]$/.test(plain(joined(l))));
 if(start<0||end-start<4||lines.slice(0,start).some(l=>l.parts.some(live)))return false;
 const cells=lines.slice(start,end+1);
 const city=lines.slice(end+1).some(l=>joined(l).includes('切换地图'));
 if(!city&&!cells.some(l=>l.parts.some(p=>p.face))||!cells.some(l=>l.parts.some(live)))return false;
 const {make,fonts}=ctx;
 const width=Math.max(...cells.flatMap(l=>l.parts).map(p=>p.x+p.w));
 if(!width||width>950)return false;
 const page=make('div','phone-page map-page'),map=make('div','location-map');
 for(const line of cells){
   const r=make('div','map-line');
   for(const p of line.parts){
     const cell=live(p)?action(ctx,p,plain(p.text)):make('span','',p.text);
     cell.style.left=p.x*100/width+'%';cell.style.width=p.w*100/width+'%';
     if(p.face&&fonts.has(p.face)){
       cell.style.fontFamily=fonts.get(p.face).family+',monospace';
       cell.dataset.face='local';
     }
     if(!live(p)&&p.color)cell.style.color=p.color;
     r.append(cell);
   }
   map.append(r);
 }
 map.style.setProperty('--map-unit',2000/width+'cqw');
 if(city){
   const title=make('details','phone-fold city-plan');
   title.append(make('summary','',plain(joined(lines[start-1]||{parts:[]}))+' · 查看地图'),map);
   page.className='phone-page city-page';
   page.append(title);
 }else page.append(map,mapPicker(ctx,map));
 appendRows(page,lines.slice(end+1),ctx);
 parent.append(page);return true;
}
export function phonePage(parent,lines,ctx){
 if(!lines.some(l=>l.parts.some(live)))return false;
 return contactMenu(parent,lines,ctx)||dashboard(parent,lines,ctx)||profile(parent,lines,ctx)||savePage(parent,lines,ctx)||catalog(parent,lines,ctx)||
   choicePage(parent,lines,ctx)||pagedList(parent,lines,ctx)||mapPage(parent,lines,ctx);
}

// Only recognized text screens use this layout. Leave custom graphics intact.
function choicePage(parent,lines,ctx){
 const first=lines.findIndex(l=>l.parts.some(live));
 if(first<1)return false;
 const pre=lines.slice(0,first).map(l=>plain(joined(l)));
 const title=pre.findLastIndex(s=>/^(?:OPTION[:：]|■\s*(?:作品筛选|主卡组|【(?:对方)?卡组选择】))/i.test(s));
 if(title<0||first-title>4)return false;
 const rows=lines.slice(title+1);
 if(rows.some(l=>l.parts.some(p=>p.face||p.children||p.sprite||p.box)))return false;
 const settings=/^OPTION/i.test(pre[title]),deck=pre[title].includes('卡组选择');
 if(settings&&!rows.some(l=>/确定设置|使用推荐设置/.test(joined(l))))return false;
 const labels=rows.map(l=>plain(joined(l)));
 const marker=labels.findIndex(s=>/^PAGES\s*[（(]/i.test(s));
 const last=rows.findLastIndex(l=>l.parts.some(live));
 if(last<1||(deck&&marker<1)||(!deck&&rows[last].parts.filter(live).length<2))return false;
 const {make}=ctx;
 const page=make('div','phone-page choice-page');
 const clean=s=>plain(s.replace(/[─―—━]{2,}/g,'').replace(/^■\s*/,''));
 page.append(heading(ctx,clean(pre[title])));
 if(pre.slice(0,title).some(t=>clean(t))){
   const context=make('details','phone-fold choice-context');
   context.append(make('summary','','前文与提示'));
   appendRows(context,lines.slice(0,title),ctx);
   page.append(context);
 }
 const tools=make('div','choice-tools'),body=make('div','choice-body');
 const search=make('input','choice-search');
 search.type='search';search.placeholder='筛选本页选项';search.setAttribute('aria-label',search.placeholder);
 tools.append(search);
 let list,section;
 const targets=[];
 for(let i=0;i<rows.length;i++){
   const line=rows[i],text=clean(labels[i]);
   if(!text&&!line.parts.some(live)){
     if(settings){section=null;list=null}
     continue;
   }
   if(i===last){
     ctx.row(line,tools);continue;
   }
   if(!deck&&text.endsWith('？')&&!line.parts.some(live)){ctx.row(line,tools);continue}
   if(deck&&i<marker&&line.parts.some(p=>live(p)&&String(p.input)==='9985')){
     const field=make('div','choice-keyword');
     for(const p of tokens(line)){
       if(!live(p)){if(plain(p.text))field.append(make('span','',plain(p.text)));continue}
       const term=plain(p.text).replace(/[【】]/g,'').trim();
       field.append(action(ctx,p,term||'输入关键词'));
     }
     body.append(field);continue;
   }
   if(deck&&i>=marker){
     if(i===marker)page.firstChild.append(' · '+text.replace(/^PAGES/i,''));
     else if(i===marker+1&&line.parts.some(live))ctx.row(line,tools);
     else ctx.row(line,body);
     continue;
   }
   if(settings&&/^【.+】$/.test(text)&&!line.parts.some(live)){
     section=make('details','phone-fold');
     section.append(make('summary','',text.slice(1,-1)));
     section.open=!body.querySelector('details');
     body.append(section);list=null;continue;
   }
   const parts=tokens(line);
   if(parts.some(p=>!live(p)&&plain(p.text))||!parts.some(live)){
     list=null;
     if(deck&&/^<\s*\d+\s*>/.test(text)&&!line.parts.some(live)){
       let disabled=body.querySelector('.unavailable');
       if(!disabled){
         disabled=make('details','phone-fold unavailable');
         disabled.append(make('summary','','不可用卡组'));body.append(disabled);
       }
       disabled.append(make('div','fold-line',text));
     }else{
       const dest=section||body;
       ctx.row(line,dest);
       if(line.parts.some(live))targets.push([dest.lastElementChild,text.toLowerCase()]);
     }
     continue;
   }
   if(!list){
     list=make('div',settings?'setting-list':'pick-list');
     (section||body).append(list);
   }
   for(const p of parts.filter(live)){
     const raw=plain(p.text),name=raw.replace(/^\[\s*\d+\s*\]\s*[-－]?\s*/,'');
     const b=action(ctx,p,'');
     const m=settings&&name.match(/^(.+?)\s*(【.+)$/);
     if(m)b.append(make('span','',m[1]),make('small','',m[2]));
     else b.textContent=name||raw||p.input;
     if(p.color&&!/^#(?:c0c0c0|ffffff)/i.test(p.color))b.style.borderLeft='4px solid '+p.color;
     list.append(b);targets.push([b,raw.toLowerCase()]);
   }
 }
 if(!targets.length)return false;
 if(targets.length<6)search.hidden=true;
 const empty=make('div','fold-line','本页没有匹配项');empty.hidden=true;
 page.dataset.choices=page.firstChild.textContent;
 const groups=[...body.querySelectorAll('details:not(.unavailable)')].map(d=>[d,d.open]);
 search.oninput=()=>{
   const q=search.value.trim().toLowerCase();
   if(!search.dataset.filtered&&q)groups.forEach(g=>g[1]=g[0].open);
   search.dataset.filtered=q?'1':'';
   for(const [b,t] of targets)b.hidden=!t.includes(q);
   for(const [d,open] of groups){
     d.hidden=!!q&&!targets.some(([b])=>d.contains(b)&&!b.hidden);
     d.open=q?!d.hidden:open;
   }
   empty.hidden=targets.some(([b])=>!b.hidden);
   const screen=parent.closest('#screen');if(screen)screen.scrollTop=0;
 };
 search.onkeydown=e=>{
   e.stopPropagation();
   if(e.key==='Enter'&&!e.isComposing){e.preventDefault();search.blur()}
 };
 page.append(tools,empty,body);parent.append(page);return true;
}

function mapPicker(ctx, map) {
  const details = ctx.make('details', 'map-pick', '');
  details.setAttribute('aria-label', '地图快捷目的地');
  const summary = ctx.make('summary', 'map-pick-sum', '快捷目的地');
  const list = ctx.make('div', 'map-pick-list', '');
  list.setAttribute('role', 'group');
  list.setAttribute('aria-label', '快捷目的地列表');
  const seen = new Set();
  const buttons = map ? map.querySelectorAll('button[data-input]') : [];

  for (const orig of buttons) {
    const val = (orig.getAttribute('data-input') || '').trim();
    if (!val || seen.has(val)) continue;
    seen.add(val);

    const raw = (orig.textContent || '').trim();
    const tip = (orig.getAttribute('title') || orig.getAttribute('aria-label') || '').trim();
    const hasCode = Boolean(raw && tip && !tip.includes(raw));
    const name = tip || '地点 ' + (/^\d+$/.test(raw) ? raw : val);

    const btn = ctx.make('button', 'map-pick-btn', '');
    btn.type = 'button';
    if (orig.disabled) btn.disabled = true;
    btn.setAttribute('aria-label', '前往 ' + (hasCode ? raw + ' ' + tip : name));
    if (tip) btn.title = tip;

    if (hasCode) {
      btn.appendChild(ctx.make('span', 'map-pick-code', raw));
      btn.appendChild(ctx.make('span', 'map-pick-label', tip));
    } else {
      btn.appendChild(ctx.make('span', 'map-pick-label', name));
    }

    btn.onclick = () => orig.click();
    list.appendChild(btn);
  }

  summary.textContent = seen.size ? '快捷目的地（' + seen.size + '）' : '快捷目的地（无）';
  if (!seen.size) details.hidden = true;
  details.appendChild(summary);
  details.appendChild(list);
  return details;
}

// The two columns can contain independent actions on the same printed line.
function contactMenu(parent,lines,ctx){
 const index=lines.findLastIndex(l=>/┏【[^】]+】[━\s]*┳【[^】]+】[━\s]*┓/.test(joined(l)));
 if(index<0)return false;
 const buttons=lines.slice(index).flatMap(l=>tokens(l).filter(live));
 if(!['0','1','40','9999'].every(id=>buttons.some(p=>p.input===id))||
    buttons.some(p=>!/^(0|1|40|3[1-5]|5\d|9999)$/.test(p.input)||p.sprite||p.children))return false;
 const page=ctx.make('div','phone-page contacts');
 const room=lines.slice(0,index);
 const start=room.findIndex(l=>l.parts.some(live));
 if(start>=0){
   page.append(heading(ctx,'房间内角色'));
   const list=ctx.make('div','contact-list'),byId=new Map();
   for(const l of room.slice(start))if(l.parts.some(p=>live(p)||p.children))ctx.row(l,list);
   for(const button of [...list.querySelectorAll('button[data-input]')]){
     const id=button.dataset.input;
     if(!byId.has(id))byId.set(id,ctx.make('div','contact-person'));
     const person=byId.get(id);
     if(button.querySelector('.illustration'))person.prepend(button);
     else person.append(button);
   }
   list.replaceChildren(...byId.values());page.append(list);
 }
 for(const [title,match] of [['召唤与呼叫',/^[01]$/],['收藏',/^(40|3\d)$/],['最近呼叫',/^5\d$/],['',/^9999$/]]){
   const group=buttons.filter(p=>match.test(p.input));
   if(!group.length)continue;
   if(title)page.append(heading(ctx,title));
   for(const p of group){
     const caption=label(p.text).replace(/^\[▷\s*(.+)\]$/,'$1').replace('批量调用','批量呼叫');
     page.append(action(ctx,p,caption,'contact-entry'));
   }
 }
 parent.append(page);return true;
}

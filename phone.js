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
 const start=lines.findIndex(l=>/^┌─{5,}┐$/.test(plain(joined(l))));
 const end=lines.findIndex((l,i)=>i>start&&/^└─{5,}┘$/.test(plain(joined(l))));
 if(start<0||end-start<4||lines.slice(0,start).some(l=>l.parts.some(live)))return false;
 const cells=lines.slice(start,end+1);
 if(!cells.some(l=>l.parts.some(p=>p.face))||!cells.some(l=>l.parts.some(live)))return false;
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
 page.append(map);appendRows(page,lines.slice(end+1),ctx);
 parent.append(page);return true;
}
export function phonePage(parent,lines,ctx){
 if(!lines.some(l=>l.parts.some(live)))return false;
 return dashboard(parent,lines,ctx)||profile(parent,lines,ctx)||savePage(parent,lines,ctx)||catalog(parent,lines,ctx)||
   pagedList(parent,lines,ctx)||mapPage(parent,lines,ctx);
}

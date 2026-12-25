import {readBoard,turn,tidy,text,live,labels,clean,vacant} from './board-reader.js';

export function renderBoard(parent,lines,visible,{make,send,tasks,fonts,row}){
 const first=lines.length-visible.length;
 // Battle messages can push the hand footer just above the normal log window.
 const attack=visible.findLastIndex(l=>/对\s*／|发起攻击|直接攻击/.test(text(l)));
 const b=readBoard(lines,first)??(attack>=0?readBoard(lines,Math.max(0,first-20)):null);
 if(!b)return false;
 const {start,end,tabs,edges,art,middle,stats,active}=b;
 const panel=make('div','table-panel'+(active?' table-active':''));
 const field=make('div','field'),menu=make('div','field-menu');
 const extra=make('div','field-details');
 extra.hidden=true;
 const used=new Set();
 // A repeated single-layer image in vacant positions is a background. Avoid
 // painting it on top of the fallback label in an occupied cell.
 const blankImages=new Set();
 const background=p=>p?.layers?.length===1&&p.layers[0].kind==='image'?p.layers[0].value:null;
 for(const n of [1,2])edges[n].cells.forEach((cell,i)=>{
   const id=background(art[n-1]?.[i]);
   if(id&&vacant(cell))blankImages.add(id);
 });
 function control(part,cls,label,desc){
   const enabled=part&&live(part);
   const el=make(enabled?'button':'div',cls+(enabled?' option':''),label);
   if(enabled){
     el.type='button';el.dataset.input=part.input;
     el.onclick=e=>send(part.input,e);used.add(part);
   }
   const hint=desc||part?.hint;
   if(hint){el.title=hint;el.setAttribute('aria-label',hint)}
   return el;
 }
 function picture(el,part){
   if(!part)return;
   const node=make('span','illustration');
   node.setAttribute('aria-hidden','true');
   el.append(node);
   tasks.push({node,part,onMissing:message=>{
     if(!Array.from(extra.children).some(c=>c.textContent===message))
       extra.append(make('div','field-note',message));
   }});
 }
 function player(n){
   const side=n?'对手':'我方',bar=make('div','field-player '+(n?'away':'home'));
   const inputs=middle.filter(l=>l.parts.some(live)).map(l=>l.parts.filter(live)[n]);
   const name=stats[0][n]||'';
   const generic=n?/^(opposer|opponent|对手|对方)$/i:/^(player|master|我方|你)$/i;
   const label=name&&!generic.test(name)?side+' · '+name:side;
   const info=control(inputs[0],'field-name',null,label);
   picture(info,art[2]?.[n]);
   info.append(make('span','field-label',label));
   const score=stats[1],life=score[n?score.length-1:0];
   const points=control(inputs[1],'field-life','LP '+(life.match(/[\d+-]+$/)?.[0]||life),life);
   const status=stats[2],counters=status[n?status.length-1:0];
   const amounts=Array.from(counters.matchAll(/[:：]\s*(\d+)/g),m=>m[1]);
   const rack=make('div','field-counts');
   const kinds=['卡组','手卡','墓地','除外'];
   amounts.forEach((v,i)=>{
     const item=make('span','',kinds[i]||'');
     item.append(make('b','',v));rack.append(item);
   });
   bar.append(info,points,rack);field.append(bar);
   extra.append(make('strong','field-title',label+'　'+life));
   if(amounts.length)extra.append(make('div','field-note',amounts.map((v,i)=>(kinds[i]||'')+' '+v).join('　')));
 }
 function lane(n){
   const back=n===0||n===3,side=n<2?'对手':'我方',area=back?'魔陷':'怪兽';
   const strip=make('div','field-lane '+(n<2?'away':'home')+(back?' support':' front'));
   strip.setAttribute('role','group');strip.setAttribute('aria-label',side+area+'区');
   edges[n].cells.forEach((cell,i)=>{
     const parts=cell.flat(),key=parts.find(live),where=side+area+'区 '+(i+1);
     const values=cell.map(labels);
     if(vacant(cell)){
       const blank=make('div','field-slot vacant');
       blank.setAttribute('aria-label',where+' 空位');strip.append(blank);return;
     }
     const name=tidy(key?.text)||values[0].replace(/\s*[（(].*$/,'')||'卡片';
     const full=key?.hint||name;
     const card=control(key,'field-slot occupied',null,where+' · '+full);
     const title=make('span','slot-name',name);
     if([...name].length>5)title.classList.add('slot-long');
     if(back){
       const down=/[(（]里/.test(values[0]);
       const type=down?values[1].replace(/(魔法|陷阱)$/,''):values[1];
       card.append(title,make('span','slot-sub',down?'盖 · '+(type||values[1]):type));
     }else{
       const face=make('span','slot-image');
       const sprite=art[n-1]?.[i];
       face.append(make('span','slot-type',(values[2]||'').split(' ')[0]));
       if(!blankImages.has(background(sprite)))picture(face,sprite);
       const state=values.find(s=>/攻击表示|守备表示/.test(s))||'';
       const position=state.includes('守备')?'守':state.includes('攻击')?'攻':'';
       const level=values[1]?.match(/\d+/)?.[0];
       const badge=[position,level?'★'+level:''].filter(Boolean).join(' ');
       if(badge)face.append(make('span','slot-badge',badge));
       const power=values[values.length-1].replace(/[【】\s]/g,'').replace('／','/');
       card.append(face,title,make('span','slot-power',power));
     }
     strip.append(card);
     const line=make('div','field-info');
     line.append(make('strong','',where+' · '+full));
     for(const group of cell){
       const chunk=make('span');
       for(const p of group){
         if(!tidy(p.text)||p===key)continue;
         if(p.face&&!fonts.has(p.face))continue;
         const part=make('span','',tidy(p.text));
         if(p.face)part.style.fontFamily=fonts.get(p.face).family+',sans-serif';
         chunk.append(part);
       }
       if(chunk.textContent&&!/^[()（）]+$/.test(chunk.textContent))line.append(chunk);
     }
     extra.append(line);
   });
   field.append(strip);
 }

 function commands(){
   const top=make('div','field-tabs'),hand=make('div','field-hand');
   const actions=make('div','field-actions'),more=make('div','field-links');
   const header=lines[tabs],page=text(header).match(/PAGE\s*[:：]\s*(\d+)/)[1];
   const right=header.parts.find(p=>p.x>0&&p.text?.includes('┏'))?.x??Infinity;
   for(const part of header.parts.filter(live)){
     const chosen=part.text?.includes('▽');
     const tab=control(part,'field-tab',clean(part.text));
     tab.setAttribute('aria-pressed',String(chosen));top.append(tab);
   }
   const pager=make('div','field-pages');
   const number=make('span','','第 '+page+' 页');
   pager.append(number);top.append(pager);
   let playing=false;
   for(const line of lines.slice(tabs+1,end+1)){
     if(/┗[━─]+[┷┛]/.test(text(line)))playing=true;
     line.parts.forEach((part,i)=>{
       if(!live(part))return;
       const raw=tidy(part.text),label=clean(raw)||part.input;
       if(part.x>=right)more.append(control(part,'field-link',label));
       else if(/^[△▽]$/.test(raw)){
         const prev=raw==='△';
         const arrow=control(part,'field-page',prev?'‹':'›',prev?'上一页':'下一页');
         prev?pager.prepend(arrow):pager.append(arrow);
       }else if(playing){
         const cls=/认输|投降/.test(label)?'concede':'proceed';
         actions.append(control(part,cls,label));
       }else{
         const marker=tidy(line.parts[i-1]?.text).match(/[（(]([^）)]+)[)）]$/)?.[1].trim();
         const item=control(part,'hand-card',null,(marker?marker+' · ':'')+(part.hint||label));
         if(marker)item.append(make('small','hand-mark',marker));
         item.append(make('span','',label));hand.append(item);
         if(part.hint&&part.hint!==label)extra.append(make('div','field-note',label+' · '+part.hint));
       }
     });
   }
   if(!hand.childElementCount)hand.append(make('div','hand-empty','本页没有卡片'));
   menu.append(top,hand,actions);
   if(more.childElementCount){
     const links=make('details','field-more');
     links.append(make('summary','','查看信息'),more);menu.append(links);
   }
 }
 const tail=lines.slice(end+1);
 const battle=attack>=0&&first+attack>end&&/battle/i.test(stats[2].join(' '));
 if(active||first<=b.base||battle){
   const divider=make('div','field-turn');
   turn(stats).forEach(label=>divider.append(make('span','',label)));
   const toggle=make('button','field-toggle','详情');
   toggle.type='button';toggle.setAttribute('aria-expanded','false');
   toggle.onclick=()=>{
     extra.hidden=!extra.hidden;toggle.textContent=extra.hidden?'详情':'收起';
     toggle.setAttribute('aria-expanded',String(!extra.hidden));
   };
   divider.append(toggle);
   player(1);lane(0);lane(1);
   field.append(divider,extra);
   lane(2);lane(3);player(0);
   panel.append(field);
   if(active){
     for(const line of lines.slice(b.base+1,tabs)){
       if(line.parts.some(p=>p.children))continue;
       if(line.parts.some(live)||tidy(text(line))){
         row(line,menu);line.parts.filter(live).forEach(p=>used.add(p));
       }
     }
     commands();
   }
   const other=make('div','field-actions');
   for(const line of lines.slice(start,end+1)){
     for(const part of line.parts.filter(live)){
       if(used.has(part))continue;
       const label=tidy(part.text)||part.input;
       if(/^[●◎]$/.test(label))other.append(control(part,'',label+' 菜单'));
       else menu.append(control(part,'field-link',label));
     }
   }
   if(other.childElementCount)extra.append(other);
 }
 const pending=tail.some(l=>l.parts.some(live));
 if(pending){
   panel.classList.remove('table-active');
   if(active)panel.classList.add('table-pending');
 }
 for(let i=0;i<tail.length;i++){
   if(battle&&!tail[i].parts.some(live)&&/^(?:[—─]+|700)$/.test(tidy(text(tail[i]))))continue;
   if(fightPanel(tail,i,menu,make)){i+=9;continue}
   const line=tail[i];
   if(!line.parts.some(live)&&/^(?:>>[—─]+MESSAGE[:：][—─]+|[—─]+>>>)\s*$/i.test(text(line)))continue;
   row(line,menu);
 }
 if(menu.lastElementChild?.tagName==='HR')menu.lastElementChild.remove();
 panel.append(menu);parent.append(panel);
 return true;
}

// An attack inserts a separate pair of cards into the message log.
export function fightPanel(lines,i,parent,make){
 if(!/┌─+┐\s*┌─+┐/.test(text(lines[i])))return false;
 const group=lines.slice(i,i+10);
 if(group.length!==10||!/└─+┘\s*└─+┘/.test(text(group[9]))||
    !/对\s*／/.test(text(group[4]))||group.some(l=>l.parts.some(p=>live(p)||p.children||p.sprite||p.box)))return false;
 const rows=group.slice(1,-1).map(l=>l.parts.map(p=>p.face?'':p.text||'').join('').split('｜'));
 if(rows.some(r=>r.length!==5))return false;
 const panel=make('section','fight-pair');
 for(const col of [1,3]){
   const data=rows.map(r=>tidy(r[col]).replace(/\(\s*\)$/,'').trim());
   const power=data.pop().replace(/[【】\s]/g,'').replace('／','/');
   const card=make('div','fight-card');
   card.append(make('small','',col===1?'攻击方':'攻击目标'),make('strong','',data.shift()),
     make('b','',power.replace(/^([^/]+)\/(.+)$/,'攻 $1 · 守 $2')));
   const info=data.filter(Boolean).map((s,k)=>!k&&/^\d+$/.test(s)?'★'+s:s).join(' · ');
   if(info)card.append(make('span','',info));
   panel.append(card);
   if(col===1)panel.append(make('span','fight-arrow','→'));
 }
 parent.append(panel);return true;
}

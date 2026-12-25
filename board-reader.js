// Fixed-width boards print several text rows per slot and draw images in a
// separate layer. Parse only a complete board. Other output stays in the log.
const count=5;
const tidy=s=>(s||'').replace(/\s+/g,' ').trim();
const text=line=>line.parts.map(p=>p.text||'').join('');
const live=p=>p.input!=null;
const labels=parts=>tidy(parts.map(p=>p.face?'':p.text).join(''));
const group=s=>Array.from(s.matchAll(/【([^】]+)】/g),m=>tidy(m[1]));
const clean=s=>tidy(s).replace(/^\[\s*-?\d+\s*\]\s*[-－]?\s*/,'').replace(/^[▽\[]|[▽\]]$/g,'').trim();

function band(lines,start,end){
 const cells=Array.from({length:count},()=>[]);
 for(const line of lines.slice(start+1,end)){
   let bars=0;
   const row=cells.map(()=>[]);
   for(const part of line.parts){
     const pieces=(part.text||'').split('｜');
     for(let i=0;i<pieces.length;i++){
       if(i)bars++;
       if(bars>=2&&bars<=2*count&&bars%2===0&&pieces[i])
         row[bars/2-1].push(pieces.length===1?part:{...part,text:pieces[i]});
     }
   }
   if(bars!==2*count+2)return null;
   cells.forEach((cell,i)=>cell.push(row[i]));
 }
 return cells;
}
function readBoard(lines,first){
 if(lines.length<24)return;
 let end=lines.length-1;
 while(end>=Math.max(0,first-24)&&!/PAGE\s*[:：]\s*\d+/.test(text(lines[end])))end--;
 if(end<Math.max(1,first-24))return;
 const tabs=end;
 while(end<lines.length&&!/┗[━─]+┛\s*$/.test(text(lines[end])))end++;
 if(end>=lines.length||end<first||end-tabs>24)return;
 const edges=[];
 for(let i=tabs-1;i>=Math.max(0,tabs-62)&&edges.length<4;i--){
   if((text(lines[i]).match(/└─+┘/g)||[]).length!==count)continue;
   const bottom=i;
   while(i>=0&&bottom-i<14&&(text(lines[i]).match(/┌─+┐/g)||[]).length!==count)i--;
   if(i<1||bottom-i>=14)return;
   const cells=band(lines,i,bottom);
   if(!cells||cells[0].length<2)return;
   edges.unshift({top:i,bottom,cells});
 }
 if(edges.length!==4)return;
 const start=edges[0].top-1,base=edges[3].bottom+1;
 if(base>=tabs||lines.slice(0,start).some(l=>l.parts.some(live)))return;
 const middle=lines.slice(edges[1].bottom+1,edges[2].top);
 const stats=middle.map(l=>group(text(l))).filter(a=>a.length>=2);
 if(stats.length<3||stats[1].length<4||stats[2].length<3||!middle.some(l=>/TURN\s*【/i.test(text(l))))return;
 const art=lines.slice(base,tabs).flatMap(l=>l.parts).find(p=>p.children)?.children
   ?.map(line=>line.parts.filter(p=>p.sprite).sort((a,b)=>a.x-b.x))||[];
 if(art.length&&(!art[0]||art[0].length!==count||art[1]?.length!==count))return;
 const active=lines.slice(start,end+1).some(l=>l.parts.some(live));
 return {start,end,tabs,base,edges,art,middle,stats,active};
}
const phases={'draw phase':'抽卡阶段','standby':'准备阶段','standby phase':'准备阶段','main phase1':'主要阶段 1',
 'main phase2':'主要阶段 2','battle phase':'战斗阶段','end phase':'结束阶段'};
function vacant(cell){
 return cell.every(parts=>!parts.some(live)&&/^[／/\\\s]*$/.test(labels(parts)));
}
function turn(stats){
 const [,score,status]=stats,number=score[1],side=score[2]||'';
 const phase=status.slice(1,-1).join(' ');
 const label=/opposer|opponent/i.test(side)?'对手':/player/i.test(side)?'我方':side;
 return ['第 '+number+' 回合',label,phases[phase.toLowerCase().replace(/e (\d)/,'e$1')]||phase].filter(Boolean);
}
export {readBoard,turn,tidy,text,live,labels,clean,vacant};

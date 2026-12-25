export const plain=s=>(s||'').replace(/\s+/g,' ').trim();
export const label=s=>plain(s).replace(/^\[\s*-?\d+\s*\]\s*[-－]?\s*/,'').replace(/^\s*【\s*|\s*】\s*$/g,'').trim();
export const joined=line=>line.parts.map(p=>p.text||'').join('');
export const live=part=>part.input!=null;
export function tokens(line){
 const items=[];
 for(const part of line.parts){
   const prev=items[items.length-1];
   if(prev&&prev.input===part.input&&!prev.children&&!part.children&&!prev.sprite&&!part.sprite){
     prev.text+=part.text||'';
     prev.hint=prev.hint||part.hint;
     prev.w=part.x+part.w-prev.x;
   }else items.push({...part,text:part.text||''});
 }
 return items;
}
export function action(ctx,p,title,cls='',before){
 const el=ctx.make('button','option '+cls,title??(plain(p.text)||p.input));
 el.type='button';el.dataset.input=p.input;
 if(p.hint){el.title=p.hint;el.setAttribute('aria-label',p.hint)}
 el.onclick=e=>{before?.();ctx.send(p.input,e)};
 return el;
}
export function heading(ctx,title){
 return ctx.make('h3','subhead',title);
}
export function appendRows(parent,lines,ctx){
 for(const line of lines)ctx.row(line,parent);
 if(parent.lastElementChild?.tagName==='HR')parent.lastElementChild.remove();
}

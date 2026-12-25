const el=id=>document.getElementById(id);
const invoke=(method,...args)=>DotNet.invokeMethod('WebERA',method,...args);
let original,active;
function display(json){
 const data=JSON.parse(json);
 if(data.error&&!data.lines)throw Error(data.error);
 el('error').textContent='';
 el('story').replaceChildren();el('choices').replaceChildren();
 const add=(parent,tag,text)=>{
  const node=document.createElement(tag);node.textContent=text;el(parent).append(node);return node;
 };
 el('story').parentElement.style.backgroundColor=data.background||'';
 data.lines.forEach((s,i)=>{
  const style=data.styles[i],node=add('story',i||style==='rule'?'p':'h1',s);
  if(style==='rule')Object.assign(node.style,{whiteSpace:'nowrap',overflow:'hidden',opacity:'.55'});
  else node.style.textAlign=style;
 });
 if(data.error){
  el('error').textContent=data.error;
  add('choices','button','返回示例').onclick=()=>start(original);
  return;
 }
 const reply=v=>attempt(()=>display(invoke('Reply',v)));
 if(data.mode==='BINPUT')for(const [v,title] of Object.entries(data.buttons))add('choices','button',title).onclick=()=>reply(v);
 if(data.mode==='WAIT')add('choices','button','继续 →').onclick=()=>reply('0');
 if(data.mode==='END')add('choices','button','再来一次').onclick=()=>start(active);
 if(data.mode==='INPUT'){
  const n=add('choices','input','');n.inputMode='numeric';n.placeholder='输入整数';
  add('choices','button','确定').onclick=()=>/^-?\d+$/.test(n.value)?reply(n.value):el('error').textContent='请输入整数';
 }
}
async function attempt(fn){try{await fn()}catch(e){el('error').textContent=e.message}}
function start(src){
 display(invoke('Start',src.erb,src.csv,src.index||''));active=src;el('file').textContent=src.name;
}
function select(id,fn){el(id).onchange=e=>{let files=[...e.target.files];e.target.value='';if(files.length)attempt(()=>fn(files))}}
attempt(async()=>{
 await Blazor.start();
 const get=async url=>{const r=await fetch(url);if(!r.ok)throw Error(url);return r.text()};
 original={erb:await get('story.erb'),csv:await get('GameBase.csv'),name:'原创示例 · ERB + CSV'};
 start(original);
 el('status').textContent='WASM 已启动';
 el('reset').onclick=()=>attempt(()=>start(active));
 el('demo').onclick=()=>attempt(()=>start(original));
 select('source',async files=>{
  if(files.some(f=>f.size>8*1024*1024)||files.length>3)throw Error('一次最多三份文件，每份不超过 8 MiB');
  const erb=files.find(f=>/\.erb$/i.test(f.name)),csv=files.find(f=>/\.csv$/i.test(f.name));
  const index=files.find(f=>/\.json$/i.test(f.name));
  if(!erb&&!csv&&!index)throw Error('请选择 ERB、CSV 或角色索引');
  if(files.length!==[erb,csv,index].filter(Boolean).length)throw Error('每种文件只能选择一份');
  start({index:index?await index.text():active.index,erb:erb?await erb.text():active.erb,csv:csv?await csv.text():active.csv,name:files.map(f=>f.name).join(' + ')});
 });
 select('save',async files=>{
  el('error').textContent='';el('info').replaceChildren();
  for(const f of files){
   const p=document.createElement('p');
   p.textContent=f.name+' · '+(f.size>16*1024*1024?'超过 16 MiB':await DotNet.invokeMethodAsync('WebERA','Scan',new Uint8Array(await f.arrayBuffer())));
   el('info').append(p);
  }
 });
 if('serviceWorker' in navigator){
  const sw=navigator.serviceWorker;
  if(!(await sw.getRegistration('./'))?.active)await sw.register('./sw.js',{updateViaCache:'none'});
  await navigator.serviceWorker.ready;
  el('status').textContent='示例可离线运行';
 }
});

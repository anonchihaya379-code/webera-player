import {backup} from './backup.js';
// Static files are cached by the service worker. Private packages and saves never enter that cache.
const openDb=new Promise((resolve,reject)=>{
 const r=indexedDB.open('WebERA-local',1);
 r.onupgradeneeded=()=>{for(const name of ['meta','data','saves'])r.result.createObjectStore(name)};
 r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
});
async function tx(name,write,action){
 const db=await openDb;
 return new Promise((resolve,reject)=>{
  const t=db.transaction(name,write?'readwrite':'readonly');
  t.onabort=()=>reject(t.error??Error('本地存储操作已取消'));
  try{const result=action(t.objectStore(name)); t.oncomplete=()=>resolve(result?.result)}
  catch(e){t.abort();reject(e)}
 });
}
const get=(store,key)=>tx(store,false,s=>s.get(key));
const put=(store,key,value)=>tx(store,true,s=>s.put(value,key));
const range=id=>IDBKeyRange.bound([id],[id,[]]);
export const current=()=>get('meta','active');
export const bytesFor=(meta,path)=>get('data',[meta.id,path]);
export const safeName=n=>typeof n==='string'&&n.length<768&&!/[\x00-\x1f\\:]/.test(n)&&n.split('/').every(x=>x&&x!=='.'&&x!=='..');
// The outer ZIP is deliberately STORE-only. Use Blob slices so the complete
// catalog and embedded backup never have to be decompressed into a second buffer.
const crcTable=Uint32Array.from({length:256},(_,x)=>{
 for(let i=0;i<8;i++)x=(x>>>1)^(x&1?0xedb88320:0);
 return x;
});
async function crc32(blob){
 let x=0xffffffff;
 for(let at=0;at<blob.size;at+=2**21){
   const data=new Uint8Array(await blob.slice(at,at+2**21).arrayBuffer());
   for(let i=0;i<data.length;i++)x=crcTable[(x^data[i])&255]^(x>>>8);
 }
 return (~x)>>>0;
}
export async function bundle(zip){
 const invalid=()=>{throw Error('请选择原始首装或图片 ZIP，也可以先解压再选择 .webera 或 .eraimg 文件。存档备份请在“存档与卡组”导入。')};
 if(zip.size<52||zip.size>2**31)invalid();
 const view=async(at,n)=>new DataView(await zip.slice(at,at+n).arrayBuffer());
 const tail=await view(zip.size-22,22);
 if(tail.getUint32(0,true)!==0x06054b50||tail.getUint32(4,true)||tail.getUint16(20,true))invalid();
 const count=tail.getUint16(10,true),directory=tail.getUint32(16,true);
 if(count<1||count>128||tail.getUint16(8,true)!==count||directory+tail.getUint32(12,true)!==zip.size-22)invalid();
 let next=0,entry=directory;
 const result={images:[]},names=new Set();
 for(let i=0;i<count;i++){
   if(next+30>directory||entry+46>zip.size-22)invalid();
   const local=await view(next,30),central=await view(entry,46);
   const n=local.getUint16(26,true),at=next+30+n,bytes=local.getUint32(18,true);
   if(!n||n>255||!bytes||at+bytes>directory||local.getUint32(0,true)!==0x04034b50||
      (local.getUint16(6,true)&~0x0800)!==0||local.getUint16(8,true)||local.getUint16(28,true)||
      local.getUint32(22,true)!==bytes||central.getUint32(0,true)!==0x02014b50||
      central.getUint32(42,true)!==next||central.getUint16(28,true)!==n||
      central.getUint32(30,true)||central.getUint16(34,true))invalid();
   for(let j=4;j<28;j++)if(local.getUint8(j)!==central.getUint8(j+2))invalid();
   const readName=async start=>new TextDecoder('utf-8',{fatal:true}).decode(await zip.slice(start,start+n).arrayBuffer());
   const name=await readName(next+30);
   if(!safeName(name)||name.includes('/')||await readName(entry+46)!==name)invalid();
   const kind=/\.webera$/i.test(name)?'game':/\.zip$/i.test(name)?'backup':null;
   if(names.has(name))invalid();
   names.add(name);
   const blob=zip.slice(at,at+bytes);
   // Keep large collections as file slices. install() validates every image
   // against the active catalog before adding the first batch of each volume.
   if(/^[a-z0-9-]+\.eraimg$/i.test(name)){
     Object.defineProperty(blob,'name',{value:name});
     result.images.push(blob);
   }else{
     if(!kind||result[kind]||bytes>256*1048576)invalid();
     if(await crc32(blob)!==local.getUint32(14,true))throw Error('首装包校验失败，请重新拷贝 ZIP。');
     result[kind]=new File([blob],name);
   }
   next=at+bytes;entry+=46+n;
 }
 if((result.images.length?result.images.length!==count:!result.game)||next!==directory||entry!==zip.size-22)invalid();
 return result;
}
export async function header(file){
 const prefix=await file.slice(0,12).arrayBuffer();
 const decode=b=>new TextDecoder().decode(b);
 if(prefix.byteLength!==12||decode(prefix.slice(0,8))!=='WEBERA01')throw Error('无法识别所选游戏包');
 const length=new DataView(prefix).getUint32(8,true);
 if(length>5000000||length+12>=file.size)throw Error('资源索引损坏');
 const meta=JSON.parse(decode(await file.slice(12,12+length).arrayBuffer()));
 if(!/^[a-f0-9]{64}$/.test(meta.sha256)||!Array.isArray(meta.files)||!['game','images','fonts'].includes(meta.kind)||!/^[0-9]+$/.test(meta.code))throw Error('包信息无效');
 if(meta.edition&&!/^[a-f0-9]{64}$/.test(meta.edition))throw Error('图片版本无效');
 const names=new Set();
 let offset=0,fontBytes=0;
 for(const [name,start,size,hash] of meta.files){
  if(meta.edition&&!/^[a-f0-9]{64}$/.test(hash))throw Error('文件摘要无效');
  const font=meta.kind!=='images'&&/^font\/[a-f0-9]{64}\.(ttf|otf|txt)$/.test(name)&&name.slice(5,69)===hash;
  if(font&&(fontBytes+=size)>24*1048576)throw Error('字体总量超过 24 MiB');
  if(!safeName(name)||names.has(name)||!(font||name==='core.zip'&&meta.kind==='game'||meta.kind!=='fonts'&&/^resources\/.*\.(webp|png|jpg|gif|bmp|jpeg)$/i.test(name))||
      !Number.isSafeInteger(size)||size<1||size>80*1048576||start!==offset)throw Error('文件清单无效');
  names.add(name);offset+=size;
 }
 if(meta.kind==='fonts'||meta.faces!=null){
   if(!Array.isArray(meta.faces)||meta.faces.length>16||!meta.faces.length||
      meta.faces.some(([family,key])=>typeof family!=='string'||!family.trim()||family.length>100||/[\x00-\x1f]/.test(family)||
       !names.has(key)||!/^font\/[a-f0-9]{64}\.(ttf|otf)$/.test(key)))throw Error('字体信息无效');
 }
 if(meta.kind==='game'&&!names.has('core.zip')||offset+12+length!==file.size)throw Error('文件不完整');
 return {...meta,offset:12+length,id:meta.code+'-'+meta.sha256+(meta.edition?'-'+meta.edition:'')};
}
export const preference=key=>get('meta',key);
export const hasPreference=key=>tx('meta',false,s=>s.count(key)).then(count=>count>0);
export const setPreference=(key,value)=>put('meta',key,value);
// Update related preferences together so quota errors leave the previous set intact.
export const setPreferences=entries=>tx('meta',true,s=>{
  for(const [key,value] of entries)s.put(value,key);
});
export const catalog=meta=>get('meta',['media',meta.id]);
export async function verify(data,expected){
 if(!crypto.subtle)throw Error('校验文件需要 HTTPS 或本机预览网址。');
 const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',data));
 if(Array.from(hash,n=>n.toString(16).padStart(2,'0')).join('')!==expected)throw Error('文件校验失败，请重新拷贝原包。');
}
export async function cacheAsset(meta,name,data){
 if(!safeName(name)||!name.startsWith('resources/'))throw Error('图片路径无效');
 await put('data',[meta.id,name],data);
}
export async function localNames(meta){
 const keys=await tx('data',false,s=>s.getAllKeys(range(meta.id)));
 return new Set(keys.map(k=>k[1]));
}
export async function install(file,progress,existing=null){
 const meta=await header(file),previous=await current();
 if(meta.kind==='fonts'&&previous?.id!==meta.id)throw Error('字体包需要先安装同一版本的游戏');
 if(meta.kind==='images'&&previous?.id!==meta.id)throw Error('图片包与当前游戏版本不匹配，请先导入配套游戏包');
 const {files,offset,media,faces,...summary}=meta;
 if(meta.edition&&meta.kind==='images'){
  const v=previous.volumes.findIndex(row=>row[0]===meta.volume);
  if(v<0||previous.volumes[v][2]!==file.size)throw Error('图片分卷信息不正确');
  const expected=(await catalog(previous)).filter(row=>row[1]===v);
  if(expected.length!==files.length||files.some(([name,start,n,hash],i)=>{
    const [key,,at,size,digest]=expected[i];
    return key!==name||at!==offset+start||n!==size||hash!==digest;
  }))throw Error('图片清单与主包不符');
  if(existing&&expected.every(([k])=>existing.has(k))){progress?.(100);return previous}
 }
 if(meta.edition&&meta.kind==='game'&&(!Array.isArray(media)||!Array.isArray(meta.volumes)||
     media.some(([name,v,at,n,hash])=>!safeName(name)||!name.startsWith('resources/')||!meta.volumes[v]||
       !Number.isSafeInteger(at)||at<12||!Number.isSafeInteger(n)||n<1||n>80*1048576||at+n>meta.volumes[v][2]||!/^[a-f0-9]{64}$/.test(hash))))
  throw Error('图片分卷目录无效');
 // Read adjacent files together. WebKit's file provider can be slow for thousands of tiny slices.
 async function* groups(){
   let i=0;
   while(i<files.length){
     const first=i,begin=files[i][1];let end=begin;
     do{
       end+=files[i++][2];
     }while(i<files.length&&i-first<128&&end-begin+files[i][2]<=4*1048576);
     const data=await file.slice(offset+begin,offset+end).arrayBuffer();
     if(data.byteLength!==end-begin)throw Error('本机文件读取中断，请重试');
     yield {entries:files.slice(first,i),begin,data,fraction:end/(file.size-offset)};
   }
 }
 // Validate the whole immutable File snapshot before committing even the first batch.
 for await(const {entries,begin,data,fraction} of groups()){
   await Promise.all(entries.map(([name,start,n,digest])=>{
     const expected=name==='core.zip'?meta.sha256:digest;
     if(expected)return verify(new Uint8Array(data,start-begin,n),expected);
   }));
   progress?.(Math.round(fraction*45));
 }
 for await(const {entries,begin,data,fraction} of groups()){
   await tx('data',true,s=>{
     for(const [name,start,n] of entries)
       s.put(entries.length===1?data:data.slice(start-begin,start-begin+n),[meta.id,name]);
   });
   progress?.(45+Math.round(fraction*55));
 }
 if(meta.kind==='game'||faces){
   const faceKey=['faces',meta.id];
   const currentFaces=faces&&await preference(faceKey);
   await tx('meta',true,s=>{
     if(media)s.put(media,['media',meta.id]);
     if(faces)s.put([...new Map([...(currentFaces||[]),...faces])],faceKey);
     if(meta.kind==='game')s.put(summary,'active');
   });
 }
 return meta.kind==='game'?summary:previous;
}
export async function assetCount(meta){
 return tx('data',false,s=>s.count(IDBKeyRange.bound([meta.id,'resources/'],[meta.id,'resources0'],false,true)));
}
export async function saveList(meta,version='live'){
 const keys=await tx('saves',false,s=>s.getAllKeys(range(meta.code)));
 return keys.filter(k=>k[2]===version).map(k=>k[1]).sort();
}
export async function saveData(meta,key,version='live',asFile=false){
 const data=await get('saves',[meta.code,key,version]);
 if(!data)return data;
 if(asFile)return data instanceof Blob?data:new Blob([data]);
 return data instanceof Blob?data.arrayBuffer():data;
}
export async function saveBatch(meta,changes){
 if(!changes?.length)return;
 return tx('saves',true,s=>{
  for(const [path,bytes] of changes){
   if(!safeName(path)||! /^(sav|Deck|PRESET|Decklist|Text)\//.test(path))throw Error('存档路径无效');
   const key=[meta.code,path,'live'];
   const old=s.get(key);
   old.onsuccess=()=>{
    if(old.result!=null)s.put(old.result,[meta.code,path,'previous']);
    if(bytes==null)s.delete(key);else s.put(bytes,key);
   };
  }
 });
}
export async function importSaves(meta,files){
 const seen=new Set(),live=await saveList(meta);
 if(files.reduce((n,f)=>n+f.size,0)>128*1048576)throw Error('一次最多导入 128 MiB 存档');
 const zipped=files.some(file=>/\.zip$/i.test(file.name));
 let changes=[];
 if(zipped){
   if(files.length!==1)throw Error('一次只选择一个 ZIP 存档备份');
   changes=await backup({action:'unpack',content:await files[0].arrayBuffer()});
 }else{
   for(const f of files){
     if(!f.size||f.size>32*1048576)throw Error('单份存档限 32 MiB 且不能为空');
     const dir=/\.sav$/i.test(f.name)?'sav/':'Deck/';
     changes.push([dir+f.name,await f.arrayBuffer()]);
   }
 }
 for(const row of changes){
   const [key,bytes]=row;
   const name=key.split('/').pop();
   const sav=/^sav\/(global|save\d+)\.sav$/i.test(key);
   if(!safeName(key)||!sav&&!/^(Deck|PRESET|Decklist|Text|sav)\/[^/]+\.[tT][xX][tT]$/.test(key))throw Error('请选择 global.sav、save数字.sav、卡组 TXT 或存档备份 ZIP');
   const path=sav?key.toLowerCase():key;
   if(seen.has(path.toLowerCase()))throw Error('同一存档不能重复导入');
   if(sav){
     const view=new DataView(bytes);
     if(bytes.byteLength<34||view.getUint32(0)!==0x89455241||view.getUint32(4)!==0x0d0a1a0a||view.getUint32(8,true)!==1808)
       throw Error(name+' 并非未压缩 ERA 1808 存档');
     const offset=16+4*view.getUint32(12,true);
     if(offset+17>bytes.byteLength||view.getUint8(offset)!==(path==='sav/global.sav'?1:0)||view.getBigInt64(offset+1,true)!==BigInt(meta.code))
       throw Error(name+' 的游戏编号或存档类型不符');
   }
   seen.add(path.toLowerCase());row[0]=path;
 }
 if(!zipped&&changes.some(([key])=>key.startsWith('sav/')))changes=await backup({action:'check',entries:changes});
 if(live.some(path=>seen.has(path.toLowerCase()))&&!confirm('本机已有同名存档。确认替换并保留上一份备份？'))return false;
 await saveBatch(meta,changes);return true;
}
export async function allSaves(meta,asFiles=false){
 const entries=[];
 for(const path of await saveList(meta))entries.push([path,await saveData(meta,path,'live',asFiles)]);
 return entries;
}
export async function purgeInactive(){
 const active=await current();
 if(!active)return;
 const keys=await tx('data',false,s=>s.getAllKeys());
 const others=new Set(keys.map(k=>k[0]).filter(id=>id!==active.id));
 await tx('data',true,s=>{for(const id of others)s.delete(range(id))});
 await tx('meta',true,s=>{for(const id of others){s.delete(['media',id]);s.delete(['source',id]);s.delete(['faces',id])}});
 return others.size;
}


// Serialize story choices in IndexedDB as well as in the live UI. The ticket is
// outside chat snapshots. Once claimed, no tab or restored dialogue can reuse it.
export async function storyCommit(gameId,actor,change,claim='',settled=false){
 const key=['story-journal-v1',gameId,actor],db=await openDb;
 return new Promise((resolve,reject)=>{
   const txn=db.transaction('meta','readwrite'),s=txn.objectStore('meta');
   let next,cause;
   txn.onabort=()=>reject(cause||txn.error||Error('本机记录写入失败'));
   txn.oncomplete=()=>resolve(next);
   if(!settled){
     const flag=s.get(['story-enabled-v1',gameId]);
     flag.onsuccess=()=>{
       if(flag.result!==true){cause=Error('本机联动已关闭，请重新进入游戏。');txn.abort()}
     };
   }
   if(claim){
     const marker=s.add(1,['story-ticket-v1',gameId,claim]);
     marker.onerror=()=>{cause=Error('这个选择已提交过，请查看游戏结果。')};
   }
   const req=s.get(key);
   req.onsuccess=()=>{
     try{
       next=change(req.result||{events:[]});
       if(!next)throw Error('剧情进度已变化，请重新打开。');
       s.put(next,key);
     }catch(e){cause=e;txn.abort()}
   };
 });
}
export const storyRecord=(id,actor)=>preference(['story-journal-v1',id,actor]);

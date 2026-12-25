import * as db from './library.js';
const categories=new Map([['base','基础'],['characters','角色'],['duels','决斗'],['extras','扩展']]);
const el=id=>document.getElementById(id);
const make=(name,text,cls)=>{
 const e=document.createElement(name);
 if(cls)e.className=cls;
 if(text)e.textContent=text;
 return e;
};
const mb=bytes=>(bytes/1048576).toFixed(1)+' MiB';
let loaded,paths,sources={},token=0;
const pending=new Map();
const controllers=new Set();
const failed=new Map();
export const usesNetwork=()=>Object.values(sources).some(Boolean);
function normalize(raw){
 if(!raw?.trim())return '';
 const u=new URL(raw.trim());
 if((u.protocol!=='https:'&&!(u.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(u.hostname)))||
    u.search||u.hash||u.username||u.password)throw Error('请输入不带账号、密钥和参数的 HTTPS 目录网址');
 if(!u.pathname.endsWith('/'))u.pathname+='/';
 return u.href;
}
export function disconnect(){
 token++;
 for(const c of controllers)c.abort();
 failed.clear();pending.clear();
}
function getUrl(volume){
 const [file,category]=volume;
 const prefix=sources[category]||sources.all;
 if(!prefix)return null;
 if(!/^[a-z0-9-]+\.eraimg$/i.test(file))throw Error('分卷名无效');
 return new URL(file,normalize(prefix));
}
async function readRange(url,start,n){
 const controller=new AbortController();
 controllers.add(controller);
 const timer=setTimeout(()=>controller.abort(),15000);
 try{
   const r=await fetch(url,{headers:{Range:'bytes='+start+'-'+(start+n-1)},signal:controller.signal,
     credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store'});
   if(r.status!==206){
     await r.body?.cancel();
     throw Error(r.status===200?'服务器不支持按片读取，请手动导入':'图片请求失败 '+r.status);
   }
   const hint=Number(r.headers.get('Content-Length'));
   if(hint&&hint!==n)throw Error('图片大小有误');
   if(!r.body)throw Error('服务器返回空文件');
   const reader=r.body.getReader(),buf=new Uint8Array(n);
   let pos=0;
   while(true){
      const {done,value}=await reader.read();
      if(done)break;
      if(pos+value.length>n){await reader.cancel();throw Error('图片长度超限')}
      buf.set(value,pos);pos+=value.length;
   }
   if(pos!==n)throw Error('图片下载不完整');
   return buf.buffer;
 }finally{clearTimeout(timer);controllers.delete(controller)}
}
export async function imageBytes(meta,key){
 const data=await db.bytesFor(meta,key);
 if(data)return data;
 if(meta.id!==loaded||!paths)return;
 const entry=paths.get(key);
 if(!entry)return;
 const [,index,offset,size,digest]=entry;
 const volume=meta.volumes[index];
 const url=getUrl(volume);
 if(!url)throw Error('待导入 '+volume[0]);
 if(pending.has(key))return pending.get(key);
 if(failed.get(key)>Date.now())throw Error('暂时缺图 '+volume[0]);
 const before=token;
 const task=(async()=>{
   try{
    const bytes=await readRange(url,offset,size);
    await db.verify(bytes,digest);
    if(before!==token)return;
    await db.cacheAsset(meta,key,bytes);
    return bytes;
   }catch(e){
    if(before===token)failed.set(key,Date.now()+30000);
    if(e instanceof TypeError||e.name==='AbortError')throw Error('无法联网读取 '+volume[0]);
    throw e;
   }finally{if(before===token)pending.delete(key)}
 })();
 pending.set(key,task);
 return task;
}
export async function showMedia(meta,status,handle){
 const section=el('media');
 section.hidden=!meta?.volumes?.length;
 if(loaded!==meta?.id){
   disconnect();
   loaded=meta?.id;paths=null;sources={};
 }
 if(section.hidden)return;
 const entries=await db.catalog(meta);
 const have=await db.localNames(meta);
 if(!entries)throw Error('缺少图片目录，请重新导入主包。');
 paths=new Map(entries.map(row=>[row[0],row]));
 sources=(await db.preference(['source',meta.id]))||{};
 const summary=el('mediaGroups'),fields=el('sourceFields');
 summary.replaceChildren();fields.replaceChildren();
 const counts=meta.volumes.map(()=>0);
 for(const [path,index] of entries)if(have.has(path))counts[index]++;
 const inputs={};
 function field(key,title,placeholder){
  const label=make('label',title);
  const input=make('input');
  input.type='url';input.autocapitalize='none';input.autocomplete='off';input.spellcheck=false;
  input.placeholder=placeholder;input.value=sources[key]||'';input.id='src-'+key;
  label.append(input);fields.append(label);inputs[key]=input;
 }
 field('all','通用目录','https://example.org/images/');
 let complete=0;
 for(const [category,title] of categories){
   let size=0,n=0,total=0,count=0;
   const rows=make('div','','volumes');
   meta.volumes.forEach(([filename,kind,bytes,files],i)=>{
    if(kind!==category)return;
    const done=counts[i]===files;
    size+=bytes;n++;total+=files;count+=counts[i];
    if(done)complete++;
    const line=make('div',null,done?'done':'');
    line.append(make('span',filename),make('span',done?'已齐':counts[i]+' / '+files));
    rows.append(line);
   });
   if(!n)continue;
   const group=make('details');
   group.append(make('summary',title+'　'+n+' 卷 · '+mb(size)+'　'+count+' / '+total),rows);
   summary.append(group);
   field(category,title+'目录','留空使用通用目录');
 }
 el('mediaSummary').textContent='图片分卷　'+complete+' / '+counts.length+' 已齐';
 el('network').textContent=Object.values(sources).some(Boolean)?'已启用按需联网':'仅使用本机图片';
 el('saveSources').onclick=handle(async()=>{
   const next={};
   for(const [k,input] of Object.entries(inputs))next[k]=normalize(input.value);
   await db.setPreference(['source',meta.id],next);
   disconnect();sources=next;
   el('network').textContent=Object.values(next).some(Boolean)?'已启用按需联网':'仅使用本机图片';
   status('图片来源已保存。');
 });
 el('clearSources').onclick=handle(async()=>{
   await db.setPreference(['source',meta.id],{});
   disconnect();sources={};
   for(const input of Object.values(inputs))input.value='';
   el('network').textContent='仅使用本机图片';status('联网取图已关闭，本地图片会保留。');
 });
}

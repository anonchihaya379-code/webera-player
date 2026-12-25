// A transient worker can validate or zip saves without loading a game or its script library.
export function backup(job){
 return new Promise((resolve,reject)=>{
  const w=new Worker(new URL('./backup.js',import.meta.url),{type:'module'});
  const stop=()=>{clearTimeout(timer);w.terminate()};
  const timer=setTimeout(()=>{stop();reject(Error('备份超时，请分批处理'))},120000);
  w.onmessage=({data})=>{stop();if(data.error)reject(Error(data.error));else resolve(data.result)};
  w.onerror=e=>{stop();reject(Error(e.message||'备份服务未能启动'))};
  const transferring=job.content?[job.content]:job.entries.map(row=>row[1]);
  w.postMessage(job,transferring);
 });
}
if(typeof document==='undefined'){
 self.onmessage=async({data})=>{
   try{
    const {dotnet}=await import('./_framework/dotnet.js');
    const runtime=await dotnet.withConfigSrc(new URL('./_framework/blazor.boot.json',self.location.href).href).create();
    const api=(await runtime.getAssemblyExports('WebERA.dll')).Backup;
    if(data.action==='pack'){
      for(const [path,bytes] of data.entries)api.Add(path,new Uint8Array(bytes));
      const result=api.Finish().slice().buffer;
      self.postMessage({result},[result]);
      return;
    }
    const result=data.action==='unpack'?api.Open(new Uint8Array(data.content)).split('\n').map(path=>[path,api.Entry(path).slice().buffer]):data.entries;
    for(const [name,bytes] of result){
       if(!/^sav\/.*\.sav$/i.test(name))continue;
       const message=api.Validate(new Uint8Array(bytes));
       if(!/^(普通|全局)存档/.test(message))throw Error(name.split('/').pop()+' 的数据不完整或格式不兼容');
    }
    self.postMessage({result},result.map(row=>row[1]));
   }catch(e){self.postMessage({error:String(e.message||e).split('\n')[0].slice(0,240)})}
 };
}

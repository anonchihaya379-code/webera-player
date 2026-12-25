// Template placeholders represent live values, such as a name or turn number.
// Only literal strings are matched. Never compile expressions from a pack.
const variable=/〈([1-5])〉/g;
export function dictionary(items){
 const fixed=new Map(),buckets=new Map();
 for(const [key,value] of items){
   const tags=Array.from(key.matchAll(variable),m=>Number(m[1]));
   if(!tags.length){fixed.set(key,value);continue}
   const target=Array.from(value.matchAll(variable),m=>Number(m[1])).sort();
   if(tags.length!==target.length||tags.some((n,i)=>n!==i+1||n!==target[i]))continue;
   const parts=key.split(/〈[1-5]〉/);
   const anchor=parts.reduce((a,b)=>b.length>a.length?b:a,'');
   if(anchor.trim().length<4||parts.slice(1,-1).some(part=>!part))continue;
   const index=anchor.slice(0,4);
   if(!buckets.has(index))buckets.set(index,[]);
   buckets.get(index).push({parts,value,anchor,weight:key.length-3*tags.length});
 }
 for(const candidates of buckets.values())candidates.sort((a,b)=>b.weight-a.weight);
 function find(s){
   const direct=fixed.get(s);
   if(direct||!buckets.size||s.length<5||s.length>480||!/[ぁ-ヺ]/.test(s))return direct;
   let best=0,out,trials=0;
   const seen=new Set();
   for(let i=0;i<s.length-3;i++){
      const matches=buckets.get(s.slice(i,i+4));
      if(!matches||seen.has(matches))continue;
      seen.add(matches);
      for(const {parts,value,anchor,weight} of matches){
        if(weight<=best)break;
        if(++trials>240)return out;
        if(!s.includes(anchor)||!s.startsWith(parts[0])||!s.endsWith(parts[parts.length-1]))continue;
        let offset=parts[0].length;
        const args=[];
        for(let j=1;j<parts.length;j++){
           const end=j===parts.length-1?s.length-parts[j].length:s.indexOf(parts[j],offset);
           if(end<=offset||end-offset>90)break;
           args.push(s.slice(offset,end));offset=end+parts[j].length;
        }
        if(args.length!==parts.length-1)continue;
        best=weight;
        out=value.replace(variable,(_,id)=>args[Number(id)-1]);
      }
   }
   return out;
 }
 return find;
}

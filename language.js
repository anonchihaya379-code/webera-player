import {dictionary} from './phrases.js';
import {current,preference,setPreference} from './library.js';

// A language pack contains only pairs of display strings. No script, resource,
// input value or save is changed. Switches are local to one installed title.
const basic=new Map(Object.entries({
 'ソート':'排序','並替':'排序','並び替え':'排序','キーワード検索':'关键词搜索','検索':'搜索',
 'キャンセル':'取消','もとに戻す':'恢复原状','戻る':'返回','リストアップデート':'刷新列表',
 '全キャラ':'所有角色','キャラクター':'角色','ランダム':'随机','キャラ':'角色','リスト':'列表',
 '汎用口上':'通用台词','汎用':'通用','口上':'台词','の自動设置':'自动设置',
 '変えない':'不更改','変更しない':'不更改','变更しない':'不更改','画像の设置':'图像设置',
 '文字色決定':'确定文字颜色','元気丁寧':'活泼有礼','切替':'切换','設定':'设置','現设置':'当前设置','表示切替':'切换显示','非表示':'隐藏','初期化':'初始化',
 'セーブ':'保存','ロード':'读档','オプション':'选项','メニュー':'菜单','スタート':'开始',
 'スキップ':'跳过','ヘルプ':'帮助','チェック':'检查','デフォルト':'默认','モード':'模式',
 'デュエル':'决斗','デッキ':'卡组','カード':'卡片','モンスター':'怪兽','ターン':'回合',
 'ポイント':'点数','アイテム':'道具','イベント':'事件','ステータス':'状态',
 'PLAYER TURN':'我方回合','OPPOSER TURN':'对手回合','SAVE':'存档','LOAD':'读档','OPTION':'设置'
}));
const japanese=/[ぁ-ゖァ-ヺ]/;
const shortcut=/^(\s*(?:\[\s*-?\d+\s*\]\s*[-－]?\s*|[①-⑳][：:]?\s*|[•＊◇★●○※]+\s*)?)(.*?)(\s*)$/s;
let phrases=dictionary([]),enabled=true;
export async function installLanguage(file){
 const game=await current();
 if(!game)throw Error('请先导入游戏主包。');
 if(file.size>24*1024*1024)throw Error('语言包过大。');
 let data;
 try{data=JSON.parse(await file.text())}catch{throw Error('语言包不是有效的 UTF-8 文件。')}
 const items=data?.items;
 if(data?.format!=='WebERA-language-1'||!Array.isArray(items)||!items.length||items.length>150000||
    !items.every(pair=>Array.isArray(pair)&&pair.length===2&&pair.every(t=>typeof t==='string'&&t.trim()&&t.length<=1400))){
   throw Error('语言包格式或内容不正确。');
 }
 await setPreference(['language',game.id],items);
 await setPreference(['language-count',game.id],items.length);
 await setPreference(['language-on',game.id],true);
 return items.length;
}
export async function loadLanguage(game){
 const items=await preference(['language',game.id]);
 phrases=dictionary(items||[]);
 enabled=(await preference(['language-on',game.id]))!==false;
 return enabled;
}
export function clearLanguage(){phrases=dictionary([])}
export async function changeLanguage(game){
 await setPreference(['language-on',game.id],!enabled);
 return enabled=!enabled;
}
function translation(t){
 if(!t||!/[ぁ-ヺ\u3400-\u9fff]|SAVE|LOAD|OPTION/.test(t))return t;
 const [,prefix,body,tail]=t.match(shortcut);
 const source=body.replace(/[\s━─―—]+/g,' ').trim();
 let target=phrases(source)||basic.get(source);
 if(!target&&/^[【\[「『“].+[】\]」』”]$/.test(source)){
   const inner=source.slice(1,-1).trim();
   const result=phrases(inner)||basic.get(inner);
   if(result)target=source[0]+result+source.slice(-1);
 }
 if(target)return prefix+target+tail;
 // Built-in terms cover common interface labels only. Untranslated sentences
 // keep their original wording rather than being partially reassembled.
 if(source.length<42&&(/[ぁ-ヺ]|現设置|文字色決定|元気丁寧|切替|並替/.test(source))&&(!/[。？！「」]/.test(source)||/\[[^\]]+\]/.test(source))){
   let result=body;
   for(const [a,b] of basic)if(japanese.test(a)||/現设置|文字色決定|元気丁寧|切替|並替/.test(a))result=result.replaceAll(a,b);
   return prefix+result+tail;
 }
 return t;
}
function localLine(line){
 let changed=false;
 const parts=line.parts.map(p=>{
   if(p.children){changed=true;return {...p,children:p.children.map(localLine)}}
   const text=p.face?p.text:translation(p.text);
   const hint=translation(p.hint);
   if(text===p.text&&hint===p.hint)return p;
   changed=true;
   return {...p,text,hint};
 });
 return changed?{...line,parts}:line;
}
export function localize(frame){
 return enabled?{...frame,lines:frame.lines.map(localLine)}:frame;
}

import {$,esc,icon,call,toast,dialog} from './ui.js';
import {setup,openBook,flush,allBooks,showDict} from './reader.js';
import {fsrs,createEmptyCard} from './lib/fsrs.js';
import {refreshBilling} from './billing.js';

const cards=new Map();
const schedule=fsrs({request_retention:.9,enable_fuzz:false});
let view='reader',filter='all',selected=null,request=0,time='',reviewCard=null,answers=null;
const dues=()=>[...cards.values()].filter(c=>c.due<=Date.now()).sort((a,b)=>a.due-b.due);
function badge(){
  const n=dues().length;
  $('due').textContent=n;$('due').hidden=!n;
}
function navigate(v){
  $('toast').hidden=true;
  if(v!==view&&view==='reader')flush();
  view=v;
  for(const page of document.querySelectorAll('.page'))page.hidden=page.id!==v;
  for(const tab of document.querySelectorAll('nav button')){
    tab.classList.toggle('on',tab.dataset.view===v);
    if(tab.dataset.view===v)tab.setAttribute('aria-current','page');else tab.removeAttribute('aria-current');
  }
  if(v==='words')list();
  if(v==='review')review();
  if(v==='billing')refreshBilling();
  if(v==='reader')requestAnimationFrame(()=>{window.dispatchEvent(new Event('resize'));highlights()});
}
for(const tab of document.querySelectorAll('nav button'))tab.onclick=()=>navigate(tab.dataset.view);
function phrase(word){return /\s/.test(word)}
function marked(text,word){
  const i=text.toLowerCase().indexOf(word.toLowerCase());
  return i<0?esc(text):esc(text.slice(0,i))+'<mark>'+esc(text.slice(i,i+word.length))+'</mark>'+esc(text.slice(i+word.length));
}
function dueText(date){
  const d=new Date(date);
  if(d.getTime()<=Date.now())return '待复习';
  const same=d.toDateString()===new Date().toDateString();
  return (same?'今天':(d.getMonth()+1)+' 月 '+d.getDate()+' 日')+' '+d.toTimeString().slice(0,5);
}
async function save(card){
  await call('save',{word:card.word,card:JSON.stringify(card),due:String(card.due)});
  cards.set(card.word,card);badge();highlights();
}
function edit(card,newCard=false){
  dialog(newCard?'添加到生词本':'编辑词卡','<h3 class="english">'+esc(card.word)+'</h3>'+
    '<label>中文释义<textarea autofocus required id="definition" rows="4" maxlength="2200" placeholder="填入这句话里合适的意思">'+esc(card.meaning)+'</textarea></label>'+
    '<label>原句（选填）<textarea id="example" rows="3" maxlength="1400">'+esc(card.sentence)+'</textarea></label>','保存',async()=>{
      const meaning=$('definition').value.trim();
      if(!meaning)throw new Error('请填写中文释义。');
      await save({...card,meaning,sentence:$('example').value.trim()});
      if(view==='words')list();if(selected)entry();
      toast(newCard?'已加入生词本，可开始复习':'修改已保存');
    });
}
function remove(c){
  dialog('删除词卡？','<p>“'+esc(c.word)+'” 的释义、原句和复习记录将一起删除。</p>','删除',async()=>{
    await call('forget',{word:c.word});cards.delete(c.word);list();badge();highlights();
    if(selected)entry();
  },true);
}
const trail=[];
let cursor=-1,configured=false;
function syncTrail(){
  $('historyBack').disabled=cursor<=0;
  $('historyForward').disabled=cursor<0||cursor>=trail.length-1;
  $('historyBack').title=cursor>0?'返回 '+trail[cursor-1].raw+' (Alt + ←)':'返回上一个词';
  $('historyForward').title=cursor>=0&&cursor<trail.length-1?'前进到 '+trail[cursor+1].raw+' (Alt + →)':'前进';
}
function move(delta){
  const idx=cursor+delta;
  if(!trail[idx])return;
  if(selected)selected.top=$('entry').scrollTop;
  request++;cursor=idx;selected=trail[idx];
  $('query').value=selected.raw;
  entry();$('entry').scrollTop=selected.top||0;syncTrail();
}
$('historyBack').onclick=()=>move(-1);
$('historyForward').onclick=()=>move(1);
function keySettings(){
  dialog('DeepSeek 精查',
    '<p class="configState">'+icon(configured?'check':'options')+(configured?'本机已配置密钥':'尚未配置密钥')+'</p>'+
    '<div class="provider">DeepSeek 官方 <span>deepseek-flash</span></div>'+
    '<p>不填密钥也能查本地词典、收藏和复习。精查只在你确认后发送词条与选定原句，费用由你的 DeepSeek 账号承担。</p>'+
    '<div class="keyActions"><button type="button" id="getKey">获取密钥 ↗</button><button type="button" id="priceLink">官方价格 ↗</button></div>'+
    '<label class="newKey">'+(configured?'更换密钥':'填写密钥')+'<input type="password" id="apiKey" autocomplete="new-password" spellcheck="false" maxlength="164" placeholder="'+(configured?'留空保留现有密钥':'粘贴 DeepSeek API 密钥')+'"></label>'+
    '<div class="keyActions"><button type="button" class="outlined" id="testKey">测试连接</button><small id="testResult" role="status">仅查询模型列表，不发送文章。</small></div>'+
    '<p class="keyNote">保存后由当前 Windows 账户加密，仅存于本机。</p>'+
    (configured?'<label class="check"><input id="removeKey" type="checkbox">移除本机密钥</label>':''),
    '保存',async()=>{
      const val=$('apiKey').value.trim();
      if($('removeKey')?.checked||val){
        configured=await call('key',{value:$('removeKey')?.checked?'':val});
        if(selected)entry();
        toast(configured?'密钥已加密保存':'已移除本机密钥');
      }else if(!configured)throw new Error('请填写密钥，或点击取消。');
    });
  const input=$('apiKey'),test=$('testKey'),output=$('testResult');
  $('getKey').onclick=()=>call('helpPage',{page:'key'}).catch(e=>toast(e.message,true));
  $('priceLink').onclick=()=>call('helpPage',{page:'pricing'}).catch(e=>toast(e.message,true));
  input.oninput=()=>{output.textContent='仅查询模型列表，不发送文章。'};
  test.onclick=async()=>{
    const value=input.value.trim();
    test.disabled=true;output.textContent='正在连接…';
    try{
      const result=await call('testKey',{value});
      if(value===input.value.trim())output.textContent=result;
    }catch(e){if(value===input.value.trim())output.textContent=e.message}
    finally{test.disabled=false}
  };
  if($('removeKey'))$('removeKey').onchange=()=>{input.disabled=test.disabled=$('removeKey').checked};
  $('modal').addEventListener('close',()=>{if($('apiKey'))$('apiKey').value=''},{once:true});
}
$('aiSettings').onclick=keySettings;
function histories(){return JSON.parse(localStorage.getItem('recent')||'[]')}
function empty(){
  request++;selected=null;
  trail.length=0;cursor=-1;syncTrail();
  CSS.highlights.delete('active');$('query').value='';
  const recent=histories();
  $('entry').innerHTML='<div class="emptyDict">'+icon('dict')+'<b>查单词或词组</b><span>在文章里选词，或用 Ctrl + K 搜索</span></div>'+
    (recent.length?'<div class="line recentTitle">最近查过<button id="clearRecent">清空</button></div><div class="recent">'+recent.map(t=>'<button>'+esc(t)+'</button>').join('')+'</div>':'');
  if(recent.length){
    $('clearRecent').onclick=()=>{localStorage.removeItem('recent');empty()};
    document.querySelectorAll('.recent button').forEach(b=>b.onclick=()=>lookup(b.textContent));
  }
}
async function lookup(raw,origin={},linked=false){
  const text=raw.trim().replace(/\s+/g,' ');
  if(!text)return;
  const seq=++request;
  $('query').value=text;
  if(!origin.id&&!linked)CSS.highlights.delete('active');
  const [result,detail]=await Promise.all([
    call('lookup',{word:text}),
    call('cached',{word:text,sentence:origin.sentence||''}).catch(()=>null)
  ]);
  if(seq!==request)return;
  if(origin.id!=='example'||text!=='in the long run'){
    localStorage.setItem('recent',JSON.stringify([result.key,...histories().filter(w=>w!==result.key)].slice(0,10)));
  }
  const primary=result.root||result.exact||{word:result.key,sound:'',meaning:''};
  if(selected)selected.top=$('entry').scrollTop;
  if(origin.id&&!linked){trail.length=0;cursor=-1}
  else trail.splice(cursor+1);
  selected={...result,primary,origin,raw:text,detail,top:0};
  trail.push(selected);if(trail.length>35)trail.shift();cursor=trail.length-1;
  entry();$('entry').scrollTop=0;syncTrail();
}
async function explain(item){
  if(!configured){keySettings();return}
  if(item.busy)return;
  item.busy=true;item.error='';entry();
  try{
    const result=await call('explain',{word:item.raw,sentence:item.origin.sentence||''});
    if(result)item.detail=result;
  }catch(e){item.error=e.message}
  finally{
    item.busy=false;
    if(view==='billing')refreshBilling();
    if(selected===item){entry();if(item.detail)$('entry').scrollTop=0}
  }
}
// Split plain text into independent, keyboard-accessible links. Never inject returned HTML.
function inline(text,except=''){
  let last=0,out='';
  for(const m of text.matchAll(/[a-zA-Z]+(?:['’-][A-Za-z]+)*/g)){
    const word=m[0];
    if(word.toLowerCase()===except.toLowerCase()||(/^(n|v|vi|vt|int|pron|conj|det|a|adj|adv|prep|num|pl|abbr|aux)$/i.test(word)&&text[m.index+word.length]==='.'))continue;
    out+=esc(text.slice(last,m.index))+'<button type="button" class="inlineTerm" data-jump="'+esc(word)+'" title="查 '+esc(word)+'">'+esc(word)+'</button>';
    last=m.index+word.length;
  }
  return out+esc(text.slice(last));
}
function exampleText(text,word){
  const i=text.toLowerCase().indexOf(word.toLowerCase());
  return i<0?inline(text):inline(text.slice(0,i))+'<mark>'+esc(text.slice(i,i+word.length))+'</mark>'+inline(text.slice(i+word.length));
}
function related(rows,syn){
  if(!rows?.length)return '';
  return '<section class="dictSection '+(syn?'synonyms':'collocations')+'"><h3>'+(syn?'近义表达<span class="approx" title="按表达难度估算，非官方词表">难度参考</span>':'常用搭配')+'</h3>'+
    rows.map(([en,cn],i)=>'<div class="relatedRow">'+
      (syn?'<span class="level">'+['四级','六级','雅思'][i]+'</span>':'')+
      '<div class="relatedBody"><button class="jump" data-jump="'+esc(en)+'" title="查 '+esc(en)+'" lang="en">'+esc(en)+icon('jump')+'</button>'+
      '<div>'+inline(cn)+'</div></div></div>').join('')+'</section>';
}
function detailed(item){
  const {detail,raw,primary}=item,d=detail.answer;
  const isPhrase=phrase(raw);
  const local=primary.meaning;
  const others=isPhrase?'':'<section class="dictSection otherSenses"><h3>其他常见义</h3>'+
    (d.other.length?d.other.map(t=>'<div>'+inline(t,raw)+'</div>').join(''):'<div>'+(local?inline(local,raw):'未找到其他常见义')+'</div>')+'</section>';
  return '<section class="aiSense"><div class="line"><h3>'+(detail.context?'文中义':'常用义')+'</h3><small>'+icon('sparkle')+'DeepSeek'+(detail.cached?' · 已缓存':'')+'</small></div>'+
    '<p>'+inline(d.sense,raw)+'</p></section>'+others+related(d.syn,true)+(isPhrase?'':related(d.coll,false));
}

function entry(){
  const item=selected;
  const {primary,origin,key,exact,root,raw,detail,busy,error}=item;
  const c=cards.get(primary.word);
  const different=root&&root.word!==key;
  const context=origin.sentence||'';
  const extra=different&&exact&&exact.meaning!==primary.meaning;
  const isPhrase=phrase(raw);
  const local=primary.meaning;
  const meaning=detail?.answer.sense||local;
  const quote=context||c?.sentence;
  const quoteFrom=context?origin:c;
  const heading=isPhrase?inline(primary.word):esc(primary.word);
  const localText=(local?'<div class="definition">'+inline(local,primary.word)+'</div>':'')+
    (extra?'<details><summary>'+esc(key)+' 的词典释义</summary><div class="definition">'+inline(exact.meaning,raw)+'</div></details>':'');
  const ask='<div class="explainAction"><button id="explain" class="primary" '+(busy?'disabled':'')+'>'+
    icon('sparkle')+(busy?'正在精查…':!configured?'设置 DeepSeek':error?'重新精查':'DeepSeek 精查')+'</button>'+
    (error?'<p class="aiError" role="alert">'+esc(error)+'</p>':'<p>'+(busy?'可以继续阅读或查其他词':(context?'文中义':'常用义')+(isPhrase?' · 分级近义表达':' · 其他义 · 近义词 · 搭配'))+'</p>')+'</div>';
  $('entry').innerHTML='<div class="termTop"><div class="termKind">'+(isPhrase?'词组':'单词')+'</div>'+
    '<button id="keep" class="'+(c?'kept':'addTerm')+'" title="'+(c?'已在生词本，点击编辑':'加入生词本 (S)')+'">'+icon(c?'check':'bookmark')+(c?'已收藏':'收藏')+'</button></div>'+
    '<h1 class="english" lang="en">'+heading+'</h1>'+
    '<div class="pronunciation">'+(primary.sound?'<span class="phonetic" lang="en">/'+esc(primary.sound)+'/</span>':'')+
    (different?'<span class="variant">原文形式 · '+esc(key)+'</span>':'')+'</div>'+
    (detail?detailed(item):ask+(localText?'<section class="localDef"><h3>词典释义</h3>'+localText+'</section>':'<p class="muted notFound">本地词典未收录。可以精查，或点收藏手动填写释义。</p>'))+
    (c&&c.meaning!==meaning?'<section class="dictSection personal"><h3>我的释义</h3><div>'+inline(c.meaning,raw)+'</div>'+
      (detail?'<button class="link" id="useMeaning">用精查释义编辑词卡</button>':'')+'</section>':'')+
    (quote?'<section class="dictSection quote"><h3>'+(context?'原文例句':'收藏的例句')+'</h3><p lang="en">'+exampleText(quote,context?raw:c.raw)+'</p><small>'+esc(quoteFrom.title)+(quoteFrom.place?' · '+esc(quoteFrom.place):'')+'</small></section>':'')+
    (c&&context&&c.sentence!==context?'<button id="replace" class="link">改用这条例句</button>':'')+
    (detail&&localText?'<details class="dictSection moreLocal"><summary>查看本地词典</summary>'+localText+'</details>':'');
  if($('explain'))$('explain').onclick=()=>explain(item);
  if($('useMeaning'))$('useMeaning').onclick=()=>edit(context&&detail.context?{...c,...origin,raw,meaning}:{...c,meaning});
  $('keep').onclick=async e=>{
    if(c){edit(c);return}
    const card={word:primary.word,raw,sound:primary.sound,meaning,sentence:'',...origin,due:Date.now(),state:createEmptyCard(new Date())};
    if(!meaning){edit(card,true);return}
    e.currentTarget.disabled=true;
    try{await save(card);toast('已加入生词本，可开始复习')}
    finally{if(selected)entry()}
  };
  if($('replace'))$('replace').onclick=async()=>{
    await save({...c,...origin,raw});entry();toast('例句已更新');
  };
}
$('entry').addEventListener('click',e=>{
  const b=e.target.closest('[data-jump]');
  if(!b)return;
  const term=b.dataset.jump;
  let origin={};
  if(b.closest('.quote')&&selected?.origin.sentence)origin={...selected.origin};
  lookup(term,origin,true);
});
$('search').onsubmit=e=>{e.preventDefault();lookup($('query').value)};
function highlights(){
  CSS.highlights.delete('learned');
  if(!cards.size)return;
  const keys=new Set([...cards.values()].flatMap(c=>[c.word,c.raw.toLowerCase()]));
  const pat=[...keys].filter(Boolean).sort((a,b)=>b.length-a.length).map(t=>t.replace(/[.*+?^$()|[\]\\]/g,'\\$&')).join('|');
  if(!pat||pat.length>65000)return;
  const re=new RegExp('\\b(?:'+pat+')\\b','ig');
  const walker=document.createTreeWalker($('content'),NodeFilter.SHOW_TEXT);
  const highlight=new Highlight();
  for(let node=walker.nextNode();node;node=walker.nextNode()){
    for(const m of node.data.matchAll(re)){
      let range=new Range();range.setStart(node,m.index);range.setEnd(node,m.index+m[0].length);highlight.add(range);
    }
  }
  highlight.priority=0;CSS.highlights.set('learned',highlight);
}
function list(){
  const text=$('filter').value.trim().toLowerCase();
  const values=[...cards.values()].reverse().filter(c=>
    (filter==='all'||phrase(c.word)===(filter==='phrase'))&&
    (c.word+' '+c.raw+' '+c.meaning).toLowerCase().includes(text));
  $('export').disabled=cards.size===0;
  if(!values.length){
    $('wordList').innerHTML='<div class="zero">'+icon('bookmark')+'<h2>'+(cards.size?'没有匹配的词条':'把想记住的词收在这里')+'</h2><p>'+(cards.size?'试试换个关键词或分类。':'在阅读中选中单词或词组，再点「收藏」。')+'</p><button id="backRead" class="primary">去阅读</button></div>';
    $('backRead').onclick=()=>navigate('reader');return;
  }
  $('wordList').innerHTML=values.map((c,i)=>'<section class="row" data-card="'+i+'"><div class="wordCol"><h3 class="english">'+esc(c.word)+'</h3>'+
   '<span class="when">'+icon('clock')+dueText(c.due)+'</span></div><div class="details"><div class="gloss">'+esc(c.meaning)+'</div>'+
   (c.sentence?'<p>'+marked(c.sentence,c.raw)+'</p>':'')+
   (c.title&&allBooks().some(b=>b.id===c.id)?'<button class="link source" data-go="source">'+esc(c.title)+(c.place?' · '+esc(c.place):'')+icon('right')+'</button>':'')+
   '</div><div class="rowBtns"><button class="icon" data-go="edit" title="编辑">'+icon('edit')+'</button><button class="icon" data-go="delete" title="删除">'+icon('trash')+'</button></div></section>').join('');
  $('wordList').onclick=async e=>{
    const b=e.target.closest('[data-go]');if(!b)return;
    const c=values[+b.closest('.row').dataset.card];
    if(b.dataset.go==='delete')remove(c);
    if(b.dataset.go==='edit')edit(c);
    if(b.dataset.go==='source'){
      navigate('reader');showDict();await openBook(c.id,c.pos);
      const {id,title,place,pos,sentence}=c;
      lookup(c.raw,{id,title,place,pos,sentence});
    }
  };
}
$('filter').oninput=list;
$('filters').onclick=e=>{
  if(!e.target.dataset.type)return;
  filter=e.target.dataset.type;
  document.querySelectorAll('#filters button').forEach(b=>b.classList.toggle('on',b.dataset.type===filter));list();
};
$('export').onclick=async()=>{
  const field=s=>'"'+(/^\s*[=+@-]/.test(s??'')?"'":"")+String(s??'').replaceAll('"','""')+'"';
  const csv=[['单词或词组','释义','原句','来源'],...[...cards.values()].map(c=>[c.word,c.meaning,c.sentence,c.title])].map(row=>row.map(field).join(',')).join('\r\n');
  if(await call('export',{csv}))toast('已导出生词本');
};

const box=$('reviewBox');
function duration(due,now){
  const minutes=Math.max(1,Math.round((due-now)/60000));
  if(minutes<60)return minutes+' 分钟';
  if(minutes<1440)return Math.round(minutes/60)+' 小时';
  return Math.round(minutes/1440)+' 天';
}
function review(){
  const queue=dues();
  reviewCard=queue[0]||null;answers=null;badge();
  if(!reviewCard){
    const next=Math.min(...[...cards.values()].map(c=>c.due));
    box.innerHTML='<div class="zero">'+icon(cards.size?'check':'layers')+'<h1>'+(cards.size?'这一轮复习完成了':'暂时没有待复习的词')+
      '</h1><p>'+(cards.size?'下次复习时间为 '+dueText(next)+'。':'收藏一个单词或词组，就可以开始第一轮复习。')+'</p><button id="continue" class="primary">继续阅读'+icon('arrow')+'</button></div>';
    $('continue').onclick=()=>navigate('reader');return;
  }
  const c=reviewCard;
  box.innerHTML='<div class="line reviewHead"><h2>复习词卡</h2><span>剩余 '+queue.length+' 张</span></div>'+
    '<div class="flash"><div class="termType">'+(phrase(c.word)?'词组':'单词')+'</div><h1 class="english">'+esc(c.word)+'</h1>'+
    (c.sound?'<div class="phonetic">/'+esc(c.sound)+'/</div>':'')+
    (c.sentence?'<blockquote>'+marked(c.sentence,c.raw)+'</blockquote>':'')+
    '<div id="answer" hidden><div class="definition">'+esc(c.meaning)+'</div></div>'+
    '<button id="reveal" class="primary">显示释义 <kbd>空格</kbd></button><div id="ratings" hidden></div></div>';
  $('reveal').onclick=()=>{
    $('answer').hidden=false;$('reveal').hidden=true;
    const now=new Date();answers=schedule.repeat(c.state,now);
    $('ratings').hidden=false;
    $('ratings').innerHTML=['忘记','困难','记得','简单'].map((t,i)=>'<button data-grade="'+(i+1)+'">'+t+'<small>'+duration(answers[i+1].card.due,now)+'</small></button>').join('');
    $('ratings').onclick=e=>rate(+e.target.closest('button')?.dataset.grade);
  };
}
async function rate(grade){
  if(!grade||!answers)return;
  const state=answers[grade].card,c=reviewCard;
  const previous=answers;answers=null;
  try{
    await save({...c,state,due:state.due.getTime()});review();
  }catch(e){answers=previous;throw e}
}
function setTime(v){
  time=v;$('reminder').querySelector('span').textContent=v||'复习提醒';
  $('reminder').classList.toggle('on',!!v);
}
$('reminder').onclick=()=>{
  dialog('每日复习提醒','<label class="check"><input type="checkbox" id="enabled" '+(time?'checked':'')+'>每天在指定时间提醒我</label>'+
    '<input id="when" type="time" required value="'+(time||'20:30')+'">'+
    '<p>开启后在 Windows 任务计划程序中添加每日提醒。电脑开机且已登录时，即使关闭窗口，有到期词卡也能收到提示。取消勾选并保存即可移除。</p>','保存',async()=>{
      const v=$('enabled').checked?$('when').value:'';
      setTime(await call('time',{value:v}));toast(v?'已设置每日 '+v+' 提醒':'提醒已关闭');
    });
  $('when').disabled=!time;$('enabled').onchange=()=>$('when').disabled=!$('enabled').checked;
};
document.addEventListener('keydown',e=>{
  if($('modal').open)return;
  if(e.ctrlKey&&e.key.toLowerCase()==='k'){
    e.preventDefault();navigate('reader');showDict();$('query').focus();$('query').select();return;
  }
  if(view==='reader'&&e.altKey&&['ArrowLeft','ArrowRight'].includes(e.key)){
    e.preventDefault();showDict();move(e.key==='ArrowLeft'?-1:1);return;
  }
  if(e.target.closest('input,textarea,select'))return;
  if(view==='reader'){
    if(e.key==='Escape'){$('reader').classList.add('noDict');getSelection().removeAllRanges()}
    if(!e.ctrlKey&&!e.altKey&&e.key.toLowerCase()==='s'&&selected&&!cards.has(selected.primary.word))$('keep').click();
    if(!$('paging').hidden&&['ArrowRight','ArrowLeft'].includes(e.key))$(e.key==='ArrowRight'?'next':'prev').click();
  }
  if(view==='review'&&reviewCard&&!e.repeat){
    if(e.code==='Space'&&!answers){e.preventDefault();$('reveal')?.click()}
    if(/^[1-4]$/.test(e.key)&&answers)rate(+e.key);
  }
});
setInterval(()=>{
  badge();if(view==='review'&&!reviewCard&&dues().length)review();
},15000);
async function main(){
  const data=await call('start');
  configured=await call('aiStatus');
  for(const s of data.cards.reverse()){const c=JSON.parse(s);cards.set(c.word,c)}
  badge();setTime(data.time);
  await setup(data,{read:()=>navigate('reader'),lookup,reset:empty,draw:highlights});
  if(location.search==='?review')navigate('review');
  window.chrome.webview.addEventListener('message',e=>{if(e.data.review)navigate('review')});
  if(!localStorage.getItem('welcome1')&&!location.search&&!data.books.length&&!configured){
    dialog('欢迎使用拾词',
      '<p>先试读一段英文。双击单词或拖选短语，按 S 收藏。到期词卡会出现在「复习」里。</p>'+
      '<p>你也可以拖入 Word、PDF 或 TXT。文档与学习记录保留在本机。</p>'+
      '<p>右侧滑杆可设置自己的 DeepSeek 密钥。左侧「来源」可开启每日外刊。两项联网功能都可以跳过。</p>',
      '开始阅读',async()=>{});
    $('modal').addEventListener('close',()=>localStorage.setItem('welcome1','1'),{once:true});
  }
  document.body.dataset.ready='true';
}
main().catch(e=>toast('无法载入学习数据。'+e.message,true));

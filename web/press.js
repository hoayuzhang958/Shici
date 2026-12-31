import {$,esc,icon,call,toast,dialog} from './ui.js';

let hooks,item=null,pending=false,checked='',lastManual=false,activeId='';
const labels={NASA:'NASA · 科学与探索',TIME:'TIME',SciAm:'Scientific American',Economist:'The Economist',Guardian:'The Guardian'};
let sources=localStorage.getItem('editionSources')||'';
function options(){
  const checks=Object.entries(labels).map(([code,label])=>'<label class="check"><input type="checkbox" name="source" value="'+code+'" '+(sources.split(',').includes(code)?'checked':'')+'>'+label+'</label>');
  dialog('每日外刊来源',
    checks[0]+'<p>从官方 RSS 选文，保留出处并生成个人阅读 PDF。</p><hr>'+
    '<p>以下媒体可能限制自动访问、保存及 AI 使用。仅在已获相应许可时勾选，订阅本身未必包含这些权限。</p>'+
    checks.slice(1).join('')+'<small>全部取消即可关闭自动获取。已保存的资料会保留。</small>',
    '保存',async()=>{
      sources=[...document.querySelectorAll('input[name=source]:checked')].map(x=>x.value).join(',');
      localStorage.setItem('editionSources',sources);
      refresh();
    });
}
const today=()=>new Date(Date.now()+8*3600000).toISOString().slice(0,10);
export const issueId=()=>activeId;
export function highlightIssue(id){
  $('issue').classList.toggle('active',!!id&&id===activeId);
}
function note(message){
  $('issueNote').textContent=message;
  $('issueNote').hidden=!message;
}
function paint(){
  $('issue').hidden=!item;
  $('issueTitle').textContent=item&&item.day!==today()?'最近外刊':'今日外刊';
  $('pressOptions').disabled=pending;
  $('swapIssue').hidden=!sources;
  $('swapIssue').disabled=pending;
  $('swapIssue').querySelector('span').textContent=pending?'查找中':!item||item.day!==today()?'重试':'换一篇';
  $('press').setAttribute('aria-busy',String(pending));
  if(!item)return;
  $('issueName').textContent=item.title;
  $('issueSource').textContent=item.source;
  $('issueInfo').textContent=item.date.replaceAll('-','.')+'   ·   '+item.words.toLocaleString('zh-CN')+' 词';
  $('issue').title=item.title;
  $('issueShortcut').title=item.title;
}
async function refresh(manual=false){
  if(pending)return;
  if(!sources){paint();note('点「来源」开启每日选文与 PDF 归档。');return}
  checked=today();
  const change=manual&&item?.day===checked;
  const initial=hooks.current()?.id;
  pending=true;
  lastManual=manual;
  paint();note(item?'':'正在查找可读的外刊…');
  let open=null;
  try{
    const result=await call('edition',{sources,mode:change?'next':'today'});
    if(result.book){
      item=result.book;
      activeId=item.id;
      hooks.update(item);
    }
    if(result.status==='unavailable'){
      note(item?.day===today()?'暂无更多合格文章':item?'更新未成功，已保留上次外刊':'暂未找到合格文章，请稍后重试');
    }else{
      note('');
      if(manual&&item&&hooks.current()?.id===initial&&!$('reader').hidden&&!$('modal').open)open=item.id;
      if(manual&&item)toast('新外刊已保存到「材料」');
    }
  }catch(e){
    note(e.message||'外刊更新失败，请稍后重试');
  }finally{
    pending=false;paint();
  }
  if(open)await hooks.open(open);
}

export async function initPress(previous,h){
  hooks=h;
  $('pressOptions').onclick=options;
  activeId=previous||'';
  $('issue').onclick=()=>item&&hooks.open(item.id);
  $('swapIssue').onclick=()=>refresh(true);
  $('issueShortcut').onclick=()=>{
    if(item)hooks.open(item.id);
    else if(!sources)options();
    else if(!pending)refresh(true);
    else toast('正在查找今日外刊…');
  };
  if(activeId){
    try{
      const old=JSON.parse(await call('read',{id:activeId}));
      if(old){item={...old,id:activeId};paint();hooks.update(null)}
    }catch{activeId=''}
  }
  refresh();
  const checkDay=()=>{if(!document.hidden&&checked!==today())refresh()};
  setInterval(checkDay,60000);
  window.addEventListener('focus',checkDay);
  document.addEventListener('visibilitychange',checkDay);
  window.addEventListener('online',()=>{if(item?.day!==today()&&!lastManual)refresh()});
}

export function articleHTML(a){
  const meta=[a.byline,a.date,a.words.toLocaleString('zh-CN')+' 词'].filter(Boolean).map(esc).join(' · ');
  return '<div class="issueBanner"><span>'+esc(a.source)+'</span>'+
    '<div><button id="sourcePage" title="在浏览器中打开原文">原文'+icon('jump')+'</button>'+
    '<button id="locatePdf" title="在材料文件夹里选中这份 PDF">'+icon('folder')+'定位 PDF</button></div></div>'+
    '<h1>'+esc(a.title)+'</h1><div class="byline">'+meta+'</div>'+
    a.blocks.map(b=>b.kind==='h2'?'<h2>'+esc(b.text)+'</h2>':
      '<p'+(b.kind==='li'?' class="itemParagraph"':'')+'>'+esc(b.text)+'</p>').join('');
}
export function bindArticle(id){
  $('sourcePage').onclick=()=>call('editionSource',{id});
  $('locatePdf').onclick=()=>call('editionFile',{id});
}

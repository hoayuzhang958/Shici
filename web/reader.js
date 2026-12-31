import './pdf-compat.js';
import {$,esc,icon,call,toast,dialog} from './ui.js';
import {initPress,issueId,highlightIssue,articleHTML,bindArticle} from './press.js';
const sample={id:'example',title:'A Walk Before Work',kind:'demo',pos:'{}'};
const starter='<h1>A Walk Before Work</h1>'+
 '<p>Last spring, I started leaving home ten minutes earlier. Instead of walking straight to the station, I took a longer route through a small park.</p>'+
 '<p>At first, it felt like a waste of time. But in the long run, those extra minutes made a difference. I arrived at work with a clear head.</p>'+
 '<p>One morning, I noticed a man sitting on a bench with a notebook. He was drawing the same tree every day. When I asked him why, he smiled and said, “It’s never quite the same tree.”</p>'+
 '<p>Now I try to spot one small change on each walk. Today it was a pale green leaf, still folded in half.</p>';
const content=$('content'),scroll=$('scroll');
let books=[],book=null,pdf,engine,position={},loadId=0,drawId=0,spool,resizeTimer,ready=false,handlers;
const pages=$('paging'),sel=$('chapters');
export const current=()=>book;
export const allBooks=()=>[...books,sample];
const delay=()=>new Promise(r=>requestAnimationFrame(r));
export function spot(){
  return {...position,answers:!!$('answers')?.open,y:scroll.scrollTop,ratio:scroll.scrollTop/Math.max(1,scroll.scrollHeight-scroll.clientHeight)};
}
export function flush(){
  clearTimeout(spool);
  if(!ready||!book||$('reader').hidden)return;
  book.pos=JSON.stringify(spot());
  return call('position',{id:book.id,pos:book.pos});
}
window.flushPosition=flush;
function later(){clearTimeout(spool);if(ready)spool=setTimeout(flush,350)}
function list(){
  highlightIssue(book?.id);
  $('books').innerHTML=allBooks().filter(b=>b.id!==issueId()).map(b=>'<div class="book '+(b.id===book?.id?'active':'')+'">'+
    '<button class="openBook" data-id="'+b.id+'" title="'+esc(b.title)+'">'+
    '<span class="doc '+b.kind+'">'+(b===sample?icon('book'):b.kind==='edition'?icon('news'):b.kind==='docx'?'W':b.kind==='pdf'?'PDF':'T')+'</span>'+
    '<span class="docname">'+esc(b===sample?'阅读示例':b.title)+'</span></button>'+
    (b===sample?'':'<button class="icon remove" data-remove="'+b.id+'" title="从书架移除">'+icon('trash')+'</button>')+'</div>').join('');
}
function setTitle(){
  $('booktitle').textContent=book===sample?'阅读示例':book.title;
  $('booktitle').title=book.title;
}
function docx(text){
  const blocks=JSON.parse(text);
  let answers=false,chapter=0;
  const chapters=['<option value="">回到开头</option>'];
  let body='';
  for(const b of blocks){
    if(b.type==='table'){
      body+='<div class="table"><table>'+b.rows.map(row=>'<tr>'+row.map(cell=>'<td>'+esc(cell)+'</td>').join('')+'</tr>').join('')+'</table></div>';
      continue;
    }
    if(b.type==='h'){
      if(!answers&&/^参考答案/.test(b.text)){
        body+='<details id="answers"><summary>查看参考答案</summary>';answers=true;
      }
      chapter++;
      chapters.push('<option value="'+chapter+'">'+esc(b.text.slice(0,32))+'</option>');
      body+='<h2 data-part="'+chapter+'">'+esc(b.text)+'</h2>';
    }else body+='<p>'+esc(b.text)+'</p>';
  }
  sel.innerHTML=chapters.join('');sel.hidden=chapter<1;
  return body+(answers?'</details>':'');
}
function updateChapter(){
  if(sel.hidden)return;
  const y=scroll.getBoundingClientRect().top+90;
  let idx='';
  for(const h of content.querySelectorAll('h2[data-part]')){
    if(h.offsetHeight===0)continue;
    if(h.getBoundingClientRect().top<=y)idx=h.dataset.part;else break;
  }
  sel.value=idx;
}
sel.onchange=()=>{
  if(!sel.value){scroll.scrollTop=0;return}
  const h=content.querySelector('[data-part="'+sel.value+'"]');
  if(h.closest('details'))h.closest('details').open=true;
  h.scrollIntoView({block:'start'});scroll.focus({preventScroll:true});
};
function restore(pos){
  scroll.scrollTop=pos.ratio===undefined?(pos.y||0):pos.ratio*(scroll.scrollHeight-scroll.clientHeight);
}
export async function openBook(id,anchor=null){
  const next=allBooks().find(b=>b.id===id)||books[0]||sample;
  flush();
  if(innerWidth<1040)$('reader').classList.add('closed');
  $('toast').hidden=true;
  const seq=++loadId;
  ready=false;drawId++;clearTimeout(resizeTimer);
  if(pdf){pdf.destroy().catch(()=>{});pdf=null}
  book=next;
  position={page:1,zoom:1,font:20,...JSON.parse(book.pos),...anchor};
  const start={...position};
  handlers.reset();
  list();setTitle();
  sel.hidden=pages.hidden=true;
  const isPdf=book.kind==='pdf';
  scroll.classList.toggle('pdf',isPdf);
  content.className=book.kind;
  content.style.fontSize=position.font+'px';
  content.innerHTML='<div class="note">正在打开…</div>';
  scroll.scrollTop=0;
  try{
    if(isPdf){
      if(!engine){
        engine=await import('./lib/pdf.min.js');
        engine.GlobalWorkerOptions.workerSrc=new URL('./pdf-worker.js',import.meta.url).href;
      }
      if(seq!==loadId)return;
      const base=new URL('./lib/',import.meta.url).href;
      const task=engine.getDocument({url:'https://books.example/'+id+'.pdf',cMapUrl:base+'cmaps/',cMapPacked:true,
        standardFontDataUrl:base+'standard_fonts/',wasmUrl:base+'wasm/',iccUrl:base+'iccs/',isEvalSupported:false});
      const doc=await task.promise;
      if(seq!==loadId){doc.destroy();return}
      pdf=doc;pages.hidden=false;
      await renderPage(position.page,start);
      return;
    }
    const body=book===sample?'':await call('read',{id:book.id});
    if(seq!==loadId)return;
    content.innerHTML=book===sample?starter:book.kind==='docx'?docx(body):book.kind==='edition'?articleHTML(JSON.parse(body)):
      '<h1>'+esc(book.title)+'</h1>'+body.split(/\r?\n/).filter(t=>t.trim()).map(t=>'<p>'+esc(t)+'</p>').join('');
    if(book.kind==='edition')bindArticle(book.id);
    if(start.answers&&$('answers'))$('answers').open=true;
    await delay();if(seq!==loadId)return;
    restore(start);
    ready=true;updateChapter();later();
    handlers.draw();
    if(book===sample&&!anchor){
      const node=content.querySelectorAll('p')[1].firstChild;
      const range=new Range(),s=node.data.indexOf('in the long run');
      range.setStart(node,s);range.setEnd(node,s+15);selectRange(range,true);
    }
  }catch(e){
    if(seq!==loadId)return;
    const why=e.name==='PasswordException'?'请先在原软件中保存一份可打开的无密码副本。':e.message;
    content.innerHTML='<div class="note">无法打开文档<br>'+esc(why)+'</div>';
  }
}
let renderedWidth=0;
async function renderPage(no,pos={}){
  if(!pdf||$('reader').hidden)return;
  const job=++drawId;
  ready=false;
  no=Math.min(pdf.numPages,Math.max(1,Number.parseInt(no)||1));
  if(no!==position.page)handlers.reset();
  position.page=no;
  $('pageNo').value=no;$('total').textContent='/ '+pdf.numPages;
  $('prev').disabled=no===1;$('next').disabled=no===pdf.numPages;
  try{
    const page=await pdf.getPage(no);
    if(job!==drawId)return;
    renderedWidth=scroll.clientWidth;
    const base=page.getViewport({scale:1});
    const scale=Math.max(.4,(renderedWidth-34)/base.width)*position.zoom;
    const viewport=page.getViewport({scale});
    const frame=document.createElement('div');
    frame.className='pdfPage';
    frame.style.width=viewport.width+'px';frame.style.height=viewport.height+'px';
    frame.style.setProperty('--total-scale-factor',String(scale*page.userUnit));
    const canvas=document.createElement('canvas'),layer=document.createElement('div');
    layer.className='textLayer';
    const dpr=Math.min(Math.max(1.6,devicePixelRatio),Math.sqrt(12200000/(viewport.width*viewport.height)));
    canvas.width=Math.floor(viewport.width*dpr);canvas.height=Math.floor(viewport.height*dpr);
    const drawing=page.render({canvasContext:canvas.getContext('2d'),viewport,transform:[dpr,0,0,dpr,0,0]});
    await drawing.promise;
    if(job!==drawId)return;
    frame.append(canvas,layer);content.replaceChildren(frame);
    const textLayer=new engine.TextLayer({textContentSource:page.streamTextContent(),container:layer,viewport});
    await textLayer.render();
    if(job!==drawId)return;
    if(!layer.textContent.trim()){
      const note=document.createElement('div');note.className='scan';
      note.textContent='本页没有可选文字，可在词典手动查词。';content.prepend(note);
    }
    restore(pos);ready=true;later();handlers.draw();
  }catch(e){
    if(job===drawId)content.innerHTML='<div class="note">本页显示失败，试试下一页。<br>'+esc(e.message)+'</div>';
  }
}
function adjust(inc){
  const old=spot();
  if(pdf){position.zoom=Math.max(.7,Math.min(2.5,position.zoom+inc*.15));renderPage(position.page,old)}
  else{position.font=Math.min(34,Math.max(14,position.font+inc*2));content.style.fontSize=position.font+'px';restore(old);later()}
}
new ResizeObserver(()=>{
  clearTimeout(resizeTimer);
  if(pdf&&ready&&scroll.clientWidth&&Math.abs(renderedWidth-scroll.clientWidth)>2)
    resizeTimer=setTimeout(()=>renderPage(position.page,spot()),120);
}).observe(scroll);
scroll.addEventListener('scroll',()=>{if(ready){updateChapter();later()}});
$('more').onclick=()=>adjust(1);$('less').onclick=()=>adjust(-1);
$('prev').onclick=()=>renderPage(position.page-1);
$('next').onclick=()=>renderPage(position.page+1);
$('pageNo').onchange=e=>renderPage(e.target.value);
$('pageNo').onkeydown=e=>{if(e.key==='Enter')e.target.blur()};
const compact=matchMedia('(max-width:1039px)');
let autoFold=false;
compact.addEventListener('change',e=>{
  if(e.matches){autoFold=!$('reader').classList.contains('closed');$('reader').classList.add('closed')}
  else if(autoFold){$('reader').classList.remove('closed');autoFold=false}
});
$('fold').onclick=()=>{
  autoFold=false;
  const page=$('reader');
  page.classList.toggle('closed');
  if(compact.matches&&!page.classList.contains('closed'))page.classList.add('noDict');
};
$('hideDict').onclick=()=>$('reader').classList.add('noDict');
$('rightToggle').onclick=()=>showDict();
export function showDict(){
  $('reader').classList.remove('noDict');
  if(window.innerWidth<1040)$('reader').classList.add('closed');
}

function sentence(range,word){
  const el=range.startContainer.parentElement;
  const block=el.closest('p,td,h2,h1,span');
  if(!block)return '';
  let text=block.textContent;
  const before=range.cloneRange();before.selectNodeContents(block);
  before.setEnd(range.startContainer,range.startOffset);
  let target=before.toString().length;
  if(el.closest('.textLayer')){
    // Only use nearby lines in the same PDF column as the selection.
    const rect=block.getBoundingClientRect();
    const parts=[...content.querySelectorAll('.textLayer span')].filter(n=>n.childElementCount===0&&n.textContent.trim());
    const index=parts.indexOf(block);
    function neighbor(dir){
      let last=rect;const strings=[];
      for(let i=index+dir;i>=0&&i<parts.length&&strings.length<6;i+=dir){
        const r=parts[i].getBoundingClientRect();
        if(Math.abs(r.top-last.top)>Math.max(last.height,r.height)*1.85)break;
        if(r.right<last.left-12||r.left>last.right+12)break;
        const line=parts[i].textContent.trim();
        if(/[\u3400-\u9fff]|^(?:passage|questions?|reading passage|section)\s*\d+|^\d{1,3}\.\s/i.test(line))break;
        if(Math.abs(r.top-last.top)>r.height*.7&&Math.abs(r.height-rect.height)>rect.height*.2)break;
        strings.push(line);last=r;
      }
      return (dir===1?strings:strings.reverse()).join(' ');
    }
    const prefix=neighbor(-1)+' ';
    target+=prefix.length;text=prefix+text+' '+neighbor(1);
  }
  // A period in a name or initialism, as in "the U.S. face", isn't a sentence end.
  const separator=/(?<=[.!?。！？])(?<!\b(?:Mr|Mrs|Ms|Dr|Prof|St|e\.g|i\.e)\.)(?<!\b[A-Z]\.[A-Z]\.(?=\s+[a-z]))\s+/;
  const prev=text.slice(0,target).split(separator).pop();
  const rest=text.slice(target).split(separator)[0];
  const result=(prev.slice(-245)+rest.slice(0,350)).replace(/\s+/g,' ').trim();
  return result.toLowerCase().includes(word.toLowerCase())?result:'';
}
function selectRange(range,initial=false){
  const raw=initial?range.toString():getSelection().toString();
  const word=raw.replace(/\s+/g,' ').trim().replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g,'');
  if(!word)return;
  if(word.length>150||word.split(/\s+/).length>12){toast('请选中一个英文单词或短语');return}
  CSS.highlights.set('active',new Highlight(range.cloneRange()));
  if(!initial)showDict();
  const place=pdf?'第 '+position.page+' 页':book.kind==='edition'?content.querySelector('.issueBanner span')?.textContent:!sel.hidden&&sel.value?sel.selectedOptions[0].textContent:'';
  handlers.lookup(word,{sentence:sentence(range,word),id:book.id,title:book.title,pos:spot(),place:place||''});
}
content.addEventListener('mouseup',()=>{
  setTimeout(()=>{
    const s=getSelection();
    if(!s.isCollapsed&&s.rangeCount&&content.contains(s.anchorNode)&&content.contains(s.focusNode))
      selectRange(s.getRangeAt(0));
  },5);
});
async function reload(items){
  if(!items.length)return;
  const res=await call('start');books=res.books;list();
  const ok=items.find(x=>x.id),bad=items.find(x=>x.error);
  if(ok){handlers.read();await openBook(ok.id)}
  if(bad)toast(bad.error,true);else if(ok?.exists)toast('书架里已有这份材料，已打开');
}
function paste(value=''){
  dialog('粘贴文本','<label>标题（选填）<input maxlength="100" id="pasteTitle" placeholder="留空时取第一行"></label><label>英文正文<textarea id="pasteText" rows="10" required placeholder="将 Word 或网页中的英文粘贴到这里"></textarea></label>','开始阅读',async()=>{
    const text=$('pasteText').value.trim();
    if(!text)throw new Error('请先粘贴英文。');
    const title=$('pasteTitle').value.trim()||text.split(/\r?\n/)[0].slice(0,45);
    await reload([await call('paste',{title,text})]);
  });
  $('pasteText').value=value;$('pasteText').focus();
}
$('paste').onclick=()=>paste();
document.addEventListener('paste',e=>{
  if($('reader').hidden||$('modal').open||e.target.closest('input,textarea'))return;
  const text=e.clipboardData.getData('text/plain');
  if(text){e.preventDefault();paste(text)}
});
async function add(files){
  const b=$('pick');if(b.disabled)return;
  b.disabled=true;
  try{await reload(files?await call('drop',{},files):await call('pick'))}
  finally{b.disabled=false}
}
$('pick').onclick=()=>add();
let depth=0;
for(const name of ['dragenter','dragover','dragleave','drop'])document.addEventListener(name,e=>{
  e.preventDefault();
  if(name==='dragleave'){$('drop').hidden=--depth<=0;return}
  if(!$('modal').open&&e.dataTransfer.types.includes('Files')){
    if(name==='dragenter'){depth=Math.max(0,depth)+1;$('drop').hidden=false}
    if(name==='dragover')e.dataTransfer.dropEffect='copy';
    if(name==='drop'){depth=0;$('drop').hidden=true;add([...e.dataTransfer.files])}
  }else if(name==='drop'&&!$('modal').open&&!e.target.closest('textarea,input')&&getSelection().isCollapsed){
    const text=e.dataTransfer.getData('text/plain').trim();
    if(text)paste(text);
  }
});
$('books').onclick=e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.id)return openBook(b.dataset.id);
  const obj=books.find(o=>o.id===b.dataset.remove);
  if(!obj)return;
  dialog('从书架移除？','<p>'+esc(obj.title)+'</p><p>移除阅读副本和进度。原始文件、已收藏的单词和例句会保留。</p>','移除',async()=>{
    await call('remove',{id:obj.id});
    books=books.filter(o=>o.id!==obj.id);list();
    if(book?.id===obj.id)await openBook(books[0]?.id||sample.id);
  },true);
};
export async function setup(data,callbacks){
  handlers=callbacks;books=data.books;
  if(innerWidth<1040)$('reader').classList.add('closed');
  await openBook(data.last||books[0]?.id||sample.id);
  initPress(data.edition,{
    current,open:openBook,
    update(item){
      if(item){
        const existing=books.find(b=>b.id===item.id);
        if(existing)Object.assign(existing,{title:item.title});
        else books.unshift(item);
      }
      list();
    }
  });
}

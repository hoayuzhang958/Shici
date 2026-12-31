const paths={
 news:'M5 20H3a1 1 0 0 1-1-1V8h4m0 10V4h16v14q0 2-2 2H4q2 0 2-2ZM10 8h4v4h-4zm7 0h2m-2 4h2m-9 4h9',
 refresh:'M20 10a8 8 0 0 0-13.7-4L4 8m0 0h5m-5 0V3M4 14a8 8 0 0 0 13.7 4l2.3-2m0 0h-5m5 0v5',
 folder:'M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 10h18',
 book:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
 bookmark:'M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1Z',
 layers:'m12 3 10 5-10 5L2 8z M2 12l10 5 10-5M2 16l10 5 10-5',
 bell:'M18 9a6 6 0 1 0-12 0c0 5-2 6-3 8h18c-1-2-3-3-3-8M10 20q2 3 4 0',
 plus:'M5 12h14M12 5v14',
 paste:'M8 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2 M8 3h8v4H8z M8 12h8 M8 16h5',
 upload:'M8 17H6a4 4 0 0 1-.7-7.9A7 7 0 0 1 19 8a4.6 4.6 0 0 1-.4 9H16 M12 21V10m-3 3 3-3 3 3',
 rail:'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2M9 4v16',
 dict:'M6 3h13v18H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2M4 19q0-2 2-2h13M9 13l3-7 3 7M10 11h4',
 left:'m15 6-6 6 6 6',right:'m9 6 6 6-6 6',close:'M6 6l12 12M18 6 6 18',
 options:'M4 7h4m5 0h7M4 17h8m5 0h3M8 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M12 17a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0',
 sparkle:'M11 4c1.2 6 2.1 7 8 8-5.9 1-6.8 2-8 8-1.2-6-2.1-7-8-8 5.9-1 6.8-2 8-8ZM19 2v5m-2.5-2.5h5',
 jump:'M6 18 18 6M7 6h11v11',
 search:'M17.5 10.5a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM16 16l5 5',
 enter:'M20 5v8a1 1 0 0 1-1 1H4m5-5-5 5 5 5',
 download:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
 check:'M4 12l5 5L20 6',
 arrow:'M4 12h16M14 6l6 6-6 6',
 edit:'m4 15 11-11a2 2 0 0 1 3 0l2 2a2 2 0 0 1 0 3L9 20l-6 1zM14 5l5 5',
 trash:'M3 6h18M6 6l1 14h10l1-14M9 6V3h6v3m-5 4v6m4-6v6',
 file:'M5 3h9l5 5v13H5z M14 3v6h5M9 13h6m-6 4h4',
 clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2',
 meter:'M4 20V12h3v8zM10.5 20V4h3v16zM17 20V8h3v12z',
};
export const $=id=>document.getElementById(id);
export const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const icon=n=>'<svg class="glyph" aria-hidden="true" viewBox="0 0 24 24"><path d="'+paths[n]+'"/></svg>';
document.querySelectorAll('i[data-i]').forEach(e=>e.outerHTML=icon(e.dataset.i));
document.querySelectorAll('button[title]').forEach(b=>{if(!b.textContent.trim())b.setAttribute('aria-label',b.title)});
let timer;
export function toast(msg,long=false){
  clearTimeout(timer);$('toast').textContent=msg;$('toast').hidden=false;
  timer=setTimeout(()=>$('toast').hidden=true,long?6200:2600);
}
window.addEventListener('unhandledrejection',e=>{console.error(e.reason);toast(e.reason?.message||String(e.reason),true)});
export function dialog(title,body,action,run,danger=false){
  $('dialogTitle').textContent=title;$('dialogBody').innerHTML=body;
  $('ok').textContent=action;$('ok').classList.toggle('danger',danger);
  $('ok').disabled=false;$('dialogError').textContent='';
  $('modalForm').onsubmit=async e=>{
    e.preventDefault();
    if($('ok').disabled)return;
    $('ok').disabled=true;
    try{await run();$('modal').close()}catch(err){$('dialogError').textContent=err.message}
    finally{$('ok').disabled=false}
  };
  $('modal').setAttribute('aria-labelledby','dialogTitle');
  $('modal').showModal();
  $('dialogBody').querySelector('[autofocus],textarea,input')?.focus();
}
document.querySelectorAll('.cancel').forEach(b=>b.onclick=()=>$('modal').close());
const waiting=new Map();
let seq=0;
export function call(op,params={},files=null){
  const token=String(++seq);
  return new Promise((resolve,reject)=>{
    const payload=JSON.stringify({token,op,...params});
    waiting.set(token,{resolve,reject});
    try{
      if(files)chrome.webview.postMessageWithAdditionalObjects(payload,files);
      else chrome.webview.postMessage(payload);
    }catch(err){waiting.delete(token);reject(err)}
  });
}
window.chrome.webview.addEventListener('message',({data})=>{
  const cb=waiting.get(data.token);
  if(!cb)return;
  waiting.delete(data.token);
  if(data.error)cb.reject(new Error(data.error));else cb.resolve(data.data);
});

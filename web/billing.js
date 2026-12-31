import {$,esc,call,toast,dialog} from './ui.js';

let period='day',version=0,limits;
const digits=x=>Number(x).toLocaleString('zh-CN');
const yuan=x=>(Number(x)/1e8).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:8});
const money=x=>'¥'+yuan(x);
const label=d=>Number(d.slice(5,7))+' 月 '+Number(d.slice(8))+' 日';
const pair=(name,value)=>'<div class="line billPair"><span>'+name+'</span><b>'+value+'</b></div>';
const total=(rows,key)=>rows.reduce((a,r)=>a+Number(r[key]),0);

function chart(data){
  const hourly=period==='day';
  const bars=Array.from({length:hourly?24:data.count},(_,i)=>{
    const date=new Date(Date.parse(data.start)+i*86400000).toISOString().slice(0,10);
    const slot=hourly?String(i):date;
    const cost=total(data.rows.filter(r=>r.slot===slot),'cost');
    const tag=hourly?String(i).padStart(2,'0')+':00':Number(date.slice(5,7))+'/'+Number(date.slice(8));
    const visible=hourly?i%4===0:data.count<=9||i%Math.ceil(data.count/7)===0;
    return {tag,cost,visible};
  });
  const max=Math.max(...bars.map(b=>b.cost));
  if(!max)return '<div class="noCost">'+(total(data.rows,'cached')?'这段时间仅有本地缓存或未计费记录':'这段时间暂无已记录费用')+'</div>';
  return '<div class="billChart" role="group" aria-label="费用趋势">'+bars.map(b=>{
    const text=b.tag+'  '+money(b.cost);
    return '<button class="billBar" aria-label="'+esc(text)+'" title="'+esc(text)+'" data-info="'+esc(text)+'">'+
      '<i style="height:'+100*b.cost/max+'%;min-height:'+(b.cost?3:0)+'px"></i><small>'+(b.visible?b.tag:'')+'</small></button>';
  }).join('')+'</div>';
}
function breakdown(rows,amount){
  return [['word','单词精查'],['phrase','短语精查']].map(([kind,name])=>{
    const items=rows.filter(r=>r.kind===kind),cost=total(items,'cost');
    return '<div class="billSplit"><div class="line"><span>'+name+'<small>'+digits(total(items,'calls'))+' 次</small></span><b>'+money(cost)+'</b></div>'+
      '<div class="billTrack"><i style="width:'+(amount?100*cost/amount:0)+'%"></i></div></div>';
  }).join('');
}
function render(data){
  limits=data.limits;
  const sum=k=>total(data.rows,k),amount=sum('cost'),input=sum('hits')+sum('misses');
  const dates=data.count===1?label(data.today):label(data.start)+' – '+label(data.today);
  const budgets=[['daily','today','今日'],['monthly','month','本月']].filter(([k])=>+limits[k])
    .map(([k,used,name])=>'<span class="'+(+limits[used]>=+limits[k]?'billWarn':'')+'">'+name+'预算已用 '+money(limits[used])+' / '+money(limits[k])+'</span>');
  const warnings=[];
  if(sum('missing'))warnings.push(sum('missing')+' 次请求正在处理或未返回用量，未计入估算');
  if(sum('failed'))warnings.push(sum('failed')+' 次请求未成功，未计入估算');
  if(sum('assumed'))warnings.push(sum('assumed')+' 次缺少缓存明细，输入按未命中估算');
  const opened=$('billRates')?.open;
  $('billingReport').innerHTML=
    '<section class="billPanel billSummary"><div class="line billCaption"><span>DeepSeek Flash · 预估费用</span><span>'+dates+'</span></div>'+
    '<div class="line billTotal"><strong id="costSum">'+money(amount)+'</strong><span id="barValue"></span></div>'+
    chart(data)+
    '<div class="billMetrics"><div>计费用量<b>'+digits(input+sum('output'))+' Token</b></div><div>已计量请求<b>'+digits(sum('calls'))+' 次</b></div><div>本机缓存命中<b>'+digits(sum('cached'))+' 次</b></div></div></section>'+
    (budgets.length?'<div class="billBudgets">'+budgets.join('')+'</div>':'')+
    (warnings.length?'<p class="billWarn">'+warnings.join('。')+'。</p>':'')+
    '<div class="billPanels"><section class="billPanel"><h2>Token 明细</h2>'+
    pair('输入',digits(input))+pair('其中服务端缓存命中',digits(sum('hits')))+pair('输出',digits(sum('output')))+'</section>'+
    '<section class="billPanel"><h2>费用构成</h2>'+breakdown(data.rows,amount)+'</section></div>'+
    '<details id="billRates" '+(opened?'open':'')+'><summary>计费说明 · 当前为'+(data.peak?'高峰':'空闲')+'时段</summary>'+
    '<p>按北京时间统计。周一至周五 09:00–12:00 和 14:00–18:00 为高峰，周末及中国节假日按空闲价估算。内置 2026、2027 年假期表。</p>'+
    '<p>每百万 Token 单价（元），按服务端缓存命中输入、未命中输入、输出排序。空闲时段为 0.02、1、4，高峰时段为 0.04、2、8。本机缓存免费。</p>'+
    '<p>单价核对日期为 2026-12-31。按发起请求的时间估算，不含赠金或账户折扣。只统计本版本启用后在拾词产生的请求。</p></details>'+
    '<p class="billFoot">仅统计本机拾词的用量，实际费用以 DeepSeek 账单为准。</p>';
  for(const b of document.querySelectorAll('.billBar')){
    b.onmouseenter=b.onfocus=b.onclick=()=>$('barValue').textContent=b.dataset.info;
    b.onmouseleave=b.onblur=()=>$('barValue').textContent='';
  }
}
export async function refreshBilling(){
  const current=++version;
  for(const b of $('billRanges').children)b.setAttribute('aria-pressed',b.dataset.period===period);
  try{
    const report=await call('billing',{period});
    if(current!==version)return;
    render(report);
    $('limitSettings').disabled=false;
  }catch(e){
    if(current!==version)return;
    $('limitSettings').disabled=true;
    $('billingReport').textContent='无法读取本机用量记录。'+e.message;
  }
}
$('billRanges').onclick=e=>{if(e.target.dataset.period){period=e.target.dataset.period;refreshBilling()}};
$('limitSettings').onclick=()=>{
  if(!limits)return;
  const field=(id,name)=>'<label>'+name+'（元）<input id="'+id+'" inputmode="decimal" type="number" min="0" max="100000" step="0.0001" placeholder="不限" value="'+(+limits[id]?+limits[id]/1e8:'')+'"></label>';
  dialog('预算设置',field('daily','每日上限')+field('monthly','每月上限')+
    '<p>留空或填 0 表示不限。达到任一上限时暂停新的联网精查，离线词典和本机缓存照常可用。</p>'+
    '<p>按北京时间重置。按已收到的用量判断，最后一次请求可能超出上限。只限制本机拾词。</p>','保存',async()=>{
      await call('limits',{daily:$('daily').value,monthly:$('monthly').value});
      await refreshBilling();toast('预算已保存');
    });
};
setInterval(()=>{if(!$('billing').hidden&&!$('modal').open)refreshBilling()},60000);

'use strict';
const KEY_DATA='st_data_v1',KEY_URL='st_script_url',KEY_READY='st_sync_ready',KEY_DIRTY='st_sync_dirty',KEY_SYNC_AT='st_sync_at',KEY_ACCT='st_account';
let db={fx:0,accounts:[],holdings:[],dividends:[],flows:[],trades:[]};
let account=safeGet(KEY_ACCT)||'전체', tab='hold', divYear=null, expanded=new Set(), visibleHoldKeys=[], scrollAccountChip=true;
let showPast=safeGet('st_show_past')==='1';
function safeGet(k){try{return localStorage.getItem(k)}catch(e){return null}}
function safeSet(k,v){try{localStorage.setItem(k,v)}catch(e){}}
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function num(v){const n=Number(String(v??'').replace(/[^0-9.\-]/g,''));return isNaN(n)?0:n}
function fmt(n){return Math.round(n).toLocaleString('ko-KR')}
// 월별 표는 칸이 좁아 만원 단위로 줄인다. 작은 금액은 소수 한 자리까지 보여 0으로 사라지지 않게 한다.
function manFmt(v){const m=v/10000;if(!m)return'-';const a=Math.abs(m);const t=a>=100?fmt(Math.round(m)):a>=10?m.toFixed(1).replace(/\.0$/,''):m.toFixed(1);return t}
// 달러 계좌 배당은 환산 만원이 아니라 달러 원금액으로 본다. 칸이 좁아 큰 금액은 소수를 줄인다.
function usdFmt(v){if(!v)return'-';const a=Math.abs(v);if(a>=10000)return fmt(Math.round(v));if(a>=1000)return Number(v).toLocaleString('en-US',{minimumFractionDigits:1,maximumFractionDigits:1});return Number(v).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})}
// 앱은 설정 탭 통화 열을 받지 않으므로 보유종목 통화, 없으면 배당 통화로 계좌 통화를 판단한다.
// 사용자는 계좌에 국내·해외를 혼용하지 않아 한쪽으로만 판단해도 된다.
function accountCurrency(name){
  const hs=db.holdings.filter(h=>h.account===name);
  if(hs.length&&hs.every(h=>h.currency==='USD'))return'USD';
  if(hs.length&&hs.every(h=>h.currency!=='USD'))return'KRW';
  const ds=db.dividends.filter(d=>d.account===name);
  if(ds.length&&ds.every(d=>d.currency==='USD'))return'USD';
  return'KRW';
}
// 목표비중: 시트 퍼센트 서식 셀은 0.3 같은 분수로, 일반 숫자 셀은 30처럼 넘어온다. 표시만 % 숫자로 맞추고 원본 값은 그대로 둔다(반영 시 시트 서식 유지).
function targetPct(v){if(v==null||v==='')return null;const n=num(v);return (n>0&&n<=1)?n*100:n}
function fmtTarget(v){const p=targetPct(v);return String(Math.round((p||0)*100)/100)}
function clampPct(v){return Math.min(100,Math.max(0,v))}
// 비중 막대 눈금: 전체를 100%로 잡으면 작은 비중이 낮아 보여 목표 초과가 안 드러난다.
// 목표가 있으면 실제·목표 중 큰 값의 1.2배를 막대 전체로 잡아 표시선이 중간 위쪽에 오게 하고,
// 목표가 없으면 가장 큰 종목 비중을 전체로 한 상대 표시로 둔다.
function barScale(pct,target,maxPct){if(target!=null&&target>0)return Math.max(pct,target)*1.2||1;return maxPct>0?maxPct:(pct>0?pct:1)}
function won(n){return fmt(n)+'원'}
function fmtPrice(n,ccy){return ccy==='USD'?Number(n).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}):fmt(n)}
function today(){const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
function serialDate(n){const d=new Date(Date.UTC(1899,11,30)+Math.floor(n)*86400000);return d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0')}
function normDate(v){
  if(v==null||v==='')return'';
  // 시트 날짜 셀이 숫자(엑셀/시트 일련번호)로 넘어온 경우: 46023=2026-01-01
  if(typeof v==='number'&&v>=20000&&v<=80000)return serialDate(v);
  const s=String(v).trim().replace(/,/g,'');
  const m=s.match(/(\d{4})[-./]\s*(\d{1,2})[-./]\s*(\d{1,2})/);
  if(m&&+m[2]>=1&&+m[2]<=12&&+m[3]>=1&&+m[3]<=31)return m[1]+'-'+String(m[2]).padStart(2,'0')+'-'+String(m[3]).padStart(2,'0');
  if(/^\d{8}$/.test(s))return s.slice(0,4)+'-'+s.slice(4,6)+'-'+s.slice(6,8);
  if(/^\d{4,6}(\.\d+)?$/.test(s)){const n=Number(s);if(n>=20000&&n<=80000)return serialDate(n)}
  const d=new Date(s);
  if(!isNaN(d)&&d.getFullYear()>=1900&&d.getFullYear()<=2200)return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
  return s.slice(0,10);
}
function normalizeDates(){['dividends','flows','trades'].forEach(k=>(db[k]||[]).forEach(r=>{if(r&&r.date!=null)r.date=normDate(r.date)}))}
function toggleTheme(){const d=document.documentElement.classList.toggle('dark');safeSet('st_theme',d?'dark':'light')}
function load(){try{const d=JSON.parse(safeGet(KEY_DATA)||'null');if(d&&Array.isArray(d.accounts)){db=d;normalizeDates()}}catch(e){}}
let suppressAuto=false;
function save(){safeSet(KEY_DATA,JSON.stringify(db));if(!suppressAuto)markDirty()}
function acctNames(){return db.accounts.map(a=>a.name).filter(Boolean)}
function inAcct(name){return account==='전체'||name===account}
function fxRate(){return db.fx>0?db.fx:1}
function toKrw(amount,ccy){return ccy==='USD'?amount*fxRate():amount}

const PALETTE=['#2563eb','#f59e0b','#059669','#dc2626','#7c3aed','#db2777','#0891b2','#65a30d','#ea580c','#4f46e5','#0d9488','#ca8a04'];
// 이동평균 실현손익 (계좌·종목·통화별, 날짜순). 매매 탭과 과거 종목 표시가 함께 쓴다.
function tradeStats(){
  const stats={};
  db.trades.slice().sort((a,b)=>normDate(a.date).localeCompare(normDate(b.date))).forEach(t=>{
    const k=t.account+'|'+t.name+'|'+t.currency;
    const s=stats[k]=stats[k]||{account:t.account,name:t.name,currency:t.currency,qty:0,avg:0,realized:0,count:0,lastDate:''};
    const q=num(t.qty),p=num(t.price),fee=num(t.fee);
    if(t.type==='매수'){const nq=s.qty+q;s.avg=nq?(s.avg*s.qty+p*q+fee)/nq:0;s.qty=nq}
    else{s.realized+=p*q-s.avg*q-fee;s.qty-=q}
    s.count++;s.lastDate=normDate(t.date);
  });
  return stats;
}
function calc(){
  db.holdings.forEach((h,i)=>h._color=PALETTE[i%PALETTE.length]);
  const allHs=db.holdings.filter(h=>inAcct(h.account));
  // 보유수량 0인 종목은 과거 종목: 기본 목록·비중·요약 계산에서 제외하고 기록만 남긴다.
  const hs=allHs.filter(h=>num(h.qty)>0);
  const pastHs=allHs.filter(h=>num(h.qty)<=0);
  // 매매에만 있고 보유종목에는 없는 종목도 과거 종목으로 보여 준다.
  // 보유종목에 수량 0으로 남아 있는 종목은 위 pastHs에 이미 있어 중복되지 않는다.
  const holdKeys=new Set(db.holdings.map(h=>h.account+'|'+h.name));
  Object.values(tradeStats())
    .filter(s=>inAcct(s.account)&&!holdKeys.has(s.account+'|'+s.name))
    .sort((a,b)=>b.lastDate.localeCompare(a.lastDate))
    .forEach(s=>pastHs.push({account:s.account,name:s.name,currency:s.currency,qty:0,avgPrice:s.avg,price:0,target:'',_tradeOnly:true,_realized:s.realized,_tradeQty:s.qty,_tradeCount:s.count,_lastDate:s.lastDate}));
  let buy=0,evalAmt=0;
  allHs.forEach(h=>{h._buy=toKrw(num(h.avgPrice)*num(h.qty),h.currency);h._eval=toKrw(num(h.price)*num(h.qty),h.currency)});
  hs.forEach(h=>{buy+=h._buy;evalAmt+=h._eval});
  const accts=db.accounts.filter(a=>inAcct(a.name));
  const cashKrw=accts.reduce((s,a)=>s+num(a.cashKrw),0);
  const cashUsd=accts.reduce((s,a)=>s+num(a.cashUsd),0);
  const cash=cashKrw+cashUsd*fxRate();
  const netIn=db.flows.filter(f=>inAcct(f.account)).reduce((s,f)=>s+num(f.net),0);
  const divTotal=db.dividends.filter(d=>inAcct(d.account)).reduce((s,d)=>s+num(d.krw),0);
  const netAsset=evalAmt+cash,totalPl=netAsset-netIn;
  return{hs,pastHs,buy,evalAmt,pl:evalAmt-buy,rate:buy? (evalAmt-buy)/buy*100:0,netAsset,netIn,totalPl,totalRate:netIn>0?totalPl/netIn*100:null,cash,cashKrw,cashUsd,divTotal};
}

// IRP·DC 안전자산 분류: 채권혼합·적격 TDF·금리형(머니마켓·KOFR·CD금리)·채권형은 안전자산,
// 그 외 주식형·커버드콜 등은 위험자산으로 본다.
function isSafeAsset(name){
  return /채권혼합|TDF.*적격|머니마켓|KOFR|CD금리|종합채권|국고채|회사채|발행어음/i.test(name||'');
}
function isPensionAccount(name){return /(IRP|DC)/i.test(name||'')}
function pensionRiskHtml(){
  const targets=db.accounts.filter(a=>isPensionAccount(a.name)&&(account==='전체'||a.name===account));
  if(!targets.length)return '';
  const rows=targets.map(a=>{
    const hs=db.holdings.filter(h=>h.account===a.name&&num(h.qty)>0);
    const evalAmt=hs.reduce((s,h)=>s+toKrw(num(h.price)*num(h.qty),h.currency),0);
    const riskEval=hs.filter(h=>!isSafeAsset(h.name)).reduce((s,h)=>s+toKrw(num(h.price)*num(h.qty),h.currency),0);
    const cash=num(a.cashKrw)+num(a.cashUsd)*fxRate();
    const total=evalAmt+cash;
    const pct=total?riskEval/total*100:0;
    const buyable=Math.max(0,Math.min(cash,total*0.7-riskEval));
    const over=pct>70;
    return `<div class="wrow pension-risk"><span class="wname">${account==='전체'?esc(a.name)+' ':''}위험자산 <strong class="${over?'down':''}">${pct.toFixed(1)}%</strong></span><span class="wpct">위험자산 가능금액 ${won(buyable)}</span></div>`;
  }).join('');
  return `<div class="pension-box">${rows}</div>`;
}
function render(){
  const names=['전체',...acctNames()];
  if(!names.includes(account))account='전체';
  const chipsEl=document.getElementById('accountChips');
  const chipScroll=chipsEl.scrollLeft;
  chipsEl.innerHTML=names.map(n=>`<button class="chip ${n===account?'active':''}" aria-pressed="${n===account}" onclick="setAccount('${esc(n)}')">${n===account?'✓ ':''}${esc(n)}</button>`).join('');
  chipsEl.scrollLeft=chipScroll;
  if(scrollAccountChip){
    const activeChip=chipsEl.querySelector('.chip.active');
    if(activeChip){
      scrollAccountChip=false;
      requestAnimationFrame(()=>activeChip.scrollIntoView({behavior:'smooth',block:'nearest',inline:'center'}));
    }
  }
  const c=calc();
  const cls=v=>v>0?'up':v<0?'down':'';
  const sign=v=>(v>0?'+':'')+fmt(v);
  // 종목 비중 목록은 익숙한 보유종목 순서(계좌 잔고 순서, 시트 행 순서)를 따른다.
  // c.hs는 db.holdings를 계좌로 거른 것이라 원래 순서가 그대로 유지된다.
  const maxPct=c.buy&&c.hs.length?Math.max(...c.hs.map(h=>h._buy/c.buy*100)):0;
  // 목표 비중 합계: 계좌별로 100%인지 바로 보이게 한다. 전체 보기에서는 계좌마다 나눠 표시한다.
  const targetByAcct=new Map();
  c.hs.forEach(h=>{const t=targetPct(h.target);if(!targetByAcct.has(h.account))targetByAcct.set(h.account,{sum:0,missing:0});const g=targetByAcct.get(h.account);if(t==null)g.missing++;else g.sum+=t});
  const targetSumLine=(label,g)=>{const diff=g.sum-100;const ok=Math.abs(diff)<0.05;return `<div class="wrow target-sum"><span class="wname">${esc(label)} 목표 합계</span><span class="wpct ${ok?'target-ok':'target-off'}">${g.sum.toFixed(1)}%${ok?' ✓':' ('+(diff>0?'+':'')+diff.toFixed(1)+'%p)'}${g.missing?` · 목표 없음 ${g.missing}종목`:''}</span></div>`};
  const targetSumHtml=c.hs.length?(account==='전체'?[...targetByAcct.entries()].map(([name,g])=>targetSumLine(name,g)).join(''):targetSumLine(account,targetByAcct.get(account)||{sum:0,missing:0})):'';
  document.getElementById('summary').innerHTML=`
    <div class="sum-grid">
      <div class="sum-item"><p class="sum-label">총손익</p><p class="sum-value ${cls(c.totalPl)}">${sign(c.totalPl)}원</p></div>
      <div class="sum-item"><p class="sum-label">총수익률</p><p class="sum-value ${cls(c.totalPl)}">${c.totalRate==null?'-':(c.totalRate>0?'+':'')+c.totalRate.toFixed(2)+'%'}</p></div>
      <div class="sum-item"><p class="sum-label">순자산총액</p><p class="sum-value">${won(c.netAsset)}</p></div>
      <div class="sum-item"><p class="sum-label">순입금액</p><p class="sum-value">${won(c.netIn)}</p></div>
      <div class="sum-item"><p class="sum-label">총매입금액</p><p class="sum-value">${won(c.buy)}</p></div>
      <div class="sum-item"><p class="sum-label">예수금</p><p class="sum-value">${won(c.cash)}</p>
        <p class="sum-sub">원화 ${fmt(c.cashKrw)}${c.cashUsd?` · $${fmtPrice(c.cashUsd,'USD')}`:''}${db.fx?` · 환율 ${fmtPrice(db.fx,'USD')}`:''}</p></div>
    </div>
    ${pensionRiskHtml()}
    <details class="weight"><summary>종목 비중 (매수금액 기준)</summary>
      ${targetSumHtml}
      ${c.hs.length?c.hs.map(h=>{const pct=c.buy?h._buy/c.buy*100:0;const target=targetPct(h.target);const fill=target?Math.min(pct/target*100,100):(maxPct?pct/maxPct*100:0);return `<div class="wrow"><span class="wname">${esc(h.name)}${account==='전체'?` <span class="list-sub">${esc(h.account)}</span>`:''}</span><div class="wbar" title="막대 전체가 목표 비중, 채워진 부분이 실제 비중"><div class="wfill" style="width:${clampPct(fill)}%;background:${h._color}"></div></div><span class="wpct">${pct.toFixed(1)}%${target!=null?` / ${target.toFixed(1)}%`:''}</span></div>`}).join('')+'<p class="note weight-note">숫자는 실제 비중 / 목표 비중, 막대 전체가 목표예요. 목표를 넘으면 막대가 가득 찹니다.</p>':'<p class="note">보유 종목이 없어요.</p>'}
    </details>
    <details class="weight recon"><summary>순자산 대조 (순자산 − 순입금)</summary>
      <div class="wrow"><span class="wname">순자산 − 순입금</span><span class="wpct">${sign(c.netAsset-c.netIn)}원</span></div>
      <div class="wrow"><span class="wname">평가손익</span><span class="wpct">${sign(c.pl)}원</span></div>
      <div class="wrow"><span class="wname">누적 배당</span><span class="wpct">${sign(c.divTotal)}원</span></div>
      <div class="wrow"><span class="wname">기타 차이</span><span class="wpct">${sign(c.netAsset-c.netIn-c.pl-c.divTotal)}원</span></div>
      <p class="note">순자산 = 주식 평가금액 + 예수금 (예수금은 이미 포함돼 있어 따로 더하면 중복이에요)<br>평가손익 = 평가금액 − 총매입금액<br>순자산 − 순입금 = 평가손익 + (총매입금액 + 예수금 − 순입금)<br>뒤 괄호 = 누적 배당 + 실현손익 + 이자 − 수수료·세금<br>기타 차이는 그중 배당을 뺀 나머지로, 기록하지 않은 과거 배당·입출금도 섞여 있어요. 기록이 쌓일수록 줄어듭니다.</p>
    </details>`;
  renderHold(c);renderDiv();renderFlow();renderTrade();
}
function setAccount(n){account=n;safeSet(KEY_ACCT,n);scrollAccountChip=true;render()}
function setDivYear(y){divYear=y;render()}
function setTab(t){tab=t;document.querySelectorAll('.tab').forEach(b=>b.classList.toggle('active',b.dataset.tab===t));
  ['Hold','Div','Flow','Trade'].forEach(x=>document.getElementById('view'+x).classList.toggle('hidden',x.toLowerCase()!==t));}

// 보유종목 메모(시트 메모 열): 평소 한 줄만 보이고, 누르면 전체 표시와 수정이 열린다.
let editingMemo=null;
function memoHtml(h,key){
  if(editingMemo===key){
    return `<span class="memo-edit" onclick="event.stopPropagation()"><textarea id="memoText" rows="3">${esc(h.memo||'')}</textarea><span class="memo-actions"><button class="mini-btn" onclick="saveMemo('${esc(h.account)}','${esc(h.name)}')">저장</button><button class="mini-btn" onclick="editingMemo=null;render()">취소</button></span></span>`;
  }
  return `<button class="memo-view" title="메모 전체 보기·수정" onclick="event.stopPropagation();editingMemo='${esc(key)}';render()">${h.memo?esc(h.memo):'메모 추가'}</button>`;
}
function saveMemo(acct,name){
  const h=db.holdings.find(x=>x.account===acct&&x.name===name);if(!h)return;
  const memo=document.getElementById('memoText').value.trim();
  editingMemo=null;
  if(memo!==(h.memo||'')){h.memo=memo;save()}
  render();
}
function cycleBadge(acct,name){
  const h=db.holdings.find(x=>x.account===acct&&x.name===name);
  const cyc=(h&&h.divCycle)||(String(name).includes('매도 종목')?'기타':'');
  return cyc?`<span class="cycle-badge cyc-${esc(cyc)}">${esc(cyc)}</span> `:'';
}
function renderHold(c){
  const el=document.getElementById('viewHold');
  const past=showPast?c.pastHs:[];
  const shown=[...c.hs,...past];
  visibleHoldKeys=shown.map(h=>h.account+'|'+h.name);
  const allOpen=visibleHoldKeys.length&&visibleHoldKeys.every(k=>expanded.has(k));
  const tools=`<div class="hold-tools">
    <label class="past-toggle"><input type="checkbox" ${showPast?'checked':''} onchange="togglePast(this.checked)"><span class="switch" aria-hidden="true"></span><span>과거 종목 보기${c.pastHs.length?` (${c.pastHs.length})`:''}</span></label>
    ${shown.length?`<button class="toggle-all-btn" onclick="toggleAllDetails()" aria-expanded="${!!allOpen}">${allOpen?'전체 상세 접기':'전체 상세 펼치기'}</button>`:''}
  </div>`;
  if(!shown.length){
    el.innerHTML=tools+'<div class="card empty">'+(c.pastHs.length?'현재 보유 종목이 없어요.<br>과거 종목 보기를 켜면 수량 0인 종목과 매매에만 있는 종목이 나타납니다.':'보유 종목이 없어요.<br>동기화에서 시트를 불러오거나 시트에 입력해 주세요.')+'</div>';
    return;
  }
  const maxPct=c.buy&&c.hs.length?Math.max(...c.hs.map(h=>h._buy/c.buy*100)):0;
  el.innerHTML=tools+'<div class="card">'+shown.map(h=>{
    const isPast=num(h.qty)<=0;
    const ret=!isPast&&num(h.avgPrice)?(num(h.price)-num(h.avgPrice))/num(h.avgPrice)*100:0;
    const key=h.account+'|'+h.name;
    const open=expanded.has(key);
    const pct=!isPast&&c.buy?h._buy/c.buy*100:0;
    const target=isPast?null:targetPct(h.target);
    const scale=barScale(pct,target,maxPct);
    const divSum=db.dividends.filter(d=>d.account===h.account&&d.name===h.name).reduce((sum,d)=>sum+num(d.krw),0);
    const divCount=db.dividends.filter(d=>d.account===h.account&&d.name===h.name).length;
    return `<div class="hrow${isPast?' past':''}" onclick="toggleDetail('${esc(key)}')">
      <div class="hmain"><div class="hname">${h.divCycle?`<span class="cycle-badge cyc-${esc(h.divCycle)}">${esc(h.divCycle)}</span> `:''}${esc(h.name)}${isPast?' <span class="past-badge">과거</span>':''}${account==='전체'?` <span class="list-sub">${esc(h.account)}</span>`:''}</div>
      <div class="hsub">${h._tradeOnly?`매매 기록만 있음 · 실현손익 ${toKrw(h._realized,h.currency)>0?'+':''}${fmt(toKrw(h._realized,h.currency))}원`:isPast?`보유 0주${num(h.avgPrice)?` · 평균단가 ${fmtPrice(num(h.avgPrice),h.currency)}${h.currency==='USD'?'$':'원'}`:''}`:`${h.currency==='USD'?'$'+fmtPrice(num(h.price),'USD'):fmtPrice(num(h.price),h.currency)+'원'} · 평균단가 ${h.currency==='USD'?'$'+fmtPrice(num(h.avgPrice),'USD'):fmtPrice(num(h.avgPrice),h.currency)+'원'} · ${fmt(num(h.qty))}주`}</div></div>
      ${isPast?'':`<div class="hright"><div class="hret ${ret>0?'up':ret<0?'down':''}">${(ret>0?'+':'')+ret.toFixed(2)}%</div><div class="hpl">${h.currency==='USD'?((num(h.price)-num(h.avgPrice))*num(h.qty)>0?'+':'')+'$'+fmtPrice((num(h.price)-num(h.avgPrice))*num(h.qty),'USD'):((h._eval-h._buy>0?'+':'')+fmt(h._eval-h._buy)+'원')}</div></div>`}
    </div>${open?`<div class="hdetail${isPast?' past':''}">
      ${isPast?`${h._tradeOnly?`매매 기록 <b>${h._tradeCount}건</b>${h._lastDate?` · 마지막 거래 <b>${esc(h._lastDate)}</b>`:''}${num(h._tradeQty)?` · 매매 잔량 <b>${fmt(num(h._tradeQty))}주</b>`:''}<br>
      실현손익 <b class="${h._realized>0?'up':h._realized<0?'down':''}">${toKrw(h._realized,h.currency)>0?'+':''}${fmt(toKrw(h._realized,h.currency))}원</b>${h.currency==='USD'?` ($${fmtPrice(h._realized,'USD')})`:''}<br>`:`보유수량 <b>0주</b>${num(h.avgPrice)?` · 평균단가 <b>${fmtPrice(num(h.avgPrice),h.currency)}${h.currency==='USD'?'$':'원'}</b>`:''}<br>`}
      누적 배당 <b>${won(divSum)}</b> · 배당 기록 <b>${divCount}건</b>
      ${divCount?`<div style="margin-top:6px"><button class="mini-btn" onclick="event.stopPropagation();goDividend('${esc(h.account)}','${esc(h.name)}')">배당 기록 보기</button></div>`:''}`
      :`<div class="detail-line">매수금액 <b>${won(h._buy)}</b> · 평가금액 <b>${won(h._eval)}</b></div>
      <div class="memo-row">${memoHtml(h,key)}<button class="mini-btn" onclick="event.stopPropagation();editingKey=editingKey==='${esc(key)}'?null:'${esc(key)}';render()">수정</button><button class="mini-btn danger sell-btn" onclick="event.stopPropagation();sellingKey=sellingKey==='${esc(key)}'?null:'${esc(key)}';render()">매도</button></div>
      ${editingKey===key?`<div class="sell-form edit-form" onclick="event.stopPropagation()">
        <label>보유수량 <input id="editQty" type="number" inputmode="decimal" step="any" value="${num(h.qty)}"></label>
        <label>평균단가 <input id="editAvg" type="number" inputmode="decimal" step="any" value="${num(h.avgPrice)}"></label>
        <label>목표비중 <span class="pct-wrap"><input id="editTarget" type="number" inputmode="decimal" step="any" value="${h.target===''||h.target==null?'':Math.round(num(h.target)*1000)/10}"><span class="pct-sign">%</span></span></label>
        <label>배당주기 <select id="editCycle">${['','월초','월중','월말','분기','반기','연간','기타','없음'].map(c=>`<option ${c===(h.divCycle||'')?'selected':''} value="${c}">${c||'미입력'}</option>`).join('')}</select></label>
        <button class="mini-btn" onclick="saveHoldEdit('${esc(h.account)}','${esc(h.name)}')">저장</button>
        <button class="mini-btn" onclick="editingKey=null;render()">취소</button>
      </div>`:''}
      ${sellingKey===key?`<div class="sell-form" onclick="event.stopPropagation()">
        <label>수량 <input id="sellQty" type="number" inputmode="decimal" min="0" step="any" value="${num(h.qty)}"></label>
        <label>단가 <input id="sellPrice" type="number" inputmode="decimal" min="0" step="any" value="${num(h.price)}"></label>
        <label>수수료·세금 <input id="sellFee" type="number" inputmode="decimal" min="0" step="any" value="0"></label>
        <button class="mini-btn danger" onclick="doSell('${esc(h.account)}','${esc(h.name)}')">매도 기록</button>
        <button class="mini-btn" onclick="sellingKey=null;render()">취소</button>
        <span class="sell-note">수량을 줄이면 부분 매도, 그대로면 전량 매도예요.</span>
      </div>`:''}`}
    </div>`:''}`;
  }).join('')+'</div>';
}
function togglePast(on){showPast=!!on;safeSet('st_show_past',showPast?'1':'0');render()}
function goDividend(acct,name){
  // 그 종목 배당이 있는 가장 최근 연도로 배당 탭을 연다. 계좌 필터는 그대로 둔다.
  const years=db.dividends.filter(d=>d.account===acct&&d.name===name).map(d=>normDate(d.date).slice(0,4)).filter(y=>/^\d{4}$/.test(y)).sort();
  if(years.length)divYear=years[years.length-1];
  setTab('div');render();
}
function toggleDetail(k){expanded.has(k)?expanded.delete(k):expanded.add(k);render()}
function toggleAllDetails(){
  if(!visibleHoldKeys.length)return;
  const allOpen=visibleHoldKeys.every(k=>expanded.has(k));
  visibleHoldKeys.forEach(k=>allOpen?expanded.delete(k):expanded.add(k));
  render();
}
let sellingKey=null,editingKey=null;
function saveHoldEdit(acct,name){
  const h=db.holdings.find(x=>x.account===acct&&x.name===name);if(!h)return;
  h.qty=num(document.getElementById('editQty').value);
  h.avgPrice=num(document.getElementById('editAvg').value);
  const t=document.getElementById('editTarget').value;
  h.target=t===''? '' : num(t)/100;
  h.divCycle=document.getElementById('editCycle').value;
  editingKey=null;save();render();
}
// 매도 수량만 바꾸면 부분·전량 매도가 한 번에 처리된다: 보유수량 차감, 예수금 반영, 매매 기록 추가.
// 전량이면 삭제하지 않고 보유수량 0인 과거 종목으로 남기고 목표비중을 비운다.
function doSell(acct,name){
  const h=db.holdings.find(x=>x.account===acct&&x.name===name);if(!h)return;
  const qty=num(document.getElementById('sellQty').value);
  const price=num(document.getElementById('sellPrice').value);
  const fee=num(document.getElementById('sellFee').value);
  if(qty<=0||qty>num(h.qty)){alert('매도 수량은 보유수량 이하로 넣어 주세요.');return}
  if(price<=0){alert('매도 단가를 넣어 주세요.');return}
  const a=db.accounts.find(x=>x.name===acct);
  if(a){const amt=qty*price-fee;if(h.currency==='USD')a.cashUsd=num(a.cashUsd)+amt;else a.cashKrw=num(a.cashKrw)+amt}
  db.trades.unshift({account:acct,date:today(),name:name,code:h.code||'',market:h.market||'',currency:h.currency||'KRW',type:'매도',qty:qty,price:price,fee:fee,memo:''});
  h.qty=num(h.qty)-qty;
  if(h.qty<=0){h.qty=0;h.target='';expanded.delete(acct+'|'+name)}
  sellingKey=null;save();render();
}

function renderDiv(){
  const el=document.getElementById('viewDiv');
  const rows=db.dividends.filter(d=>inAcct(d.account));
  const years=[...new Set(rows.map(d=>normDate(d.date).slice(0,4)).filter(y=>/^\d{4}$/.test(y)))].sort((a,b)=>b-a);
  if(!years.length){el.innerHTML='<div class="card empty">배당 기록이 없어요.</div>';return}
  if(!divYear||!years.includes(divYear)){const cur=String(new Date().getFullYear());divYear=years.includes(cur)?cur:years[0]}
  // 달러 계좌를 골랐으면 달러 원금액, 전체·원화 계좌는 환산 만원 단위.
  const usdView=account!=='전체'&&accountCurrency(account)==='USD';
  const divFmt=usdView?usdFmt:manFmt;
  const map={};
  rows.filter(d=>normDate(d.date).startsWith(divYear)).forEach(d=>{
    const k=(account==='전체'?d.account+' · ':'')+d.name;
    map[k]=map[k]||{account:d.account,name:d.name,months:Array(12).fill(0),total:0};
    const m=+normDate(d.date).slice(5,7)-1;
    const amt=usdView?(d.currency==='USD'?num(d.amount):num(d.krw)/fxRate()):num(d.krw);
    if(m>=0&&m<12)map[k].months[m]+=amt;map[k].total+=amt;
  });
  // 배당 종목 순서는 익숙한 보유종목 목록 순서(시트 행 순서)를 따른다.
  // 보유종목에 없는 종목(매도 종목 배당금 등)은 뒤에 연간 합계 큰 순으로 둔다.
  const holdRank=new Map();
  db.holdings.forEach((h,i)=>{const k=h.account+'|'+h.name;if(!holdRank.has(k))holdRank.set(k,i)});
  const keys=Object.keys(map).sort((a,b)=>{
    const ra=holdRank.get(map[a].account+'|'+map[a].name);
    const rb=holdRank.get(map[b].account+'|'+map[b].name);
    if(ra!=null&&rb!=null)return ra-rb;
    if(ra!=null)return -1;
    if(rb!=null)return 1;
    return map[b].total-map[a].total;
  });
  const totM=Array(12).fill(0);let tot=0;
  keys.forEach(k=>{map[k].months.forEach((v,i)=>totM[i]+=v);tot+=map[k].total});
  const curY=String(new Date().getFullYear()),curM=new Date().getMonth();
  const cell=(v,i)=>`<td class="${v?'cell-on':'cell-empty'}${divYear===curY&&i===curM?' cur-month':''}">${divFmt(v)}</td>`;
  el.innerHTML=`<div class="card">
    <div class="year-chips">${years.map(y=>`<button class="chip ${y===divYear?'active':''}" onclick="setDivYear('${y}')">${y}년</button>`).join('')}</div>
    <p class="sec-title">${divYear}년 종목별 월 배당 (${usdView?'달러':'만원'})</p>
    <div class="tbl-wrap"><table class="div-table"><tr><th>종목</th><th>연간</th>${Array.from({length:12},(_,i)=>`<th class="${divYear===curY&&i===curM?'cur-month':''}">${i+1}월</th>`).join('')}</tr>
    ${keys.map(k=>`<tr><td title="${esc(k)}">${cycleBadge(map[k].account,map[k].name)}${esc(k)}</td><td class="cell-total">${divFmt(map[k].total)}</td>${map[k].months.map(cell).join('')}</tr>`).join('')}
    <tr class="total-row"><td>합계</td><td class="cell-total">${divFmt(tot)}</td>${totM.map(cell).join('')}</tr>
    </table></div></div>
    <div class="card"><p class="sec-title">최근 배당 기록</p>
    ${db.dividends.map((d,i)=>({...d,_idx:i})).filter(d=>inAcct(d.account)).sort((a,b)=>normDate(b.date).localeCompare(normDate(a.date))).slice(0,30).map(d=>`<div class="list-row"><div><div>${esc(d.name)}${String(d.memo||'').includes('특별')?' <span class="special-badge">특별</span>':''}${account==='전체'?` <span class="list-sub">${esc(d.account)}</span>`:''}</div><div class="list-sub">${esc(normDate(d.date))}${d.memo?` · ${esc(d.memo)}`:''}</div></div><div class="amount">${d.currency==='USD'?'$'+fmtPrice(num(d.amount),'USD'):fmt(num(d.amount))+'원'}<div>${deleteBtn('div',d._idx)}</div></div></div>`).join('')}
    </div>`;
}

function parseFlowExpr(s){
  s=String(s||'').replace(/,/g,'').trim();if(s.startsWith('='))s=s.slice(1);
  if(!/^[0-9+\-\s.]+$/.test(s))return null;
  const terms=s.match(/[+-]?[^+-]+/g);if(!terms)return null;
  let dep=0,wd=0;
  for(const t of terms){const v=Number(t);if(isNaN(v))return null;if(v>=0)dep+=v;else wd+=-v}
  return{dep,wd,net:dep-wd};
}
// 기록 삭제: 잘못 입력한 입출금·배당·매매를 지운다. 예수금 반영 여부는 삭제할 때 고른다.
let armedDelete=null;
function deleteBtn(kind,idx){
  if(armedDelete&&armedDelete.kind===kind&&armedDelete.idx===idx){
    if(kind==='trade')return `<span class="del-actions"><button class="del-btn confirm" onclick="doDelete('${kind}',${idx},false)">정말 삭제</button><button class="del-btn" onclick="armDelete(null)">취소</button></span>`;
    return `<span class="del-actions"><button class="del-btn confirm" onclick="doDelete('${kind}',${idx},true)">예수금 되돌리고 삭제</button><button class="del-btn" onclick="doDelete('${kind}',${idx},false)">기록만 삭제</button><button class="del-btn" onclick="armDelete(null)">취소</button></span>`;
  }
  return `<button class="del-btn" onclick="armDelete('${kind}',${idx})">삭제</button>`;
}
function armDelete(kind,idx){armedDelete=kind?{kind,idx}:null;render()}
function doDelete(kind,idx,revertCash){
  const list=kind==='flow'?db.flows:kind==='div'?db.dividends:db.trades;
  const rec=list[idx];if(!rec)return;
  if(revertCash){
    const a=db.accounts.find(x=>x.name===rec.account);
    if(a){
      if(kind==='flow')a.cashKrw=num(a.cashKrw)-num(rec.net);
      else if(rec.currency==='USD')a.cashUsd=num(a.cashUsd)-num(rec.amount);
      else a.cashKrw=num(a.cashKrw)-num(rec.amount);
    }
  }
  list.splice(idx,1);armedDelete=null;save();render();
}
function renderFlow(){
  const el=document.getElementById('viewFlow');
  const rows=db.flows.map((f,i)=>({...f,_idx:i})).filter(f=>inAcct(f.account)).sort((a,b)=>normDate(b.date).localeCompare(normDate(a.date)));
  if(!rows.length){el.innerHTML='<div class="card empty">입출금 기록이 없어요.</div>';return}
  const years={};
  rows.forEach(f=>{const y=normDate(f.date).slice(0,4),m=+normDate(f.date).slice(5,7)-1;
    years[y]=years[y]||{dep:Array(12).fill(0),wd:Array(12).fill(0)};
    if(m>=0&&m<12){years[y].dep[m]+=num(f.dep);years[y].wd[m]+=num(f.wd)}});
  const ys=Object.keys(years).sort().reverse();
  let cum=0;const cumByYear={};
  [...ys].reverse().forEach(y=>{cum+=years[y].dep.reduce((a,b)=>a+b,0)-years[y].wd.reduce((a,b)=>a+b,0);cumByYear[y]=cum});
  const curY=String(new Date().getFullYear()),curM=new Date().getMonth();
  const rowHtml=y=>{const d=years[y].dep.reduce((a,b)=>a+b,0),w=years[y].wd.reduce((a,b)=>a+b,0);
    return `<tr class="${y===curY?'current-year':''}"><td>${y}</td><td class="cell-total">${manFmt(d-w)}</td><td class="cell-cum">${manFmt(cumByYear[y])}</td>${years[y].dep.map((v,i)=>{const net=v-years[y].wd[i];return `<td class="${net?'cell-on':'cell-empty'}${y===curY&&i===curM?' cur-month':''}">${net?manFmt(net):'-'}</td>`}).join('')}</tr>`};
  const tableHtml=list=>`<div class="tbl-wrap"><table class="flow-table"><tr><th>연도</th><th>순입금</th><th>누적</th>${Array.from({length:12},(_,i)=>`<th class="${i===curM?'cur-month':''}">${i+1}월</th>`).join('')}</tr>${list.map(rowHtml).join('')}</table></div>`;
  el.innerHTML=`<div class="card"><p class="sec-title">연도별 월 입출금 (만원)</p>
    ${tableHtml(ys.slice(0,3))}
    ${ys.length>3?`<details class="old-years"><summary>이전 연도 펼치기 (${ys.length-3}년)</summary>${tableHtml(ys.slice(3))}</details>`:''}
    </div>
    <div class="card"><p class="sec-title">전체 내역</p>
    ${rows.map(f=>`<div class="list-row"><div class="list-main">${account==='전체'?`<div>${esc(f.account)}</div><div class="list-sub">${esc(normDate(f.date))}</div>`:`<div>${esc(normDate(f.date))}</div>`}${f.memo?`<div class="flow-memo">${esc(f.memo)}</div>`:''}</div>
      <div class="amount ${num(f.net)>=0?'up':'down'}">${num(f.net)>=0?'+':''}${fmt(num(f.net))}원
      ${num(f.dep)&&num(f.wd)?`<div class="list-sub">입금 ${fmt(num(f.dep))} · 출금 ${fmt(num(f.wd))}</div>`:''}<div>${deleteBtn('flow',f._idx)}</div></div></div>`).join('')}
    </div>`;
}

// 메모 속 원화 금액의 소수점은 표시할 때만 반올림해 없앤다(원본 메모는 그대로).
function memoNoDecimal(s){
  return String(s||'').replace(/([+-]?[\d,]+\.\d+)(원)/g,(m,n,w)=>(n[0]==='+'?'+':'')+fmt(parseFloat(n.replace(/,/g,'')))+w);
}
function renderTrade(){
  const el=document.getElementById('viewTrade');
  const rows=db.trades.map((t,i)=>({...t,_idx:i})).filter(t=>inAcct(t.account)).sort((a,b)=>normDate(b.date).localeCompare(normDate(a.date)));
  if(!rows.length){el.innerHTML='<div class="card empty">매매 기록이 없어요.</div>';return}
  const stats=tradeStats();
  const realized={};Object.entries(stats).forEach(([k,s])=>realized[k]=s.realized);
  const rkeys=Object.keys(realized).filter(k=>realized[k]!==0&&inAcct(k.split('|')[0]));
  const rTotal=rkeys.reduce((s,k)=>s+toKrw(realized[k],k.split('|')[2]),0);
  el.innerHTML=`${rkeys.length?`<div class="card"><p class="sec-title">실현손익 (이동평균법)</p>
    <div class="list-row"><div><b>합계</b></div><div class="amount ${rTotal>0?'up':rTotal<0?'down':''}"><b>${rTotal>0?'+':''}${fmt(rTotal)}원</b></div></div>
    ${rkeys.map(k=>{const[a,n,ccy]=k.split('|');const v=toKrw(realized[k],ccy);
      return `<div class="list-row"><div>${esc(n)}${account==='전체'?`<div class="list-sub">${esc(a)}</div>`:''}</div><div class="amount ${v>0?'up':v<0?'down':''}">${v>0?'+':''}${fmt(v)}원</div></div>`}).join('')}</div>`:''}
    <div class="card"><p class="sec-title">매매 내역</p>
    ${rows.slice(0,100).map(t=>`<div class="list-row"><div><div>${esc(t.name)}${account==='전체'?` <span class="list-sub">${esc(t.account)}</span>`:''}</div>
      <div class="list-sub">${esc(normDate(t.date))} · <span class="trade-badge ${t.type==='매도'?'sell':'buy'}">${esc(t.type)}</span> ${fmt(num(t.qty))}주 × ${fmtPrice(num(t.price),t.currency)}${t.currency==='USD'?'$':'원'}${t.memo?` · ${esc(memoNoDecimal(t.memo))}`:''}</div></div>
      <div class="amount">${fmt(toKrw(num(t.qty)*num(t.price),t.currency))}원<div>${deleteBtn('trade',t._idx)}</div></div></div>`).join('')}
    ${rows.length>100?`<p class="note">최근 100건만 표시합니다. 전체 ${rows.length}건</p>`:''}</div>`;
}

// ---------- 기록 추가 ----------
function openAdd(){
  const names=acctNames();
  if(!names.length){alert('먼저 동기화에서 시트를 불러와 주세요.');openSync();return}
  const defAcct=account!=='전체'?account:names[0];
  const acctOpts=names.map(n=>`<option ${n===defAcct?'selected':''}>${esc(n)}</option>`).join('');
  const body=document.getElementById('addBody');
  if(tab==='div'){
    document.getElementById('addTitle').textContent='배당 기록 추가';
    body.innerHTML=`
      <label class="fl">계좌</label><select id="aAcct" onchange="divAcctPick()">${acctOpts}</select>
      <label class="fl">날짜</label><input id="aDate" type="date" value="${today()}">
      <label class="fl">종목명</label><input id="aName" type="text" list="aNames" placeholder="종목명" onchange="divNamePick()"><datalist id="aNames"></datalist>
      <div class="grid2"><div><label class="fl">1주당 배당금</label><input id="aPer" type="number" inputmode="decimal" placeholder="0" oninput="divCalcPreview()"></div>
      <div><label class="fl">수량</label><input id="aQty" type="number" inputmode="decimal" placeholder="0" oninput="divCalcPreview()"></div></div>
      <div class="grid2"><div><label class="fl">통화</label><select id="aCcy" onchange="divCalcPreview()"><option>KRW</option><option>USD</option></select></div>
      <div><label class="fl">금액 (자동계산, 수정 가능)</label><input id="aAmt" type="number" inputmode="decimal" placeholder="0"></div></div>
      <p id="aDivNote" class="note"></p>
      <label class="check"><input id="aSpecial" type="checkbox"><span>특별배당 (정기 배당이 아닌 경우)</span></label>
      <label class="check"><input id="aCash" type="checkbox" checked><span>예수금에 반영 (이미 잔액에 들어 있는 과거 배당이면 해제하세요)</span></label>
      <button class="btn primary" onclick="saveDiv()">저장</button>`;
  }else if(tab==='flow'){
    document.getElementById('addTitle').textContent='입출금 기록 추가';
    body.innerHTML=`
      <label class="fl">계좌</label><select id="aAcct">${acctOpts}</select>
      <label class="fl">날짜</label><input id="aDate" type="date" value="${today()}">
      <label class="fl">금액 (원) · =입금-출금 수식 가능</label>
      <input id="aAmt" type="text" inputmode="numeric" placeholder="=1,000,000-300,000" oninput="flowPreview()">
      <p id="aPrev" class="note"></p>
      <label class="fl">메모</label><input id="aMemo" type="text">
      <label class="check"><input id="aCash" type="checkbox" checked><span>원화 예수금에 반영 (과거 기록이면 해제하세요)</span></label>
      <button class="btn primary" onclick="saveFlow()">저장</button>`;
  }else if(tab==='trade'){
    document.getElementById('addTitle').textContent='매매 기록 추가';
    body.innerHTML=`
      <label class="fl">계좌</label><select id="aAcct">${acctOpts}</select>
      <label class="fl">날짜</label><input id="aDate" type="date" value="${today()}">
      <label class="fl">종목명</label><input id="aName" type="text">
      <div class="grid2"><div><label class="fl">구분</label><select id="aType"><option>매수</option><option>매도</option></select></div>
      <div><label class="fl">통화</label><select id="aCcy"><option>KRW</option><option>USD</option></select></div></div>
      <div class="grid2"><div><label class="fl">수량</label><input id="aQty" type="number" inputmode="numeric"></div>
      <div><label class="fl">단가</label><input id="aPrice" type="number" inputmode="decimal"></div></div>
      <label class="fl">수수료·세금</label><input id="aFee" type="number" inputmode="decimal" placeholder="0">
      <p class="note">보유 종목 수량·평균단가는 시트 보유종목 탭에서 관리합니다. 매매 기록은 실현손익 계산용이에요.</p>
      <button class="btn primary" onclick="saveTrade()">저장</button>`;
  }else{
    document.getElementById('addTitle').textContent='예수금 수정';
    body.innerHTML=`
      <label class="fl">계좌</label><select id="aAcct" onchange="fillCash()">${acctOpts}</select>
      <label class="fl">원화 예수금</label><input id="aCashKrw" type="number" inputmode="numeric">
      <label class="fl">달러 예수금</label><input id="aCashUsd" type="number" inputmode="decimal">
      <p class="note">종목 추가·수정은 시트 보유종목 탭에서 하시면 동기화로 가져옵니다.</p>
      <button class="btn primary" onclick="saveCash()">저장</button>`;
    fillCash();
  }
  document.getElementById('addModal').classList.remove('hidden');
  if(tab==='div')divAcctPick();
}
function closeAdd(){document.getElementById('addModal').classList.add('hidden')}
function fillCash(){const a=db.accounts.find(x=>x.name===document.getElementById('aAcct').value);
  document.getElementById('aCashKrw').value=a?num(a.cashKrw):'';document.getElementById('aCashUsd').value=a?num(a.cashUsd):''}
function saveCash(){const a=db.accounts.find(x=>x.name===document.getElementById('aAcct').value);if(!a)return;
  a.cashKrw=num(document.getElementById('aCashKrw').value);a.cashUsd=num(document.getElementById('aCashUsd').value);
  save();closeAdd();render()}
function divTaxRate(acct){
  if(acct==='KB 종합'||acct==='미래 해외')return 0.15;
  if(['미래 종합','NH 종합','미래 JAY','미래 RUI','미래 YUI'].includes(acct))return 0.154;
  return 0;
}
function divAcctPick(){
  const acct=document.getElementById('aAcct').value;
  const dl=document.getElementById('aNames');if(!dl)return;
  dl.innerHTML=db.holdings.filter(h=>h.account===acct&&num(h.qty)>0).map(h=>`<option value="${esc(h.name)}">`).join('');
  divNamePick();
}
function divNamePick(){
  const acct=document.getElementById('aAcct').value,name=document.getElementById('aName').value.trim();
  const h=db.holdings.find(x=>x.account===acct&&x.name===name);
  if(h){document.getElementById('aQty').value=num(h.qty);
    document.getElementById('aCcy').value=h.currency==='USD'?'USD':'KRW';}
  divCalcPreview();
}
function divCalcPreview(){
  const per=num(document.getElementById('aPer').value),qty=num(document.getElementById('aQty').value);
  const acct=document.getElementById('aAcct').value,ccy=document.getElementById('aCcy').value;
  const rate=divTaxRate(acct);
  if(per&&qty){const amt=per*qty*(1-rate);
    document.getElementById('aAmt').value=ccy==='USD'?Math.round(amt*100)/100:Math.round(amt);}
  document.getElementById('aDivNote').textContent=rate?`과세 ${rate*100}% 차감 후 금액입니다.`:'비과세 계좌입니다.';
}
function saveDiv(){
  const name=document.getElementById('aName').value.trim(),amt=num(document.getElementById('aAmt').value);
  if(!name||!amt){alert('종목명과 금액을 입력해 주세요.');return}
  const acct=document.getElementById('aAcct').value,ccy=document.getElementById('aCcy').value;
  db.dividends.unshift({account:acct,date:document.getElementById('aDate').value||today(),name,currency:ccy,amount:amt,krwManual:'',krw:toKrw(amt,ccy),memo:document.getElementById('aSpecial').checked?'특별배당':''});
  if(document.getElementById('aCash').checked){const a=db.accounts.find(x=>x.name===acct);
    if(a){if(ccy==='USD')a.cashUsd=num(a.cashUsd)+amt;else a.cashKrw=num(a.cashKrw)+amt}}
  save();closeAdd();render();
}
function flowPreview(){const p=parseFlowExpr(document.getElementById('aAmt').value);
  document.getElementById('aPrev').textContent=p?`입금 ${fmt(p.dep)}원 · 출금 ${fmt(p.wd)}원 · 순금액 ${fmt(p.net)}원`:'형식을 확인해 주세요. 예: =1,000,000-300,000'}
function saveFlow(){
  const raw=document.getElementById('aAmt').value.trim();const p=parseFlowExpr(raw);
  if(!p||(p.dep===0&&p.wd===0)){alert('금액을 입력해 주세요. 예: =1,000,000-300,000');return}
  const acct=document.getElementById('aAcct').value;
  const formula=raw.startsWith('=')||/[+-]/.test(raw.replace(/^-/,''))?('='+raw.replace(/^=/,'').replace(/,/g,'')):String(p.net);
  db.flows.unshift({account:acct,date:document.getElementById('aDate').value||today(),formula,dep:p.dep,wd:p.wd,net:p.net,memo:document.getElementById('aMemo').value.trim()});
  if(document.getElementById('aCash').checked){const a=db.accounts.find(x=>x.name===acct);if(a)a.cashKrw=num(a.cashKrw)+p.net}
  save();closeAdd();render();
}
function saveTrade(){
  const name=document.getElementById('aName').value.trim();
  if(!name||!num(document.getElementById('aQty').value)){alert('종목명과 수량을 입력해 주세요.');return}
  db.trades.unshift({account:document.getElementById('aAcct').value,date:document.getElementById('aDate').value||today(),name,code:'',market:'',currency:document.getElementById('aCcy').value,type:document.getElementById('aType').value,qty:num(document.getElementById('aQty').value),price:num(document.getElementById('aPrice').value),fee:num(document.getElementById('aFee').value),memo:''});
  save();closeAdd();render();
}

// ---------- 동기화 ----------
let autoTimer=null,syncing=false;
function syncReady(){return safeGet(KEY_READY)==='1'}
function isDirty(){return safeGet(KEY_DIRTY)==='1'}
function setSyncState(t,color){const el=document.getElementById('syncState');el.textContent=t;el.style.color=color||''}
function refreshSyncState(){
  if(!safeGet(KEY_URL))setSyncState('동기화 미연결','#94a3b8');
  else if(!syncReady())setSyncState('동기화 첫 불러오기 필요','#d97706');
  else if(isDirty())setSyncState('동기화 반영 대기·실패','#e11d48');
  else setSyncState('동기화됨','#0d9488');
}
function markDirty(){safeSet(KEY_DIRTY,'1');refreshSyncState();scheduleAutoPush()}
function scheduleAutoPush(){if(!safeGet(KEY_URL)||!syncReady())return;clearTimeout(autoTimer);autoTimer=setTimeout(()=>pushSheet(true),1500)}
function setStatus(t){document.getElementById('syncStatus').textContent=t}
function openSync(){document.getElementById('scriptUrl').value=safeGet(KEY_URL)||'';document.getElementById('syncModal').classList.remove('hidden')}
function closeSync(){document.getElementById('syncModal').classList.add('hidden')}
function saveScriptUrl(){
  const v=document.getElementById('scriptUrl').value.trim();
  if(v!==(safeGet(KEY_URL)||'')){safeSet(KEY_READY,'0');safeSet(KEY_SYNC_AT,'')}
  safeSet(KEY_URL,v);refreshSyncState();
  setStatus(syncReady()?'웹 앱 URL을 저장했어요.':'웹 앱 URL을 저장했어요. 시트에서 불러오기부터 눌러 주세요.');
}
function scriptUrl(){return (safeGet(KEY_URL)||document.getElementById('scriptUrl').value||'').trim()}
function refreshData(){if(syncReady()&&!isDirty())pullSheet(true);else if(isDirty())scheduleAutoPush();else openSync()}
async function fetchSheet(url){const res=await fetch(url);const data=await res.json();if(!data||!Array.isArray(data.accounts))throw new Error('형식이 올바르지 않아요.');return data}
async function pullSheet(auto){
  const url=scriptUrl();
  if(!url){if(!auto)setStatus('먼저 웹 앱 URL을 저장해 주세요.');return}
  if(auto&&!syncReady())return;
  if(auto&&isDirty()){scheduleAutoPush();return}
  if(!auto&&db.accounts.length&&!confirm('시트 내용으로 이 기기 데이터를 덮어쓸까요?'))return;
  if(!auto)setStatus('시트에서 불러오는 중...');
  try{
    const data=await fetchSheet(url);
    if(!data.accounts.length&&db.accounts.length){setStatus('시트가 비어 있어 불러오기를 중단했어요.');return}
    // 시트에서 직접 고친 내용은 updatedAt이 바뀌지 않으므로, 불러올 때는 항상 시트 내용을 적용한다.
    db={fx:num(data.fx),accounts:data.accounts,holdings:data.holdings||[],dividends:data.dividends||[],flows:data.flows||[],trades:data.trades||[]};
    normalizeDates();
    suppressAuto=true;save();suppressAuto=false;
    safeSet(KEY_READY,'1');safeSet(KEY_DIRTY,'0');safeSet(KEY_SYNC_AT,data.updatedAt||new Date().toISOString());
    render();refreshSyncState();if(!auto)closeSync();
  }catch(e){setSyncState('동기화 불러오기 실패','#e11d48');if(!auto)setStatus('불러오기 실패: '+e.message)}
}
async function pushSheet(auto){
  const url=scriptUrl();
  if(!url){if(!auto)setStatus('먼저 웹 앱 URL을 저장해 주세요.');return}
  if(auto&&!syncReady())return;
  if(syncing){scheduleAutoPush();return}
  // 충돌 확인: 시트가 마지막 동기화 이후 바뀌었으면 덮지 않음
  try{
    const remote=await fetchSheet(url);
    const lastAt=safeGet(KEY_SYNC_AT)||'';
    if(remote.updatedAt&&lastAt&&remote.updatedAt>lastAt){
      setSyncState('동기화 확인 필요 · 시트와 앱이 모두 바뀜','#e11d48');
      if(!auto)setStatus('시트와 앱이 모두 바뀌어 자동 반영을 멈췄어요. 최신 쪽을 골라 불러오기 또는 반영을 다시 눌러 주세요.');
      if(auto)return;
      if(!confirm('시트 내용이 앱보다 최신입니다. 그래도 앱 내용으로 시트를 덮을까요?'))return;
    }
  }catch(e){if(auto){setSyncState('동기화 반영 실패','#e11d48');return}}
  if(!auto&&syncReady()&&!confirm('앱 내용으로 시트를 덮어쓸까요?'))return;
  syncing=true;setSyncState('동기화 반영 중...','#d97706');
  if(!auto)setStatus('시트에 반영하는 중...');
  const updatedAt=new Date().toISOString();
  try{
    await fetch(url,{method:'POST',mode:'no-cors',headers:{'Content-Type':'text/plain'},body:JSON.stringify({...db,updatedAt})});
    safeSet(KEY_READY,'1');safeSet(KEY_DIRTY,'0');safeSet(KEY_SYNC_AT,updatedAt);
    refreshSyncState();if(!auto)setStatus('반영 요청 완료. 시트에서 확인해 보세요.');
  }catch(e){safeSet(KEY_DIRTY,'1');setSyncState('동기화 반영 실패','#e11d48');if(!auto)setStatus('반영 실패: '+e.message)}
  finally{syncing=false}
}
function copyScriptCode(){
  const code=SCRIPT_CODE;
  navigator.clipboard.writeText(code).then(()=>setStatus('Apps Script 코드를 복사했어요. stock 시트 > 확장 프로그램 > Apps Script에 붙여넣으세요.'));
}
const SCRIPT_CODE = `// STOCK 앱 동기화 (stock 시트용)
function sh_(name){return SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name)}
function fmtDate_(v){
  if(v instanceof Date)return Utilities.formatDate(v,'Asia/Seoul','yyyy-MM-dd');
  if(typeof v==='number'&&v>=20000&&v<=80000)return Utilities.formatDate(new Date(Date.UTC(1899,11,30)+Math.floor(v)*86400000),'UTC','yyyy-MM-dd');
  return String(v||'');
}
function rows_(name,cols){
  const sh=sh_(name);if(!sh)return[];
  const last=sh.getLastRow();if(last<3)return[];
  return sh.getRange(3,1,last-2,cols).getValues();
}
// 배당 금액(E열) 표시: USD는 소수점 2자리, KRW는 정수. 시트에서 직접 입력할 때 자동 적용.
function divAmountFormat_(sh,row){
  const ccy=String(sh.getRange(row,4).getValue()||'KRW');
  const cell=sh.getRange(row,5);
  cell.setNumberFormat(ccy==='USD'?'#,##0.00':'#,##0');
  const v=cell.getValue();
  if(typeof v==='number')cell.setValue(ccy==='USD'?Math.round(v*100)/100:Math.round(v));
}
// 매매 단가(I열)·수수료(J열)도 통화(F열)에 맞춰 USD 소수점 2자리, KRW 정수.
function tradeAmountFormat_(sh,row){
  const ccy=String(sh.getRange(row,6).getValue()||'KRW');
  [9,10].forEach(function(col){
    const cell=sh.getRange(row,col);
    cell.setNumberFormat(ccy==='USD'?'#,##0.00':'#,##0');
    const v=cell.getValue();
    if(typeof v==='number')cell.setValue(ccy==='USD'?Math.round(v*100)/100:Math.round(v));
  });
}
// 배당 자동계산: 1주당 배당금(J열)×수량(K열)에 계좌별 과세를 적용해 금액(E열)에 넣는다.
// 해외(KB 종합·미래 해외) 15%, 과세 계좌 15.4%, 나머지(연금·ISA 등) 비과세.
function divCalc_(sh,row){
  const acct=String(sh.getRange(row,1).getValue()||'');
  const per=Number(sh.getRange(row,10).getValue());
  const qty=Number(sh.getRange(row,11).getValue());
  if(!per||!qty)return;
  let rate=0;
  if(acct==='KB 종합'||acct==='미래 해외')rate=0.15;
  else if(['미래 종합','NH 종합','미래 JAY','미래 RUI','미래 YUI'].indexOf(acct)>=0)rate=0.154;
  const ccy=String(sh.getRange(row,4).getValue()||'KRW');
  const amt=per*qty*(1-rate);
  sh.getRange(row,5).setValue(ccy==='USD'?Math.round(amt*100)/100:Math.round(amt));
  divAmountFormat_(sh,row);
}
// 수량(K열) 자동 입력: 계좌+종목명으로 보유종목 탭 수량을 가져온다. 직접 고치면 그 값이 우선한다.
function divQtyFill_(sh,row){
  const acct=String(sh.getRange(row,1).getValue()||'');
  const name=String(sh.getRange(row,3).getValue()||'');
  if(!acct||!name)return;
  const hold=sh_('보유종목');if(!hold)return;
  const last=hold.getLastRow();if(last<3)return;
  const vals=hold.getRange(3,1,last-2,7).getValues();
  for(let i=0;i<vals.length;i++){
    if(String(vals[i][0])===acct&&String(vals[i][2])===name){
      sh.getRange(row,11).setValue(Number(vals[i][6])||'');
      break;
    }
  }
  divCalc_(sh,row);
}
function onEdit(e){
  const sh=e.range.getSheet();
  const col=e.range.getColumn(),row=e.range.getRow();
  if(row<3)return;
  if(sh.getName()==='배당'&&(col===1||col===3)){
    for(let r=row;r<row+e.range.getNumRows();r++)divQtyFill_(sh,r);
  }else if(sh.getName()==='배당'&&(col===10||col===11)){
    for(let r=row;r<row+e.range.getNumRows();r++)divCalc_(sh,r);
  }else if(sh.getName()==='배당'&&(col===4||col===5)){
    for(let r=row;r<row+e.range.getNumRows();r++)divAmountFormat_(sh,r);
  }else if(sh.getName()==='매매'&&(col===6||col===9||col===10)){
    for(let r=row;r<row+e.range.getNumRows();r++)tradeAmountFormat_(sh,r);
  }
}
function doGet(){
  const cfg=sh_('설정');
  const fx=cfg?Number(cfg.getRange('B1').getValue())||0:0;
  const accounts=[];
  if(cfg){const last=cfg.getLastRow();
    if(last>=5){const vals=cfg.getRange(5,1,last-4,3).getValues();
      for(let i=0;i<vals.length;i++){const r=vals[i];if(!r[0])break;
        accounts.push({name:String(r[0]),cashKrw:Number(r[1])||0,cashUsd:Number(r[2])||0});}}}
  const holdings=rows_('보유종목',14).filter(r=>r[0]&&r[2]).map(r=>({
    account:String(r[0]),order:r[1],name:String(r[2]),code:String(r[3]||''),market:String(r[4]||''),
    currency:String(r[5]||'KRW'),qty:Number(r[6])||0,avgPrice:Number(r[7])||0,
    price:Number(r[10])||Number(r[9])||Number(r[8])||0,priceManual:r[9],target:r[11],memo:String(r[12]||''),divCycle:String(r[13]||'')}));
  const dividends=rows_('배당',9).filter(r=>r[0]&&r[1]).map(r=>({
    account:String(r[0]),date:fmtDate_(r[1]),name:String(r[2]||''),currency:String(r[3]||'KRW'),
    amount:Number(r[4])||0,krw:Number(r[7])||Number(r[6])||Number(r[5])||0,krwManual:r[6],memo:String(r[8]||'')}));
  const flowSh=sh_('입출금');let flows=[];
  if(flowSh&&flowSh.getLastRow()>=3){
    const n=flowSh.getLastRow()-2;
    const vals=flowSh.getRange(3,1,n,7).getValues();
    const forms=flowSh.getRange(3,3,n,1).getFormulas();
    flows=vals.map((r,i)=>({r,f:forms[i][0]})).filter(x=>x.r[0]&&x.r[1]).map(x=>({
      account:String(x.r[0]),date:fmtDate_(x.r[1]),formula:x.f||String(x.r[2]||''),
      dep:Number(x.r[3])||0,wd:Number(x.r[4])||0,net:Number(x.r[5])||0,memo:String(x.r[6]||'')}));
  }
  const trades=rows_('매매',11).filter(r=>r[0]&&r[1]).map(r=>({
    account:String(r[0]),date:fmtDate_(r[1]),name:String(r[2]||''),code:String(r[3]||''),market:String(r[4]||''),
    currency:String(r[5]||'KRW'),type:String(r[6]||'매수'),qty:Number(r[7])||0,price:Number(r[8])||0,
    fee:Number(r[9])||0,memo:String(r[10]||'')}));
  const updatedAt=PropertiesService.getScriptProperties().getProperty('updatedAt')||'';
  return ContentService.createTextOutput(JSON.stringify({fx,accounts,holdings,dividends,flows,trades,updatedAt}))
    .setMimeType(ContentService.MimeType.JSON);
}
function writeRows_(name,startRow,colRanges,rows){
  const sh=sh_(name);if(!sh)return;
  const last=Math.max(sh.getLastRow(),startRow);
  colRanges.forEach(function(cr){
    sh.getRange(startRow,cr[0],last-startRow+1,cr[1]).clearContent();
  });
  if(!rows.length)return;
  colRanges.forEach(function(cr){
    const vals=rows.map(function(r){return r.slice(cr[2],cr[2]+cr[1])});
    sh.getRange(startRow,cr[0],rows.length,cr[1]).setValues(vals);
  });
}
function doPost(e){
  const d=JSON.parse(e.postData.contents);
  // 보유종목: 입력 열만 (현재가 자동/최종 수식 열 보존)
  writeRows_('보유종목',3,[[1,8,0],[10,1,8],[12,3,9]],
    (d.holdings||[]).map(h=>[h.account,h.order||'',h.name,h.code||'',h.market||'',h.currency||'KRW',h.qty||0,h.avgPrice||0,h.priceManual||'',h.target==null?'':h.target,h.memo||'',h.divCycle||'']));
  // 배당: 환산 자동/최종 수식 열 보존
  writeRows_('배당',3,[[1,5,0],[7,1,5],[9,1,6]],
    (d.dividends||[]).map(x=>[x.account,x.date,x.name,x.currency||'KRW',x.amount||0,x.krwManual||'',x.memo||'']));
  const divSh=sh_('배당');
  if(divSh)(d.dividends||[]).forEach(function(x,i){
    divSh.getRange(3+i,5).setNumberFormat(x.currency==='USD'?'#,##0.00':'#,##0');
  });
  // 입출금: 자동 합계 수식 열 보존, 금액은 수식 문자열 그대로
  writeRows_('입출금',3,[[1,3,0],[7,1,3]],
    (d.flows||[]).map(f=>[f.account,f.date,f.formula||f.net||0,f.memo||'']));
  // 매매
  writeRows_('매매',3,[[1,11,0]],
    (d.trades||[]).map(t=>[t.account,t.date,t.name,t.code||'',t.market||'',t.currency||'KRW',t.type||'매수',t.qty||0,t.price||0,t.fee||0,t.memo||'']));
  const tradeSh=sh_('매매');
  if(tradeSh)(d.trades||[]).forEach(function(t,i){
    const fmt=t.currency==='USD'?'#,##0.00':'#,##0';
    tradeSh.getRange(3+i,9).setNumberFormat(fmt);
    tradeSh.getRange(3+i,10).setNumberFormat(fmt);
  });
  // 설정: 계좌 이름·예수금만 (환율·투자총액 수식 보존)
  const cfg=sh_('설정');
  if(cfg&&d.accounts){
    cfg.getRange(5,1,13,3).clearContent();
    if(d.accounts.length)cfg.getRange(5,1,d.accounts.length,3)
      .setValues(d.accounts.map(a=>[a.name,a.cashKrw||0,a.cashUsd||0]));
  }
  if(d.updatedAt)PropertiesService.getScriptProperties().setProperty('updatedAt',d.updatedAt);
  return ContentService.createTextOutput(JSON.stringify({ok:true})).setMimeType(ContentService.MimeType.JSON);
}`;

load();render();refreshSyncState();
if(syncReady()){if(isDirty())scheduleAutoPush();else pullSheet(true)}
window.addEventListener('online',()=>{if(isDirty())scheduleAutoPush()});
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});

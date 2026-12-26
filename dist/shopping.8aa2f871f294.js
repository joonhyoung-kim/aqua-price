'use strict';
/* Shopping actions share the search engine's current result and watch store. */
(()=>{
 const dialog=$('#shopDialog'),content=$('#shopContent'),note=$('#marketNote');
 const ids=new Set();
 const fmt=n=>money(n)+'원';
 const text=escapeHtml;
 const seller=p=>AquaCatalog.sellerDisplay(catalogQuery.seller(p.sellerId));
 const detailDate=iso=>new Date(iso).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'numeric',day:'numeric'});
 const buyLink=p=>'<a class="shop-buy" target="_blank" rel="noopener noreferrer" href="'+text(p.sourceUrl)+'">판매처 보기 ↗</a>';
 const button=(action,label,id='')=>'<button type="button" data-shop="'+action+'" data-id="'+text(id)+'">'+text(label)+'</button>';
 let products=new Map(),current=null,series=null,openId='',lastTrigger=null;
 const dock=$('#compareDock');
 function syncSelections(){
   dock.hidden=!ids.size;
   $('#reviewSelection').textContent=ids.size>1?'비교하기 ('+ids.size+')':'1개 선택 · 비용 계산';
   $('#pickedHint').textContent=ids.size===1?'하나 더 담아 비교하세요':ids.size+'개 선택 · 최대 4개';
   const selected=[...ids].map(id=>products.get(id)).filter(Boolean);
   $('#pickedItems').innerHTML=selected.map(p=>{
     const photo=AquaCatalog.usablePhoto(p);
     return '<button type="button" data-shop="unpick" data-id="'+text(p.id)+'" aria-label="'+text(p.name)+' 비교 제외" title="'+text(p.name)+' 제외">'+
       (photo?'<img src="'+text(photo)+'" alt="" referrerpolicy="no-referrer">':text(p.name.slice(0,2)))+'<span aria-hidden="true">×</span></button>';
   }).join('');
   document.querySelectorAll('[data-shop="pick"]').forEach(b=>{
     const chosen=ids.has(b.dataset.id);
     b.setAttribute('aria-pressed',String(chosen));
     b.textContent=chosen?'✓ 담음':'+ 비교';
     const p=products.get(b.dataset.id);
     if(p)b.setAttribute('aria-label',b.textContent+' · '+p.name+(chosen?' 비교에서 빼기':' 비교에 담기'));
     b.closest('.card')?.classList.toggle('picked-card',!!b.closest('.card').querySelector('[data-shop="pick"][aria-pressed="true"]'));
   });
 }
 function show(title,body){
   $('#shopHeading').textContent=title;
   content.innerHTML=body;
   if(!dialog.open){lastTrigger=document.activeElement;dialog.showModal();}
   content.scrollTop=0;
 }
 dialog.addEventListener('close',()=>{openId='';lastTrigger?.focus({preventScroll:true});});
 $('#shopClose').onclick=()=>dialog.close();
 dialog.addEventListener('click',e=>{if(e.target===dialog&&e.clientX!==0){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();}});
 const checkout=p=>{
   const cost=AquaCatalog.priceWithShipping(p,filters.wantedQty);
   if(!cost)return '배송·추가 비용 별도 확인';
   return (cost.complete?'예상 합계 ':'상품 + 기본배송 ')+fmt(cost.total)+(cost.complete?'':' · 지역·포장비 별도 확인');
 };
 function value(p){
   const u=AquaCatalog.unitPrice(p);
   return u?u.unit+'당 '+fmt(u.amount):'단가 미확인';
 }
 function costLabel(p){
   if(!AquaCatalog.comparisonStatus(p).comparable)return AquaCatalog.comparisonStatus(p).label;
   return (p.priceCondition?p.priceCondition+' ':'')+fmt(p.price.amount);
 }
 const quotes=new Map();
 function quoteForm(p){
   if(!AquaCatalog.comparisonStatus(p).comparable)return '판매가 확인 필요';
   const field=(key,label,placeholder,val='',min=0)=>'<label>'+label+'<input class="cost-input" type="number" data-fee="'+key+'" aria-label="'+text(seller(p)+' '+p.name+' '+label)+'" min="'+min+'" step="1" max="'+(key==='packs'?100000:999999999)+'" inputmode="numeric" placeholder="'+placeholder+'" value="'+val+'"></label>';
   const q=quotes.get(p.id)||{};
   return '<div class="quote">'+field('combined','전체 부대비용','합계 직접 입력',q.combined)+
    '<details'+(q.expanded?' open':'')+'><summary>항목별 계산</summary>'+field('shipping','배송비','직접 입력',q.shipping)+field('packaging','포장비','미확인',q.packaging)+field('regional','지역 추가금','미확인',q.regional)+
    '<button type="button" class="no-extra">포장·지역비 없음</button></details>'+field('packs','구매 묶음 수','수량',q.packs??p.minimumOrderPacks??1,1)+'<span class="quote-policy"></span><span class="quote-base"></span><b class="quote-result" aria-live="polite"></b></div>';
 }
 function bindQuote(el,p,target){
   const fields=Object.fromEntries([...el.querySelectorAll('input')].map(f=>[f.dataset.fee,f]));
   const read=f=>!f.validity.valid?NaN:f.value===''?undefined:f.valueAsNumber;
   const update=()=>{
     const values=Object.fromEntries(Object.entries(fields).map(([k,f])=>[k,read(f)]));
     quotes.set(p.id,{...Object.fromEntries(Object.entries(fields).map(([k,f])=>[k,f.value])),expanded:el.querySelector('details').open});
     const q=AquaCatalog.orderQuote(p,values.packs,values);
     const auto=AquaCatalog.orderQuote(p,values.packs,{});
     fields.shipping.placeholder=auto?.shipping!=null?'자동 '+fmt(auto.shipping):'직접 입력';
     el.querySelector('.quote-base').textContent=q?'상품 '+fmt(q.subtotal)+(values.combined!==undefined?' · 합계 직접 입력':q.shipping!==null?' · 배송 '+fmt(q.shipping):' · 배송 미확인'):'수량 확인 필요';
     target.textContent=!q?'수량 확인':Object.values(values).some(Number.isNaN)?'정수로 입력':q.total==null?'비용 확인 필요':fmt(q.total);
     target.classList.toggle('priced',q?.total!=null);
     const status=el.querySelector('.quote-result');
     status.textContent=q?.total!=null?'예상 '+fmt(q.total):'';
     const policy=p.shippingPolicy;
     el.querySelector('.quote-policy').textContent=auto?.shipping!=null&&policy?.freeThreshold!=null?fmt(policy.freeThreshold)+' 이상 기본배송 무료':'';
   };
   el.addEventListener('input',e=>{
     if(e.target===fields.combined&&fields.combined.value!=='')for(const k of ['shipping','packaging','regional'])fields[k].value='';
     else if(e.target!==fields.packs&&e.target!==fields.combined)fields.combined.value='';
     update();
   });
   el.querySelector('.no-extra').onclick=()=>{fields.combined.value='';fields.packaging.value=fields.regional.value='0';update();};
   update();
 }
 function compare(group=null){
   const rows=group?group.offers:[...ids].map(id=>products.get(id)).filter(Boolean);
   if(!rows.length){if(dialog.open)dialog.close();return;}
   const quantities=rows.map(p=>AquaCatalog.purchaseFacts(p));
   const same=rows.every(p=>AquaCatalog.exactIdentity(p)?.key&&AquaCatalog.exactIdentity(p).key===AquaCatalog.exactIdentity(rows[0])?.key);
   const fields=[
     ['상품',p=>'<span class="compare-photo">'+(AquaCatalog.usablePhoto(p)?'<img width="72" height="72" src="'+text(p.photo.url)+'" alt="" referrerpolicy="no-referrer">':'사진 없음')+'</span><b>'+text(p.name)+'</b><br><span class="compare-seller">'+text(seller(p))+'</span>'],
     ['판매가',p=>'<strong>'+text(costLabel(p))+'</strong>'],
     ['규격', (p,i)=>text(AquaCatalog.offerSpec(p))+(quantities[i].count&&!AquaCatalog.offerSpec(p).includes(quantities[i].count+quantities[i].unit)?' · '+quantities[i].count+text(quantities[i].unit):'')],
     ['단가',p=>text(value(p))],
     ['기본 조건',p=>text(checkout(p))],
     ['확인일',p=>text(detailDate(p.observedAt))+(AquaCatalog.observationAge(p).stale?'<br>재확인 필요':'')],
     ['비용 (원)',quoteForm],
     ['내 합계',p=>'<output class="my-total">입력 전</output>'],
     ['이동',p=>buyLink(p)+(group?'':button('drop','제외',p.id))]
   ];
   show(group?'판매처별 비교 · '+group.label:'선택한 상품 '+rows.length+'개', '<p>'+(same?text(AquaCatalog.exactIdentity(rows[0]).basis)+' · 가격 조건과 배송비는 판매처별로 다릅니다.':'품종·크기·등급·구성이 다를 수 있어요. 같은 단위인지 먼저 확인하세요.')+'</p>'+
    (rows.length>2?'<p class="swipe-tip">표를 옆으로 밀면 나머지 상품도 볼 수 있어요.</p>':'')+'<div class="side-scroll" tabindex="0" aria-label="선택 상품 비교"><table>'+fields.map(([name,cell])=>'<tr><th scope="row">'+name+'</th>'+rows.map((p,i)=>'<td>'+cell(p,i)+'</td>').join('')+'</tr>').join('')+'</table></div><p>각 상품을 따로 주문할 때의 예상 금액입니다. 전체 부대비용을 입력하거나 항목별로 계산하세요. 항목별 배송비를 비워 두면 확인된 기본 요금과 무료배송 기준을 적용합니다. 추가 비용이 없을 때만 0원을 선택하세요. 합배송·쿠폰은 반영하지 않습니다.</p>');
   content.querySelectorAll('.compare-photo img').forEach(img=>{
     const missing=()=>{img.parentElement.textContent='사진 없음';};
     if(img.complete&&!img.naturalWidth)missing();else img.addEventListener('error',missing,{once:true});
   });
   content.querySelectorAll('.quote').forEach(el=>{
     const i=el.closest('td').cellIndex-1;
     bindQuote(el,rows[i],content.querySelectorAll('.my-total')[i]);
   });
 }
 function chart(points){
   if(points.length<2)return '<p>확인 기록이 한 건입니다. 다음 수집부터 가격 변화를 보여 드립니다.</p>';
   const amounts=points.map(x=>x[1]),lo=Math.min(...amounts),hi=Math.max(...amounts);
   const a=Date.parse(points[0][0]),b=Date.parse(points.at(-1)[0]);
   const coords=points.map(([d,v])=>[12+376*(Date.parse(d)-a)/Math.max(1,b-a),hi===lo?50:86-72*(v-lo)/(hi-lo)]);
   return '<div class="plot"><span>기간 최저 <b>'+fmt(lo)+'</b></span><span>최고 <b>'+fmt(hi)+'</b></span>'+
    '<svg viewBox="0 0 400 100" role="img" aria-label="가격 기록 '+points.length+'건"><path d="M12 14H388 M12 50H388 M12 86H388" stroke="#d8e7e1" stroke-dasharray="4 4"/><polyline points="'+coords.join(' ')+'" fill="none" stroke="#00766b" stroke-width="3"/>'+
    coords.map(([x,y])=>'<circle cx="'+x+'" cy="'+y+'" r="4" fill="#00645b"/>').join('')+'</svg>'+
    '<span>'+text(detailDate(points[0][0]))+'</span><span>'+text(detailDate(points.at(-1)[0]))+'</span></div>'+
    '<details><summary>확인한 가격 '+points.length+'건 보기</summary>'+points.slice().reverse().map(([at,n])=>'<p>'+text(formatTime(at))+' · '+fmt(n)+'</p>').join('')+'</details>';
 }
 function trend(p){
   openId=p.id;
   const watch=window.aquaWatch.read().watches.find(w=>w.id===p.id);
   show('가격 추이와 알림','<h3>'+text(p.name)+'</h3><p>'+text(seller(p))+' · '+text(AquaCatalog.relativeObservation(p))+'</p>'+
    '<strong class="big-price">'+text(costLabel(p))+'</strong> <span>'+text(value(p))+'</span><p>'+text(checkout(p))+'</p>'+
    (p.priceEvidence&&AquaCatalog.httpsUrl(p.priceEvidence)?'<p><a href="'+text(p.priceEvidence)+'" target="_blank" rel="noopener noreferrer">판매처 가격 확인 근거 ↗</a> · 재고는 별도 확인</p>':'')+
    '<div id="trendPlot">가격 기록을 읽는 중…</div><form id="priceAlert"><label for="alertPrice">목표 상품 가격 (원 이하)</label>'+
    '<div><input id="alertPrice" type="number" required min="1" max="999999999" step="1" inputmode="numeric" value="'+(Number.isSafeInteger(watch?.targetPrice)?watch.targetPrice:'')+'" placeholder="예: 5000"><button type="submit">알림 저장</button></div>'+
    '<p>최근 7일 안에 새로 확인한 상품 가격이 목표가 이하로 내려가면 알려 드려요. 배송비와 회원가는 제외합니다.</p><output id="alertResult" aria-live="polite"></output></form><div class="alert-tools"><button type="button" data-alert-toggle>기기 알림 켜기</button><p data-alert-mode></p></div>'+buyLink(p));
   window.aquaAlerts?.refresh();
   $('#priceAlert').onsubmit=e=>{
     e.preventDefault();
     const targetPrice=Number($('#alertPrice').value);
     if(!Number.isSafeInteger(targetPrice)||targetPrice<=0)return;
     const last=AquaCatalog.watchObservation(catalog,p.id);
     window.aquaWatch.set({id:p.id,name:p.name,targetPrice,restock:!!watch?.restock,enabled:true,last});
     window.aquaAlerts?.sync();
     render(false);
     $('#alertResult').textContent=(window.aquaWatch.persistent()?'목표 가격을 저장했습니다.':'저장 공간이 없어 이번 화면에서만 유지됩니다.')+(last.price!==null&&last.price<=targetPrice?' 현재 목표가 이하입니다.':'');
   };
   if(!series)series=fetch('trends.json',{cache:'no-cache'}).then(r=>{if(!r.ok)throw Error('trends');return r.json();});
   series.then(data=>{
     if(openId!==p.id||!$('#trendPlot'))return;
     const points=(data[p.id]||[]).filter(([at,n])=>Number.isSafeInteger(n)&&n>0&&Date.parse(at)<=Date.parse(p.observedAt));
     $('#trendPlot').innerHTML=chart(points);
   }).catch(()=>{series=null;if(openId===p.id&&$('#trendPlot'))$('#trendPlot').textContent='가격 기록을 불러오지 못했습니다. 잠시 후 다시 열어 주세요.';});
 }
 $('#reviewSelection').onclick=()=>compare();
 $('#clearSelection').onclick=()=>{quotes.clear();ids.clear();syncSelections();};
 document.addEventListener('click',e=>{
   const b=e.target.closest('[data-shop]');
   if(!b)return;
   const id=b.dataset.id,p=products.get(id);
   switch(b.dataset.shop){
     case 'pick':
       if(ids.has(id)){quotes.delete(id);ids.delete(id);}
       else if(ids.size===4){show('상품은 4개까지 선택할 수 있어요','<p>선택 비교에서 다른 상품을 제외하고 다시 추가해 주세요.</p>'+button('review','선택 목록 보기'));return;}
       else if(p)ids.add(id);
       syncSelections();break;
     case 'unpick':quotes.delete(id);ids.delete(id);syncSelections();break;
     case 'drop':quotes.delete(id);ids.delete(id);syncSelections();compare();break;
     case 'review':compare();break;
     case 'model':if(models.has(id))compare(models.get(id));break;
     case 'trend':if(p)trend(p);break;
     case 'recover':filters.sort='low';searchSortChosen=true;render();break;
     case 'retry':b.disabled=true;b.textContent='불러오는 중…';loadStore();break;
     case 'recent':filters.observedDays=filters.observedDays==='7'?'all':'7';render();break;
     case 'events':$('#observationPanel details').open=true;$('#observationPanel').scrollIntoView({block:'start'});break;
   }
 });

 const view=$('#resultView');
 function reflectView(){
   document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===view.value)));
 }
 $('#viewSwitch').addEventListener('click',e=>{
   const b=e.target.closest('button[data-view]');
   if(!b)return;
   view.value=b.dataset.view;view.dispatchEvent(new Event('change'));
 });
 view.addEventListener('change',reflectView);
 reflectView();
 $('#openAlerts').onclick=()=>{
   const panel=$('#observationPanel');
   panel.querySelector('details').open=true;
   panel.querySelector('summary').focus({preventScroll:true});
   panel.scrollIntoView({block:'start'});
 };
 const narrow=matchMedia('(max-width:570px)');
 function placeRecent(){
   if(narrow.matches)$('#viewSwitch').before(note);
   else $('#quickConditions').append(note);
 }
 narrow.addEventListener('change',placeRecent);placeRecent();
 document.addEventListener('pointerdown',e=>{if(!e.target.closest('#search, #searchSuggestions'))closeSuggestions();});
 document.addEventListener('focusin',e=>{if(!e.target.closest('#search, #searchSuggestions'))closeSuggestions();});
 $('#sellerComparisons').addEventListener('click',e=>{
   if(!e.target.closest('[data-more-sellers]'))return;
   const index=comparisonLimit;
   const expanded=Array.from(e.currentTarget.querySelectorAll('.seller-comparison[open]'),d=>d.id);
   comparisonLimit+=12;render(false);
   for(const id of expanded){const el=document.getElementById(id);if(el)el.open=true;}
   $('#exact-comparison-'+index+' summary')?.focus();
 });
 const models=new Map();
 let modelCatalog=null;
 const previous=renderWorkspaceUI;
 renderWorkspaceUI=function(){
   previous();
   if(current!==catalog){current=catalog;products=new Map(catalog.products.map(p=>[p.id,p]));}
   const ready=catalog.status==='ready';
   if(ready&&!catalog.partial&&modelCatalog!==catalog&&filters.type!=='live'){
     models.clear();
     for(const g of AquaCatalog.compareSellers(catalog.products.filter(p=>p.type==='gear'))){
       if(!g.candidate)for(const p of g.offers)models.set(p.id,g);
     }
     modelCatalog=catalog;
   }
   const box=$('#grid .empty');
   note.hidden=!ready;
   if(!ready){
     dock.hidden=true;
     if(box&&catalog.status==='error'){box.innerHTML='<strong>상품을 불러오지 못했습니다</strong><p>연결 상태를 확인한 후 다시 시도해 주세요.</p>'+button('retry','다시 시도');$('#dataStatus').textContent='';}
     return;
   }
   const result=catalogQuery.view(filters).result;
   if($('#compareProducts').hidden===false){
     const groups=AquaCatalog.compareSellers(result.rows);
     $('#compareProducts').textContent=filters.compareAcross?'비교 닫기':'판매처 비교';
     $('#compareProducts').title=groups.length+'개 그룹의 판매 가격 보기';
     if(filters.compareAcross&&groups.length){
       const title=document.createElement('div');title.className='compare-heading';
       title.innerHTML='<b>판매처별 가격 비교 · '+groups.length.toLocaleString('ko-KR')+'개 그룹</b><p>상품명을 눌러 판매처별 가격을 펼치거나, 원하는 상품의 <strong>+ 비교</strong>를 눌러 직접 비교하세요.</p>';
       $('#sellerComparisons').prepend(title);
     }
     $('#compareProducts').setAttribute('aria-label',$('#compareProducts').textContent);
   }
   const rows=result.rows;
   const sort=$('#sort');
   const delivery=sort.querySelector('[value="delivered"]');
   const freight=sort.querySelector('[value="freight"]');
   let eligible=0,complete=0;
   for(const p of rows){
     if(!p.shippingPolicy)continue;
     const c=AquaCatalog.priceWithShipping(p,filters.wantedQty);
     if(c){eligible++;if(c.complete)complete++;}
   }
   delivery.disabled=complete===0;
   delivery.textContent='배송·포장 포함 ('+complete+')';
   freight.textContent='기본배송 합산순 ('+eligible+')';
   freight.disabled=!eligible&&filters.sort!=='freight';
   if(filters.sort==='delivered'&&!rows.length&&box){
     box.innerHTML='<strong>배송·포장비까지 확인한 상품이 없어요</strong><p>상품 가격순으로 돌아가도 검색어와 필터는 유지됩니다.</p>'+button('recover','상품 가격순으로 보기');
     $('#emptyActions').hidden=true;
   }
   if(filters.sort==='freight'){
     $('#sortStatus').hidden=false;
     $('#sortStatus').textContent='상품 가격과 기본 배송비를 합산한 '+eligible+'건을 먼저 보여 드립니다. 지역 추가금·포장비·최소 주문은 별도 확인하세요. 배송비 미확인은 뒤에 표시합니다.';
   }
   if(catalog.partial){
     $('#resultTitle').textContent=filters.query?'전체 목록 검색 중…':'최근 확인한 상품';
     if(box)box.textContent='전체 상품을 확인하고 있습니다.';
     $('#emptyActions').hidden=true;
     $('#paginationStatus').textContent='전체 상품을 불러오고 있습니다.';
     $('#moreResults').hidden=true;
   }
   const count=window.aquaWatch.read().events.length;
   const recent=filters.observedDays==='7';
   const freshCount=rows.filter(p=>Date.now()-Date.parse(p.observedAt)<=7*86400000).length;
   $('#alertDot').hidden=count===0;
   $('#openAlerts').setAttribute('aria-label','가격 알림'+(count?' '+count+'건':''));
   note.innerHTML=(catalog.partial?'<span>전체 목록 준비 중</span>':'')+
    (catalog.partial?'':button('recent','최근 7일 확인'));
   const recentButton=note.querySelector('button');
   if(recentButton){recentButton.setAttribute('aria-pressed',String(recent));recentButton.title='최근 7일 확인 상품 '+freshCount.toLocaleString('ko-KR')+'건';}
   note.hidden=!rows.length&&!recent;
   for(const node of document.querySelectorAll('#grid .card-price-time')){
     node.classList.toggle('needs-check',node.textContent.includes('재확인'));
   }
   if(!catalog.partial)$('#dataStatus').textContent='판매처 '+catalog.sellers.length+'곳 · 공개 옵션 '+catalog.products.length.toLocaleString('ko-KR')+'건 · 품절·링크 오류·가격 불일치 확인 건 제외';
   for(const o of document.querySelectorAll('#grid .offer, #sellerComparisons .offer')){
     const p=products.get(o.dataset.offerId);
     if(!p)continue;
     let actions=o.querySelector(':scope>.shop-actions');
     if(!actions){
       actions=document.createElement('div');actions.className='shop-actions';
       actions.innerHTML=button('pick','+ 비교',p.id)+button('trend','가격 추이',p.id);
       const priceBtn=actions.querySelector('[data-shop="trend"]');
       priceBtn.setAttribute('aria-label',priceBtn.textContent+' · '+p.name+' 가격 알림');
       o.append(actions);
       if(o.closest('#grid')&&o.classList.contains('live-offer')){
         const date=o.querySelector('.card-price-time'),sellerLabel=o.querySelector('.seller-label');
         if(date&&sellerLabel){
           const line=document.createElement('div');
           line.className='offer-byline';line.append(sellerLabel,date);o.append(line);
         }
       }
       const model=models.get(p.id);
       if(model&&o.closest('#grid')){
         const link=document.createElement('div');
         link.className='model-shortcut';
         link.innerHTML=button('model',(model.modelOnly?'같은 모델 ':'같은 규격 ')+new Set(model.offers.map(q=>q.sellerId)).size+'곳 비교',p.id);
         o.append(link);
       }
       if(p.linkWarning){const warn=document.createElement('div');warn.className='link-warning';warn.textContent=p.linkWarning;o.prepend(warn);}
     }
     const ship=o.querySelector('.card-shipping'),cost=p.shippingPolicy&&AquaCatalog.priceWithShipping(p,filters.wantedQty);
     if(cost&&!cost.complete&&ship){
       ship.textContent=filters.sort==='freight'?'기본배송 합산 '+fmt(cost.total):cost.shipping?'기본배송 '+fmt(cost.shipping):'기본배송 무료';
       ship.title=checkout(p);
     }
   }
   syncSelections();
 };
 // Keep operational navigation discoverable, outside the buyer's primary actions.
 $('footer').append($('.header-admin'));
 $('#observationPanel summary').textContent='가격·재입고 알림 관리 및 신고 초안';
 render(false);
})();

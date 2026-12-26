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
   $('#reviewSelection').textContent='선택 비교 ('+ids.size+'/4)';
   document.querySelectorAll('[data-shop="pick"]').forEach(b=>{
     const chosen=ids.has(b.dataset.id);
     b.setAttribute('aria-pressed',String(chosen));
     b.textContent=chosen?'✓ 선택됨':'+ 비교';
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
 function compare(){
   const rows=[...ids].map(id=>products.get(id)).filter(Boolean);
   if(!rows.length){if(dialog.open)dialog.close();return;}
   const quantities=rows.map(p=>AquaCatalog.purchaseFacts(p));
   const same=rows.every(p=>AquaCatalog.exactIdentity(p)?.key&&AquaCatalog.exactIdentity(p).key===AquaCatalog.exactIdentity(rows[0])?.key);
   const fields=[
     ['상품',p=>'<b>'+text(p.name)+'</b><br>'+text(seller(p))],
     ['판매가',p=>'<strong>'+text(costLabel(p))+'</strong>'],
     ['규격', (p,i)=>text(AquaCatalog.offerSpec(p))+(quantities[i].count&&!AquaCatalog.offerSpec(p).includes(quantities[i].count+quantities[i].unit)?' · '+quantities[i].count+text(quantities[i].unit):'')],
     ['단가',p=>text(value(p))],
     ['배송',p=>text(checkout(p))],
     ['부대비용',p=>AquaCatalog.comparisonStatus(p).comparable?'<input type="number" step="1" inputmode="numeric" min="0" max="999999999" class="cost-input" placeholder="직접 입력" aria-label="'+text(seller(p)+' '+p.name)+' 배송·포장비 합계 원">':'—'],
     ['내 합계',p=>'<output class="my-total">입력 전</output>'],
     ['확인',p=>text(AquaCatalog.relativeObservation(p))],
     ['이동',p=>buyLink(p)+button('drop','제외',p.id)]
   ];
   show('선택한 상품 '+rows.length+'개', '<p>'+(same?'같은 규격으로 확인한 상품입니다. 가격 조건과 배송비는 판매처별로 다릅니다.':'품종·크기·등급·구성이 다를 수 있어요. 같은 단위인지 먼저 확인하세요.')+'</p>'+
    '<div class="side-scroll" tabindex="0" aria-label="선택 상품 비교"><table>'+fields.map(([name,cell])=>'<tr><th scope="row">'+name+'</th>'+rows.map((p,i)=>'<td>'+cell(p,i)+'</td>').join('')+'</tr>').join('')+'</table></div><p>내 합계는 표시 가격 한 묶음에 직접 입력한 전체 배송·포장비를 더합니다. 무료로 확인한 경우에만 0원을 입력하세요. 입력값은 저장하지 않습니다.</p>');
   content.querySelectorAll('.cost-input').forEach(input=>{
     const col=input.closest('td').cellIndex;
     const target=content.querySelectorAll('.my-total')[col-1];
     input.addEventListener('input',()=>{
       target.textContent=!input.validity.valid?'정수로 입력':input.value===''?'입력 전':fmt(rows[col-1].price.amount+Number(input.value));
     });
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
    '<div id="trendPlot">가격 기록을 읽는 중…</div><form id="priceAlert"><label for="alertPrice">목표 상품 가격 (원 이하)</label>'+
    '<div><input id="alertPrice" type="number" required min="1" max="999999999" step="1" inputmode="numeric" value="'+(Number.isSafeInteger(watch?.targetPrice)?watch.targetPrice:'')+'" placeholder="예: 5000"><button type="submit">알림 저장</button></div>'+
    '<p>이 브라우저에서 다시 방문할 때 최근 확인된 가격을 검사합니다. 사이트를 닫은 동안에는 알림을 보내지 않습니다.</p><output id="alertResult" aria-live="polite"></output></form>'+buyLink(p));
   $('#priceAlert').onsubmit=e=>{
     e.preventDefault();
     const targetPrice=Number($('#alertPrice').value);
     if(!Number.isSafeInteger(targetPrice)||targetPrice<=0)return;
     const last=AquaCatalog.watchObservation(catalog,p.id);
     window.aquaWatch.set({id:p.id,name:p.name,targetPrice,restock:!!watch?.restock,enabled:true,last});
     if(!library.read().favorites.some(x=>x.id===p.id))library.favorite(p);
     render(false);
     $('#alertResult').textContent=(window.aquaWatch.persistent()?'관심상품에 목표가를 저장했습니다.':'저장 공간이 없어 이번 화면에서만 유지됩니다.')+(last.price!==null&&last.price<=targetPrice?' 현재 목표가 이하입니다.':'');
   };
   if(!series)series=fetch('trends.json',{cache:'no-cache'}).then(r=>{if(!r.ok)throw Error('trends');return r.json();});
   series.then(data=>{
     if(openId!==p.id||!$('#trendPlot'))return;
     const points=(data[p.id]||[]).filter(([at,n])=>Number.isSafeInteger(n)&&n>0&&Date.parse(at)<=Date.parse(p.observedAt));
     $('#trendPlot').innerHTML=chart(points);
   }).catch(()=>{series=null;if(openId===p.id&&$('#trendPlot'))$('#trendPlot').textContent='가격 기록을 불러오지 못했습니다. 잠시 후 다시 열어 주세요.';});
 }
 $('#reviewSelection').onclick=compare;
 $('#clearSelection').onclick=()=>{ids.clear();syncSelections();};
 document.addEventListener('click',e=>{
   const b=e.target.closest('[data-shop]');
   if(!b)return;
   const id=b.dataset.id,p=products.get(id);
   switch(b.dataset.shop){
     case 'pick':
       if(ids.has(id))ids.delete(id);
       else if(ids.size===4){show('상품은 4개까지 선택할 수 있어요','<p>선택 비교에서 다른 상품을 제외하고 다시 추가해 주세요.</p>'+button('review','선택 목록 보기'));return;}
       else if(p)ids.add(id);
       syncSelections();break;
     case 'drop':ids.delete(id);syncSelections();compare();break;
     case 'review':compare();break;
     case 'trend':if(p)trend(p);break;
     case 'recover':filters.sort='low';searchSortChosen=true;render();break;
     case 'retry':b.disabled=true;b.textContent='불러오는 중…';loadStore();break;
     case 'recent':filters.observedDays=filters.observedDays==='7'?'all':'7';render();break;
     case 'events':$('#observationPanel details').open=true;$('#observationPanel').scrollIntoView({block:'start'});break;
   }
 });

 const previous=renderWorkspaceUI;
 renderWorkspaceUI=function(){
   previous();
   if(current!==catalog){current=catalog;products=new Map(catalog.products.map(p=>[p.id,p]));}
   const ready=catalog.status==='ready';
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
     $('#compareProducts').textContent=filters.compareAcross?'비교 닫기':'판매처 비교 '+groups.length;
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
   note.innerHTML='<span>'+(catalog.partial?'전체 목록 준비 중':filters.sort==='best'?'최근 확인 · 사진과 수량 우선':'판매처별 상품 가격 기준')+'</span>'+
    (catalog.partial?'':button('recent',recent?'✓ 최근 7일 해제':'최근 7일')+(count?button('events','가격·재입고 알림 '+count):''));
   note.hidden=!rows.length;
   if(!catalog.partial)$('#dataStatus').textContent='판매처 '+catalog.sellers.length+'곳 · 공개 옵션 '+catalog.products.length.toLocaleString('ko-KR')+'건 · 확인된 품절 및 사라진 페이지 제외';
   for(const o of document.querySelectorAll('#grid .offer, #sellerComparisons .offer')){
     const p=products.get(o.dataset.offerId);
     if(!p)continue;
     let actions=o.querySelector(':scope>.shop-actions');
     if(!actions){
       actions=document.createElement('div');actions.className='shop-actions';
       actions.innerHTML=button('pick','+ 비교',p.id)+button('trend','가격 추이',p.id);
       o.append(actions);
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

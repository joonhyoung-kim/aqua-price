'use strict';
const {publicationItems}=require('./publication-fixture.cjs');
const {test}=require('node:test');const assert=require('node:assert/strict');
const {parseProductPage}=require('../scripts/collector/product-jsonld.cjs');const {collectSource,reconcile,robotsAllows}=require('../scripts/collector/engine.cjs');
// Synthetic fixture facts only; no network calls and no publication.
const NOW=Date.parse('2026-10-08T12:00:00Z');
const ctx={url:'https://example.invalid/product/test/12/',domain:'example.invalid',sourceId:'test',name:'TEST',type:'live',subtype:'fish',photosAllowed:true,observedAt:new Date(NOW).toISOString()};
// Reduced facts observed on retailer-14 product 204: a displayed 20,000 KRW
// base and exact SKU selectors with -12,000 / -15,000 KRW adjustments.
function selectorPage(change={}) {
 const url='https://example.invalid/product/fish/204/',name='턱시도코이구피 리본 1마리';
 const variants=[['A','노멀숫컷',8000],['C','리본숫컷',5000],['B','리본암컷',20000]].map(([id,label,price])=>({'@type':'Product',name:name+' '+label,sku:'fixture204_P00000HW000'+id,additionalProperty:[{name:'암수',value:label}],offers:{'@type':'Offer',url:url+'?item_code=P00000HW000'+id,priceCurrency:'KRW',price}}));
 const group={'@type':'ProductGroup','@id':url,name,productGroupID:'fixture204',variesBy:['암수'],hasVariant:variants,offers:{'@type':'AggregateOffer',url,priceCurrency:'KRW',lowPrice:5000,highPrice:20000}};
 if(change.group)change.group(group);
 const selector='<select option_product_no="204" product_type="product_option" option_type="T" option_title="암수"><option value="P00000HW000A">노멀숫컷 (-12,000원)</option><option value="P00000HW000C">리본숫컷 (-15,000원)</option><option value="P00000HW000B">리본암컷</option></select>';
 let html='<h2>'+name+'</h2><strong id="span_product_price_text">20,000원</strong>'+selector;
 if(change.html)html=change.html(html);
 return html+'<script type="application/ld+json">'+JSON.stringify(change.standalone?variants[0]:group)+'</script>';
}
const selectorContext={...ctx,url:'https://example.invalid/product/detail.html?product_no=204',type:'gear',subtype:null};
test('visible base plus exact ProductGroup SKU selector delta verifies each concrete option without changing identity',()=>{
 const parsed=parseProductPage(selectorPage(),selectorContext);
 assert.deepEqual(parsed.issues,[]);assert.deepEqual(parsed.items.map(x=>x.price_amount),[8000,5000,20000]);
 assert.deepEqual(parsed.items.map(x=>x.variant_id),['fixture204_P00000HW000A','fixture204_P00000HW000C','fixture204_P00000HW000B']);
 assert.ok(parsed.items[0].verification_method.includes('SKU-bound visible selector delta'));
 assert.ok(parsed.items.every(x=>x.retailer_product_id==='fixture204'));
});
test('selector adjustment corroborates the concrete Offer once and never adds the delta to its stored price again',()=>{
 const change={group:g=>{g.hasVariant[0].offers.price=23000;},html:h=>h.replace('(-12,000원)','(+3,000원)')};
 const parsed=parseProductPage(selectorPage(change),selectorContext),option=parsed.items.find(x=>x.variant_id==='fixture204_P00000HW000A');
 assert.equal(option.price_amount,23000);assert.equal(option.collector_key,'test:fixture204:fixture204_P00000HW000A');assert.equal(option.id,option.collector_key);
 const doubled=parseProductPage(selectorPage({...change,group:g=>{g.hasVariant[0].offers.price=26000;}}),selectorContext);
 assert.ok(!doubled.items.some(x=>x.variant_id==='fixture204_P00000HW000A'));assert.ok(doubled.issues.includes('visible_price_unverified'));
});
test('option corroboration rejects wrong product, SKU, label, price, duplicated selector, hidden base and standalone claims',()=>{
 const cases=[
  {html:h=>h.replace('option_product_no="204"','option_product_no="205"')},
  {html:h=>h.replace('(-12,000원)','(-11,000원)')},
  {html:h=>h.replace('20,000원','21,000원')},
  {html:h=>h.replace('노멀숫컷 (-12,000원)','다른옵션 (-12,000원)')},
  {html:h=>h.replace('</select>','<option value="P00000HW000A">노멀숫컷 (-12,000원)</option></select>')},
  {html:h=>h.replace('id="span_product_price_text"','id="span_product_price_text" hidden')},
  {group:g=>{g.hasVariant[0].offers.url=g.hasVariant[0].offers.url.replace('000A','000Z');}},
  {group:g=>{g.hasVariant[0].sku='unrelated_P00000HW000A';}},
  {html:h=>h.replace('option_product_no="204"','data-option_product_no="204"')},
  {html:h=>h.replace('id="span_product_price_text"','data-id="span_product_price_text"')},
  {group:g=>{g['@id']=g['@id'].replace('/204/','/205/');g.offers.url=g['@id'];}},
  {group:g=>{g.hasVariant.push(structuredClone(g.hasVariant[0]));}},
  {group:g=>{g.hasVariant[0].additionalProperty.push({name:'크기',value:'대'});}},
  {group:g=>{g.hasVariant[0].offers.url=g.hasVariant[0].offers.url.replace('example.invalid','foreign.invalid');}},
  {standalone:true},
 ];
 for(const change of cases){const parsed=parseProductPage(selectorPage(change),selectorContext);assert.ok(!parsed.items.some(x=>x.variant_id==='fixture204_P00000HW000A'||x.price_amount===8000));assert.ok(parsed.issues.length);}
});
test('non-numeric merchant offers and script-only access denial remain unpublished; title amounts are never a price fallback',()=>{
 for(const raw of ['봄에 만나요','문의요망','전화 문의']){const html='<h1>구피 선주문가 35만원</h1><p>350,000원</p><script type="application/ld+json">'+JSON.stringify({'@type':'Product',name:'구피 선주문가 35만원',sku:'fixture',offers:{'@type':'Offer',price:raw,priceCurrency:'KRW'}})+'</script>';const parsed=parseProductPage(html,ctx);assert.equal(parsed.items.length,0);assert.deepEqual(parsed.issues,['missing_or_invalid_krw_price']);}
 const denied=parseProductPage('<script>historyBack("해당 상품에 접근이 불가능 합니다")</script>',ctx);assert.equal(denied.items.length,0);assert.deepEqual(denied.issues,['no_product_jsonld']);
});
function page(price=1000,availability='InStock',extra={}) { const product={'@type':'Product',name:'TEST FISH',sku:'SKU-12',image:'https://example.invalid/fish.jpg',offers:{'@type':'Offer',price:String(price),priceCurrency:'KRW',availability:'https://schema.org/'+availability},...extra};return '<h1>TEST FISH</h1><p>'+Number(price).toLocaleString('en-US')+'원</p><script type="application/ld+json">'+JSON.stringify({'@graph':[product]})+'</script>'; }
const source={id:'test',name:'TEST',sourceDomain:'example.invalid',officialURL:'https://example.invalid/',technicalReadiness:'adapter_sample_tested',enabled:true,photosAllowed:true,delayMs:10,cacheTtlMs:1000,maxRequests:4,maxBytes:100000,timeoutMs:1000,products:[{url:ctx.url,type:'live',subtype:'fish'}]};
const httpImage='http://example.invalid/fish.jpg',verifiedImage={httpsUrl:'https://example.invalid/fish.jpg',checkedAt:'2026-10-08T13:00:00Z',contentType:'image/jpeg',sha256:'a'.repeat(64)};
test('HTTP photos require an exact recorded same-host HTTPS image verification',()=>{
 const html=page(1000,'InStock',{image:httpImage});assert.equal(parseProductPage(html,ctx).items[0].photo,null);
 const checked={...ctx,verifiedPhotoUrls:{[httpImage]:verifiedImage}};assert.equal(parseProductPage(html,checked).items[0].photo.verified_https_url,verifiedImage.httpsUrl);
 for(const record of [{...verifiedImage,httpsUrl:'https://other.invalid/fish.jpg'},{...verifiedImage,httpsUrl:'https://example.invalid/another.jpg'},{...verifiedImage,sha256:''},{...verifiedImage,checkedAt:'unknown'},{...verifiedImage,contentType:'text/html'}])assert.equal(parseProductPage(html,{...checked,verifiedPhotoUrls:{[httpImage]:record}}).items[0].photo,null);
 assert.equal(parseProductPage(html,{...checked,photosAllowed:false}).items[0].photo,null);
});
test('a verified image mapping never advances cached product or source success timestamps',async()=>{
 const old=new Date(NOW-100).toISOString(),prior={collectorLastSuccess:old,cache:{[ctx.url]:{text:page(1000,'InStock',{image:httpImage}),fetchedAt:old}}};
 const out=await collectSource({...source,verifiedPhotoUrls:{[httpImage]:verifiedImage}},prior,{now:()=>NOW,sleep:async()=>{},fetch:async u=>{assert.ok(u.endsWith('/robots.txt'));return new Response('User-agent: *\nAllow: /');}});
 assert.equal(out.products[0].photo.verified_https_url,verifiedImage.httpsUrl);assert.equal(out.products[0].observed_at_utc,old);assert.equal(out.collectorLastSuccess,old);
});
test('discovered products use only the source recorded photo mapping',async()=>{
 const {verifyDiscovered}=require('../scripts/collector/verify-discovered.cjs');const out=await verifyDiscovered({...source,verifiedPhotoUrls:{[httpImage]:verifiedImage}},{maxProductVerifications:1,categories:[]},[{url:ctx.url,type:'live',subtype:'fish',mixedCategories:false}],{},runtime(response(200,page(1000,'InStock',{image:httpImage}))));assert.equal(out.products[0].photo.verified_https_url,verifiedImage.httpsUrl);assert.equal(out.products[0].subtype,'fish');
});
test('identical names and retailer-local IDs stay distinct across different sellers when published',()=>{
 const a=parseProductPage(page(),{...ctx,sourceId:'seller-A'}).items[0],b=parseProductPage(page(),{...ctx,sourceId:'seller-B',domain:'second.invalid',url:'https://second.invalid/product/test/12/'}).items[0];
 assert.equal(a.title,b.title);assert.equal(a.retailer_product_id,b.retailer_product_id);assert.notEqual(a.id,b.id);
 const {applyUpdates}=require('../scripts/collector/publish.cjs'),snapshot=require('../dist/source-snapshot.json'),out=applyUpdates(snapshot,{a:{status:'success',cacheOnly:false,products:[a],updatedKeys:[a.collector_key]},b:{status:'success',cacheOnly:false,products:[b],updatedKeys:[b.collector_key]}});
 assert.equal(out.catalog.products.filter(p=>[a.id,b.id].includes(p.id)).length,2);assert.equal(new Set(out.catalog.products.filter(p=>[a.id,b.id].includes(p.id)).map(p=>p.sellerId)).size,2);
});
function namedPage(visibleName,declaredName) {
 const product={'@type':'Product',name:declaredName,sku:'SKU-WS-12',offers:{'@type':'Offer',price:1000,priceCurrency:'KRW'}};
 return '<h1>'+visibleName+'</h1><p>1,000원</p><script type="application/ld+json">'+JSON.stringify(product)+'</script>';
}
test('Unicode whitespace differences corroborate identity without changing source names or SKU facts',()=>{
 const declared=' \t블랙\u00a0 \u2003스윗\u0085쉬림프 \u3000(1~1.5cm)\uFEFF ';
 const out=parseProductPage(namedPage('블랙 스윗 쉬림프 (1~1.5cm)',declared),ctx);
 assert.equal(out.status,'success');assert.deepEqual(out.issues,[]);
 assert.equal(out.items[0].title,declared.trim());assert.equal(out.items[0].retailer_product_id,'SKU-WS-12');
 assert.equal(out.items[0].price_amount,1000);assert.equal(out.items[0].registered_at,null);
 const entity=parseProductPage(namedPage('블랙&nbsp;&nbsp;스윗 쉬림프','블랙 스윗 쉬림프'),ctx);
 assert.equal(entity.status,'success');
});
test('identity whitespace matching never erases size, quantity, variety or Unicode digit differences',()=>{
 for(const [declared,visible]of [
  ['블랙 스윗 쉬림프 (1~1.5cm)','블랙 스윗 쉬림프 (1~2.5cm)'],
  ['스노우볼 새우 10마리 (선별불가)','스노우볼 새우 1마리 (선별불가)'],
  ['블루 벨벳 새우 10마리','레드 벨벳 새우 10마리'],
  ['네온테트라 10마리','네온테트라 １０마리'],
  ['네 온테트라','네온 테트라']
 ]){const out=parseProductPage(namedPage(visible,declared),ctx);assert.equal(out.items.length,0);assert.ok(out.issues.includes('identity_not_corroborated'));}
});
test('identity substring edges cannot match different numeric suffixes or attached variety names',()=>{
 for(const [declared,visible]of [['구피 1','구피 10'],['네온테트라','블랙네온테트라'],['테\u200b트라','테트라']]){
  const out=parseProductPage(namedPage(visible,declared),ctx);assert.equal(out.items.length,0);assert.ok(out.issues.includes('identity_not_corroborated'));
 }
});
test('group and variant property whitespace can corroborate a pack while quantity mismatches stay rejected',()=>{
 const group={'@type':'ProductGroup',name:'TEST\u2003FISH',productGroupID:'group-12',hasVariant:[{'@type':'Product',name:'TEST FISH variant',sku:'pack-10',quantitativeValue:{unitCode:'C62',value:10},additionalProperty:[{name:'수량',value:'10\u00a0마리'}],offers:{'@type':'Offer',price:1000,priceCurrency:'KRW'}}]};
 const html='<h1>TEST FISH</h1><select><option>10 마리</option></select><p>1,000원</p><script type="application/ld+json">'+JSON.stringify(group)+'</script>';
 const out=parseProductPage(html,ctx);assert.equal(out.items.length,1);assert.equal(out.items[0].quantity_per_pack,10);assert.equal(out.items[0].variant_id,'pack-10');
 const wrong=parseProductPage(html.replace('<option>10 마리</option>','<option>1 마리</option>'),ctx);assert.equal(wrong.items.length,0);assert.ok(wrong.issues.includes('identity_not_corroborated'));
});
test('one uncorroborated variant price remains an issue and cannot be supplied by normalization',async()=>{
 const group={'@type':'ProductGroup',name:'야마토 새우 10마리',productGroupID:'716',hasVariant:[10,1].map(q=>({'@type':'Product',name:'야마토 새우 10마리 '+q+'마리',sku:'716-'+q,additionalProperty:[{name:'수량',value:q+'마리'}],offers:{'@type':'Offer',price:q===10?6900:1000,priceCurrency:'KRW'}}))};
 const html='<h1>야마토 새우 10마리</h1><select><option>10마리</option><option>1마리</option></select><p>6,900원</p><script type="application/ld+json">'+JSON.stringify(group)+'</script>';
 const out=parseProductPage(html,ctx);assert.deepEqual(out.items.map(p=>p.price_amount),[6900]);assert.ok(out.issues.includes('visible_price_unverified'));
 const {verifyDiscovered}=require('../scripts/collector/verify-discovered.cjs');
 const verified=await verifyDiscovered({...source,delayMs:0},{maxProductVerifications:1},[{url:ctx.url,type:'live',subtype:'shrimp'}],{},runtime(response(200,html)));
 assert.equal(verified.products.length,0);assert.equal(verified.status,'partial_failure');assert.equal(verified.deferredCandidateKeys.length,1);
});
test('deadline defers a long robots wait without bypassing it or making a request',async()=>{
 const {request}=require('../scripts/collector/engine.cjs');let fetched=0,slept=0;
 await assert.rejects(request(ctx.url,{...source,delayMs:10000},{now:()=>NOW,deadline:NOW+5000,lastRequest:NOW,requests:0,sleep:async()=>{slept++},fetch:async()=>{fetched++}},{cache:{}}),/execution_deadline/);
 assert.equal(fetched,0);assert.equal(slept,0);
});
test('deadline retains fresh verified products and lastgood while stopping the remaining URLs',async()=>{
 let calls=0,elapsed=0;const r={now:()=>NOW+calls*100+elapsed,deadline:NOW+1150,sleep:async ms=>{elapsed+=ms},fetch:async url=>{calls++;return response(200,url.endsWith('/robots.txt')?'User-agent: *\nAllow: /':page())}};
 const s=await collectSource({...source,products:[...source.products,{...source.products[0],url:'https://example.invalid/product/other/13/'}]},{products:[{id:'old',collector_key:'old'}]},r);
 assert.equal(s.status,'budget_limited');assert.equal(calls,2);assert.equal(s.products.length,2);assert.equal(s.updatedKeys.length,1);assert.equal(s.deletionAllowed,false);assert.ok(s.errors.includes('execution_deadline'));
});
function response(status,text=''){return {status,ok:status>=200&&status<300,headers:{get:()=>null},text:async()=>text};}
function runtime(productResponse=response(200,page()),robots='User-agent: *\nAllow: /') {const calls=[];let elapsed=0;return {calls,now:()=>NOW+elapsed,sleep:async ms=>{elapsed+=ms},fetch:async(url,options)=>{calls.push({url,options});return response(200,robots) && url.endsWith('/robots.txt')?response(200,robots):productResponse;}};}
test('JSON-LD graph parser preserves identity, visible KRW price, unknown dates/shipping and separate provenance',()=>{const result=parseProductPage(page(),ctx);assert.equal(result.status,'success');const p=result.items[0];assert.equal(p.price_amount,1000);assert.equal(p.retailer_product_id,'SKU-12');assert.equal(p.variant_id,null);assert.equal(p.source_kind,'direct_retailer_product_page');assert.equal(p.registered_at,null);assert.equal(p.shipping_amount,null);assert.equal(p.available,true);assert.equal(p.photo.verified_https_url,'https://example.invalid/fish.jpg');});
test('missing JSON-LD price never consumes script price 0; aggregate lowPrice is not an offer price',()=>{const noPrice=page(0,'InStock',{offers:{'@type':'Offer',priceCurrency:'KRW'}})+'<script>var product_price=0;</script>';assert.equal(parseProductPage(noPrice,ctx).status,'parse_failed');assert.equal(parseProductPage(page(1000,'InStock',{offers:{'@type':'AggregateOffer',lowPrice:'1000',priceCurrency:'KRW'}}),ctx).items.length,0);});
test('price must be corroborated outside scripts, zero is accepted only when explicitly offered and visible',()=>{assert.equal(parseProductPage(page().replace('<p>1,000원</p>',''),ctx).items.length,0);assert.equal(parseProductPage(page(0),ctx).items[0].price_amount,0);});
test('parser requires verified categories and safe URLs, separates variants and stock state',()=>{assert.equal(parseProductPage(page(),{...ctx,subtype:undefined}).items.length,0);assert.equal(parseProductPage(page(1000,'OutOfStock'),ctx).items[0].available,false);assert.equal(parseProductPage(page(1000,'PreOrder'),ctx).items[0].available,null);assert.equal(parseProductPage(page(1000,'InStock',{url:'javascript:alert(1)'}),ctx).items.length,0);const offers=[{price:'1000',priceCurrency:'KRW',sku:'A'},{price:'2000',priceCurrency:'KRW',sku:'B'}];const result=parseProductPage(page(1000,'InStock',{offers})+'<p>2,000원</p>',ctx);assert.equal(result.items.length,2);assert.notEqual(result.items[0].collector_key,result.items[1].collector_key);});
test('photo permissions and malformed JSON-LD do not invent facts',()=>{assert.equal(parseProductPage(page(),{...ctx,photosAllowed:false}).items[0].photo,null);assert.equal(parseProductPage('<script type="application/ld+json">{</script>',ctx).status,'parse_failed');});
test('source success stores last-success, observed date, stable ids, and partial known-URL coverage',async()=>{const r=runtime();const state=await collectSource(source,{},r);assert.equal(state.status,'success');assert.equal(state.collectorLastSuccess,new Date(r.now()).toISOString());assert.equal(state.products.length,1);assert.equal(state.coverage.paginationComplete,false);assert.equal(state.deletionAllowed,false);assert.equal(r.calls.length,2);});

test('request rechecks an early 9999ms wake and waits the remaining 1ms without tolerance',async()=>{
 const {request}=require('../scripts/collector/engine.cjs');let wall=NOW,mono=0;const sleeps=[],starts=[];
 const r={now:()=>wall,monotonicNow:()=>mono,lastRequest:NOW,lastRequestMonotonic:0,requests:0,sleep:async ms=>{sleeps.push(ms);const elapsed=sleeps.length===1?ms-1:ms;wall+=elapsed;mono+=elapsed},fetch:async()=>{starts.push({wall,mono});return response(200,'ok')}};
 await request(ctx.url,{...source,delayMs:10000},r,{});assert.deepEqual(sleeps,[10000,1]);assert.equal(starts[0].wall-NOW,10000);assert.equal(starts[0].mono,10000);assert.equal(r.requests,1);
});
test('monotonic elapsed time prevents a forward wall-clock jump from shortening request spacing',async()=>{
 const {request}=require('../scripts/collector/engine.cjs');let wall=NOW+20000,mono=0;const sleeps=[];
 const r={now:()=>wall,monotonicNow:()=>mono,lastRequest:NOW,lastRequestMonotonic:0,requests:0,sleep:async ms=>{sleeps.push(ms);wall+=ms;mono+=ms},fetch:async()=>response(200,'ok')};
 await request(ctx.url,{...source,delayMs:10000},r,{});assert.deepEqual(sleeps,[10000]);assert.equal(mono,10000);
});
test('exact delay boundary needs no sleep and fractional remainder is rounded up',async()=>{
 const {request}=require('../scripts/collector/engine.cjs');let wall=NOW+10000,mono=10000;const sleeps=[];
 const r={now:()=>wall,monotonicNow:()=>mono,lastRequest:NOW,lastRequestMonotonic:0,requests:0,sleep:async ms=>{sleeps.push(ms);wall+=ms;mono+=ms},fetch:async()=>response(200,'ok')};
 await request(ctx.url,{...source,delayMs:10000},r,{});assert.deepEqual(sleeps,[]);wall+=9999;mono+=9999.75;
 await request(ctx.url,{...source,delayMs:10000},r,{});assert.deepEqual(sleeps,[1]);
});
test('fetch checkpoint overhead is included in the next delay anchor and oversleep rechecks deadline',async()=>{
 const {request}=require('../scripts/collector/engine.cjs');let wall=NOW,mono=0;const starts=[];
 const r={now:()=>wall,monotonicNow:()=>mono,lastRequest:null,requests:0,sleep:async ms=>{wall+=ms;mono+=ms},fetch:()=>{starts.push(wall);wall+=1;mono+=1;return Promise.resolve(response(200,'ok'))}};
 await request(ctx.url,{...source,delayMs:10000},r,{});await request(ctx.url,{...source,delayMs:10000},r,{});assert.equal(starts[1]-starts[0],10001);
 r.deadline=wall+11000;r.sleep=async ms=>{wall+=ms+2000;mono+=ms+2000};await assert.rejects(request(ctx.url,{...source,delayMs:10000},r,{}),/execution_deadline/);assert.equal(starts.length,2);assert.equal(r.requests,2);
});
test('cache hits do not refetch product or advance observed/last-success timestamp',async()=>{const oldAt=new Date(NOW-100).toISOString();const existing=parseProductPage(page(),{...ctx,observedAt:oldAt}).items;const cached={collectorLastSuccess:oldAt,cache:{[ctx.url]:{text:page(),fetchedAt:oldAt},'https://example.invalid/robots.txt':{text:'User-agent: *\nAllow: /',fetchedAt:oldAt}},products:existing};const r=runtime();const s=await collectSource(source,cached,r);assert.equal(r.calls.length,0);assert.equal(s.cacheOnly,true);assert.equal(s.products[0].observed_at_utc,oldAt);assert.equal(s.collectorLastSuccess,oldAt);});
test('HTTP403 and 429 stop source immediately with lastgood and backoff; blocked registry makes no request',async()=>{for(const code of [403,429]){const r=runtime(response(code));const previous={products:[{id:'lastgood'}],collectorLastSuccess:'2026-10-01T00:00:00Z'};const s=await collectSource(source,previous,r);assert.equal(s.status,'access_stopped');assert.deepEqual(s.products,previous.products);assert.equal(s.collectorLastSuccess,previous.collectorLastSuccess);assert.ok(Date.parse(s.blockedUntil)>NOW);const retry=runtime();await collectSource(source,s,retry);assert.equal(retry.calls.length,0);}const r=runtime();const s=await collectSource({...source,technicalReadiness:'blocked'}, {},r);assert.equal(s.status,'disabled');assert.equal(r.calls.length,0);});
test('HTTP failure, product404 and parser failure retain previous product rather than deleting',async()=>{for(const resp of [response(500),response(404),response(200,'<p>no product</p>')]){const previous={products:[{id:'keep'}]};const s=await collectSource(source,previous,runtime(resp));assert.deepEqual(s.products,previous.products);assert.ok(['failed','partial_failure'].includes(s.status));}});
test('robots denial makes no product request; longer Allow wins; unavailable robots stops probing',async()=>{assert.equal(robotsAllows('User-agent: *\nDisallow: /product',ctx.url),false);assert.equal(robotsAllows('User-agent: *\nDisallow: /\nAllow: /product/',ctx.url),true);const r=runtime(response(200,page()),'User-agent: *\nDisallow: /');const s=await collectSource(source,{},r);assert.equal(r.calls.length,1);assert.equal(s.status,'partial_failure');const noRobots=runtime();noRobots.fetch=async()=>response(404);assert.equal((await collectSource(source,{},noRobots)).status,'robots_unverified');});
test('no confirmed products, parse failure and sold out remain distinguishable',async()=>{const s=await collectSource({...source,products:[]},{},runtime());assert.equal(s.status,'no_confirmed_products');const sold=await collectSource(source,{},runtime(response(200,page(1000,'OutOfStock'))));assert.equal(sold.status,'success');assert.equal(sold.products[0].available,false);assert.equal(sold.products.length,1);});
test('add/update/out-of-stock merge and deletion require explicit complete pagination with no failures',()=>{const old=[{id:'a',price:1},{id:'b',price:2}],next=[{id:'a',price:3,available:false},{id:'c',price:4}];const partial=reconcile(old,next,{kind:'known_product_urls'});assert.equal(partial.products.length,3);assert.equal(partial.products.find(p=>p.id==='a').price,3);const full={kind:'full_catalog',paginationComplete:true,terminalPageReached:true,expectedPages:2,visitedPages:2,parseFailures:0,requestFailures:0,expectedProductCount:2};assert.deepEqual(reconcile(old,next,full).products,next);for(const field of ['paginationComplete','terminalPageReached'])assert.equal(reconcile(old,next,{...full,[field]:false}).deletionAllowed,false);assert.equal(reconcile(old,next,{...full,requestFailures:1}).deletionAllowed,false);assert.equal(reconcile(old,[],{...full,expectedProductCount:0,visitedPages:1}).products.length,2);});
test('request bounds and registered domain stop uncontrolled fetches',async()=>{const r=runtime();const s=await collectSource({...source,maxRequests:1},{},r);assert.equal(s.status,'budget_limited');assert.equal(r.calls.length,1);const outside=runtime();assert.equal((await collectSource({...source,products:[{url:'https://outside.invalid/a',type:'gear'}]},{},outside)).status,'failed');assert.equal(outside.calls.length,1);});
test('45 registry entries retain original denominator, blocked sources and separate four extra domains',()=>{const registry=require('../sources/registry.json');const original=registry.sources.filter(s=>s.original45);assert.equal(original.length,45);assert.equal(new Set(original.map(s=>s.sourceDomain)).size,45);assert.equal(registry.originalSourcesWithSnapshot,9);assert.equal(registry.additionalSnapshotDomains.length,4);assert.ok(original.filter(s=>s.enabled).length>=32);assert.ok(registry.sources.filter(s=>s.technicalReadiness==='blocked').every(s=>s.enabled===false));assert.equal(registry.collectorVerifiedSources,0);});
test('ProductGroup variants preserve four SKU packs and offer prices without an extra parent card',()=>{
 const variants=[1,5,10,20].map((qty,i)=>({'@type':'Product',name:'TEST FISH '+qty+'마리',sku:'1518-'+qty,quantitativeValue:{unitCode:'C62',value:qty},offers:{'@type':'Offer',price:[2500,10500,20000,36000][i],priceCurrency:'KRW'}}));
 const html=variants.map(p=>'<h2>'+p.name+'</h2><p>'+p.offers.price.toLocaleString('en-US')+'원</p>').join('')+'<script type="application/ld+json">'+JSON.stringify({'@type':'ProductGroup',name:'TEST FISH',hasVariant:variants})+'</script>';
 const result=parseProductPage(html,{...ctx,existingId:'old-parent'});assert.equal(result.items.length,4);assert.deepEqual(result.items.map(p=>p.quantity_per_pack),[1,5,10,20]);assert.deepEqual(result.items.map(p=>p.price_amount),[2500,10500,20000,36000]);assert.deepEqual(result.items.map(p=>p.unit_price_amount),[2500,2100,2000,1800]);assert.equal(new Set(result.items.map(p=>p.collector_key)).size,4);assert.equal(new Set(result.items.map(p=>p.id)).size,4);
});
test('publish applies only fresh successful product keys and preserves lastgood on failure',async()=>{
 const {applyUpdates}=require('../scripts/collector/publish.cjs'),snapshot=require('../dist/source-snapshot.json');
 const unchanged=applyUpdates(snapshot,{x:{status:'failed',products:[]}});assert.equal(unchanged.changes,0);assert.deepEqual(unchanged.snapshot.items,snapshot.items);const publishedItems=publicationItems(snapshot,unchanged.catalog);assert.equal(unchanged.catalog.products.length,publishedItems.length);
 const old=parseProductPage(page(),{...ctx,observedAt:'2026-10-07T12:00:00Z'}).items[0];
 const isolated={...snapshot,items:[old]};const update={...old,price_amount:15000,observed_at_utc:'2026-10-08T12:00:00Z'};
 const result=applyUpdates(isolated,{x:{status:'success',updatedKeys:[update.collector_key],products:[update]}},'live');assert.equal(result.changes,1);assert.equal(result.catalog.products.find(p=>p.id===old.id).price.amount,15000);const resultItems=publicationItems(result.snapshot,result.catalog);assert.equal(result.catalog.products.filter(p=>p.photo.url).length,resultItems.filter(p=>p.photo?.verified_https_url).length);
 assert.equal(applyUpdates(isolated,{x:{status:'success',updatedKeys:[],products:[update]}}).changes,0);assert.equal(applyUpdates(isolated,{x:{status:'success',updatedKeys:[update.collector_key],products:[{...update,observed_at_utc:'2025-01-01T00:00:00Z'}]}}).changes,0);
 assert.equal(applyUpdates(isolated,{x:{status:'success',updatedKeys:[update.collector_key],products:[update]}},'gear').changes,0);
});
test('Godo public fields require visible price and stock agreement, legacy sold-out feed stays gear',()=>{
 const {parseGodoPage}=require('../scripts/collector/godo-public.cjs');const c={...ctx,url:'https://example.invalid/goods/goods_view.php?goodsNo=12',expectedName:'TEST FISH'};
 const html='<h3>TEST FISH</h3><p>1,000원 상품재고 915개</p><input name="set_goods_price" value="1000"><input name="set_goods_stock" value="915"><input name="goodsNo[]" value="12">';
 const result=parseGodoPage(html,c);assert.equal(result.items[0].stock_quantity,915);assert.equal(result.items[0].available,true);assert.equal(parseGodoPage(html.replace('상품재고 915개',''),c).items[0].stock_quantity,null);assert.equal(parseGodoPage(html.replace('1,000원',''),c).status,'parse_failed');
 const legacy='<h1>TEST FEED</h1><span id="price">4,000원</span><input name="goodsno" value="12"><p>품절된 상품입니다</p>';const p=parseGodoPage(legacy,{...c,type:'gear',subtype:'feed',expectedName:'TEST FEED'},true).items[0];assert.equal(p.available,false);assert.equal(p.type,'gear');
});
test('base offer and sale metadata stay separate, won suffix and punycode are handled',()=>{
 const html=page(10000)+'<meta property="product:sale_price:amount" content="9500">';const p=parseProductPage(html,ctx).items[0];assert.equal(p.price_amount,10000);assert.equal(p.price_metadata['product:sale_price:amount'],'9500');assert.ok(!p.price_basis.includes('lowest'));
 assert.equal(parseProductPage(page().replace('1,000원','1,000 won'),ctx).items.length,1);
 const unicode={...ctx,url:'https://한국구피.com/product/test/12/',domain:'xn--2e0bb8861auda.com'};assert.equal(parseProductPage(page(),unicode).items.length,1);
});
test('group starting price verifies only group basis while preserving four concrete variant prices',()=>{
 const variants=[1,5,10,20].map((qty,i)=>({'@type':'Product',name:'TEST FISH '+qty+'마리',sku:'1518-'+qty,additionalProperty:[{name:'마릿수',value:qty+'마리'}],offers:{price:[2500,10500,20000,36000][i],priceCurrency:'KRW'}}));
 const html='<h1>TEST FISH</h1><p>2,500원</p><select><option>1마리</option><option>5마리</option><option>10마리</option><option>20마리</option></select><script type="application/ld+json">'+JSON.stringify({'@type':'ProductGroup',name:'TEST FISH',productGroupID:'group-1518',offers:{'@type':'AggregateOffer',lowPrice:2500},hasVariant:variants})+'</script>';
 const result=parseProductPage(html,{...ctx,existingId:'old-group'});assert.equal(result.items.length,4);assert.deepEqual(result.items.map(p=>p.price_amount),[2500,10500,20000,36000]);assert.ok(result.items.every(p=>p.replaces_snapshot_id==='old-group'));assert.deepEqual(result.items.map(p=>p.quantity_per_pack),[1,5,10,20]);
});

test('identity review holds exclude only those product keys and retain other verified refresh URLs',()=>{const {refreshScope}=require('../scripts/collector/refresh-scope.cjs');const a={url:'https://example.invalid/product/a/12/',type:'live',subtype:'fish'},b={url:'https://example.invalid/product/b/13/',type:'live',subtype:'fish'};const r=refreshScope({id:'test',products:[a,b],reviewHoldProducts:[{url:a.url,reason:'identity_not_corroborated'}]},{},'all',false);assert.deepEqual(r.products,[b]);assert.equal(r.summary.reviewHeldProductCount,1);});

test('response byte ceiling accepts exact limit and never overwrites last valid cache on overflow',async()=>{
 const {request}=require('../scripts/collector/engine.cjs'),url=ctx.url,limit=2000000;
 const limits={...source,maxBytes:limit,cacheTtlMs:0};
 const old={text:'last verified response',fetchedAt:'2026-10-01T00:00:00Z'};
 for(const advertised of [false,true]){
  const prior={cache:{[url]:{...old}}};let cancelled=false;
  const response={status:200,ok:true,headers:new Headers(advertised?{'content-length':String(limit+1)}:{}),body:{getReader(){let n=0;return{async read(){return n++===0?{done:false,value:Buffer.alloc(limit+1,97)}:{done:true};},async cancel(){cancelled=true;}};}}};
  const runtime={now:()=>NOW,fetch:async()=>response,sleep:async()=>{},requests:0,lastRequest:null};
  await assert.rejects(request(url,limits,runtime,prior),/response_too_large/);
  assert.deepEqual(prior.cache[url],old);assert.equal(runtime.requests,1);
  if(!advertised)assert.equal(cancelled,true);
 }
 const prior={cache:{[url]:{...old}}};
 const runtime={now:()=>NOW,fetch:async()=>new Response(Buffer.alloc(limit,97)),sleep:async()=>{},requests:0,lastRequest:null};
 const result=await request(url,limits,runtime,prior);
 assert.equal(Buffer.byteLength(result.text),limit);assert.equal(prior.cache[url].fetchedAt,new Date(NOW).toISOString());
});

// All new cases use local synthetic responses, never live retailer traffic.
test('known 404 is retained, deferred for seven days, skipped and recovered only by a fresh valid detail',async()=>{
 const {isDeferred,keyOf}=require('../scripts/collector/refresh-deferrals.cjs');
 const {refreshScope}=require('../scripts/collector/refresh-scope.cjs');
 const old=parseProductPage(page(),{...ctx,observedAt:new Date(NOW-1000).toISOString()}).items;
 const cfg={...source,delayMs:0,cacheTtlMs:0};
 const r=runtime(response(404));const failed=await collectSource(cfg,{products:old},r);
 assert.equal(failed.status,'partial_failure');assert.deepEqual(failed.products,old);
 const row=failed.productRefreshDeferrals[keyOf(ctx.url)],retryAt=Date.parse(row.retryAfter);
 assert.equal(retryAt-Date.parse(row.lastFailureAt),7*86400000);assert.equal(row.attempts,1);
 assert.equal(isDeferred(failed,ctx.url,retryAt-1),true);
 assert.equal(refreshScope(cfg,failed,'all',false,{now:retryAt-1}).products.length,0);
 const skipped=runtime(response(200,page(2000)));const waiting=await collectSource(cfg,failed,skipped);
 assert.ok(skipped.calls.every(c=>c.url.endsWith('/robots.txt')));assert.deepEqual(waiting.products,old);
 assert.equal(refreshScope(cfg,failed,'all',false,{now:retryAt}).products.length,1);
 const later=runtime(response(200,page(2000)));later.now=()=>retryAt;
 const recovered=await collectSource(cfg,failed,later);
 assert.equal(recovered.status,'success');assert.equal(recovered.products[0].price_amount,2000);
 assert.equal(recovered.products[0].id,old[0].id);assert.equal(recovered.productRefreshDeferrals[keyOf(ctx.url)].status,'recovered');
 assert.equal(isDeferred(recovered,ctx.url,retryAt),false);
});
test('exact detail URL hold preserves sibling option URLs, stable rotation and recovery across cache restore',()=>{
 const {deferRefresh,recoverRefresh,isDeferred,keyOf}=require('../scripts/collector/refresh-deferrals.cjs');
 const {refreshScope,refreshCursorAfter}=require('../scripts/collector/refresh-scope.cjs');
 const {restoreCheckpoint,progress}=require('../scripts/collector/queue-policy.cjs');
 const urls=[1,2,3,4].map(i=>'https://example.invalid/product/fish/'+i+'/');
 const cfg={...source,products:urls.map(url=>({url,type:'live',subtype:'fish'}))};
 const state={priceRefreshCursor:{all:0}};deferRefresh(state,urls[0],'product_404_preserved',new Date(NOW).toISOString());
 assert.equal(isDeferred(state,urls[0]+'?item_code=ABC',NOW),false);
 const scope=refreshScope(cfg,state,'all',false,{limit:2,now:NOW});
 assert.deepEqual(scope.products.map(p=>p.url),urls.slice(1,3));assert.equal(scope.summary.deferredProductCount,1);
 assert.equal(scope.summary.allVerifiedUrlsSelected,false);assert.equal(scope.cursor.all,3);assert.equal(refreshCursorAfter(scope,'all',1).all,2);
 const checkpoint={discoveryProgress:progress(state)};
 const restored=restoreCheckpoint({}, {items:[]},cfg,checkpoint);
 assert.equal(isDeferred(restored,urls[0],NOW),true);
 const recovered=structuredClone(state);recoverRefresh(recovered,urls[0],new Date(NOW+8*86400000).toISOString());
 const merged=restoreCheckpoint(recovered,{items:[]},cfg,checkpoint);
 assert.equal(merged.productRefreshDeferrals[keyOf(urls[0])].status,'recovered');
 const cold=restoreCheckpoint(state,{items:[]},cfg,{discoveryProgress:progress(recovered)});
 assert.equal(cold.productRefreshDeferrals[keyOf(urls[0])].status,'recovered');
});
test('oversized detail does not bypass byte limit or prevent another verified product from being collected',async()=>{
 const {keyOf}=require('../scripts/collector/refresh-deferrals.cjs');
 const other={url:'https://example.invalid/product/test/13/',type:'live',subtype:'fish'};
 const old=parseProductPage(page(),ctx).items;
 const cfg={...source,delayMs:0,cacheTtlMs:0,products:[...source.products,other]};
 const r=runtime();r.fetch=async(url,options)=>{r.calls.push({url,options});if(url.endsWith('/robots.txt'))return response(200,'User-agent: *\nAllow: /');if(url===ctx.url)return {...response(200),headers:{get:name=>name==='content-length'?String(cfg.maxBytes+1):null}};return response(200,page(3000,'InStock',{sku:'SKU-13'}));};
 const result=await collectSource(cfg,{products:old},r);
 assert.equal(result.status,'partial_failure');assert.equal(result.coverage.requestFailures,1);
 assert.deepEqual(result.products.find(p=>p.collector_key===old[0].collector_key),old[0]);
 assert.ok(result.products.some(p=>p.price_amount===3000));
 assert.equal(result.productRefreshDeferrals[keyOf(ctx.url)].reason,'response_too_large');
 assert.equal(result.deletionAllowed,false);assert.equal(r.calls.length,3);
});
test('fresh parse failure defers a day but never refreshes the preserved offer or suppresses failure',async()=>{
 const {keyOf}=require('../scripts/collector/refresh-deferrals.cjs');
 const old=parseProductPage(page(),{...ctx,observedAt:new Date(NOW-1000).toISOString()}).items;
 const result=await collectSource({...source,delayMs:0,cacheTtlMs:0},{products:old},runtime(response(200,'<p>unverified</p>')));
 assert.equal(result.status,'partial_failure');assert.deepEqual(result.products,old);
 const record=result.productRefreshDeferrals[keyOf(ctx.url)];assert.equal(record.reason,'detail_parse_failed');
 assert.ok(record.issues.includes('no_product_jsonld'));assert.equal(Date.parse(record.retryAfter)-Date.parse(record.lastFailureAt),86400000);
});

test('A2BE normalizes a literal line break only on the matching identity and still requires price evidence',()=>{
 const ctx={sourceId:'retailer-23',domain:'a2be.net',url:'https://a2be.net/product/detail.html?product_no=15521',name:'A2BE',type:'live',subtype:'fish',observedAt:'2026-12-02T00:00:00Z'};
 const title='브론즈 아보카도 민물 복어';
 const ld=(sku,price=1000)=>'<script type="application/ld+json">'+JSON.stringify({'@type':'Product',name:title+'<br>5cm전후',sku,offers:{'@type':'Offer',price,priceCurrency:'KRW'}})+'</script>';
 const visible='<h2>'+title+'<br>5cm전후</h2><p>1,000원</p>';
 const good=parseProductPage(visible+ld('cafe24_lpjart_1_15521'),ctx);
 assert.equal(good.status,'success');assert.equal(good.items[0].title,title+' 5cm전후');
 assert.equal(parseProductPage(visible+ld('cafe24_lpjart_1_15522'),ctx).items.length,0);
 assert.equal(parseProductPage(visible+ld('cafe24_lpjart_1_15521',2000),ctx).items.length,0);
 assert.equal(parseProductPage(visible+ld('cafe24_lpjart_1_15521'),{...ctx,domain:'example.invalid',url:'https://example.invalid/product/detail.html?product_no=15521'}).items.length,0);
});

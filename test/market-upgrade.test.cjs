'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const A=require('../dist/data-model.js');
const {mergePages,currentCheck,listingOffers,planListings}=require('../scripts/collector/listing-prices.cjs');
const {metadata}=require('../scripts/collector/product-metadata.cjs');
const {signals,searchParts,compact}=require('../scripts/build-market.cjs');
const fixture=require('./fixtures/ux2-catalog.json');
const source={id:'r',sourceDomain:'seller.invalid',discovery:{adapter:'cafe24_category_links'}};
const name='필그린 외부여과기 EF-700',url='https://seller.invalid/product/filter/14/',page='https://seller.invalid/category/filters/2/';
const now=Date.now(),stamp=ms=>new Date(now+ms).toISOString(),at=stamp(-5000);
const item={...fixture.products[0],id:'a',type:'gear',name,originalTitle:name,variantId:null,sellerId:source.sourceDomain,spec:'미확인',sourceUrl:url,
 observedAt:stamp(-40*86400000),price:{currency:'KRW',amount:25000},observedCategoryLabels:[{url:page,evidencePage:page,label:'여과기',observedAt:null}]};
const html='<li id="anchorBoxId_14"><div ec-data-price="25000"><a href="/product/filter/14/"><span>상품명</span> : 필그린 외부여과기 EF-700</a> 판매가 : 25,000원 </div></li>';
const evidence=text=>({[page]:{text,fetchedAt:at}});
test('listing checks need same domain, product, title and unconditional price',()=>{
 const records={};
 assert.equal(mergePages([item],source,evidence(html),records,now).matched,1);
 assert(currentCheck(item,records.a,now));
 for(const x of [html.replace('/14/','/15/'),html.replace('외부','내부'),html.replace('25000','23000'),html.replace('판매가','할인가'),html+' 품절',html+' 회원가',html+' 판매가 : 200원 ',html.replace('/product','https://else.invalid/product')]){
   assert.equal(mergePages([item],source,evidence(x),{},now).matched,0);
 }
 assert.equal(listingOffers(html,url).length,0);
 assert.equal(currentCheck(item,{...records.a,at:stamp(1000)},now),false);
 assert.equal(currentCheck(item,{...records.a,page:'https://else.invalid/category/filters/2/'},now),false);
});
test('changed specs, held products, membership prices and ambiguous variants are excluded',()=>{
 const r={};mergePages([item],source,evidence(html),r,now);
 for(const edit of [{spec:'2팩'},{priceCondition:'회원가'},{linkWarning:'제한'},{variantId:'x'},{observedAt:stamp(-10)}])assert(!currentCheck({...item,...edit},r.a,now));
 assert.equal(mergePages([item,{...item,id:'b'}],source,evidence(html),{},now).matched,0);
 assert.equal(mergePages([item],{...source,reviewHoldProducts:[{url}]},evidence(html),{},now).matched,0);
});
test('old category checks rotate within the existing detail allowance',()=>{
 const rows=[item,{...item,id:'b'},{...item,id:'c'}];
 assert.deepEqual(planListings(rows,source,{},{},10,now),[page]);
 assert.deepEqual(planListings(rows,source,{},{[page]:at},10,now),[]);
 assert.deepEqual(planListings(rows,source,{},{},4,now),[]);
});
test('shipping requires corroboration and rejects conflicting or pickup prices',()=>{
 const parse=text=>metadata(text,{seller_domain:source.sourceDomain},{url,observedAt:at}).shipping_policy;
 assert.equal(parse('배송비 3,000원 정기배송 배송 비용 : 3,000원').amount,3000);
 assert.equal(parse('배송비 3,000원 정기배송 배송 비용 : 4,000원'),undefined);
 assert.equal(parse('택배불가 배송비 3,000원 정기배송 배송 비용 : 3,000원'),undefined);
 const r=parse('배송비 주문시 결제(선결제) 수령시 결제(착불) 4,000원 (50,000원 이상 구매 시 무료)');
 assert.equal(r.freeThreshold,50000);assert.equal(r.conditionsComplete,false);
});
const shippingPolicy={sellerId:item.sellerId,evidenceUrl:url,verified:true,observedAt:at,amount:4000,freeThreshold:50000,chargeUnit:'order',conditionsComplete:false};
test('packs cross free shipping thresholds and unknown charges remain unknown',()=>{
 const p={...item,shippingPolicy},fees={regional:2000,packaging:1000};
 assert.equal(A.orderQuote(p,1,fees).total,32000);
 assert.equal(A.orderQuote(p,2,fees).total,53000);
 assert.equal(A.orderQuote(p,2,{combined:0}).total,50000);
 assert.equal(A.orderQuote(p,1,{...fees,shipping:1500}).total,29500);
 assert.equal(A.orderQuote(p,1,{regional:0}).total,null);
 assert.equal(A.orderQuote(p,1,{...fees,shipping:NaN}).total,null);
 assert.equal(A.orderQuote(p,1,fees,now+8*86400000).total,null);
 assert.equal(A.orderQuote(p,1.5,fees),null);
 assert.equal(A.orderQuote({...p,minimumOrderPacks:2},1,fees),null);
});
test('reviewed models allow word order but reject changed models, kits, parts and modifiers',()=>{
 const key=A.exactIdentity(item).key;
 const renamed=name=>({...item,name,originalTitle:name});
 assert.equal(A.exactIdentity(renamed('필그린 EF-700 외부여과기')).key,key);
 for(const text of [name+' 리필',name+'+여과재',name+' 2개',name+' (선택)',name.replace('700','500')])assert.notEqual(A.exactIdentity(renamed(text))?.key,key);
 assert.equal(A.exactIdentity({...item,originalTitle:name+' 여과재 포함'}),null);
 assert.equal(A.exactIdentity({...item,variantId:'option'}),null);
});
test('four compact parts preserve evidence and order, missing or mixed releases fail',()=>{
 const base={format:1,rows:[compact({...item,shippingPolicy,priceEvidence:page}),...fixture.products.slice(0,9).map(compact)]};
 const parts=searchParts(base);
 assert.deepEqual(A.joinSearchParts(parts),base);
 assert.throws(()=>A.joinSearchParts(parts.slice(0,3)));
 const mixed=structuredClone(parts);mixed[3].release='other';assert.throws(()=>A.joinSearchParts(mixed));
 parts[0].rows.pop();assert.throws(()=>A.joinSearchParts(parts));
});
test('signals reject outdated, conditional, unavailable and future prices',()=>{
 const p={...item,observedAt:at,available:true,stockObservedAt:at};
 const feed=signals({products:[p,{...p,id:'b',priceCondition:'회원가'},{...p,id:'c',linkWarning:'제한'}]},now);
 assert.equal(A.readSignal('a',feed,now).price,25000);
 for(const id of ['b','c','unknown'])assert.equal(A.readSignal(id,feed,now).price,null);
 assert.equal(A.readSignal('a',feed,now+8*86400000).price,null);
 feed.offers.a[1]=stamp(2000);assert.equal(A.readSignal('a',feed,now).price,null);
 feed.offers.a=[25000,at,false,at];assert.equal(A.readSignal('a',feed,now).price,null);
});
test('a reduction and restock trigger once, persist across reload and stop on removal',()=>{
 const mem=new Map(),storage={getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)};
 const watch=A.createWatchStore(storage);
 watch.set({id:'a',name,enabled:true,targetPrice:22000,restock:true,last:{price:25000,priceAt:stamp(-8000),stock:false,stockAt:stamp(-8000)}});
 const feed={version:1,offers:{a:[20000,at,true,at]}};
 assert.equal(watch.observeSignals(feed).length,2);
 assert.equal(watch.observeSignals(feed).length,0);
 const loaded=A.createWatchStore(storage);assert.equal(loaded.read().events.length,2);
 loaded.remove('a');watch.reload();assert.equal(watch.read().watches.length,0);
});
test('alerts start on first qualifying fresh check after a stale watch is created',()=>{
 const watch={enabled:true,id:'a',targetPrice:5000,waitingSince:stamp(-20000),last:{price:null}};
 assert.equal(A.advanceWatch(watch,{id:'a',price:4900,priceAt:stamp(-25000)}).events.length,0);
 assert.equal(A.advanceWatch(watch,{id:'a',price:4900,priceAt:at}).events.length,1);
});

test('hold a newly conflicting listing until detail verification catches up',()=>{
 const altered=html.replace('25000','26000').replace('25,000','26,000'),r={};
 const result=mergePages([item],source,evidence(altered),r,now);
 assert.equal(result.matched,0);assert.equal(result.conflicts,1);
 assert.equal(r.a.conflict,true);assert.equal(r.a.listedAmount,26000);
 assert.equal(currentCheck({...item,observedAt:stamp(-10)},r.a,now),false);
});
'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const A=require('../dist/data-model.js');
const {project,compact}=require('../scripts/build-market.cjs');
const {requestAllocation}=require('../scripts/collector/discovery-scope.cjs');
const data=require('./fixtures/ux2-catalog.json');
const base=data.products.find(p=>p.type==='live'&&p.subtype==='fish');
const live=(name,other={})=>({...structuredClone(base),name,originalTitle:name,spec:'미확인',variantId:null,quantityPerPack:null,pairsPerPack:null,price:{amount:5000,currency:'KRW'},...other});
const gear=(name,other={})=>live(name,{type:'gear',...other});
test('strict comparison and title suggestions stay separate',()=>{
 const fish=live('네온테트라 10마리'),other=live('네온 테트라 [10마리]',{sellerId:'second'});
 assert.equal(A.exactIdentity(fish),null);
 assert.equal(A.compareSellers([fish,other])[0].candidate,true);
 for(const name of ['블랙 네온테트라 10마리','네온테트라 5마리','네온테트라 10마리 증정'])
   assert.equal(A.compareSellers([fish,live(name,{sellerId:'second'})]).length,0);
 assert.equal(A.unitPrice(fish).amount,500);
 const body=gear('[특가] 에하임 외부여과기 뉴클래식 2213'),second=gear('에하임 뉴클래식 2213 외부여과기 8w',{sellerId:'second'});
 assert.equal(A.compareSellers([body,second])[0].offers.length,2);
 for(const name of ['에하임 뉴클래식 2213 외부여과기 8w 부품','에하임 보조여과기 2213 서브필터','에하임 2213 헤드고무링']){
  assert.equal(A.exactIdentity(gear(name)),null);
  assert(A.relevance(body,'에하임 2213')>A.relevance(gear(name),'에하임 2213'));
 }
 assert.equal(A.comparableTitle(gear('리글라스 외부여과기 TJ-1250D 세트')),null);
});
test('basic shipping never upgrades missing costs to checkout totals',()=>{
 const p=live('네온테트라 10마리'),now=Date.now();
 p.shippingPolicy={sellerId:p.sellerId,verified:true,evidenceUrl:'https://example.com/offer',observedAt:new Date(now).toISOString(),chargeUnit:'order',freeThreshold:10000,amount:3500,conditionsComplete:false};
 assert.deepEqual(A.priceWithShipping(p,10,now),{total:8500,subtotal:5000,shipping:3500,complete:false});
 assert.equal(A.priceWithShipping(p,11,now).total,10000);
 assert.equal(A.priceWithShipping(p,10,now+8*86400000),null);
 assert.equal(A.priceWithShipping({...p,priceCondition:'회원가'},10,now),null);
 assert.equal(A.priceWithShipping({...p,shippingPolicy:null},10,now),null);
 assert.equal(A.filtersFromSearch('?sort=freight').sort,'freight');
});
test('incremental index validates each batch, duplicate IDs and watch exclusions',async()=>{
 const {products,...meta}=data;
 const rows=products.map(compact);
 const payload={...meta,format:1,rows};
 const q=await A.prepareMarket(payload,async()=>{});
 assert.deepEqual(q.view(A.defaultFilters).result.rows.map(p=>p.id),A.selectProducts(data,A.defaultFilters).rows.map(p=>p.id));
 assert(Object.isFrozen(q.catalog.products[0]));
 const dup=Array.from({length:241},(_,i)=>[String(i%240),...rows[0].slice(1)]);
 await assert.rejects(A.prepareMarket({...payload,rows:dup},async()=>{}));
 const bad=structuredClone(payload);bad.rows[0][2]='javascript:0';
 await assert.rejects(A.prepareMarket(bad,async()=>{}));
});
test('preserve evidence, suppress a missing page and restore only after a newer observation',()=>{
 const p=structuredClone(base),stamp=Date.parse(p.observedAt);
 const catalog={...data,products:[p],publicationExclusions:[{id:'excluded',code:'confirmed_out_of_stock',originalObservedAt:p.observedAt}]};
 const report={sources:[{discoveryProgress:{productRefreshDeferrals:{[p.sourceUrl]:{status:'deferred',reason:'product_404_preserved',lastCheckedAt:new Date(stamp+10).toISOString()}}}}]};
 const create=()=>project(catalog,report,{items:[]},{});
 assert.equal(create().model.products.length,0);
 assert.equal(catalog.products.length,1);
 assert.equal(A.watchObservation(create().model,'excluded').stock,false);
 catalog.asOf=p.observedAt=new Date(stamp+100).toISOString();
 assert.equal(create().model.products.length,1);
});
test('higher stale refresh allocation does not increase total requests',()=>{
 const source={id:'x',maxRequests:20},previous={products:Array.from({length:25},()=>({source_id:'x',observed_at_utc:'2025-01-01T00:00:00Z'}))};
 const normal=requestAllocation(source),stale=requestAllocation(source,true,previous);
 assert(stale.knownProductLimit>normal.knownProductLimit);
 assert.equal(stale.total,normal.total);
 assert(stale.knownRequestLimit+stale.discoveryRequestReserve<=20);
});

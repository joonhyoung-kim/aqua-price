'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const A=require('../dist/data-model.js');
const {parseReviewedOptions}=require('../scripts/collector/cafe24-single-offer.cjs');
const {requestAllocation}=require('../scripts/collector/discovery-scope.cjs');
const {refreshScope}=require('../scripts/collector/refresh-scope.cjs');
const registry=require('../sources/registry.json').sources;
const controls=require('../sources/collector-controls.json').sources;
const audit=require('../sources/retailer-expansion.json').sources;

test('shops are unique and every reviewed detail can rotate into the existing budget',()=>{
 for(const s of audit){
  const matches=registry.filter(r=>r.sourceDomain===s.domain);
  assert.equal(matches.length,1);
  const [source]=matches;
  assert.equal(controls[source.id].enabled,true);
  assert(source.enabled&&source.products.length>=s.acceptedPages);
  if(source.sourceDomain==='a2be.net')continue;
  const budget=requestAllocation(source,true);
  assert.equal(budget.discoveryRequestReserve,0);
  assert.equal(source.photosAllowed,false);
  const state={},visited=new Set();
  for(let i=0;i<source.products.length;i++){
    const batch=refreshScope(source,state,'live',true,{limit:budget.knownProductLimit});
    assert(batch.products.length<source.maxRequests);
    for(const p of batch.products)visited.add(p.url);
    state.priceRefreshCursor=batch.cursor;
  }
  assert.equal(visited.size,source.products.length);
 }
});
test('seller and item can be searched together, including the A2BE alias, with and without the index',()=>{
 const src=require('./fixtures/ux2-catalog.json'),template=src.products.find(p=>p.sellerId==='solaqua.kr'&&p.name.includes('네온'));
 const sellers=audit.map(s=>({id:s.domain,name:s.name,officialUrl:'https://'+s.domain+'/',sellerNameConfirmed:true}));
 const products=sellers.map(({id},i)=>{
   const name=i===0?'체리 새우':'골든 구피';
   return {...template,id:'fixture-'+i,sellerId:id,sourceUrl:'https://'+id+'/product/fish/'+(i+1)+'/',name,originalTitle:name,subtype:i===0?'shrimp':'fish'};
 });
 const data={...src,sellers,products};
 const q=A.createCatalogQuery(data);
 for(const s of sellers){
  const filters={...A.defaultFilters,type:'all',query:s.name};
  assert(q.suggest(s.name,'all').includes(s.name));
  const results=q.view(filters).result.rows;
  assert(results.length&&results.every(p=>p.sellerId===s.id));
  assert.deepEqual(A.selectProducts(data,filters).rows.map(x=>x.id),results.map(x=>x.id));
 }
 for(const [query,seller] of [['A2BE 새우','a2be.net'],['솔 아쿠아 구피','solaqua.kr'],['구피 솔아쿠아','solaqua.kr'],['솔아쿠아구피','solaqua.kr']]){
  const rows=q.view({...A.defaultFilters,type:'all',query}).result.rows;
  assert(rows.length&&rows.every(p=>p.sellerId===seller&&p.name.includes(seller==='a2be.net'?'새우':'구피')),query);
 }
 assert(q.suggest('a2b','all').includes('에이투비'));
 assert.equal(q.view({...A.defaultFilters,type:'gear',query:'솔아쿠아 구피'}).result.rows.length,0);
});
test('a single reviewed size may be published, but sold-out, unpriced and conflicting options are rejected',()=>{
 const url='https://damaqua.com/product/fish/135/';
 const ctx={url,domain:'damaqua.com',sourceId:'fixture',name:'Fixture',type:'live',subtype:'fish',photosAllowed:false,observedAt:'2026-12-26T13:00:00Z'};
 const product={'@type':'Product',name:'팬더 코리도라스',sku:'cafe24_fixture_135',offers:{'@type':'Offer',price:8000,priceCurrency:'KRW',url,availability:'https://schema.org/InStock'}};
 const html='<h2>팬더 코리도라스</h2><strong id="span_product_price_text">8,000원</strong>'+
  '<select product_type="product_option" required="true" option_title="사이즈"><option value="A">2~3센티</option></select>'+
  '<script>var is_soldout_icon = "F";</script><script type="application/ld+json">'+JSON.stringify(product)+'</script>';
 assert.equal(parseReviewedOptions(html,ctx).items[0]?.variant_title,'2~3센티');
 for(const text of ['2~3센티 [품절]','2~3센티 (+300원)','2~3센티</option><option value="B">5센티','']){
   assert.equal(parseReviewedOptions(html.replace('2~3센티',text),ctx).items.length,0);
 }
 assert.equal(parseReviewedOptions(html.replace('8,000원','300원'),ctx).items.length,0);
});

test('reviewed sex options require the offered SKU, stock and visible price difference to agree',()=>{
 const url='https://solaqua.kr/product/fish/204/',name='골든 구피';
 const ctx={url,domain:'solaqua.kr',sourceId:'fixture',name:'Fixture',type:'live',subtype:'fish',photosAllowed:false,observedAt:'2026-12-26T13:00:00Z'};
 const hasVariant=[['A','암컷',6800],['B','한쌍',13600]].map(([id,label,price])=>({
  '@type':'Product',name:name+' '+label,sku:'fixture204_P00000HW000'+id,additionalProperty:[{name:'성별',value:label}],
  offers:{'@type':'Offer',url:url+'?item_code=P00000HW000'+id,priceCurrency:'KRW',price,availability:'https://schema.org/InStock'}
 }));
 const group={'@type':'ProductGroup','@id':url,name,productGroupID:'fixture204',variesBy:['성별'],hasVariant,offers:{'@type':'AggregateOffer',url,priceCurrency:'KRW',lowPrice:6800,highPrice:13600}};
 const html='<h2>'+name+'</h2><strong id="span_product_price_text">6,800원</strong>'+
  '<select product_type="product_option" required="true" option_title="성별"><option value="P00000HW000A">암컷</option><option value="P00000HW000B">한쌍 (+6,800원)</option></select>'+
  '<script>var is_soldout_icon = "F";</script><script type="application/ld+json">'+JSON.stringify(group)+'</script>';
 const parse=s=>parseReviewedOptions(s,ctx).items;
 assert.deepEqual(parse(html).map(i=>[i.variant_title,i.price_amount,i.pairs_per_pack||0]),[['암컷',6800,0],['한쌍',13600,1]]);
 for(const bad of [html.replace('+6,800원','+6,900원'),html.replace('P00000HW000A','P00000HW000Z'),html.replace('InStock','OutOfStock')])assert.equal(parse(bad).length,0);
});

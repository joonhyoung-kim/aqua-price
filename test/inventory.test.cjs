'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {gzipSync}=require('node:zlib');
const {parseList,choose,extendInventory}=require('../scripts/collector/inventory.cjs');
const {verifyDiscovered}=require('../scripts/collector/verify-discovered.cjs');
const {runPool}=require('../scripts/collector/source-pool.cjs');
const {requestAllocation}=require('../scripts/collector/discovery-scope.cjs');
const {collectSource}=require('../scripts/collector/engine.cjs');
const {applyUpdates}=require('../scripts/collector/publish.cjs');
const {restoreCheckpoint}=require('../scripts/collector/queue-policy.cjs');
const domain='example.invalid',root='https://'+domain+'/',sitemap=root+'sitemap.xml';
const source={sourceDomain:domain,officialURL:root,id:'fixture',name:'수족관',enabled:true,adapter:'product_jsonld',inventory:{kind:'sitemap',path:'/sitemap.xml',details:3},delayMs:0,maxRequests:9,timeoutMs:8000,cacheTtlMs:3600000,maxBytes:1000000};
const url=id=>root+'product/fish/'+id+'/';
const xml=urls=>'<urlset>'+urls.map(u=>'<url><loc>'+u+'</loc></url>').join('')+'</urlset>';
const snapshot={items:[],summary:{},snapshot_at_utc:'2026-01-01T00:00:00Z'};
const seed={categories:[{url:root+'category/fish/42/',type:'live',subtype:'fish',label:'열대어'}]};
function detail(link,name='네온 테트라 10마리'){
  const record={'@type':'Product',name,sku:'fish_'+link.split('/').at(-2),offers:{'@type':'Offer',url:link,price:5000,priceCurrency:'KRW',availability:'https://schema.org/InStock'}};
  return '<div class="ec-base-path"><a href="/category/fish/42/">열대어</a></div><h1>'+name+'</h1><strong id="span_product_price_text">5,000원</strong><script>var is_soldout_icon = "F";</script><script type="application/ld+json">'+JSON.stringify(record)+'</script>';
}
async function cycle(responses,prior={},shop=source,base=snapshot){
  const visited=[],fetch=async u=>{
    visited.push(u);const data=responses[u]??(u===root+'robots.txt'?'User-agent: *\nAllow: /':detail(u));
    return typeof data==='number'?new Response('',{status:data}):new Response(data);
  };
  const state=await collectSource({...shop,products:[]},prior,{fetch});
  const result=await extendInventory(shop,seed,state,base,{fetch});
  assert(result.requests<=shop.maxRequests);
  return {visited,result};
}
test('all current sellers have a working discovery route and room for both price and discovery work',()=>{
  const registry=require('../sources/registry.json').sources,controls=require('../sources/collector-controls.json').sources;
  const seeds=require('../sources/discovery-seeds.json').sources;
  const active=registry.filter(s=>s.inventory);
  assert.equal(active.length,46);
  for(const s of active){
    assert(controls[s.id].enabled&&s.enabled&&s.discovery.newProductDiscovery);
    const allocation=requestAllocation(s);
    assert(allocation.knownProductLimit>0&&allocation.discoveryRequestReserve>s.inventory.details);
    if(s.inventory.kind==='categories')assert(seeds.some(x=>x.id===s.id&&x.categories.length&&x.adapter!=='not_implemented'));
    assert(!s.discovery.deletionEnabled);
  }
});
test('independent shop workers overlap within the cap, never duplicate a host, drain on failure',async()=>{
 const jobs=Array.from({length:16},(_,i)=>({sourceDomain:i+'.example.invalid'})),done=new Set();
 let active=0,peak=0;
 await runPool(jobs,4,async s=>{active++;peak=Math.max(peak,active);await new Promise(r=>setImmediate(r));done.add(s);active--;});
 assert.equal(done.size,16);assert.equal(peak,4);
 await assert.rejects(runPool([jobs[0],jobs[0]],2,async()=>{}),/Duplicate/);
 await assert.rejects(runPool(jobs,20,async()=>{}),/parallelism/);
 await assert.rejects(runPool(jobs,3,async s=>{if(s===jobs[0])throw Error('test');active++;await new Promise(r=>setImmediate(r));active--;}),/test/);
 assert.equal(active,0);
});
test('sitemap discovery only accepts own public product routes and deduplicates numeric identities',()=>{
 const {links}=parseList(xml([url(12),url(12)+'?source=1',root+'product/detail.html?product_no=12',root+'member/1',root+'admin/42','https://other.invalid/product/fish/1/',root+'goods/goods_view.php?goodsNo=13&amp;utm=t',root+'product/one']),sitemap,source);
 assert.deepEqual([...links.values()],[url(12),root+'goods/goods_view.php?goodsNo=13']);
 assert.equal(parseList(xml(['https://ssadagun.com/product/untitled-146']),'https://ssadagun.com/sitemap.xml',{officialURL:'https://ssadagun.com/'}).links.size,1);
 assert.equal(parseList('<script><a href="/product/fish/2/">x</a></script><a href="/product/fish/3/">x</a>',root,source).links.size,1);
});
test('fresh IDs receive slots without starving older entries, including after an insertion',()=>{
 const all=new Map(Array.from({length:9},(_,i)=>['id'+i,url(i+1)])),done=new Set();
 let last={};
 for(let i=0;i<12;i++){
  all.set('fresh'+i,url(100+i));
  last=choose(all,new Set(),new Set(['id2']),last,3);
  if(i)assert(last.selected.has('fresh'+i));
  for(const k of last.selected.keys())done.add(k);
 }
 for(let i=0;i<9;i++)assert.equal(done.has('id'+i),i!==2);
});
test('verified new products are published once, restored across runs, and missing list entries never delete records',async()=>{
 const {result}=await cycle({[sitemap]:xml([url(1),url(2)])});
 assert.equal(result.inventory.verified,2);
 const first=applyUpdates(snapshot,{fixture:result});
 assert.equal(first.catalog.products.length,2);
 const restored=restoreCheckpoint({},first.snapshot,source,{inventory:result.inventory});
 assert.equal(restored.inventory.cursor.after.main,result.inventory.cursor.after.main);
 const warm=restoreCheckpoint({products:[first.snapshot.items[0]]},first.snapshot,source,{inventory:result.inventory});
 assert.equal(warm.products.length,2);
 const again=await cycle({[sitemap]:xml([url(2),url(3)])},restored,source,first.snapshot);
 assert(!again.visited.includes(url(2)));assert(again.visited.includes(url(3)));
 const next=applyUpdates(first.snapshot,{fixture:again.result});
 assert.equal(next.catalog.products.length,3);
 assert.deepEqual(new Set(next.catalog.products.map(p=>p.sourceUrl)),new Set([url(1),url(2),url(3)]));
});
test('child sitemap rotation reads bounded gzip, ignores external children and checks robots for details',async()=>{
 const index='<sitemapindex><loc>https://outside.invalid/map.xml</loc><loc>'+root+'a.xml.gz</loc><loc>'+root+'b.xml</loc></sitemapindex>';
 const responses={[sitemap]:index,[root+'robots.txt']:'User-agent: *\nDisallow: /product/fish/2/',[root+'a.xml.gz']:gzipSync(xml([url(1),url(2)])),[root+'b.xml']:xml([url(3)])};
 const a=await cycle(responses);assert.equal(a.result.inventory.parts,2);assert.equal(a.result.inventory.verified,1);
 assert(!a.visited.includes(url(2)));assert(!a.visited.some(u=>u.includes('outside.invalid')));
 const b=await cycle(responses,a.result);assert(b.visited.includes(url(3)));assert.equal(b.result.inventory.part,2);
});
test('robots denials, HTTP refusal, disabled sources and review holds cannot be bypassed by inventory',async()=>{
 const blocked=await cycle({[root+'robots.txt']:'User-agent: *\nDisallow: /sitemap.xml'});
 assert(!blocked.visited.includes(sitemap));
 for(const code of [403,429]){
  const stopped=await cycle({[sitemap]:xml([url(1),url(2)]),[url(2)]:code});
  assert.equal(stopped.result.httpStatus,code);assert(!stopped.visited.includes(url(1)));
  assert.equal((await cycle({},stopped.result)).visited.length,0);
 }
 assert.equal((await cycle({},{},{...source,enabled:false})).visited.length,0);
 const held=await cycle({[sitemap]:xml([url(1)])},{},{...source,reviewHoldProducts:[{url:url(1)}]});assert(!held.visited.includes(url(1)));
});
test('ambiguous options and unrelated products do not enter through a secondary path',async()=>{
 const {aquaticTitle}=require('../scripts/collector/inventory.cjs');
 assert(!aquaticTitle('물고기 숫가락 젓가락 받침 청자'));
 assert(!aquaticTitle('호박 자배기 옹기 도자기 수반 중'));
 assert(aquaticTitle('깊은 민 옹기 수반 L 어항 구피 수조'));
 const strict={...source,adapter:'cafe24_single_offer'};
 const HTML=detail(url(1))+'<select product_type="product_option"><option>추가금</option></select>';
 const verification=await verifyDiscovered(strict,{...seed,maxProductVerifications:1},[{url:url(1),type:'live',subtype:'fish'}],{},{fetch:async u=>new Response(u.endsWith('robots.txt')?'User-agent: *\nAllow: /':HTML)});
 assert.equal(verification.products.length,0);
 const mixed={...source,inventory:{...source.inventory,aquariumOnly:true,kind:'search',terms:['어항']}};
 const page=root+'product/search.html?keyword='+encodeURIComponent('어항');
 const search=await cycle({[page]:'<a href="'+url(2)+'">수조</a><a href="?keyword=어항&amp;page=2">다음</a>',[url(2)]:detail(url(2),'스테인리스 프라이팬')},{},mixed);
 assert.equal(search.result.products.length,0);assert.equal(search.result.inventory.cursor['어항'],2);
});

test('large discovery ledgers survive cold restoration without changing small or legacy reports',()=>{
 const {packReport,unpackReport}=require('../scripts/collector/report-storage.cjs');
 const ledger={entries:Array.from({length:2500},(_,i)=>({url:url(i+1),status:'pending',name:'네온 테트라'})),unknown:true};
 const report={sources:[{id:'first',discoveryProgress:{discoveryLedger:ledger,priceRefreshCursor:{all:5}}},{id:'second',discoveryProgress:{discoveryLedger:{entries:[]}}},{id:'third'}]};
 const packed=packReport(report);
 assert(packed.sources[0].discoveryProgress.discoveryLedgerGzip.length<JSON.stringify(ledger).length/2);
 assert.deepEqual(packed.sources[1],report.sources[1]);
 assert.deepEqual(unpackReport(JSON.parse(JSON.stringify(packed))),report);
 packed.sources[0].discoveryProgress.discoveryLedgerGzip='broken';
 assert.throws(()=>unpackReport(packed));
});
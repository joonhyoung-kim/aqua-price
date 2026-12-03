const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const AquaCatalog = require('../dist/data-model.js');
const actual = JSON.parse(fs.readFileSync(path.join(__dirname, '../dist/catalog.json'), 'utf8'));
const gear = actual.products.filter(p => p.type === 'gear'&&AquaCatalog.comparisonStatus(p).comparable).sort((a,b) => a.price.amount - b.price.amount);
const plants = actual.products.filter(p=>p.subtype==='aquatic_plant'&&AquaCatalog.comparisonStatus(p).comparable).sort((a,b)=>a.price.amount-b.price.amount);
const fish = actual.products.filter(p=>p.subtype==='fish'&&AquaCatalog.comparisonStatus(p).comparable).sort((a,b)=>a.price.amount-b.price.amount);
const live = actual.products.filter(p => p.type === 'live'&&AquaCatalog.comparisonStatus(p).comparable);
const escaped = value => String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const decoded = value => value.replace(/&(amp|lt|gt|quot|#39);/g,(_,key)=>({amp:'&',lt:'<',gt:'>',quot:'"','#39':"'"}[key]));
const source = fs.readFileSync(path.join(__dirname, '../dist/app.js'), 'utf8');
const uxFixture=require('./fixtures/ux2-catalog.json');
test('livestock card uses one sibling external link with exact option URL and independent favorite',async()=>{
 const rows=actual.products.filter(p=>p.type==='live'&&p.name==='화이트 구피'&&p.variantId);
 const app=await setup({...actual,products:rows},false,'?query=화이트+구피',true,true),html=app.nodes.grid.innerHTML;
 assert.equal((html.match(/class="card-product-link"/g)||[]).length,rows.length);
 for(const p of rows)assert(html.includes('class="card-product-link" href="'+escaped(p.sourceUrl)+'" target="_blank" rel="noopener noreferrer"'));
 assert.doesNotMatch(html,/<a class="card-product-link"[^>]*>[^<]*<(?:button|a)/);
 assert.equal((html.match(/data-favorite=/g)||[]).length,rows.length);
 const css=fs.readFileSync(path.join(__dirname,'../dist/index.html'),'utf8');
 assert.match(css,/#grid>\.live-card \.unit-price,#grid>\.live-card \.offer-actions>\.source\{display:none\}/);
 assert.match(css,/card-product-link:focus-visible/);
});
test('livestock sex options retain identity in names without a separate sex row',async()=>{
 const rows=actual.products.filter(p=>p.type==='live'&&p.name==='화이트 구피'&&p.variantId);
 assert.equal(rows.length,2);
 const app=await setup({...actual,products:rows},false,'?query=화이트+구피',true,true);
 assert.equal(app.names().length,2);assert(app.names().some(n=>n.includes('암컷')));assert(app.names().some(n=>n.includes('수컷')));
 assert.doesNotMatch(app.nodes.grid.innerHTML,/성별:|option-group|offer-spec/);
 for(const p of rows){assert(app.nodes.grid.innerHTML.includes(escaped(p.sourceUrl)));assert(app.nodes.grid.innerHTML.includes(escaped(p.id)));}
 app.pop('?query=화이트+구피&groupOptions=true');assert.equal(app.names().length,2);
});
test('livestock pagination loses no options and gear grouping remains unchanged',async()=>{
 const app=await setup(actual,false,'?type=live&query=구피',true,true);
 const ids=()=>[...app.nodes.grid.innerHTML.matchAll(/data-offer-id="([^"]+)"/g)].map(m=>decoded(m[1]));
 assert.equal(ids().length,24);const first=ids();app.nodes.moreResults.click();assert.equal(ids().length,48);assert.deepEqual(ids().slice(0,24),first);assert.equal(new Set(ids()).size,48);
 const gearRows=AquaCatalog.groupOffers(actual.products.filter(p=>p.type==='gear')).find(g=>g.offers.length>1).offers;
 const gearApp=await setup({...actual,products:gearRows},false,'?type=gear',true,true);
 assert.equal(gearApp.names().length,1);assert.match(gearApp.nodes.grid.innerHTML,/같은 상품의 다른 옵션/);
});
test('livestock cards show compact purchase information while retaining prices and options',async()=>{
 for(const subtype of ['fish','shrimp','aquatic_plant','snail']){
  const app=await setup(actual,false,'?type=live&subtype='+subtype,true,true),html=app.nodes.grid.innerHTML;
  assert.match(html,/card-purchase-summary/);assert.match(html,/card-price-time/);
  assert.match(html,/live-offer/);assert.match(html,/seller-label/);assert.match(html,/class="source"/);
  assert.doesNotMatch(html,/class="(?:shipping|observed|stock-unknown|offer-details)"|상품 상세·확인 정보|총 \d+마리|옵션·수량 미확인/);
 }
 const fish=await setup(uxFixture,false,'?type=live&query=체리바브',true,true);
 assert.match(fish.nodes.grid.innerHTML,/마리당/);assert.match(fish.nodes.grid.innerHTML,/data-favorite/);
 const gear=await setup(actual,false,'?type=gear',true,true);
 assert.match(gear.nodes.grid.innerHTML,/class="card-shipping/);assert.match(gear.nodes.grid.innerHTML,/상품 상세·확인 정보/);assert.doesNotMatch(gear.nodes.grid.innerHTML,/live-offer/);
});
test('enhanced UI keeps drafts and IME separate, restores saved conditions and never exposes missing favorites',async()=>{
 let saved;const storage={getItem:()=>saved,setItem:(_k,v)=>{saved=v;}};
 const app=await setup(uxFixture,false,'?type=live&query=네온테트라',true,true,storage),n=app.nodes;
 assert.match(n.resultTitle.textContent,/상품 .*옵션 포함 64개/);
 const before=n.grid.innerHTML;n.query.value='체리바브';n.query.listeners.input({target:n.query});assert.equal(n.grid.innerHTML,before);assert.match(n.searchSuggestions.innerHTML,/체리바브/);
 n.query.listeners.compositionstart();n.search.listeners.submit({preventDefault(){},isComposing:true});assert.equal(n.grid.innerHTML,before);
 n.query.listeners.compositionend();n.query.listeners.keyup({key:'Enter'});n.search.listeners.submit({preventDefault(){}});assert.match(n.recentSearches.innerHTML,/체리바브/);
 n.saveCondition.listeners.click();assert.match(n.savedConditions.innerHTML,/체리바브/);
 n.wantedQty.value='12';n.wantedQty.listeners.change();n.shoppingFilters.listeners.submit({preventDefault(){}});assert.match(n.grid.innerHTML,/실제/);assert.match(n.grid.innerHTML,/배송 포함 합계 미확인/);
 n.wantedQty.value='-1';n.wantedQty.listeners.change();assert.match(n.quantityError.textContent,/1~100000/);
 const p=uxFixture.products.find(p=>p.name==='체리바브 5마리');n.grid.listeners.click({target:{closest:s=>s==='[data-favorite]'?{dataset:{favorite:p.id}}:null}});assert.match(n.favorites.innerHTML,/체리바브/);assert.equal(app.fetchCount(),1);
 const without=structuredClone(uxFixture);without.products=without.products.filter(x=>x.id!==p.id);const absent=await setup(without,false,'?query=체리바브',true,true,storage);assert(!absent.nodes.grid.innerHTML.includes('data-offer-id="'+p.id+'"'));assert.match(absent.nodes.favorites.innerHTML,/재입고 확인 대기/);
});
test('autocomplete applies the chosen suggestion in one action and Escape cancels',async()=>{
 const app=await setup(uxFixture,false,'?query=네온',true,true),n=app.nodes,before=n.grid.innerHTML;
 n.query.value='체리';n.query.listeners.input({target:n.query});assert.equal(n.grid.innerHTML,before);
 n.query.listeners.keydown({key:'ArrowDown',preventDefault(){}});n.query.listeners.keydown({key:'Enter',preventDefault(){}});
 assert.match(n.query.value,/체리/);assert.notEqual(n.grid.innerHTML,before);assert.equal(n.searchSuggestions.hidden,true);
 assert.equal(new URLSearchParams(app.search()).get('query'),n.query.value);
 const committed=n.grid.innerHTML;
 n.query.value='팬더';n.query.listeners.input({target:n.query});n.query.listeners.keydown({key:'Escape'});
 assert.equal(n.searchSuggestions.hidden,true);assert.equal(n.grid.innerHTML,committed);
 n.query.listeners.input({target:n.query});n.searchSuggestions.listeners.click({target:{closest:()=>({dataset:{suggestion:'0'}})}});
 assert.equal(n.searchSuggestions.hidden,true);assert.notEqual(n.grid.innerHTML,committed);
 assert.match(n.recentSearches.innerHTML,/팬더/);
});
test('changing search scope dismisses stale autocomplete without losing the draft',async()=>{
 const app=await setup(uxFixture,false,'?type=live',true,true),n=app.nodes;
 n.query.value='체리';n.query.listeners.input({target:n.query});
 n.query.listeners.keydown({key:'ArrowDown',preventDefault(){}});
 assert.match(n.searchSuggestions.innerHTML,/체리바브/);
 app.type('gear');
 assert.equal(n.searchSuggestions.hidden,true);assert.equal(n.query.attributes['aria-expanded'],'false');
 assert.equal(n.query.attributes['aria-activedescendant'],'');assert.equal(n.query.value,'체리');
 assert.match(n.draftStatus.textContent,/입력 중/);
 n.searchSuggestions.listeners.click({target:{closest:()=>({dataset:{suggestion:'0'}})}});
 assert.equal(AquaCatalog.filtersFromSearch(app.search()).query,'');
 n.query.value='외부';n.query.listeners.input({target:n.query});
 assert.match(n.searchSuggestions.innerHTML,/외부여과기/);
});
test('fresh typed and autocomplete searches use relevance without replacing deliberate price sorting',async()=>{
 const search=async(initial,sort,select=false)=>{
  const app=await setup(uxFixture,false,initial,true,true),n=app.nodes;
  if(sort){app.sort('high');app.sort(sort);}
  n.query.value='외부';n.query.listeners.input({target:n.query});
  if(select){n.query.listeners.keydown({key:'ArrowDown',preventDefault(){}});n.query.listeners.keydown({key:'Enter',preventDefault(){}});}
  else n.search.listeners.submit({preventDefault(){}});
  return AquaCatalog.filtersFromSearch(app.search());
 };
 for(const select of [false,true]){
  assert.equal((await search('?type=gear',null,select)).sort,'relevance');
  assert.equal((await search('?type=gear','low',select)).sort,'low');
  assert.equal((await search('?type=gear&sort=high',null,select)).sort,'high');
 }
 assert.equal((await search('?type=gear&sort=low')).sort,'low');
});
test('product filter chips omit the query and reset preserves search and sort',async()=>{
 const search='?type=gear&query=외부여과기&sort=high&minPrice=1000&maxPrice=500000';
 const app=await setup(uxFixture,false,search,true,true),n=app.nodes;
 assert.doesNotMatch(n.activeFilters.innerHTML,/data-clear-filter="(?:query|sort)"/);
 assert.match(n.activeFilters.innerHTML,/id="clearAllFilters"/);
 n.activeFilters.listeners.click({target:{id:'clearAllFilters',closest:()=>null}});
 const f=AquaCatalog.filtersFromSearch(app.search());
 assert.equal(f.type,'gear');assert.equal(f.query,'외부여과기');assert.equal(f.sort,'high');
 assert.equal(f.minPrice,null);assert.equal(f.maxPrice,null);
});
test('one-click searches choose their scope and leave unrelated narrow filters behind',async()=>{
 const app=await setup(uxFixture,false,'?type=live&subtype=shrimp&query=체리새우&sort=unit&maxPrice=200',true,true),n=app.nodes;
 n.searchStarters.listeners.click({target:{closest:()=>({dataset:{searchExample:'외부여과기',searchScope:'gear'}})}});
 const f=AquaCatalog.filtersFromSearch(app.search());assert.equal(f.type,'gear');assert.equal(f.query,'외부여과기');assert.equal(f.sort,'relevance');
 assert.equal(f.subtype,'all');assert.equal(f.maxPrice,null);assert.equal(f.unitScope,'');assert.equal(app.fetchCount(),1);
 assert.match(n.recentSearches.innerHTML,/외부여과기/);
});
test('enhanced price comparison retains exact option links and individual filter clearing',async()=>{
 const app=await setup(uxFixture,false,'?type=gear&query=섭스프로&compareAcross=true',true,true),n=app.nodes;
 assert.match(n.sellerComparisons.innerHTML,/93,000/);assert.match(n.sellerComparisons.innerHTML,/128,000/);assert.doesNotMatch(n.sellerComparisons.innerHTML,/206,000/);
 n.activeFilters.listeners.click({target:{closest:()=>({dataset:{clearFilter:'query'}})}});assert.equal(n.query.value,'');assert(!n.activeFilters.innerHTML.includes('섭스프로 ×'));
 n.activeFilters.listeners.click({target:{id:'clearAllFilters',closest:()=>null}});assert.equal(n.compareAcross.checked,false);
});
test('typed model search from livestock exposes gear without an extra range click',async()=>{
 const app=await setup(actual,false,'?type=live&subtype=shrimp',true,true),n=app.nodes;
 n.query.value='에하임 2215';n.query.listeners.input({target:n.query});n.search.listeners.submit({preventDefault(){}});
 const filters=AquaCatalog.filtersFromSearch(app.search());assert.equal(filters.type,'all');assert.equal(filters.subtype,'all');
 assert.match(n.grid.innerHTML,/card-pack">본체/);assert.match(n.grid.innerHTML,/card-pack">세트/);
 assert.match(n.grid.innerHTML,/배송비 미확인/);assert.doesNotMatch(n.grid.innerHTML,/배송 포함 예상 [0-9,]+원/);
});
test('card shipping total is printed only with complete quantity and fee evidence',async()=>{
 const base=uxFixture.products.find(p=>p.type==='live'&&p.name==='체리바브 5마리');assert(base);
 const observedAt=new Date().toISOString();
 const p={...base,observedAt,minimumOrderPacks:1,shipping:{amount:3000,currency:'KRW'},shippingPolicy:{verified:true,sellerId:base.sellerId,evidenceUrl:base.sourceUrl,observedAt,amount:3000,freeThreshold:null,chargeUnit:'order',conditionsComplete:true,packaging:{amount:1000,unit:'order'}}};
 const {nodes}=await setup({...uxFixture,asOf:observedAt,products:[p]},false,'?type=live',true,true);assert.match(nodes.grid.innerHTML,/5마리 묶음/);
 const total=(p.price.amount+4000).toLocaleString('ko-KR');assert.ok(nodes.grid.innerHTML.includes('배송 포함 예상 '+total+'원'));assert.match(nodes.grid.innerHTML,/card-price-time/);
 const partial=await setup({...uxFixture,asOf:observedAt,products:[{...p,shippingPolicy:{...p.shippingPolicy,conditionsComplete:false}}]},false,'?type=live',true,true);
 assert.match(partial.nodes.grid.innerHTML,/기본 배송 3,000원 · 합계 미확인/);assert.doesNotMatch(partial.nodes.grid.innerHTML,/배송 포함 예상 [0-9,]+원/);
});
// Existing card/gear scenarios use an explicit URL; default-entry behavior has its own regression.
async function setup(data = actual, fail = false, search = '?type=gear&subtype=aquatic_plant', grouped = false, enhanced = false, localStorage) {
  if(!grouped)search+=(search?'&':'?')+'groupOptions=false';
  const element = (dataset = {}) => ({ dataset, value: '', checked: false, textContent: '', innerHTML: '', listeners: {}, attributes: {}, classList: { toggle() {} }, check: { textContent: '' }, setAttribute(k, v) { this.attributes[k] = String(v); }, addEventListener(e, cb) { const prior=this.listeners[e];this.listeners[e]=event=>{prior?.(event);cb(event);}; }, click() { this.listeners.click?.(); }, querySelector() { return this.check; } });
  const nodes = Object.fromEntries(['unitScope','unitControls','wantedQty','quantityError','compareAcross','quickRecent','activeFilters','recentSearches','favorites','savedConditions','storageStatus','personalLibrary','saveCondition','clearLibrary','sellerComparisons','searchStarters','searchSuggestions','draftStatus','comparison','observedDays','minPrice','maxPrice','groupOptions','seller','advancedMetrics','emptyActions','shoppingFilters','filterError','clearQuery','resetFilters','searchAllTypes','recoveryStatus','grid', 'resultTitle', 'resultNote', 'dataStatus', 'hint', 'sellerLinks', 'catalogScope', 'coverageNotice', 'paginationStatus', 'moreResults', 'sort', 'period', 'query', 'search', 'includeUnknown', 'livestockFilters', 'fishFilters', 'sortStatus', 'groupTree', 'groupPath'].map(id => [id, element()]));
  nodes.sort.value = 'low'; nodes.period.value = 'all'; nodes.includeUnknown.checked = true;
  const sortOptions = Object.fromEntries(['low','high','sales','new','observed'].map(value=>[value,element()]));
  nodes.sort.querySelector = selector => sortOptions[selector.match(/value="([^"]+)"/)[1]];
  const types = ['live', 'gear'].map(type => element({ type }));
  const subtypes = ['all', 'fish', 'shrimp', 'aquatic_plant', 'snail'].map(subtype => element({ subtype }));
  const fishGroups = Object.keys(AquaCatalog.fishGroups).map(fishGroup => element({ fishGroup }));
  let images = [], tool;
  nodes.grid.querySelectorAll = () => {
    images = [...nodes.grid.innerHTML.matchAll(/<img src="([^"]+)"/g)].map(match => {
      const fallback = { hidden: true };
      return { src: match[1], hidden: false, complete: false, naturalWidth: 1, listeners: {}, fallback, addEventListener(e, cb) { this.listeners[e] = cb; }, parentElement: { querySelector() { return fallback; } } };
    }); return images;
  };
  const document = {
    querySelector(selector) {
      if (selector.startsWith('#')) return nodes[selector.slice(1)];
      const match = selector.match(/^\[data-(type|subtype)="(.+)"\]$/);
      if(!match)return null;
      return (match[1] === 'type' ? types : subtypes).find(e => e.dataset[match[1]] === match[2]);
    },
    querySelectorAll(selector) { if(selector === '[data-fish-group]') return fishGroups; return selector === '[data-type]' ? types : selector === '[data-subtype]' ? subtypes : []; },
    modelContext: { registerTool(value) { tool = value; } },
  };
  let renderCalls=0,fetchCalls=0;
  const location={search,href:'https://example.invalid/'+search},history={replaceState(_a,_b,value){renderCalls++;location.href=new URL(value,location.href).href;location.search=new URL(location.href).search;}};
  const windowListeners={};history.pushState=history.replaceState;
  const context = vm.createContext({ localStorage,addEventListener:(name,fn)=>{windowListeners[name]=fn;},document, AquaCatalog, location, history, URL, fetch: () => {fetchCalls++;return fail ? Promise.reject(Error('offline')) : Promise.resolve({ ok: true, json: () => Promise.resolve(data) });} });
  vm.runInContext(source, context, { filename: 'dist/app.js' });
  if(enhanced)vm.runInContext(fs.readFileSync(path.join(__dirname,'../dist/enhancements.js'),'utf8'),context);
  await new Promise(resolve => setImmediate(resolve));
  const choose=(leaf,browse='all')=>nodes.groupTree.listeners.click({target:{closest(selector){return selector==='[data-live-group]'?{dataset:{liveGroup:leaf,browseFilter:browse}}:null;}}});
  const chooseGear=(leaf,category='all')=>nodes.groupTree.listeners.click({target:{closest(selector){return selector==='[data-gear-group]'?{dataset:{gearGroup:leaf,gearCategory:category}}:null;}}});
  return { pop(search){location.search=search;location.href='https://example.invalid/'+search;windowListeners.popstate();}, chooseGear, openGear(category){nodes.groupTree.listeners.click({target:{closest(selector){return selector==='[data-gear-browse]'?{dataset:{gearBrowse:category}}:null;}}});}, renderCount:()=>renderCalls,fetchCount:()=>fetchCalls, nodes, types, subtypes, fishGroups, sortOptions, fishGroup:choose, choose, open(browse){nodes.groupTree.listeners.click({target:{closest(selector){return selector==='[data-browse-group]'?{dataset:{browseGroup:browse}}:null;}}});}, search(){return location.search;}, subtype(v) { subtypes.find(e => e.dataset.subtype === v).click(); }, get images() { return images; }, get tool() { return tool; }, names() { return [...nodes.grid.innerHTML.matchAll(/<h3(?:\s[^>]*)?>(.*?)<\/h3>/g)].map(m => decoded(m[1])); }, sort(v) { nodes.sort.value=v;nodes.sort.listeners.change(); }, type(v) { types.find(e => e.dataset.type === v).click(); } };
}
test('default entry selects all livestock, while explicit URL re-entry preserves controls', async () => {
 const app=await setup(actual,false,'');
 assert.equal(app.types.find(b=>b.dataset.type==='live').attributes['aria-pressed'],'true');
 assert.equal(app.subtypes.find(b=>b.dataset.subtype==='all').attributes['aria-pressed'],'true');
 assert.equal(app.nodes.period.value,'all');assert.equal(app.nodes.fishFilters.hidden,true);
 assert.deepEqual(app.names(),[...live].sort((a,b)=>a.price.amount-b.price.amount).slice(0,24).map(p=>p.name));
 for(const s of ['fish','shrimp','aquatic_plant','snail']){app.subtype(s);assert.match(app.nodes.resultTitle.textContent,new RegExp(s==='fish'?'물고기':s==='shrimp'?'새우':s==='snail'?'달팽이':'수초'));}
 const explicit=await setup(actual,false,'?type=gear&sort=high&days=30&includeUnknown=false');
 assert.equal(explicit.nodes.sort.value,'high');assert.equal(explicit.nodes.period.value,'30');assert.equal(explicit.nodes.includeUnknown.checked,false);assert.deepEqual(explicit.names(),[]);
});
test('published missing metrics disable unavailable sorts without inventing ranking',async()=>{
 assert.equal(actual.products.filter(p=>p.registeredAt!==null||p.cumulativeSales!==null||p.periodSales!==null).length,0);
 const app=await setup(actual,false,'');assert.equal(app.sortOptions.sales.disabled,true);assert.equal(app.sortOptions.new.disabled,true);
 assert.equal(app.nodes.sortStatus.hidden,true);assert.equal(app.nodes.advancedMetrics.hidden,true);assert.equal(app.sortOptions.sales.hidden,true);
 app.sort('observed');assert.deepEqual(app.names(),[...live].sort((a,b)=>Date.parse(b.observedAt)-Date.parse(a.observedAt)).slice(0,24).map(p=>p.name));
 const explicit=await setup(actual,false,'?sort=new');assert.equal(explicit.nodes.sort.value,'new');assert.deepEqual(explicit.names(),[]);assert.match(explicit.nodes.grid.innerHTML,/실제 상품 등록일/);
});
test('hierarchy leaf buttons show counts, hide empty leaves and combine URL/sort/period',async()=>{
 const search='?type=live&subtype=shrimp&liveGroup=shrimp_blue&sort=high&days=7',app=await setup(actual,false,search);
 assert.match(app.nodes.groupTree.innerHTML,/data-live-group="shrimp_blue"[^>]*aria-pressed="true"/);assert.equal(app.nodes.fishFilters.hidden,false);
 const filters=AquaCatalog.filtersFromSearch(search);
const blueRows=AquaCatalog.selectProducts(actual,filters).rows;
assert.match(
 app.nodes.groupTree.innerHTML,
 new RegExp('블루벨벳·블루드림</span><span class="group-count">'+blueRows.length+'개')
);
const baseRows=AquaCatalog.selectProducts(actual,{
 ...filters,fishGroup:'all',liveGroup:'all',browseGroup:'all'
}).rows;
const otherCount=baseRows.filter(p=>AquaCatalog.livestockGroup(p)==='other').length;
if(otherCount){
 assert.match(
  app.nodes.groupTree.innerHTML,
  new RegExp('기타·미분류</span><span class="group-count">'+otherCount+'개')
 );
}else{
 assert.doesNotMatch(app.nodes.groupTree.innerHTML,/data-live-group="other"/);
}
 const expected=AquaCatalog.selectProducts(actual,AquaCatalog.filtersFromSearch(search)).rows;
 assert.deepEqual(app.names(),expected.slice(0,24).map(p=>p.name));
 app.choose('shrimp_yamato');assert.deepEqual(app.names(),AquaCatalog.selectProducts(actual,AquaCatalog.filtersFromSearch(app.search())).rows.slice(0,24).map(p=>p.name));
 app.subtype('aquatic_plant');assert.match(app.nodes.groupTree.innerHTML,/data-live-group="all" data-browse-filter="all" aria-pressed="true"/);
 const plantBase=AquaCatalog.selectProducts(actual,AquaCatalog.filtersFromSearch(app.search())).rows;
 assert.equal(app.nodes.groupTree.innerHTML.includes('data-live-group="plant_fern"'),plantBase.some(p=>AquaCatalog.livestockGroup(p)==='plant_fern'));
 app.choose('plant_rotala');assert.deepEqual(app.names(),AquaCatalog.selectProducts(actual,AquaCatalog.filtersFromSearch(app.search())).rows.slice(0,24).map(p=>p.name));
 app.subtype('all');assert.equal(app.nodes.fishFilters.hidden,true);assert.equal(app.names().length,24);
});
test('legacy URLs preserve selection and actual other products remain visible',async()=>{
 const search='?subtype=fish&fishGroup=guppy&sort=high&days=all';
 const app=await setup(actual,false,search);
 assert.match(app.nodes.groupTree.innerHTML,/data-live-group="guppy"[^>]*aria-pressed="true"/);
 assert.deepEqual(
  app.names(),
  AquaCatalog.selectProducts(actual,AquaCatalog.filtersFromSearch(search))
   .rows.slice(0,24).map(p=>p.name)
 );

 const otherSearch='?subtype=shrimp&liveGroup=other';
 const expected=AquaCatalog.selectProducts(
  actual,AquaCatalog.filtersFromSearch(otherSearch)
 ).rows;
 const other=await setup(actual,false,otherSearch);
 assert.match(other.nodes.groupTree.innerHTML,/data-live-group="other"[^>]*aria-pressed="true"/);
 assert.match(
  other.nodes.groupTree.innerHTML,
  new RegExp('기타·미분류</span><span class="group-count">'+expected.length+'개')
 );
 assert.deepEqual(other.names(),expected.slice(0,24).map(p=>p.name));
 assert.ok(expected.every(p=>p.type==='live'&&p.subtype==='shrimp'&&AquaCatalog.livestockGroup(p)==='other'));
});

test('an explicitly selected empty other group remains selectable',async()=>{
 // Test-only fixture; published data is unchanged.
 const fixture=structuredClone(actual);
 fixture.products=[];
 const empty=await setup(fixture,false,'?subtype=shrimp&liveGroup=other');
 assert.match(empty.nodes.groupTree.innerHTML,/data-live-group="other"[^>]*aria-pressed="true"/);
 assert.match(empty.nodes.groupTree.innerHTML,/기타·미분류<\/span><span class="group-count">0개/);
 assert.deepEqual(empty.names(),[]);
});

test('fish categories are immediately exposed without accordion expansion',async()=>{
 const app=await setup(actual,false,'?subtype=fish');const before=app.names();
 assert.doesNotMatch(app.nodes.groupTree.innerHTML,/data-browse-group=|aria-expanded=/);
 for(const key of ['guppy','cory','tetra'])assert.match(app.nodes.groupTree.innerHTML,new RegExp('data-live-group="'+key+'"'));
 app.choose('cory');assert.notDeepEqual(app.names(),before);assert.match(app.nodes.groupTree.innerHTML,/data-live-group="cory"[^>]*aria-pressed="true"/);
});
test('collection all and leaf selections preserve counts, paths, URL reload and overall reset',async()=>{
 const app=await setup(actual,false,'?subtype=fish&sort=high&days=7');app.open('bottom');app.choose('all','bottom');
 const expected=AquaCatalog.selectProducts(actual,AquaCatalog.filtersFromSearch(app.search()));
 assert.match(app.nodes.groupPath.textContent,/물고기 › 코리·플레코·로치 › 그룹 전체/);assert.ok(app.search().includes('browseGroup=bottom'));
 assert.deepEqual(app.names(),expected.rows.slice(0,24).map(p=>p.name));
 const reentry=await setup(actual,false,app.search());assert.equal(reentry.nodes.groupPath.textContent,app.nodes.groupPath.textContent);assert.deepEqual(reentry.names(),app.names());
 app.choose('cory');assert.match(app.nodes.groupPath.textContent,/물고기 › 코리·플레코·로치 › 코리도라스/);
 assert.ok(app.search().includes('fishGroup=cory'));assert.ok(!app.search().includes('browseGroup='));
 app.choose('all');assert.match(app.nodes.groupPath.textContent,/물고기 › 전체$/);assert.equal(new URLSearchParams(app.search()).has('fishGroup'),false);
 app.subtype('shrimp');assert.equal(new URLSearchParams(app.search()).has('browseGroup'),false);
});
test('hierarchy keeps a selected empty collection and leaf available without showing unrelated empties',async()=>{
 const app=await setup(actual,false,'?subtype=shrimp&browseGroup=color&days=7&includeUnknown=false');
 assert.match(app.nodes.groupTree.innerHTML,/data-browse-filter="color" aria-pressed="true"/);assert.match(app.nodes.groupTree.innerHTML,/색상으로 찾기 전체<\/span><span class="group-count">0개/);
 assert.doesNotMatch(app.nodes.groupTree.innerHTML,/data-live-group="shrimp_bee"/);assert.deepEqual(app.names(),[]);
 app.choose('shrimp_blue');assert.match(app.nodes.groupTree.innerHTML,/data-live-group="shrimp_blue"[^>]*aria-pressed="true"/);assert.match(app.nodes.groupTree.innerHTML,/블루벨벳·블루드림<\/span><span class="group-count">0개/);
});
test('known metrics enable sorts, count unknown exclusions and respect exact selected sales windows',async()=>{
 const data=structuredClone(actual),p=data.products.find(p=>p.type==='gear');
 p.observedAt=data.asOf;p.registeredAt=new Date(Date.parse(data.asOf)-86400000).toISOString();p.cumulativeSales=0;
 p.periodSales={count:2,startAt:new Date(Date.parse(data.asOf)-7*86400000).toISOString(),endAt:data.asOf};
 const app=await setup(data,false,'?type=gear&sort=sales');
 assert.equal(app.sortOptions.sales.disabled,false);assert.equal(app.sortOptions.new.disabled,false);assert.deepEqual(app.names(),[p.name]);assert.match(app.nodes.hint.textContent,/누적 판매량 미확인 .*개 제외/);
 app.nodes.period.value='7';app.nodes.period.listeners.change();assert.equal(app.sortOptions.sales.disabled,false);assert.deepEqual(app.names(),[p.name]);
 app.nodes.period.value='30';app.nodes.period.listeners.change();assert.equal(app.sortOptions.sales.disabled,true);assert.deepEqual(app.names(),[]);assert.match(app.nodes.grid.innerHTML,/정확히 일치/);
 app.sort('new');assert.deepEqual(app.names(),[p.name]);
});
test('cards show seller, full name, option, price, observation and shipping with a safe link', async () => {
 const app=await setup();assert.deepEqual(app.names(),gear.slice(0,24).map(p=>p.name));
 assert.match(app.nodes.dataStatus.textContent,/가격·재고는 마지막 확인 기준/);
 const cards=[...app.nodes.grid.innerHTML.matchAll(/<article class="card">([\s\S]*?)<\/article>/g)];assert.equal(cards.length,Math.min(24,gear.length));
 for(const card of cards){assert.match(card[1],/class="offer-spec"/);assert.match(card[1],/배송비 미확인/);assert.match(card[1],/<time datetime=/);assert.match(card[1],/판매처에서 보기/);assert.equal((card[1].match(/<a /g)||[]).length,1);}
 for(const product of gear.slice(0,24))assert.ok(app.nodes.grid.innerHTML.includes(escaped(product.sourceUrl)));
 assert.equal(app.images.length,gear.slice(0,24).filter(p=>p.photo.url).length);
});

test('product quantity and original full title remain intact without extra option text',async()=>{
 const data=structuredClone(actual),product=data.products.find(p=>p.type==='gear');product.name='원문 상품 3cm · 5마리 구성';product.originalTitle=product.name;product.price.amount=1;const app=await setup(data);assert.ok(app.names().includes(product.name));assert.doesNotMatch(app.nodes.grid.innerHTML,/<details|class="spec"/);
});

test('sorts stay exclusive, unknown dates never become newest or sales ranking', async () => {
  const app = await setup();
  app.sort('high'); assert.deepEqual(app.names(), [...gear].sort((a,b)=>b.price.amount-a.price.amount).slice(0,24).map(p=>p.name));
  app.sort('sales'); assert.deepEqual(app.names(), []); assert.match(app.nodes.grid.innerHTML, /실제 판매량이 없습니다/);
  assert.equal(app.nodes.sort.value,'sales');
  app.sort('new'); assert.deepEqual(app.names(), []); assert.match(app.nodes.grid.innerHTML, /신상품순으로 정렬할 수 없습니다/);
  app.sort('low'); app.type('live'); assert.equal(app.names().length, Math.min(24,plants.length));  
  assert.equal(app.types.filter(b => b.attributes['aria-pressed'] === 'true').length, 1);
});
test('unknown-registration checkbox and all three period choices are honest', async () => {
  const app = await setup();
  for (const days of [7, 30, 90]) { app.nodes.period.value = String(days); app.nodes.period.listeners.change(); assert.equal(app.names().length, Math.min(24,gear.length)); }
  app.nodes.includeUnknown.checked = false; app.nodes.includeUnknown.listeners.change(); assert.deepEqual(app.names(), []);
  assert.ok(app.nodes.hint.textContent.includes(`미확인 ${gear.length}개 제외`));
  app.nodes.includeUnknown.checked = true; app.nodes.includeUnknown.listeners.change(); assert.equal(app.names().length, Math.min(24,gear.length));
});
test('search is local and includes original product title, not only short title', async () => {
  const app = await setup();
  app.nodes.query.value = '  HJ-952  '; app.nodes.query.listeners.input({ target: app.nodes.query }); app.nodes.search.listeners.submit({preventDefault(){}});
  assert.ok(app.names().length > 0); assert.ok(app.names().every(name => name.includes('HJ-952')));
  app.nodes.query.value = 'no match'; let prevented = false; app.nodes.search.listeners.submit({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true); assert.deepEqual(app.names(), []);
});
function isolatedSecurityCatalog() {
  // Security assertions use one isolated, deliberately rendered item. Never select
  // an arbitrary production row that new prices or pagination can push off-page.
  const product = {
    id: 'security-fixture', verified: true, sellerId: 'security-fixture.invalid',
    sourceUrl: 'https://security-fixture.invalid/product?sku=fixture&x="unsafe"&single=\'quote\'',
    name: 'Security fixture "quoted" <img src=x onerror=alert(1)> <script>alert(1)</script> & \'single\'',
    originalTitle: 'Security fixture "quoted" <script>alert(1)</script> &',
    spec: 'fixture only', type: 'gear', subtype: 'filter',
    observedAt: '2026-01-01T00:00:00Z', registeredAt: null,
    price: { amount: 14000, currency: 'KRW' }, shipping: null,
    cumulativeSales: null, periodSales: null, available: true,
    photo: { url: 'https://security-fixture.invalid/photo.jpg?x=\"photo\"&single=\'quote\'', usePermission: 'allowed', permissionEvidenceUrl: 'https://security-fixture.invalid/product?sku=fixture' },
  };
  const data = {
    schemaVersion: 1, status: 'ready', reason: 'Isolated security test fixture',
    asOf: product.observedAt,
    sellers: [{ id: product.sellerId, name: 'Security fixture seller', officialUrl: 'https://security-fixture.invalid/' }],
    products: [product],
  };
  return data;
}
test('product text and attribute strings are escaped; source links remain safe', async () => {
  const data = isolatedSecurityCatalog(), product = data.products[0];
  AquaCatalog.validateCatalog(data);
  const app = await setup(data, false, '?type=gear&sort=low&days=all&includeUnknown=true');
  assert.deepEqual(app.names(), [product.name], 'the exact malicious fixture must actually be rendered');
  const cards = [...app.nodes.grid.innerHTML.matchAll(/<article class="card">([\s\S]*?)<\/article>/g)];
  assert.equal(cards.length, 1);
  const card = cards[0][1];
  assert.ok(!card.includes('<script>alert'));
  assert.ok(!card.includes('<img src=x'));
  assert.ok(card.includes('&lt;script&gt;'));
  assert.ok(card.includes('&amp;x=&quot;unsafe&quot;'));
  assert.ok(card.includes(`<h3 title="${escaped(product.name)}">${escaped(product.name)}</h3>`));
  assert.ok(card.includes(`<img src="${escaped(product.photo.url)}" alt="${escaped(product.name)} 상품 사진"`));
  assert.equal((card.match(/<img /g) || []).length, 1, 'the fixture photo is the only image element');
  const link = card.match(/<a class="source" href="([^"]+)" target="_blank" rel="noopener noreferrer">판매처에서 보기 ↗<\/a>/);
  assert.ok(link, 'one escaped HTTPS source link with safe new-tab attributes must remain');
  assert.equal(decoded(link[1]), product.sourceUrl);
  assert.equal(new URL(decoded(link[1])).protocol, 'https:');
  assert.equal(new URL(decoded(link[1])).hostname, product.sellerId);
  assert.equal((card.match(/<a /g) || []).length, 1);
  for (const unsafe of ['javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'https://user@security-fixture.invalid/']) {
    const invalid = structuredClone(data); invalid.products[0].sourceUrl = unsafe;
    assert.throws(() => AquaCatalog.validateCatalog(invalid), /검증된 판매처·출처 필요/);
    const rejected = await setup(invalid, false, '?type=gear');
    assert.deepEqual(rejected.names(), []);
    assert.doesNotMatch(rejected.nodes.grid.innerHTML, /class="source"/);
  }
});
test('failed photo keeps accessible fallback and seller link without extra card text', async () => {
  const data = isolatedSecurityCatalog();
  const app = await setup(data, false, '?type=gear');
  assert.deepEqual(app.names(), [data.products[0].name]);
  assert.equal(app.images.length, 1, 'the isolated photo fixture must actually render');
  const image = app.images[0]; image.listeners.error();
  assert.equal(image.hidden, true); assert.equal(image.fallback.hidden, false);
  assert.doesNotMatch(app.nodes.grid.innerHTML,/사진을 불러오지 못했습니다/); assert.match(app.nodes.grid.innerHTML, /판매처에서 보기/);
});
test('failed or invalid catalog never falls back to fictitious sample products', async () => {
  for (const app of [await setup(actual, true), await setup({ bad: true })]) {
    assert.deepEqual(app.names(), []); assert.match(app.nodes.dataStatus.textContent, /불러오거나 검증하지 못했습니다/);
    assert.ok(!app.nodes.grid.innerHTML.includes('네온테트라'));
  }
});
test('tool updates all controls including registration opt-in and rejects malformed filters', async () => {
  const app = await setup();
  assert.equal(app.tool.execute({ type: 'gear', sort: 'low', days: 7, includeUnknownRegistration: false }).count, 0);
  assert.equal(app.nodes.includeUnknown.checked, false);
  assert.equal(app.tool.execute({ type: 'gear', sort: 'low', days: 30, includeUnknownRegistration: true }).count, gear.length);
  assert.throws(() => app.tool.execute({ type: 'bad', sort: 'low', days: 7 }), /잘못된 조회 조건/);
  assert.throws(() => app.tool.execute({ type: 'gear', sort: 'low', days: 7, query: 5 }), /잘못된 조회 조건/);
});
test('markup declares live default and responsive rules for narrow and wide screens', () => {
  const html = fs.readFileSync(path.join(__dirname, '../dist/index.html'), 'utf8');
  assert.match(html, /data-type="live" class="active" aria-pressed="true"/);
  assert.match(html, /data-type="gear" aria-pressed="false"/);
  assert.match(html, /id="includeUnknown" type="checkbox" checked/);
  assert.doesNotMatch(html, /id="catalogScope"|id="sellerLinks"|id="coverageNotice"|id="resultNote"/);
  assert.match(html, /@media\(max-width:760px\)/); assert.match(html, /repeat\(2,minmax\(0,1fr\)\)/); assert.match(html, /repeat\(3,minmax\(0,1fr\)\)/);
  assert.match(html, /overflow-wrap:anywhere/);
});
test('larger confirmed lists render 24 cards at a time and reset pages after filters', async () => {
  const data = structuredClone(actual);
  data.products = Array.from({ length: 2000 }, (_, i) => ({ ...structuredClone(gear[i % gear.length]), id: 'synthetic-test-' + i, name: 'TEST ' + i, price: { amount: i + 1, currency: 'KRW' } }));
  const app = await setup(data);
  assert.equal(app.names().length, 24); assert.equal(app.nodes.moreResults.hidden, false);
  assert.match(app.nodes.paginationStatus.textContent, /2000개 중 24개/);
  app.nodes.moreResults.listeners.click(); assert.equal(app.names().length, 48);
  app.sort('high'); assert.equal(app.names().length, 24); assert.equal(app.names()[0], 'TEST 1999');
});
test('cards exclude sellers without products', async () => {
  const data = structuredClone(actual);
  data.sellers.push({ id: 'research-only', name: 'INVESTIGATED ONLY', officialUrl: 'https://example.invalid/' });
  const app = await setup(data);
  
  
  assert.ok(!app.nodes.grid.innerHTML.includes('INVESTIGATED ONLY'));
});

test('livestock subfilters default to plants, show honest empty categories and survive gear round trips', async () => {
  const app = await setup(); assert.equal(app.nodes.livestockFilters.hidden, true);
  app.type('live'); assert.equal(app.nodes.livestockFilters.hidden, false); assert.equal(app.names().length, Math.min(24,plants.length));
  assert.match(app.nodes.resultTitle.textContent, /수초/);
  for (const subtype of ['fish','shrimp','snail']) {
    app.subtype(subtype); assert.equal(app.names().length, Math.min(24, actual.products.filter(p=>p.subtype===subtype&&AquaCatalog.comparisonStatus(p).comparable).length)); assert.match(app.nodes.grid.innerHTML, /판매처에서 보기/); assert.equal(app.images.length, actual.products.filter(p=>p.subtype===subtype&&AquaCatalog.comparisonStatus(p).comparable).sort((a,b)=>a.price.amount-b.price.amount).slice(0,24).filter(p=>p.photo.url).length);
    assert.equal(app.subtypes.filter(b=>b.attributes['aria-pressed']==='true').length, 1);
  }
  app.type('gear'); assert.equal(app.nodes.livestockFilters.hidden, true); assert.equal(app.names().length, 24);
  app.type('live'); assert.match(app.nodes.resultTitle.textContent, /달팽이/); assert.equal(app.names().length,Math.min(24,actual.products.filter(p=>p.subtype==='snail').length));
  app.subtype('aquatic_plant'); assert.equal(app.names().length, Math.min(24,plants.length));
  app.nodes.query.value='2구'; app.nodes.query.listeners.input({target:app.nodes.query}); app.nodes.search.listeners.submit({preventDefault(){}}); assert.equal(AquaCatalog.filtersFromSearch(app.search()).type,'all'); assert.equal(app.names().length,Math.min(24,AquaCatalog.selectProducts(actual,AquaCatalog.filtersFromSearch(app.search())).rows.length));
  app.type('live');app.subtype('aquatic_plant');
  app.subtype('fish'); assert.deepEqual(app.names(), []); app.subtype('aquatic_plant'); assert.equal(app.names().length, Math.min(24,AquaCatalog.selectProducts(actual,{type:'live',subtype:'aquatic_plant',sort:'low',days:'all',query:app.nodes.query.value,includeUnknownRegistration:true}).rows.length));
  app.nodes.query.value='찾을수없는상품'; app.nodes.query.listeners.input({target:app.nodes.query}); app.nodes.search.listeners.submit({preventDefault(){}}); assert.deepEqual(app.names(), []); assert.match(app.nodes.grid.innerHTML, /검색어/);
});
test('livestock controls wrap into four mobile columns with clear pressed state and keyboard focus', () => {
 const html=fs.readFileSync(path.join(__dirname,'../dist/index.html'),'utf8');
 for(const value of ['fish','shrimp','aquatic_plant','snail']) assert.ok(html.includes('data-subtype="'+value+'"'));
 assert.match(html,/grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/); assert.match(html, /min-height:44px/); assert.match(html,/focus-visible/); assert.match(html,/\[hidden\]\{display:none!important\}/);
});

test('missing verified subtype still explains only connected information; direct photos never become placeholders',async()=>{
 const data=structuredClone(actual); data.products=data.products.filter(p=>p.subtype!=='fish'); const app=await setup(data);app.type('live');app.subtype('fish');assert.deepEqual(app.names(),[]);assert.match(app.nodes.grid.innerHTML,/현재 연결된 상품정보에 해당 생물이 없습니다/);assert.match(app.nodes.grid.innerHTML,/모든 판매처의 품절·미판매를 뜻하지 않습니다/);
 const actualApp=await setup();actualApp.type('live');actualApp.subtype('fish');assert.equal(actualApp.names().length,Math.min(24,fish.length));assert.equal(actualApp.images.length,fish.slice(0,24).filter(p=>p.photo.url).length); for (const img of actualApp.images) {assert.ok(img.src.startsWith('https://')); img.listeners.error(); assert.equal(img.hidden,true); assert.equal(img.fallback.hidden,false);}assert.match(actualApp.nodes.grid.innerHTML,/판매처에서 보기/);assert.ok(!actualApp.nodes.grid.innerHTML.includes('카페24 공식 API'));
 actualApp.subtype('aquatic_plant');assert.equal(actualApp.images.length,plants.slice(0,24).filter(p=>p.photo.url).length);assert.doesNotMatch(actualApp.nodes.grid.innerHTML,/class="provenance"/);
});

test('direct livestock original photos have descriptive escaped alt text and retain seller fallback',async()=>{
 const app=await setup();app.type('live');for(const subtype of ['fish','shrimp','snail']){app.subtype(subtype);const rows=actual.products.filter(p=>p.subtype===subtype&&AquaCatalog.comparisonStatus(p).comparable).sort((a,b)=>a.price.amount-b.price.amount).slice(0,24);assert.equal(app.images.length,rows.filter(p=>p.photo.url).length);for(const p of rows){if(p.photo.url){assert.ok(app.nodes.grid.innerHTML.includes('alt="'+escaped(p.name)+' 상품 사진"'));assert.ok(app.nodes.grid.innerHTML.includes(escaped(p.photo.url)));}assert.ok(app.nodes.grid.innerHTML.includes(escaped(p.sourceUrl)));}assert.ok(!app.nodes.grid.innerHTML.includes('<svg'));}
});

test('all period defaults without a registration bound and tool preserves category/query/sort',async()=>{
 const app=await setup();assert.equal(app.nodes.period.value,'all');assert.equal(app.nodes.includeUnknown.disabled,true);assert.match(app.nodes.hint.textContent,/총 판매금액 기준/);
 assert.equal(app.tool.execute({type:'live',subtype:'fish',sort:'low',days:'all',query:'',includeUnknownRegistration:false}).count,fish.length);assert.match(app.nodes.resultTitle.textContent,/물고기/);
 app.nodes.period.value='7';app.nodes.period.listeners.change();assert.equal(app.nodes.includeUnknown.disabled,false);app.nodes.period.value='all';app.nodes.period.listeners.change();assert.equal(app.names().length,Math.min(24,fish.length));
 app.sort('sales');assert.deepEqual(app.names(),[]);app.sort('new');assert.deepEqual(app.names(),[]);
});

test('fish families combine with existing filters and remain separate from gear', async()=>{
 const app=await setup();app.type('live');app.subtype('fish');assert.equal(app.nodes.fishFilters.hidden,false);
 for(const group of ['guppy','platy','molly','other']){app.fishGroup(group);const expected=AquaCatalog.selectProducts(actual,{type:'live',subtype:'fish',fishGroup:group,sort:'low',days:'all',query:''}).rows;assert.deepEqual(app.names(),expected.slice(0,24).map(p=>p.name));}
 app.fishGroup('all');app.nodes.query.value='플레티';app.nodes.query.listeners.input({target:app.nodes.query}); app.nodes.search.listeners.submit({preventDefault(){}});assert.ok(app.names().every(name=>/플래티|플레티/.test(name)));
 app.type('gear');assert.equal(app.nodes.fishFilters.hidden,false);assert.match(app.nodes.groupTree.innerHTML,/data-gear-group/);app.subtype('shrimp');assert.equal(app.nodes.fishFilters.hidden,false);
 assert.throws(()=>app.tool.execute({type:'live',sort:'low',days:'all',fishGroup:'invented'}));
});

test('draft input does not render, update URL, fetch, or apply through another filter',async()=>{
 const app=await setup();
 const beforeNames=app.names(),beforeURL=app.search(),beforeRender=app.renderCount();
 app.nodes.query.value='HJ-952';
 app.nodes.query.listeners.input({target:app.nodes.query});
 assert.deepEqual(app.names(),beforeNames);
 assert.equal(app.search(),beforeURL);
 assert.equal(app.renderCount(),beforeRender);
 assert.equal(app.fetchCount(),1);
 app.sort('high');
 assert.equal(app.nodes.query.value,'HJ-952');
 assert.equal(new URLSearchParams(app.search()).get('query'),null);
 const expected=AquaCatalog.selectProducts(actual,AquaCatalog.filtersFromSearch(app.search()));
 assert.deepEqual(app.names(),expected.rows.slice(0,24).map(p=>p.name));
 app.nodes.search.listeners.submit({preventDefault(){}});
 assert.equal(new URLSearchParams(app.search()).get('query'),'HJ-952');
 assert(app.names().length>0);
 assert(app.names().every(name=>name.includes('HJ-952')));
 assert.equal(app.fetchCount(),1);
 const submittedRender=app.renderCount();
 app.nodes.search.listeners.submit({preventDefault(){}});
 assert.equal(app.renderCount(),submittedRender);
});

test('IME Enter never applies draft; the next normal Enter submits once',async()=>{
 const app=await setup();
 const before=app.renderCount();
 app.nodes.query.listeners.compositionstart();
 app.nodes.query.value='구피';
 app.nodes.query.listeners.input({target:app.nodes.query});
 let prevented=false;
 app.nodes.query.listeners.keydown({
  key:'Enter',isComposing:true,keyCode:229,
  preventDefault(){prevented=true;}
 });
 assert(prevented);
 app.nodes.query.listeners.compositionend();
 app.nodes.search.listeners.submit({preventDefault(){}});
 assert.equal(app.renderCount(),before);
 app.nodes.query.listeners.keyup({key:'Enter'});
 app.nodes.query.listeners.keydown({
  key:'Enter',isComposing:false,keyCode:13,preventDefault(){}
 });
 app.nodes.search.listeners.submit({preventDefault(){}});
 assert.equal(app.renderCount(),before+1);
 app.nodes.search.listeners.submit({preventDefault(){}});
 assert.equal(app.renderCount(),before+1);
});

test('lost IME keyup does not block a later search button submission',async()=>{
 const app=await setup();
 const before=app.renderCount();
 app.nodes.query.listeners.compositionstart();
 app.nodes.query.value='HJ-952';
 app.nodes.query.listeners.keydown({
  key:'Enter',isComposing:true,keyCode:229,preventDefault(){}
 });
 app.nodes.query.listeners.compositionend();
 // Clicking the button takes focus away even when keyup was lost.
 app.nodes.query.listeners.blur();
 app.nodes.search.listeners.submit({preventDefault(){}});
 assert.equal(app.renderCount(),before+1);
 assert.equal(new URLSearchParams(app.search()).get('query'),'HJ-952');
});

test('unchanged cards still update sort, period, URL and pagination state',async()=>{
 const data=structuredClone(actual);
 data.products=[data.products.find(p=>p.type==='gear'&&p.price!==null)];
 data.products[0].registeredAt=null;
 const app=await setup(data);
 const html=app.nodes.grid.innerHTML;
 app.sort('high');
 assert.equal(app.nodes.grid.innerHTML,html);
 assert.equal(app.nodes.sort.value,'high');
 assert.equal(new URLSearchParams(app.search()).get('sort'),'high');
 app.nodes.period.value='7';app.nodes.period.listeners.change();
 assert.equal(app.nodes.grid.innerHTML,html);
 assert.equal(app.nodes.includeUnknown.disabled,false);
 assert.equal(new URLSearchParams(app.search()).get('days'),'7');
 assert.equal(app.nodes.moreResults.hidden,true);
 assert.match(app.nodes.paginationStatus.textContent,/1개 중 1개/);
});

test('clearing a draft changes results only when submitted',async()=>{
 const app=await setup(actual,false,'?type=gear&query=HJ-952');
 const before=app.names();
 app.nodes.query.value='';app.nodes.query.listeners.input({target:app.nodes.query});
 assert.deepEqual(app.names(),before);
 assert.equal(new URLSearchParams(app.search()).get('query'),'HJ-952');
 app.nodes.search.listeners.submit({preventDefault(){}});
 assert.equal(new URLSearchParams(app.search()).get('query'),null);
 assert.deepEqual(app.names(),gear.slice(0,24).map(p=>p.name));
});


test('gear hierarchy counts and breadcrumbs filter by parent and leaf; parent changes reset leaf',async()=>{
 const app=await setup(actual,false,'?type=gear');
 const filters=AquaCatalog.filtersFromSearch('?type=gear'),view=AquaCatalog.createCatalogQuery(actual).view(filters);
 assert.equal(app.nodes.fishFilters.hidden,false);
 assert.equal(app.nodes.groupTree.attributes['aria-label'],'용품 세부 종류 탐색');
 assert.match(app.nodes.groupTree.innerHTML,new RegExp('용품 전체</span><span class="group-count">'+gear.length+'개'));
 for(const group of AquaCatalog.gearNavigation){
  assert.equal(app.nodes.groupTree.innerHTML.includes('data-gear-browse="'+group.key+'"'),view.gearCounts.categories[group.key]>0);
 }
 const before=app.names(),url=app.search();app.openGear('filtration');
 assert.deepEqual(app.names(),before);assert.equal(app.search(),url);
 assert.match(app.nodes.groupTree.innerHTML,/data-gear-browse="filtration" aria-expanded="true"/);
 app.chooseGear('filter_internal','filtration');
 const expected=AquaCatalog.selectProducts(actual,{...filters,gearCategory:'filtration',gearGroup:'filter_internal'}).rows;
 assert.deepEqual(app.names(),expected.slice(0,24).map(p=>p.name));
 for(let loaded=24;loaded<expected.length;loaded+=24){
  assert.equal(app.nodes.moreResults.hidden,false,'remaining matching gear must be available on the next page');
  app.nodes.moreResults.listeners.click();
  assert.deepEqual(app.names(),expected.slice(0,loaded+24).map(p=>p.name));
 }
 assert.deepEqual(app.names(),expected.map(p=>p.name));
 assert.equal(app.nodes.moreResults.hidden,true);
 assert.match(app.nodes.groupPath.textContent,/용품 › 여과기·여과재 › 측면·내부 여과기/);
 assert.match(app.nodes.resultTitle.textContent,/측면·내부 여과기/);
 app.chooseGear('all','lighting');assert.ok(app.names().length);assert.ok(!app.search().includes('gearGroup='));
 assert.equal(AquaCatalog.filtersFromSearch(app.search()).gearCategory,'lighting');
 const lighting=AquaCatalog.selectProducts(actual,{...filters,gearCategory:'lighting',gearGroup:'all'}).rows;
 assert.deepEqual(app.names(),lighting.slice(0,24).map(p=>p.name));
 assert.ok(lighting.every(p=>AquaCatalog.gearParent(AquaCatalog.gearGroup(p))?.key==='lighting'));
 app.chooseGear('all','all');assert.deepEqual(app.names(),gear.slice(0,24).map(p=>p.name));
});

test('gear browsing survives reload; submitting its draft searches all product types',async()=>{
 const app=await setup(actual,false,'?type=gear');
 app.nodes.query.value='HJ-952';app.nodes.query.listeners.input({target:app.nodes.query});
 app.chooseGear('filter_internal','filtration');assert.ok(app.names().length>1);assert.ok(!app.search().includes('query='));
 const browsed=await setup(actual,false,app.search());assert.deepEqual(browsed.names(),app.names());assert.match(browsed.nodes.groupPath.textContent,/측면·내부/);
 app.nodes.search.listeners.submit({preventDefault(){}});
 const matches=AquaCatalog.selectProducts(actual,AquaCatalog.filtersFromSearch(app.search())).rows;
 assert.ok(matches.length>0);assert.ok(matches.every(p=>p.name.includes('HJ-952')));assert.deepEqual(app.names(),matches.slice(0,24).map(p=>p.name));
 const reloaded=await setup(actual,false,app.search());assert.deepEqual(reloaded.names(),app.names());
 assert.equal(reloaded.nodes.query.value,'HJ-952');assert.equal(AquaCatalog.filtersFromSearch(app.search()).type,'all');
 app.type('live');app.subtype('shrimp');app.type('gear');assert.equal(AquaCatalog.filtersFromSearch(app.search()).query,'HJ-952');
 app.tool.execute({type:'gear',sort:'low',days:'all',gearCategory:'lighting',query:''});
 assert.equal(AquaCatalog.filtersFromSearch(app.search()).gearGroup,'all');assert.match(app.nodes.resultTitle.textContent,/조명/);
 assert.throws(()=>app.tool.execute({type:'gear',sort:'low',days:'all',gearCategory:'lighting',gearGroup:'heater'}));
});

test('unknown gear stays visible and selected zero-result categories remain navigable',async()=>{
 const app=await setup(actual,false,'?type=gear&gearCategory=other');
 const unknown=gear.filter(p=>AquaCatalog.gearGroup(p)==='other');assert.deepEqual(app.names(),unknown.slice(0,24).map(p=>p.name));
 assert.match(app.nodes.groupTree.innerHTML,/data-gear-group="other"[^>]*aria-pressed="true"/);
 const withoutHeaters={...actual,products:actual.products.filter(p=>AquaCatalog.gearGroup(p)!=='heater')};
 const empty=await setup(withoutHeaters,false,'?type=gear&gearCategory=temperature&gearGroup=heater');
 assert.deepEqual(empty.names(),[]);assert.match(empty.nodes.groupTree.innerHTML,/data-gear-group="heater"[^>]*aria-pressed="true"/);
 empty.chooseGear('all','all');assert.deepEqual(empty.names(),AquaCatalog.selectProducts(withoutHeaters,AquaCatalog.filtersFromSearch(empty.search())).rows.slice(0,24).map(p=>p.name));
});

test('livestock options remain seven independent searchable cards with exact prices and links',async()=>{
 const rows=actual.products.filter(p=>p.sellerId==='wpet.co.kr'&&p.name==='골든 스트라이프 비파');assert.equal(rows.length,7);
 const app=await setup({...actual,products:rows},false,'?query=골든+스트라이프+비파',true);
 assert.equal(app.names().length,7);assert.doesNotMatch(app.nodes.grid.innerHTML,/같은 상품의 다른 옵션/);
 for(const p of rows){assert.ok(app.nodes.grid.innerHTML.includes(escaped(p.spec.replace(/^판매단위\/옵션:\s*/,''))));assert.ok(app.nodes.grid.innerHTML.includes(p.price.amount.toLocaleString('ko-KR')+' 원'));assert.ok(app.nodes.grid.innerHTML.includes(escaped(p.sourceUrl)));}
 assert.equal((app.nodes.grid.innerHTML.match(/data-offer-id=/g)||[]).length,7);
 app.nodes.groupOptions.checked=false;app.nodes.groupOptions.listeners.change();assert.equal(app.names().length,7);
});
test('draft hint, price errors, recovery and back navigation preserve submitted state',async()=>{
 const app=await setup(actual,false,'?query=테트라+네온',true);
 app.nodes.query.value='아직 미제출';app.nodes.query.listeners.input({target:app.nodes.query});assert.equal(app.nodes.draftStatus.hidden,false);
 app.nodes.minPrice.value='900';app.nodes.maxPrice.value='100';app.nodes.shoppingFilters.listeners.submit({preventDefault(){}});assert.match(app.nodes.filterError.textContent,/가격 범위/);assert.equal(new URLSearchParams(app.search()).get('minPrice'),null);
 app.nodes.query.value='존재하지않는검색어123';app.nodes.search.listeners.submit({preventDefault(){}});assert.equal(app.nodes.emptyActions.hidden,false);app.nodes.clearQuery.click();assert.ok(app.names().length);assert.equal(app.nodes.query.value,'');
 app.pop('?query=판다+코리&observedDays=7');assert.equal(app.nodes.query.value,'판다 코리');assert.equal(app.nodes.observedDays.value,'7');assert.equal(app.nodes.draftStatus.hidden,true);assert.equal(new URLSearchParams(app.search()).get('query'),'판다 코리');
});

test('fish and shrimp immediately expose only their own categories and preserve search/sort',async()=>{
 const app=await setup(actual,false,'?type=live&sort=high',true);
 app.subtype('fish');assert.match(app.nodes.groupTree.innerHTML,/data-live-group="guppy"/);assert.doesNotMatch(app.nodes.groupTree.innerHTML,/data-browse-group=|data-live-group="shrimp_/);
 app.choose('guppy');assert.equal(AquaCatalog.filtersFromSearch(app.search()).fishGroup,'guppy');
 app.subtype('shrimp');let f=AquaCatalog.filtersFromSearch(app.search());assert.equal(f.fishGroup,'all');assert.equal(f.browseGroup,'all');assert.equal(f.sort,'high');
 assert.match(app.nodes.groupTree.innerHTML,/data-live-group="shrimp_red"/);assert.doesNotMatch(app.nodes.groupTree.innerHTML,/data-live-group="guppy"|data-browse-group=/);
 app.choose('shrimp_red');assert.ok(app.names().length);app.choose('all');assert.equal(AquaCatalog.filtersFromSearch(app.search()).liveGroup,'all');
 app.nodes.query.value='새우';app.nodes.search.listeners.submit({preventDefault(){}});app.subtype('fish');assert.equal(AquaCatalog.filtersFromSearch(app.search()).query,'새우');assert.equal(app.nodes.sort.value,'high');
});
test('direct categories restore selected zero-result leaves and legacy browse-group conditions',async()=>{
 const app=await setup(actual,false,'?type=live&subtype=fish&browseGroup=bottom',true);
 assert.match(app.nodes.groupTree.innerHTML,/data-browse-filter="bottom" aria-pressed="true"/);
 app.choose('guppy');assert.equal(AquaCatalog.filtersFromSearch(app.search()).browseGroup,'all');
 app.pop('?subtype=shrimp&liveGroup=shrimp_bee&query=존재하지않는상품');
 assert.match(app.nodes.groupTree.innerHTML,/data-live-group="shrimp_bee"[^>]*aria-pressed="true"/);
 app.pop('?subtype=fish&fishGroup=tetra&sort=high');assert.match(app.nodes.groupTree.innerHTML,/data-live-group="tetra"[^>]*aria-pressed="true"/);assert.equal(app.nodes.sort.value,'high');
});

test('snail and plant categories are selectable directly without a nested taxonomy',async()=>{
 const app=await setup(actual,false,'?type=live',true);
 app.subtype('snail');
 const snail=app.nodes.groupTree.innerHTML;
 assert.match(snail,/data-live-group="snail_apple"/);
 assert.match(snail,/data-live-group="snail_pond"/);
 assert.doesNotMatch(snail,/data-browse-group=|more-live-categories/);
 app.choose('snail_pond');
 assert.equal(AquaCatalog.filtersFromSearch(app.search()).liveGroup,'snail_pond');
 assert(app.names().length>0);
 app.subtype('aquatic_plant');
 assert.match(app.nodes.groupTree.innerHTML,/data-live-group="plant_moss"/);
 assert.doesNotMatch(app.nodes.groupTree.innerHTML,/data-live-group="snail_/);
});

test('long live category menus tuck secondary options away and pin the selected group',async()=>{
 const app=await setup(actual,false,'?type=live&subtype=fish',true);
 const tree=app.nodes.groupTree.innerHTML;
 const marker='<details class="more-live-categories">';
 assert(tree.includes(marker));
 assert.match(tree.split(marker)[0],/data-live-group="guppy"/);
 const extra=tree.split(marker)[1].match(/data-live-group="(\w+)"/)[1];
 app.choose(extra);
 assert.match(app.nodes.groupTree.innerHTML.split(marker)[0],new RegExp('data-live-group="'+extra+'"[^>]*aria-pressed="true"'));
 assert.equal(AquaCatalog.filtersFromSearch(app.search()).fishGroup,extra);
});

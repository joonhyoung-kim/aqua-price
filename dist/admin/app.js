'use strict';
const $=s=>document.querySelector(s),escapeText=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const labels={success:'접근 확인 · 부분 수집',partial_failure:'부분 수집·오류',failed:'수집 실패',access_stopped:'접근 거부로 중지',quarantined:'접근 거부 검토 필요',backoff:'재시도 대기',disabled:'수집 비활성',robots_unverified:'robots 확인 실패',no_confirmed_products:'확인 상품 없음',not_run:'수집 실행 미검증'};
Object.assign(labels,{draining_pending:'저장된 후보 상세 확인 중',budget_limited:'한도 도달 · 다음 실행 재개',partial_discovery:'부분 발견 · 확인 필요',adapter_not_implemented:'목록 파서 미지원',representative_categories_configured:'대표 카테고리 설정',request_budget_reached:'요청 한도 도달',backlog_limited:'후보 검증 대기',needs_review:'상품별 검토 필요'});
function scheduleText(automation={}){
 const entries=Object.entries({live:'생물',gear:'용품',reconcile:'목록 대조'}).map(([key,label])=>{
  const cron=automation.scheduleUTC?.[key];if(typeof cron!=='string'||!cron.trim())return null;
  const every=cron.match(/^(\d{1,2}) \*\/(\d{1,2}) \* \* \*$/),daily=cron.match(/^(\d{1,2}) (\d{1,2}) \* \* \*$/);
  return label+' '+(every?Number(every[2])+'시간마다':daily?'매일 '+daily[2].padStart(2,'0')+':'+daily[1].padStart(2,'0'):'cron '+cron);
 });
 return entries.filter(Boolean).length?entries.filter(Boolean).join(' / ')+' (UTC · 설정 기준)':'예약 주기 미확인';
}
let data;
function automationSummary(status){
 const modes=status.controls?.schedule?.modes||{},names=Number.isFinite(Date.parse(modes.all?.lastAutomatedAttemptAt))?
    {all:'생물·용품 통합'}:{live:'생물',gear:'용품',reconcile:'목록 대조'};
 const records=Object.entries(names).flatMap(([mode,label])=>{
  const lane=modes[mode],at=lane?.lastAutomatedAttemptAt;
  if(typeof at!=='string'||!Number.isFinite(Date.parse(at)))return [];
  const same=lane.lastAttemptAutomatic===true&&lane.lastAttemptAt===at&&/^\d+$/.test(String(lane.lastAttemptRunId||''));
  return [{label,at,outcome:lane.lastAutomatedOutcome,runId:same?String(lane.lastAttemptRunId):null}];
 });
 if(records.length){
  const failed=records.some(r=>['failure','partial_failure','failed','access_stopped','robots_unverified'].includes(r.outcome));
  const incomplete=records.some(r=>r.outcome!=='success');
  const outcome=failed?'일부 수집 실패':incomplete?'부분 수집 · 완료 미확인':'최근 기록 성공 · 전체 상품 완료 아님';
  const execution=status.execution,reflected=execution?.environment==='github_actions'&&execution.trigger==='schedule'&&/^\d+$/.test(String(execution.runId||''))&&records.some(r=>r.runId===String(execution.runId))&&execution.publicationChanged===true;
  const detail=records.map(r=>r.label+' '+new Date(r.at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false})+' (한국시간)'+(r.runId?' · 실행 '+r.runId:'')).join(' / ');
  return '자동 실행 확인 · '+outcome+(reflected?' · 부분 결과 반영':' · 결과 반영 여부 미확인')+'. '+detail+' · 전체 판매처·전체 상품 실시간 수집은 아닙니다.';
 }
 const a=status.automation||{};
 if(a.scheduledRunVerified===true||a.verifiedRun===true)return '이전 자동 실행 확인 기록이 있습니다. 현재 모드별 예약 실행과 결과 반영은 미확인입니다.';
 if(a.dataPipelineVerified===true)return '이전 수동 GitHub Actions 결과 반영 기록이 있습니다. 현재 예약 자동 실행은 확인되지 않았습니다.';
 return a.configured?'예약 설정 등록 · 자동 실행 미확인':'자동 갱신 실행 미확인';
}
function sourceAutomaticText(source){
 if(source.execution?.automaticAttemptConfirmed===true)return '자동 요청 확인 · '+(source.collectorStatus==='success'?'부분 수집 성공':['partial_failure','failed','access_stopped','robots_unverified'].includes(source.collectorStatus)?'일부 수집 실패':'한도·완료 상태 확인 필요');
 return source.autoRefreshVerified?'자동 수집 성공 확인':'최근 자동 요청 미확인';
}
const savedEnabled=s=>s.control?.requestedEnabled??s.enabled;
function refreshDeferralDetails(s){const d=s.refreshDeferrals;if(!d?.unresolved)return '';return `<small>상품 상세 재검증 대기 ${escapeText(d.unresolved)}건 · 유예 ${escapeText(d.deferred)}건 · 재검증 가능 ${escapeText(d.due)}건<br>기존 상품 정보 유지${d.lastReason?' · '+escapeText(d.lastReason):''}${d.nextRetryAt?'<br>다음 유예 해제 '+escapeText(d.nextRetryAt):''}</small>`;}
function treeCell(t){if(!t)return '';return `<strong>메뉴 트리: 발견 ${t.discoveredCategoryCount} · 허용 ${t.allowedCategoryCount} · 범위 제외 ${t.excludedCategoryCount} · 검토 ${t.reviewCategoryCount}</strong><small>페이지 방문 ${t.pagesVisited} · 미완료 카테고리 ${t.pendingCategoryCount}<br>상품 검증 ${t.verifiedProductCount} · 상세 대기 ${t.pendingProductCount} · 분류 검토 ${t.reviewProductCount}<br>마지막 페이지 확인 ${t.terminalCategoryCount}/${t.allowedCategoryCount} · 전체 메뉴 범위 ${escapeText(t.menuCoverage)}<br>순회 상태 ${escapeText(t.terminalCoverage)} · 전체 판매처 완료 아님</small>`;}
function completedCategoryCell(g){return g ? `<strong>구피 목록 ${g.observedUniqueLinks}/${g.displayedCount} · 상세 ${g.verifiedProducts}/${g.observedUniqueLinks}</strong><small>구피 상위 카테고리 상세 검증: ${g.detailCoverageComplete ? '완료' : '부분'} · 판매처 전체 탐색: 미완료</small>` : '';}
function discoveryDetails(s){const d=s.discovery||{};return `<details class="discovery-details"><summary>발견 현황</summary>${completedCategoryCell(d.guppyCoverage)}${treeCell(d.categoryTree)}<small>등록 시작 링크 ${d.mappedSeedCount||d.representativeSeedCount||0}개<br>발견 상태: ${escapeText(labels[d.status]||d.status||'미실행')}<br>최근 방문 ${d.pagesVisited||0}/${d.pageBudget||0}페이지 · 후보 ${d.newCandidates||0}개 · 상세 검증 ${d.verifiedItems||0}개<br>검증 대기 ${d.pendingCandidates||0}개 · 최근 분류 검토 ${d.reviewRequired||0}개<br>이어 읽기: ${d.cursorResume?'사용':'미지원'} · 전체 판매처 완전 수집 아님 · 삭제 보류<br>다음 카테고리: ${d.nextCategoryIndex??'미실행'}<br>${Object.entries(d.reviewReasons||{}).map(([reason,count])=>escapeText(reason)+' '+count+'건').join('<br>')}</small></details>`;}
function discoveryNames(d){
 if(d.productNames&&Array.isArray(d.productNames.names))return d.productNames;
 // Older deployed status files only expose review candidate names.
 const entries=new Map();for(const r of d.reviewQueue||[]){const title=typeof r.title==='string'?r.title.trim():typeof r.candidate?.title==='string'?r.candidate.title.trim():'';const key=r.key||r.url||r.candidate?.url||title;if(key&&(!entries.has(key)||!entries.get(key)&&title))entries.set(key,title);}
 return {names:[...new Set([...entries.values()].filter(Boolean))],unnamedCount:[...entries.values()].filter(t=>!t).length};
}
function inventoryCell(s){
 const i=s.inventory;if(!i)return '';
 const kind={sitemap:'사이트맵',home:'매장 첫 화면',search:'수족관 관련 검색',categories:'분류 목록'}[i.kind]||'공개 목록';
 const x=i.latest;
 let status='';
 if(x){
   const part=x.parts?' · '+Number(x.part)+'/'+Number(x.parts)+'번 파일':'';
   const when=escapeText((x.checkedAt||'').slice(0,16).replace('T',' '));
   const scan=x.status==='unavailable'||x.status==='robots_unverified'?'목록 확인 실패':x.status==='no_product_links'?'목록 링크 미확인':
     x.status==='access_stopped'?'접근 거부로 중지':x.status==='budget_limited'?'시간·요청 한도 도달':
     '상품 링크 '+Number(x.linkCount||0).toLocaleString('ko-KR')+'개'+part+'<br>상세 요청 '+Number(x.attempted||0)+'개 · 신규 검증 '+Number(x.verified||0)+'개';
   status='<small>'+scan+'<br>'+when+' UTC</small>';
 }
 return '<strong>'+kind+'</strong>'+status;
}
function discoveryCell(s){const {names,unnamedCount}=discoveryNames(s.discovery||{}),list=values=>'<ul class="product-names">'+values.map(name=>'<li>'+escapeText(name)+'</li>').join('')+'</ul>';return `<td class="discovery-products">${inventoryCell(s)}${names.length?list(names.slice(0,5)):'<small>아직 확인된 후보 상품명 없음</small>'}${names.length>5?'<details><summary>상품명 '+(names.length-5)+'개 더 보기</summary>'+list(names.slice(5))+'</details>':''}${unnamedCount?'<small>상품명 확인 대기 '+Number(unnamedCount)+'개</small>':''}</td>`;}
function render(){if(!data)return;const q=$('#query').value.trim().toLowerCase(),filter=$('#statusFilter').value;
 const rows=data.sources.filter(s=>(s.name+' '+s.domain).toLowerCase().includes(q)&&(filter==='all'||filter==='enabled'&&savedEnabled(s)||filter==='disabled'&&!savedEnabled(s)||filter==='success'&&s.collectorStatus==='success'||filter==='blocked'&&(['access_stopped','quarantined'].includes(s.collectorStatus)||s.technicalReadiness==='blocked')));
 $('#rows').innerHTML=rows.map(s=>`<tr><td><a href="${escapeText(s.officialUrl)}" target="_blank" rel="noopener noreferrer">${escapeText(s.name)}</a><small>${escapeText(s.domain)}</small></td><td class="status">${escapeText(labels[s.collectorStatus]||s.collectorStatus)}<small>기술 샘플: ${escapeText(s.technicalReadiness)}<br>전체 탐색 완료: ${s.fullCatalogCoverage?'확인':'미검증'}</small>${discoveryDetails(s)}${qualityDetails(s)}</td><td>화면 ${s.publicProductCount??s.snapshotProductCount}개<small>수집 확인 ${s.collectorProductCount}개 · 원본 ${s.snapshotProductCount}개 · 품절 제외 ${s.confirmedOutOfStockCount??0}개</small></td><td>${escapeText(s.collectorLastSuccess||'성공 실행 미검증')}<small>마지막 시도: ${escapeText(s.collectorLastAttempt||'미실행')}</small></td><td class="error">${escapeText(s.collectorLastError||'최근 수집 오류 없음')}${refreshDeferralDetails(s)}<small>${(s.blockers||[]).map(escapeText).join('<br>')}</small></td><td>${typeof AquaAdminControls!=='undefined'&&!document.getElementById('controlSellers')?AquaAdminControls.toggleMarkup(s):''}배포 설정: ${(s.control?.requestedEnabled??s.enabled)?'켜짐':'꺼짐'}<br>자동 갱신: ${escapeText(sourceAutomaticText(s))}<small>${escapeText(s.schedule||(s.enabled?scheduleText(data.automation):'예약 대상 아님'))}</small></td>${discoveryCell(s)}</tr>`).join('');
}
fetch('status.json',{cache:'no-store'}).then(r=>{if(!r.ok)throw Error();return r.json();}).then(value=>{
 if(value.schemaVersion!==1||!Array.isArray(value.sources))throw Error();data=value;
 const shops=data.sources.filter(s=>s.publicProductCount>0);
 $('#summary').innerHTML=[`상품 노출 ${shops.length}곳`,`신규 탐색 설정 ${shops.filter(s=>s.discovery?.newProductDiscovery&&savedEnabled(s)).length}곳`,`최근 수집 시도 ${shops.filter(s=>s.inventory?.attempted).length}곳`,`전체 탐색 확인 ${shops.filter(s=>s.fullCatalogCoverage).length}곳`].map(escapeText).map(t=>'<span>'+t+'</span>').join('');
 $('#automation').textContent=automationSummary(data);
 $('#scope').textContent='위 수치는 현재 상품이 노출된 판매처 기준입니다. 분류 지도 '+(data.discoveryScope?.mappedSources||0)+'곳의 시작 링크 '+(data.discoveryScope?.observedSeeds||0)+'개와 공개 목록을 이어서 확인합니다. 신규 검증 수에는 처음 확인한 판매 옵션도 포함됩니다. 품절과 검토 대기 항목은 노출 수에서 제외합니다.';
 $('#updated').textContent='상태 생성 '+data.generatedAt+' · 중지 및 미노출 매장 포함 총 '+data.sources.length+'곳';
 if(typeof AquaAdminControls!=='undefined')AquaAdminControls.init(data,{render});
 render();
}).catch(()=>{$('#automation').textContent='판매처 상태를 불러오지 못했습니다. 연동 완료로 표시하지 않습니다.';if(typeof AquaAdminControls!=='undefined')AquaAdminControls.init({sources:[],controls:null,controlsError:'상태를 불러오지 못해 수집 설정을 확인할 수 없습니다. 새로고침 후 다시 시도하세요.'});});
$('#query').addEventListener('input',render);$('#statusFilter').addEventListener('change',render);

function qualityDetails(s){const q=s.quality;if(!q)return '';return '<small>7일 초과 '+q.staleOver7Days+'개 ('+(q.staleRatio===null?'미확인':Math.round(q.staleRatio*100)+'%')+') · 재고 확인 시각 미확인 '+q.stockTimeUnknown+'개<br>가격/재고 불일치율 미측정 · 중복 링크 '+q.duplicateLinks+'개 · 0원 '+q.zeroPrice+'개</small>';}

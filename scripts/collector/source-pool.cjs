'use strict';
// A bounded number of independent retailer clocks. A host can have only one
// worker and the existing request() limiter still owns all per-shop delays.
async function runPool(sources,width,visit,shouldStop=()=>false){
  if(!Number.isInteger(width)||width<1||width>12)throw Error('Invalid retailer parallelism');
  const domains=new Set();
  for(const s of sources){
    const domain=new URL(s.officialURL||'https://'+s.sourceDomain).hostname.replace(/^www\./,'');
    if(domains.has(domain))throw Error('Duplicate retailer domain: '+domain);
    domains.add(domain);
  }
  let cursor=0,failure;
  async function worker(){
    while(!failure&&cursor<sources.length&&!shouldStop()){
      const source=sources[cursor++];
      try{await visit(source);}catch(error){failure=error;}
    }
  }
  await Promise.all(Array.from({length:Math.min(width,sources.length)},worker));
  if(failure)throw failure;
}
module.exports={runPool};

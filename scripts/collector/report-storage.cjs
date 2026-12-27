'use strict';
// Keep summaries, cursors and coverage readable. Store the large replay ledger
// per shop so an unrelated seller's history stays stable between git revisions.
const fs=require('node:fs');
const {gzipSync,gunzipSync}=require('node:zlib');
const MAX=64*1024*1024;
function packReport(report){
  return {...report,sources:report.sources.map(source=>{
    const progress=source.discoveryProgress;
    if(!progress?.discoveryLedger)return source;
    const raw=Buffer.from(JSON.stringify(progress.discoveryLedger));
    if(raw.length<131072)return source;
    if(raw.length>MAX)throw Error('Discovery ledger too large: '+source.id);
    const {discoveryLedger,...rest}=progress;
    return {...source,discoveryProgress:{...rest,discoveryLedgerGzip:gzipSync(raw,{level:3}).toString('base64')}};
  })};
}
function unpackReport(report){
  for(const source of report.sources||[]){
    const p=source.discoveryProgress;
    if(!p||!Object.hasOwn(p,'discoveryLedgerGzip'))continue;
    if(p.discoveryLedger!=null)throw Error('Ambiguous discovery ledger: '+source.id);
    p.discoveryLedger=JSON.parse(gunzipSync(Buffer.from(p.discoveryLedgerGzip,'base64'),{maxOutputLength:MAX}).toString('utf8'));
    delete p.discoveryLedgerGzip;
  }
  return report;
}
const readReport=(file='dist/collector-status.json')=>unpackReport(JSON.parse(fs.readFileSync(file,'utf8')));
module.exports={packReport,unpackReport,readReport};
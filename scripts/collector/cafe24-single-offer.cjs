'use strict';
const { parseProductPage, visibleText } = require('./product-jsonld.cjs');
// A small, explicitly reviewed known-URL source. Do not infer option prices or
// trust stock metadata when the merchant's primary detail contradicts it.
function parseSingleOffer(html, context) {
  return parseReviewedPage(html,context,false);
}
function parseReviewedOptions(html,context) {
  return parseReviewedPage(html,context,true);
}
// A label and its displayed price adjustment must resolve to one offer.
// Sold-out choices and optional packing services are never separate fish.
function choices(select) {
  const rows=[];
  for(const [,attrs,body] of select[2].matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/gi)) {
    const code=attrs.match(/\bvalue=["']([^"']+)["']/)?.[1];
    if(code==='*'||code==='**')continue;
    if(!code||/\bdisabled\b/i.test(attrs)||/품절|판매중지/.test(body))return [];
    const text=visibleText(body),delta=text.match(/\s*\(([+-])([\d,]+)원\)$/);
    const label=delta?text.slice(0,delta.index).trim():text;
    if(!label||/원|선택해/.test(label))return [];
    rows.push({code,label,extra:delta?Number(delta[1]+delta[2].replaceAll(',','')):0});
  }
  return rows;
}
function verifyChoices(selects,items,headings,base,domain){
  const [main,pack]=selects;
  if(!main||!/\brequired=["']true["']/i.test(main[1])||!Number.isSafeInteger(base)||base<=0)return false;
  const opts=choices(main);
  if(!opts.length||opts.length!==items.length)return false;
  if(domain==='damaqua.com'){
    const item=items[0],choice=opts[0];
    if(selects.length>2||!/\boption_title=["'](?:사이즈|기획)["']/.test(main[1])||opts.length!==1||item.variant_id||
       choice.extra!==0||item.price_amount!==base||!headings.includes(item.title)||
       (pack&&(!/\boption_title=["']보온포장["']/.test(pack[1])||/\brequired\b/.test(pack[1]))))return false;
    item.variant_title=choice.label+(pack?' · 보온포장 별도 확인':'');
    return true;
  }
  const supported=domain==='kdiscus.com'&&/\boption_title=["']마릿수 선택["']/.test(main[1])||
    domain==='solaqua.kr'&&/\boption_title=["']성별["']/.test(main[1]);
  if(!supported||selects.length!==1)return false;
  const byCode=new Map(opts.map(o=>[o.code,o]));
  for(const item of items){
    const code=new URL(item.product_url).searchParams.get('item_code'),o=byCode.get(code);
    if(!o||!item.variant_id?.endsWith('_'+code)||item.price_amount!==base+o.extra||item.price_amount<=0||
       !headings.some(h=>item.title===h+' '+o.label))return false;
    item.variant_title=o.label;
    if(o.label==='한쌍')item.pairs_per_pack=1;
    byCode.delete(code);
  }
  return byCode.size===0;
}
function parseReviewedPage(html,context,withOptions) {
  const reject = issue => ({ status: 'parse_failed', items: [], issues: [issue] });
  const visible = html.replace(/<script\b[\s\S]*?<\/script\s*>|<style\b[\s\S]*?<\/style\s*>|<!--[\s\S]*?-->/gi, '');
  if (!withOptions && /<select\b[^>]*product_type\s*=\s*["']product_option["']/i.test(visible)) return reject('single_offer_options_require_review');
  const result = parseProductPage(html, context);
  if (result.status !== 'success' || result.issues.length || !result.items.length || (!withOptions && (result.items.length !== 1 || result.items[0].variant_id))) return reject('single_offer_identity_requires_review');
  const item = result.items[0];
  const headings = [...visible.matchAll(/<h([12])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi)].map(m => visibleText(m[2]));
  if (!withOptions && !headings.includes(item.title)) return reject('single_offer_primary_title_mismatch');
  const prices = [...visible.matchAll(/<([a-z]+)\b([^>]*\bid\s*=\s*["']span_product_price_text["'][^>]*)>([\s\S]*?)<\/\1\s*>/gi)];
  if (prices.length !== 1 || /\bhidden\b|display\s*:\s*none/i.test(prices[0][2])) return reject('single_offer_visible_price_missing');
  const price = visibleText(prices[0][3]).match(/^(\d+(?:,\d{3})*)\s*원$/);
  const base=price?Number(price[1].replace(/,/g,'')):0;
  if(withOptions){
    const selects=[...visible.matchAll(/<select\b([^>]*\bproduct_type\s*=\s*["']product_option["'][^>]*)>([\s\S]*?)<\/select>/gi)];
    if(!verifyChoices(selects,result.items,headings,base,context.domain))return reject('unconfirmed_primary_option');
  }else if(!base||base!==item.price_amount)return reject('single_offer_price_mismatch');
  // Require explicit primary-page sales state as well as the JSON-LD Offer.
  const flags = [...html.matchAll(/\bvar\s+is_soldout_icon\s*=\s*['"]([TF])['"]/g)].map(m => m[1]);
  if (flags.length !== 1 || typeof item.available !== 'boolean') return reject('single_offer_stock_unverified');
  const soldout = flags[0] === 'T';
  const icon = /<img\b[^>]*\balt\s*=\s*["']품절["']/i.test(visible);
  if (soldout !== icon || result.items.some(row=>row.available !== !soldout)) return reject('single_offer_stock_mismatch');
  for(const item of result.items){
    item.verification_method = withOptions?'Primary title, visible KRW base price, selectable option and adjustment agree with JSON-LD and page stock':'Single offer: primary heading, visible KRW sale price, absence of options, JSON-LD and page sold-out state agree';
    item.availability_basis = 'Retailer JSON-LD and primary page sold-out state agree; not checkout-confirmed inventory';
  }
  return result;
}
module.exports = { parseSingleOffer, parseReviewedOptions };

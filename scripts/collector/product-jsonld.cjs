'use strict';
const { httpsUrl, sourceUrl } = require('../../dist/data-model.js');
const { isDeepStrictEqual } = require('node:util');
// This provenance cannot be supplied by a JSON-LD property on a standalone Product.
const GROUP_MEMBER = Symbol('parsed ProductGroup member');
function host(url) { return new URL(url).hostname.replace(/^www\./, ''); }
function decode(text) { return String(text).replace(/&(?:amp|quot|apos|lt|gt|nbsp);|&#(\d+);|&#x([a-f\d]+);/gi, (entity, dec, hex) => dec || hex ? String.fromCodePoint(Number.parseInt(dec || hex, dec ? 10 : 16)) : ({'&amp;':'&','&quot;':'"','&apos;':"'",'&lt;':'<','&gt;':'>','&nbsp;':' '})[entity.toLowerCase()]); }
function normalizeIdentityText(text) { return String(text).replace(/[\p{White_Space}\uFEFF]+/gu, ' ').trim(); }
function visibleText(html) { return normalizeIdentityText(decode(html.replace(/<script\b[\s\S]*?<\/script\s*>|<style\b[\s\S]*?<\/style\s*>|<!--[\s\S]*?-->/gi, '').replace(/<[^>]*>/g, ' '))); }
function identityIsVisible(text, value) {
  const name = normalizeIdentityText(value);
  if (!name) return false;
  for (let start = text.indexOf(name); start !== -1; start = text.indexOf(name, start + 1)) {
    const left = text.slice(0, start), right = text.slice(start + name.length);
    if (/^[\p{L}\p{N}]/u.test(name) && /[\p{L}\p{N}]$/u.test(left)) continue;
    if (/[\p{L}\p{N}]$/u.test(name) && /^[\p{L}\p{N}]/u.test(right)) continue;
    return true;
  }
  return false;
}
function walk(value, found) {
  if (Array.isArray(value)) return value.forEach(x => walk(x, found));
  if (!value || typeof value !== 'object') return;
  const types = Array.isArray(value['@type']) ? value['@type'] : [value['@type']];
  if (types.some(x => typeof x === 'string' && /(?:^|[\/#])ProductGroup$/.test(x))) {
    for (const child of Array.isArray(value.hasVariant) ? value.hasVariant : value.hasVariant ? [value.hasVariant] : []) {
      if (!child || typeof child !== 'object' || Array.isArray(child)) continue;
      const member = { name: value.name, image: value.image, url: value.url, ...child, _groupName: value.name, _groupId: value.productGroupID || value.sku || value.productID, _groupLowPrice:value.offers?.lowPrice, '@type': child['@type'] || 'Product' };
      member[GROUP_MEMBER] = { group: value, variant: child };
      walk(member, found);
    }
  } else if (types.some(x => typeof x === 'string' && /(?:^|[\/#])Product$/.test(x))) found.push(value);
  if (value['@graph']) walk(value['@graph'], found);
}
function productIdentity(product, url) {
  const explicit = product.sku ?? product.productID;
  if (typeof explicit === 'string' && explicit.trim()) return explicit.trim();
  const parsed = new URL(url), query = parsed.searchParams.get('product_no') || parsed.searchParams.get('goodsNo');
  if (query) return query;
  const idx=parsed.searchParams.get('idx'),declared=product.offers?.url;
  if(host(url)==='jdaqua.co.kr'&&/^\/(?:\d+\/?|shop_view\/?)?$/.test(parsed.pathname)&&/^[1-9]\d*$/.test(idx||'')&&typeof declared==='string'){
    try{const offerUrl=new URL(declared);if(host(declared)===host(url)&&offerUrl.protocol==='https:'&&/^\/shop_view\/?$/.test(offerUrl.pathname)&&offerUrl.searchParams.get('idx')===idx)return idx;}catch{}
  }
  const pathId = parsed.pathname.match(/\/product\/(?:[^/]+\/)?(\d+)(?:\/|$)/);
  return pathId ? pathId[1] : parsed.pathname.startsWith('/product/') ? parsed.pathname.replace(/\/$/,'').split('/').pop() : null;
}
function priceIsVisible(text, amount) {
  const options = [...new Set([String(amount), amount.toLocaleString('en-US')])].map(value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return options.some(value => new RegExp(`(?:^|[^\\d,])${value}\\s*(?:원|won|KRW)(?:\\s|$|[^\\d])|[₩\\u20a9]\\s*${value}(?:$|[^\\d,])`, 'i').test(text));
}
// Only the observed packaging selector can be separated from a ProductGroup's
// primary identity. This is deliberately not a general paid-title normalizer.
function packagingOption(properties) {
  if (!Array.isArray(properties) || properties.length !== 1) return null;
  const property = properties[0];
  if (!property || typeof property !== 'object' || typeof property.name !== 'string' || typeof property.value !== 'string') return null;
  const name = normalizeIdentityText(decode(property.name)), value = normalizeIdentityText(decode(property.value));
  if (!/^생물\s*포장비\s*선택$/.test(name)) return null;
  if (!/^(?:생물\s*포장비\s*\(전체\s*생물\s*금액\s*\d+(?:,\d{3})*(?:만)?원\s*이하\)|생물\s*포장비는\s*1회만\s*결제해주시면\s*됩니다\.?|고속버스택배비\s*\(고택\)|\d+(?:,\d{3})*(?:만)?원\s*이상\s*\(미선택\))$/.test(value)) return null;
  return { name, value };
}
function sameProductPage(value, pageUrl) {
  if (typeof value !== 'string' || !sourceUrl(value)) return false;
  try {
    const url = new URL(value), page = new URL(pageUrl);
    if (host(value) !== host(pageUrl) || url.port !== page.port) return false;
    const id = u => u.pathname === '/product/detail.html' && /^\d+$/.test(u.searchParams.get('product_no') || '') ? u.searchParams.get('product_no') : u.pathname.match(/^\/product\/[^/]+\/(\d+)(?:\/|$)/)?.[1];
    const a = id(url), b = id(page);
    return Boolean(a && b && a === b);
  } catch { return false; }
}
// A concrete inline member can use the displayed base price plus its exact
// selector delta. Aggregate prices and unrelated selector labels are insufficient.
function visibleGroupOptionPrice(product, offer, context, html, amount) {
  const member = product[GROUP_MEMBER];
  if (!member || !Number.isSafeInteger(amount)) return false;
  const {group, variant} = member, properties = variant.additionalProperty;
  if (!Array.isArray(properties) || properties.length !== 1 || !Array.isArray(group.variesBy) || group.variesBy.length !== 1) return false;
  const property = properties[0];
  if (typeof property?.name !== 'string' || typeof property.value !== 'string' || group.variesBy[0] !== property.name) return false;
  const name = normalizeIdentityText(decode(group.name || '')), value = normalizeIdentityText(decode(property.value));
  if (!name || !value || normalizeIdentityText(decode(variant.name || '')) !== name + ' ' + value) return false;
  const members = [].concat(group.hasVariant || []);
  if (members.filter(v => v?.sku === variant.sku).length !== 1 || typeof variant.sku !== 'string') return false;
  if (!sameProductPage(group.url || group['@id'] || group.offers?.url, context.url) || !sameProductPage(offer.url, context.url)) return false;
  const code = new URL(offer.url).searchParams.get('item_code');
  const groupId = group.productGroupID || group.sku || group.productID;
  if (typeof groupId !== 'string' || !groupId.trim() || !/^[A-Z0-9]+$/.test(code || '') || variant.sku !== groupId + '_' + code || offer.sku && offer.sku !== variant.sku) return false;
  const page = new URL(context.url), pageId = page.searchParams.get('product_no') || page.pathname.match(/^\/product\/[^/]+\/(\d+)(?:\/|$)/)?.[1];
  const visible = html.replace(/<script\b[\s\S]*?<\/script\s*>|<style\b[\s\S]*?<\/style\s*>|<!--[\s\S]*?-->/gi, '');
  if (![...visible.matchAll(/<h([12])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi)].some(m => visibleText(m[2]) === name)) return false;
  const attr = (tag, key) => decode(tag.match(new RegExp('(?:^|\\s)' + key + '\\s*=\\s*["\\\']([^"\\\']*)["\\\']', 'i'))?.[1] || '');
  const bases = [...visible.matchAll(/<([a-z]+)\b([^>]*\sid\s*=\s*["']span_product_price_text["'][^>]*)>([\s\S]*?)<\/\1\s*>/gi)];
  if (bases.length !== 1 || /\bhidden\b|display\s*:\s*none/i.test(bases[0][2])) return false;
  const baseText = visibleText(bases[0][3]), baseMatch = baseText.match(/^(\d+(?:,\d{3})*)\s*원$/);
  if (!baseMatch) return false;
  const base = Number(baseMatch[1].replace(/,/g, ''));
  const selects = [...visible.matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select\s*>/gi)].filter(m => attr(m[1], 'option_product_no') === pageId && attr(m[1], 'product_type') === 'product_option' && attr(m[1], 'option_type') === 'T' && attr(m[1], 'option_title') === property.name && !/\bhidden\b|display\s*:\s*none/i.test(m[1]));
  if (selects.length !== 1) return false;
  const options = [...selects[0][2].matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option\s*>/gi)].filter(m => attr(m[1], 'value') === code);
  if (options.length !== 1 || /\bdisabled\b|\bhidden\b/i.test(options[0][1])) return false;
  const label = visibleText(options[0][2]), delta = label.match(/^(.*?)\s+\(([+-])(\d+(?:,\d{3})*)원\)$/);
  if (delta ? normalizeIdentityText(delta[1]) !== value : label !== value) return false;
  const adjustment = delta ? Number(delta[3].replace(/,/g, '')) * (delta[2] === '-' ? -1 : 1) : 0;
  return Number.isSafeInteger(base) && Number.isSafeInteger(adjustment) && base + adjustment === amount;
}
function primaryProductEvidence(product, offer, item, text, context, html) {
  const member = product[GROUP_MEMBER];
  if (!member) return null;
  const { group, variant } = member;
  const groupId = group.productGroupID || group.sku || group.productID;
  if (typeof group.name !== 'string' || typeof groupId !== 'string' || !groupId.trim() || groupId !== item.retailer_product_id) return null;
  if (typeof variant.name !== 'string' || typeof variant.sku !== 'string' || !variant.sku.trim() || variant.sku !== item.variant_id) return null;
  // Ambiguous membership, conflicting SKU declarations and references fail closed.
  const members = Array.isArray(group.hasVariant) ? group.hasVariant : [group.hasVariant];
  if (!members.every(v => v && typeof v === 'object' && !Array.isArray(v) && typeof v.name === 'string' && typeof v.sku === 'string' && v.sku.trim() && v.offers && typeof v.offers === 'object' && [].concat(v['@type'] || 'Product').some(t => typeof t === 'string' && /(?:^|[\/#])Product$/.test(t)))) return null;
  if (members.filter(v => v && typeof v === 'object' && v.sku === variant.sku).length !== 1 || offer.sku && offer.sku !== variant.sku) return null;
  const types = [].concat(variant['@type'] || 'Product');
  if (!types.some(t => typeof t === 'string' && /(?:^|[\/#])Product$/.test(t))) return null;
  const properties = Array.isArray(variant.additionalProperty) ? variant.additionalProperty : variant.additionalProperty ? [variant.additionalProperty] : [];
  const option = packagingOption(properties), name = normalizeIdentityText(decode(group.name));
  if (!option || !name || normalizeIdentityText(decode(variant.name)) !== name + ' ' + option.value) return null;
  if (!identityIsVisible(text, name) || !identityIsVisible(text, option.value)) return null;
  const visibleHtml = html.replace(/<script\b[\s\S]*?<\/script\s*>|<style\b[\s\S]*?<\/style\s*>|<!--[\s\S]*?-->/gi, '');
  if (![...visibleHtml.matchAll(/<h([12])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi)].some(m => visibleText(m[2]) === name)) return null;
  if (item.variant_title != null && normalizeIdentityText(item.variant_title) !== option.value) return null;
  if (!sameProductPage(group.url, context.url) || !sameProductPage(variant.url, context.url) || !sameProductPage(item.product_url, context.url)) return null;
  if (offer.url && new URL(offer.url).href !== new URL(variant.url).href) return null;
  const code = new URL(variant.url).searchParams.get('item_code');
  if (code && variant.sku !== code && !variant.sku.endsWith('_' + code)) return null;
  if (variant.isVariantOf) {
    const relation = variant.isVariantOf;
    if (typeof relation === 'string') { if (relation !== group['@id'] && relation !== group.url) return null; }
    else {
      if (!relation || typeof relation !== 'object') return null;
      const refs = ['productGroupID', 'sku', 'productID', '@id', 'url'].filter(key => relation[key] != null);
      if (!refs.length || refs.some(key => ![groupId, group['@id'], group.url].filter(Boolean).includes(relation[key]))) return null;
    }
  }
  return {
    version: 1, kind: 'visible_product_group_packaging_option',
    parent_name: name, parent_product_id: groupId, parent_product_url: group.url,
    parent_description: typeof group.description === 'string' ? visibleText(group.description).slice(0, 12000) : '',
    variant_id: variant.sku, variant_name: item.title, variant_product_url: item.product_url,
    variant_description: typeof variant.description === 'string' ? visibleText(variant.description).slice(0, 12000) : '',
    option, source_page_url: context.url, observed_at_utc: context.observedAt,
    basis: 'Exact inline ProductGroup member, visible parent identity and packaging-only selector; concrete variant identity and price are unchanged'
  };
}
// Metadata is provenance, not authority: validate it against this exact parsed
// page again, including the item facts. A copied snapshot record cannot authorize
// a different member, product page, title, option or offer.
function validatedPrimaryProductEvidence(html, item, pageUrl) {
  if (!item || item.primary_product_evidence?.kind !== 'visible_product_group_packaging_option' || !sourceUrl(pageUrl)) return null;
  try {
    const result = parseProductPage(html, { url: pageUrl, domain: host(pageUrl), sourceId: item.source_id, name: item.retailer, type: 'gear', observedAt: item.observed_at_utc });
    if (result.status !== 'success' || result.issues.length) return null;
    const matches = result.items.filter(p => p.collector_key === item.collector_key);
    if (matches.length !== 1) return null;
    const fresh = matches[0];
    for (const key of ['source_id', 'seller_domain', 'retailer_product_id', 'variant_id', 'title', 'variant_title', 'product_url', 'declared_product_url', 'price_amount', 'currency', 'variant_attributes', 'primary_product_evidence']) {
      if (!isDeepStrictEqual(fresh[key], item[key])) return null;
    }
    return fresh.primary_product_evidence || null;
  } catch { return null; }
}
function parseProductPage(html, context) {
  if (typeof html !== 'string' || !context || !sourceUrl(context.url) || host(context.url) !== context.domain.replace(/^www\./, '')) throw Error('Invalid public product-page context');
  const products = [], issues = [];
  for (const match of html.matchAll(/<script\b[^>]*\btype\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi)) {
    try { walk(JSON.parse(match[1].trim()), products); } catch { issues.push('invalid_jsonld'); }
  }
  if (!products.length) return { status: 'parse_failed', items: [], issues: [...issues, 'no_product_jsonld'] };
  const text = visibleText(html), items = [], keys = new Set(), groupedSkus=new Set(products.filter(p=>p._groupName&&p.sku).map(p=>p.sku));
  const meta={};for(const m of html.matchAll(/<meta\b[^>]*>/gi)){const tag=m[0],key=tag.match(/\bproperty\s*=\s*["'](product:(?:sale_)?price:(?:amount|currency))["']/i)?.[1],value=tag.match(/\bcontent\s*=\s*["']([^"']*)["']/i)?.[1];if(key&&value!==undefined)meta[key]=value;}
  for (const product of products) {
    if(!product._groupName && groupedSkus.has(product.sku))continue;
    const rawTitle = typeof product.name === 'string' ? decode(product.name).trim() : '';
    const page = new URL(context.url);
    const pageNumber = page.searchParams.get('product_no') || page.pathname.match(/^\/product\/[^/]+\/(\d+)\//)?.[1];
    // A2BE exposes a literal line break in otherwise valid Product names.
    // Normalize only a single-product record whose Cafe24 SKU matches this page.
    const a2beName = host(context.url) === 'a2be.net' && products.length === 1
      && /^\d+$/.test(pageNumber || '') && product.sku === 'cafe24_lpjart_1_' + pageNumber;
    const title = a2beName ? normalizeIdentityText(rawTitle.replace(/<br\s*\/?>/gi, ' ')) : rawTitle;
    const properties=Array.isArray(product.additionalProperty)?product.additionalProperty:product.additionalProperty?[product.additionalProperty]:[];
    const sizeMember = context.domain.replace(/^www\./,'') === 'selvas.co.kr' && product[GROUP_MEMBER] && product[GROUP_MEMBER].group.variesBy?.includes('size');
    const selected = sizeMember ? verifiedSizeMember(html,product,context) : !product._groupName && require("./selected-variant.cjs").selectedVariant(html, product, context, visibleText);
    if(sizeMember&&!selected){issues.push('size_option_not_corroborated');continue;}
    const retailerProductId = product._groupId || selected?.selectorGroupId || productIdentity(product, context.url);
    const groupCorroborated=product._groupName && identityIsVisible(text,decode(product._groupName)) && ((properties.length && properties.every(p=>p&&typeof p.value==='string'&&identityIsVisible(text,decode(p.value)))) || typeof product.color==='string'&&identityIsVisible(text,decode(product.color)));
    if (!title || (!identityIsVisible(text,title)&&!groupCorroborated&&!selected) || !retailerProductId) { issues.push('identity_not_corroborated'); continue; }
    const offers = Array.isArray(product.offers) ? product.offers : product.offers ? [product.offers] : [];
    for (const offer of offers) {
      if (!offer || typeof offer !== 'object' || offer['@type'] === 'AggregateOffer') { issues.push('no_concrete_offer'); continue; }
      const raw = offer.price;
      if (!['string','number'].includes(typeof raw) || String(raw).trim() === '' || !/^\d+(?:\.0+)?$/.test(String(raw).trim()) || offer.priceCurrency !== 'KRW') { issues.push('missing_or_invalid_krw_price'); continue; }
      const amount = Number(raw);
      const visiblePrice=priceIsVisible(text,amount);
      const metaPrice=meta['product:price:currency']==='KRW' && /^\d+$/.test(meta['product:price:amount']||'') && Number(meta['product:price:amount'])===amount;
      const groupBaseCorroborated=product._groupName && Number.isFinite(Number(product._groupLowPrice)) && (priceIsVisible(text,Number(product._groupLowPrice)) || (meta['product:price:currency']==='KRW' && Number(meta['product:price:amount'])===Number(product._groupLowPrice)));
      const optionPriceCorroborated=Boolean(selected) || visibleGroupOptionPrice(product,offer,context,html,amount);
      if (!Number.isSafeInteger(amount) || (!visiblePrice&&!metaPrice&&!groupBaseCorroborated&&!optionPriceCorroborated)) { issues.push('visible_price_unverified'); continue; }
      const declaredUrl=offer.url || product.url || context.url;
      const productUrl = typeof declaredUrl==='string' && declaredUrl.startsWith('http://') && host(declaredUrl)===host(context.url) ? context.url : declaredUrl;
      if (!sourceUrl(productUrl) || host(productUrl) !== host(context.url)) { issues.push('unsafe_product_url'); continue; }
      const variantId = product._groupName || selected?.selectorGroupId ? product.sku || offer.sku || offer['@id'] || null : offer.sku || offer['@id'] || null;
      if (offers.length > 1 && !variantId) { issues.push('ambiguous_variant_identity'); continue; }
      if (variantId !== null && typeof variantId !== 'string') { issues.push('invalid_variant_id'); continue; }
      const key = `${context.sourceId}:${encodeURIComponent(retailerProductId)}:${encodeURIComponent(variantId || 'default')}`;
      if (keys.has(key)) { issues.push('duplicate_offer'); continue; } keys.add(key);
      const availability = typeof offer.availability === 'string' ? offer.availability.split(/[\/#]/).pop() : null;
      const available = availability === 'InStock' ? true : ['OutOfStock','Discontinued','SoldOut'].includes(availability) ? false : null;
      const stockIssue = require('./stock-policy.cjs').stockConflict(html, {title, parentTitle:product._groupName || selected?.parentName, variantId:variantId || selected?.sku, properties, available, url:productUrl}, visibleText);
      if (stockIssue) { issues.push(stockIssue); continue; }
      const image = Array.isArray(product.image) ? product.image[0] : product.image;
      const imageUrl = typeof image === 'string' ? image : image?.url || image?.contentUrl;
      let photoUrl = httpsUrl(imageUrl) && context.photosAllowed === true ? imageUrl : null;
      const approved=context.verifiedPhotoUrls?.[imageUrl];
      if(!photoUrl&&context.photosAllowed===true&&typeof imageUrl==='string'&&approved&&httpsUrl(approved.httpsUrl)&&Number.isFinite(Date.parse(approved.checkedAt))&&/^image\//.test(approved.contentType||'')&&/^[a-f0-9]{64}$/.test(approved.sha256||'')){
        try{const original=new URL(imageUrl),target=new URL(approved.httpsUrl);if(original.protocol==='http:'&&host(imageUrl)===context.domain.replace(/^www\./,'')&&original.hostname===target.hostname){original.protocol='https:';if(original.href===target.href)photoUrl=target.href;}}catch{}
      }
      if (!['live','gear'].includes(context.type) || (context.type === 'live' && !['fish','shrimp','aquatic_plant','snail'].includes(context.subtype))) { issues.push('verified_category_required'); continue; }
      const countProperty=properties.find(p=>p&&p.name==='마릿수'&&typeof p.value==='string'&&/^\d+마리$/.test(p.value));
      const quantity = context.quantityPerPack ?? (product.quantitativeValue?.unitCode === 'C62' ? product.quantitativeValue.value : countProperty ? Number.parseInt(countProperty.value,10) : null);
      const quantityPerPack = Number.isSafeInteger(quantity) && quantity > 0 ? quantity : null;
      const item = { id: products.length === 1 && offers.length === 1 && context.existingId ? context.existingId : key, collector_key: key, source_id: context.sourceId, retailer_product_id: retailerProductId, variant_id: variantId,
        retailer: context.name, seller_domain: host(context.url), source_kind: 'direct_retailer_product_page', verification_method: selected ? "Selected Cafe24 variant matched exact parent page, visible single-axis option, SKU-bound public option price and displayed base-price adjustment; sale conditions and checkout not verified" : visiblePrice ? 'Product JSON-LD identity and KRW price corroborated against visible page text' : optionPriceCorroborated ? 'Exact inline ProductGroup member and SKU-bound visible selector delta corroborate the concrete KRW Offer price; not checkout-confirmed' : groupBaseCorroborated ? 'ProductGroup identity and starting price corroborated; each concrete variant Offer price retained, rendered option checkout price not independently checked' : 'Visible product identity and JSON-LD Offer corroborated against matching public product price metadata; rendered purchase price not independently checked',
        type: context.type, subtype: context.subtype ?? null, title, variant_title: selected ? selected.option : typeof offer.name === 'string' ? decode(offer.name) : typeof product.color==='string' ? '색상: '+product.color : context.variant ?? (quantityPerPack ? quantityPerPack+'마리 묶음' : null), quantity_per_pack: quantityPerPack, unit_price_amount: quantityPerPack ? amount / quantityPerPack : null,
        product_url: productUrl, declared_product_url:declaredUrl, observed_at_utc: context.observedAt, registered_at: null, price_amount: amount, currency: 'KRW', shipping_amount: null, variant_attributes: properties, price_metadata:meta, price_basis:'Concrete JSON-LD Offer base price; sale metadata is preserved separately, discount conditions not verified',
        available, availability_basis: availability ? `Retailer JSON-LD ${availability}; not checkout-confirmed inventory` : 'Availability not supplied', stock_quantity: null,
        photo: photoUrl ? { verified_https_url: photoUrl, permission_basis: 'explicit_user_instruction', source_page_url: context.url, downloaded_or_rehosted: false } : null };
      const primary = primaryProductEvidence(product, offer, item, text, context, html);
      if (primary) item.primary_product_evidence = primary;
      // A structured offer may actually be the member or coupon amount.
      const visible=html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,' ').replace(/<[^>]*>|&nbsp;/g,' ');
      const conditional=[...visible.matchAll(/(회원가|회원할인가|쿠폰적용가|쿠폰가)\s*[:：]?\s*([\d,]+)\s*원/g)].find(m=>Number(m[2].replaceAll(',',''))===amount);
      if(conditional)item.storefront_condition=conditional[1];
      items.push(item);
    }
  }
  if(context.existingId && products.length>1 && items.length>1 && issues.length===0)for(const item of items)item.replaces_snapshot_id=context.existingId;
  return { status: items.length ? 'success' : 'parse_failed', items, issues };
}
// Standard schema.org size is an option axis, not an arbitrary title suffix.
// Reuse the exact SKU/selector/stock-row/base+delta checks for inline members.
function verifiedSizeMember(html,product,context){
 const {group,variant}=product[GROUP_MEMBER];
 if(JSON.stringify(group.variesBy)!==JSON.stringify(['size'])||typeof variant.size!=='string'||variant.additionalProperty||!sameProductPage(group['@id'],context.url)||!sameProductPage(variant.offers?.url,context.url))return null;
 const proof=require('./selected-variant.cjs').selectedVariant(html,{
  ...variant,isVariantOf:{'@type':'ProductGroup','@id':group['@id'],name:group.name,productGroupID:group.productGroupID},
  inProductGroupWithID:group.productGroupID,additionalProperty:[{name:'사이즈',value:variant.size}]
 },{...context,url:variant.offers.url},visibleText);
 return proof?{...proof,selectorGroupId:group.productGroupID}:null;
}
module.exports = { parseProductPage, visibleText, priceIsVisible, validatedPrimaryProductEvidence };

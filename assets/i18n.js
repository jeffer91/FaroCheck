import {CATALOG} from './i18n-catalog.js';
export const LANGUAGES=Object.freeze(['es','en','pt']);
export function normalizeLanguage(value){if(typeof value!=="string")return null;const code=value.trim().toLowerCase().split(/[-_]/)[0];return ["es","en","pt"].includes(code)?code:null;}
export function chooseLanguage(preference,candidates=[]){return normalizeLanguage(preference)||candidates.map(normalizeLanguage).find(Boolean)||"es";}
export function translateLabel(catalog,key,language){if(typeof key!=="string")throw new TypeError("invalid label");const lang=normalizeLanguage(language)||"es";return Object.hasOwn(catalog,key)?catalog[key][lang]??catalog[key].es:key;}
export const translate=(key,lang)=>translateLabel(CATALOG,key,lang);
export function createLocalizer(doc,win){
 const prefKey='farocheck.language.v1';let saved=null;try{saved=win.localStorage.getItem(prefKey)}catch{}
 let language=chooseLanguage(saved,win.navigator.languages||[win.navigator.language]);
 const entries=[];const walker=doc.createTreeWalker(doc.body,win.NodeFilter.SHOW_TEXT);let node;
 const dynamic=new Set(['authtitle','submit','toggle','identity','authnotice','dashnotice','expiry','history','account','allocated','used','remaining','reserved','pagenum','verifynotice','downloadnotice']);
 while((node=walker.nextNode())){const key=node.nodeValue.trim();if(!Object.hasOwn(CATALOG,key)||dynamic.has(node.parentElement?.id)||node.parentElement?.closest('script,style'))continue;entries.push({node,key,lead:node.nodeValue.match(/^\s*/)[0],tail:node.nodeValue.match(/\s*$/)[0]});}
 function apply(){doc.documentElement.lang=language;for(const e of entries)e.node.nodeValue=e.lead+translate(e.key,language)+e.tail;doc.title=translate('FaroCheck | Originalidad que genera confianza',language);doc.querySelector('meta[name="description"]')?.setAttribute('content',translate('FaroCheck: similitud documental e inteligencia artificial en una sola revisión.',language));doc.querySelector('nav')?.setAttribute('aria-label',translate('Navegación principal',language));doc.getElementById('close')?.setAttribute('aria-label',translate('Cerrar',language));doc.getElementById('language')?.setAttribute('aria-label',translate('Idioma',language));const select=doc.getElementById('language');if(select)select.value=language;}
 return {get language(){return language},t:key=>translate(key,language),apply,set(value){const next=normalizeLanguage(value);if(!next)return false;language=next;try{win.localStorage.setItem(prefKey,next)}catch{}apply();return true}};
}

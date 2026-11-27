import {CATALOG} from '../../assets/i18n-catalog.js';
// Shared static labels for PDF, Excel, emails, administrative clients; generators are implemented in later blocks.
export function catalogLookup({text,source,target}){if(!['es','en','pt'].includes(source)||!['es','en','pt'].includes(target))return null;if(source==='es')return Object.hasOwn(CATALOG,text)?CATALOG[text][target]:null;const matches=Object.values(CATALOG).filter(entry=>entry[source]===text);return matches.length===1?matches[0][target]:null;}

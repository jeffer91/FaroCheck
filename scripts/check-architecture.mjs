import assert from 'node:assert/strict';
import {readFileSync,existsSync,statSync} from 'node:fs';
import {resolve,relative,isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DEFAULT_POLICY,INITIAL_LANGUAGES} from '../modules/shared/contracts.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const m=JSON.parse(readFileSync(resolve(root,'architecture/manifest.json'),'utf8'));
const safePath=p=>{assert(typeof p==='string'&&p.length&&!isAbsolute(p)&&!p.includes('\\')&&!p.split('/').some(s=>s==='..'||s==='.'||s===''),'invalid path '+p);const full=resolve(root,p);assert(!relative(root,full).startsWith('..'),'outside repository');return full};
const ids=new Set(m.modules.map(x=>x.id));
assert.equal(ids.size,m.modules.length);
assert.deepEqual([...ids].sort(),['business','control','core','desktop','shared','translations','web']);
const visiting=new Set(),visited=new Set();
function visit(id){assert(!visiting.has(id),'dependency cycle: '+id);if(visited.has(id))return;visiting.add(id);const mod=m.modules.find(x=>x.id===id);assert(mod,'unknown module '+id);for(const d of mod.dependsOn)visit(d);visiting.delete(id);visited.add(id)}
for(const mod of m.modules){assert(mod.paths.length);for(const p of mod.paths)assert(existsSync(safePath(p)),p+' missing');for(const d of mod.serverServices)assert(ids.has(d),'unknown service '+d);visit(mod.id)}
assert.equal(m.blocks.length,25);
m.blocks.forEach((b,i)=>{assert.equal(b.id,i+1);assert.equal(b.phase,Math.floor(i/5)+1);assert(b.acceptance);assert(b.dependsOn.every(n=>n<b.id&&n>0))});
assert.equal(m.costPolicy.initialTechnologyBudgetUSD,0);assert.equal(m.costPolicy.paidServicesRequireApproval,true);
assert.equal(DEFAULT_POLICY.freeReviewsPerMonth,2);assert.equal(DEFAULT_POLICY.creditsPerSuccessfulReview,1);assert.equal(DEFAULT_POLICY.detectorsPerReview.length,2);assert.deepEqual(INITIAL_LANGUAGES,['es','en','pt']);
assert.equal(new Set(m.publicFiles).size,m.publicFiles.length);
for(const p of m.publicFiles){assert(p==='index.html'||p==='.nojekyll'||/^assets\/[\w.-]+\.(js|css)$/.test(p),'public file not allowed: '+p);assert(statSync(safePath(p)).isFile());}
const html=readFileSync(safePath('index.html'),'utf8');
for(const p of html.matchAll(/(?:src|href)="(assets\/[^"]+)"/g))assert(m.publicFiles.includes(p[1]),'HTML asset not listed: '+p[1]);
const app=readFileSync(safePath('assets/app.js'),'utf8');
for(const p of app.matchAll(/from\s+['"]\.\/([^'"]+)['"]/g))assert(m.publicFiles.includes('assets/'+p[1]),'JS import not listed: '+p[1]);
console.log('Architecture OK: 6 product modules + shared infrastructure; 25 blocks; public allowlist; dependencies and core policy.');

import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const r=JSON.parse(readFileSync(fileURLToPath(new URL('../architecture/release-readiness.json',import.meta.url)),'utf8'));
const pending=r.gates.filter(g=>g.status!=='verified'||typeof g.evidence!=='string'||!g.evidence.trim());
console.log(JSON.stringify({releaseAllowed:r.releaseAllowed===true&&r.decision==='approved'&&pending.length===0,pending:pending.map(g=>g.id)},null,2));
// This is a local administrative checklist, not a substitute for server release controls.
if(r.releaseAllowed!==true||r.decision!=='approved'||pending.length)process.exitCode=1;

import './check-architecture.mjs';
import {readFileSync,mkdirSync,copyFileSync,rmSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const m=JSON.parse(readFileSync(resolve(root,'architecture/manifest.json'),'utf8'));
const out=resolve(root,'dist/web');
rmSync(out,{recursive:true,force:true});
for(const path of m.publicFiles){const target=resolve(out,path);mkdirSync(dirname(target),{recursive:true});copyFileSync(resolve(root,path),target)}
console.log('Static public build: dist/web ('+m.publicFiles.length+' files)');

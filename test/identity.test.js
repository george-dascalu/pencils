import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {Store} from '../server/store.js';
import { onDisk } from "./on-disk.js";
async function fixture(fn) { const root=await fs.mkdtemp(path.join(os.tmpdir(),'pencils-ids-')); const store=new Store(root);try {await store.init();await fn(store,root);}finally{store.close?.();await fs.rm(root,{recursive:true,force:true});}}
test('Task keys are sequential, immutable on edits, reserved after deletion and survive restart',()=>fixture(async(s,root)=>{
 const p=await s.createProject({title:'Website',key:'web'});
 const tasks=await Promise.all(Array.from({length:8},(_,i)=>s.mutate(()=>s.createTask(p.id,{title:`Task ${i}`}))));
 assert.deepEqual(tasks.map(t=>t.key),Array.from({length:8},(_,i)=>`WEB-${i+1}`));
 const t=await s.updateTask(p.id,tasks[0].id,{revision:tasks[0].revision,title:'Renamed',key:'FAKE-99',number:99});assert.equal(t.key,'WEB-1');
 await s.deleteTask(p.id,tasks[7].id,tasks[7].revision);
 const restart=new Store(root);await restart.init();const next=await restart.createTask(p.id,{title:'Next'});assert.equal(next.key,'WEB-9');
 assert.ok((await fs.readFile(onDisk(root, next.file),'utf8')).includes('WEB-9'));
}));
test('Changing project keys preserves old aliases and reserves former keys',()=>fixture(async(s)=>{
 const p=await s.createProject({title:'Website',key:'WEB'}),t=await s.createTask(p.id,{title:'First'});
 await s.updateProject(p.id,{revision:p.revision,key:'APP'});
 const next=(await s.snapshot(p.id)).tasks[0];assert.equal(next.key,'APP-1');assert.equal(next.id,t.id);assert.equal(next.file,t.file);assert.ok(next.aliases.includes('WEB-1'));
 await assert.rejects(()=>s.createProject({title:'Other',key:'WEB'}),/already uses or keeps/);
 await assert.rejects(()=>s.createProject({title:'Other',key:'APP'}),/already uses or keeps/);
}));
test('Two cards with one number: the older one keeps it, also when its ID comes later',()=>fixture(async(s,root)=>{
 // Two devices that Sync joins can both give the next number. The register knows neither card.
 const p=await s.createProject({title:'Garden',key:'GAR'}),made=await s.createTask(p.id,{title:'Dig'}),source=await fs.readFile(onDisk(root, made.file),'utf8'),folder=path.dirname(onDisk(root, made.file));
 const card=(id,created,number)=>fs.writeFile(path.join(folder,`${id}.md`),source.replace(/^id: .*$/m,`id: ${id}`).replace(/^created: .*$/m,`created: ${created}`).replace(/^number: .*\n/m,number?`number: ${number}\n`:'').replace(/^key: .*\n/m,'').replace(/^aliases:\n(?:\s+- .*\n)*/m,''));
 await card('t-00000001','2026-12-30T12:00:00.000Z',2);await card('t-ffffffff','2026-12-30T11:00:00.000Z',2);await card('t-00000000','2026-12-30T10:00:00.000Z');
 const restart=new Store(root);await restart.init();
 const numbers=Object.fromEntries((await restart.snapshot(p.id)).tasks.map(t=>[t.id,t.number]));
 assert.deepEqual([numbers[made.id],numbers['t-ffffffff'],numbers['t-00000001'],numbers['t-00000000']],[1,2,3,4]);
}));
test('Legacy task migration is restart-safe and preserves Markdown and unknown properties',()=>fixture(async(s,root)=>{
 const p=await s.createProject({title:'Legacy'}),t=await s.createTask(p.id,{title:'Old task',body:'## Keep this\n- [ ] unchanged'});
 let source=await fs.readFile(onDisk(root, t.file),'utf8');source=source.replace(/^number:.*\n/m,'').replace(/^key:.*\n/m,'');await fs.writeFile(onDisk(root, t.file),source);
 const restart=new Store(root);await restart.init();const one=(await restart.snapshot(p.id)).tasks[0];assert.equal(one.key,t.key);assert.equal(one.body,t.body);
 const again=new Store(root);await again.init();assert.equal((await again.snapshot(p.id)).tasks[0].revision,one.revision);
}));

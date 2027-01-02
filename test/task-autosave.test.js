import test from 'node:test';
import assert from 'node:assert/strict';
import { taskAutosave } from '../public/task-autosave.js';
import { SaveQueue } from '../public/sync.js';

test('an untouched empty draft does not require validation, while changed invalid fields remain unsaved', async t => {
  const previous = globalThis.window;globalThis.window={addEventListener(){},removeEventListener(){}};let autosave;t.after(()=>{autosave?.destroy();if(previous===undefined)delete globalThis.window;else globalThis.window=previous;});
  let current={title:'',body:''},writes=0,validation=0;
  const status={textContent:'',classList:{toggle(){}}};
  const form={dataset:{},elements:{title:{value:''}},querySelector:()=>status,querySelectorAll:()=>[],checkValidity(){validation++;return false;},addEventListener(){},removeEventListener(){}};
  autosave=taskAutosave(form,{read:()=>structuredClone(current),flushEditor(){},task:()=>({}),sync:{entries:new Map()},url:'/draft',save(){writes++;}});
  assert.equal(await autosave.flush(),true);assert.equal(validation,0);assert.equal(writes,0);assert.equal(status.textContent,'');
  assert.equal(autosave.hasChanges(),false);current={...current,body:'New unsaved text'};assert.equal(autosave.hasChanges(),true);
  assert.equal(await autosave.flush(),false);assert.equal(writes,0);assert.match(status.textContent,/necessary fields/);
});

function harness(t,options={}) {
  const oldWindow=globalThis.window,oldNavigator=Object.getOwnPropertyDescriptor(globalThis,'navigator');
  const windowEvents=new Map(),events=new Map(),timeouts=new Map();let serial=0;
  const oldSet=globalThis.setTimeout,oldClear=globalThis.clearTimeout;
  globalThis.window={addEventListener:(name,fn)=>windowEvents.set(name,fn),removeEventListener:(name,fn)=>{if(windowEvents.get(name)===fn)windowEvents.delete(name);}};
  Object.defineProperty(globalThis,'navigator',{value:{onLine:true},configurable:true});
  globalThis.setTimeout=(fn,ms)=>{const id=++serial;timeouts.set(id,{fn,ms});return id;};globalThis.clearTimeout=id=>timeouts.delete(id);
  const h={current:{title:'A card',body:'Before'},valid:true,writes:[],saved:[],errors:[],revision:'r2',editorCalls:0,entries:new Map(),events,windowEvents,timeouts};
  const status={textContent:'Before',classList:{toggle:(name,on)=>{h.errors.push(on);}}};
  const form={dataset:{revision:'r1'},elements:{title:{get value(){return h.current.title;}}},querySelector:()=>options.noStatus?null:status,querySelectorAll:()=>h.fault?[h.fault]:[],checkValidity:()=>h.valid,addEventListener:(name,fn)=>events.set(name,fn),removeEventListener:(name,fn)=>{if(events.get(name)===fn)events.delete(name);}};
  const sync={entries:h.entries,enqueue:(...args)=>{h.writes.push(args);return h.write?.(...args);},run:entry=>{h.ran=entry;return h.run?.(entry);}};
  const autosave=taskAutosave(form,{read:()=>h.current,flushEditor:()=>{h.editorCalls++;h.editor?.();},task:()=>({revision:h.revision}),sync,url:'/card',onSaved:value=>h.saved.push(value),...options});
  Object.assign(h,{autosave,status,form,sync,event:(type,closest='',name='')=>events.get(type)?.({type,target:{name,closest:s=>s===closest}}),tick:()=>{const callbacks=[...timeouts.values()];timeouts.clear();callbacks.forEach(({fn})=>fn());}});
  t.after(()=>{autosave.destroy();globalThis.setTimeout=oldSet;globalThis.clearTimeout=oldClear;if(oldWindow===undefined)delete globalThis.window;else globalThis.window=oldWindow;if(oldNavigator)Object.defineProperty(globalThis,'navigator',oldNavigator);else delete globalThis.navigator;});
  return h;
}

test('unchanged fields clear save state and retain a revision when no replacement exists',async t=>{
 const h=harness(t);assert.equal(await h.autosave.flush(),true);assert.equal(h.editorCalls,1);assert.equal(h.form.dataset.revision,'r2');assert.equal(h.status.textContent,'');assert.deepEqual(h.saved,[{disposed:false}]);assert.equal(h.errors.at(-1),false);
 h.revision=undefined;assert.equal(await h.autosave.flush(),true);assert.equal(h.form.dataset.revision,'r2');
 h.autosave.syncChanged();assert.equal(h.saved.length,2);
});
test('valid edits write only changed fields, clone the saved baseline, and report success',async t=>{
 const h=harness(t);h.current={...h.current,body:'After'};assert.equal(await h.autosave.flush(),true);
 assert.deepEqual(h.writes[0],[ '/card',{revision:'r2'},{body:'After'},{shown:{}} ]);assert.equal(h.form.dataset.revision,'r2');assert.equal(h.status.textContent,'');assert.deepEqual(h.saved,[{disposed:false}]);assert.equal(h.autosave.hasChanges(),false);
 h.current.body='Another edit';assert.equal(h.autosave.hasChanges(),true);assert.equal(await h.autosave.flush(),true);assert.equal(h.writes.length,2);
});
test('title and other field validity each prevent a changed card from saving',async t=>{
 const h=harness(t);h.current={...h.current,title:'   '};assert.equal(await h.autosave.flush(),false);assert.equal(h.errors.at(-1),true);
 h.current={title:'Valid title',body:'Changed'};h.valid=false;assert.equal(await h.autosave.flush(),false);assert.equal(h.writes.length,0);assert.match(h.status.textContent,/necessary fields/);
 // A field with its own fault, such as an end before the start, says it (F0.25-15).
 h.fault={validity:{customError:true},validationMessage:'The end must be after the start.'};assert.equal(await h.autosave.flush(),false);assert.equal(h.status.textContent,'The end must be after the start.');
});
test('half a date has no value yet, and the save state names it',async t=>{
 const h=harness(t);h.fault={validity:{customError:true},validationMessage:'Write the whole date.'};assert.equal(await h.autosave.flush(),false);assert.equal(h.status.textContent,'Write the whole date.');assert.equal(h.saved.length,0);
});
test('a time that a person types now saves with its change, and not in the middle',async t=>{
 const h=harness(t),target={name:'start_time',dataset:{timeField:''},closest:()=>null};h.current={...h.current,body:'After'};
 h.events.get('input')({type:'input',target});assert.equal(h.timeouts.size,0);
 h.events.get('change')({type:'change',target});h.tick();assert.equal(h.writes.length,1);
});
test('pending queue entries show errors and retry, and newer edits are not marked as saved',async t=>{
 const h=harness(t);let finish;h.write=()=>new Promise(resolve=>{finish=resolve;});h.current={...h.current,body:'After'};const pending=h.autosave.flush();assert.equal(h.status.textContent,'Saving…');
 const entry={error:'Cannot save',changes:{body:'After'}};h.entries.set('/card',entry);h.autosave.syncChanged();assert.equal(h.errors.at(-1),true);assert.match(h.status.textContent,/Cannot save/);finish();assert.equal(await pending,false);assert.equal(h.saved.length,0);
 entry.error=null;entry.conflict={};h.autosave.syncChanged();assert.equal(h.errors.at(-1),true);entry.conflict=null;h.autosave.syncChanged();assert.equal(h.errors.at(-1),false);
 h.current={...h.current,body:'New text while queued'};h.entries.delete('/card');h.autosave.syncChanged();assert.equal(h.saved.length,0);
 h.entries.set('/card',entry);h.current={title:'A card',body:'After'};h.run=()=>h.entries.delete('/card');assert.equal(await h.autosave.flush(),true);assert.equal(h.ran,entry);assert.deepEqual(h.saved,[{disposed:false}]);
 h.revision=undefined;h.current={...h.current,body:'Newest'};h.write=undefined;await h.autosave.flush();assert.equal(h.form.dataset.revision,'r2');
});
test('synchronous and asynchronous save failures keep errors visible and may be retried',async t=>{
 const h=harness(t);h.current={...h.current,body:'After'};h.write=()=>{throw Error('Storage full');};assert.equal(await h.autosave.flush(),false);assert.equal(h.autosave.hasChanges(),true);assert.equal(h.status.textContent,'Storage full');assert.equal(h.errors.at(-1),true);
 h.write=()=>Promise.reject(Error('Offline'));assert.equal(await h.autosave.flush(),false);assert.equal(h.status.textContent,'Offline');assert.equal(h.errors.at(-1),true);
 h.autosave.syncChanged();assert.equal(h.status.textContent,'');h.write=undefined;h.current={...h.current,body:'Retry'};assert.equal(await h.autosave.flush(),true);
});
test('input and change schedule at their own delays, ignore other editors and clean up listeners',async t=>{
 const h=harness(t);assert.deepEqual([...h.events.keys()],['input','change','submit']);assert.deepEqual([...h.windowEvents.keys()],['pagehide']);
 h.current={...h.current,body:'After'};for(const [closest,name]of [['.task-history-panel',''],['.task-subtasks',''],['','new-comment']]){h.event('input',closest,name);assert.equal(h.timeouts.size,0);}
 h.event('input');assert.equal(h.status.textContent,'Unsaved changes…');assert.equal([...h.timeouts.values()][0].ms,450);h.event('change');assert.equal(h.timeouts.size,1);assert.equal([...h.timeouts.values()][0].ms,0);h.tick();await Promise.resolve();assert.equal(h.writes.length,1);
 h.current={...h.current,body:'Page hide'};await h.windowEvents.get('pagehide')();assert.equal(h.writes.length,2);
 h.current={...h.current,body:'Final edit'};h.event('input');h.autosave.destroy();assert.equal(h.writes.length,3);assert.equal(h.timeouts.size,0);assert.equal(h.events.size,0);assert.equal(h.windowEvents.size,0);
 h.autosave.schedule();assert.equal(h.timeouts.size,0);await h.autosave.flush();assert.equal(h.writes.length,3);
});
test('submit suppresses native form handling, includes subtasks on request, and editor flush cannot recurse',async t=>{
 const h=harness(t,{includeSubtasks:true});h.current={...h.current,body:'After'};h.event('input','.task-subtasks');assert.equal(h.timeouts.size,1);
 let prevented=0,stopped=0;h.editor=()=>{if(h.editorCalls<3)h.autosave.flush();h.autosave.schedule();};h.events.get('submit')({preventDefault(){prevented++;},stopImmediatePropagation(){stopped++;}});await Promise.resolve();assert.equal(prevented,1);assert.equal(stopped,1);assert.equal(h.editorCalls,1);assert.equal(h.writes.length,1);assert.equal(h.timeouts.size,0);
});
test('custom draft saving receives both changes and complete values without requiring a status element',async t=>{
 let args;const h=harness(t,{noStatus:true,save:(...a)=>{args=a;}});h.current={...h.current,body:'After'};assert.equal(await h.autosave.flush(),true);assert.deepEqual(args,[{body:'After'},h.current]);assert.equal(h.writes.length,0);
});
test('reentrant flush returns the current result and a completed queue notification runs once',async t=>{
 const h=harness(t);let nested;h.editor=()=>{if(h.editorCalls===1)nested=h.autosave.flush();};h.current={...h.current,body:'After'};
 assert.equal(await h.autosave.flush(),true);assert.equal(await nested,true);assert.equal(h.saved.length,1);h.autosave.syncChanged();assert.equal(h.saved.length,1);
 h.write=()=>Promise.reject(Error('Temporary'));h.current={...h.current,body:'Retry'};assert.equal(await h.autosave.flush(),false);h.autosave.syncChanged();h.autosave.destroy();assert.equal(await h.autosave.flush(),true);
});
test("after a merge, an edit of a field that still shows the old value goes to the queue with that value",async t=>{
 const h=harness(t);h.entries.set('/card',{theirs:{body:'Before',revision:'r1'}});h.autosave.syncChanged();h.entries.delete('/card');h.autosave.syncChanged();h.revision='r3';
 h.current={...h.current,title:'A new title'};assert.equal(await h.autosave.flush(),true);assert.deepEqual(h.writes.at(-1),['/card',{revision:'r3'},{title:'A new title'},{shown:{}}]);
 h.current={...h.current,body:'Before and more'};await h.autosave.flush();assert.deepEqual(h.writes.at(-1),['/card',{revision:'r3'},{body:'Before and more'},{shown:{body:'Before'}}]);
});
// The card form and the real queue together. The form reads the estimate from the saved card, as taskData does.
test("a card form and the queue: another writer's values survive, and only an edit of an old field goes to review",async t=>{
 const storage=()=>Object.defineProperties({}, {getItem:{value(k){return this[k]??null;}},setItem:{value(k,v){this[k]=String(v);}},removeItem:{value(k){delete this[k];}}});
 const old={localStorage:globalThis.localStorage,sessionStorage:globalThis.sessionStorage,setInterval:globalThis.setInterval};
 globalThis.localStorage=storage();globalThis.sessionStorage=storage();globalThis.setInterval=()=>0;
 t.after(()=>{for(const [name,value] of Object.entries(old))value===undefined?delete globalThis[name]:globalThis[name]=value;});
 let card={id:'c',title:'A card',body:'Before',estimate:1,revision:'r1'},server={...card,body:'Their text',estimate:2,revision:'r2'},serial=2;const patches=[];
 // The harness gives the page's window, which the queue needs: the form gets the queue through this object.
 let queue;const sync={get entries(){return queue?.entries||new Map();},get storageError(){return queue.storageError;},enqueue:(...args)=>queue.enqueue(...args),run:entry=>queue.run(entry)};
 const form={title:'A card',body:'Before'},h=harness(t,{sync,url:'/tasks/c',task:()=>card,read:()=>({...form,estimate:card.estimate})});
 queue=new SaveQueue({changed:()=>h.autosave.syncChanged(),saved:(_url,record)=>{card=record;},api:async(_url,request)=>{if(!request)return structuredClone(server);patches.push(request.body);
  if(request.body.revision!==server.revision)throw Object.assign(Error('Conflict'),{status:409});server={...request.body,revision:`r${++serial}`};return structuredClone(server);}});
 const type=async changes=>{Object.assign(form,changes);h.current={...form};return h.autosave.flush();};
 assert.equal(await type({title:'Mine'}),true);assert.deepEqual([card.body,card.estimate,card.title],['Their text',2,'Mine']);
 // The estimate now reads 2, which the form lists as a change: one request, and no review.
 const before=patches.length;assert.equal(await type({title:'Mine again'}),true);assert.equal(patches.length,before+1);
 // The other writer changes the estimate again: still no review, and the newest estimate stays.
 server={...server,estimate:3,revision:'elsewhere'};assert.equal(await type({title:'Mine once more'}),true);assert.deepEqual([server.estimate,server.title],[3,'Mine once more']);
 // The text field still shows 'Before': an edit of it asks, and the other writer's text stays in the file.
 assert.equal(await type({body:'Before and more'}),false);assert.deepEqual(queue.entries.get('/tasks/c').conflict.conflicts.map(conflict=>conflict.path),['body']);
 assert.equal(server.body,'Their text');assert.match(h.status.textContent,/need review/);
});

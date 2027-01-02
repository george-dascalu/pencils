import test from 'node:test';
import assert from 'node:assert/strict';
import { SaveQueue,merge,editorShown } from '../public/sync.js';
import { boardDifference,applyBoardDelta } from '../public/board-delta.js';
import { blankTable,tableEdit } from '../public/document-sheet-model.js';
function setup(t){
  const previous={window:globalThis.window,localStorage:globalThis.localStorage,sessionStorage:globalThis.sessionStorage},events=new Map(),intervals=[];
  const storage=()=>Object.defineProperties({}, {getItem:{value(k){return this[k]??null;}},setItem:{configurable:true,value(k,v){this[k]=String(v);}},removeItem:{value(k){delete this[k];}}});
  globalThis.localStorage=storage();globalThis.sessionStorage=storage();globalThis.window={addEventListener:(name,callback)=>events.set(name,callback)};
  t.mock.method(globalThis,'setInterval',(fn,delay)=>{intervals.push({fn,delay});return intervals.length;});
  t.mock.method(globalThis,'clearInterval',()=>{});
  const requests=[],saved=[],notifications=[];
  const queue=new SaveQueue({changed:()=>notifications.push(JSON.parse(localStorage.getItem(queue.key())||'[]')),saved:(url,record)=>saved.push({url,record}),api:async(url,request)=>{requests.push({url,request});return {...request.body,revision:'saved'};}});
  t.after(()=>{for(const pending of queue.deferred.values())clearTimeout(pending.timer);for(const [name,value] of Object.entries(previous))value===undefined?delete globalThis[name]:globalThis[name]=value;});
  return {queue,requests,saved,notifications,storage:localStorage,events,intervals};
}
const url='/api/projects/p/documents/d',base={id:'d',body:'Original',title:'Document',revision:'base'};
test('recovery adopts only abandoned drafts, preserves current drafts and refreshes its lease',t=>{
  const {queue,storage,intervals,events,notifications}=setup(t);let now=100000;t.mock.method(Date,'now',()=>now);queue.namespace='me';
  const draft=(id,value)=>({url:`/api/projects/p/documents/${id}`,base:{...base,id},local:{...base,id,body:value},generation:1,blocked:true,running:true});
  const own=draft('own','this tab'),abandoned=draft('abandoned','old tab'),legacy=draft('legacy','old format');
  storage.setItem(queue.key(),JSON.stringify([own]));
  const other='pencils:pending:me:other',live='pencils:pending:me:live';
  storage.setItem(other,JSON.stringify([draft('own','other draft'),abandoned]));storage.setItem(other+':lease',String(now-12000));
  storage.setItem(live,JSON.stringify([draft('live','active tab')]));storage.setItem(live+':lease',String(now-11999));
  storage.setItem('pencils:pending:me',JSON.stringify([legacy]));storage.setItem('pencils:pending:another:tab',JSON.stringify([draft('foreign','other person')]));
  queue.load('me');
  assert.deepEqual([...queue.entries.keys()].sort(),[own.url,abandoned.url,legacy.url].sort());assert.equal(queue.entries.get(own.url).local.body,'this tab');
  assert.equal(queue.entries.get(abandoned.url).running,false);assert.equal(queue.entries.get(own.url).running,false);
  assert.equal(JSON.parse(storage.getItem(other)).length,1);assert.equal(JSON.parse(storage.getItem(other))[0].local.body,'other draft');assert.equal(storage.getItem('pencils:pending:me'),null);
  assert.equal(storage.getItem(queue.key()+':lease'),String(now));now+=4000;intervals.at(-1).fn();assert.equal(storage.getItem(queue.key()+':lease'),String(now));
  assert.ok(events.has('online'));assert.equal(intervals[0].delay,4000);let retried=0;queue.retry=()=>retried++;events.get('online')();intervals[0].fn();assert.equal(retried,2);assert.ok(notifications.length>0);
});
// A draft that waits for the person has no save of its own, so nothing else stores it again.
test('the drafts that a tab takes over from a closed tab are still there after its next start',t=>{
  const {queue,storage}=setup(t);queue.namespace='me';
  const other='pencils:pending:me:closed',remote={...base,body:'Their text',revision:'remote'};
  const draft={url,base,local:{...base,body:'My text'},generation:1,error:'Another editor changed this.',conflict:{remote,conflicts:[{path:'body'}]}};
  storage.setItem(other,JSON.stringify([draft]));
  queue.load('me');
  assert.equal(storage.getItem(other),null);
  queue.entries.clear();queue.load('me');
  const again=queue.entries.get(url);assert.equal(again?.local.body,'My text');assert.equal(again.conflict.remote.body,'Their text');
  assert.equal(JSON.parse(storage.getItem(queue.key())).length,1);
});
test('a tab that cannot store the drafts of a closed tab leaves them where they are',t=>{
  const {queue,storage}=setup(t);queue.namespace='me';
  const other='pencils:pending:me:closed',text=JSON.stringify([{url,base,local:{...base,body:'My text'},generation:1,blocked:true,error:'Refused'}]);
  storage.setItem(other,text);const original=storage.setItem;
  Object.defineProperty(storage,'setItem',{configurable:true,value(key,value){if(key===queue.key())throw Error('Full');original.call(this,key,value);}});
  queue.load('me');
  assert.equal(storage.getItem(other),text);assert.equal(queue.entries.size,0);assert.equal(queue.storageError,true);
  // No write is possible at all: then the page is the only place that has them.
  Object.defineProperty(storage,'setItem',{configurable:true,value(){throw Error('Full');}});
  queue.load('me');
  assert.equal(queue.entries.get(url).local.body,'My text');
  // Room for one copy is enough to take them over.
  queue.entries.clear();original.call(storage,other,text);
  Object.defineProperty(storage,'setItem',{configurable:true,value(key,value){if(Object.entries(this).reduce((size,[k,v])=>size+(k===key?0:v.length),value.length)>text.length*1.5)throw Error('Full');original.call(this,key,value);}});
  queue.load('me');
  assert.equal(storage.getItem(other),null);assert.equal(JSON.parse(storage.getItem(queue.key()))[0].local.body,'My text');assert.equal(queue.storageError,false);
});
test('validation failures stay recoverable and corrected edits retry; server/rate limits remain retryable',async t=>{
  const {queue,storage,saved}=setup(t);
  for(const status of [400,413,422,403,429,500]){
    queue.api=async()=>{const error=Error('Rejected');error.status=status;throw error;};
    await queue.enqueue(url,base,{body:'Draft'});const entry=queue.entries.get(url);
    assert.equal(entry.blocked,![429,500].includes(status));assert.equal(entry.error,'Rejected');assert.equal(entry.running,false);assert.equal(JSON.parse(storage.getItem(queue.key()))[0].error,'Rejected');
    queue.api=async(_url,request)=>({...request.body,revision:'fixed'});await queue.enqueue(url,base,{body:'Corrected'});
    assert.equal(queue.entries.size,0);assert.equal(saved.at(-1).record.body,'Corrected');assert.deepEqual(JSON.parse(storage.getItem(queue.key())),[]);
  }
});
test('a validation rejection of an older in-flight edit does not block its corrected generation',async t=>{
  const {queue,saved}=setup(t);let reject,calls=0;
  queue.api=async(_url,request)=>{calls++;if(calls===1)return new Promise((_resolve,no)=>reject=no);return {...request.body,revision:'fixed'};};
  const first=queue.enqueue(url,base,{body:'Invalid'}),last=queue.enqueue(url,base,{body:'Corrected'});const error=Error('Old edit rejected');error.status=400;reject(error);
  await Promise.all([first,last]);assert.equal(calls,2);assert.equal(queue.entries.size,0);assert.equal(saved.at(-1).record.body,'Corrected');
});
test('conflict resolution persists the selected body and independent remote title before sending',async t=>{
  const {queue,storage}=setup(t);
  for(const choice of ['local','remote']){
    const remote={...base,body:'Other writer',title:'Remote title',revision:'remote'},entry={url,base,local:{...base,body:'My draft'},generation:2,error:'Conflict',blocked:true,conflict:{remote,conflicts:[{path:'body'}]}};queue.entries.set(url,entry);
    queue.api=async(_url,request)=>{const persisted=JSON.parse(storage.getItem(queue.key()))[0];assert.equal(persisted.conflict,null);assert.equal(persisted.blocked,false);assert.equal(persisted.error,null);return {...request.body,revision:'resolved'};};
    await queue.resolve(url,choice);assert.equal(entry.local.body,choice==='local'?'My draft':'Other writer');assert.equal(entry.local.title,'Remote title');assert.equal(entry.base.revision,'remote');assert.equal(entry.generation,3);assert.equal(queue.entries.size,0);
  }
});
test('storage errors bypass delay and report recovery failure without losing the in-memory draft',async t=>{
  const {queue,storage,notifications}=setup(t);storage.setItem(queue.key(),'[]');const original=storage.setItem;
  Object.defineProperty(storage,'setItem',{value(){throw Error('Full');},configurable:true});
  let called=false;queue.api=async()=>{called=true;throw Error('Offline');};await queue.enqueue(url,base,{body:'Important draft'},{delay:10000});
  assert.equal(called,true);assert.equal(queue.storageError,true);assert.equal(queue.entries.get(url).local.body,'Important draft');assert.equal(queue.deferred.size,0);assert.ok(notifications.length);
  Object.defineProperty(storage,'setItem',{value:original,configurable:true});queue.persist();assert.equal(queue.storageError,false);assert.equal(JSON.parse(storage.getItem(queue.key()))[0].local.body,'Important draft');
});
test('array merges preserve concurrent comments, deletion and distinct reorder conflicts',()=>{
  const comments=['a','b','c'].map(id=>({id,text:id}));
  const local=[comments[1],comments[0],comments[2]],remote=[comments[0],comments[2],comments[1]],both=merge(comments,local,remote);
  assert.equal(both.conflicts[0].path,'.$order');assert.deepEqual(both.conflicts[0].base,['a','b','c']);assert.deepEqual(both.value,local);
  assert.deepEqual(merge(comments,comments,remote).value,remote);
  const a=[comments[0],{...comments[1],text:'edited'}],b=[...comments,{id:'d',text:'new'}],merged=merge(comments,a,b);
  assert.deepEqual(merged.value,[comments[0],{...comments[1],text:'edited'},{id:'d',text:'new'}]);assert.deepEqual(merged.conflicts,[]);
  for(const [a,b,c] of [[[],['x'],['y']],[['a'],null,['b']],[[],[{id:2}],[{id:3}]],[{},[],['a']]])assert.equal(merge(a,b,c).conflicts.length,1);
  assert.deepEqual(merge(comments,[comments[1],comments[0]],[comments[2],comments[0]]).conflicts,[]);
});
// F0.22-11: the server lists a note's fields in its own order; the same note is not a change, so
// deleting a note whose creation is still being acknowledged is not a conflict.
test('values that differ only in key order are the same, so a delete during a save merges cleanly',()=>{
  const note={id:'n',type:'sticky',x:1,y:2,text:'',color:'#f5e7a2'},other={id:'o',type:'text',x:5,y:5,text:'Keep'};
  const sent={nodes:[other,note]},local={nodes:[other]},remote={nodes:[{type:'text',text:'Keep',id:'o',x:5,y:5},{type:'sticky',id:'n',color:'#f5e7a2',text:'',x:1,y:2}]};
  const result=merge(sent,local,remote);
  assert.deepEqual(result.conflicts,[]);
  assert.deepEqual(result.value.nodes.map(n=>n.id),['o']);
});
test('packed board recovery retains original changed nodes, unrelated remote nodes and delivery data',async t=>{
  const {queue,storage}=setup(t),boardURL='/api/projects/p/boards/b';
  const node={id:'a',type:'note',x:0,y:0,w:100,h:100,text:'Original'},other={...node,id:'remote',text:'Remote'},old={id:'b',revision:'base',nodes:[node],edges:[]},local={...old,nodes:[{...node,text:'Edited'}]};
  const entry={url:boardURL,base:old,local,generation:1,delivery:{generation:1,base:old,sent:local,operationId:'delivery'}};queue.entries.set(boardURL,entry);queue.persist();
  const packed=JSON.parse(storage.getItem(queue.key()))[0];assert.equal(packed.packedBoard,true);assert.deepEqual(packed.originals.nodes,[node]);assert.deepEqual(packed.delivery.changes,boardDifference(old,local));
  queue.entries.set(boardURL,packed);queue.hydrate(packed,{...old,revision:'remote',nodes:[{...node,text:'Other edit'},other]});assert.equal(packed.packedBoard,undefined);assert.equal(packed.base.revision,'base');assert.equal(packed.base.nodes.find(n=>n.id==='a').text,'Original');assert.ok(packed.local.nodes.some(n=>n.id==='a'&&n.text==='Edited'));assert.ok(packed.local.nodes.some(n=>n.id==='remote'));assert.ok(packed.delivery.sent.nodes.some(n=>n.id==='a'&&n.text==='Edited'));
  let applied;queue.api=async(_url,request)=>{applied=applyBoardDelta(packed.base,request.body.changes,{guard:false});return {...applied,revision:'saved'};};await queue.run(packed);assert.equal(queue.entries.size,0);assert.equal(applied.nodes.find(n=>n.id==='a').text,'Edited');
});
test('queued changes are isolated from later mutations and unresolved/discarded entries never send',async t=>{
  const {queue,requests}=setup(t),comments=[{id:'one',text:'Saved'}];const pending=queue.enqueue(url,base,{comments},{delay:5});comments[0].text='Not submitted';await pending;
  assert.equal(requests[0].request.body.comments[0].text,'Saved');const entry={url,base,local:{...base,body:'Conflict'},generation:1,conflict:{remote:base,conflicts:[]}};queue.entries.set(url,entry);await queue.run(entry);assert.equal(requests.length,1);
  queue.discard(url);assert.deepEqual(JSON.parse(localStorage.getItem(queue.key())),[]);entry.conflict=null;await queue.run(entry);assert.equal(requests.length,1);
});
test('a saved generation publishes newer local text even if its next save goes offline',async t=>{
  const {queue,saved}=setup(t);let release,calls=0;
  queue.api=async(_url,request)=>{if(++calls===1)return new Promise(resolve=>release=()=>resolve({...request.body,revision:'one'}));throw Error('Offline');};
  const first=queue.enqueue(url,base,{body:'First'}),last=queue.enqueue(url,base,{body:'Latest'});release();await Promise.all([first,last]);assert.equal(saved.at(-1).record.body,'Latest');assert.equal(queue.entries.get(url).error,'Offline');
});
test('a board request is durable before sending, including legacy in-flight operations without cached deltas',async t=>{
  const {queue,storage}=setup(t),u='/api/projects/p/boards/b',old={id:'b',nodes:[],edges:[],revision:'base'},local={...old,title:'Updated'};
  queue.api=async(_url,request)=>{const packed=JSON.parse(storage.getItem(queue.key()))[0];assert.equal(packed.delivery.operationId,request.body.operationId);assert.ok(Array.isArray(request.body.changes));return {...local,revision:'saved'};};
  await queue.enqueue(u,old,{title:'Updated'});assert.equal(queue.entries.size,0);
  const entry={url:u,base:old,local,generation:1,delivery:{base:old,sent:local,generation:1,operationId:'legacy'}};queue.entries.set(u,entry);queue.persist();await queue.run(entry);assert.equal(queue.entries.size,0);
});
test('packed draft read errors persist for recovery and become retryable after reconnecting',async t=>{
  const {queue,storage}=setup(t),u='/api/projects/p/boards/b',old={id:'b',revision:'base',nodes:[],edges:[]},local={...old,title:'Draft'};
  queue.entries.set(u,{url:u,base:old,local,generation:1});queue.persist();const packed=JSON.parse(storage.getItem(queue.key()))[0];queue.entries.set(u,packed);
  queue.api=async()=>{throw Error('Disconnected');};await queue.run(packed);assert.equal(packed.running,false);assert.equal(JSON.parse(storage.getItem(queue.key()))[0].error,'Disconnected');
  queue.api=async(_url,request)=>request?{...local,revision:'saved'}:old;await queue.run(packed);assert.equal(queue.entries.size,0);
});
test('an edit hydrates a recovered board before applying new changes, and packed conflicts can be resolved',async t=>{
  const {queue,storage}=setup(t),u='/api/projects/p/boards/b',node={id:'a',type:'note',x:0,y:0,w:100,h:100,text:'Original'},old={id:'b',revision:'base',nodes:[node],edges:[]},local={...old,nodes:[{...node,text:'Draft'}]};
  queue.entries.set(u,{url:u,base:old,local,generation:1});queue.persist();const raw=storage.getItem(queue.key());
  queue.entries.set(u,JSON.parse(raw)[0]);let server=old;
  queue.api=async(_url,request)=>request?(server={...applyBoardDelta(server,request.body.changes,{guard:false}),revision:'saved'}):server;
  await queue.enqueue(u,old,{title:'Recovered title'});assert.equal(queue.entries.size,0);assert.equal(server.title,'Recovered title');assert.equal(server.nodes[0].text,'Draft');
  const packed=JSON.parse(raw)[0];packed.conflict={conflicts:[{path:'nodes[a].text'}]};queue.entries.set(u,packed);server={...old,revision:'remote',nodes:[{...node,text:'Remote writer'}]};
  await queue.resolve(u,'local');assert.equal(queue.entries.size,0);assert.equal(server.nodes[0].text,'Draft');
});
test('a board review that waits stays as it is when the board is edited again',async t=>{
  const {queue,requests}=setup(t),u='/api/projects/p/boards/b',node={id:'a',type:'note',x:0,y:0,w:100,h:100,text:'Original'},old={id:'b',revision:'base',nodes:[node],edges:[]};
  const question=[{path:'nodes[a].text',base:'Original',local:'Draft',remote:'Remote writer'}],remote={...old,revision:'remote',nodes:[{...node,text:'Remote writer'}]};
  queue.entries.set(u,{url:u,base:old,local:{...old,nodes:[{...node,text:'Draft'}]},generation:1,conflict:{remote,conflicts:question}});
  // The user puts the old text back on the board. A board's review does not end by itself.
  await queue.enqueue(u,old,{nodes:[node]});
  assert.deepEqual(queue.entries.get(u).conflict.conflicts,question);assert.equal(requests.length,0);
});
// Another writer's change that a save merges in: what the page showed before it, for editors that keep their own copy.
const refuseOld=(queue,remote,requests=[])=>{queue.api=async(_url,request)=>{if(!request)return structuredClone(remote.now);requests.push(request.body);if(request.body.revision!==remote.now.revision)throw Object.assign(Error('Conflict'),{status:409});remote.now={...request.body,revision:`r${requests.length}`};return structuredClone(remote.now);};return requests;};
test("a merge that takes another writer's value keeps what this page showed, and never stores it",async t=>{
  const {queue,saved,notifications}=setup(t),record={...base,fields:{a:1,b:1}},remote={now:{...record,title:'Renamed elsewhere',fields:{a:1,b:2},revision:'remote'}};let theirs,given;
  const changed=queue.changed;queue.changed=()=>{changed();theirs=queue.entries.get(url)?.theirs||theirs;};refuseOld(queue,remote);
  const keep=queue.saved;queue.saved=(path,value,marks)=>{keep(path,value);given=marks;};
  await queue.enqueue(url,record,{body:'My text',fields:{a:2,b:1}});
  assert.deepEqual(saved.at(-1).record,{...record,body:'My text',title:'Renamed elsewhere',fields:{a:2,b:2},revision:'r2'});
  assert.deepEqual(theirs,{title:'Document',fields:{a:2,b:1},revision:'base'});
  // A view that is not drawn again needs them after the save.
  assert.deepEqual(given,theirs);
  assert.equal(JSON.stringify(notifications).includes('theirs'),false);assert.equal(queue.entries.size,0);
});// An editor that shows `record`: it reads the saved record again for each edit, as the card and document editors do.
const editor=(queue,saved)=>{const shown=editorShown(queue,url),changed=queue.changed;queue.changed=()=>{changed();shown.watch();};
  return {shown,edit:(changes,from=saved.at(-1).record)=>queue.enqueue(url,from,changes,{shown:shown.old(changes)})};};
test("an editor's edit of a value that another writer replaced goes to review, and its other edits save",async t=>{
  const {queue,saved,notifications}=setup(t),remote={now:{...base,body:'Their text',revision:'remote'}},requests=refuseOld(queue,remote),{shown,edit}=editor(queue,saved);
  await edit({title:'Mine'},base);
  const fresh=saved.at(-1).record;assert.equal(fresh.body,'Their text');assert.equal(fresh.title,'Mine');
  // A value that the other writer did not change, and this editor's own saved value: one request, no detour.
  const before=requests.length;await edit({title:'Mine again'});assert.equal(queue.entries.size,0);assert.equal(requests.length,before+1);
  // The editor still shows 'Original': the edit is merged as an edit of that text, and nothing is sent.
  const latest=saved.at(-1).record,sent=requests.length;await edit({body:'Original and more'});
  const entry=queue.entries.get(url);assert.deepEqual(entry.conflict.conflicts,[{path:'body',base:'Original',local:'Original and more',remote:'Their text'}]);
  assert.equal(remote.now.body,'Their text');assert.equal(requests.length,sent);assert.equal(entry.conflict.remote.revision,latest.revision);
  // The review is stored, and the page hears of it.
  assert.deepEqual(notifications.at(-1)[0].conflict.conflicts.map(conflict=>conflict.path),['body']);
  // After the review the editor shows its own text again.
  await queue.resolve(url,'local');assert.equal(remote.now.body,'Original and more');
  await edit({body:'Original and more words'});assert.equal(queue.entries.size,0);assert.equal(remote.now.body,'Original and more words');
});
test('an editor keeps the first value it showed through later merges, and a mark is used one time',t=>{
  const entries=new Map(),shown=editorShown({entries},url);
  const merge=theirs=>{entries.set(url,{theirs});shown.watch();entries.delete(url);shown.watch();};
  merge({body:'Original',revision:'base'});merge({body:'Second',revision:'r5'});
  assert.deepEqual(shown.old({body:'Original!',title:'New'}),{body:'Original'});
  // The queue now knows that the edit started from 'Original': the editor shows its own text.
  assert.deepEqual(shown.old({body:'Original!!'}),{});
});
test("an edit made while a merged save waits is an edit of the value the page showed",async t=>{
  // The retry after the merge fails (offline), and the page still shows the old text.
  const {queue,saved}=setup(t),remote={now:{...base,body:'Their text',revision:'remote'}},requests=refuseOld(queue,remote),online=queue.api;let offline=false;
  queue.api=async(path,request)=>{if(offline&&request)throw Error('Offline');const result=online(path,request);if(!request)offline=true;return result;};
  await queue.enqueue(url,base,{title:'Mine'});
  assert.equal(queue.entries.get(url).error,'Offline');assert.equal(queue.entries.get(url).local.body,'Their text');
  queue.api=online;await queue.enqueue(url,base,{body:'Original and more'});
  const entry=queue.entries.get(url);assert.deepEqual(entry.conflict.conflicts.map(conflict=>conflict.path),['body']);
  assert.equal(remote.now.body,'Their text');assert.equal(requests.some(body=>body.body==='Original and more'),false);
  // The other writer's text is the choice to make; the title edit is kept with either choice.
  await queue.resolve(url,'remote');assert.equal(remote.now.body,'Their text');assert.equal(remote.now.title,'Mine');assert.equal(saved.at(-1).record.body,'Their text');
});
test("an edit made while a merged save is in flight is an edit of the value the page showed",async t=>{
  const {queue}=setup(t),remote={now:{...base,body:'Their text',fields:{a:1,b:2},revision:'remote'}},requests=refuseOld(queue,remote),online=queue.api,record={...base,fields:{a:1,b:1}};
  let release,flying;const held=new Promise(resolve=>{release=resolve;}),started=new Promise(resolve=>{flying=resolve;});
  queue.api=async(path,request)=>{if(request&&requests.length===1){flying();await held;}return online(path,request);};
  const first=queue.enqueue(url,record,{title:'Mine'});await started;
  // The second request (the merged record) is on its way. The page still shows the old text and the old field b.
  const second=queue.enqueue(url,record,{body:'Original and more',fields:{a:2,b:1}});release();await first;await second;
  const entry=queue.entries.get(url);assert.deepEqual(entry.conflict.conflicts.map(conflict=>conflict.path),['body']);
  assert.equal(remote.now.body,'Their text');
  // The field that only this page changed joins the field that only the other writer changed.
  await queue.resolve(url,'local');assert.equal(remote.now.body,'Original and more');assert.deepEqual(remote.now.fields,{a:2,b:2});
});
test("after 'Use server edits' the page still shows its own text, and a later edit of it goes to review",async t=>{
  const {queue,saved}=setup(t),remote={now:{...base,body:'Their text',revision:'remote'}};refuseOld(queue,remote);const {edit}=editor(queue,saved);
  await edit({title:'Mine'},base);await edit({body:'Original and more'});assert.ok(queue.entries.get(url).conflict);
  await queue.resolve(url,'remote');assert.equal(queue.entries.size,0);assert.equal(remote.now.body,'Their text');
  await edit({body:'Original and more words'});
  assert.deepEqual(queue.entries.get(url).conflict.conflicts,[{path:'body',base:'Original and more',local:'Original and more words',remote:'Their text'}]);assert.equal(remote.now.body,'Their text');
  // The same holds for a value that a review merged in beside the choice.
  await queue.resolve(url,'local');assert.equal(remote.now.body,'Original and more words');
});
test("a value that an editor reads from the saved record is no edit: one request, and no review when it changes again",async t=>{
  const record={...base,estimate:1},{queue,saved}=setup(t),remote={now:{...record,estimate:2,revision:'remote'}},requests=refuseOld(queue,remote),{edit}=editor(queue,saved);
  await edit({title:'Mine'},record);assert.equal(saved.at(-1).record.estimate,2);
  // The card editor reads the estimate from the saved card, so it lists the merged value as a change.
  const before=requests.length;await edit({title:'Mine again',estimate:2});assert.equal(requests.length,before+1);assert.equal(queue.entries.size,0);
  const mine=saved.at(-1).record;remote.now={...remote.now,estimate:3,revision:'elsewhere'};
  await edit({title:'Mine once more',estimate:2},mine);
  assert.equal(queue.entries.size,0);assert.equal(remote.now.estimate,3);assert.equal(remote.now.title,'Mine once more');
});
test("an edit that merges with another writer's part of a value leaves the page with its old part, and an edit of that part goes to review",async t=>{
  const record={...base,fields:{a:1,b:1}},{queue,saved}=setup(t),remote={now:{...record,fields:{a:1,b:2},revision:'remote'}};refuseOld(queue,remote);const {edit}=editor(queue,saved);
  await edit({title:'Mine'},record);
  // The page shows b as 1. It changes a: both parts are kept, with no review.
  await edit({fields:{a:2,b:1}});assert.equal(queue.entries.size,0);assert.deepEqual(remote.now.fields,{a:2,b:2});
  // The page still shows b as 1, and now changes it.
  await edit({fields:{a:2,b:9}});
  assert.deepEqual(queue.entries.get(url).conflict.conflicts,[{path:'fields.b',base:1,local:9,remote:2}]);assert.deepEqual(remote.now.fields,{a:2,b:2});
});
// A request that the test holds until it lets it go: `hold(n)` holds the nth PATCH and resolves when it starts.
const holding=(queue,requests)=>{const online=queue.api,waits=new Map();queue.api=async(path,request)=>{const wait=request&&waits.get(requests.length+1);if(wait){wait.started();await wait.held;}return online(path,request);};
  return n=>{const wait={};wait.held=new Promise(resolve=>{wait.release=resolve;});const started=new Promise(resolve=>{wait.started=resolve;});waits.set(n,wait);return {started,release:wait.release};};};
test('a review that waits lists every value that both writers changed, also one edited while it waits',async t=>{
  const {queue,notifications}=setup(t),remote={now:{...base,title:'Their name',body:'Their text',revision:'remote'}};refuseOld(queue,remote);
  await queue.enqueue(url,base,{body:'My text'});
  assert.deepEqual(queue.entries.get(url).conflict.conflicts.map(conflict=>conflict.path),['body']);
  // The page still shows the old name, and the user changes it and the text again before the review.
  await queue.enqueue(url,base,{title:'My name',body:'My text, longer'});
  assert.deepEqual(queue.entries.get(url).conflict.conflicts,[{path:'body',base:'Original',local:'My text, longer',remote:'Their text'},{path:'title',base:'Document',local:'My name',remote:'Their name'}]);
  assert.equal(notifications.at(-1)[0].conflict.conflicts.length,2);
  await queue.resolve(url,'remote');assert.deepEqual([remote.now.title,remote.now.body],['Their name','Their text']);
});
test("a review found while an edit of an old value waits asks one time, from the value the page showed",async t=>{
  const {queue}=setup(t),remote={now:{...base,body:'Their text',revision:'remote'}},requests=refuseOld(queue,remote),hold=holding(queue,requests),retry=hold(2);
  const first=queue.enqueue(url,base,{title:'Mine'});await retry.started;
  // The merged record is on its way. The page edits the old text, and the other writer saves the text again.
  const second=queue.enqueue(url,base,{body:'Original and more'});remote.now={...remote.now,body:'Their second text',revision:'again'};retry.release();await first;await second;
  const question=[{path:'body',base:'Original',local:'Original and more',remote:'Their second text'}];
  assert.deepEqual(queue.entries.get(url).conflict.conflicts,question);
  // The review keeps where the edit started: a later edit of the name lists the same question.
  await queue.enqueue(url,base,{title:'Mine again'});assert.deepEqual(queue.entries.get(url).conflict.conflicts,question);
  await queue.resolve(url,'local');assert.equal(queue.entries.size,0);assert.deepEqual([remote.now.title,remote.now.body],['Mine again','Original and more']);
});
test("when the page shows a merged record, only an editor that was open before keeps its marks",async t=>{
  const record={...base,comments:[]},their={id:'a',text:'Their comment'},{queue,saved}=setup(t),remote={now:{...record,body:'Their text',comments:[their],revision:'remote'}},requests=refuseOld(queue,remote),hold=holding(queue,requests);
  const open=editor(queue,saved),retry=hold(2),last=hold(3);
  const first=open.edit({title:'Mine'},record);await retry.started;
  // An editor that opens now is drawn from the old record: it takes the marks at its start.
  const early=editorShown(queue,url);
  // A second edit joins the save in flight. When that save lands, the page gets the merged record while the queue still works.
  const second=open.edit({title:'Mine again'},record);retry.release();await last.started;
  const page=saved.at(-1).record;assert.deepEqual(page.comments,[their]);assert.equal(page.body,'Their text');assert.ok(queue.entries.has(url));
  // A list that shows their comment deletes it: that is no edit of the old, empty list.
  const third=queue.enqueue(url,page,{comments:[]});const late=editorShown(queue,url);last.release();await first;await second;await third;
  assert.equal(queue.entries.size,0);assert.deepEqual(remote.now.comments,[]);assert.equal(remote.now.body,'Their text');
  // An editor drawn from the merged record has no marks. The one that was open before still shows the old text.
  assert.deepEqual(late.old({body:'Their text and more'}),{});assert.deepEqual(open.shown.old({body:'Original and more'}),{body:'Original'});
  assert.deepEqual(early.old({body:'Original and more'}),{body:'Original'});
});
test("an editor's own mark wins over the queue's, and an edit that used a mark leaves none behind",async t=>{
  const {queue,saved}=setup(t),remote={now:{...base,body:'Their text',revision:'remote'}};refuseOld(queue,remote);const {edit}=editor(queue,saved),online=queue.api;
  await edit({title:'Mine'},base);
  // The editor shows 'Original'; the record that the page holds has 'Their text'. The text changes again, and the retry fails.
  remote.now={...remote.now,body:'Their second text',revision:'again'};let offline=false;
  queue.api=async(path,request)=>{if(offline&&request)throw Error('Offline');const result=online(path,request);if(!request)offline=true;return result;};
  await edit({title:'Mine again'});assert.equal(queue.entries.get(url).error,'Offline');
  queue.api=online;await edit({body:'Original and more'});
  assert.deepEqual(queue.entries.get(url).conflict.conflicts,[{path:'body',base:'Original',local:'Original and more',remote:'Their second text'}]);
  await queue.resolve(url,'local');assert.equal(remote.now.body,'Original and more');
  await edit({body:'Original and more words'});assert.equal(queue.entries.size,0);assert.equal(remote.now.body,'Original and more words');
});
test('a mark for a value that the page did not have is stored with the edit, and a board gets no marks',async t=>{
  const {queue,storage}=setup(t),remote={now:{...base,due:'2027-01-01',revision:'remote'}},requests=refuseOld(queue,remote),retry=holding(queue,requests)(2);
  const first=queue.enqueue(url,base,{title:'Mine'});await retry.started;
  // The page shows no date and sets one while the merged save is in flight: a reload must not lose where the edit started.
  const second=queue.enqueue(url,base,{due:'2027-02-02'});
  assert.deepEqual(JSON.parse(storage.getItem(queue.key()))[0].old,{due:[{held:'2027-01-01',shown:null}]});
  retry.release();await first;await second;
  assert.deepEqual(queue.entries.get(url).conflict.conflicts,[{path:'due',base:null,local:'2027-02-02',remote:'2027-01-01'}]);
  const board={url:'/api/projects/p/boards/b',local:{title:'Board'}};queue.took(board,{title:'Theirs'});assert.equal(board.theirs,undefined);
});
test("a discarded draft gives the page the record that the file had",async t=>{
  const {queue,saved}=setup(t),remote={now:{...base,body:'Their text',revision:'remote'}};refuseOld(queue,remote);const {edit}=editor(queue,saved);
  await edit({title:'Mine'},base);const latest=saved.at(-1).record;
  await edit({body:'Original and more'});assert.ok(queue.entries.get(url).conflict);
  let count=saved.length;queue.discard(url);assert.equal(saved.length,count+1);assert.deepEqual(saved.at(-1).record,latest);assert.equal(queue.entries.size,0);
  assert.deepEqual(JSON.parse(localStorage.getItem(queue.key())),[]);
  // A draft that the server refused goes back to the record from before the edit.
  queue.api=async()=>{throw Object.assign(Error('Too long'),{status:422});};
  await queue.enqueue(url,latest,{title:'x'.repeat(400)});assert.ok(queue.entries.get(url).blocked);
  count=saved.length;queue.discard(url);assert.equal(saved.length,count+1);assert.deepEqual(saved.at(-1).record,latest);
  // Nothing to give when there is no draft.
  queue.discard(url);assert.equal(saved.length,count+1);
});
test("an edit of an old value made while another review waits joins that review, from the value the page showed",async t=>{
  const {queue,saved}=setup(t),remote={now:{...base,body:'Their text',revision:'remote'}};refuseOld(queue,remote);const {edit}=editor(queue,saved);
  await edit({title:'Mine'},base);
  // The other writer changes the name too: the next name from this page waits for a review.
  remote.now={...remote.now,title:'Their name',revision:'again'};await edit({title:'Mine again'});
  assert.deepEqual(queue.entries.get(url).conflict.conflicts.map(conflict=>conflict.path),['title']);
  // The page still shows the old text, and edits it before the review.
  await edit({body:'Original and more'});
  assert.deepEqual(queue.entries.get(url).conflict.conflicts,[{path:'body',base:'Original',local:'Original and more',remote:'Their text'},{path:'title',base:'Mine',local:'Mine again',remote:'Their name'}]);
  // One choice answers both, and nothing asks again.
  await queue.resolve(url,'remote');assert.equal(queue.entries.size,0);assert.deepEqual([remote.now.title,remote.now.body],['Their name','Their text']);
});
// The merged record is on its way (the second request waits), and the page still shows `record`.
const flying=(t,record,theirs)=>{const {queue,saved}=setup(t),remote={now:{...record,...theirs,revision:'remote'}},requests=refuseOld(queue,remote),retry=holding(queue,requests)(2),{edit}=editor(queue,saved);
  const first=edit({title:'Mine'},record);return {queue,saved,remote,requests,retry,edit,first};};
test("a merged save that a newer edit follows gives the page what the merge replaced",async t=>{
  const {queue,retry,edit,first}=flying(t,base,{body:'Their text'}),keep=queue.saved,given=[];queue.saved=(path,value,marks)=>{keep(path,value);given.push(marks?.body);};
  await retry.started;const second=edit({title:'Mine again'},base);retry.release();await first;await second;
  assert.deepEqual(given,['Original',undefined]);
});
test("an editor that opens while a merged save is in flight shows the edit, and for the rest what the queue's marks say",async t=>{
  const {queue,remote,retry,first}=flying(t,{...base,priority:'low'},{body:'Their text',priority:'high'});await retry.started;
  const opened=queue.coming(url),marks=editorShown(queue,url),typed={priority:'medium'};
  assert.deepEqual([opened.title,opened.body,opened.priority],['Mine','Original','low']);
  // An edit from what the editor shows is never dropped: both writers changed this value, so it goes to review.
  const second=queue.enqueue(url,opened,typed,{shown:marks.old(typed)});retry.release();await first;await second;
  assert.deepEqual(queue.entries.get(url)?.conflict?.conflicts,[{path:'priority',base:'low',local:'medium',remote:'high'}]);
  assert.equal(queue.coming(url),undefined);assert.equal(remote.now.title,'Mine');
});
test("'Use server edits' after an edit made while a merged save was in flight takes the other writer's text",async t=>{
  const {queue,remote,retry,edit,first}=flying(t,{...base,fields:{a:1,b:1}},{body:'Their text',fields:{a:1,b:2}});await retry.started;
  const second=edit({body:'Original and more'},base);retry.release();await first;await second;
  assert.deepEqual(queue.entries.get(url)?.conflict?.conflicts,[{path:'body',base:'Original',local:'Original and more',remote:'Their text'}]);
  await queue.resolve(url,'remote');assert.equal(queue.entries.size,0);assert.deepEqual([remote.now.title,remote.now.body],['Mine','Their text']);
});
test("an edit undone while a merged save is in flight leaves the page with its old text, and a later edit of it goes to review",async t=>{
  const {queue,saved,remote,requests,retry,edit,first}=flying(t,base,{body:'Their text'});await retry.started;
  // The user types in the old text and takes it back: the file keeps the other writer's text.
  const typed=edit({body:'Original!'},base),undone=edit({body:'Original'},base);retry.release();await first;await typed;await undone;
  assert.equal(queue.entries.size,0);assert.equal(remote.now.body,'Their text');
  // The editor still shows 'Original'.
  const sent=requests.length;await edit({body:'Original more'});
  assert.deepEqual(queue.entries.get(url)?.conflict?.conflicts,[{path:'body',base:'Original',local:'Original more',remote:'Their text'}]);
  assert.equal(requests.length,sent);assert.equal(saved.at(-1).record.body,'Their text');
});
test("an edit of one part made while a merged save is in flight keeps the other writer's part, and an edit of that part goes to review",async t=>{
  const record={...base,fields:{a:1,b:1}},{queue,remote,requests,retry,edit,first}=flying(t,record,{fields:{a:1,b:2}});await retry.started;
  const second=edit({fields:{a:2,b:1}},record);retry.release();await first;await second;
  assert.equal(queue.entries.size,0);assert.deepEqual(remote.now.fields,{a:2,b:2});
  // The editor still shows b as 1.
  const sent=requests.length;await edit({fields:{a:2,b:9}});
  assert.deepEqual(queue.entries.get(url)?.conflict?.conflicts,[{path:'fields.b',base:1,local:9,remote:2}]);assert.equal(requests.length,sent);
});
test("a review lists only the parts that the page edited, also when the other writer changes another part again",async t=>{
  const record={...base,fields:{a:'a0',b:'b0'}},{queue,remote,retry,edit,first}=flying(t,record,{fields:{a:'a1',b:'b1'}});await retry.started;
  remote.now={...remote.now,fields:{a:'a1',b:'b2'},revision:'again'};
  const second=edit({fields:{a:'a9',b:'b0'}},record);retry.release();await first;await second;
  assert.deepEqual(queue.entries.get(url)?.conflict?.conflicts,[{path:'fields.a',base:'a0',local:'a9',remote:'a1'}]);
  await queue.resolve(url,'local');assert.deepEqual(remote.now.fields,{a:'a9',b:'b2'});
});
test("each part of a value that the page edits from an old value joins the review",async t=>{
  const record={...base,fields:{a:'a0',b:'b0'}},{queue,retry,edit,first}=flying(t,record,{fields:{a:'a1',b:'b1'}});await retry.started;
  const second=edit({fields:{a:'a9',b:'b0'}},record),third=edit({fields:{a:'a9',b:'b9'}},record);retry.release();await first;await second;await third;
  assert.deepEqual(queue.entries.get(url)?.conflict?.conflicts,[{path:'fields.a',base:'a0',local:'a9',remote:'a1'},{path:'fields.b',base:'b0',local:'b9',remote:'b1'}]);
});
// The first edit merges with the other writer's change, and the merged save fails (offline): it waits. The page shows `record` with its edit.
const waiting=async(t,record,theirs,changes)=>{const {queue,saved}=setup(t),remote={now:{...record,...theirs,revision:'remote'}},requests=refuseOld(queue,remote),online=queue.api,{shown,edit}=editor(queue,saved);let offline=false;
  queue.api=async(path,request)=>{if(offline&&request)throw Error('Offline');const result=online(path,request);if(!request)offline=true;return result;};
  await edit(changes,record);assert.equal(queue.entries.get(url).error,'Offline');queue.api=online;return {queue,remote,requests,shown,edit};};
test("an edit undone before its delayed save leaves the page with its old text, and a later edit of it goes to review",async t=>{
  const {queue,remote,requests,shown,edit}=await waiting(t,base,{body:'Their text'},{title:'Mine'}),type=body=>queue.enqueue(url,base,{body},{delay:5,shown:shown.old({body})});
  // The document editor waits a moment before a save: the user types in the old text and takes it back in that time.
  const typed=type('Original!'),undone=type('Original');await typed;await undone;
  assert.equal(queue.entries.size,0);assert.deepEqual([remote.now.title,remote.now.body],['Mine','Their text']);
  // The editor still shows 'Original'.
  const sent=requests.length;await edit({body:'Original more'});
  assert.deepEqual(queue.entries.get(url)?.conflict?.conflicts,[{path:'body',base:'Original',local:'Original more',remote:'Their text'}]);assert.equal(requests.length,sent);
});
test("the page's own unsaved part of a list holds when its next edit starts from a list that a merge replaced",async t=>{
  const comment=id=>({id,text:id}),record={...base,comments:[]},{queue,remote,edit}=await waiting(t,record,{comments:[comment('theirs')]},{comments:[comment('mine1')]});
  // The page shows only its own comment, and adds one more.
  await edit({comments:[comment('mine1'),comment('mine2')]},record);
  assert.equal(queue.entries.size,0);assert.deepEqual(remote.now.comments.map(item=>item.id).sort(),['mine1','mine2','theirs']);
});
test("the page's own unsaved part holds when its edit of another part goes to review",async t=>{
  const record={...base,fields:{a:'a0',b:'b0'}},{queue,remote,edit}=await waiting(t,record,{fields:{a:'a0',b:'b1'}},{fields:{a:'a9',b:'b0'}});
  await edit({fields:{a:'a9',b:'b9'}},record);
  assert.deepEqual(queue.entries.get(url)?.conflict?.conflicts,[{path:'fields.b',base:'b0',local:'b9',remote:'b1'}]);
  await queue.resolve(url,'remote');assert.equal(queue.entries.size,0);assert.deepEqual(remote.now.fields,{a:'a9',b:'b1'});
});
test("a value that the server changes in its answer is not another writer's: a later edit of it saves with no review",async t=>{
  const {queue,saved,requests}=setup(t),{edit}=editor(queue,saved);let release;const held=new Promise(resolve=>{release=resolve;});
  queue.api=async(_url,request)=>{requests.push(request);if(requests.length===1)await held;return {...request.body,title:request.body.title.trim(),revision:`r${requests.length}`};};
  // The server takes the space off the name while a newer edit waits.
  const first=edit({title:'Mine '},base),second=edit({body:'More'},base);release();await first;await second;
  assert.equal(queue.entries.size,0);assert.equal(saved.at(-1).record.title,'Mine');
  await edit({title:'Mine 2'});assert.equal(queue.entries.size,0);assert.equal(saved.at(-1).record.title,'Mine 2');
});
test("a review that the page's own edit answers goes on with no review, and the page keeps its mark",async t=>{
  const {queue,saved}=setup(t),remote={now:{...base,body:'Their text',revision:'remote'}},requests=refuseOld(queue,remote),{edit}=editor(queue,saved);
  await edit({body:'My text'},base);assert.equal(queue.entries.get(url).conflict.conflicts.length,1);
  // The user puts the old text back: there is no question left, and the file keeps the other writer's text.
  await edit({body:'Original'},base);
  assert.equal(queue.entries.size,0);assert.equal(remote.now.body,'Their text');
  // The editor still shows 'Original'.
  const sent=requests.length;await edit({body:'Original more'});
  assert.deepEqual(queue.entries.get(url)?.conflict?.conflicts,[{path:'body',base:'Original',local:'Original more',remote:'Their text'}]);assert.equal(requests.length,sent);
});
// The server takes each request when it comes. The answer to save number `n` waits for `release`.
const slowAnswer=(queue,requests,n=1)=>{const online=queue.api;let release;const held=new Promise(resolve=>{release=resolve;});
  queue.api=async(path,request)=>{const answer=online(path,request).then(value=>({value}),error=>({error}));if(request&&requests.length===n)await held;const {value,error}=await answer;if(error)throw error;return value;};return release;};
test("a draft discarded while its save is in flight does not take a newer edit with it",async t=>{
  const {queue}=setup(t),remote={now:{...base}},requests=refuseOld(queue,remote),release=slowAnswer(queue,requests);
  const first=queue.enqueue(url,base,{body:'Draft'});queue.discard(url);
  // The file already has the draft. A new edit of the old text meets it: a review.
  await queue.enqueue(url,base,{body:'New edit'});
  const question=[{path:'body',base:'Original',local:'New edit',remote:'Draft'}];assert.deepEqual(queue.entries.get(url)?.conflict?.conflicts,question);
  release();await first;
  assert.deepEqual(queue.entries.get(url)?.conflict?.conflicts,question);
  await queue.resolve(url,'local');assert.equal(queue.entries.size,0);assert.equal(remote.now.body,'New edit');
});
test("a draft discarded while its save is in flight gives the page the file's record, not the discarded text",async t=>{
  const {queue,saved}=setup(t),remote={now:{...base}},requests=refuseOld(queue,remote),release=slowAnswer(queue,requests);
  const first=queue.enqueue(url,base,{body:'Draft 1'}),second=queue.enqueue(url,base,{body:'Draft 2'});
  queue.discard(url);release();await first;await second;
  assert.equal(queue.entries.size,0);assert.equal(saved.at(-1).record.body,'Draft 1');assert.deepEqual([remote.now.body,requests.length],['Draft 1',1]);
});
test("a discarded draft is not sent again when the server refuses its save in flight",async t=>{
  const {queue}=setup(t),remote={now:{...base,title:'Their name',revision:'remote'}},requests=refuseOld(queue,remote),release=slowAnswer(queue,requests);
  const first=queue.enqueue(url,base,{body:'Draft'});queue.discard(url);
  // A newer edit waits for a review, so the queue holds an entry for this document again.
  await queue.enqueue(url,base,{title:'Mine'});assert.ok(queue.entries.get(url)?.conflict);
  release();await first;
  assert.deepEqual([remote.now.body,requests.length],['Original',2]);assert.deepEqual(queue.entries.get(url)?.conflict?.conflicts.map(conflict=>conflict.path),['title']);
});
// A table document. `cells` are [row, column, value]; the grid's copy is the workbook that the grid shows.
const sheet=(...cells)=>{const table=blankTable('d'),data=table.workbook.sheets['sheet-1'].cellData;for(const [row,column,v] of cells)(data[row]||={})[column]={v,t:1};return table;};
const cellValues=table=>Object.entries(table.workbook.sheets['sheet-1'].cellData).flatMap(([row,cells])=>Object.entries(cells).map(([column,cell])=>`${row}.${column}=${cell.v}`));
const tableRecord={id:'d',title:'Table',document_type:'table',revision:'base'};
// The server keeps a workbook that a request does not name.
const keepsWorkbook=(queue,remote,requests=[])=>{queue.api=async(_url,request)=>{if(!request)return structuredClone(remote.now);requests.push(request.body);if(request.body.revision!==remote.now.revision)throw Object.assign(Error('Conflict'),{status:409});remote.now={...remote.now,...request.body,revision:`r${requests.length}`};return structuredClone(remote.now);};return requests;};
test("a grid's edit joins a cell that the page's record got from another writer",async t=>{
  // A save of Move or Properties gave the page the file's record, and the grid still shows the old workbook.
  const {queue}=setup(t),remote={now:{...tableRecord,table:sheet([0,0,'Theirs']),revision:'theirs'}},requests=refuseOld(queue,remote);
  await queue.enqueue(url,...tableEdit(structuredClone(remote.now),sheet([1,1,'Mine']),sheet()));
  assert.deepEqual([cellValues(remote.now.table),requests.length,queue.entries.size],[['0.0=Theirs','1.1=Mine'],1,0]);
});
test("a grid's edit of a record with no workbook is joined with the file's workbook",async t=>{
  // A refresh gives the page a record with no workbook, also when another writer changed the workbook.
  const {queue}=setup(t),remote={now:{...tableRecord,table:sheet([0,0,'Theirs']),revision:'theirs'}},requests=refuseOld(queue,remote),{table:_,...record}=remote.now;
  await queue.enqueue(url,...tableEdit(record,sheet([1,1,'Mine']),sheet()));
  assert.deepEqual([cellValues(remote.now.table),queue.entries.size],[['0.0=Theirs','1.1=Mine'],0]);
  // The same, when the file's workbook is the grid's one.
  remote.now={...tableRecord,table:sheet(),revision:'same'};
  await queue.enqueue(url,...tableEdit({...tableRecord,revision:'same'},sheet([1,1,'Mine']),sheet()));
  assert.deepEqual([cellValues(remote.now.table),queue.entries.size],[['1.1=Mine'],0]);
});
test("a grid's edit of a cell that another writer changed too goes to review",async t=>{
  const {queue}=setup(t),remote={now:{...tableRecord,table:sheet([0,0,'Theirs']),revision:'theirs'}},requests=refuseOld(queue,remote);
  await queue.enqueue(url,...tableEdit(structuredClone(remote.now),sheet([0,0,'Mine']),sheet([0,0,'Old'])));
  assert.deepEqual(queue.entries.get(url)?.conflict?.conflicts.map(({path,base,local,remote})=>[path,base,local,remote]),[['table.workbook.sheets.sheet-1.cellData.0.0.v','Old','Mine','Theirs']]);
  assert.deepEqual([cellValues(remote.now.table),requests.length],[['0.0=Theirs'],0]);
});
test("a grid's edit of the workbook that the page's record holds is sent as it is",()=>{
  // No merge then: a merge of a large workbook takes a part of a second.
  const record={...tableRecord,table:sheet([0,0,'Saved'])},edit=sheet([0,0,'Saved'],[1,1,'Mine']);
  for(const seen of [record.table,sheet([0,0,'Saved'])])assert.deepEqual(tableEdit(record,edit,seen),[record,{table:edit},{}]);
});
test("a packed board draft that is discarded while the queue reads its board is not sent",async t=>{
  const {queue,storage}=setup(t),boardURL='/api/projects/p/boards/b';
  const node={id:'a',type:'note',x:0,y:0,w:100,h:100,text:'Original'},old={id:'b',revision:'base',nodes:[node],edges:[]},local={...old,nodes:[{...node,text:'Edited'}]};
  queue.entries.set(boardURL,{url:boardURL,base:old,local,generation:1});queue.persist();
  const packed=JSON.parse(storage.getItem(queue.key()))[0];assert.equal(packed.packedBoard,true);queue.entries.set(boardURL,packed);
  const requests=[];let release;const held=new Promise(resolve=>{release=resolve;});
  queue.api=async(_url,request)=>{if(!request){await held;return structuredClone(old);}requests.push(request.body);return {...old,revision:'saved'};};
  const sent=queue.run(packed);queue.discard(boardURL);release();await sent;
  assert.deepEqual([requests.length,queue.entries.size],[0,0]);
});
// A rename that waits (the server is out of reach) holds the newest revision and no workbook.
const renameWaits=async(queue,remote)=>{const {table:_,...record}=remote.now,online=queue.api;queue.api=async()=>{throw new Error('Offline');};await queue.enqueue(url,record,{title:'Renamed'});return {record:{...record,title:'Renamed'},online};};
test("a grid's edit of a record with no workbook, while a rename waits, is joined with the file's workbook",async t=>{
  const {queue}=setup(t),remote={now:{...tableRecord,table:sheet([0,0,'Theirs']),revision:'theirs'}};keepsWorkbook(queue,remote);
  const {record,online}=await renameWaits(queue,remote);
  queue.api=online;await queue.enqueue(url,...tableEdit(record,sheet([1,1,'Mine']),sheet()));
  assert.deepEqual([cellValues(remote.now.table),remote.now.title,queue.entries.size],[['0.0=Theirs','1.1=Mine'],'Renamed',0]);
});
test("a grid's edit while a rename waits keeps what the grid showed when the read of the file fails",async t=>{
  const {queue,storage}=setup(t),remote={now:{...tableRecord,table:sheet([0,0,'Theirs']),revision:'theirs'}};keepsWorkbook(queue,remote);
  const {record,online}=await renameWaits(queue,remote);
  await queue.enqueue(url,...tableEdit(record,sheet([1,1,'Mine']),sheet()));
  // The stored draft has the error too: the page hears of it.
  assert.deepEqual([queue.entries.get(url).error,JSON.parse(storage.getItem(queue.key()))[0].error,queue.entries.get(url).blocked],['Offline','Offline',false]);
  queue.api=online;await queue.run(queue.entries.get(url));
  assert.deepEqual([cellValues(remote.now.table),remote.now.title,queue.entries.size],[['0.0=Theirs','1.1=Mine'],'Renamed',0]);
});
test("a grid's edit while a rename waits stops when the server refuses the read of the file",async t=>{
  // As for a refused save: the queue does not ask again every four seconds.
  const {queue}=setup(t),remote={now:{...tableRecord,table:sheet([0,0,'Theirs']),revision:'theirs'}};keepsWorkbook(queue,remote);
  const {record}=await renameWaits(queue,remote);let reads=0,status=500;
  queue.api=async(_url,request)=>{if(!request)reads++;throw Object.assign(Error('Refused'),{status});};
  // A server fault is not a refusal: the queue tries again.
  await queue.enqueue(url,...tableEdit(record,sheet([1,1,'Mine']),sheet()));assert.equal(queue.entries.get(url).blocked,false);
  status=404;queue.retry();await queue.entries.get(url).promise;queue.retry();await queue.entries.get(url).promise;
  assert.deepEqual([reads,queue.entries.get(url).blocked,queue.entries.get(url).error],[2,true,'Refused']);
});
test("a grid's edit while a rename waits, whose read of the file finds an ended session, is joined after the sign-in",async t=>{
  const {queue}=setup(t),remote={now:{...tableRecord,table:sheet([0,0,'Theirs']),revision:'theirs'}};keepsWorkbook(queue,remote);queue.namespace='me';
  const {record,online}=await renameWaits(queue,remote);let calls=0;
  queue.api=async()=>{calls++;throw Object.assign(Error('Please sign in to continue.'),{status:401});};
  await queue.enqueue(url,...tableEdit(record,sheet([1,1,'Mine']),sheet()));queue.retry();
  assert.deepEqual([calls,queue.entries.get(url).blocked,queue.entries.get(url).signIn],[1,true,true]);
  // The page starts again after the sign-in: the stored edit still knows what the grid showed.
  queue.entries.clear();queue.api=online;queue.load('me');await Promise.all([...queue.entries.values()].map(entry=>entry.promise));
  assert.deepEqual([cellValues(remote.now.table),remote.now.title,queue.entries.size],[['0.0=Theirs','1.1=Mine'],'Renamed',0]);
});
test("an edit of old text that is stored when the page closes goes to review at the next start",async t=>{
  // The page's record has the other writer's text (a merged save), and the editor still shows 'Original'.
  const {queue,saved}=setup(t),remote={now:{...base,body:'Their text',revision:'theirs'}},requests=refuseOld(queue,remote);queue.namespace='me';
  void queue.enqueue(url,remote.now,{body:'Original and more'},{delay:250,shown:{body:'Original'}});
  // The page goes before the delay ends (`pagehide` in project-documents.js): only this browser's storage has the edit.
  clearTimeout(queue.deferred.get(url).timer);queue.deferred.clear();queue.entries.clear();
  queue.load('me');await queue.entries.get(url).promise;
  assert.deepEqual(queue.entries.get(url).conflict?.conflicts,[{path:'body',base:'Original',local:'Original and more',remote:'Their text'}]);
  assert.deepEqual([requests.length,saved.length,remote.now.body],[0,0,'Their text']);
});
test("a grid's edit after a rename that waits for a review, when the page has the workbook again, adds no review of the workbook",async t=>{
  // On the offline copy a table document has no workbook. The rename keeps that base, and then the page gets the file's record.
  const {queue}=setup(t),remote={now:{...tableRecord,title:'Theirs',table:sheet([0,0,'Theirs']),revision:'theirs'}};keepsWorkbook(queue,remote);
  await queue.enqueue(url,tableRecord,{title:'Mine'});const renamed={path:'title',base:'Table',local:'Mine',remote:'Theirs'};
  assert.deepEqual(queue.entries.get(url).conflict?.conflicts,[renamed]);
  const table=sheet([0,0,'Theirs']);await queue.enqueue(url,...tableEdit({...tableRecord,title:'Mine',table},sheet([0,0,'Theirs'],[1,1,'Mine']),table));
  assert.deepEqual(queue.entries.get(url).conflict?.conflicts,[renamed]);
  await queue.resolve(url,'remote');assert.deepEqual([remote.now.title,cellValues(remote.now.table),queue.entries.size],['Theirs',['0.0=Theirs','1.1=Mine'],0]);
});
test("a delayed save is sent at its time after the queue reads its drafts again",async t=>{
  // A new sign-in reads the stored drafts again, and the queue then holds new objects.
  const {queue,requests}=setup(t),pending=queue.enqueue(url,base,{body:'Draft'},{delay:5});
  queue.load(queue.namespace);await pending;
  assert.deepEqual([requests.map(({request})=>request.body.body),queue.entries.size],[['Draft'],0]);
});
test("a grid's edit of a cell that another writer changed too, while a rename waits, goes to review for that cell",async t=>{
  const {queue}=setup(t),remote={now:{...tableRecord,table:sheet([0,0,'Theirs']),revision:'theirs'}},requests=keepsWorkbook(queue,remote);
  const {record,online}=await renameWaits(queue,remote);
  queue.api=online;await queue.enqueue(url,...tableEdit(record,sheet([0,0,'Mine']),sheet([0,0,'Old'])));
  const review=queue.entries.get(url)?.conflict;
  assert.deepEqual(review?.conflicts.map(conflict=>conflict.path),['table.workbook.sheets.sheet-1.cellData.0.0.v']);
  assert.deepEqual([cellValues(review.remote.table),cellValues(remote.now.table),requests.length],[['0.0=Theirs'],['0.0=Theirs'],0]);
});
test("a board draft that is discarded while its review reads the board is not sent after a new edit",async t=>{
  const {queue,storage}=setup(t),boardURL='/api/projects/p/boards/b';
  const node={id:'a',type:'note',x:0,y:0,w:100,h:100,text:'Original'},old={id:'b',revision:'base',nodes:[node],edges:[]},local={...old,nodes:[{...node,text:'Edited'}]},theirs={...old,revision:'theirs',nodes:[{...node,text:'Theirs'}]};
  queue.entries.set(boardURL,{url:boardURL,base:old,local,generation:1,conflict:{remote:theirs,conflicts:[{path:'nodes.a.text',base:'Original',local:'Edited',remote:'Theirs'}]}});queue.persist();
  const packed=JSON.parse(storage.getItem(queue.key()))[0];assert.equal(packed.packedBoard,true);queue.entries.set(boardURL,packed);
  const requests=[];let release;const held=new Promise(resolve=>{release=resolve;});
  queue.api=async(_url,request)=>{if(!request){await held;return structuredClone(theirs);}requests.push(request.body);throw new Error('Offline');};
  const resolved=queue.resolve(boardURL,'local');queue.discard(boardURL);
  await queue.enqueue(boardURL,theirs,{nodes:[{...node,text:'New'}]});
  release();await resolved;
  assert.equal(requests.length,1);
});
test("a grid's edit of a record with no workbook, while a rename is in flight, is joined with the file's workbook",async t=>{
  const {queue}=setup(t),remote={now:{...tableRecord,table:sheet([0,0,'Theirs']),revision:'theirs'}},requests=keepsWorkbook(queue,remote),release=slowAnswer(queue,requests),{table:_,...record}=remote.now;
  const first=queue.enqueue(url,record,{title:'Renamed'}),second=queue.enqueue(url,...tableEdit({...record,title:'Renamed'},sheet([1,1,'Mine']),sheet()));
  release();await first;await second;
  assert.deepEqual([cellValues(remote.now.table),remote.now.title,queue.entries.size],[['0.0=Theirs','1.1=Mine'],'Renamed',0]);
});

test('an ended session holds the edit without retries, and the next start sends it',async t=>{
  const {queue,saved,intervals}=setup(t);queue.namespace='me';let calls=0;
  queue.api=async()=>{calls++;const error=Error('Please sign in to continue.');error.status=401;throw error;};
  await queue.enqueue(url,base,{body:'Kept'});intervals[0].fn();
  assert.equal(calls,1);assert.equal(queue.entries.get(url).blocked,true);
  // The page starts again after the sign-in.
  queue.entries.clear();queue.api=async(_url,request)=>({...request.body,revision:'next'});
  queue.load('me');await Promise.all([...queue.entries.values()].map(entry=>entry.promise));
  assert.equal(queue.entries.size,0);assert.equal(saved.at(-1).record.body,'Kept');
});
test('an edit that the server refused for another reason stays held at the next start',async t=>{
  const {queue}=setup(t);queue.namespace='me';let calls=0;
  queue.api=async()=>{calls++;const error=Error('Please sign in to continue.');error.status=401;throw error;};
  await queue.enqueue(url,base,{body:'First'});
  queue.api=async()=>{calls++;const error=Error('Gone');error.status=404;throw error;};
  await queue.enqueue(url,base,{body:'Second'});
  queue.entries.clear();queue.load('me');await Promise.all([...queue.entries.values()].map(entry=>entry.promise));
  assert.equal(calls,2);assert.equal(queue.entries.get(url).blocked,true);
});
test('a stored board edit whose board the server refuses is held, as a refused save is',async t=>{
  const {queue,storage}=setup(t),u='/api/projects/p/boards/b',old={id:'b',revision:'base',nodes:[],edges:[]},local={...old,title:'Draft'};queue.namespace='me';
  // The edit as a new start reads it from this browser's storage.
  const packed=()=>{queue.entries.set(u,{url:u,base:old,local,generation:1});queue.persist();const entry=JSON.parse(storage.getItem(queue.key()))[0];queue.entries.set(u,entry);return entry;};
  const refuse=status=>async()=>{const error=Error('Refused');error.status=status;throw error;};
  // The board is gone: no retry, so the edit does not hold an offline copy back for ever.
  let entry=packed();queue.api=refuse(404);await queue.run(entry);
  assert.equal(entry.blocked,true);assert.equal(JSON.parse(storage.getItem(queue.key()))[0].blocked,true);
  // The session ended: the start after the sign-in sends it.
  entry=packed();queue.api=refuse(401);await queue.run(entry);assert.equal(entry.blocked,true);
  queue.entries.clear();queue.api=async(_url,request)=>request?{...local,revision:'saved'}:old;
  queue.load('me');await Promise.all([...queue.entries.values()].map(e=>e.promise));
  assert.equal(queue.entries.size,0);
});
test('an edit that waited for a sign-in goes when the person is signed in again without a new start',async t=>{
  const {queue}=setup(t),u='/api/projects/p/tasks/t',old={id:'t',revision:'base',title:'Old'};queue.namespace='me';
  queue.api=async()=>{const error=Error('Please sign in to continue.');error.status=401;throw error;};
  await queue.enqueue(u,old,{title:'New'}).catch(()=>{});
  const entry=queue.entries.get(u);assert.equal(entry.blocked,true);assert.equal(entry.signIn,true);
  // Another tab signed in: the cookie is good again.
  queue.api=async()=>({...old,title:'New',revision:'saved'});
  queue.signedIn();await entry.promise;
  assert.equal(queue.entries.size,0);
});
// A save that waits for the person is under the newest record on the page (applySnapshot in app.js calls catchUp). These
// sequences come from a review of F0.25-23: in the first version, each of them lost or replaced a value without a question.
const lunch={id:'t',title:'Lunch',status:'todo',start_time:'13:00',due_time:'14:00',revision:'R1'},lunchURL='/projects/p/tasks/t';
function underRecord(t,file=lunch,check=()=>{}){
  const {queue}=setup(t),w={queue,file:structuredClone(file),n:1};
  w.write=changes=>{w.file={...w.file,...structuredClone(changes),revision:`R${++w.n}`};return structuredClone(w.file);};
  queue.api=async(_,request)=>{
    if(!request)return structuredClone(w.file);
    if(request.body.revision!==w.file.revision)throw Object.assign(Error('This file changed'),{status:409});
    check({...w.file,...request.body});
    return w.write(request.body);
  };
  w.edit=changes=>queue.enqueue(lunchURL,structuredClone(lunch),changes);
  w.draw=(record=structuredClone(w.file))=>{const entry=queue.entries.get(lunchURL);queue.catchUp(entry,record);return {...entry.local};};
  return w;
}
const refuse=(text='No')=>{throw Object.assign(Error(text),{status:422});};
test("an edit back to the value from before the review is an edit, after the page shows the other writer's value",async t=>{
  for(const order of ['one write','two writes']){
    const w=underRecord(t);
    if(order==='one write')w.write({start_time:'12:00',status:'done'});else w.write({start_time:'12:00'});
    await w.edit({start_time:'11:45'});
    if(order==='two writes')w.write({status:'done'});
    const shown=w.draw();assert.equal(shown.status,'done',order);assert.equal(shown.start_time,'11:45');
    await w.edit({status:'todo'});await w.queue.resolve(lunchURL,'local');
    assert.equal(w.queue.entries.size,0,order);assert.equal(w.file.status,'todo',order);assert.equal(w.file.start_time,'11:45');
  }
});
test('the answer to a review that the page caught up with holds for the question only',async t=>{
  for(const [choice,time] of [['local','11:45'],['remote','12:00']]){
    const w=underRecord(t);w.write({start_time:'12:00'});await w.edit({start_time:'11:45',title:'My lunch'});
    w.write({status:'done',due_time:'15:00'});w.draw();
    assert.deepEqual(w.queue.entries.get(lunchURL).conflict.conflicts.map(c=>c.path),['start_time']);
    await w.queue.resolve(lunchURL,choice);
    assert.equal(w.queue.entries.size,0);assert.deepEqual({...w.file,revision:0},{...lunch,title:'My lunch',start_time:time,status:'done',due_time:'15:00',revision:0});
  }
});
test('a comment that the person adds after the page caught up is saved',async t=>{
  const first={...lunch,comments:[{id:'c1',text:'First'}]},w=underRecord(t,first);
  w.write({title:'Their lunch'});await w.queue.enqueue(lunchURL,first,{title:'My lunch'});
  const shown=w.draw();shown.comments.push({id:'c2',text:'Second'}); // the comment panel adds it to the record of the page
  await w.queue.enqueue(lunchURL,shown,{comments:shown.comments});
  await w.queue.resolve(lunchURL,'local');
  assert.deepEqual(w.file.comments.map(c=>c.id),['c1','c2']);
});
test("a record that is older than the base of a refused save never replaces another writer's value",async t=>{
  let refused=true;
  const w=underRecord(t,lunch,()=>refused&&refuse());
  const copy=structuredClone(w.file),newest=w.write({status:'done'});
  await w.queue.enqueue(lunchURL,newest,{title:'My lunch'}); // refused, and its base is the newest record
  w.draw(copy); // the offline copy, or an answer that came late
  refused=false;await w.edit({title:'Our lunch'});
  assert.equal(w.queue.entries.size,0);assert.equal(w.file.status,'done');assert.equal(w.file.title,'Our lunch');
});
test('a refused save asks when another writer changed the same value meanwhile',async t=>{
  let refused=true;
  const w=underRecord(t,lunch,()=>refused&&refuse());
  await w.edit({start_time:'11:45'});w.write({start_time:'12:00',status:'done'});
  assert.deepEqual([w.draw().start_time,w.draw().status],['11:45','done']);
  refused=false;const entry=w.queue.entries.get(lunchURL);entry.blocked=false;await w.queue.run(entry);
  assert.deepEqual(entry.conflict.conflicts.map(c=>c.path),['start_time']);assert.equal(w.file.start_time,'12:00');
});
test('the value that the person chose in a review stays after a refusal and a redraw with the old record of the page',async t=>{
  const w=underRecord(t,lunch,card=>card.start_time>card.due_time&&refuse('The end is before the start'));
  w.write({start_time:'13:30'});await w.edit({start_time:'11:45',due_time:'12:45'});
  const shown=w.draw();await w.queue.resolve(lunchURL,'remote');
  assert.equal(w.queue.entries.get(lunchURL).blocked,true);
  w.draw(shown);await w.edit({due_time:'14:30'});
  assert.equal(w.file.start_time,'13:30');assert.equal(w.file.due_time,'14:30');
});
test('a card that waits shows the other fields of a record that the person did not change, also inside a value',async t=>{
  const w=underRecord(t,{...lunch,fields:{a:'1',b:'1'}});
  w.write({fields:{a:'2',b:'1'}});await w.queue.enqueue(lunchURL,{...lunch,fields:{a:'1',b:'1'}},{fields:{a:'3',b:'1'}});
  w.write({fields:{a:'2',b:'new'}});
  assert.deepEqual(w.draw().fields,{a:'3',b:'new'});
});
test('a question that the file no longer asks stays as the person saw it, and the other values are current',async t=>{
  // The file is back at the value from before the edit, or it has the value of the person.
  for(const time of ['13:00','11:45'])for(const late of [false,true]){
    const w=underRecord(t);w.write({start_time:'12:00'});await w.edit({start_time:'11:45'});
    const entry=w.queue.entries.get(lunchURL),name=`${time} ${late}`;
    w.write({start_time:time,status:'done'});
    if(late)w.draw(structuredClone(lunch)); // a record from before all of it
    assert.deepEqual([w.draw().status,w.draw().start_time],['done','11:45'],name);
    assert.deepEqual(entry.conflict.conflicts.map(c=>[c.path,c.remote]),[['start_time','12:00']],name);
    await w.edit({status:'todo'}); // the person saw "done"
    await w.queue.resolve(lunchURL,'local');
    if(time==='13:00'){
      assert.equal(entry.conflict.conflicts[0].remote,'13:00','the person has not seen this value');assert.equal(w.file.start_time,'13:00');
      await w.queue.resolve(lunchURL,'local');
    }
    assert.equal(w.queue.entries.size,0,name);assert.deepEqual([w.file.status,w.file.start_time],['todo','11:45'],name);
  }
});
test('the values of the file win after a question that the file no longer asks, also with an old record',async t=>{
  for(const late of [false,true]){
    const w=underRecord(t);w.write({start_time:'12:00',due_time:'15:00',priority:'high'});await w.edit({start_time:'11:45',due_time:'12:45'});
    w.draw(late?structuredClone(lunch):w.write({start_time:'13:00',status:'done'}));
    const file={...w.file};
    await w.queue.resolve(lunchURL,'remote');
    assert.equal(w.queue.entries.size,0);assert.deepEqual({...w.file,revision:0},{...file,revision:0},`late ${late}`);
  }
});
test('two questions inside one value: the one that the file takes back stays, and each answer holds',async t=>{
  const first={...lunch,fields:{size:'S',colour:'red',note:'old'}};
  for(const choice of ['local','remote']){
    const w=underRecord(t,first);w.write({fields:{size:'M',colour:'blue',note:'old'}});
    await w.queue.enqueue(lunchURL,structuredClone(first),{fields:{size:'XL',colour:'green',note:'old'}});
    w.write({fields:{size:'S',colour:'blue',note:'new'}});
    const entry=w.queue.entries.get(lunchURL);
    assert.deepEqual(w.draw().fields,{size:'XL',colour:'green',note:'new'},'the part that is not in question is current');
    assert.deepEqual(entry.conflict.conflicts.map(c=>[c.path,c.remote]),[['fields.size','M'],['fields.colour','blue']]);
    await w.queue.resolve(lunchURL,choice);
    if(choice==='local'){
      assert.deepEqual(entry.conflict.conflicts.map(c=>[c.path,c.remote]),[['fields.size','S']],'the person has not seen this value');
      await w.queue.resolve(lunchURL,'local');
    }
    assert.equal(w.queue.entries.size,0);
    assert.deepEqual(w.file.fields,choice==='local'?{size:'XL',colour:'green',note:'new'}:{size:'S',colour:'blue',note:'new'});
  }
});
test('the questions of a redraw are in the storage, so a new start of the page has them also when the file took them back',async t=>{
  const w=underRecord(t);w.write({start_time:'12:00'});await w.edit({start_time:'11:45',title:'My lunch'});
  w.write({title:'Their lunch'});w.draw();
  assert.deepEqual(JSON.parse(localStorage.getItem(w.queue.key()))[0].conflict.conflicts.map(c=>c.path),['title','start_time']);
});

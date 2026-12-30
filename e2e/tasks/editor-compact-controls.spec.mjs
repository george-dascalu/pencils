import {test,expect,useApp,onDevices} from '../fixtures.mjs';
const app=useApp(async store=>({project:await store.createProject({title:'Compact editor controls'}),task:null}));
async function seed(){return app.store.createTask(app.project.id,{title:'Compact fields',start:'2026-11-02',due:'2026-11-03',start_time:'09:00',due_time:'10:00',body:'Short description'});}
// An iPad draws this panel the same as a phone.
onDevices(['desktop','phone'],()=>{
 test('frame updates keep the rearrange checkbox beside Update frame without instructional text @gate',async({page})=>{
  const board=(await app.store.snapshot(app.project.id)).boards[0];
  await app.store.updateBoard(app.project.id,board.id,{revision:board.revision,nodes:[{id:'plan',type:'frame',projectFrame:true,text:'Project plan',x:40,y:80,w:280,h:200}],edges:[]});
  await page.goto(`${app.base}/#project/${app.project.id}/board`);await page.locator('[data-node=plan] .project-frame-update').click();
  const panel=page.getByRole('dialog',{name:'Update project frame'});await expect(panel).toBeVisible();await expect(panel).not.toContainText('Leave unchecked');
  const geometry=await panel.evaluate(el=>{const box=s=>el.querySelector(s).getBoundingClientRect().toJSON();return{check:box('#frame-relayout'),button:box('#frame-apply'),overflow:el.scrollWidth-el.clientWidth};});
  expect(geometry.check.right).toBeLessThan(geometry.button.left);expect(Math.abs((geometry.check.top+geometry.check.bottom)/2-(geometry.button.top+geometry.button.bottom)/2)).toBeLessThan(2);expect(geometry.overflow).toBeLessThanOrEqual(1);
  await panel.getByRole('button',{name:'Close frame update'}).click();await expect(panel).toHaveCount(0);
 });
});
// The scrollbar code is the same for each pointer type; the phone's card page has its own layout.
onDevices(['desktop','phone'],()=>{
test('writing areas hide inactive scrollbars and keep working scrollbars for long content @gate',async({page})=>{
 const task=await seed();await page.goto(`${app.base}/#project/${app.project.id}/list`);await page.locator(`[data-action=task-open][data-id="${task.id}"]:visible`).first().click();
 const editor=page.locator('#task-form .inline-rich');await expect(editor).toHaveAttribute('data-inert-scrollbars','x y');
 await expect(editor).toHaveCSS('scrollbar-width','none');
 // Firefox fills the lines as one paragraph, which the wider panel (F0.23-13) wraps into few lines, so the text is long enough at any width.
 await editor.fill(Array.from({length:200},(_,i)=>`Long description line ${i}`).join('\n'));
 await expect.poll(()=>editor.evaluate(el=>el.scrollHeight-el.clientHeight)).toBeGreaterThan(50);
 await expect(editor).not.toHaveAttribute('data-inert-scrollbars',/\by\b/);
 // Headless Firefox forces native bars off, including on a fresh scrollable element.
 const nativeWidth=await page.evaluate(()=>{const probe=document.createElement('div');probe.style.cssText='scrollbar-width:thin;overflow:auto;width:80px;height:40px';probe.textContent='Probe';document.body.append(probe);const width=getComputedStyle(probe).scrollbarWidth;probe.remove();return width;});
 await expect(editor).toHaveCSS('scrollbar-width',nativeWidth);
 expect(await editor.evaluate(el=>{el.scrollTop=80;return el.scrollTop;})).toBeGreaterThan(0);
});
});
// Each keystroke in the card editor restyled the whole page on iPad and phone, so a long description
// was slow to type (the 0.23.75 release found it). The bottom bar's `:root:has()` rule makes the
// browser check `:has()` rules on any change, and one of them targeted "any element" (F0.23-76).
onDevices(['ipad'],()=>test('a keystroke in the description restyles a few elements, not the page',async({page,browser,browserName})=>{
 test.skip(browserName!=='chromium','Chromium tracing counts the restyled elements');
 const task=await seed();await page.goto(`${app.base}/#project/${app.project.id}/list`);await page.locator(`[data-action=task-open][data-id="${task.id}"]:visible`).first().click();
 const editor=page.locator('#task-form .inline-rich');await editor.fill('One line');
 await browser.startTracing(page,{categories:['-*','devtools.timeline','disabled-by-default-devtools.timeline']});
 await editor.pressSequentially('abc');
 const events=JSON.parse((await browser.stopTracing()).toString()).traceEvents;
 const restyled=events.filter(e=>e.name==='UpdateLayoutTree'&&e.ph==='X').reduce((sum,e)=>sum+(e.args.elementCount||0),0);
 // Before the fix: the page three times or more.
 expect(restyled).toBeLessThan(await page.evaluate(()=>document.querySelectorAll('*').length));
}));

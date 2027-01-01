import { test, expect, useApp, onDevices } from '../fixtures.mjs';
import { reveal } from '../helpers/menu-controls.mjs';
const app=useApp(async store=>({project:await store.createProject({title:'Move times'})}));
async function open(page,device) {
 const task=await app.store.createTask(app.project.id,{title:`Review ${device}`,assignee:'George',status:'todo',priority:'high',start:'2026-11-02',due:'2026-11-02',start_time:'09:00',due_time:'11:00'});
 await page.clock.setFixedTime(new Date('2026-11-02T12:00:00'));
 await page.goto(`${app.base}/#project/${app.project.id}/calendar`);
 await (await reveal(page.locator('#calendar-mode'))).selectOption('week');
 if(await page.locator('.mobile-view-options[open]').count()) await page.getByRole('button',{name:'Close view options',exact:true}).click();
 const card=()=>page.locator(`.calendar-timed-card[data-id="${task.id}"]`);
 await card().scrollIntoViewIfNeeded();
 const saved=async()=> (await app.store.snapshot(app.project.id)).tasks.find(t=>t.id===task.id);
 return {task,card,saved};
}
onDevices(['desktop','ipad','phone'],()=>test('move a timed card within a day and across days, keeping duration and allowing cancellation @gate',async({page,device})=>{
 const {card,saved}=await open(page,device);
 const drag=async(day,delta,time,cancel=false)=>{
  const before=await saved();
  await card().scrollIntoViewIfNeeded();
  const a=await card().boundingBox(), target=await page.locator(`.calendar-hours-day[data-calendar-date="${day}"]`).boundingBox();
  const x=a.x+a.width/2,y=a.y+35;
  await page.mouse.move(x,y);await page.mouse.down();
  await page.mouse.move(target.x+target.width/2,y+delta*target.height/1440,{steps:8});
  await expect(page.locator('.calendar-placement')).toHaveCount(1);
  await expect(page.locator('.calendar-placement')).toHaveCSS('height','128px');
  const look = await page.locator('.calendar-placement').evaluate(el => { const r = document.createRange(); r.selectNodeContents(el); return { fill: getComputedStyle(el).backgroundColor, title: r.getBoundingClientRect().top - el.getBoundingClientRect().top }; });
  expect(look.fill, 'the landing place has a fill').not.toBe('rgba(0, 0, 0, 0)');
  expect(look.title, 'its title is at the top').toBeLessThan(8);
  await expect(page.locator('.calendar-drag-preview .calendar-event-time')).toHaveText(time);
  await expect(page.locator('.calendar-drag-hint')).toBeHidden();
  expect(await saved()).toEqual(before);
  if(cancel)await page.keyboard.press('Escape');
  await page.mouse.up();
 };
 await drag('2026-11-02',30,'09:30 – 11:30');
 await expect.poll(async()=> (await saved()).start_time).toBe('09:30');
 expect((await saved()).due_time).toBe('11:30');
 await drag('2026-11-03',-15,'09:15 – 11:15');
 await expect.poll(async()=> [(await saved()).start,(await saved()).start_time]).toEqual(['2026-11-03','09:15']);
 expect((await saved()).due_time).toBe('11:15');
 await drag('2026-11-04',30,'09:45 – 11:45',true);
 expect((await saved()).start).toBe('2026-11-03');
 await expect(page.locator('#task-form')).toHaveCount(0);
 await page.reload();
 await expect(card()).toContainText('09:15 – 11:15');
 // A spacious event shows the shared box; compact events keep just title and times.
 await card().scrollIntoViewIfNeeded();
 const fields=card().locator('.calendar-event-fields');
 if(device==='desktop'){
  await expect(fields).toBeVisible();
  await expect(fields.locator('.task-assignee')).toHaveText('George');
  await expect(fields.locator('.field-chip-status')).toHaveText('To do');
  await expect(fields.locator('.field-chip-priority')).toHaveAttribute('title','High priority');
  expect(await fields.evaluate(el=>getComputedStyle(el).borderTopWidth),'no box round the fields').toBe('0px');
  expect(await fields.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  await page.evaluate(()=>document.documentElement.dataset.fieldsOff='assignee status priority');
  await expect(fields).toBeHidden();
  await page.evaluate(()=>document.documentElement.removeAttribute('data-fields-off'));
 } else await expect(fields).toBeHidden();
 await page.screenshot({path: test.info().outputPath(`calendar-move-${device}.png`)});
 if(device==='desktop') {
  await card().evaluate(el=>el.style.height='60px');
  await expect(fields).toBeHidden();
  await card().evaluate(el=>el.style.height='128px');
  await expect(fields).toBeVisible();
 }
 const grip=card().locator('[data-calendar-time-end="due"]');
 expect(await grip.evaluate(el=>getComputedStyle(el,'::after').height)).toBe('4px');
 await card().locator('.calendar-card-title').focus(); await page.keyboard.press('Alt+ArrowUp');
 await expect.poll(async()=> (await saved()).start_time).toBe('09:00');
}));
onDevices(['ipad'],()=>test('swiping an unselected event scrolls; a tap still opens it',async({page,browserName})=>{
 test.skip(browserName!=='chromium','Raw touch needs Chromium DevTools');
 const {card,saved}=await open(page,'swipe');
 const cdp=await page.context().newCDPSession(page), scroll=page.locator('.calendar-hours-scroll');
 const before=await scroll.evaluate(el=>el.scrollTop), revision=(await saved()).revision;
 const r=await card().boundingBox(), x=r.x+r.width/2,y=r.y+r.height/2;
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
 for(let i=1;i<=8;i++) await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y-i*10}]});
 await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 await expect.poll(()=>scroll.evaluate(el=>el.scrollTop)).toBeGreaterThan(before+20);
 await expect(page.locator('.calendar-drag-preview, #task-form')).toHaveCount(0);
 expect((await saved()).revision).toBe(revision);
 await card().scrollIntoViewIfNeeded(); await card().locator('.calendar-card-title').tap();
 await expect(page.locator('#task-form')).toBeVisible();
}));
test('a short event keeps its live time readable inside the dragged card @gate',async({page,device})=>{
 const {task,card,saved}=await open(page,`short-${device}`);
 await app.store.updateTask(app.project.id,task.id,{revision:task.revision,due_time:'09:15'});
 await page.reload(); await card().scrollIntoViewIfNeeded();
 const a=await card().boundingBox(), day=await page.locator('.calendar-hours-day:not([inert])').first().boundingBox();
 const x=a.x+a.width/2,y=a.y+a.height/2;
 await page.mouse.move(x,y);await page.mouse.down();
 await page.mouse.move(x,y+30*day.height/1440,{steps:8});
 const preview=page.locator('.calendar-drag-preview'), time=preview.locator('.calendar-event-time');
 await expect(time).toHaveText('09:30 – 09:45');
 await expect(time).toBeVisible();
 await expect(preview.locator('.calendar-drag-hint')).toBeHidden();
 await expect(preview.locator('.calendar-card-title')).toHaveCSS('background-color',await card().locator('.calendar-card-title').evaluate(el=>getComputedStyle(el).backgroundColor));
 expect(await time.evaluate(el=>{
  const r=el.getBoundingClientRect(), box=el.closest('.calendar-card-title').getBoundingClientRect();
  return r.top>=box.top && r.bottom<=box.bottom && el.scrollWidth<=el.clientWidth;
 })).toBe(true);
 await page.screenshot({path:test.info().outputPath(`live-time-${device}.png`)});
 await page.keyboard.press('Escape');await page.mouse.up();
 expect((await saved()).start_time).toBe('09:00');
});
onDevices(['ipad'],()=>test('touch drags the event body without scrolling behind it',async({page,browserName,device})=>{
 test.skip(browserName!=='chromium','Raw touch needs Chromium DevTools');
 const {card,saved}=await open(page,device);
 const a=await card().boundingBox(), next=await page.locator('.calendar-hours-day[data-calendar-date="2026-11-03"]').boundingBox();
 const cdp=await page.context().newCDPSession(page), scroll=page.locator('.calendar-hours-scroll');
 const before=await scroll.evaluate(el=>el.scrollTop), x=a.x+a.width/2,y=a.y+35;
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
 await expect(card()).toHaveClass(/calendar-armed/);
 for(let i=1;i<=8;i++) await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+(next.x+next.width/2-x)*i/8,y:y+32*i/8}]});
 await expect(page.locator('.calendar-placement')).toBeVisible();
 await expect(page.locator('.calendar-drag-preview .calendar-event-time')).toHaveText('09:30 – 11:30');
 await expect(page.locator('.calendar-drag-hint')).toBeHidden();
 await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 await expect.poll(async()=> [(await saved()).start,(await saved()).start_time]).toEqual(['2026-11-03','09:30']);
 expect(await scroll.evaluate(el=>el.scrollTop)).toBe(before);
 await expect(page.locator('#task-form')).toHaveCount(0);
}));

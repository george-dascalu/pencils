import { test, expect, useApp, onDevices } from '../fixtures.mjs';
import { reveal } from '../helpers/menu-controls.mjs';
import { openDates } from '../helpers/card-fields.mjs';
const app = useApp(async store => {
  const project = await store.createProject({ title:'Hourly calendar' });
  await store.createTask(project.id, { title:'All-day deadline', due:'2026-11-02' });
  return { project };
});
async function open(page, project = app.project) {
  await page.clock.setFixedTime(new Date('2026-11-02T12:00:00'));
  await page.goto(`${app.base}/#project/${project.id}/calendar`);
  await (await reveal(page.locator('#calendar-mode'))).selectOption('week');
  if(await page.locator('.mobile-view-options[open]').count()) await page.getByRole('button',{name:'Close view options',exact:true}).click();
  await page.locator('.calendar-hours').waitFor();
}
onDevices(['desktop','ipad','phone'], () => test('drag to draft an event in the selected range and save its time through reload @gate', async({ page, device }) => {
  const project=await app.store.createProject({title:`Hourly ${device}`});
  await app.store.createTask(project.id,{title:'All-day deadline',due:'2026-11-02'});
  await open(page, project);
  const day = page.locator('.calendar-hours-day[data-calendar-date="2026-11-02"]');
  const start = day.locator('[data-hour="9"]');
  await start.scrollIntoViewIfNeeded();
  const a = await start.boundingBox(), end = await day.locator('[data-hour="10"]').boundingBox();
  await page.mouse.move(a.x+a.width/2,a.y+1); await page.mouse.down();
  await page.mouse.move(end.x+end.width/2,end.y+end.height/2-4,{steps:8});
  await expect(page.locator('.calendar-time-selection')).toContainText('09:00 – 10:30');
  await page.mouse.up();
  const draft=day.locator('.calendar-week-draft'), form=draft.getByRole('form');
  await expect(form).toContainText('09:00 – 10:30');
  await expect(page.locator('#task-form')).toHaveCount(0);
  await expect(draft).toHaveCSS('position','absolute');
  await expect(draft).toHaveCSS('height','96px');
  expect((await draft.boundingBox()).y).toBeCloseTo(a.y,0);
  const title=`Time range ${device}`, input=form.getByLabel('Event name');
  if(device==='desktop') await expect(input).toBeFocused();
  const save=form.getByRole('button',{name:'Save event'});
  await expect(save).toBeDisabled();
  await input.fill('   ');
  await expect(save).toBeDisabled();
  await input.fill(title);
  await input.blur();
  expect((await app.store.snapshot(project.id)).tasks).toHaveLength(1);
  await save.click();
  await expect(draft).toHaveCount(0);
  await expect(page.locator('.calendar-timed-card', {hasText:title})).toBeVisible();
  await page.reload();
  await expect(page.locator('.calendar-timed-card',{hasText:title})).toContainText('09:00 – 10:30');
  await expect(page.locator('.calendar-all-day')).toContainText('All-day deadline');
}));
// F0.23-49: a click starts the card at the top of the quarter under the pointer, so the card holds the
// pointer instead of starting below it: 9:53 gives 09:45, not the nearest quarter, 10:00.
test('a click starts the new card at the quarter under the pointer', async({ page })=>{
  await open(page);
  const slot=page.locator('.calendar-hours-day:not([inert])').first().locator('[data-hour="9"]');
  await slot.scrollIntoViewIfNeeded();
  const a=await slot.boundingBox();
  await page.mouse.click(a.x+a.width/2,a.y+a.height*53/60);
  await expect(page.locator('.calendar-week-draft')).toContainText('09:45 – 10:45');
});
// F0.23-79: the selection's time label is taller than a quarter. It made the hours 4px taller while
// the pointer was down, and the press near the bottom edge scrolled the calendar into that room.
test('a press on the last quarter leaves the calendar where it is @gate', async({ page })=>{
  await open(page);
  const scroll=page.locator('.calendar-hours-scroll');
  await expect.poll(()=>scroll.evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
  await scroll.evaluate(el=>el.scrollTop=el.scrollHeight);
  const size=()=>scroll.evaluate(el=>[el.scrollTop,el.scrollHeight]);
  const before=await size(), box=await page.locator('.calendar-hours-day:not([inert])').last().locator('[data-hour="23"]').boundingBox();
  await page.mouse.move(box.x+30,box.y+53);
  await page.mouse.down();
  const selection=page.locator('.calendar-time-selection');
  await expect(selection).toHaveText('23:45 – 24:00');
  // Two frames: the press scrolls the hours on each frame while it is near the edge.
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  expect(await size()).toEqual(before);
  expect(await selection.evaluate(el=>el.getBoundingClientRect().height)).toBe(16);
  await page.mouse.up();
  await expect(page.locator('.calendar-week-draft form')).toContainText('23:45 – 24:00');
  expect(await size()).toEqual(before);
});
onDevices(['desktop','phone'],()=>test('the last quarter of the week stays editable above the bottom bar and ends at midnight @gate', async({page,device})=>{
  const project=await app.store.createProject({title:`Last slot ${device}`});
  await open(page,project);
  const scroll=page.locator('.calendar-hours-scroll'), sunday=page.locator('.calendar-hours-day[data-calendar-date="2026-11-08"]');
  await expect.poll(()=>scroll.evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
  // A phone shows fewer days than seven: Sunday comes to the first column.
  if (device==='phone') await sunday.evaluate(el=>{ const grid=el.closest('.calendar-hours-scroll'); grid.scrollLeft=([...grid.querySelectorAll('.calendar-hours-day')].indexOf(el))*el.offsetWidth; });
  await scroll.evaluate(el=>el.scrollTop=el.scrollHeight);
  const slot=sunday.locator('[data-hour="23"]');
  const position=()=>sunday.evaluate(el=>{ const r=el.getBoundingClientRect(); return [Math.round(r.left),Math.round(r.top)]; });
  if (device==='phone') await expect(page.locator('.planning-period h2')).toHaveText('8 Nov – 14 Nov 2026');
  const before=await position();
  const tap={position:{x:30,y:53}};
  if (device==='phone') await slot.tap(tap); else await slot.click(tap);
  const form=page.locator('.calendar-week-draft form');
  await expect(form).toContainText('23:45 – 24:00');
  await expect(form).toBeInViewport({ratio:0.99});
  expect(await position()).toEqual(before);
  if (device==='phone') {
    const box=await form.boundingBox(), bar=await page.locator('.topbar .tabs').boundingBox();
    expect(box.y+box.height).toBeLessThanOrEqual(bar.y+1);
    await form.getByLabel('Event name').tap();
  }
  const input=form.getByLabel('Event name');
  await expect(input).toBeFocused();
  await input.fill('  Night shift  ');
  if (device==='phone') await form.getByRole('button',{name:'Save event'}).tap();
  else await input.press('Enter');
  await expect(page.locator('.calendar-timed-card')).toContainText('Night shift');
  expect(await position()).toEqual(before);
  expect((await app.store.snapshot(project.id)).tasks).toMatchObject([
    {title:'Night shift',start:'2026-11-08',due:'2026-11-09',start_time:'23:45',due_time:'00:00'},
  ]);
}));

test('a failed save keeps the draft for one safe retry, with no writes before Save', async({page})=>{
  const project=await app.store.createProject({title:'Retry a week event'});
  await open(page,project);
  const requests=[];
  await page.route('**/tasks',async route=>{
    if(route.request().method() !== 'POST') return route.continue();
    requests.push(route.request().postDataJSON());
    if(requests.length>1) return route.continue();
    await route.fetch();
    await route.fulfill({status:503,json:{error:'Please retry this event'}});
  });
  const slot=page.locator('.calendar-hours-day:not([inert])').first().locator('[data-hour="10"]');
  await slot.press('Enter');
  const input=page.getByLabel('Event name');
  await input.fill('  ');
  await input.press('Enter');
  await input.fill('Team stand-up');
  await input.blur();
  expect(requests).toHaveLength(0);
  await input.press('Enter');
  await expect(page.getByText('Please retry this event')).toBeVisible();
  await expect(input).toHaveValue('Team stand-up');
  await input.press('Enter');
  await expect(input).toHaveCount(0);
  expect(requests).toHaveLength(2);
  expect(requests[1].creation_request).toBe(requests[0].creation_request);
  expect((await app.store.snapshot(project.id)).tasks).toHaveLength(1);
});

test('choosing another slot moves the unsaved name and leaving Week never creates a card',async({page})=>{
  const project=await app.store.createProject({title:'Move a draft'});
  await open(page, project);
  const day=page.locator('.calendar-hours-day:not([inert])').first();
  await day.locator('[data-hour="10"]').press('Enter');
  const input=page.getByLabel('Event name');
  await input.fill('New time');
  await day.locator('[data-hour="12"]').press('Enter');
  await expect(input).toHaveValue('New time');
  await expect(page.locator('.calendar-week-draft')).toContainText('12:00 – 13:00');
  await page.locator('#calendar-mode').selectOption('month');
  await expect(input).toHaveCount(0);
  await page.locator('.calendar-day [data-date="2026-11-02"]').click();
  await expect(page.locator('#task-form [name="due"]')).toHaveValue('2026-11-02');
  expect((await app.store.snapshot(project.id)).tasks).toHaveLength(0);
});

// F0.23-50: switching a card between Timed and All day redraws it elsewhere (the hours or the all-day
// row), but its date editor stays where it opened.
test('the date editor stays put when Timed switches to All day', async({ page })=>{
  const card=await app.store.createTask(app.project.id,{title:'Afternoon call',start:'2026-11-04',due:'2026-11-04',start_time:'15:00',due_time:'16:00'});
  await open(page);
  const timed=page.locator(`.calendar-timed-card[data-calendar-card="${card.id}"]`);
  await timed.scrollIntoViewIfNeeded();
  const t=await timed.boundingBox();
  await page.mouse.click(t.x+20,t.y+10,{button:'right'});
  await page.getByRole('dialog',{name:'Card actions'}).getByRole('button',{name:/^Dates/}).click();
  const editor=page.locator('#task-dates-popover');
  await expect(editor).toBeVisible();
  const before=await editor.boundingBox();
  await editor.locator('[data-task-allday]').click();
  await expect(page.locator(`.calendar-all-day [data-calendar-card="${card.id}"]`)).toBeVisible();
  await expect(timed).toHaveCount(0);
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const after=await editor.boundingBox();
  expect([Math.round(after.x),Math.round(after.y)]).toEqual([Math.round(before.x),Math.round(before.y)]);
});
test('keyboard creates an hour and Escape cancels a drag without opening a card', async({ page })=>{
  await open(page);
  const slot=page.locator('.calendar-hours-day:not([inert])').first().locator('[data-hour="11"]');
  await slot.focus(); await page.keyboard.press('Enter');
  const draft=page.locator('.calendar-week-draft');
  await expect(draft).toContainText('11:00 – 12:00');
  await draft.getByLabel('Event name').fill('Discard this');
  await page.keyboard.press('Escape');
  await expect(draft).toHaveCount(0);
  await expect(slot).toBeFocused();
  expect((await app.store.snapshot(app.project.id)).tasks.some(t=>t.title==='Discard this')).toBe(false);
  const a=await slot.boundingBox();
  await page.mouse.move(a.x+a.width/2,a.y+1); await page.mouse.down(); await page.mouse.move(a.x+a.width/2,a.y+50);
  await page.keyboard.press('Escape'); await page.mouse.up();
  await expect(page.locator('#task-form')).toHaveCount(0);
  await expect(page.locator('.calendar-time-selection')).toHaveCount(0);
  await expect(draft).toHaveCount(0);
});

onDevices(['ipad','phone'],()=>test('a tap chooses an hour without opening the keyboard',async({page})=>{
  await open(page);
  const slot=page.locator('.calendar-hours-day:not([inert])').first().locator('[data-hour="12"]');
  // 12:41: the card starts at the quarter under the finger, 12:30, not the nearest quarter, 12:45 (F0.23-49).
  await slot.scrollIntoViewIfNeeded(); await slot.tap({position:{x:20,y:44}});
  const draft=page.locator('.calendar-week-draft');
  await expect(draft).toContainText('12:30 – 13:30');
  await expect(draft.getByLabel('Event name')).not.toBeFocused();
  await expect(draft.getByRole('button',{name:'Cancel event'})).toHaveCSS('height','44px');
  await draft.getByRole('button',{name:'Cancel event'}).tap();
  await expect(draft).toHaveCount(0);
}));
onDevices(['ipad'],()=>test('a swipe scrolls hours; holding then dragging selects a time range',async({page,browserName})=>{
  test.skip(browserName!=='chromium','Raw touches need Chromium DevTools');
  await open(page);
  const cdp=await page.context().newCDPSession(page), scroll=page.locator('.calendar-hours-scroll');
  const slot=page.locator('.calendar-hours-day:not([inert])').first().locator('[data-hour="9"]');
  await slot.scrollIntoViewIfNeeded();
  let r=await slot.boundingBox(); const before=await scroll.evaluate(el=>el.scrollTop);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:r.x+r.width/2,y:r.y+40}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:r.x+r.width/2,y:r.y-60}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await expect.poll(()=>scroll.evaluate(el=>el.scrollTop)).toBeGreaterThan(before);
  await expect(page.locator('#task-form')).toHaveCount(0);
  await expect(page.locator('.calendar-week-draft')).toHaveCount(0);
  await scroll.evaluate(el=>el.scrollTop=7*64); await slot.scrollIntoViewIfNeeded();
  r=await slot.boundingBox();
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:r.x+r.width/2,y:r.y+1}]});
  await expect(page.locator('.calendar-time-selection')).toBeVisible();
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:r.x+r.width/2,y:r.y+92}]});
  await expect(page.locator('.calendar-time-selection')).toContainText('09:00 – 10:30');
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await expect(page.locator('.calendar-week-draft')).toContainText('09:00 – 10:30');
}));

// The hours run under the floating bottom bar, so the edge that scrolls them while selecting is the bar's top.
onDevices(['ipad'],()=>test('a time range held just above the bottom bar scrolls the hours',async({page})=>{
  await open(page);
  const cdp=await page.context().newCDPSession(page), scroll=page.locator('.calendar-hours-scroll');
  // A redraw can still move the hours after they show, so aim once the point is on the 01:00 slot.
  const slot=page.locator('.calendar-hours-day:not([inert])').first().locator('[data-hour="1"]');
  let at;
  await expect.poll(async()=>{
    await scroll.evaluate(el=>el.scrollTop=0);
    const r=await slot.boundingBox(); at={x:r.x+r.width/2,y:r.y+r.height/2};
    return slot.evaluate((el,p)=>document.elementFromPoint(p.x,p.y)===el,at);
  }).toBe(true);
  const barTop=await page.evaluate(()=>document.querySelector('.topbar .tabs').getBoundingClientRect().top);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[at]});
  await expect(page.locator('.calendar-time-selection')).toBeVisible();
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:at.x,y:barTop-10}]});
  await expect.poll(()=>scroll.evaluate(el=>el.scrollTop)).toBeGreaterThan(100);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
}));

test('times can be edited and cleared without losing the dates',async({page})=>{
  const project=await app.store.createProject({title:'Edit hours'});
  const card=await app.store.createTask(project.id,{title:'Review',start:'2026-11-02',due:'2026-11-02',start_time:'09:00',due_time:'10:00'});
  await open(page,project);
  await page.locator('.calendar-timed-card .calendar-card-title').click();
  const form=page.locator('#task-form');
  await openDates(page);
  const allDay=await form.locator('[data-task-allday]').boundingBox();
  expect(allDay.width, 'the All day icon stays square').toBe(allDay.height);
  await form.getByLabel('End time',{exact:true}).fill('11:30');
  await form.getByLabel('End time',{exact:true}).blur();
  await expect.poll(async()=> (await app.store.snapshot(project.id)).tasks.find(t=>t.id===card.id).due_time).toBe('11:30');
  await form.getByRole('button',{name:'All day',exact:true}).click();
  await expect.poll(async()=> (await app.store.snapshot(project.id)).tasks.find(t=>t.id===card.id).due_time).toBe(null);
  await page.locator('[data-action="dialog-close"]').click();
  await expect(page.locator('.calendar-timed-card')).toHaveCount(0);
  await expect(page.locator('.calendar-all-day')).toContainText('Review');
  expect((await app.store.snapshot(project.id)).tasks.find(t=>t.id===card.id).due).toBe('2026-11-02');
});

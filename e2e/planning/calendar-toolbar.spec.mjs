import { test, expect, useApp, onDevices } from '../fixtures.mjs';
import { reveal } from '../helpers/menu-controls.mjs';
const app=useApp(async store=>({project:await store.createProject({title:'Calendar toolbar'}),other:await store.createProject({title:'Other project'})}));

onDevices(['desktop','ipad','ipad-portrait','phone'],()=>test('calendar centres its date range and its Days menu hides the weekend',{tag:'@gate'},async({page,device})=>{
  await page.goto(`${app.base}/#project/${app.project.id}/calendar`);
  await (await reveal(page.locator('#calendar-mode'))).selectOption('week');
  if(await page.locator('.mobile-view-options[open]').count()) await page.getByRole('button',{name:'Close view options',exact:true}).click();
  const period=page.locator('.planning-period');
  const p=device!=='phone' && await period.boundingBox(); // a phone has the period at the left (phone-bars.spec.mjs)
  if(p) expect(p.x+p.width/2).toBeCloseTo(page.viewportSize().width/2,0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  if(device!=='phone') {
    const left=await page.locator('.toolbar-left').boundingBox(), right=await page.locator('.planning-options').boundingBox();
    expect(left.x+left.width<=right.x).toBe(true);
    if(Math.abs(left.y-p.y)<10) expect(left.x+left.width<=p.x && p.x+p.width<=right.x).toBe(true);
  }
  // F0.23-54: Days, in place of Show weekends.
  const days=page.locator('#calendar-days'), button=page.locator('#calendar-mode-button');
  await expect(button).toHaveAttribute('aria-label','Layout: Week, 7 days');
  await (await reveal(days)).selectOption('5');
  await expect(button).toHaveAttribute('aria-label','Layout: Week, 5 days (Mon–Fri)');
  await expect(button).toHaveCSS('height',device==='desktop'?'32px':'44px');
  await expect(page.locator('.calendar-hours-day:not([inert])')).toHaveCount(5);
  await page.reload();
  await expect(button).toHaveAttribute('aria-label','Layout: Week, 5 days (Mon–Fri)');
  await (await reveal(days)).selectOption('7');
  await expect(page.locator('.calendar-hours-day:not([inert])')).toHaveCount(7);
  for(const mode of ['month','agenda']) {
    await (await reveal(page.locator('#calendar-mode'))).selectOption(mode);
    if(await page.locator('.mobile-view-options[open]').count()) await page.getByRole('button',{name:'Close view options',exact:true}).click();
    const box=device!=='phone' && await period.boundingBox();
    if(box) expect(box.x+box.width/2).toBeCloseTo(page.viewportSize().width/2,0);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  }
  await reveal(page.locator('#calendar-mode'));
}));

// Owner request, 1 January 2027: the bar had mixed styles and did not line up with the calendar (F0.24-100).
onDevices(['desktop','ipad'],()=>test('the Calendar bar has one style and lines up with the calendar, and only the search has a line',{tag:'@gate'},async({page,device})=>{
  await page.goto(`${app.base}/#project/${app.project.id}/calendar`);
  await page.evaluate(theme=>{document.documentElement.dataset.theme=theme;},device==='desktop'?'light':'dark');
  const bar=page.locator('#view-toolbar'), box=selector=>page.locator(selector).filter({visible:true}).first().boundingBox();
  for(const mode of ['month','week','board','agenda']) {
    await page.locator('#calendar-mode').selectOption(mode);
    await expect(page.locator('#calendar-mode-button')).toHaveAttribute('aria-label',new RegExp(`^Layout: ${{month:'Month',week:'Week',board:'Planner',agenda:'Agenda'}[mode]}`));
    const grid=await page.locator('#view-content').evaluate(one=>{const r=one.getBoundingClientRect(),{paddingLeft,paddingRight}=getComputedStyle(one);return {x:r.x+Number.parseFloat(paddingLeft),width:r.width-Number.parseFloat(paddingLeft)-Number.parseFloat(paddingRight)};});
    const search=await box('#view-toolbar #search'), layout=await box('#calendar-mode-button > .icon'), filters=await box('[data-board-menu="filters"] > summary');
    expect(search.x,`${mode}: the search starts with the calendar`).toBeCloseTo(grid.x,0);
    expect(Math.abs(layout.x+layout.width-grid.x-grid.width),`${mode}: the last icon ends with the calendar`).toBeLessThanOrEqual(device==='desktop'?1:3);
    expect(filters.x-search.x-search.width,`${mode}: no hole after the search`).toBeCloseTo(12,0);
    const looks=await bar.locator('button,summary,.calendar-zoom > span:not(.control-label)').filter({visible:true}).evaluateAll(all=>all.filter(one=>!one.closest('.board-menu-panel,.period-field')).map(one=>{
      const style=getComputedStyle(one), lines=Number.parseFloat(style.borderTopWidth)&&style.borderTopColor!=='rgba(0, 0, 0, 0)';
      return {name:one.getAttribute('aria-label')||one.textContent,line:Boolean(lines),fill:style.backgroundColor,size:one.innerText.trim()?style.fontSize:'13px',weight:style.fontWeight,color:getComputedStyle(one.querySelector(':scope > .icon')??one).color};
    }));
    expect(looks.length).toBeGreaterThan(4);
    for(const look of looks) expect(look,mode).toMatchObject({line:false,fill:'rgba(0, 0, 0, 0)',size:'13px',weight:'400'});
    expect(new Set(looks.map(({color})=>color)).size,`${mode}: one colour`).toBe(1);
    await expect(page.locator('.planning-period > h2')).toHaveCSS('font-size','14px');
    await expect(page.locator('.planning-period > h2')).toHaveCSS('font-weight','600');
  }
  // The main button of the range menu keeps its fill, because the menu is not the bar.
  await page.locator('.agenda-range-menu > summary').click();
  await expect(page.getByRole('button',{name:'Show dates',exact:true})).toHaveCSS('background-color',await page.evaluate(()=>{const one=document.createElement('i');one.style.background='var(--button-primary)';document.body.append(one);const fill=getComputedStyle(one).backgroundColor;one.remove();return fill;}));
  await page.keyboard.press('Escape');
  // The search and Filters keep their place in the next view, and its bar stays one row.
  const before=await box('#view-toolbar #search');
  if(device==='desktop') {
    const filters=await box('[data-board-menu="filters"] > summary');
    for(const view of ['list','table','kanban','timeline','capacity']) {
      await page.goto(`${app.base}/#project/${app.project.id}/${view}`);
      await expect(page.locator('.main')).toHaveAttribute('data-layout-view',view);
      expect(await box('#view-toolbar #search'),view).toEqual(before);
      expect((await box('[data-board-menu="filters"] > summary')).x,view).toBe(filters.x);
      const tops=await page.locator('#view-toolbar .toolbar-left').locator('#search,summary,button').filter({visible:true}).evaluateAll(all=>all.map(one=>{const r=one.getBoundingClientRect();return r.y+r.height/2;}));
      expect(Math.max(...tops)-Math.min(...tops),`${view}: one row`).toBeLessThan(2);
    }
  }
  // In edit the search has the soft fill of a title, and its line stays as it was.
  const search=page.locator('#search'), line=await search.evaluate(one=>getComputedStyle(one).borderTopColor);
  await search.click();
  await expect(search).toBeFocused();
  await expect(search).not.toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await expect(search).toHaveCSS('border-top-color',line);
  await expect(search).toHaveCSS('outline-style','none');
}));

onDevices(['desktop','ipad'],()=>test('the bars of Timeline and Capacity have the style of the Calendar bar',{tag:'@gate'},async({page,device})=>{
  for(const view of ['timeline','capacity']) {
    await page.goto(`${app.base}/#project/${app.project.id}/${view}`);
    await expect(page.locator('.main')).toHaveAttribute('data-layout-view',view);
    for(const theme of ['light','dark']) {
      await page.evaluate(theme=>{document.documentElement.dataset.theme=theme;},theme);
      const looks=await page.locator('#view-toolbar :is(button,summary,.check-control)').filter({visible:true}).evaluateAll(all=>all.filter(one=>!one.closest('.board-menu-panel')&&one.getAttribute('aria-pressed')!=='true').map(one=>{
        const style=getComputedStyle(one);
        return {name:one.getAttribute('aria-label')||one.textContent,line:Boolean(Number.parseFloat(style.borderTopWidth)&&style.borderTopColor!=='rgba(0, 0, 0, 0)'),fill:style.backgroundColor,size:one.innerText.trim()?style.fontSize:'13px',weight:style.fontWeight,color:style.color};
      }));
      expect(looks.length).toBeGreaterThan(3);
      for(const look of looks) expect(look,`${view} ${theme}`).toMatchObject({line:false,fill:'rgba(0, 0, 0, 0)',size:'13px',weight:'400'});
      expect(new Set(looks.map(({color})=>color)).size,`${view} ${theme}: one colour ${JSON.stringify(looks)}`).toBe(1);
    }
    const ends=await page.evaluate(()=>{
      const content=document.querySelector('#view-content'), r=content.getBoundingClientRect(), text=document.createRange();
      text.selectNodeContents([...document.querySelectorAll('#view-toolbar :is([data-feature="capacity-today"],.check-control)')].at(-1));
      return {view:r.right-Number.parseFloat(getComputedStyle(content).paddingRight),text:text.getBoundingClientRect().right};
    });
    expect(Math.abs(ends.view-ends.text),`${view}: the last text ends with the view`).toBeLessThanOrEqual(2);
  }
}));

// A change on another device, or the end of a save, draws the Calendar again. The date picker that a person uses then closed (F0.25-4).
onDevices(['desktop','phone'],()=>test('the date picker of the period stays open when the Calendar is drawn again',async({page,device})=>{
  const press=locator=>locator[device==='phone'?'tap':'click'](), other=await app.store.createTask(app.project.id,{title:`Other ${device}`,start:'2026-11-04',due:'2026-11-04',start_time:'10:00',due_time:'11:00'});
  await page.clock.setFixedTime(new Date('2026-11-04T12:00:00'));
  await page.goto(`${app.base}/#project/${app.project.id}/calendar`);
  await (await reveal(page.locator('#calendar-mode'))).selectOption('week');
  if(await page.locator('.mobile-view-options[open]').count()) await page.getByRole('button',{name:'Close view options',exact:true}).click();
  const picker=page.locator('#shared-date-picker'), trigger=page.locator('.period-field > .date-picker-trigger'), card=page.locator(`.calendar-timed-card[data-id="${other.id}"]`);
  await press(trigger);
  await picker.getByRole('button',{name:'Next month',exact:true}).click();
  const month=await picker.getByLabel('Calendar month').inputValue();
  await app.store.updateTask(app.project.id,other.id,{revision:other.revision,title:`Changed ${device}`});
  await expect(card).toContainText(`Changed ${device}`);
  await expect(picker).toBeVisible();
  await expect(picker.getByLabel('Calendar month'),'at the month that the person chose').toHaveValue(month);
  await expect(trigger).toHaveAttribute('aria-expanded','true');
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  // The save of a card that the person moved ends while the picker is open.
  let answer; const wait=new Promise(done=>{answer=done;});
  await page.route(`**/tasks/${other.id}`,async route=>{ await wait; await route.continue(); });
  await card.locator('.calendar-card-title').focus();
  const sent=page.waitForRequest(request=>request.method()==='PATCH');
  await page.keyboard.press('Alt+ArrowDown');
  await sent;
  await press(trigger);
  await expect(picker).toBeVisible();
  await page.locator('.period-field').evaluate(one=>{one.dataset.before='';});
  answer();
  await expect(page.locator('.period-field[data-before]'),'the Calendar is drawn again').toHaveCount(0);
  await expect(picker).toBeVisible();
  const day=picker.locator('table [data-date-value]').first(), chosen=await day.getAttribute('data-date-value');
  await press(day);
  await expect(picker).toHaveCount(0);
  await expect(page.locator(`.calendar-hours-day:not([inert])[data-calendar-date="${chosen}"]`)).toHaveCount(1);
  // The Calendar of another project closes it, also when a person goes there with the Back button.
  await press(trigger);
  await expect(picker).toBeVisible();
  await page.evaluate(hash=>{location.hash=hash;},`#project/${app.other.id}/calendar`);
  await expect(page.locator('.main')).toContainText('Other project');
  await expect(picker).toHaveCount(0);
}));

test('the end of a save leaves a person in the search',async({page})=>{
  const card=await app.store.createTask(app.project.id,{title:'Sum',start:'2026-11-05',due:'2026-11-05',start_time:'10:00',due_time:'11:00'});
  await page.clock.setFixedTime(new Date('2026-11-04T12:00:00'));
  await page.goto(`${app.base}/#project/${app.project.id}/calendar`);
  await page.locator('#calendar-mode').selectOption('week');
  let answer; const wait=new Promise(done=>{answer=done;});
  await page.route(`**/tasks/${card.id}`,async route=>{ await wait; await route.continue(); });
  await page.locator(`.calendar-timed-card[data-id="${card.id}"] .calendar-card-title`).focus();
  const sent=page.waitForRequest(request=>request.method()==='PATCH');
  await page.keyboard.press('Alt+ArrowDown');
  await sent;
  await page.locator('#search').click();
  await page.keyboard.type('su');
  await page.locator('.period-field').evaluate(one=>{one.dataset.before='';});
  answer();
  await expect(page.locator('.period-field[data-before]'),'the Calendar is drawn again').toHaveCount(0);
  await page.keyboard.type('m');
  await expect(page.locator('#search')).toHaveValue('sum');
});

// Owner request: the period remains readable on hover, and compact icon menus leave room
// for the calendar's display toggles together on the right.
onDevices(['desktop', 'ipad', 'phone'], () => test('calendar icon menus show named icons, and one of them has the display choices', { tag: '@gate' }, async ({ page, device }) => {
  if (device === 'desktop') await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto(`${app.base}/#project/${app.project.id}/calendar`);
  await (await reveal(page.locator('#calendar-mode'))).selectOption('board');
  await expect(page.locator('[data-calendar-unscheduled]')).toHaveCount(0);
  const layout = page.locator('#calendar-mode-button'), rows = page.locator('#week-board-rows-button');
  await (await reveal(rows)).click();
  const menu = page.getByRole('listbox', { name: 'Group by', exact: true });
  await expect(menu.getByRole('option', { name: 'Time of day', exact: true }).locator('.icon')).toHaveCount(2);
  await menu.getByRole('option', { name: 'Time of day', exact: true }).click();
  await expect(rows).toHaveAttribute('aria-label', 'Group by: Time of day');
  await expect(rows).toBeFocused();
  await expect(rows).toHaveText('');
  const display = page.getByRole('group', { name: 'Layout', exact: true });
  await reveal(page.locator('[data-calendar-choice]').first()); // opens the menu
  await expect(display.getByRole('button', { name: 'Planner', exact: true }).locator('.icon')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(layout).toBeFocused();
  for (const button of [layout, rows]) {
    const r = await button.boundingBox();
    expect(r.width).toBe(r.height);
    expect(r.height).toBe(device === 'desktop' ? 32 : 44);
  }
  await expect(page.locator('[data-card-ids]')).toHaveCount(1);
  await reveal(page.locator('[data-card-ids]'));
  await display.locator('[data-card-ids]').click();
  await expect(page.locator('[data-card-ids]')).toHaveAttribute('aria-pressed', 'false');
  if (await page.locator('.mobile-view-options[open]').count()) await page.getByRole('button', { name: 'Close view options', exact: true }).click();
  if (device === 'desktop') for (const theme of ['light', 'dark']) {
    await page.evaluate(theme => { document.documentElement.dataset.look = 'paper'; document.documentElement.dataset.theme = theme; }, theme);
    const date = page.locator('.period-field > .date-picker-trigger');
    await date.hover();
    await expect(date).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await date.click();
    await expect(date).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
  }
}));

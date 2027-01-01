import { test, expect, onDevices, useApp } from '../fixtures.mjs';
import { newCard } from '../helpers/new-card.mjs';
import { expectFieldRows } from '../helpers/card-fields.mjs';
const app=useApp(async()=>({}));
onDevices(['desktop','ipad','phone'],()=>test('a new card has a row for each field that the project uses, and no empty row', {tag:'@gate'}, async({page,device})=>{
  const project=await app.store.createProject({title:'Field alignment'});
  await page.goto(`${app.base}/#project/${project.id}/list`);
  await newCard(page);
  for(const off of ['', 'priority','assignee priority','status','assignee status','start','due','tags']) {
    await page.evaluate(off=>document.documentElement.dataset.fieldsOff=off,off);
    const shown=[['assignee','Assignee'],['status','Status'],['priority','Priority'],['dates','Dates'],['tags','Tags']].filter(([field])=>!off.split(' ').includes(field)).map(([,name])=>name);
    await expectFieldRows(page,shown,`${device} ${off}`);
  }
}));

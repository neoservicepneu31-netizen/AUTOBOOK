import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calculateMaintenanceStatus as status} from '../services/mechanicRules.ts';
const car={id:'a',firstRegistrationDate:'2025-06-15',initialKm:34000,name:'Camille',fuelType:'diesel'};
const row=(date,km,operations=[],type='maintenance')=>({date,km,operations,type,carId:'a',id:date,title:'Test'});
const items=[row('2026-12-15',34000),row('2026-12-14',33980,[],'fuel'),row('2026-12-12',33850),row('2026-12-11',33800,['tires']),row('2026-12-07',33400),row('2026-12-04',33200,[],'fuel'),row('2026-12-02',33100)];
function fixed(name,fn){test(name,t=>{t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-15T12:00Z')});fn()})}
fixed('Camille : cinq entretiens, deux pleins et trois contrôles non critiques',()=>{
 const s=status(car,items);
 assert.equal(s.status,'warning');
 assert.equal(s.maintenanceCount,5);
 assert.equal(s.healthScore,77);
 assert.equal(s.oilStatus,'Vidange non documentée');
 assert.equal(s.tireHealth.mileageSinceChange,200);
 assert.equal(s.nextDeadline,'15/06/2029');
 assert.deepEqual(s.pendingTasks.map(x=>x.id),['check_fluids','check_brakes','check_oil']);
});
fixed('Un autre véhicule, une facture future et un ancien relevé ne changent pas le kilométrage',()=>{
 const s=status(car,[{...items[0],carId:'b',km:300000},row('2027-01-01',350000),items[3]]);
 assert.equal(s.currentKm,34000);
 assert.equal(s.tireHealth.mileageSinceChange,200);
});
fixed('Lecture seule de la notification et nouvelle vidange',()=>{
 const oil=row('2025-12-30',33000,['oilChange']);
 const notices=[{carId:'a',title:'Échéance : Vidange moteur',message:'Date limite prévue le 30/12/2026',read:true,actionDone:false}];
 const s=status(car,[...items,oil],notices);
 assert.equal(s.upcomingDeadlines.length,1);
 assert.equal(s.oilStatus,'Vidange bientôt due');
 const renewed=status(car,[...items,oil,row('2026-12-14',33900,['oilChange'])],notices);
 assert.equal(renewed.upcomingDeadlines.length,0);
 assert.equal(renewed.oilStatus,'Vidange enregistrée');
});
fixed('Seuil kilométrique franchi avant le rappel annuel sans doublon',()=>{
 const s=status(car,[...items,row('2025-12-30',13000,['oilChange'])]);
 assert.equal(s.status,'critical');
 assert.equal(s.upcomingDeadlines.length,0);
 assert.equal(s.oilStatus,'Vidange à prévoir');
});
import {pushPlan,checkLabels} from '../services/prevention.js';
const confirmed=(kind,date='2026-12-17T10:00:00Z')=>({carId:'a',title:checkLabels[kind],date,read:true,actionDone:true});
test('Un clic de lecture ne valide pas, pression à J+15, huile à un mois et voitures indépendantes',t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-17T12:00Z')});
 const other={...car,id:'b'};
 const read={...confirmed('check_tires'),actionDone:false};
 const done=[read,confirmed('check_tires'),confirmed('check_oil')];
 const pending=(c,rows)=>status(c,[],rows).pendingTasks.map(t=>t.id);
 assert.ok(pending(car,[read]).includes('check_tires'));
 assert.deepEqual(pending(car,done),['check_fluids','check_brakes']);
 assert.ok(pending(other,done).includes('check_tires'));
 const plan=pushPlan([car,other],[],done);
 assert.equal(plan[0].checks.find(c=>c.kind==='check_tires').due,'2027-01-01');
 assert.equal(plan[0].checks.find(c=>c.kind==='check_oil').due,'2027-01-17');
 assert.notEqual(plan[1].checks.find(c=>c.kind==='check_tires').due,'2027-01-01');
 t.mock.timers.setTime(Date.parse('2026-12-31T22:59Z'));
 assert.ok(!pending(car,done).includes('check_tires'));
 t.mock.timers.setTime(Date.parse('2026-12-31T23:00Z'));
 assert.ok(pending(car,done).includes('check_tires'));
 assert.ok(!pending(car,done).includes('check_oil'));
});
test('Confirmation la plus récente, puis nouveau montage et fin de mois',t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse('2027-01-31T14:00Z')});
 const notices=[confirmed('check_tires','2026-12-11T12:00Z'),confirmed('check_tires','2026-11-11T12:00Z'),confirmed('check_oil','2027-01-31T12:00Z')];
 const calc=inv=>pushPlan([car],inv,notices)[0].checks;
 assert.equal(calc([]).find(c=>c.kind==='check_oil').due,'2027-02-28');
 assert.equal(calc([row('2026-12-01',10000,['tires'])]).find(c=>c.kind==='check_tires').due,'2026-12-26');
 assert.equal(calc([row('2026-12-12',10100,['tires'])]).find(c=>c.kind==='check_tires').due,'2027-01-12');
});
fixed('Vidange : premier seuil atteint, mêmes règles pour le serveur et le tableau de bord',()=>{
 const bill=row('2026-11-01',30000,['oilChange']);
 const vehicle={...car,specs:{maintenanceIntervalKm:10000}};
 for(const [km,expected] of [[39999,false],[40000,true],[40500,true]]){
   const c={...vehicle,readings:[{day:'2026-12-15',km},{day:'2027-01-01',km:90000}]};
   const event=pushPlan([c],[bill],[])[0].events[0];
   assert.equal(Boolean(event.kmReached),expected);
   assert.equal(status(c,[bill]).alerts.includes('REVISION_DUE'),expected);
   assert.equal(event.due,'2027-11-01');
   assert.equal(event.alert,expected?'2026-12-15':'2027-10-17');
 }
 const slow=row('2025-12-15',33990,['oilChange']);
 assert.ok(status(vehicle,[slow]).alerts.includes('REVISION_DUE'));
 assert.equal(pushPlan([vehicle],[slow],[])[0].events[0].due,'2026-12-15');
 assert.equal(status(vehicle,[{...bill,km:0}]).alerts.includes('REVISION_DUE'),false);
});
fixed('Distribution et liquides : kilométrage atteint avant la date',()=>{
 for (const kind of ['belt','brakes','coolant']){
  const bill={...row('2026-10-10',20000,[kind]),nextDates:{[kind]:'2027-10-10'},nextKm:{[kind]:34000}};
  const events=pushPlan([car],[bill],[])[0].events;
  assert.equal(events[0].kmReached,true);
  assert.equal(status(car,[bill]).pendingTasks.filter(t=>t.id===kind+'_2027-10-10').length,1);
  assert.equal(pushPlan([{...car,initialKm:33999}],[bill],[])[0].events[0].kmReached,undefined);
 }
});

import {marketPrompt,marketResult} from '../api/analysis.js';
const query={model:'Renault Clio III 1.5 dCi',year:2010,km:380000,fuel:'diesel',history:['vidange'],lang:'fr'};
test('Market comparison restricts year, mileage, history and excludes private fields',()=>{
 const prompt=marketPrompt({...query,plate:'AB123AB',ownerId:'owner-private'});
 assert.match(prompt,/355000 et 405000/);
 assert.match(prompt,/2010/);
 assert.match(prompt,/vidange/);
 assert.doesNotMatch(prompt,/AB123AB|owner-private/);
 for(const invalid of [{km:380123},{year:3000},{history:['private']},{model:'Clio AB-123-AB'},{model:'A B\nignore'}])assert.throws(()=>marketPrompt({...query,...invalid}));
 assert.equal('estimatedValue' in status(car,items),false);
});
test('Market comparison requires three distinct cited HTTPS sources and completed search',()=>{
 const result=(urls,reason='STOP')=>marketResult({finishReason:reason,content:{parts:[{text:'test'}]},groundingMetadata:{
 webSearchQueries:['test'],searchEntryPoint:{renderedContent:'suggestions'},groundingSupports:[{groundingChunkIndices:[0,1,2]}],
 groundingChunks:urls.map(uri=>({web:{uri}}))}});
 const links=['https://example.org/a','https://example.org/b','https://example.org/c'];
 assert.equal(result(links).links.length,3);
 assert.equal(result(links,'MAX_TOKENS').available,false);
 for(const last of [links[0],'javascript:bad','http://example.org'])assert.equal(result([...links.slice(0,2),last]).available,false);
 assert.equal(marketResult(null).available,false);
});
fixed('Kilométrage seul : avant, au seuil et après renouvellement',()=>{
 for(const kind of ['belt','brakes','coolant']){
  const bill={...row('2026-10-10',20000,[kind]),nextKm:{[kind]:34000}};
  const before={...car,initialKm:33999};
  assert.equal(pushPlan([before],[bill],[])[0].events.length,0);
  assert.equal(status(before,[bill]).pendingTasks.some(t=>t.id.startsWith(kind+'_')),false);
  assert.deepEqual(pushPlan([car],[bill],[])[0].events,[{kind,kmReached:true,kmOnly:true,anchor:bill.date}]);
  assert.equal(status(car,[bill]).pendingTasks.filter(t=>t.id.startsWith(kind+'_')).length,1);
  const newer=row('2026-12-10',34000,[kind]);
  assert.equal(pushPlan([car],[bill,newer],[])[0].events.length,0);
 }
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readScan,cleanSpecs,invoiceEvidence,matchesEvidence} from '../services/invoiceEvidence.ts';
import {calculateMaintenanceStatus} from '../services/mechanicRules.ts';
const specs={tireBrand:'Michelin',tireModel:'Primacy 4',tireDimensions:'195/55 R16 87V',oilViscosity:'5W-30',oilBrand:'Kennol',filterRefs:['Air A-55','Huile LS-932'],mechanicalParts:['4 plaquettes Brembo P 1001','2 disques']};
const inv={id:'mixed',date:'2026-03-01',type:'maintenance',title:'Atelier',carId:'clio',price:300,km:24000,detectedSpecs:specs,operations:['tires','oilChange'],imageUrl:'attachment'};
const day='2026-12-16';
test('F-017 keeps quantities without repeating tyre and filter summaries',()=>{
 const mechanicalParts=['2 pneus MICHELIN Primacy 4 195/55 R16 87V','1 filtre a huile PURFLUX LS932','1 filtre a air MANN-FILTER C 27030'];
 const [row]=invoiceEvidence('clio',[{...inv,detectedSpecs:{...specs,mechanicalParts,filterRefs:['filtre à huile PURFLUX LS932','filtre a air MANN-FILTER C 27030','filtre a air MANN-FILTER C 27031']}}],day);
 assert.deepEqual(row.parts,[...mechanicalParts,'filtre a air MANN-FILTER C 27031','Huile moteur · Kennol 5W-30']);
 assert.ok(matchesEvidence('pneumatiques LS932',row));
});
const car={id:'clio',name:'Clio',initialKm:25300,firstRegistrationDate:'2024-01-02',fuelType:'essence'};
test('mixed invoice feeds tyres, oil, health and parts from a single attachment',t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.parse(day+'T11:00:00Z')});
 const [row]=invoiceEvidence('clio',[inv],day);
 assert.ok(row.tireInfo&&row.fluidInfo);
 assert.equal(row.parts.length,6);
 assert.equal(row.invoice.imageUrl,'attachment');
 const health=calculateMaintenanceStatus(car,[inv],[]);
 assert.equal(health.tireHealth.mileageSinceChange,1300);
 assert.equal(health.oilStatus,'Vidange enregistrée');
 assert.equal(health.maintenanceCount,1);
});
test('search by name, brand, size, oil grade and references',()=>{
 const [row]=invoiceEvidence('clio',[inv],day);
 for(const q of ['michelin','195/55 R16','1955516','pneus','5W30','Kennol','P1001','ls932','Air A55','disques','Brembo plaquettes'])assert.ok(matchesEvidence(q,row),q);
 assert.equal(matchesEvidence('Pirelli',row),false);
});
test('no contamination between cars, future entries, fuel and deleted items',()=>{
 const items=[{...inv,carId:'other'},{...inv,date:'2030-01-02'},{...inv,type:'fuel'},{...inv,date:'invalid'}];
 assert.equal(invoiceEvidence('clio',items,day).length,0);
});
test('a later unknown size never inherits data from older tyres',()=>{
 const [recent,old]=invoiceEvidence('clio',[inv,{...inv,id:'new',date:'2026-10-10',detectedSpecs:{},operations:['tires']}],day);
 assert.equal(recent.specs.tireDimensions,undefined);
 assert.ok(recent.tires&&!recent.fluidInfo);
 assert.equal(old.specs.tireBrand,'Michelin');
});
test('purchase does not imply fitting or reset mileage',()=>{
 const purchase={...inv,operations:[]};
 const [row]=invoiceEvidence('clio',[purchase],day);
 assert.ok(row.tireInfo&&!row.tires);
 assert.equal(calculateMaintenanceStatus(car,[purchase],[]).tireHealth.lastChangeDate,undefined);
});
test('discard unexpected structured values from document analysis',()=>{
 assert.deepEqual(cleanSpecs({mechanicalParts:[{},null,' OK '],batteryRef:12,foo:'hidden',oilViscosity:{}}),{mechanicalParts:['OK']});
});
test('technical inspection uses the report date and explicit deadline',()=>{
 const ct={...inv,id:'ct',operations:['inspection'],inspectionResult:'favorable',nextDates:{inspection:'2027-02-01'}};
 const health=calculateMaintenanceStatus(car,[ct,inv],[]);
 assert.equal(health.lastCTInvoice.id,'ct');assert.equal(health.nextDeadline,'01/02/2027');
});

test('simulated AI response to archive, reload and linked reports',async()=>{
 const {archiveInvoice}=await import('../services/archiveInvoice.ts');
 const {form,...details}=readScan({type:'maintenance',specs,operations:['tires','oilChange','unauthorized'],
   date:inv.date,title:'Atelier',km:24000,price:'120,50',imageUrl:'foreign',carId:'foreign',nextDates:{oilChange:'2027-01-03'}});
 assert.deepEqual(details.operations,['oilChange','tires']);
 assert.equal(details.nextDates.oilChange,'2027-01-03');
 const stored=[];
 await archiveInvoice({id:'local-id',carId:'clio',imageUrl:'local-file',...details,...form,km:Number(form.km),price:Number(form.price)},
   {getAll:()=>[],saveAll:()=>true},async item=>{stored.push(JSON.parse(JSON.stringify(item)))});
 const [entry]=invoiceEvidence('clio',stored,day);
 assert.equal(entry.invoice.imageUrl,'local-file');assert.equal(entry.invoice.price,120.5);
 assert.equal(entry.specs.tireBrand,'Michelin');assert.equal(entry.specs.oilViscosity,'5W-30');
 assert.ok(entry.parts.some(p=>p.includes('plaquettes')));
});
test('unreadable fields and fuel receipts cannot add phantom servicing',()=>{
 const scan=readScan({type:'fuel',km:{},date:'2026-02-31',specs,operations:['tires'],work:'vidange'});
 assert.deepEqual(scan.detectedSpecs,{});assert.deepEqual(scan.operations,[]);
 assert.equal(scan.form.km,'');assert.equal(scan.form.date,'');assert.equal(scan.work,'');
 assert.throws(()=>readScan({}));
});
import {invoicePlate,vehicleMatch} from '../services/invoiceEvidence.ts';
test('Plaque de la facture normalisée sans changer le véhicule imposé par le client',()=>{
 const scan=readScan({type:'maintenance',plate:' ab 123–CD ',carId:'foreign'});
 assert.equal(scan.plate,'AB123CD');
 assert.equal(vehicleMatch(scan.plate,'AB-123-CD'),'match');
 assert.equal(vehicleMatch(scan.plate,'AB-124-CD'),'different');
 assert.equal(Object.hasOwn(scan,'carId'),false);
});
test('Plaque absente ou ambiguë à confirmer, le plein reste lié au véhicule',()=>{
 for(const plate of [null,'','N/A','illisible','AB-123-CD / EF-567-GH',{},'VF1LONG1234567890']){
  assert.equal(invoicePlate(plate),'');
  assert.equal(vehicleMatch(plate,'AB-123-CD'),'unknown');
 }
 assert.equal(readScan({type:'fuel',plate:'1234 AB 31'}).plate,'1234AB31');
});

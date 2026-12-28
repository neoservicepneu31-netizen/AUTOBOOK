import test from 'node:test';
import assert from 'node:assert/strict';
import {initialLocale,messages} from '../components/entryLocales';
test('All screens have the same translation keys',()=>{
 for(const lang of ['fr','en','es'] as const){
 assert.deepEqual(Object.keys(messages[lang]),Object.keys(messages.fr));
 assert.ok(Object.values(messages[lang]).every(x=>x.trim().length>0));
 }
});
test('Only supported preferences are restored, with French fallback',()=>{
 for(const code of ['fr','en','es','de',null]){
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>code}});
 assert.equal(initialLocale(),code==='es'||code==='en'?code:'fr');
 }
 Object.defineProperty(globalThis,'localStorage',{configurable:true,get(){throw Error()}});
 assert.equal(initialLocale(),'fr');
 delete (globalThis as any).localStorage;
});

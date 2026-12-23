const test=require('node:test');
const assert=require('node:assert/strict');
const data=require('../universe-data.js');
const storage=require('../universe-storage.js');

function fixture(){
 return data.migrate({
  fighters:[
   {id:'a',name:'Alpha',division:'Flyweight',record:'10-2-1',lastFight:'2025-01-01',rank:'Champion'},
   {id:'b',name:'Bravo',division:'Flyweight',record:'',lastFight:''},
   {id:'c',name:'Charlie',division:'Heavyweight',record:'',lastFight:''},
   {id:'d',name:'Delta',division:'Heavyweight',active:false}
  ],
  events:[
   {id:'one',name:'One',status:'Completed',date:'2025-01-01',fights:[
    {id:'ab',a:'Alpha',b:'Bravo',result:{winner:'Alpha',method:'Decision'}},
    {id:'duplicate',a:'Bravo',b:'Alpha',result:{winner:'Bravo'}},
    {id:'pending',a:'Alpha',b:'Charlie',result:{method:'Decision'}}
   ]},
   {id:'two',name:'Two',status:'Booked',date:'2025-03-01',fights:[
    {id:'draw',a:'Alpha',b:'Charlie',result:{winner:'Draw',method:'Draw'}},
    {id:'nc',a:'Bravo',b:'Charlie',result:{winner:'No contest'}}
   ]}
  ],champions:[]
 });
}
const fighter=(d,id)=>d.fighters.find(f=>f.id===id);
test('completed results count wins, losses and draws once; incomplete and booked bouts do not count',()=>{
 const d=fixture();
 assert.equal(fighter(d,'a').record,'10-2-1');
 assert.deepEqual(fighter(d,'a').recordBaseline,{wins:9,losses:2,draws:1});
 assert.equal(fighter(d,'b').record,'0-1-0');
 assert.equal(fighter(d,'c').record,'0-0-0');
 d.events[1].status='Completed';data.recalculateRecords(d);
 assert.equal(fighter(d,'a').record,'10-2-2');
 assert.equal(fighter(d,'c').record,'0-0-1');
 assert.equal(fighter(d,'c').lastFight,'2025-03-01');
 assert.equal(fighter(d,'b').record,'0-1-0');
});
test('reopening, editing results, dates and participants recomputes from the baseline',()=>{
 const d=fixture(), ranks=JSON.stringify(d.rankings), champions=JSON.stringify(d.champions);
 d.events[0].status='Booked';data.recalculateRecords(d);
 assert.equal(fighter(d,'a').record,'9-2-1');
 assert.equal(fighter(d,'a').lastFight,'');
 assert.equal(fighter(d,'b').record,'0-0-0');
 d.events[0].status='Completed';
 d.events[0].date='2025-02-10';
 d.events[0].fights[0].result={winnerId:'b'};
 data.recalculateRecords(d);
 assert.equal(fighter(d,'a').record,'9-3-1');
 assert.equal(fighter(d,'b').record,'1-0-0');
 assert.equal(fighter(d,'a').lastFight,'2025-02-10');
 d.events[0].fights[0].fighterBId='c';
 d.events[0].fights[0].result={winnerId:'c'};
 d.events[0].fights[1].result='';
 data.recalculateRecords(d);
 assert.equal(fighter(d,'b').record,'0-0-0');
 assert.equal(fighter(d,'b').lastFight,'');
 assert.equal(fighter(d,'c').record,'1-0-0');
 assert.equal(JSON.stringify(d.rankings),ranks);
 assert.equal(JSON.stringify(d.champions),champions);
});
test('recalculation is idempotent and preserves unknown legacy text',()=>{
 const d=fixture();fighter(d,'c').legacyRecordText='Unverified 4-1';
 const once=JSON.stringify(data.recalculateRecords(d));
 assert.equal(JSON.stringify(data.recalculateRecords(d)),once);
 assert.equal(fighter(d,'c').legacyRecordText,'Unverified 4-1');
});
test('copied bouts on matching event cards count once while later rematches remain separate',()=>{
 const d=fixture();
 const original=d.events[0];
 original.number='UFC 336';
 const copy=structuredClone(original);
 copy.id='copy';
 d.events.push(copy);
 data.recalculateRecords(d);
 assert.equal(fighter(d,'a').record,'10-2-1');
 assert.equal(fighter(d,'b').record,'0-1-0');
 copy.date='2025-01-02'; // The same numbered event is still a copy.
 data.recalculateRecords(d);
 assert.equal(fighter(d,'b').record,'0-1-0');
 copy.number='UFC 999'; // A separately dated event can reuse a legacy bout ID.
 data.recalculateRecords(d);
 assert.equal(fighter(d,'b').record,'0-2-0');
});
test('Pound-for-Pound is manual, independent, ordered and restricted to active IDs',()=>{
 const d=fixture(), ranks=JSON.stringify(d.rankings);
 data.addP4P(d,'a');data.addP4P(d,'c');data.addP4P(d,'b');
 assert.throws(()=>data.addP4P(d,'a'),/already/);
 assert.throws(()=>data.addP4P(d,'d'),/active/);
 assert.throws(()=>data.addP4P(d,'missing'),/active/);
 data.moveP4P(d,3,1);assert.deepEqual(d.poundForPound,['b','a','c']);
 data.removeP4P(d,'a');assert.deepEqual(d.poundForPound,['b','c']);
 assert.throws(()=>data.moveP4P(d,0,1));
 d.events[1].status='Completed';data.recalculateRecords(d);
 assert.deepEqual(d.poundForPound,['b','c']);
 assert.equal(JSON.stringify(d.rankings),ranks);
});
test('Pound-for-Pound survives JSON round trips and invalid imports are rejected',()=>{
 const d=fixture();data.addP4P(d,'c');
 const imported=data.migrate(JSON.parse(JSON.stringify(d)));
 assert.deepEqual(imported.poundForPound,['c']);
 for(const p of [['c','c'],['d'],['missing'],[null],{}]){
  const bad=structuredClone(d);bad.poundForPound=p;
  assert.throws(()=>data.migrate(bad),/Pound-for-Pound/);
 }
});
test('older V2 data is upgraded with a retained pre-update copy',async()=>{
 const old=fixture();
 delete old.poundForPound;
 for(const f of old.fighters){delete f.recordBaseline;delete f.lastFightBaseline;delete f.legacyRecordText}
 const raw=JSON.stringify(old),values=new Map([[storage.V2,raw]]);
 const local={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)};
 const locks={request:(_,fn)=>Promise.resolve().then(fn)};
 const store=storage.create(local,locks), upgraded=await store.open({});
 assert.equal(values.get(storage.UPDATE_BACKUP),raw);
 assert.deepEqual(upgraded.poundForPound,[]);
 assert.equal(fighter(upgraded,'a').record,'10-2-1');
 const saved=values.get(storage.V2);
 await storage.create(local,locks).open({});
 assert.equal(values.get(storage.V2),saved);
 assert.equal(values.get(storage.UPDATE_BACKUP),raw);
});
test('failed upgrade backup leaves existing V2 untouched',async()=>{
 const old=fixture();delete old.poundForPound;
 const raw=JSON.stringify(old),values=new Map([[storage.V2,raw]]);
 const local={getItem:k=>values.get(k)??null,setItem:(k,v)=>{if(k===storage.UPDATE_BACKUP)throw Error('full');values.set(k,v)}};
 await assert.rejects(storage.create(local,{request:(_,fn)=>Promise.resolve().then(fn)}).open({}),/full/);
 assert.equal(values.get(storage.V2),raw);
});

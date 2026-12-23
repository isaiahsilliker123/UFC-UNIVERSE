const test=require('node:test');
const assert=require('node:assert/strict');
const data=require('../universe-data.js');
const storage=require('../universe-storage.js');

function legacy(){
 return {fighters:[
  {id:'a',name:'Alpha',division:'Flyweight',record:'5-1-0',rank:'Champion'},
  {id:'b',name:'Bravo',division:'Flyweight'},
  {id:'c',name:'Charlie',division:'Flyweight'},
  {id:'d',name:'Delta',division:'Flyweight'}
 ],events:[
  {id:'old',number:'UFC 100',name:'Old event',status:'Completed',date:'2025-01-01',
   fights:[{id:'old-bout',a:'Alpha',b:'Bravo',result:{winner:'Alpha',method:'Decision'}}]},
  {id:'booked',number:'UFC 101',name:'Booked event',status:'Booked',date:'2025-02-01',
   fights:[{id:'booked-bout',a:'Alpha',b:'Charlie',result:''}]}
 ],champions:[]};
}
async function setup(source=legacy()){
 const raw=JSON.stringify(source), values=new Map([[storage.V2,raw]]);
 const local={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)};
 const locks={request:(_,fn)=>Promise.resolve().then(fn)};
 const store=storage.create(local,locks),db=await store.open({});
 return {db,store,values,raw,local,locks};
}
function bout(id,a,b,result){return {id,fighterAId:a,fighterBId:b,result}}
function event(id,date,fights,status='Completed'){return {id,name:id,number:id,date,status,fights}}
test('existing completed events never appear, including after reopening and completing again',async()=>{
 const {db,store,values,raw}=await setup();
 assert.equal(values.get(storage.PROFILE_BACKUP),raw);
 assert.equal(db.events[0].profileHistory,'legacy');
 assert.equal(db.events[1].profileHistory,'pending');
 assert.deepEqual(data.fighterProfileHistory(db,'a'),[]);
 const d=structuredClone(db);
 d.events[0].status='Booked';let saved=await store.commit(d);
 saved.events[0].status='Completed';saved=await store.commit(saved);
 assert.equal(saved.events[0].profileHistory,'legacy');
 assert.deepEqual(data.fighterProfileHistory(saved,'a'),[]);
 assert.equal(saved.fighters[0].record,db.fighters[0].record);
});
test('first completion includes pending and new events; reopening removes them',async()=>{
 const {db,store}=await setup();
 db.events[1].status='Completed';
 db.events[1].fights[0].result={winnerId:'a',method:'Submission'};
 db.events.push(event('new','2025-03-01',[bout('n','a','b',{winnerId:'b',method:'KO/TKO'})]));
 let saved=await store.commit(db);
 assert.equal(saved.events[1].profileHistory,'eligible');
 assert.equal(saved.events[2].profileHistory,'eligible');
 assert.deepEqual(data.fighterProfileHistory(saved,'a').map(f=>[f.opponentId,f.result,f.method]),
  [['b','Loss','KO/TKO'],['c','Win','Submission']]);
 saved.events[2].status='Booked';saved=await store.commit(saved);
 assert.deepEqual(data.fighterProfileHistory(saved,'a').map(f=>f.eventId),['booked']);
 saved.events[2].status='Completed';saved=await store.commit(saved);
 assert.equal(data.fighterProfileHistory(saved,'a').length,2);
});
test('latest three include draws and no contests and reflect corrections and renames',async()=>{
 const {db,store}=await setup();
 db.events.push(
  event('one','2025-03-01',[bout('1','a','b',{winnerId:'a',method:'Decision'})]),
  event('two','2025-04-01',[bout('2','a','c',{winner:'Draw',method:'Draw'})]),
  event('three','2025-05-01',[bout('3','a','d',{winner:'No contest',method:'No contest'})]),
  event('four','2025-06-01',[bout('4','a','b',{winnerId:'b',method:'Submission'})])
 );
 let saved=await store.commit(db);
 assert.deepEqual(data.fighterProfileHistory(saved,'a').map(x=>x.result),['Loss','No Contest','Draw']);
 saved.fighters.find(f=>f.id==='b').name='Bravo renamed';
 saved.events.find(e=>e.id==='four').date='2025-02-15';
 saved.events.find(e=>e.id==='three').fights[0].fighterBId='b';
 saved.events.find(e=>e.id==='three').fights[0].result={winnerId:'a',method:'Decision'};
 saved=await store.commit(saved);
 const rows=data.fighterProfileHistory(saved,'a');
 assert.deepEqual(rows.map(x=>[x.eventId,x.result,x.opponentId]),[['three','Win','b'],['two','Draw','c'],['one','Win','b']]);
 assert.equal(saved.fighters.find(f=>f.id===rows[0].opponentId).name,'Bravo renamed');
 assert.equal(data.fighterProfileHistory(saved,'d').length,0);
});
test('incomplete and duplicate bouts are excluded without changing rankings or records',async()=>{
 const {db,store}=await setup(),ranks=JSON.stringify(db.rankings),p4p=JSON.stringify(db.poundForPound),titles=JSON.stringify(db.champions);
 const first=event('new','2025-03-01',[bout('x','a','b',{winnerId:'a',method:'Decision'}),bout('y','a','c',{method:'Decision'})]);
 const copy=structuredClone(first);copy.id='copy';copy.fights[0].id='different-bout-id';
 db.events.push(first,copy);
 const saved=await store.commit(db);
 assert.equal(data.fighterProfileHistory(saved,'a').length,1);
 assert.equal(data.fighterProfileHistory(saved,'c').length,0);
 assert.equal(JSON.stringify(saved.rankings),ranks);
 assert.equal(JSON.stringify(saved.poundForPound),p4p);
 assert.equal(JSON.stringify(saved.champions),titles);
});
test('old and new JSON backups preserve the cutoff and new history',async()=>{
 const old=data.migrate(legacy());
 delete old.profileHistoryVersion;
 for(const e of old.events){delete e.profileHistory;delete e.profileCompletedAt}
 const upgraded=data.migrate(old);
 assert.deepEqual(data.fighterProfileHistory(upgraded,'a'),[]);
 const {store}=await setup(upgraded);
 upgraded.events.push(event('new','2025-07-01',[bout('n','a','b',{winnerId:'a',method:'Decision'})]));
 const saved=await store.commit(upgraded);
 const imported=data.migrate(JSON.parse(JSON.stringify(saved)));
 assert.equal(data.fighterProfileHistory(imported,'a')[0].eventId,'new');
 assert.equal(imported.fighters[0].record,saved.fighters[0].record);
 assert.throws(()=>data.migrate({...imported,profileHistoryVersion:99}));
});

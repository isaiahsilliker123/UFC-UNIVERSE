const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const data=require('../universe-data.js');
const storage=require('../universe-storage.js');
const root=path.resolve(__dirname,'..');
const legacy=()=>({
 fighters:[{id:'a',name:'Alex One',division:'Lightweight',rank:'#2',recovery:90,lastFight:'2025-01-01'},
  {id:'b',name:'Ben Two',division:'Lightweight',rank:'Champion',recovery:60},
  {id:'u',name:'Unranked One',division:'Lightweight'},
  {id:'v',name:'Unranked Two',division:'Lightweight'}],
 events:[
  {id:'336',number:'UFC 336',name:'UFC 336',date:'2025-01-01',status:'Completed',notes:'Keep',fights:[
   {id:'bout',a:'Alex One',b:'Ben Two',division:'Lightweight',rounds:5,title:true,
    result:{winner:'Alex One',method:'Submission',round:2,date:'2025-01-01'}}]},
  {id:'337',number:'UFC 337',name:'UFC 337',fights:[]},
  {id:'338',number:'UFC 338',name:'UFC 338',fights:[]}],
 champions:[{id:'c',name:'Ben Two',division:'Lightweight',defenses:2}]
});
function shared(initial={}) {
 const values=new Map(Object.entries(initial));
 let queue=Promise.resolve();
 return {values,localStorage:{getItem:k=>values.has(k)?values.get(k):null,setItem:(k,v)=>values.set(k,String(v))},
  locks:{request:(_,fn)=>{const next=queue.then(fn);queue=next.catch(()=>{});return next}}};
}
async function app(sharedStore=shared(),locks=sharedStore.locks) {
 const elements=new Map(), alerts=[], listeners={};let reloaded=false;
 function element(s){
  if(!elements.has(s)){
   const events={};
   elements.set(s,{value:'',innerHTML:'',textContent:'',hidden:false,events,
    classList:{add(){},remove(){},toggle(){}},addEventListener(name,fn){events[name]=fn}});
  }
  return elements.get(s);
 }
 const context=vm.createContext({
  document:{querySelector:element,querySelectorAll:()=>[]},
  localStorage:sharedStore.localStorage,navigator:{locks},
  location:{protocol:'file:',reload:()=>{reloaded=true}},
  window:{addEventListener:(name,fn)=>{listeners[name]=fn}},
  structuredClone,alert:m=>alerts.push(m),confirm:()=>true,console
 });
 const run=s=>vm.runInContext(s,context);
 for(const file of ['universe-data.js','universe-storage.js','app.js'])
  vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),context,{filename:file});
 await run('ready');
 return {context,run,element,alerts,listeners,reloaded:()=>reloaded};
}
async function importFile(a,value){
 await a.element('#importFile').onchange({target:{files:[{text:async()=>typeof value==='string'?value:JSON.stringify(value)}],value:''}});
}
test('V1 migration preserves events, results, dates and original storage',async()=>{
 const raw=JSON.stringify(legacy()), s=shared({ufcUniverseV1:raw}), a=await app(s);
 const m=JSON.parse(s.values.get(storage.V2));
 assert.equal(s.values.get(storage.V1),raw);
 assert.deepEqual(m.events.map(e=>e.number),['UFC 336','UFC 337','UFC 338']);
 assert.equal(m.events[0].fights[0].fighterAId,'a');
 assert.equal(m.events[0].fights[0].result.winnerId,'a');
 assert.equal(m.events[0].fights[0].result.method,'Submission');
 assert.equal(m.fighters[0].lastFight,'2025-01-01');
 assert.equal('recovery' in m.fighters[0],false);
 assert.equal(m.rankings.Lightweight.championId,'b');
 assert.equal(m.rankings.Lightweight.contenders[1],'a');
 assert.equal(Object.keys(m.rankings).length,8);
 assert.equal(a.run('storageBlocked'),false);
});
test('identity and duplicate ranking conflicts remain actionable',()=>{
 const source=legacy();
 source.fighters.push({id:'other',name:'Alex One',division:'Lightweight',rank:'#2'});
 const m=data.migrate(source), notes=data.reviewNotes(m);
 const identity=notes.find(n=>n.type==='identity'), rank=notes.find(n=>n.type==='rank');
 assert.deepEqual(identity.candidateIds,['a','other']);
 assert.equal(m.rankings.Lightweight.contenders[1],null);
 assert.deepEqual(rank.candidateIds,['a','other']);
 data.resolveIdentity(m,identity.placeholderId,'a');
 assert.equal(m.events[0].fights[0].fighterAId,'a');
 assert.equal(m.events[0].fights[0].result.winnerId,'a');
});
test('missing names are preserved as inactive records and duplicates rejected',()=>{
 const source=legacy();source.events[1].fights.push({id:'x',a:'Unknown',b:'Ben Two',rounds:3,result:''});
 const m=data.migrate(source), b=m.events[1].fights[0];
 assert.equal(m.fighters.find(f=>f.id===b.fighterAId).active,false);
 assert.throws(()=>data.addFighter(m,'  ALEX  ONE ','Lightweight'));
 assert.throws(()=>data.addFighter(m,'Unknown','Lightweight'));
});
test('rename and removal preserve historical references',async()=>{
 const s=shared({ufcUniverseV1:JSON.stringify(legacy())}),a=await app(s);
 for(const [k,v] of Object.entries({'#fn':'Alex Renamed','#fd':'Lightweight','#fr':'10-2','#fl':'2025-01-01','#fnotes':'note'}))a.element(k).value=v;
 await a.run("saveFighter('a')");
 a.run("rankingDivision='Lightweight'");await a.run('removeRanking(2)');await a.run("toggleFighter('a')");
 assert.equal(a.run("boutName(db.events[0].fights[0],'a')"),'Alex Renamed');
 assert.equal(JSON.parse(s.values.get(storage.V2)).fighters[0].active,false);
 assert.equal((await app(s)).run("fighterName('a')"),'Alex Renamed');
});
test('two tabs cannot overwrite each other, including simultaneous saves',async()=>{
 const s=shared({ufcUniverseV1:JSON.stringify(legacy())});
 const [a,b]=await Promise.all([app(s),app(s)]);
 await Promise.all([a.run("toggleFighter('u')"),b.run("toggleFighter('v')")]);
 const saved=JSON.parse(s.values.get(storage.V2));
 assert.equal(saved.fighters[2].active,false);
 assert.notEqual(saved.fighters[3].active,false);
 assert.match(b.alerts.at(-1),/Another tab/);
 b.listeners.storage({key:storage.V2});
 assert.match(b.element('#storageNotice').innerHTML,/Another tab/);
});
test('outdated V1 changes are preserved, block V2 writes and require acknowledgement',async()=>{
 const s=shared({ufcUniverseV1:JSON.stringify(legacy())}),a=await app(s);
 const before=s.values.get(storage.V2), changed=legacy();changed.events[0].notes='Old tab edit';
 s.localStorage.setItem(storage.V1,JSON.stringify(changed));
 a.listeners.storage({key:storage.V1});
 assert.match(a.element('#storageNotice').innerHTML,/older app changed V1/);
 await a.run("toggleFighter('u')");
 assert.equal(s.values.get(storage.V2),before);
 assert.equal(JSON.parse(s.values.get(storage.V1)).events[0].notes,'Old tab edit');
 await a.run('acknowledgeLegacy()');
 assert.equal(a.reloaded(),true);
 assert.equal(JSON.parse(s.values.get(storage.V2)).fighters[0].active,true);
});
test('invalid imports leave current data and backup untouched',async()=>{
 const s=shared({ufcUniverseV1:JSON.stringify(legacy())}),a=await app(s),before=s.values.get(storage.V2);
 const badDates=['2025-02-30','not a date',123,null];
 for(const date of badDates){
  const input=legacy();input.events[0].date=date;
  await importFile(a,input);
  assert.equal(s.values.get(storage.V2),before);assert.equal(s.values.has(storage.BACKUP),false);
 }
 const wrong=legacy();wrong.events[0].fights[0].rounds='5';
 await importFile(a,wrong);await importFile(a,'{broken');
 assert.equal(s.values.get(storage.V2),before);
 assert.match(a.alerts.at(-1),/Backup rejected/);
});
test('valid import saves a previous copy and reports rendering failure accurately',async()=>{
 const s=shared({ufcUniverseV1:JSON.stringify(legacy())}),a=await app(s),before=s.values.get(storage.V2);
 a.run("render=()=>{throw Error('display failed')}");
 const incoming=legacy();incoming.events[0].notes='Imported';
 await importFile(a,incoming);
 assert.equal(s.values.get(storage.BACKUP),before);
 assert.equal(JSON.parse(s.values.get(storage.V2)).events[0].notes,'Imported');
 assert.match(a.alerts.at(-1),/was saved.*could not refresh/);
});
test('failed storage writes during import leave the active database unchanged',async()=>{
 const s=shared({ufcUniverseV1:JSON.stringify(legacy())}),a=await app(s),before=s.values.get(storage.V2);
 const set=s.localStorage.setItem;
 s.localStorage.setItem=(k,v)=>{if(k===storage.V2)throw Error('Storage full');set(k,v)};
 await importFile(a,legacy());
 assert.equal(s.values.get(storage.V2),before);
 assert.match(a.alerts.at(-1),/Import was not saved/);
});
test('correcting a result recalculates latest dates across recorded bouts',async()=>{
 const source=legacy();
 source.events[1].status='Completed';
 source.events[1].date='2025-03-01';
 source.events[1].fights=[{id:'later',a:'Alex One',b:'Ben Two',rounds:3,result:{winner:'Ben Two',round:1,date:'2025-03-01'}}];
 source.fighters[0].lastFight=source.fighters[1].lastFight='2025-03-01';
 const s=shared({ufcUniverseV1:JSON.stringify(source)}),a=await app(s);
 const ranks=a.run('JSON.stringify(db.rankings)');
 for(const [k,v] of Object.entries({'#rw':'fighter:b','#rm':'KO/TKO','#rr':'1','#rd':'2024-12-01'}))a.element(k).value=v;
 await a.run("saveFightResult('337','later')");
 assert.equal(a.run("db.fighters[0].lastFight"),'2025-03-01');
 for(const [k,v] of Object.entries({'#evNum':'UFC 337','#evName':'UFC 337','#evLoc':'','#evDate':'2024-12-01','#evStatus':'Completed','#evNotes':''}))a.element(k).value=v;
 await a.run("saveEvent('337')");
 assert.equal(a.run("db.fighters[0].lastFight"),'2025-01-01');
 assert.equal(a.run("db.fighters[1].lastFight"),'2025-01-01');
 assert.equal(a.run('JSON.stringify(db.rankings)'),ranks);
});
test('unsupported write coordination leaves stored data untouched',async()=>{
 const s=shared({ufcUniverseV1:JSON.stringify(legacy())}),a=await app(s,null);
 assert.equal(s.values.has(storage.V2),false);
 await a.run("toggleFighter('u')");
 assert.equal(s.values.has(storage.V2),false);
 assert.match(a.alerts.at(-1),/cannot coordinate writes/);
});
test('invalid stored data and unsupported versions are never replaced with seed',async()=>{
 const s=shared({ufcUniverseV1:'{broken'});await app(s);
 assert.equal(s.values.get(storage.V1),'{broken');assert.equal(s.values.has(storage.V2),false);
 assert.throws(()=>data.migrate({...legacy(),schemaVersion:99}));
});
test('legacy V2 notes remain reviewable and invalid nested fields are rejected',()=>{
 const m=data.migrate(legacy());
 m.migrationNotes=['Duplicate rank in Lightweight: Alex One'];
 assert.equal(data.reviewNotes(m)[0].type,'rank');
 m.events[0].fights[0].result.date='2025-13-01';
 assert.throws(()=>data.validate(m));
});
test('cached assets and content-derived cache version are current',()=>{
 const sw=fs.readFileSync(path.join(root,'sw.js'),'utf8');
 const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
 for(const file of ['index.html','manifest.webmanifest','icons/icon-192.png','icons/icon-512.png']){
  assert.ok(sw.includes("'./"+file+"'"));
  assert.ok(fs.existsSync(path.join(root,file)));
 }
 const result=require('node:child_process').spawnSync(process.execPath,[path.join(root,'scripts/update-cache-version.cjs'),'--check'],{encoding:'utf8'});
 assert.equal(result.status,0,result.stderr);
});
test('a stale tab cannot import over a newer save',async()=>{
 const s=shared({ufcUniverseV1:JSON.stringify(legacy())}),[a,b]=await Promise.all([app(s),app(s)]);
 await a.run("toggleFighter('u')");
 const current=s.values.get(storage.V2);
 await importFile(b,legacy());
 assert.equal(s.values.get(storage.V2),current);
 assert.equal(s.values.has(storage.BACKUP),false);
 assert.match(b.alerts.at(-1),/Another tab/);
});
test('review controls resolve identity and rank without discarding history',async()=>{
 const source=legacy();source.fighters.push({id:'other',name:'Alex One',division:'Lightweight',rank:'#2'});
 const s=shared({ufcUniverseV1:JSON.stringify(source)}),a=await app(s);
 const notes=JSON.parse(s.values.get(storage.V2)).migrationNotes;
 assert.equal(notes[0].type,'identity');assert.equal(notes[1].type,'rank');
 a.element('#reviewChoice0').value='a';await a.run('resolveReview(0)');
 a.element('#reviewChoice0').value='other';await a.run('resolveReview(0)');
 const saved=JSON.parse(s.values.get(storage.V2));
 assert.equal(saved.events[0].fights[0].fighterAId,'a');
 assert.equal(saved.rankings.Lightweight.contenders[1],'other');
 assert.equal(saved.migrationNotes.length,0);
});
test('a failed save restores the loaded snapshot',async()=>{
 const s=shared({ufcUniverseV1:JSON.stringify(legacy())}),a=await app(s);
 const before=s.values.get(storage.V2);
 s.localStorage.setItem=()=>{throw Error('Storage full')};
 await a.run("toggleFighter('u')");
 assert.equal(s.values.get(storage.V2),before);
 assert.equal(a.run('db.fighters[2].active'),true);
});
test('correcting the event date can move the latest fight date backward',async()=>{
 const s=shared({ufcUniverseV1:JSON.stringify(legacy())}),a=await app(s);
 for(const [k,v] of Object.entries({'#rw':'fighter:a','#rm':'Submission','#rr':'2','#rd':'2024-12-01'}))a.element(k).value=v;
 await a.run("saveFightResult('336','bout')");
 assert.equal(a.run('db.fighters[0].lastFight'),'2025-01-01');
 for(const [k,v] of Object.entries({'#evNum':'UFC 336','#evName':'UFC 336','#evLoc':'','#evDate':'2024-12-01','#evStatus':'Completed','#evNotes':''}))a.element(k).value=v;
 await a.run("saveEvent('336')");
 assert.equal(a.run('db.fighters[0].lastFight'),'2024-12-01');
});
test('an existing untracked V2 requires review when V1 also exists',async()=>{
 const s=shared({ufcUniverseV1:JSON.stringify(legacy()),ufcUniverseV2:JSON.stringify(data.migrate(legacy()))});
 const a=await app(s),before=s.values.get(storage.V2);
 assert.match(a.element('#storageNotice').innerHTML,/predates upgrade tracking/);
 await a.run("toggleFighter('u')");
 assert.equal(s.values.get(storage.V2),before);
 await a.run('acknowledgeLegacy()');
 assert.equal(JSON.parse(s.values.get(storage.V2)).legacyReviewRequired,false);
});

test('manual rankings support all divisions and positions without changing fight history',()=>{
 const m=data.migrate(legacy()),events=JSON.stringify(m.events);
 assert.equal(data.divisions.length,8);
 for(const division of data.divisions){
  const f=data.addFighter(m,'Contender '+division,division);
  data.addContender(m,division,15,f.id);
  assert.equal(m.rankings[division].contenders[14],f.id);
  data.moveContender(m,division,15,1);
  assert.equal(m.rankings[division].contenders[0],f.id);
  data.removeContender(m,division,1);
  assert.equal(m.rankings[division].contenders[0]??null,null);
 }
 assert.equal(JSON.stringify(m.events),events);
 assert.equal(data.validate(m),m);
});
test('ranking validation rejects duplicates, occupied slots, inactive and wrong-division fighters',()=>{
 const m=data.migrate(legacy());
 const inactive=data.addFighter(m,'Inactive','Lightweight');inactive.active=false;
 const other=data.addFighter(m,'Other Division','Flyweight');
 assert.throws(()=>data.addContender(m,'Lightweight',1,'a'),/already ranked/);
 assert.throws(()=>data.addContender(m,'Lightweight',1,'b'),/already ranked/);
 assert.throws(()=>data.addContender(m,'Lightweight',1,inactive.id),/active/);
 assert.throws(()=>data.addContender(m,'Lightweight',1,other.id),/different/);
 assert.throws(()=>data.addContender(m,'Lightweight',16,'a'),/#1 to #15/);
 const fresh=data.addFighter(m,'Fresh','Lightweight');
 assert.throws(()=>data.addContender(m,'Lightweight',2,fresh.id),/occupied/);
 assert.throws(()=>data.setRankingChampion(m,'Lightweight',inactive.id),/active/);
});
test('champion replacement and removal preserve title entries and clear promoted slots',()=>{
 const m=data.migrate(legacy()),old=m.champions[0],events=JSON.stringify(m.events);
 data.setRankingChampion(m,'Lightweight','a',3);
 assert.equal(m.rankings.Lightweight.championId,'a');
 assert.equal(m.rankings.Lightweight.contenders[1]??null,null);
 assert.equal(old.current,false);
 assert.equal(old.defenses,2);
 const newEntry=data.currentChampionEntry(m,'Lightweight');
 assert.equal(newEntry.defenses,3);
 data.setRankingChampion(m,'Lightweight','a',4);
 assert.equal(newEntry.defenses,4);
 data.setRankingChampion(m,'Lightweight',null);
 assert.equal(m.rankings.Lightweight.championId,null);
 assert.equal(newEntry.current,false);
 assert.equal(JSON.stringify(m.events),events);
 assert.doesNotThrow(()=>data.validate(m));
});
test('moving through occupied and empty slots preserves other contenders',()=>{
 const m=data.migrate(legacy());
 const c=data.addFighter(m,'Third','Lightweight'),d=data.addFighter(m,'Fourth','Lightweight');
 data.addContender(m,'Lightweight',1,c.id);data.addContender(m,'Lightweight',4,d.id);
 data.moveContender(m,'Lightweight',4,1);
 assert.deepEqual(Array.from({length:4},(_,i)=>m.rankings.Lightweight.contenders[i]??null),[d.id,c.id,'a',null]);
 data.removeContender(m,'Lightweight',2);
 assert.deepEqual(m.rankings.Lightweight.contenders.slice(0,3),[d.id,null,'a']);
 assert.throws(()=>data.moveContender(m,'Lightweight',2,1),/no contender/);
});
test('rankings persist across reload and JSON import, and fight results never change them',async()=>{
 const source=legacy();source.fighters.push({id:'c3',name:'Third',division:'Lightweight'});
 const s=shared({ufcUniverseV1:JSON.stringify(source)}),a=await app(s);
 await a.run("rankingDivision='Lightweight'");a.element('#rankFighter').value='c3';
 await a.run('addRanking(1)');
 await a.run('moveRanking(1,3)');
 const exported=JSON.parse(s.values.get(storage.V2));
 assert.equal(exported.rankings.Lightweight.contenders[2],'c3');
 const reloaded=await app(s);
 assert.equal(reloaded.run('db.rankings.Lightweight.contenders[2]'),'c3');
 const fresh=await app(shared());await importFile(fresh,exported);
 assert.equal(fresh.run('db.rankings.Lightweight.contenders[2]'),'c3');
 const before=fresh.run('JSON.stringify(db.rankings)'),champions=fresh.run('JSON.stringify(db.champions)');
 for(const [k,v] of Object.entries({'#rw':'fighter:b','#rm':'KO/TKO','#rr':'1','#rd':'2025-02-01'}))fresh.element(k).value=v;
 await fresh.run("saveFightResult('336','bout')");
 assert.equal(fresh.run('JSON.stringify(db.rankings)'),before);
 assert.equal(fresh.run('JSON.stringify(db.champions)'),champions);
});
test('clicking Rankings opens every empty division without changing saved data',async()=>{
 const empty=data.migrate({fighters:[],events:[],champions:[]});
 const raw=JSON.stringify(empty),s=shared({[storage.V2]:raw}),a=await app(s);
 assert.equal(a.run('storageBlocked'),false);
 const before=s.values.get(storage.V2);
 a.element('#tabs').events.click({target:{closest:()=>({dataset:{page:'rankings'}})}});
 assert.equal(a.run('page'),'rankings');
 assert.equal((a.element('#main').innerHTML.match(/class="ranking-card"/g)||[]).length,9);
 for(const division of data.divisions){
  a.run('openRankingCard('+data.divisions.indexOf(division)+')');
  const html=a.element('#main').innerHTML;
  assert.ok(html.includes(division+' rankings'));
  assert.match(html,/All rankings/);
  assert.match(html,/Vacant/);
  assert.equal((html.match(/class="ranking-row"/g)||[]).length,15);
  a.run('rankingBack()');
 }
 assert.equal(s.values.get(storage.V2),before);
});
test('page scripts and offline cache use the same release version',()=>{
 const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
 const sw=fs.readFileSync(path.join(root,'sw.js'),'utf8');
 const versions=[];
 for(const file of ['universe-data.js','universe-storage.js','app.js']){
  const tag=html.match(new RegExp('src="\\./'+file.replace(/\./g,'\\.')+'\\?v=([a-f0-9]+)"'));
  assert.ok(tag,'Missing versioned script '+file);
  assert.ok(sw.includes("'./"+file+'?v='+tag[1]+"'"),'Missing cached script '+file);
  versions.push(tag[1]);
 }
 assert.equal(new Set(versions).size,1);
});
test('ranking screen shows 15 slots and roster changes cannot silently invalidate rankings',async()=>{
 const a=await app(shared({ufcUniverseV1:JSON.stringify(legacy())}));
 a.run("nav('rankings'); openRankingCard(3)");
 const html=a.element('#main').innerHTML;
 assert.match(html,/Champion/);assert.match(html,/#15/);
 assert.equal((html.match(/class="ranking-row"/g)||[]).length,15);
 await a.run("toggleFighter('a')");
 assert.match(a.alerts.at(-1),/rankings/);
 for(const [k,v] of Object.entries({'#fn':'Alex One','#fd':'Flyweight','#fr':'','#fl':'2025-01-01','#fnotes':''}))a.element(k).value=v;
 await a.run("saveFighter('a')");
 assert.equal(a.run("db.fighters.find(f=>f.id==='a').division"),'Lightweight');
});
test('legacy migration preserves inactive and mismatched entries without ranking them',()=>{
 const source=legacy();source.fighters[0].active=false;
 source.champions[0].division='Flyweight';
 const m=data.migrate(source);
 assert.equal(m.rankings.Lightweight.contenders.includes('a'),false);
 assert.equal(m.rankings.Flyweight.championId,null);
 assert.equal(m.champions[0].name,'Ben Two');
 assert.equal(m.fighters.find(f=>f.id==='a').rank,'#2');
 assert.equal(m.events[0].fights[0].fighterAId,'a');
 assert.ok(m.migrationNotes.length);
});
test('champion controls persist replacement and removal while preserving title records',async()=>{
 const s=shared({ufcUniverseV1:JSON.stringify(legacy())}),a=await app(s);
 a.run("rankingDivision='Lightweight'; championRankingDialog('Lightweight')");
 assert.match(a.element('#modalBody').innerHTML,/rankChampion/);
 a.element('#rankChampion').value='a';a.element('#rankDefenses').value='2';
 await a.run("saveRankingChampion('Lightweight')");
 const replaced=JSON.parse(s.values.get(storage.V2));
 assert.equal(replaced.rankings.Lightweight.championId,'a');
 assert.equal(replaced.champions.find(c=>c.id==='c').current,false);
 await a.run("removeRankingChampion('Lightweight')");
 const reloaded=await app(s);
 assert.equal(reloaded.run('db.rankings.Lightweight.championId'),null);
 assert.equal(reloaded.run("db.champions.find(c=>c.fighterId==='a').current"),false);
});
test('move dialog provides a destination for all 15 positions',async()=>{
 const a=await app(shared({ufcUniverseV1:JSON.stringify(legacy())}));
 a.run('moveRankingDialog(2)');
 const html=a.element('#modalBody').innerHTML;
 assert.match(html,/#15/);
 assert.ok(html.includes('moveRanking(2,Number(document.querySelector(\'#rankTarget\').value))'));
});
test('identity review cannot link an existing ranking to an ineligible fighter',()=>{
 const source=legacy();source.fighters.push({id:'other',name:'Alex One',division:'Lightweight'});
 const m=data.migrate(source),placeholder=m.migrationNotes.find(n=>n.type==='identity').placeholderId;
 m.rankings.Lightweight.contenders[0]=placeholder;
 m.fighters.find(f=>f.id==='u').active=false;
 assert.throws(()=>data.resolveIdentity(m,placeholder,'u'),/rankings/);
 assert.equal(m.events[0].fights[0].fighterAId,placeholder);
});
test('V2 imports reject ineligible and duplicate ranked fighters without replacing data',async()=>{
 const s=shared({ufcUniverseV1:JSON.stringify(legacy())}),a=await app(s);
 const before=s.values.get(storage.V2);
 for(const change of [
  m=>{m.fighters.find(f=>f.id==='a').active=false},
  m=>{m.fighters.find(f=>f.id==='a').division='Flyweight'},
  m=>{m.fighters.find(f=>f.id==='b').active=false},
  m=>{m.rankings.Lightweight.contenders.push('b')},
  m=>{m.rankings.Lightweight.contenders.push('a')},
  m=>{m.rankings.Lightweight.championId=false}
 ]){
  const incoming=JSON.parse(before);change(incoming);
  assert.throws(()=>data.validate(incoming));
  await importFile(a,incoming);
  assert.equal(s.values.get(storage.V2),before);
  assert.equal(s.values.has(storage.BACKUP),false);
 }
});
test('conflicting legacy title entries require review and retain title history',()=>{
 const source=legacy();
 source.fighters[1].rank='';
 source.champions.push({id:'c2',name:'Alex One',division:'Lightweight',defenses:1});
 source.champions.push({id:'old',name:'Unranked One',division:'Lightweight',current:false,defenses:4});
 const m=data.migrate(source),note=m.migrationNotes.find(n=>n.type==='champion');
 assert.equal(m.rankings.Lightweight.championId,null);
 assert.deepEqual(new Set(note.candidateIds),new Set(['a','b']));
 assert.equal(m.champions.length,3);
 data.setRankingChampion(m,'Lightweight','a');
 assert.equal(m.champions.find(c=>c.id==='old').defenses,4);
 assert.equal(m.champions.find(c=>c.id==='c').defenses,2);
});
test('event and bout editing updates records without changing manual rankings',async()=>{
 const s=shared({ufcUniverseV1:JSON.stringify(legacy())}),a=await app(s);
 const ranks=a.run('JSON.stringify(db.rankings)'),titles=a.run('JSON.stringify(db.champions)');
 assert.equal(a.run("db.fighters.find(f=>f.id==='a').record"),'1-0-0');
 for(const [k,v] of Object.entries({'#evNum':'UFC 336','#evName':'UFC 336','#evLoc':'','#evDate':'2025-01-01','#evStatus':'Booked','#evNotes':''}))a.element(k).value=v;
 await a.run("saveEvent('336')");
 assert.equal(a.run("db.fighters.find(f=>f.id==='a').record"),'0-0-0');
 a.element('#evStatus').value='Completed';await a.run("saveEvent('336')");
 assert.equal(a.run("db.fighters.find(f=>f.id==='a').record"),'1-0-0');
 for(const [k,v] of Object.entries({'#editA':'a','#editB':'u','#editDiv':'Lightweight','#editRounds':'5','#editTitle':'yes'}))a.element(k).value=v;
 await a.run("saveEditedBout('336','bout')");
 assert.equal(a.run("db.fighters.find(f=>f.id==='b').record"),'0-0-0');
 assert.equal(a.run("db.events[0].fights[0].result"),'');
 for(const [k,v] of Object.entries({'#rw':'Draw','#rm':'KO/TKO','#rr':'3','#rd':'2025-01-01'}))a.element(k).value=v;
 await a.run("saveFightResult('336','bout')");
 assert.equal(a.run("db.fighters.find(f=>f.id==='a').record"),'0-0-1');
 assert.equal(a.run("db.fighters.find(f=>f.id==='u').record"),'0-0-1');
 await a.run("clearFightResult('336','bout')");
 assert.equal(a.run("db.fighters.find(f=>f.id==='u').record"),'0-0-0');
 assert.equal(a.run('JSON.stringify(db.rankings)'),ranks);
 assert.equal(a.run('JSON.stringify(db.champions)'),titles);
});
test('Pound-for-Pound UI persists, exports and imports independently and blocks deactivation',async()=>{
 const s=shared({ufcUniverseV1:JSON.stringify(legacy())}),a=await app(s);
 a.run("nav('rankings'); openRankingCard(8)");
 a.element('#p4pFighter').value='u';await a.run('saveP4P()');
 a.element('#p4pFighter').value='v';await a.run('saveP4P()');
 await a.run('moveP4P(2,1)');
 await a.run("toggleFighter('u')");
 assert.match(a.alerts.at(-1),/Pound-for-Pound/);
 const reloaded=await app(s);
 assert.equal(reloaded.run("db.poundForPound.join(',')"),'v,u');
 const exported=JSON.parse(reloaded.run('JSON.stringify(db)'));
 const target=shared(),b=await app(target);
 await importFile(b,exported);
 assert.equal(b.run("db.poundForPound.join(',')"),'v,u');
 assert.equal(b.run('JSON.stringify(db.rankings)'),JSON.stringify(exported.rankings));
 await b.run("removeP4P('u')");
 assert.equal(b.run("db.poundForPound.join(',')"),'v');
 const before=target.values.get(storage.V2);
 exported.poundForPound=['u','u'];await importFile(b,exported);
 assert.equal(target.values.get(storage.V2),before);
 assert.match(b.alerts.at(-1),/Backup rejected/);
});
test('fighter profile opens from the roster and returns to the filtered management view',async()=>{
 const a=await app(shared({ufcUniverseV1:JSON.stringify(legacy())}));
 a.run("nav('fighters')");
 a.element('#fighterSearch').value='Alex';a.run('filterFighters()');
 assert.match(a.element('#rosterResults').innerHTML,/openFighterProfile/);
 assert.match(a.element('#rosterResults').innerHTML,/editFighter/);
 a.run("openFighterProfile('a')");
 assert.equal(a.run('page'),'fighterProfile');
 assert.match(a.element('#main').innerHTML,/Alex One/);
 assert.match(a.element('#main').innerHTML,/No eligible completed fights/);
 a.run("nav('fighters')");
 assert.equal(a.element('#fighterSearch').value,'Alex');
 assert.match(a.element('#main').innerHTML,/Add fighter/);
});

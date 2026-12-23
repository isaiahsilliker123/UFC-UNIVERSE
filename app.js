const $=s=>document.querySelector(s), esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const today=()=>new Date().toISOString().slice(0,10);
const uid=()=>Math.random().toString(36).slice(2,10);
const seed={
 fighters:[
  {id:'f-gaethje',name:'Justin Gaethje',division:'Lightweight',record:'',rank:'Champion',lastFight:'',notes:''},
  {id:'f-tsarukyan',name:'Arman Tsarukyan',division:'Lightweight',record:'',rank:'#2',lastFight:'',notes:''},
  {id:'f-yan',name:'Petr Yan',division:'Bantamweight',record:'',rank:'',lastFight:'',notes:''},
  {id:'f-omalley',name:'Sean O’Malley',division:'Bantamweight',record:'',rank:'',lastFight:'',notes:''},
  {id:'f-merab',name:'Merab Dvalishvili',division:'Bantamweight',record:'',rank:'',lastFight:'',notes:''},
  {id:'f-yadong',name:'Song Yadong',division:'Bantamweight',record:'',rank:'',lastFight:'',notes:''},
  {id:'f-kape',name:'Manel Kape',division:'Flyweight',record:'',rank:'',lastFight:'',notes:''},
  {id:'f-moreno',name:'Brandon Moreno',division:'Flyweight',record:'',rank:'',lastFight:'',notes:''}
 ],
 events:[
  {id:'e336',number:'UFC 336',name:'UFC 336',location:'',date:'',status:'Booked',notes:'Previously booked in your EA UFC 6 universe.',fights:[]},
  {id:'e337',number:'UFC 337',name:'UFC 337',location:'',date:'',status:'Booked',notes:'Previously booked in your EA UFC 6 universe.',fights:[]},
  {id:'e338',number:'UFC 338',name:'UFC 338: Anaheim',location:'Anaheim, California',date:'',status:'Booked',notes:'Custom event plan.',fights:[
   {id:'b1',a:'Justin Gaethje',b:'Arman Tsarukyan',division:'Lightweight',rounds:5,title:true,result:''},
   {id:'b2',a:'Petr Yan',b:'Sean O’Malley',division:'Bantamweight',rounds:5,title:true,result:''},
   {id:'b3',a:'Merab Dvalishvili',b:'Song Yadong',division:'Bantamweight',rounds:5,title:false,result:''},
   {id:'b4',a:'Manel Kape',b:'Brandon Moreno',division:'Flyweight',rounds:3,title:false,result:''}
  ]}
 ],
 champions:[]
};
const store=UniverseStorage.create(localStorage,navigator.locks);
let db, storageBlocked=false, saving=false;
let page='overview', rankingDivision='Flyweight', rankingView='cards', selectedFighterId=null;
let rosterQuery='',rosterDivision='';
function busy(on){
 saving=on;$('#appRoot').inert=on;$('#modalBack').inert=on;
}
function refreshNotice(){
 const notice=$('#storageNotice');
 let state;
 try{state=store.status()}catch(error){notice.hidden=false;notice.textContent='Browser storage is unavailable. Changes cannot be saved.';return}
 const messages=[];
 if(state.stale) messages.push('Another tab changed the V2 database. Saving is blocked until you reload. Export this tab first if it contains unsaved work.');
 if(state.reviewRequired) messages.push('This V2 database predates upgrade tracking. V1 may contain earlier changes. Export and compare both versions before acknowledging V2.');
 else if(state.legacyChanged) messages.push('An older app changed V1 after migration. Export and review V1 before acknowledging the V2 version.');
 else if(state.legacyPresent) messages.push('V1 is retained for recovery. Close older UFC Universe tabs and use this version for edits.');
 else messages.push('Close tabs running older versions before editing. They do not coordinate saves with this version.');
 if(!state.coordinated) messages.push('Writes require a browser with Web Locks support on localhost or HTTPS. Export remains available.');
 notice.hidden=!messages.length;
 notice.innerHTML=messages.map(m=>'<p class="meta">'+esc(m)+'</p>').join('')+
 '<div class="toolbar">'+(state.stale?'<button class="btn small" onclick="reloadApp()">Reload latest</button>':'')+
 (state.legacyPresent?'<button class="btn small" onclick="exportLegacy()">Export V1</button>':'')+
 (state.legacyChanged&&!state.stale&&state.coordinated?'<button class="btn small" onclick="acknowledgeLegacy()">Keep V2 and acknowledge</button>':'')+'</div>';
}
function reloadApp(){if(confirm('Reload the latest saved database? Unsaved work in this tab will be discarded.'))location.reload()}
async function acknowledgeLegacy(){
 if(!confirm('Keep V2 as the working database? Export and review V1 first. This does not merge V1 changes.'))return;
 busy(true);
 try{db=await store.commit(store.snapshot(),{acknowledgeLegacy:true});location.reload()}
 catch(error){alert(error.message);refreshNotice()}
 finally{busy(false)}
}
async function initialize(){
 busy(true);
 try{db=await store.open(seed);render();refreshNotice()}
 catch(error){
  storageBlocked=true;
  $('#main').textContent='Saved data could not be loaded safely. Stored data was left in place. '+error.message;
  document.querySelectorAll('.top-actions button, .tab').forEach(b=>b.disabled=true);
 }finally{busy(false)}
}
async function save(){
 if(storageBlocked||saving)return false;
 busy(true);
 try{db=await store.commit(db);refreshNotice();return true}
 catch(error){
  let state={stale:true};try{state=store.status()}catch(ignored){}
  if(!state.stale&&!state.legacyChanged)db=store.snapshot()||db;
  refreshNotice();alert('Changes were not saved. '+error.message);return false;
 }finally{busy(false)}
}
function allFights(){return db.events.flatMap(e=>e.fights.map(f=>({...f,event:e.name,eventDate:e.date,eventId:e.id})))}
function fighterName(id,fallback=''){return db.fighters.find(f=>f.id===id)?.name||fallback}
function boutName(b,side){return fighterName(b[side==='a'?'fighterAId':'fighterBId'],b[side])}
function nav(p){if(p==='rankings')rankingView='cards';page=p;document.querySelectorAll('.tab').forEach(b=>b.classList.toggle('active',b.dataset.page===(p==='fighterProfile'?'fighters':p)));render()}
$('#tabs').addEventListener('click',e=>{let b=e.target.closest('[data-page]');if(b)nav(b.dataset.page)});
function stat(label,val,sub=''){return `<div class="stat"><span>${label}</span><strong>${val}</strong>${sub?`<em>${sub}</em>`:''}</div>`}
function eventCard(e){return `<article class="event-card"><div class="eyebrow">${esc(e.number||'UFC EVENT')} · ${e.fights.length} BOUTS</div><h3>${esc(e.name)}</h3><div class="meta">${esc(e.location||'Location TBD')} · ${e.date?new Date(e.date+'T12:00:00').toLocaleDateString():'Date TBD'}</div><p><span class="pill ${e.status.toLowerCase()}">${esc(e.status)}</span></p><div class="toolbar"><button class="btn small" onclick="viewEvent('${e.id}')">Manage card</button><button class="btn small ghost" onclick="editEvent('${e.id}')">Edit event</button></div></article>`}
function render(){
 let m=$('#main');
 if(page==='overview'){
 let booked=allFights().length, champs=UniverseData.divisions.filter(d=>db.rankings[d].championId).length;
  m.innerHTML=`<h2>Command Center</h2><p class="sub">Your custom UFC universe, all in one place.</p><div class="grid">${stat('Events',db.events.length)}${stat('Fighters',db.fighters.length)}${stat('Booked bouts',booked)}${stat('Champions tracked',champs)}</div>
  <div class="section-head"><h3>Upcoming events</h3><button class="btn small primary" onclick="newEvent()">＋ New event</button></div><div class="cards">${db.events.filter(e=>e.status!=='Completed').sort((a,b)=>(a.date||'9999').localeCompare(b.date||'9999')).slice(0,4).map(eventCard).join('')||'<div class="empty">No upcoming events yet.</div>'}</div>
  <div class="section-head"><h3>Recent roster</h3><button class="btn small" onclick="nav('fighters')">Open roster →</button></div>${rosterTable(db.fighters.filter(f=>f.active!==false).slice(0,5))}
  <div class="panel"><h3>Quick actions</h3><div class="toolbar"><button class="btn primary" onclick="newEvent()">＋ Create event</button><button class="btn" onclick="newFighter()">＋ Add fighter</button><button class="btn" onclick="newBoutPrompt()">＋ Add a bout</button></div></div>`;
 }else if(page==='events'){
  m.innerHTML=`<div class="section-head"><div><h2>Events</h2><p class="sub">Build cards, schedule dates and record results.</p></div><button class="btn primary" onclick="newEvent()">＋ New event</button></div><div class="cards">${db.events.map(eventCard).join('')||'<div class="empty">No events created yet.</div>'}</div>`;
 }else if(page==='fighters'){
  renderRoster();
 }else if(page==='fighterProfile'){
  renderFighterProfile();
 }else if(page==='schedule'){
  m.innerHTML=`<h2>Event schedule</h2><p class="sub">See booked appearances and event dates.</p><div class="section-head"><h3>Event calendar</h3><div class="toolbar"><button class="btn small" onclick="changeMonth(-1)">←</button><span id="monthLabel" class="pill"></span><button class="btn small" onclick="changeMonth(1)">→</button></div></div><div class="panel"><div class="calendar" id="calendar"></div></div><div class="section-head"><h3>Upcoming fighter bookings</h3></div>${bookingsTable()}`;
  drawCalendar();
 }else if(page==='rankings'){
  renderRankings();
 }else if(page==='titles'){
  renderChampionships();
 }
 if(page==='overview'&&db.migrationNotes?.length){
  m.innerHTML=reviewPanel()+m.innerHTML;
 }
}
function bookingsTable(){let rows=allFights().filter(f=>f.eventDate&&f.eventDate>=today());return rows.length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>Date</th><th>Event</th><th>Matchup</th><th>Division</th></tr></thead><tbody>${rows.sort((a,b)=>a.eventDate.localeCompare(b.eventDate)).map(f=>`<tr><td>${f.eventDate}</td><td>${esc(f.event)}</td><td>${esc(boutName(f,'a'))} vs ${esc(boutName(f,'b'))}</td><td>${esc(f.division)}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No dated fighter bookings yet. Add event dates to populate this list.</div>'}
let calMonth=new Date();function changeMonth(n){calMonth.setMonth(calMonth.getMonth()+n);drawCalendar()}
function drawCalendar(){let y=calMonth.getFullYear(),mo=calMonth.getMonth(),first=new Date(y,mo,1),days=new Date(y,mo+1,0).getDate(),start=first.getDay();$('#monthLabel').textContent=first.toLocaleDateString(undefined,{month:'long',year:'numeric'});let cells=[];for(let i=0;i<start;i++)cells.push('<div class="day muted"></div>');for(let d=1;d<=days;d++){let ds=`${y}-${String(mo+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`,events=db.events.filter(e=>e.date===ds);cells.push(`<div class="day ${ds===today()?'today':''}"><span class="num">${d}</span>${events.map(e=>`<span class="event-dot">${esc(e.number||e.name)}</span>`).join('')}</div>`)}$('#calendar').innerHTML=['S','M','T','W','T','F','S'].map(x=>`<div class="day" style="min-height:auto;text-align:center;color:#93a2b2;font-weight:800">${x}</div>`).join('')+cells.join('')}
function openModal(title,body){$('#modalTitle').textContent=title;$('#modalBody').innerHTML=body;$('#modalBack').classList.add('show')}
function closeModal(){$('#modalBack').classList.remove('show')}$('#closeModal').onclick=closeModal;$('#modalBack').addEventListener('click',e=>{if(e.target.id==='modalBack')closeModal()});
function field(label,id,value='',type='text',extra=''){return `<div class="field"><label for="${id}">${label}</label><input id="${id}" type="${type}" value="${esc(value)}" ${extra}></div>`}
function newEvent(){openModal('Create event',`<div class="form-grid">${field('Event number','evNum','UFC '+(338+db.events.length-3))}${field('Event name','evName','UFC Fight Night')}${field('Location','evLoc')}${field('Date','evDate','','date')}<div class="field"><label>Status</label><select id="evStatus"><option>Draft</option><option selected>Booked</option><option>Completed</option></select></div><div class="field full"><label>Notes</label><input id="evNotes" placeholder="Venue, theme, booking notes…"></div></div><div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" onclick="saveEvent()">Create event</button></div>`)}
async function saveEvent(id){let e=id?db.events.find(x=>x.id===id):{id:uid(),fights:[]};Object.assign(e,{number:$('#evNum').value,name:$('#evName').value||$('#evNum').value,location:$('#evLoc').value,date:$('#evDate').value,status:$('#evStatus').value,notes:$('#evNotes').value});if(!id)db.events.push(e);if(!await save())return;closeModal();render()}
function editEvent(id){let e=db.events.find(x=>x.id===id);openModal('Edit event',`<div class="form-grid">${field('Event number','evNum',e.number)}${field('Event name','evName',e.name)}${field('Location','evLoc',e.location)}${field('Date','evDate',e.date,'date')}<div class="field"><label>Status</label><select id="evStatus">${['Draft','Booked','Completed'].map(s=>`<option ${e.status===s?'selected':''}>${s}</option>`).join('')}</select></div><div class="field full"><label>Notes</label><input id="evNotes" value="${esc(e.notes)}"></div></div><div class="modal-actions"><button class="btn danger" onclick="deleteEvent('${id}')">Delete</button><button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" onclick="saveEvent('${id}')">Save changes</button></div>`)}
async function deleteEvent(id){if(confirm('Delete this event and its card?')){db.events=db.events.filter(e=>e.id!==id);if(!await save())return;closeModal();render()}}
function newBoutPrompt(){if(!db.events.length){alert('Create an event first.');return}newBout(db.events[0].id)}
function downloadJson(text,name){
 const blob=new Blob([text],{type:'application/json'}),a=document.createElement('a');
 a.href=URL.createObjectURL(blob);a.download=name;a.click();URL.revokeObjectURL(a.href);
}
function exportLegacy(){const raw=store.legacyText();if(raw!==null)downloadJson(raw,'ufc-universe-v1-backup.json')}
$('#exportBtn').onclick=()=>downloadJson(JSON.stringify(db,null,2),'ufc-universe-backup.json');
$('#importBtn').onclick=()=>$('#importFile').click();$('#importFile').onchange=async e=>{
 let incoming;
 try{
  const file=e.target.files[0];if(!file)return;
  incoming=UniverseData.migrate(JSON.parse(await file.text()));
  if(!confirm('Replace the current universe with this backup? The current version will be saved locally before replacement.'))return;
 }catch(error){alert('Backup rejected. No data was replaced. '+error.message);e.target.value='';return}
 try{
  busy(true);
  db=await store.commit(incoming,{backup:true});
 }catch(error){alert('Import was not saved. '+error.message);refreshNotice();return}
 finally{busy(false);e.target.value=''}
 refreshNotice();
 try{render();alert('Backup imported.')}
 catch(error){alert('Backup was saved, but the screen could not refresh. Reload the app. '+error.message)}
};

if('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('./sw.js').catch(()=>{});

// Inactive fighters remain addressable by every historical bout.
var showInactive=false;
function rosterTable(fighters){
 return '<div class="table-wrap roster-wrap"><table class="data-table roster-table"><thead><tr><th>Fighter</th><th>Division</th><th>Last fight</th><th>Status</th><th></th></tr></thead><tbody>'+
 fighters.map(f=>'<tr><td><button class="fighter-link" onclick="openFighterProfile(\''+esc(f.id)+'\')" aria-label="View '+esc(f.name)+' profile">'+esc(f.name)+'</button><div class="meta">'+esc(f.record||'Record not entered')+'</div>'+
 (f.legacyRecordText && (!UniverseData.parseRecord(f.legacyRecordText)||/\(/.test(f.legacyRecordText))?'<div class="meta">Original record: '+esc(f.legacyRecordText)+'</div>':'')+
 '</td><td data-label="Division">'+esc(f.division)+'</td><td data-label="Last fight">'+esc(f.lastFight||'—')+'</td><td data-label="Status">'+ (f.active===false?'Inactive':'Active')+'</td><td><button class="btn small" onclick="editFighter(\''+esc(f.id)+'\')">Edit</button></td></tr>').join('')+
 '</tbody></table></div>';
}
function openFighterProfile(id){
 if(!db.fighters.some(f=>f.id===id))return;
 selectedFighterId=id;nav('fighterProfile');
}
function renderFighterProfile(){
 const f=db.fighters.find(x=>x.id===selectedFighterId),m=$('#main');
 if(!f){nav('fighters');return}
 const fights=UniverseData.fighterProfileHistory(db,f.id);
 m.innerHTML='<button class="btn ghost" onclick="nav(\'fighters\')">← Back to fighters</button>'+
 '<section class="profile-summary"><div><div class="eyebrow">Fighter profile</div><h2>'+esc(f.name)+'</h2>'+
 '<p class="meta">'+esc(f.division||'Unassigned')+' · '+(f.active===false?'Inactive':'Active')+'</p></div>'+
 '<div class="profile-record"><span class="eyebrow">Overall record · W–L–D</span><strong>'+esc(f.record||'0-0-0')+'</strong></div>'+
 '<button class="btn small" onclick="editFighter(\''+esc(f.id)+'\')">Edit fighter</button></section>'+
 '<div class="section-head"><div><h3>Last three fights</h3><p class="meta">Eligible completed events since Update 3.</p></div></div>'+
 (fights.length?'<div class="profile-fights">'+fights.map(b=>'<article class="profile-fight"><div><span class="eyebrow">'+esc(b.result)+'</span>'+
 '<h3>vs '+esc(fighterName(b.opponentId,'Unknown fighter'))+'</h3><div class="meta">'+esc(b.method||'Method not recorded')+'</div></div>'+
 '<div class="profile-event"><b>'+esc(b.eventName)+'</b><div class="meta">'+esc(b.date||'Date TBD')+'</div></div></article>').join('')+'</div>':
 '<div class="empty">No eligible completed fights yet.</div>');
}
function renderRoster(){
 const m=$('#main');
 m.innerHTML='<div class="section-head"><div><h2>Fighter roster</h2><p class="sub">Manage fighters and their historical identities.</p></div><button class="btn primary" onclick="newFighter()">＋ Add fighter</button></div>'+
 '<div class="toolbar"><input class="search" id="fighterSearch" placeholder="Search fighters…"><select class="search" id="divisionFilter"><option value="">All divisions</option>'+
 [...new Set(db.fighters.map(f=>f.division))].sort().map(d=>'<option>'+esc(d)+'</option>').join('')+
 '</select><label><input type="checkbox" id="showInactive" '+(showInactive?'checked':'')+'> Include inactive</label></div><div id="rosterResults" style="margin-top:12px"></div>';
 $('#fighterSearch').oninput=filterFighters;$('#divisionFilter').onchange=filterFighters;
 $('#fighterSearch').value=rosterQuery;$('#divisionFilter').value=rosterDivision;
 $('#showInactive').onchange=()=>{showInactive=$('#showInactive').checked;filterFighters()};filterFighters();
}
function filterFighters(){
 const q=UniverseData.key($('#fighterSearch').value),d=$('#divisionFilter').value;
 rosterQuery=$('#fighterSearch').value;rosterDivision=d;
 $('#rosterResults').innerHTML=rosterTable(db.fighters.filter(f=>(showInactive||f.active!==false)&&UniverseData.key(f.name).includes(q)&&(!d||f.division===d)));
}
function fighterForm(f){
 const base=f.recordBaseline||{wins:0,losses:0,draws:0};
 return '<div class="form-grid">'+field('Fighter name','fn',f.name||'')+field('Division','fd',f.division||'Lightweight')+
 field('Legacy record (W-L-D)','fr',f.recordBaseline?[base.wins,base.losses,base.draws].join('-'):'')+
 field('Legacy last fight date','fl',f.lastFightBaseline||'','date')+
 '<p class="hint field full">Completed events are added automatically. Legacy values cover fights missing from event history.'+
 (f.legacyRecordText?' Original record: '+esc(f.legacyRecordText):'')+'</p>'+
 '<div class="field full"><label for="fnotes">Notes</label><input id="fnotes" value="'+esc(f.notes||'')+'"></div></div>';
}
function newFighter(){
 openModal('Add fighter',fighterForm({})+'<div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" onclick="saveFighter()">Add fighter</button></div>');
}
function editFighter(id){
 const f=db.fighters.find(x=>x.id===id);if(!f)return;
 if(f.mergedIntoId){
  openModal('Merged fighter','<p>This historical record was linked to '+esc(fighterName(f.mergedIntoId))+'.</p><div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>');return;
 }
 openModal('Edit fighter',fighterForm(f)+'<div class="hint">The fighter ID stays the same when the name changes.</div><div class="modal-actions">'+
 '<button class="btn danger" onclick="toggleFighter(\''+esc(id)+'\')">'+(f.active===false?'Reactivate':'Remove from roster')+'</button>'+
 '<button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" onclick="saveFighter(\''+esc(id)+'\')">Save fighter</button></div>');
}
async function saveFighter(id){
 const name=$('#fn').value.trim();
 if(!UniverseData.key(name))return alert('Enter a fighter name.');
 if(UniverseData.findByName(db,name).some(f=>f.id!==id))return alert('A fighter with this name already exists, including inactive fighters.');
 const f=id?db.fighters.find(x=>x.id===id):UniverseData.addFighter(db,name,$('#fd').value);
 if(!f)return;
 const division=$('#fd').value.trim()||'Unassigned';
 const raw=$('#fr').value.trim(),baseline=raw?UniverseData.parseRecord(raw):{wins:0,losses:0,draws:0};
 if(!baseline)return alert('Enter a legacy record as wins-losses-draws.');
 if(id && UniverseData.rankingReferences(db,id).some(d=>UniverseData.key(d)!==UniverseData.key(division)))
  return alert('Remove this fighter from their rankings before changing their roster division.');
 Object.assign(f,{name,division,recordBaseline:baseline,lastFightBaseline:$('#fl').value,notes:$('#fnotes').value});
 if(!await save())return;closeModal();render();
}
async function toggleFighter(id){
 const f=db.fighters.find(x=>x.id===id);if(!f||f.mergedIntoId)return;
 if(f.active!==false && db.poundForPound.includes(id))return alert('Remove this fighter from Pound-for-Pound before removing them from the roster.');
 if(f.active!==false && UniverseData.rankingReferences(db,id).length)
  return alert('Remove this fighter from the rankings or champion position before removing them from the roster.');
 if(f.active!==false&&!confirm('Remove this fighter from the active roster? Historical fights will be kept.'))return;
 f.active=f.active===false;if(!await save())return;closeModal();render();
}
function viewEvent(id){
 const e=db.events.find(x=>x.id===id);
 const fights=e.fights.map(b=>'<div><div class="fight-card"><div class="fighter">'+esc(boutName(b,'a'))+'<small>'+esc(b.division)+'</small></div>'+
 '<div class="vs">VS'+(b.title?' · TITLE':'')+'</div><div class="fighter">'+esc(boutName(b,'b'))+'<small>'+esc(b.rounds)+' rounds</small></div></div>'+
 '<div class="toolbar" style="justify-content:center;margin:5px 0 10px"><span class="meta">'+
 (b.result?'Result: '+esc(b.result.winnerId?fighterName(b.result.winnerId):b.result.winner)+' · '+esc(b.result.method)+' R'+esc(b.result.round):'Result not entered')+
 '</span><button class="btn small" onclick="editBout(\''+esc(id)+'\',\''+esc(b.id)+'\')">Edit bout</button>'+
 '<button class="btn small" onclick="recordFight(\''+esc(id)+'\',\''+esc(b.id)+'\')">'+(b.result?'Edit result':'Record result')+'</button></div></div>').join('');
 openModal(e.name,'<div class="meta">'+esc(e.location||'Location TBD')+' · '+esc(e.date||'Date TBD')+' · '+esc(e.status)+'</div>'+
 '<div class="section-head"><h3>Fight card ('+e.fights.length+')</h3><button class="btn small primary" onclick="newBout(\''+esc(id)+'\')">＋ Add bout</button></div>'+
 '<div class="fight-list">'+(fights||'<div class="empty">No bouts booked yet.</div>')+'</div><div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button>'+
 '<button class="btn" onclick="editEvent(\''+esc(id)+'\')">Edit event</button></div>');
}
function newBout(eventId){
 const options=db.fighters.filter(f=>f.active!==false).map(f=>'<option value="'+esc(f.name)+'"></option>').join('');
 openModal('Book a fight','<div class="form-grid">'+field('Fighter A','boutA','','text','list="boutRoster"')+
 field('Fighter B','boutB','','text','list="boutRoster"')+'<datalist id="boutRoster">'+options+'</datalist>'+
 field('Division','boutDiv','Lightweight')+
 '<div class="field"><label>Rounds</label><select id="boutRounds"><option>3</option><option selected>5</option></select></div>'+
 '<div class="field"><label>Title fight?</label><select id="boutTitle"><option value="no">No</option><option value="yes">Yes</option></select></div></div>'+
 '<p class="hint">New names will be added to the roster. Reactivate inactive fighters in the roster first.</p>'+
 '<div class="modal-actions"><button class="btn" onclick="viewEvent(\''+esc(eventId)+'\')">Cancel</button>'+
 '<button class="btn primary" onclick="saveBout(\''+esc(eventId)+'\')">Book bout</button></div>');
}
async function saveBout(eventId){
 const a=$('#boutA').value.trim(),b=$('#boutB').value.trim(),div=$('#boutDiv').value.trim()||'Unassigned';
 const e=db.events.find(x=>x.id===eventId);if(!e)return;
 if(!UniverseData.key(a)||!UniverseData.key(b)||UniverseData.key(a)===UniverseData.key(b))return alert('Enter two different fighter names.');
 const matches=[a,b].map(n=>UniverseData.findByName(db,n));
 if(matches.some(m=>m.length>1||m.some(f=>f.active===false)))return alert('A name is ambiguous or inactive. Review the roster before booking.');
 const fa=matches[0][0]||UniverseData.addFighter(db,a,div);
 const fb=matches[1][0]||UniverseData.addFighter(db,b,div);
 e.fights.push({id:UniverseData.id(),fighterAId:fa.id,fighterBId:fb.id,a:fa.name,b:fb.name,division:div,
  rounds:Number($('#boutRounds').value),title:$('#boutTitle').value==='yes',result:''});
 if(!await save())return;render();viewEvent(eventId);
}
function editBout(eventId,fightId){
 const e=db.events.find(x=>x.id===eventId),b=e?.fights.find(x=>x.id===fightId);if(!b)return;
 const options=selected=>db.fighters.filter(f=>f.active!==false||[b.fighterAId,b.fighterBId].includes(f.id))
  .map(f=>'<option value="'+esc(f.id)+'" '+(f.id===selected?'selected':'')+'>'+esc(f.name)+'</option>').join('');
 openModal('Edit bout','<div class="form-grid"><div class="field"><label>Fighter A</label><select id="editA">'+options(b.fighterAId)+'</select></div>'+
 '<div class="field"><label>Fighter B</label><select id="editB">'+options(b.fighterBId)+'</select></div>'+
 field('Division','editDiv',b.division)+
 '<div class="field"><label>Rounds</label><select id="editRounds">'+[3,5].map(n=>'<option '+(n===b.rounds?'selected':'')+'>'+n+'</option>').join('')+'</select></div>'+
 '<div class="field"><label>Title fight?</label><select id="editTitle"><option value="no" '+(!b.title?'selected':'')+'>No</option><option value="yes" '+(b.title?'selected':'')+'>Yes</option></select></div></div>'+
 '<p class="hint">Changing participants clears the recorded result. Enter the correct result afterward.</p><div class="modal-actions">'+
 '<button class="btn" onclick="viewEvent(\''+esc(eventId)+'\')">Cancel</button>'+
 '<button class="btn primary" onclick="saveEditedBout(\''+esc(eventId)+'\',\''+esc(fightId)+'\')">Save bout</button></div>');
}
async function saveEditedBout(eventId,fightId){
 const e=db.events.find(x=>x.id===eventId),b=e?.fights.find(x=>x.id===fightId);if(!b)return;
 const a=$('#editA').value,c=$('#editB').value,fa=db.fighters.find(f=>f.id===a),fb=db.fighters.find(f=>f.id===c);
 if(!fa||!fb||a===c)return alert('Choose two different fighters.');
 if([fa,fb].some(f=>f.active===false&&![b.fighterAId,b.fighterBId].includes(f.id)))return alert('Choose active fighters.');
 const changed=a!==b.fighterAId||c!==b.fighterBId;
 const rounds=Number($('#editRounds').value);
 if(!changed&&b.result?.round>rounds)return alert('Keep enough rounds for the recorded result.');
 if(changed&&b.result&&!confirm('Changing participants clears this bout result. Continue?'))return;
 Object.assign(b,{fighterAId:a,fighterBId:c,a:fa.name,b:fb.name,division:$('#editDiv').value.trim()||'Unassigned',
  rounds,title:$('#editTitle').value==='yes'});
 if(changed)b.result='';
 if(!await save())return;render();viewEvent(eventId);
}
function recordFight(eventId,fightId){
 const e=db.events.find(x=>x.id===eventId),b=e.fights.find(x=>x.id===fightId),r=b.result||{};
 const choices=[['fighter:'+b.fighterAId,fighterName(b.fighterAId)],['fighter:'+b.fighterBId,fighterName(b.fighterBId)],['Draw','Draw'],['No contest','No contest']];
 const selected=r.winnerId?'fighter:'+r.winnerId:r.winner||'';
 openModal('Record fight result','<div class="form-grid"><div class="field full"><label>Winner</label><select id="rw"><option value="">Select winner</option>'+
 choices.map(([v,label])=>'<option value="'+esc(v)+'" '+(v===selected||label===selected?'selected':'')+'>'+esc(label)+'</option>').join('')+'</select></div>'+
 '<div class="field"><label>Method</label><select id="rm">'+['KO/TKO','Submission','Decision - Unanimous','Decision - Split','Decision - Majority','Draw','No contest'].map(v=>'<option '+(r.method===v?'selected':'')+'>'+v+'</option>').join('')+'</select></div>'+
 '<div class="field"><label>Round</label><select id="rr">'+Array.from({length:Number(b.rounds)||5},(_,i)=>i+1).map(v=>'<option '+(Number(r.round||3)===v?'selected':'')+'>'+v+'</option>').join('')+'</select></div>'+
 '<div class="field full"><label>Result date</label><input id="rd" type="date" value="'+esc(r.date||e.date||today())+'"></div></div>'+
 '<div class="hint">Saving updates last-fight dates. Rankings stay unchanged.</div><div class="modal-actions">'+
 '<button class="btn" onclick="viewEvent(\''+esc(eventId)+'\')">Cancel</button>'+
 (b.result?'<button class="btn ghost" onclick="clearFightResult(\''+esc(eventId)+'\',\''+esc(fightId)+'\')">Clear result</button>':'')+
 '<button class="btn primary" onclick="saveFightResult(\''+esc(eventId)+'\',\''+esc(fightId)+'\')">Save result</button></div>');
}
async function clearFightResult(eventId,fightId){
 if(!confirm('Clear this recorded result?'))return;
 const b=db.events.find(e=>e.id===eventId)?.fights.find(x=>x.id===fightId);if(!b)return;
 b.result='';if(!await save())return;render();viewEvent(eventId);
}
async function saveFightResult(eventId,fightId){
 const e=db.events.find(x=>x.id===eventId),b=e.fights.find(x=>x.id===fightId),choice=$('#rw').value;
 if(!choice)return alert('Select a winner, draw or no contest.');
 const date=$('#rd').value||today(),winnerId=choice.startsWith('fighter:')?choice.slice(8):null;
 const method=winnerId?$('#rm').value:choice;
 if(winnerId&&['Draw','No contest'].includes(method))return alert('Choose a winning method for this fighter.');
 b.result={winnerId,winner:winnerId?fighterName(winnerId):choice,method,round:Number($('#rr').value),date};
 if(!await save())return;render();viewEvent(eventId);
}
function changeRankingDivision(division){
 if(!UniverseData.divisions.includes(division))return;
 rankingDivision=division;rankingView='division';renderRankings();
}
function divisionOptions(selected){
 return UniverseData.divisions.map(d=>'<option '+(d===selected?'selected':'')+'>'+esc(d)+'</option>').join('');
}
function rankingCandidates(division,excludeRanked){
 const r=db.rankings[division];
 return db.fighters.filter(f=>UniverseData.canRank(f,division)&&
  (!excludeRanked||(f.id!==r.championId&&!r.contenders.includes(f.id))))
  .sort((a,b)=>a.name.localeCompare(b.name));
}
function rankingFighterLabel(id){
 const f=db.fighters.find(x=>x.id===id);
 return f?esc(f.name)+(f.active===false?' <span class="pill draft">Inactive</span>':''):'Unknown fighter';
}
function renderRankings(){
 if(rankingView==='cards'){
  $('#main').innerHTML='<h2>Rankings</h2><p class="sub">Choose a division or Pound-for-Pound.</p><div class="ranking-cards">'+
   [...UniverseData.divisions,'Pound-for-Pound'].map((d,i)=>'<button class="ranking-card" onclick="openRankingCard('+i+')">'+
    '<span class="eyebrow">'+(i===8?'Across divisions':'Men’s division')+'</span><strong>'+esc(d)+'</strong>'+
    '<span class="meta">View rankings →</span></button>').join('')+'</div>';
  return;
 }
 if(rankingView==='p4p'){renderP4P();return}
 renderDivisionRankings();
}
function openRankingCard(index){
 if(index===8){rankingView='p4p';renderRankings();return}
 if(Number.isInteger(index)&&UniverseData.divisions[index])changeRankingDivision(UniverseData.divisions[index]);
}
function rankingBack(){
 rankingView='cards';renderRankings();
}
function rankingBackButton(){
 return '<button class="btn ghost" onclick="rankingBack()">← All rankings</button>';
}
function renderDivisionRankings(){
 const d=rankingDivision,r=db.rankings[d],champ=r.championId;
 const rows=Array.from({length:15},(_,i)=>{
  const id=r.contenders[i],pos=i+1;
  return '<div class="ranking-row"><span class="rank-number">#'+pos+'</span><div>'+
   (id?rankingFighterLabel(id):'<span class="meta">Unassigned</span>')+'</div><div class="rank-actions">'+
   (id?'<button class="btn small" aria-label="Move up" onclick="moveRanking('+pos+','+(pos-1)+')" '+(pos===1?'disabled':'')+'>↑</button>'+
    '<button class="btn small" aria-label="Move down" onclick="moveRanking('+pos+','+(pos+1)+')" '+(pos===15?'disabled':'')+'>↓</button>'+
    '<button class="btn small" onclick="moveRankingDialog('+pos+')">Move</button>'+
    '<button class="btn small ghost" onclick="removeRanking('+pos+')">Remove</button>':
    '<button class="btn small" onclick="addRankingDialog('+pos+')">Add</button>')+'</div></div>';
 }).join('');
 $('#main').innerHTML=rankingBackButton()+'<div class="section-head"><div><h2>'+esc(d)+' rankings</h2><p class="sub">Manage champions and contenders manually.</p></div></div>'+
 '<div class="ranking-champion"><div class="eyebrow">Champion</div><h3 style="margin:6px 0">'+
 (champ?rankingFighterLabel(champ):'Vacant')+'</h3><div class="toolbar">'+
 '<button class="btn small primary" onclick="championRankingDialog(\''+esc(d)+'\')">'+(champ?'Replace / edit':'Assign champion')+'</button>'+
 (champ?'<button class="btn small ghost" onclick="removeRankingChampion(\''+esc(d)+'\')">Remove champion</button>':'')+'</div></div>'+
 '<div class="section-head"><h3>Contenders</h3><span class="meta">#1–#15</span></div><div class="ranking-list">'+rows+'</div>'+
 '<p class="hint">Rankings change only when you edit them. Fighters must be active in the selected roster division.</p>';
}
function renderP4P(){
 const rows=db.poundForPound.map((id,i)=>'<div class="ranking-row"><span class="rank-number">#'+(i+1)+'</span><div>'+rankingFighterLabel(id)+'</div>'+
 '<div class="rank-actions"><button class="btn small" aria-label="Move up" '+(i===0?'disabled':'')+' onclick="moveP4P('+(i+1)+','+i+')">↑</button>'+
 '<button class="btn small" aria-label="Move down" '+(i===db.poundForPound.length-1?'disabled':'')+' onclick="moveP4P('+(i+1)+','+(i+2)+')">↓</button>'+
 '<button class="btn small ghost" onclick="removeP4P(\''+esc(id)+'\')">Remove</button></div></div>').join('');
 $('#main').innerHTML=rankingBackButton()+'<div class="section-head"><div><h2>Pound-for-Pound</h2><p class="sub">Independent, manually managed rankings.</p></div>'+
 '<button class="btn primary" onclick="addP4PDialog()">＋ Add fighter</button></div>'+
 (rows?'<div class="ranking-list">'+rows+'</div>':'<div class="empty">No Pound-for-Pound fighters ranked yet.</div>');
}
function addP4PDialog(){
 const options=db.fighters.filter(f=>f.active!==false&&!f.mergedIntoId&&!f.legacyUnresolvedName&&!db.poundForPound.includes(f.id))
  .sort((a,b)=>a.name.localeCompare(b.name));
 openModal('Add Pound-for-Pound fighter','<div class="field"><label for="p4pFighter">Active fighter</label><select id="p4pFighter"><option value="">Select fighter</option>'+
 options.map(f=>'<option value="'+esc(f.id)+'">'+esc(f.name)+'</option>').join('')+'</select></div>'+
 '<div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button><button class="btn primary" onclick="saveP4P()">Add fighter</button></div>');
}
async function saveP4P(){
 try{UniverseData.addP4P(db,$('#p4pFighter').value)}catch(error){return alert(error.message)}
 if(await save()){closeModal();renderRankings()}
}
async function removeP4P(id){
 try{UniverseData.removeP4P(db,id)}catch(error){return alert(error.message)}
 if(await save())renderRankings();
}
async function moveP4P(from,to){
 try{UniverseData.moveP4P(db,from,to)}catch(error){return alert(error.message)}
 if(await save())renderRankings();
}
function addRankingDialog(position){
 const d=rankingDivision,options=rankingCandidates(d,true);
 openModal('Add contender · #'+position,
  '<p class="meta">'+esc(d)+'</p><div class="field"><label for="rankFighter">Active fighter</label>'+
  '<select id="rankFighter"><option value="">Select fighter</option>'+
  options.map(f=>'<option value="'+esc(f.id)+'">'+esc(f.name)+'</option>').join('')+'</select></div>'+
  (options.length?'':'<p class="hint">No unranked active fighters in this division. Add or update a fighter in the roster first.</p>')+
  '<div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button>'+
  '<button class="btn primary" onclick="addRanking('+position+')">Add contender</button></div>');
}
async function addRanking(position){
 try{UniverseData.addContender(db,rankingDivision,position,$('#rankFighter').value)}
 catch(error){return alert(error.message)}
 if(await save()){closeModal();render()}
}
async function moveRanking(from,to){
 try{UniverseData.moveContender(db,rankingDivision,from,to)}
 catch(error){return alert(error.message)}
 if(await save()){closeModal();render()}
}
function moveRankingDialog(from){
 openModal('Move contender from #'+from,'<div class="field"><label for="rankTarget">Destination position</label>'+
 '<select id="rankTarget">'+Array.from({length:15},(_,i)=>i+1).map(n=>'<option value="'+n+'" '+(n===from?'selected':'')+'>#'+n+'</option>').join('')+
 '</select></div><p class="hint">Contenders between the positions shift to make room.</p>'+
 '<div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button>'+
 '<button class="btn primary" onclick="moveRanking('+from+',Number(document.querySelector(\'#rankTarget\').value))">Move</button></div>');
}
async function removeRanking(position){
 try{UniverseData.removeContender(db,rankingDivision,position)}
 catch(error){return alert(error.message)}
 if(await save())render();
}
function championRankingDialog(division){
 const r=db.rankings[division],entry=UniverseData.currentChampionEntry(db,division);
 const options=rankingCandidates(division,false);
 openModal('Manage champion · '+division,'<div class="form-grid"><div class="field full"><label for="rankChampion">Active fighter</label>'+
 '<select id="rankChampion"><option value="">Select fighter</option>'+options.map(f=>'<option value="'+esc(f.id)+'" '+(f.id===r.championId?'selected':'')+'>'+esc(f.name)+'</option>').join('')+
 '</select></div>'+field('Title defenses','rankDefenses',entry?.defenses??0,'number','min="0" step="1"')+'</div>'+
 '<p class="hint">Replacing a champion keeps the previous title entry. A contender promoted to champion leaves their contender position vacant.</p>'+
 '<div class="modal-actions"><button class="btn" onclick="closeModal()">Cancel</button>'+
 '<button class="btn primary" onclick="saveRankingChampion(\''+esc(division)+'\')">Save champion</button></div>');
}
async function saveRankingChampion(division){
 const fighterId=$('#rankChampion').value,raw=$('#rankDefenses').value;
 if(!fighterId)return alert('Select an active fighter.');
 if(raw===''||!Number.isInteger(Number(raw))||Number(raw)<0)return alert('Enter a whole number of title defenses.');
 try{UniverseData.setRankingChampion(db,division,fighterId,Number(raw))}
 catch(error){return alert(error.message)}
 if(await save()){closeModal();render()}
}
async function removeRankingChampion(division){
 if(!confirm('Remove this champion? Their title entry will be retained.'))return;
 try{UniverseData.setRankingChampion(db,division,null)}
 catch(error){return alert(error.message)}
 if(await save())render();
}
function openDivisionRankings(division){
 if(!UniverseData.divisions.includes(division))return;
 nav('rankings');changeRankingDivision(division);
}
function renderChampionships(){
 const cards=UniverseData.divisions.map(d=>{
  const id=db.rankings[d].championId,entry=UniverseData.currentChampionEntry(db,d);
  return '<div class="event-card"><div class="eyebrow">'+esc(d)+'</div><h3>'+
   (id?rankingFighterLabel(id):'Vacant')+'</h3><div class="meta">'+
   (entry&&entry.defenses!==undefined?esc(entry.defenses)+' title defenses':'Title defenses not recorded')+
   '</div><div class="toolbar" style="margin-top:10px"><button class="btn small" onclick="openDivisionRankings(\''+esc(d)+'\')">Manage rankings</button></div></div>';
 }).join('');
 const history=db.champions.filter(c=>!UniverseData.divisions.includes(c.division)||c.current===false||db.rankings[c.division].championId!==c.fighterId);
 $('#main').innerHTML='<h2>Championships</h2><p class="sub">Current champions by division.</p><div class="cards">'+cards+'</div>'+
 (history.length?'<div class="section-head"><h3>Previous and legacy title entries</h3></div><div class="cards">'+history.map(c=>
  '<div class="event-card"><div class="eyebrow">'+esc(c.division||'Unassigned')+'</div><h3>'+esc(fighterName(c.fighterId,c.name||'Unknown fighter'))+
  '</h3><div class="meta">'+(c.defenses===undefined?'Title defenses not recorded':esc(c.defenses)+' title defenses')+'</div></div>').join('')+'</div>':'');
}

function reviewPanel(){
 const notes=UniverseData.reviewNotes(db);
 return '<div class="panel"><details open><summary>Migration items to review</summary>'+
 notes.map((n,i)=>{
  if(!n)return '';
  let text='',choices=[],action='';
  const label=f=>f.name+' · '+(f.division||'Unassigned')+' · '+f.id;
  if(n.type==='identity'){
   text='Historical name "'+n.name+'" could not be matched uniquely. Choose the correct fighter or keep the separate inactive record.';
   choices=[{id:'',name:'Keep separate'},...db.fighters.filter(f=>f.id!==n.placeholderId&&!f.mergedIntoId&&!f.legacyUnresolvedName).map(f=>({id:f.id,name:label(f)}))];
   action='Resolve identity';
  }else if(n.type==='rank'){
   text=n.division+' has conflicting legacy entries for #'+n.position+'. Choose the contender or leave the position empty.';
   choices=[{id:'',name:'Leave empty'},...db.fighters.filter(f=>n.candidateIds.includes(f.id)&&UniverseData.canRank(f,n.division)).map(f=>({id:f.id,name:label(f)}))];
   action='Set position';
  }else if(n.type==='champion'){
   text='Multiple legacy champions were marked in '+n.division+'. Choose the ranking champion and check the Champions page separately.';
   choices=[{id:'',name:'Leave empty'},...db.fighters.filter(f=>n.candidateIds.includes(f.id)&&UniverseData.canRank(f,n.division)).map(f=>({id:f.id,name:label(f)}))];
   action='Set champion';
  }else{text=n.message||'Review this legacy migration item in your backup.'}
  return '<div class="panel"><p>'+esc(text)+'</p>'+
   (action?'<div class="toolbar"><select class="search" id="reviewChoice'+i+'">'+choices.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join('')+
   '</select><button class="btn small" onclick="resolveReview('+i+')">'+action+'</button></div>':
   '<button class="btn small" onclick="dismissReview('+i+')">Mark reviewed</button>')+'</div>';
 }).join('')+'</details></div>';
}
async function resolveReview(index){
 const note=UniverseData.reviewNotes(db)[index], choice=$('#reviewChoice'+index).value;
 if(!note)return;
 const next=structuredClone(db);
 try{
  if(note.type==='identity')UniverseData.resolveIdentity(next,note.placeholderId,choice||null);
  else if(note.type==='rank'){
   UniverseData.removeContender(next,note.division,note.position);
   if(choice)UniverseData.addContender(next,note.division,note.position,choice);
  }else if(note.type==='champion'){
   UniverseData.setRankingChampion(next,note.division,choice||null);
  }else return;
 }catch(error){alert(error.message);return}
 next.migrationNotes.splice(index,1);db=next;
 if(await save())render();
}
async function dismissReview(index){
 if(!confirm('Mark this migration item as reviewed?'))return;
 db.migrationNotes.splice(index,1);
 if(await save())render();
}
window.addEventListener("storage",e=>{if(e.key===null||[UniverseStorage.V1,UniverseStorage.V2].includes(e.key))refreshNotice()});
window.addEventListener("focus",refreshNotice);
const ready=initialize();

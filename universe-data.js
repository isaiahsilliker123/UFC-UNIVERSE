/* Data helpers shared by the app and the local tests. */
const UniverseData = (() => {
  const divisions = ['Flyweight', 'Bantamweight', 'Featherweight', 'Lightweight', 'Welterweight', 'Middleweight', 'Light Heavyweight', 'Heavyweight'];
  const key = name => String(name || '').normalize('NFKC').trim().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').toLowerCase();
  const id = () => globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
  const copy = value => JSON.parse(JSON.stringify(value));
  function emptyRankings() {
    return Object.fromEntries(divisions.map(d => [d, { championId: null, contenders: [] }]));
  }
  function validDate(value) {
    if (value === '' || value === undefined) return true;
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value + 'T00:00:00Z');
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }
  function fields(object, strings, dates, label) {
    for (const name of strings) if (object[name] !== undefined && typeof object[name] !== 'string') throw Error(label + ': invalid ' + name + '.');
    for (const name of dates) if (!validDate(object[name])) throw Error(label + ': invalid ' + name + '.');
  }
  function validate(data) {
    if (!data || data.schemaVersion !== 2 || !Array.isArray(data.fighters) || !Array.isArray(data.events) || !Array.isArray(data.champions) || !data.rankings) throw Error('Invalid version 2 database.');
    const ids = new Set();
    for (const f of data.fighters) {
      if (!f || typeof f.id !== 'string' || !f.id || ids.has(f.id) || !key(f.name)) throw Error('Invalid or repeated fighter ID.');
      if (typeof f.name !== 'string' || (f.active !== undefined && typeof f.active !== 'boolean')) throw Error('Invalid fighter fields.');
      if (f.mergedIntoId != null && (typeof f.mergedIntoId !== 'string' || f.mergedIntoId===f.id || f.active!==false)) throw Error('Invalid merged fighter.');
      fields(f, ['division','record','rank','notes','legacyUnresolvedName'], ['lastFight'], 'Fighter');
      if (f.recordBaseline !== undefined && (!f.recordBaseline || ['wins','losses','draws'].some(k=>!Number.isSafeInteger(f.recordBaseline[k]) || f.recordBaseline[k]<0))) throw Error('Invalid legacy fighter record.');
      if (f.lastFightBaseline !== undefined && !validDate(f.lastFightBaseline)) throw Error('Invalid legacy fight date.');
      if (f.legacyRecordText !== undefined && typeof f.legacyRecordText !== 'string') throw Error('Invalid legacy record text.');
      ids.add(f.id);
    }
    for (const f of data.fighters) if (f.mergedIntoId && !ids.has(f.mergedIntoId)) throw Error('Missing merged fighter target.');
    const eventIds = new Set();
    for (const e of data.events) {
      if (!e || typeof e.id !== 'string' || !e.id || eventIds.has(e.id) || typeof e.status !== 'string' || !Array.isArray(e.fights)) throw Error('Invalid event card.');
      fields(e, ['name','number','location','notes'], ['date'], 'Event');
      if (e.profileHistory !== undefined && !['legacy','pending','eligible'].includes(e.profileHistory)) throw Error('Invalid profile history status.');
      if (data.profileHistoryVersion===1 && e.profileHistory===undefined) throw Error('Missing profile history status.');
      if (e.profileCompletedAt !== undefined && (typeof e.profileCompletedAt!=='string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(e.profileCompletedAt) || Number.isNaN(Date.parse(e.profileCompletedAt)))) throw Error('Invalid profile completion time.');
      eventIds.add(e.id);
      const boutIds = new Set();
      for (const b of e.fights) {
        if (!b || typeof b.id !== 'string' || !b.id || boutIds.has(b.id) || !ids.has(b.fighterAId) || !ids.has(b.fighterBId)) throw Error('Invalid bout or missing fighter.');
        fields(b, ['a','b','division'], [], 'Bout');
        if (b.rounds !== undefined && (!Number.isInteger(b.rounds) || b.rounds < 1 || b.rounds > 5)) throw Error('Invalid bout rounds.');
        if (b.title !== undefined && typeof b.title !== 'boolean') throw Error('Invalid title flag.');
        if (b.result !== '' && b.result != null) {
          if (typeof b.result !== 'object' || Array.isArray(b.result)) throw Error('Invalid result.');
          fields(b.result, ['winner','method'], ['date'], 'Result');
          if (b.result.winnerId != null && typeof b.result.winnerId !== 'string') throw Error('Invalid winner ID.');
          if (b.result.round !== undefined && (!Number.isInteger(b.result.round) || b.result.round < 1 || b.result.round > (b.rounds || 5))) throw Error('Invalid result round.');
        }
        boutIds.add(b.id);
        if (b.result?.winnerId && ![b.fighterAId, b.fighterBId].includes(b.result.winnerId)) throw Error('Invalid bout winner.');
      }
    }
    const championIds = new Set();
    for (const c of data.champions) {
      if (!c || typeof c.id !== 'string' || !c.id || championIds.has(c.id) || (c.fighterId && !ids.has(c.fighterId))) throw Error('Invalid champion entry.');
      fields(c, ['name','division','fighterId'], [], 'Champion');
      if (c.current !== undefined && typeof c.current !== 'boolean') throw Error('Invalid championship status.');
      if (c.defenses !== undefined && (!Number.isInteger(c.defenses) || c.defenses < 0)) throw Error('Invalid title defenses.');
      championIds.add(c.id);
    }
    for (const d of divisions) {
      const r = data.rankings[d];
      if (!r || !Array.isArray(r.contenders) || r.contenders.length>15 || (r.championId && !ids.has(r.championId)) || r.contenders.some(x => x !== null && !ids.has(x)) || new Set(r.contenders.filter(Boolean)).size !== r.contenders.filter(Boolean).length || (r.championId && r.contenders.includes(r.championId))) throw Error('Invalid rankings for ' + d);
      if (r.championId !== null && (typeof r.championId !== 'string' || !r.championId)) throw Error('Invalid champion ID for ' + d);
      for (const fighterId of [r.championId, ...r.contenders]) {
        if (fighterId !== null && !canRank(data.fighters.find(f => f.id === fighterId), d))
          throw Error('Rankings for ' + d + ' must contain active fighters from that division.');
      }
    }
    if (data.poundForPound !== undefined) {
      const p=data.poundForPound;
      if (!Array.isArray(p) || new Set(p).size!==p.length || p.some(id=>{
        const f=data.fighters.find(x=>x.id===id);
        return typeof id!=='string' || !f || f.active===false || f.mergedIntoId || f.legacyUnresolvedName;
      })) throw Error('Invalid Pound-for-Pound rankings.');
    }
    if (data.profileHistoryVersion !== undefined && data.profileHistoryVersion!==1) throw Error('Unsupported profile history version.');
    if (data.legacyFingerprint !== undefined && typeof data.legacyFingerprint !== 'string') throw Error('Invalid upgrade information.');
    if (data.legacyReviewRequired !== undefined && typeof data.legacyReviewRequired !== 'boolean') throw Error('Invalid upgrade review status.');
    if (data.migrationNotes !== undefined) {
      if (!Array.isArray(data.migrationNotes)) throw Error('Invalid migration notes.');
      for (const n of data.migrationNotes) {
        if (typeof n === 'string') continue;
        if (!n || !['identity','rank','champion','legacy'].includes(n.type)) throw Error('Invalid migration note.');
        if (n.type === 'identity' && (!ids.has(n.placeholderId) || typeof n.name !== 'string')) throw Error('Invalid identity review.');
        if (n.type !== 'legacy' && (!Array.isArray(n.candidateIds) || n.candidateIds.some(id=>!ids.has(id)))) throw Error('Invalid review candidates.');
        if (['rank','champion'].includes(n.type) && !divisions.includes(n.division)) throw Error('Invalid review division.');
        if (n.type === 'rank' && (!Number.isInteger(n.position) || n.position<1 || n.position>15)) throw Error('Invalid review position.');
      }
    }
    return data;
  }
  function migrate(source) {
    if (source?.schemaVersion === 2) return upgradeV2(source);
    if (source?.schemaVersion != null && source.schemaVersion !== 1) throw Error('Unsupported database version.');
    if (!source || !Array.isArray(source.fighters) || !Array.isArray(source.events)) throw Error('Invalid version 1 database.');
    const data = copy(source);
    data.schemaVersion = 2;
    if (data.champions !== undefined && !Array.isArray(data.champions)) throw Error('Invalid champions.');
    data.champions = data.champions || [];
    data.rankings = emptyRankings();
    data.migrationNotes = [];
    const used = new Set();
    for (const f of data.fighters) {
      if (!f || !key(f.name)) throw Error('A fighter has no name.');
      if (f.active !== undefined && typeof f.active !== 'boolean') throw Error('Invalid fighter status.');
      if (typeof f.id !== 'string' || !f.id || used.has(f.id)) f.id = id();
      used.add(f.id);
      f.active = f.active !== false;
      delete f.recovery;
    }
    function resolve(name, division) {
      if (!key(name)) throw Error('A historical bout has an empty fighter name.');
      const matches = data.fighters.filter(f => key(f.name) === key(name));
      if (matches.length === 1) return matches[0].id;
      // Preserve ambiguous historical names as their own inactive record.
      const marker = key(name);
      let placeholder = data.fighters.find(f => f.legacyUnresolvedName === marker);
      if (placeholder) return placeholder.id;
      placeholder = { id: id(), name: String(name).trim(), division: division || 'Unassigned', active: false, legacyUnresolvedName: marker, record: '', lastFight: '', notes: '' };
      data.fighters.push(placeholder);
      data.migrationNotes.push({type:'identity', placeholderId:placeholder.id, name:placeholder.name,
        candidateIds:matches.map(f=>f.id)});
      return placeholder.id;
    }
    // Resolve names against the original roster before adding missing records.
    const eventIds = new Set();
    for (const e of data.events) {
      if (!e || !Array.isArray(e.fights)) throw Error('Invalid historical event card.');
      if (typeof e.id !== 'string' || !e.id || eventIds.has(e.id)) e.id = id();
      eventIds.add(e.id);
      if (e.status === undefined || e.status === '') e.status = 'Draft';
      const boutIds = new Set();
      for (const b of e.fights) {
        if (!b) throw Error('Invalid historical bout.');
        if (typeof b.id !== 'string' || !b.id || boutIds.has(b.id)) b.id = id();
        boutIds.add(b.id);
        b.fighterAId = resolve(b.a, b.division);
        b.fighterBId = resolve(b.b, b.division);
        if (b.result && typeof b.result === 'object') {
          if (key(b.result.winner) === key(b.a)) b.result.winnerId = b.fighterAId;
          else if (key(b.result.winner) === key(b.b)) b.result.winnerId = b.fighterBId;
        }
      }
    }
    const championIds = new Set(), legacyTitleCandidates = new Map();
    for (const c of data.champions) {
      if (typeof c.id !== 'string' || !c.id || championIds.has(c.id)) c.id = id();
      championIds.add(c.id);
      if (c.name) c.fighterId = resolve(c.name, c.division);
      if (divisions.includes(c.division) && c.fighterId && c.current!==false) {
        if (canRank(data.fighters.find(f=>f.id===c.fighterId),c.division)) {
          if (!legacyTitleCandidates.has(c.division)) legacyTitleCandidates.set(c.division,new Set());
          legacyTitleCandidates.get(c.division).add(c.fighterId);
        }
        else data.migrationNotes.push('Champion entry for '+c.division+' needs review: '+c.name);
      }
    }
    // Preserve legacy rank labels; only unambiguous numbered positions seed the new structure.
    for (const d of divisions) {
      const r = data.rankings[d];
      const legacyChampions = data.fighters.filter(f => canRank(f,d) && key(f.rank) === 'champion');
      const candidates = [...new Set([...(legacyTitleCandidates.get(d)||[]), ...legacyChampions.map(f=>f.id)])];
      if (candidates.length === 1) r.championId = candidates[0];
      if (candidates.length > 1) data.migrationNotes.push({type:'champion', division:d, candidateIds:candidates});
      const positions = new Map();
      for (const f of data.fighters.filter(f => canRank(f,d))) {
        const match = /^#(\d+)$/.exec(String(f.rank || '').trim());
        if (match && +match[1] >= 1 && +match[1] <= 15 && f.id !== r.championId) {
          const pos = +match[1] - 1;
          if (!positions.has(pos)) positions.set(pos, []);
          positions.get(pos).push(f.id);
        }
      }
      for (const [pos, candidates] of positions) {
        if (candidates.length === 1) r.contenders[pos] = candidates[0];
        else {
          r.contenders[pos] = null;
          data.migrationNotes.push({type:'rank', division:d, position:pos + 1, candidateIds:candidates});
        }
      }
      r.contenders = Array.from(r.contenders, x => x || null);
      // Empty positions retain their rank number.
    }
    return upgradeV2(data);
  }
  function findByName(data, name) { return data.fighters.filter(f => !f.mergedIntoId && key(f.name) === key(name)); }
  function reviewNotes(data) {
    return (data.migrationNotes || []).map(note => {
      if (typeof note !== 'string') return note;
      const identity = /^Historical reference needs review: (.+)$/.exec(note);
      if (identity) {
        const placeholder = data.fighters.find(f => f.legacyUnresolvedName === key(identity[1]));
        if (placeholder) return {type:'identity', placeholderId:placeholder.id, name:placeholder.name,
          candidateIds:findByName(data, placeholder.name).filter(f=>f.id!==placeholder.id).map(f=>f.id)};
      }
      const rank = /^Duplicate rank in (.+): (.+)$/.exec(note);
      if (rank && divisions.includes(rank[1])) {
        const fighter = findByName(data, rank[2]).find(f=>f.division===rank[1]);
        const position = Number(/^#(\d+)$/.exec(fighter?.rank || '')?.[1]);
        if (position >= 1 && position <= 15) return {type:'rank', division:rank[1], position,
          candidateIds:data.fighters.filter(f=>f.division===rank[1] && f.rank==='#'+position).map(f=>f.id)};
      }
      const champion = /^Multiple legacy champions in (.+)$/.exec(note);
      if (champion && divisions.includes(champion[1])) return {type:'champion',division:champion[1],
        candidateIds:data.fighters.filter(f=>f.division===champion[1] && key(f.rank)==='champion').map(f=>f.id)};
      return {type:'legacy', message:note};
    });
  }
  function resolveIdentity(data, placeholderId, targetId) {
    const placeholder = data.fighters.find(f=>f.id===placeholderId);
    if (!placeholder?.legacyUnresolvedName) throw Error('Historical reference is no longer available.');
    if (!targetId) { delete placeholder.legacyUnresolvedName; return; }
    if (targetId===placeholderId || !data.fighters.some(f=>f.id===targetId && !f.mergedIntoId && !f.legacyUnresolvedName)) throw Error('Select another resolved fighter.');
    const target=data.fighters.find(f=>f.id===targetId);
    if (rankingReferences(data,placeholderId).some(d=>!canRank(target,d)))
      throw Error('Remove the unresolved fighter from their rankings before linking this identity.');
    for (const e of data.events) for (const b of e.fights) {
      if ((b.fighterAId===placeholderId && b.fighterBId===targetId) || (b.fighterBId===placeholderId && b.fighterAId===targetId))
        throw Error('These fighters appear on opposite sides of a bout. Keep them separate.');
    }
    for (const e of data.events) for (const b of e.fights) {
      if (b.fighterAId===placeholderId) b.fighterAId=targetId;
      if (b.fighterBId===placeholderId) b.fighterBId=targetId;
      if (b.result?.winnerId===placeholderId) b.result.winnerId=targetId;
    }
    for (const c of data.champions) if (c.fighterId===placeholderId) c.fighterId=targetId;
    for (const r of Object.values(data.rankings)) {
      if (r.championId===placeholderId) r.championId=targetId;
      const seen=new Set([r.championId]);
      r.contenders=r.contenders.map(id=>{
        const next=id===placeholderId?targetId:id;
        if (!next || seen.has(next)) return null;
        seen.add(next); return next;
      });
    }
    placeholder.active=false;
    placeholder.mergedIntoId=targetId;
    delete placeholder.legacyUnresolvedName;
  }
  function parseRecord(value) {
    const match=/^\s*(\d+)\s*[-–]\s*(\d+)(?:\s*[-–]\s*(\d+))?(?:\s*\([^)]*\))?\s*$/.exec(value||'');
    if (!match) return null;
    const numbers=[+match[1],+match[2],+(match[3]||0)];
    return numbers.every(Number.isSafeInteger)?{wins:numbers[0],losses:numbers[1],draws:numbers[2]}:null;
  }
  function outcome(data,bout) {
    const r=bout.result;
    if (!r || typeof r!=='object') return null;
    const normalize=value=>key(value).replace(/[_-]/g,' ');
    const label=normalize(r.winner), method=normalize(r.method);
    if (['no contest','nc'].includes(label) || ['no contest','nc'].includes(method)) return {kind:'nc'};
    if (['draw','majority draw','split draw','technical draw'].includes(label) ||
        ['draw','majority draw','split draw','technical draw'].includes(method)) return {kind:'draw'};
    let winner=r.winnerId;
    if (!winner && label) {
      const a=data.fighters.find(f=>f.id===bout.fighterAId), b=data.fighters.find(f=>f.id===bout.fighterBId);
      if (label===normalize(a?.name) || label===normalize(bout.a)) winner=bout.fighterAId;
      else if (label===normalize(b?.name) || label===normalize(bout.b)) winner=bout.fighterBId;
    }
    if (![bout.fighterAId,bout.fighterBId].includes(winner) || bout.fighterAId===bout.fighterBId) return null;
    return {kind:'win',winner};
  }
  function recordedStats(data) {
    const stats=new Map(data.fighters.map(f=>[f.id,{wins:0,losses:0,draws:0,dates:[]}]));
    const seenBouts=new Set();
    for (const e of data.events) {
      if (key(e.status)!=='completed') continue;
      const seen=new Set();
      for (const b of e.fights) {
        const a=stats.get(b.fighterAId), c=stats.get(b.fighterBId);
        if (!a || !c || a===c) continue;
        const pair=JSON.stringify([b.fighterAId,b.fighterBId].sort());
        const result=outcome(data,b);
        if (!result || seen.has(pair)) continue;
        seen.add(pair);
        // A copied card can retain the bout ID. Match the event number or date
        // as well, since older cards may reuse bout IDs across different events.
        const boutKeys=[e.number&&'number:'+key(e.number),e.date&&'date:'+e.date]
          .filter(Boolean).map(event=>JSON.stringify([event,b.id,pair]));
        if (boutKeys.some(k=>seenBouts.has(k))) {
          boutKeys.forEach(k=>seenBouts.add(k));
          continue;
        }
        boutKeys.forEach(k=>seenBouts.add(k));
        if (e.date && validDate(e.date)) { a.dates.push(e.date); c.dates.push(e.date); }
        if (result.kind==='draw') { a.draws++; c.draws++; }
        if (result.kind==='win') {
          const winner=result.winner===b.fighterAId?a:c, loser=winner===a?c:a;
          winner.wins++; loser.losses++;
        }
      }
    }
    return stats;
  }
  function recalculateRecords(data) {
    const stats=recordedStats(data);
    for (const f of data.fighters) {
      if (!f.recordBaseline) continue;
      const s=stats.get(f.id), base=f.recordBaseline;
      f.record=[base.wins+s.wins,base.losses+s.losses,base.draws+s.draws].join('-');
      f.lastFight=[f.lastFightBaseline||'',...s.dates].sort().at(-1)||'';
    }
    return data;
  }
  function upgradeV2(source) {
    const data=validate(copy(source)), stats=recordedStats(data);
    if (data.profileHistoryVersion===undefined) {
      // Existing completed events never enter profile history, even if reopened.
      for (const e of data.events) e.profileHistory=key(e.status)==='completed'?'legacy':'pending';
      data.profileHistoryVersion=1;
    }
    if (data.poundForPound===undefined) data.poundForPound=[];
    for (const f of data.fighters) {
      const s=stats.get(f.id);
      if (f.recordBaseline===undefined) {
        const parsed=parseRecord(f.record), original=f.record||'';
        if (original) f.legacyRecordText=original;
        f.recordBaseline=Object.fromEntries(['wins','losses','draws'].map(k=>[k,Math.max(0,(parsed?.[k]||0)-s[k])]));
      }
      if (f.lastFightBaseline===undefined) {
        // Earlier versions updated this field on result entry, even before completion.
        const fromBout=data.events.some(e=>e.fights.some(b=>
          [b.fighterAId,b.fighterBId].includes(f.id) && outcome(data,b) &&
          [e.date,b.result?.date].includes(f.lastFight)));
        f.lastFightBaseline=fromBout?'':(f.lastFight||'');
      }
    }
    return validate(recalculateRecords(data));
  }
  function updateProfileEligibility(data, previous, now=new Date().toISOString()) {
    for (const e of data.events) {
      const old=previous?.events.find(x=>x.id===e.id);
      const state=old?.profileHistory || (old && key(old.status)==='completed'?'legacy':'pending');
      e.profileHistory=state;
      if (state==='pending' && key(e.status)==='completed') {
        e.profileHistory='eligible';
        e.profileCompletedAt=now;
      } else if (old?.profileCompletedAt) e.profileCompletedAt=old.profileCompletedAt;
    }
    data.profileHistoryVersion=1;
    return data;
  }
  function fighterProfileHistory(data, fighterId) {
    const rows=[], seenBouts=new Set();
    for (const e of data.events) {
      if (e.profileHistory!=='eligible' || key(e.status)!=='completed') continue;
      const seenPairs=new Set();
      for (const b of e.fights) {
        if (![b.fighterAId,b.fighterBId].includes(fighterId) || b.fighterAId===b.fighterBId) continue;
        const result=outcome(data,b);
        if (!result) continue;
        const pair=JSON.stringify([b.fighterAId,b.fighterBId].sort());
        if (seenPairs.has(pair)) continue;
        seenPairs.add(pair);
        const keys=[e.number&&'number:'+key(e.number),e.date&&'date:'+e.date]
          .filter(Boolean).map(event=>JSON.stringify([event,pair]));
        const duplicate=keys.some(k=>seenBouts.has(k));
        keys.forEach(k=>seenBouts.add(k));
        if (duplicate) continue;
        rows.push({eventId:e.id,boutId:b.id,opponentId:b.fighterAId===fighterId?b.fighterBId:b.fighterAId,
          result:result.kind==='win'?(result.winner===fighterId?'Win':'Loss'):result.kind==='draw'?'Draw':'No Contest',
          method:b.result.method||'',eventName:e.name||e.number||'UFC event',date:e.date||'',
          completedAt:e.profileCompletedAt||''});
      }
    }
    return rows.sort((a,b)=>(b.date||b.completedAt.slice(0,10)).localeCompare(a.date||a.completedAt.slice(0,10))||
      b.completedAt.localeCompare(a.completedAt)||a.eventId.localeCompare(b.eventId)||a.boutId.localeCompare(b.boutId)).slice(0,3);
  }
  function latestFightDate(data, fighterId) {
    const f=data.fighters.find(x=>x.id===fighterId), s=recordedStats(data).get(fighterId);
    return [f?.lastFightBaseline||'',...(s?.dates||[])].sort().at(-1)||'';
  }
  function rankingFor(data, division) {
    if (!divisions.includes(division)) throw Error('Choose a valid division.');
    return data.rankings[division];
  }
  function canRank(f, division) {
    return !!f && f.active!==false && !f.mergedIntoId && !f.legacyUnresolvedName && key(f.division)===key(division);
  }
  function eligibleFighter(data, division, fighterId) {
    const f=data.fighters.find(x=>x.id===fighterId);
    if (!f || f.active===false || f.mergedIntoId || f.legacyUnresolvedName) throw Error('Choose an active roster fighter.');
    if (key(f.division)!==key(division)) throw Error('This fighter belongs to a different roster division.');
    return f;
  }
  function slotsFor(ranking) { return Array.from({length:15},(_,i)=>ranking.contenders[i]||null); }
  function writeSlots(ranking, slots) {
    while (slots.length && slots.at(-1)===null) slots.pop();
    ranking.contenders=slots;
  }
  function positionIndex(position) {
    if (!Number.isInteger(position) || position<1 || position>15) throw Error('Choose a position from #1 to #15.');
    return position-1;
  }
  function addContender(data, division, position, fighterId) {
    const r=rankingFor(data,division), i=positionIndex(position);
    eligibleFighter(data,division,fighterId);
    if (r.championId===fighterId || r.contenders.includes(fighterId)) throw Error('This fighter is already ranked in this division.');
    const slots=slotsFor(r);
    if (slots[i]) throw Error('That position is occupied. Move or remove its contender first.');
    slots[i]=fighterId; writeSlots(r,slots);
  }
  function removeContender(data, division, position) {
    const r=rankingFor(data,division), slots=slotsFor(r);
    slots[positionIndex(position)]=null; writeSlots(r,slots);
  }
  function moveContender(data, division, from, to) {
    const r=rankingFor(data,division), slots=slotsFor(r), a=positionIndex(from), b=positionIndex(to);
    if (!slots[a]) throw Error('There is no contender at the starting position.');
    if (a===b) return;
    const [fighter]=slots.splice(a,1); slots.splice(b,0,fighter); writeSlots(r,slots);
  }
  function currentChampionEntry(data, division) {
    const id=rankingFor(data,division).championId;
    return id ? data.champions.find(c=>c.division===division && c.fighterId===id && c.current!==false) : undefined;
  }
  function setRankingChampion(data, division, fighterId, defenses) {
    const r=rankingFor(data,division);
    const fighter=fighterId ? eligibleFighter(data,division,fighterId) : null;
    if (defenses!==undefined && (!Number.isInteger(defenses) || defenses<0)) throw Error('Enter a whole number of title defenses.');
    if (r.championId===fighterId && fighterId) {
      const existing=currentChampionEntry(data,division);
      if (existing) { if (defenses!==undefined) existing.defenses=defenses; return; }
    }
    if (r.championId && r.championId!==fighterId && !currentChampionEntry(data,division)) {
      const previous=data.fighters.find(f=>f.id===r.championId);
      if (previous) data.champions.push({id:id(),fighterId:previous.id,name:previous.name,division,current:false});
    }
    // Retain previous championship entries as history.
    for (const c of data.champions) if (c.division===division && c.current!==false) c.current=false;
    r.championId=fighterId||null;
    if (fighter) {
      writeSlots(r,slotsFor(r).map(id=>id===fighterId?null:id));
      data.champions.push({id:id(),fighterId,name:fighter.name,division,defenses:defenses??0,current:true});
    }
  }
  function rankingReferences(data, fighterId) {
    return divisions.filter(d=>data.rankings[d].championId===fighterId || data.rankings[d].contenders.includes(fighterId));
  }
  function addP4P(data,fighterId) {
    const f=data.fighters.find(x=>x.id===fighterId);
    if (!f || f.active===false || f.mergedIntoId || f.legacyUnresolvedName) throw Error('Choose an active roster fighter.');
    if (data.poundForPound.includes(fighterId)) throw Error('This fighter is already in Pound-for-Pound.');
    data.poundForPound.push(fighterId);
  }
  function removeP4P(data,fighterId) {
    const i=data.poundForPound.indexOf(fighterId);
    if (i<0) throw Error('This fighter is not ranked.');
    data.poundForPound.splice(i,1);
  }
  function moveP4P(data,from,to) {
    const p=data.poundForPound;
    if (![from,to].every(n=>Number.isInteger(n)&&n>=1&&n<=p.length)) throw Error('Choose an existing position.');
    const [fighter]=p.splice(from-1,1);p.splice(to-1,0,fighter);
  }
  function addFighter(data, name, division) {
    if (!key(name)) throw Error('Enter a fighter name.');
    if (findByName(data, name).length) throw Error('A fighter with this name already exists. Select the existing fighter.');
    const f = { id: id(), name: name.trim(), division: division || 'Unassigned', active: true, record: '', lastFight: '', notes: '',
      recordBaseline:{wins:0,losses:0,draws:0},lastFightBaseline:'' };
    data.fighters.push(f);
    return f;
  }
  return { divisions, key, id, validate, migrate, findByName, addFighter, validDate, reviewNotes, resolveIdentity, latestFightDate,
    recalculateRecords, parseRecord, addP4P, removeP4P, moveP4P, updateProfileEligibility, fighterProfileHistory,
    addContender, removeContender, moveContender, setRankingChampion, currentChampionEntry, rankingReferences, canRank };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = UniverseData;

/* Coordinated localStorage writes for the personal app. */
const UniverseStorage = (() => {
  const Data = typeof module !== 'undefined' && module.exports ? require('./universe-data.js') : UniverseData;
  const V1='ufcUniverseV1', V2='ufcUniverseV2', BACKUP='ufcUniverseV2BeforeImport', UPDATE_BACKUP='ufcUniverseV2BeforeUpdate2',
    PROFILE_BACKUP='ufcUniverseV2BeforeUpdate3';
  function fingerprint(raw) {
    if (raw === null) return 'absent';
    let a=2166136261, b=5381;
    for (let i=0;i<raw.length;i++) {
      a=Math.imul(a ^ raw.charCodeAt(i),16777619);
      b=Math.imul(b,33) ^ raw.charCodeAt(i);
    }
    return raw.length+':'+(a>>>0).toString(16)+':'+(b>>>0).toString(16);
  }
  function create(storage, locks) {
    let loadedRaw=null, initialSnapshot=null;
    const coordinated=typeof locks?.request==='function';
    const locked=fn=>coordinated?locks.request('ufc-universe-v2-write',fn):Promise.resolve().then(fn);
    function status(legacy=storage.getItem(V1)) {
      let baseline, reviewRequired=false;
      try {
        const loaded=loadedRaw===null?null:JSON.parse(loadedRaw);
        baseline=loaded?.legacyFingerprint;reviewRequired=loaded?.legacyReviewRequired===true;
      } catch (_) {}
      return {stale:storage.getItem(V2)!==loadedRaw, legacyPresent:legacy!==null, reviewRequired,
        legacyChanged:reviewRequired || (baseline!==undefined && baseline!==fingerprint(legacy)), coordinated};
    }
    async function open(seed) {
      return locked(()=>{
        const raw=storage.getItem(V2), legacy=storage.getItem(V1);
        const original=raw!==null?JSON.parse(raw):null;
        const data=Data.migrate(raw!==null?original:(legacy!==null?JSON.parse(legacy):seed));
        // Establish a baseline for older V2 installations as well.
        if (data.legacyFingerprint===undefined && coordinated) {
          data.legacyFingerprint=fingerprint(legacy);
          // A pre-existing V2 may already have diverged from V1.
          if (raw!==null && legacy!==null) data.legacyReviewRequired=true;
        }
        if (coordinated && (raw===null || JSON.stringify(original)!==JSON.stringify(data))) {
          if (raw!==null) {
            const backupKey=original.profileHistoryVersion===undefined?PROFILE_BACKUP:UPDATE_BACKUP;
            if (storage.getItem(backupKey)===null) storage.setItem(backupKey,raw);
          }
          storage.setItem(V2,JSON.stringify(data));loadedRaw=storage.getItem(V2);
        } else loadedRaw=raw;
        initialSnapshot=JSON.stringify(data);
        return data;
      });
    }
    async function commit(data, options={}) {
      if (!coordinated) throw Error('This browser cannot coordinate writes. Open the app on localhost or HTTPS in a browser with Web Locks support.');
      const next=JSON.parse(JSON.stringify(data));
      if (!options.backup) Data.updateProfileEligibility(next,loadedRaw===null?null:JSON.parse(loadedRaw));
      Data.recalculateRecords(next);
      return locked(()=>{
        const legacy=storage.getItem(V1), state=status(legacy);
        if (state.stale) throw Error('Another tab changed the V2 database. Export your unsaved work if needed, then reload.');
        if (state.legacyChanged && !options.acknowledgeLegacy) throw Error('The V1 database changed in an older app. Export and review it before continuing.');
        next.legacyFingerprint=fingerprint(legacy);
        next.legacyReviewRequired=false;
        Data.validate(next);
        if (options.backup && loadedRaw!==null) storage.setItem(BACKUP,loadedRaw);
        const raw=JSON.stringify(next);
        storage.setItem(V2,raw);
        loadedRaw=raw;
        return next;
      });
    }
    function snapshot() { const raw=loadedRaw??initialSnapshot;return raw===null?null:JSON.parse(raw); }
    return {open,commit,status,snapshot,legacyText:()=>storage.getItem(V1)};
  }
  return {create,fingerprint,V1,V2,BACKUP,UPDATE_BACKUP,PROFILE_BACKUP};
})();
if (typeof module!=='undefined' && module.exports) module.exports=UniverseStorage;

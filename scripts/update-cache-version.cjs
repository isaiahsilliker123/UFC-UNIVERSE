const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const root=path.resolve(__dirname,'..');
const swPath=path.join(root,'sw.js');
const sw=fs.readFileSync(swPath,'utf8');
const indexPath=path.join(root,'index.html');
const index=fs.readFileSync(indexPath,'utf8');
const scripts=['universe-data.js','universe-storage.js','app.js'];
const releaseHash=crypto.createHash('sha256');
for(const file of scripts){
  releaseHash.update(file+'\0');
  releaseHash.update(fs.readFileSync(path.join(root,file),'utf8').replace(/\r\n/g,'\n'));
}
const scriptVersion=releaseHash.digest('hex').slice(0,16);
let nextIndex=index, nextSw=sw;
for(const file of scripts){
  const tag=new RegExp('(src="\\./'+file.replace(/\./g,'\\.')+')(?:\\?v=[a-f0-9]+)?(")','g');
  const asset=new RegExp("'\\./"+file.replace(/\./g,'\\.')+"(?:\\?v=[a-f0-9]+)?'","g");
  if(!tag.test(index)||!asset.test(sw))throw Error('Missing script reference: '+file);
  tag.lastIndex=0;asset.lastIndex=0;
  nextIndex=nextIndex.replace(tag,'$1?v='+scriptVersion+'$2');
  nextSw=nextSw.replace(asset,"'./"+file+'?v='+scriptVersion+"'");
}
const marker=/const CACHE = 'ufc-universe-[^']+';/;
const assets=/const ASSETS = \[([^\]]+)\];/.exec(sw);
if(!marker.test(sw)||!assets)throw Error('Missing service worker cache configuration.');
const files=[...assets[1].matchAll(/'\.\/([^']+)'/g)].map(m=>m[1].split('?')[0]);
if(!files.length)throw Error('No cached assets found.');
const hash=crypto.createHash('sha256');
hash.update(nextSw.replace(/\r\n/g,'\n').replace(marker,"const CACHE = 'CACHE_VERSION';"));
for(const file of files){
  hash.update(file+'\0');
  const bytes=file==='index.html'?Buffer.from(nextIndex):fs.readFileSync(path.join(root,file));
  hash.update(/\.(html|js|webmanifest|json|css)$/i.test(file)?bytes.toString('utf8').replace(/\r\n/g,'\n'):bytes);
}
const replacement="const CACHE = 'ufc-universe-"+hash.digest('hex').slice(0,16)+"';";
if(process.argv.includes('--check')){
  if(index!==nextIndex||sw!==nextSw||!sw.includes(replacement)){console.error('Asset versions are stale. Run the script without --check.');process.exitCode=1;}
  else console.log('Cache version matches app assets.');
}else{
  if(index!==nextIndex)fs.writeFileSync(indexPath,nextIndex);
  fs.writeFileSync(swPath,nextSw.replace(marker,replacement));
  console.log('Updated service worker cache version.');
}

const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const root=path.resolve(__dirname,'..');
const swPath=path.join(root,'sw.js');
const sw=fs.readFileSync(swPath,'utf8');
const marker=/const CACHE = 'ufc-universe-[^']+';/;
const assets=/const ASSETS = \[([^\]]+)\];/.exec(sw);
if(!marker.test(sw)||!assets)throw Error('Missing service worker cache configuration.');
const files=[...assets[1].matchAll(/'\.\/([^']+)'/g)].map(m=>m[1]);
if(!files.length)throw Error('No cached assets found.');
const hash=crypto.createHash('sha256');
hash.update(sw.replace(/\r\n/g,'\n').replace(marker,"const CACHE = 'CACHE_VERSION';"));
for(const file of files){
  hash.update(file+'\0');
  const bytes=fs.readFileSync(path.join(root,file));
  hash.update(/\.(html|js|webmanifest|json|css)$/i.test(file)?bytes.toString('utf8').replace(/\r\n/g,'\n'):bytes);
}
const replacement="const CACHE = 'ufc-universe-"+hash.digest('hex').slice(0,16)+"';";
if(process.argv.includes('--check')){
  if(!sw.includes(replacement)){console.error('Cache version is stale. Run the script without --check.');process.exitCode=1;}
  else console.log('Cache version matches app assets.');
}else{
  fs.writeFileSync(swPath,sw.replace(marker,replacement));
  console.log('Updated service worker cache version.');
}

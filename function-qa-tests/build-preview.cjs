'use strict';
// Single HTML preview from one checkout. The deployable files retain their original layout.
const fs=require('node:fs'), path=require('node:path');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'), destination=process.argv[2];
if(!destination) throw Error('Usage: node trace-tests/build-preview.cjs OUTPUT.html');
const commit=execFileSync('git',['-C',root,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
if(execFileSync('git',['-C',root,'status','--porcelain'],{encoding:'utf8'}).trim()) throw Error('Preview needs a clean candidate');
const read=file=>{
  const resolved=path.resolve(root,file);
  if(!resolved.startsWith(root+path.sep)) throw Error('Preview path must be in checkout');
  return fs.readFileSync(resolved);
};
const media=new Map();
function dataVideo(file){
  if(!media.has(file)) media.set(file,'data:video/mp4;base64,'+read(file).toString('base64'));
  return media.get(file);
}
let html=read('index.html').toString('utf8');
html=html.replace('<head>','<head>\n  <meta name="source-commit" content="'+commit+'">');
html=html.replace(/<link rel="stylesheet" href="([^"]+)">/g,(_tag,file)=>{
  const css=read(file).toString('utf8');
  if(/<\/style\b/i.test(css)) throw Error('Unexpected inline CSS terminator');
  return '<style>\n'+css+'\n</style>';
});
html=html.replace(/<script src="([^"]+)"><\/script>/g,(_tag,file)=>{
  let js=read(file).toString('utf8');
  if(file==='tips.js') js=js.replace(/assets\/[a-z0-9_]+\.mp4/g,dataVideo);
  if(/<\/script\b/i.test(js)) throw Error('Unexpected inline JavaScript terminator');
  return '<script>\n'+js+'\n</script>';
});
html=html.replace(/(<source src=")(assets\/[a-z0-9_]+\.mp4)(")/g,(_tag,before,file,after)=>before+dataVideo(file)+after);
if(media.size!==6 || /<script src=|<link rel="stylesheet" href=|\bassets\/[a-z0-9_]+\.mp4/.test(html)){
  throw Error('Preview still has unresolved assets');
}
fs.writeFileSync(destination,html,{flag:'wx'});
console.log(commit+' '+Buffer.byteLength(html)+' bytes');

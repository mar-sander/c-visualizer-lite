'use strict';
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const MIME={'.html':'text/html','.css':'text/css','.js':'text/javascript','.mp4':'video/mp4'};
async function host(roots){
  const server=http.createServer((req,res)=>{
    try{
      const [,slot,...parts]=new URL(req.url,'http://127.0.0.1').pathname.split('/');
      const root=roots[slot]&&path.resolve(roots[slot]);
      const file=root&&path.resolve(root,decodeURIComponent(parts.join('/')));
      if(!root||!file.startsWith(root+path.sep)) return res.writeHead(404).end();
      res.writeHead(200,{'Content-Type':MIME[path.extname(file)]||'application/octet-stream'});
      res.end(fs.readFileSync(file));
    }catch(_error){res.end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  return {server,url:slot=>'http://127.0.0.1:'+server.address().port+'/'+slot+'/index.html'};
}
module.exports={host};

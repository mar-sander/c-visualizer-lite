'use strict';
const {main,fnMain}=require('./engine.cjs');
const {fmt,loop,branch,sel}=require('./fixtures.cjs');
const SEED=0x1a7ace01;
function generate(count=100) {
  let seed=SEED;
  const rand=(lo,hi)=>{
    seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;
    return lo+(seed>>>0)%(hi-lo+1);
  };
  const values=(size)=>Array.from({length:size},()=>rand(-40,40));
  const reducers={
    sequence(n) {
      const lo=rand(-15,15), stride=rand(1,5), bias=rand(-20,20), hi=lo+(n-1)*stride;
      const path=Array.from({length:n},(_,i)=>lo+i*stride);
      const series=path.reduce((arr,i)=>[...arr,arr.at(-1)+i],[bias]);
      return {body:'int i,s='+bias+';\n'+loop('for(i='+lo+';i<='+hi+';i=i+'+stride+')','s=s+i;')+'\n'+fmt('s'),
        out:series.at(-1),rows:[n,1,0],final:{'main:s':series.at(-1)},
        selection:sel('s'),afterSeries:series.slice(1)};
    },
    while(n) {
      const step=rand(1,7), start=rand(0,30), floor=start-n*step, factor=rand(1,9);
      const after=Array.from({length:n},(_,i)=>start-(i+1)*step);
      const acc=after.reduce((sum,x)=>sum+(x+step)*factor,0);
      return {body:'int i='+start+',s=0;\n'+loop('while(i>'+floor+')','s=s+i*'+factor+';\ni=i-'+step+';')+'\n'+fmt('s'),
        out:acc,rows:[n,1,0],final:{'main:i':floor,'main:s':acc}};
    },
    conditional(n) {
      const lo=rand(-15,10), bias=rand(-50,50), mod=rand(2,7), even=rand(1,21), odd=rand(1,31);
      let result=bias;
      const truth=[];
      for(let x=lo;x<lo+n;x++){const yes=x%mod===0;truth.push(yes);result+=yes?even:-odd;}
      return {body:'int i,s='+bias+';\n'+loop('for(i='+lo+';i<'+(lo+n)+';i++)',
        branch('i%'+mod+'==0','s=s+'+even+';','s=s-'+odd+';'))+'\n'+fmt('s'),out:result,truth,rows:[n,1,0]};
    },
    earlyBreak(n) {
      const start=rand(-30,20), stop=rand(0,n-1), bias=rand(-30,30), bump=rand(1,8);
      const limit=start+n, hit=start+stop;
      return {body:'int i,s='+bias+';\n'+loop('for(i='+start+';i<'+limit+';i++)',
        's=s+'+bump+';\n'+branch('i=='+hit,'break;')+'\ns=s+i;')+'\n'+fmt('s'),
        out:bias+(stop+1)*bump+(stop*(2*start+stop-1))/2,rows:[stop+1,0,1],breakAt:stop,final:{'main:i':hit}};
    },
    nested(n) {
      const outer=rand(1,4), inner=rand(1,4), factor=rand(1,9), bias=rand(-20,20);
      const triangular=n*(n-1)/2;
      return {body:'int i,j,s='+bias+';\n'+loop('for(i=0;i<'+outer+';i++)',
          loop('for(j=0;j<'+inner+'+i;j++)','s=s+'+factor+';'))+'\n'+fmt('s+'+triangular),
        out:bias+factor*(outer*inner+outer*(outer-1)/2)+triangular,
        rows:[outer+outer*inner+outer*(outer-1)/2,outer+1,0],visits:outer+1};
    },
    max(n) {
      const a=values(n);
      const maximum=Math.max(...a);
      return {body:'int a['+n+']={'+a+'};\nint i,x,high;\nhigh=a[0];\n'+loop('for(i=1;i<'+n+';i++)','x=a[i];\n'+branch('x>high','high=x;'))+'\n'+fmt('high'),
        out:maximum,final:{'main:high':maximum},rows:[n-1,1,0]};
    },
    search(n) {
      const a=values(n);
      const target=rand(0,4) ? a[rand(0,n-1)] : rand(50,80);
      const result=a.indexOf(target);
      return {body:'int a['+n+']={'+a+'};\nint i,x,found=-1;\n'+loop('for(i=0;i<'+n+';i++)','x=a[i];\n'+branch('x=='+target,'found=i;\nbreak;'))+'\n'+fmt('found'),
        out:result,rows:result<0?[n,1,0]:[result+1,0,1]};
    },
    swap(n) {
      const a=values(n), p=rand(0,n-1), q=rand(0,n-1);
      const transformed=a.slice();
      [transformed[p],transformed[q]]=[transformed[q],transformed[p]];
      return {body:'int a['+n+']={'+a+'};\nint i='+p+',j='+q+',t;\nt=a[i];\na[i]=a[j];\na[j]=t;\nprintf("%d,%d",a[i],a[j]);',
        out:[transformed[p],transformed[q]].join(','),final:Object.fromEntries(transformed.map((v,i)=>['main:a['+i+']',v]))};
    },
    sort(n) {
      const length=Math.min(n,7), a=values(length), ascending=Boolean(rand(0,1));
      const sorted=a.slice().sort((x,y)=>ascending?x-y:y-x);
      return {body:'int a['+length+']={'+a+'};\nint i,j,x,y;\n'+
        loop('for(i=0;i<'+(length-1)+';i++)',loop('for(j=0;j<'+(length-1)+'-i;j++)',
          'x=a[j];\ny=a[j+1];\n'+branch('x'+(ascending?'>':'<')+'y','a[j]=y;\na[j+1]=x;')))+'\n'+
        loop('for(i=0;i<'+length+';i++)',fmt('a[i]','%d,')),
        out:sorted.join(',')+',',final:Object.fromEntries(sorted.map((v,i)=>['main:a['+i+']',v]))};
    },
    typed(n) {
      const a=rand(-160,160)/4,b=rand(-160,160)/4, num=rand(-40,40);
      const val=a+b*n, trunc=Math.trunc(val);
      return {body:'double a='+a.toFixed(2)+',b='+b.toFixed(2)+';\nint x=(int)(a+b*'+n+');\nprintf("%.2f,%d,%d",a+b*'+n+',x,'+num+');',
        out:[val.toFixed(2),String(trunc),num].join(','),final:{'main:x':trunc||0}};
    },
    repeatedCalls(n) {
      const add=rand(-10,10), x=rand(-40,40), scale=rand(1,7);
      const val=(y)=>y*scale+add;
      return {fn:'int f(int x,int scale){int t=x*scale;\nreturn t+'+add+';}',
        body:'int x='+x+',y,z;\ny=f(x,'+scale+');\nz=f(y,'+n+');\nprintf("%d,%d",y,z);',
        out:[val(x),val(x)*n+add].join(','),frames:['f#1','f#2']};
    },
    branchCalls(n) {
      const x=rand(-40,40), y=rand(-40,40);
      const greater=x>y;
      return {fn:'int f(int x,int y){if(x>y){return x-y;}else{return y-x;}}',
        body:'int a='+x+',r;\nr=f(a,'+y+');\nprintf("%d",r+'+n+');',
        out:Math.abs(x-y)+n,truth:[greater],frames:['f#1']};
    }
  };
  const corpus=[], seen=new Set();
  for(const [family,build] of Object.entries(reducers)) {
    let i=0;
    while(i<count) {
      const {fn,body,out,...expected}=build(rand(2,12));
      const code=fn ? fnMain(fn,body) : main(body);
      if(seen.has(code)) continue;
      seen.add(code);
      corpus.push({id:'generated/'+family+'/'+String(i).padStart(3,'0'),code,out:String(out),
        route:fn?'function':'normal',native:i%8===0,selection:[],...expected});
      i++;
    }
  }
  return corpus;
}
module.exports={generate,SEED};

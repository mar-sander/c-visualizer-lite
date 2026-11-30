'use strict';

const {main, program} = require('../unified-trace-tests/support.cjs');
const SEED = 0xafb98cf7;
const field = (name, type, value) => ({name, type, value});
const numeric = (name, value) => field(name, 'int', value);
const peak = values => values.at(-1);
const sequence = (length, initial, advance) => {
  const values = [initial];
  for(let index = 0; index < length; index++) values.push(advance(peak(values), index));
  return values;
};

const loop = (header, body) => header + '{\n' + body + '\n}';
const printf = (expression) => 'printf("audit:%d\\n",'+expression+');';
const standard = (body, fields, value, more = {}) => ({route:'normal', code:main(body), fields,
  stdout:'audit:'+value+'\n', ...more});
const assisting = (fn, body, fields, value, calls) => ({route:'function', code:program(fn,body), fields,
  stdout:'audit:'+value+'\n', calls});

const families = {
  'straight-and-same-write'(a,b,c){
    const changes = [a, a + b, a + b, (a + b) * c];
    return standard('int s='+a+';\ns=s+('+b+');\ns=s;\ns=s*'+c+';\n'+printf('s'),
      [numeric('s', peak(changes))], peak(changes), {writes: {'main:s':changes}});
  },
  'for-null-or-false'(a,b,c){
    const count = c % 6;
    const sums = sequence(count, a, (total,i) => total + i + b);
    return standard('int i,s='+a+';\n'+loop('for(i=0;i<'+count+';i++)','s=s+i+('+b+');')+'\n'+printf('s'),
      [numeric('s',peak(sums)),numeric('i',count)],peak(sums), {loops:sums,writes:{'main:s':sums}});
  },
  'while-with-break'(a,b,c){
    const count = c % 6;
    const sums = sequence(count, a, total => total - b);
    const body = 'if(i=='+count+'){\nbreak;\n}\ns=s-('+b+');\ni++;';
    return standard('int s='+a+',i=0;\n'+loop('while(i<9)',body)+'\n'+printf('s'),
      [numeric('i',count),numeric('s',peak(sums))],peak(sums), {loops:sums, break:true});
  },
  'triple-visit'(a,b,c){
    const width = c%3+1;
    const innermost = loop('for(k=0;k<2;k++)','s=s+i-j+k;');
    const body = loop('for(i=0;i<'+width+';i++)',loop('for(j=0;j<2;j++)',innermost));
    const expected = a + 2*width*(width-1);
    return standard('int i,j=0,k=0,s='+a+';\nint unused='+b+';\n'+body+'\n'+printf('s'),
      [numeric('i',width),numeric('s',expected)],expected,{loopCount:(width+1)+3*width+6*width});
  },
  'array-read-write-order'(a,b,c){
    const expected = a+b+c;
    return standard('int audit[100]={'+a+','+b+'};\nint i=98,s=0;\n'+
      'audit[98]='+c+';\naudit[i+1]=audit[0]+audit[1];\ns=audit[98]+audit[99];\n'+printf('s'),
      [numeric('s',expected),numeric('i',98)],expected,{array:true});
  },
  'branch-typed'(a,b,c){
    const selected = a>b ? c : a===b ? 3 : -c;
    return standard('int a='+a+',b='+b+',s;\nchar symbol=65;\ndouble scaled='+c+'.25;\n'+
      'if(a>b){\ns=(int)scaled;\n}else if(a==b){\ns=3;\n}else{\ns=-(int)scaled;\n}\n'+printf('s'),
      [numeric('s',selected),field('symbol','char',65),field('scaled','double',c+.25)],selected);
  },
  'function-shadow-separate-scope'(a,b,c){
    const first = a+b, second = first+c;
    return assisting('int audit_f(int p,int q){int s=p+q;s=s;return s;}',
      'int s='+a+',out;\nout=audit_f(s,'+b+');\ns=audit_f(out,'+c+');\n'+printf('s'),
      [numeric('out',first),numeric('s',second)],second,[
        {args:[a,b], local:first, returned:first, stored:first},
        {args:[first,c], local:second, returned:second, stored:second}
      ]);
  },
  'function-convert-caller'(a,b,c){
    const x = a >= 0 ? a+.75 : a-.75;
    const d = a + Number(b+'.25'), stored = Math.trunc(d) || 0;
    return assisting('double audit_f(int p,double q){double s=p+q;return s;}',
      'double a='+x+',unused='+c+'.5;\nint s=3;\ns=audit_f(a,'+b+'.25);\n'+printf('s'),
      [numeric('s',stored),field('a','double',x)],stored,
      [{args:[a,Number(b+'.25')], local:a+Number(b+'.25'), returned:a+Number(b+'.25'),
        stored:Math.trunc(a+Number(b+'.25')) || 0}]);
  }
};

function fixtures(){
  const old = new Set(require('../unified-trace-tests/generated.cjs').fixtures().map(t => t.code));
  let random = SEED;
  const next = max => {
    random ^= random << 13;
    random ^= random >>> 17;
    random ^= random << 5;
    return (random >>> 0) % max;
  };
  const cases = [];
  for(const [family, build] of Object.entries(families)){
    for(let i = 0; i < 650;){
      const a = next(1001)-500, b = next(901)-450, c = next(29)+1;
      const fixture = build(a,b,c);
      if(old.has(fixture.code)) continue;
      old.add(fixture.code);
      cases.push({id:family+'/'+i++, family, ...fixture});
    }
  }
  return cases;
}

module.exports = {fixtures, SEED};

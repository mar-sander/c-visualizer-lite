'use strict';

const {main} = require('../../trace-tests/engine.cjs');

const sum = main('int i=1, sum=0;\nwhile(i<=5){\nsum=sum+i;\ni++;\n}\nprintf("%d\\n",sum);');
const mixed = main('int i=0,j=0,s=0;\nwhile(i<2){\ns=s+2;\ni++;\n}\nfor(j=0;j<2;j++){\ns=s+3;\n}\nwhile(i>0){\ns=s+1;\ni--;\n}\nprintf("%d",s);');
const twoVariables = main('int i=1, limit=7, seen, held=7, t=0;\nwhile(i * 2 + 1 < limit){\nseen=i;\nheld=held;\nt=t+1;\nt=t-1;\ni++;\n}\nprintf("%d",seen);');
const withArrays = main('int a[3]={3,4,5};\nint i=0,x=0;\nwhile(i<3){\nif(a[i]>3){\nx=a[i-1];\na[i]=x+a[i];\n}else{\na[i]=a[i]+1;\n}\ni++;\n}\nprintf("%d %d %d",a[0],a[1],a[2]);');
const withInput = main('int n,k,i=0;\nscanf("%d",&n);\nwhile(i<n){\ni++;\n}\nprintf("A%d",i);\nscanf("%d",&k);\nprintf("B%d",k);');
const withBreak = main('int i=0;\nwhile(i<3){\ni=i+1;\nbreak;\ni++;\n}\nprintf("%d",i);');
const withReturn = main('int i=0;\nwhile(i<21){\ni++;\nif(i==20){\nprintf("ret");\nreturn 0;\n}\n}\nprintf("BAD");');
const countTo = limit => main('int i=0;\nwhile(i<'+limit+'){\ni++;\n}\nprintf("%d",i);');

module.exports = {sum,mixed,twoVariables,withArrays,withInput,withBreak,withReturn,countTo};

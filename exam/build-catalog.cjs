// 個別Cファイルを正本として、ローカル配布・単体HTML共通の教材データを生成する。
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ranges = [['例題', 1, 4], ['練習問題', 5, 15], ['章末問題', 16, 31]];
const lessons = [];
for(const [group, first, last] of ranges){
  for(let number = first; number <= last; number++){
    const suffix = String(number).padStart(2, '0');
    const filename = 'EX-' + suffix + '.c';
    const code = fs.readFileSync(path.join(__dirname, filename), 'utf8').replace(/\r\n/g, '\n');
    const title = /^\/\/ 【([^\n]+≒　[^\n]+　⋯P\.\d{3})】\n/.exec(code);
    if(!title) throw new Error('教材タイトルを確認してください ' + filename);
    lessons.push({id:'exam-' + suffix, group, label:title[1], code});
  }
}
const header = '// exam/build-catalog.cjs で生成。編集元は exam/EX-*.c。\n';
fs.writeFileSync(path.join(__dirname, 'catalog.js'), header + 'const examLessons = ' + JSON.stringify(lessons, null, 2) + ';\n');

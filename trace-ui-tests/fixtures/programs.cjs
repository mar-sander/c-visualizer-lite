const TraceDemoCases = (() => {
  const main = body => '#include <stdio.h>\nint main(void){\n'+body+'\n    return 0;\n}\n';
  const pack = (label, body) => ({label, code:main(body)});
  return {
    sum:pack('累積和',
`    int i, sum = 0;
    for(i = 1; i <= 5; i++){
        sum = sum + i;
    }
    printf("%d\\n", sum);`),
    maximum:pack('配列の最大値',
`    int i, max, data[5] = {38,12,78,91,55};
    max = data[0];
    for(i = 1; i < 5; i++){
        if(max < data[i]){
            max = data[i];
        }
    }
    printf("%d\\n", max);`),
    multiple:pack('独立した2つのループ',
`    int n, total = 0;
    for(n = 8; n > 0; n -= 2){
        total = total + n;
    }
    for(n = 0; n < 3; n++){
        total = total + 1;
    }
    printf("%d\\n", total);`),
    nested:pack('二重ループ',
`    int i, j, s = 0;
    for(i = 0; i < 3; i++){
        for(j = 0; j < 2; j++){
            s = s + i + j;
        }
    }
    printf("%d\\n", s);`),
    triple:pack('三重ループ',
`    int i, j, k, s = 0;
    for(i = 0; i < 2; i++){
        for(j = 0; j < 2; j++){
            for(k = 0; k < 2; k++){
                s = s + i + j + k;
            }
        }
    }
    printf("%d\\n", s);`),
    breaks:pack('内側ループの break',
`    int i, j, s = 0;
    for(i = 0; i < 3; i++){
        for(j = 0; j < 3; j++){
            if(j == 1){
                break;
            }
            s = s + i;
        }
    }
    printf("%d\\n", s);`),
    long:pack('長い表（40回）',
`    int n, sum = 0;
    for(n = 1; n <= 40; n++){
        sum = sum + n;
    }
    printf("%d\\n", sum);`)
  };
})();
if(typeof module === 'object' && module.exports) module.exports=TraceDemoCases;

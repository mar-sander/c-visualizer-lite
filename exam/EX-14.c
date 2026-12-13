// 【27-2≒　和暦から西暦への変換　⋯P.098】
#include <stdio.h>

int main(void){
    int firstYear[3] = {1926, 1989, 2019};
    int era, year, index, elapsed, western;

    // 昭和＝1、平成＝2、令和＝3。番号と年（元年は1）を1行ずつ入力する。
    // 例は3と5。番号は1～3、年はその元号で実際に使われた正の年とする。
    scanf("%d", &era);
    scanf("%d", &year);

    // 番号1は表の先頭（添字0）に対応する。
    index = era - 1;
    // 元年から何年たったかを足す。元年なら経過は0年になる。
    elapsed = year - 1;
    western = firstYear[index] + elapsed;
    printf("西暦%d年\n", western);
    return 0;
}

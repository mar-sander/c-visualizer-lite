// 【問7≒　配列内の得点の合計と平均　⋯P.107】
#include <stdio.h>

int main(void){
    int score[5] = {12, 17, 23, 30, 33};
    int index, total = 0;
    float average;

    // 5回の得点はすでに配列にある。入力せず、添字0から順に合計を更新する。
    for(index = 0; index < 5; index++){
        total = total + score[index];
    }

    // 最後の33点を34点に変えてみよう。合計を割る前にfloatにすると端数も残る。
    average = (float)total / 5;
    printf("5回の合計 = %d点\n", total);
    printf("平均 = %.1f点\n", average);
    return 0;
}

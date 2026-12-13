// 【24-1≒　3つの整数の合計と平均　⋯P.087】
#include <stdio.h>

int main(void){
    int morning, noon, evening;
    int total;
    float average;

    // 3回の観測で数えた鳥の数を、朝・昼・夕の順に1行1値で入力する。
    // 例は12、17、20。各回0～100羽として、余りが出る平均を試そう。
    scanf("%d%d%d", &morning, &noon, &evening);
    total = morning + noon + evening;

    // 割る前に合計を実数にする。割った後の変換では小数部分を取り戻せない。
    average = (float)total / 3;
    printf("合計 = %d羽\n", total);
    printf("1回の平均 = %.2f羽\n", average);
    return 0;
}

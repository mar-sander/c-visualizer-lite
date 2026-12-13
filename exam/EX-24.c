// 【問9≒　配列データの横棒グラフ　⋯P.108】
#include <stdio.h>

int main(void){
    int bikes[9] = {2, 5, 0, 3, 1, 4, 2, 6, 3};
    int rack, mark;

    // 9か所の駐輪台を上から順に表示する。入力は不要。1台の自転車を#ひとつで表す。
    for(rack = 0; rack < 9; rack++){
        for(mark = 0; mark < bikes[rack]; mark++){
            printf("#");
        }
        // 空の駐輪台にも1行を割り当てる。3番目の0を2に変えると、どの行が変わるだろう。
        printf("\n");
    }
    return 0;
}

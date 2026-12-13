// 【問14≒　入力値の5段階分類　⋯P.112】
#include <stdio.h>

int main(void){
    int bins[5] = {0, 0, 0, 0, 0};
    int count, item, charge, group;

    // 点検する電池の個数（1～10）を入力し、残量を1個ずつ整数の百分率で入力する。
    scanf("%d", &count);
    for(item = 0; item < count; item++){
        // 0未満または100超なら同じ電池の値を再入力する。試しに-1、101、0を続けてみよう。
        do{
            scanf("%d", &charge);
        }while(charge < 0 || charge > 100);

        // 高い区分から順に決める。20と21を続けて入れると、どの箱が増えるだろう。
        if(charge > 80){
            group = 4;
        }else if(charge > 60){
            group = 3;
        }else if(charge > 40){
            group = 2;
        }else if(charge > 20){
            group = 1;
        }else{
            group = 0;
        }
        bins[group] = bins[group] + 1;
    }
    printf("0～20: %d個\n21～40: %d個\n41～60: %d個\n61～80: %d個\n81～100: %d個\n", bins[0], bins[1], bins[2], bins[3], bins[4]);
    return 0;
}

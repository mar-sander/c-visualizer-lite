// 【問2≒　組み合わせの数　⋯P.102】
#include <stdio.h>

int main(void){
    int members, seats, factor, choices;
    int numerator = 1;
    int denominator = 1;

    // 参加者の人数と、そこから選ぶ人数を1行ずつ入力する。例は7人から3人。
    // 0人を選んでもよい。階乗が32ビット整数に収まるよう、0≦選ぶ人数≦参加者数≦12とする。
    scanf("%d", &members);
    scanf("%d", &seats);
    for(factor = 1; factor <= members; factor++){
        numerator = numerator * factor;
    }

    // 選ぶ側と残る側、それぞれの並び順の重複を分母にまとめる。
    // どちらかが0人のとき、そのループは0回で積を変えない。
    for(factor = seats; factor > 0; factor--){
        denominator = denominator * factor;
    }
    for(factor = members - seats; factor > 0; factor--){
        denominator = denominator * factor;
    }
    choices = numerator / denominator;
    printf("選び方 = %d通り\n", choices);
    return 0;
}

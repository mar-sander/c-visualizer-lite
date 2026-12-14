// 【問15≒　最大公約数を用いた約分　⋯P.113】
#include <stdio.h>

int commonFactor(int left, int right);

int main(void){
    int top, bottom, factor;

    // 分子、分母の順に1～60の整数を1行ずつ入力する。42と56なら何で割れるだろう。
    scanf("%d", &top);
    scanf("%d", &bottom);
    factor = commonFactor(top, bottom);
    // 関数で引き算したのは仮引数。元の分子・分母を同じ戻り値で割って表示する。
    printf("約分後（分子/分母） = %d/%d\n", top / factor, bottom / factor);
    return 0;
}

int commonFactor(int left, int right){
    // 大きい方を差に置き換えても共通の約数は変わらない。一致するまで差を取る。
    while(left != right){
        if(left > right){
            left = left - right;
        }else{
            right = right - left;
        }
    }
    printf("最大公約数 = %d\n", left);
    return left;
}

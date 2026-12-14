// 【24-2≒　等差数列の和　⋯P.088】
#include <stdio.h>

int main(void){
    int levels;
    int blocks;

    // 上から1個、2個と増える段飾り。段数は1～100の整数を1つ入力する。
    // 逆向きの同じ段飾りと組にすると、どの段も「段数＋1」個になる。
    scanf("%d", &levels);
    blocks = levels * (levels + 1) / 2;

    // 2組分から1組分に戻した個数。まず1段、次に12段で確かめよう。
    printf("必要なブロック = %d個\n", blocks);
    return 0;
}

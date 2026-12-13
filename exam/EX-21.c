// 【問6≒　硬貨の最少枚数　⋯P.107】
#include <stdio.h>

int main(void){
    int amount, tens, fives, ones, left;

    // 0～49円の整数を1つ入力する。37円から1円増やすと、どの枚数が変わるだろう。
    scanf("%d", &amount);

    // 商は使える10円玉の枚数。払い終えた分を除き、余りだけを5円玉に渡す。
    tens = amount / 10;
    left = amount % 10;
    fives = left / 5;
    // 5円未満の残額は、そのまま1円玉の枚数になる。
    ones = left % 5;

    printf("10円玉 %d枚、5円玉 %d枚、1円玉 %d枚\n", tens, fives, ones);
    return 0;
}

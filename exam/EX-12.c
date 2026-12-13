// 【26-2≒　素数の判定　⋯P.095】
#include <stdio.h>

int main(void){
    int number;
    int divisor = 2;

    // 2～100の整数を1つ入力する。17と18では、探索はどこで止まるだろう。
    scanf("%d", &number);
    // 余りがある間は次の候補へ。割り切れたときは、その候補を残して止まる。
    while(number % divisor != 0){
        divisor = divisor + 1;
    }

    // 2から順に調べたので、最初の約数が自分自身なら途中に約数はなかった。
    if(divisor == number){
        printf("%dは素数です。\n", number);
    }else{
        printf("%dは素数ではありません。最初の約数は%dです。\n", number, divisor);
    }
    return 0;
}

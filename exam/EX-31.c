// 【問16≒　ユークリッドの互除法　⋯P.114】
#include <stdio.h>

int main(void){
    int dividend, divisor, saved, remainder;

    // 2～1000の整数を2個、1行ずつ入力する。84、126を逆順にしても答えは同じだろうか。
    scanf("%d", &dividend);
    scanf("%d", &divisor);
    if(dividend < 2 || dividend > 1000 || divisor < 2 || divisor > 1000){
        printf("2～1000の整数を2個指定してください。\n");
        return 0;
    }
    // 大きい値を割られる側に置き、最初の余りを求めてから反復に入る。
    if(dividend < divisor){
        saved = dividend;
        dividend = divisor;
        divisor = saved;
    }
    remainder = dividend % divisor;
    while(remainder != 0){
        // 除数を次の被除数に、余りを次の除数に渡す。順序を入れ替えると元の除数を失う。
        dividend = divisor;
        divisor = remainder;
        remainder = dividend % divisor;
    }
    printf("最後の除数 = %d\n", divisor);
    return 0;
}

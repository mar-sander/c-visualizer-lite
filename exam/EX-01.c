// 【7.1≒　入力値の2乗　⋯P.087】
#include <stdio.h>

int main(void){
    float reading;
    float square;

    // 例は2.5。負の値に変えたら、結果の符号はどうなるだろう。
    printf("測定値を1つ入力してください。\n");
    scanf("%f", &reading);

    // 元の測定値を残し、同じ値を掛けた結果だけを別の変数に入れる。
    square = reading * reading;
    printf("2乗 = %f\n", square);
    return 0;
}

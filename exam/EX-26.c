// 【問11≒　二次方程式の実数解　⋯P.109】
#include <stdio.h>
#include <math.h>

int main(void){
    float a, b, c, disc, root, plus, minus;

    // ax²+bx+c=0の係数を1行ずつ入力する。まず1、-5、6で2解を予想しよう。
    // この実験では各係数は-10～10の整数か0.5刻みの数とし、aには0以外を使う。
    scanf("%f", &a);
    scanf("%f", &b);
    scanf("%f", &c);
    disc = b * b - 4 * a * c;
    if(disc > 0){
        // 正の判別式では、同じ平方根を足す場合と引く場合で2つの解が得られる。
        root = sqrt(disc);
        plus = (-b + root) / (2 * a);
        minus = (-b - root) / (2 * a);
        printf("2つの解 = %.3f, %.3f\n", plus, minus);
    }else if(disc == 0){
        plus = -b / (2 * a);
        printf("重解 = %.3f\n", plus);
    }else{
        printf("実数解はありません。\n");
    }
    return 0;
}

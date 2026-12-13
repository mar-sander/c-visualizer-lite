// 【問13≒　合成速度と方向の計算　⋯P.111】
#include <stdio.h>
#include <math.h>

int main(void){
    double horizontal, vertical, speed, radians, degrees;
    double pi = 3.14159265;

    // 水平・鉛直の速度（m/s）を1行ずつ入力する。水平は0.5～100、鉛直は-100～100とする。
    // 例は3と4。鉛直だけを-4にしたら、速さと角度のどちらが変わるだろう。
    scanf("%lf", &horizontal);
    scanf("%lf", &vertical);
    speed = sqrt(horizontal * horizontal + vertical * vertical);
    // 水平が正なので鉛直との比が取れる。水平から上向きの角度を正とする。
    radians = atan(vertical / horizontal);
    degrees = radians * 180.0 / pi;
    printf("合成速度 = %.3f m/s\n", speed);
    printf("方向 = %.3f rad（%.3f度）\n", radians, degrees);
    return 0;
}

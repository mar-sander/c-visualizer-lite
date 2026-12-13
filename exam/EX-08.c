// 【25-2≒　三角関数の値の一覧　⋯P.092】
#include <stdio.h>
#include <math.h>

int main(void){
    int degrees;
    double radians, height, reach, slope;
    double pi = 3.141592653589793;

    // 長さ1の棒を水平から起こす。30度と60度で、高さと横幅はどう入れ替わるだろう。
    printf("角度    sin    cos    tan\n");
    for(degrees = 0; degrees <= 90; degrees += 30){
        // 半回転は180度でπラジアン。三角関数にはラジアンに直した角度を渡す。
        radians = degrees * pi / 180.0;
        height = sin(radians);
        reach = cos(radians);
        printf("%2d   %5.3f  %5.3f  ", degrees, height, reach);

        // 傾きは高さを横幅で割った値。棒が垂直になる角度では計算せず、記号を表示する。
        if(degrees < 90){
            slope = tan(radians);
            printf("%5.3f\n", slope);
        }else{
            printf("  ---\n");
        }
    }
    return 0;
}

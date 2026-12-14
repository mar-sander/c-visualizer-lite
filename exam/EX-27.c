// 【問12≒　格子点による円周率の近似　⋯P.110】
#include <stdio.h>

int main(void){
    double gap = 0.125;
    double x, y, estimate;
    int points = 0, inside = 0;

    // 一辺1の正方形を小さなマスに分け、各マスの右上の点を調べる。入力は不要。
    // gapを0.25に変えると、点の総数と円の内側に入る割合はどう変わるだろう。
    // gapを0.0625に変えて近似値を比べよう。Liteでは細かくしすぎると反復の安全上限で停止する。
    for(x = gap; x <= 1.0; x = x + gap){
        for(y = gap; y <= 1.0; y = y + gap){
            points = points + 1;
            if(x * x + y * y <= 1.0){
                inside = inside + 1;
            }
        }
    }
    // 半径1の四分円が占める面積の割合を点の割合で近似し、4倍する。
    estimate = 4.0 * inside / points;
    printf("全点 %d個、円内 %d個\n", points, inside);
    printf("円周率の近似値 = %.4f\n", estimate);
    return 0;
}

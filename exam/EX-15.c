// 【28-1≒　関数を用いた正方形の面積　⋯P.101】
#include <stdio.h>

double tileArea(double side);

int main(void){
    // 正方形のタイルの辺長（cm）。3.5を半分にしたら、面積は何倍だろう。
    double edge = 3.5;
    double area;

    // 辺長を渡し、計算から戻ってきた面積を受け取って表示する。
    area = tileArea(edge);
    printf("タイルの面積 = %.4f平方cm\n", area);
    return 0;
}

double tileArea(double side){
    // 仮引数sideに渡された長さを縦にも横にも使う。
    return side * side;
}

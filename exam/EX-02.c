// 【7.2≒　2つの値の比較　⋯P.089】
#include <stdio.h>

int main(void){
    float left;
    float right;

    // A、Bの順に1行ずつ入力する。例は12.5と18.3。
    printf("Aの測定値を入力してください。\n");
    scanf("%f", &left);
    printf("Bの測定値を入力してください。\n");
    scanf("%f", &right);

    // 同じ値のときにも注目する。Aを選ぶのは、Aが厳密に大きいときだけ。
    if(left > right){
        printf("採用 A = %.1f\n", left);
    }else{
        printf("採用 B = %.1f\n", right);
    }
    return 0;
}

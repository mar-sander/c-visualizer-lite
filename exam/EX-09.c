// 【25-3≒　二重forによる長方形　⋯P.092】
#include <stdio.h>

int main(void){
    int width = 5;
    int height = 3;
    int row, column;

    // 星を席に見立てて座席表を描く。幅だけを1にすると、行数はどうなるだろう。
    for(row = 1; row <= height; row++){
        // どの行も1列目から同じ幅まで描くので、各行の席数がそろう。
        for(column = 1; column <= width; column++){
            printf("*");
        }
        // 最後の席を描いてから、次の列ではなく次の行の先頭に移る。
        printf("\n");
    }
    return 0;
}

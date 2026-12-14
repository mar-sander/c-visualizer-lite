// 【25-1≒　二重forによる三角形　⋯P.091】
#include <stdio.h>

int main(void){
    int rows = 5;
    int row, mark;

    // 行が1つ進むたびに星を1個増やす。rowsを3にすると何行目まで残るだろう。
    for(row = 1; row <= rows; row++){
        // 毎行1個目から始め、今の行番号と同じ個数まで横に並べる。
        for(mark = 1; mark <= row; mark++){
            printf("*");
        }
        // 横一列を描き終わったところでだけ次の行へ移る。
        printf("\n");
    }
    return 0;
}

// 【25-4≒　かけ算の表　⋯P.093】
#include <stdio.h>

int main(void){
    int row, column, product;
    int limit = 6;

    // 行で段を選び、列を進めて同じ段の式を横に並べる。
    // 入力は不要。limitを3に変えると、最後の式はいくつになるだろう。
    for(row = 1; row <= limit; row++){
        for(column = 1; column <= limit; column++){
            product = row * column;
            // 積の欄を2文字分にそろえると、1桁と2桁の答えを縦に見比べられる。
            printf("%d×%d=%2d", row, column, product);
            if(column < limit){
                printf("  ");
            }
        }
        printf("\n");
    }
    return 0;
}

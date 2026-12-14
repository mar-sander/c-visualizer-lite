// 【7.3≒　連続する整数の総和　⋯P.090】
#include <stdio.h>

int main(void){
    int day;
    int last = 8;
    int total = 0;

    // 毎日、その日の日数と同じ枚数のカードを加える。最初は空の箱から始める。
    // 例は8日間。lastを4に変えたときの合計を予想してみよう。
    for(day = 1; day <= last; day++){
        total = total + day;
    }
    printf("カードの合計 = %d枚\n", total);
    return 0;
}

// 【問8≒　欠席者を除いた得点集計　⋯P.108】
#include <stdio.h>

int main(void){
    int score[10] = {82, 0, -1, 96, 75, -2, 68, 91, 54, 74};
    int seat, total = 0, present = 0;
    float average;

    // 入力は不要。0～100は得点、負の値は欠席の記録。0点を欠席に変えると平均はどう動くだろう。
    for(seat = 0; seat < 10; seat++){
        if(score[seat] >= 0){
            total = total + score[seat];
            present = present + 1;
        }
    }
    printf("合計 = %d点、出席 = %d人\n", total, present);
    // 全員欠席なら平均を定められない。出席者がいるときだけ、その人数で割る。
    if(present > 0){
        average = (float)total / present;
        printf("平均 = %.2f点\n", average);
    }else{
        printf("全員欠席のため平均はありません。\n");
    }
    return 0;
}

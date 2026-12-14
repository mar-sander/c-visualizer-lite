// 【問10≒　入力したデータの合計と平均　⋯P.109】
#include <stdio.h>

int main(void){
    int visitors[5];
    int day, total = 0;
    float average;

    // 5日分の来場者数を1日ずつ、各日0～1000人の整数で入力する。例は3、8、10、11、12。
    for(day = 0; day < 5; day++){
        scanf("%d", &visitors[day]);
        // 今受け取った日の記録を足す。次の入力を待つ間に、ここまでの合計を確かめよう。
        total = total + visitors[day];
    }

    // 合計は最大5000人。5で割り切れない場合にも実数の平均を残す。
    average = (float)total / 5;
    printf("5日間の合計 = %d人\n", total);
    printf("1日あたり = %.1f人\n", average);
    return 0;
}

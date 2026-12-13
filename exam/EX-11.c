// 【26-1≒　タクシー料金の計算　⋯P.094】
#include <stdio.h>

int main(void){
    float distance, remaining;
    int fare = 500;

    // 架空の料金表で短い乗車を試す。距離はkm単位で1行に1値。
    // 例として0、2.75の順に入力し、どちらが計算に使われるか観察する。
    do{
        scanf("%f", &distance);
    }while(distance <= 0);

    // 最初の1.5kmは基本料金に含まれる。そこまでなら追加区間はない。
    remaining = distance - 1.5;
    while(remaining > 0){
        // 半区間だけ残っていても次の区間に入っているため、1区間分を加える。
        fare = fare + 100;
        remaining = remaining - 0.5;
    }
    printf("乗車料金 = %d円\n", fare);
    return 0;
}

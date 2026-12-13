// 【問4≒　水道料金の段階別計算　⋯P.104】
#include <stdio.h>

int main(void){
    int basic[3] = {900, 1500, 2400};
    int span[4] = {10, 10, 20, 20};
    float rate[5] = {60, 95.5, 130, 165, 200};
    int size, remaining, tier = 0;
    int yen;
    float charge;

    // 架空の料金表。サイズは1～3、使用量は0～100の整数を1行ずつ入力する。
    // サイズ2、使用量13なら、最初の10と残りの3は別々の単価になる。
    scanf("%d", &size);
    scanf("%d", &remaining);
    charge = basic[size - 1];

    // 幅がある区間は4つ。添字を先に調べ、最後の単価に達したら幅を読まない。
    while(tier < 4 && remaining > span[tier]){
        charge = charge + span[tier] * rate[tier];
        remaining = remaining - span[tier];
        tier = tier + 1;
    }

    // 境界ちょうどなら今の単価が最後の1単位まで適用される。
    charge = charge + remaining * rate[tier];
    yen = (int)charge;
    printf("水道料金 = %d円\n", yen);
    return 0;
}

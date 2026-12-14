// 【27-1≒　配列内のデータ検索　⋯P.097】
#include <stdio.h>

int main(void){
    int products[10] = {14, 18, 22, 29, 34, 41, 48, 53, 65, 72};
    int wanted;
    int slot = 0;

    // 棚で探したい製品番号を整数で入力する。41と99では止まり方がどう違うだろう。
    scanf("%d", &wanted);
    while(slot < 10){
        if(products[slot] == wanted){
            // 見つけた棚の添字を保つため、次の棚へ進む前に探索を終える。
            break;
        }
        slot = slot + 1;
    }

    // 10は最後の棚を通り過ぎた印。棚の表示番号だけを1始まりにする。
    if(slot < 10){
        printf("棚の位置 = %d番目\n", slot + 1);
    }else{
        printf("該当する製品はありません。\n");
    }
    return 0;
}

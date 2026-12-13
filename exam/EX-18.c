// 【問3≒　配列の昇順並べ替え　⋯P.104】
#include <stdio.h>

int main(void){
    int labels[5] = {8, 3, 6, 2, 5};
    int add, pos, saved;

    // 番号札を左から1枚ずつ整列済みの列に加える。入力は不要。
    for(add = 1; add < 5; add++){
        // 新しい札を左隣と比べながら戻す。同じ番号なら順序を保って止まる。
        for(pos = add; pos > 0; pos--){
            if(labels[pos - 1] <= labels[pos]){
                break;
            }
            // 左隣の番号を退避してから、2枚の位置を交換する。
            saved = labels[pos - 1];
            labels[pos - 1] = labels[pos];
            labels[pos] = saved;
        }
    }

    // 初期値を昇順に変えると、比較と交換の回数はどう変わるだろう。
    for(pos = 0; pos < 5; pos++){
        printf("%d番\n", labels[pos]);
    }
    return 0;
}

// 【問1≒　順位順の記録表示　⋯P.101】
#include <stdio.h>

int main(void){
    float seconds[6] = {8.4, 7.5, 7.8, 7.5, 8.1, 8.7};
    int rank[6] = {5, 1, 3, 1, 4, 6};
    int place, lane;

    // 入力は不要。記録と順位はどちらもコース順で、同じ添字が同じ走者を指す。
    for(place = 1; place <= 6; place++){
        // 順位を一つ選んで全コースを見る。最初の一人で止めると同着を見落とす。
        for(lane = 0; lane < 6; lane++){
            if(rank[lane] == place){
                printf("%d位  コース%d  %.1f秒\n", place, lane + 1, seconds[lane]);
            }
        }
    }
    // 2位の行がない理由を、元の順位の並びと照らし合わせてみよう。
    return 0;
}

// 【問5≒　2台の車の追いつく時刻　⋯P.106】
#include <stdio.h>

int main(void){
    int fast, slow;
    float lead, time = 0.0, step = 1.0, previous;
    float chase, front;
    int stage = 1, hours, minutes;

    // 速い車・遅い車の時速（整数km/h）、先行距離（km）の順に1行ずつ入力する。
    // 例は55、25、17。時速は1～100で速い車の方が大きく、先行距離は0より大きく20以下とする。
    scanf("%d", &fast);
    scanf("%d", &slow);
    scanf("%f", &lead);
    do{
        do{
            previous = time;
            time = time + step;
            chase = fast * time;
            front = lead + slow * time;
        }while(chase < front);

        // 追い越したら、一つ前の時刻に戻す。次はその区間を10倍細かく調べる。
        if(chase > front && stage < 3){
            time = previous;
            step = step / 10;
        }
        stage = stage + 1;
    }while(chase > front && stage <= 3);

    // 位置が一致すればそこで終了。そうでなければ最小の刻みは0.01時間。
    // 時間表示は小数2桁に丸めるが、分は経過した整数分だけを数える。
    hours = (int)time;
    minutes = (int)((time - hours) * 60);
    printf("探索時刻 = %.2f時間（%d時間%d分）\n", time, hours, minutes);
    printf("追いつく側の走行距離 = %.2fkm\n", chase);
    return 0;
}

// 【問5≒　2台の車の追いつく時刻　⋯P.106】
#include <stdio.h>

int main(void){
    int fast, slow;
    int ticks = 0, step = 100, previous;
    double lead, gained, time, chase;
    int stage = 1, hours, minutes;

    // 速い車・遅い車の時速（整数km/h）、先行距離（km）の順に1行ずつ入力する。
    // 例は55、25、17。時速は1～100で速い車の方が大きく、先行距離は0より大きく20以下とする。
    scanf("%d", &fast);
    scanf("%d", &slow);
    scanf("%lf", &lead);
    // 0.01時間を1目盛として、時刻を整数で進める。
    do{
        do{
            previous = ticks;
            ticks = ticks + step;
            // 遅い車を基準に、速い車が詰めた距離と最初の車間を比べる。
            gained = (fast - slow) * ticks / 100.0;
        }while(gained < lead);

        // 追い越したら、一つ前の時刻に戻す。次はその区間を10倍細かく調べる。
        if(gained > lead && stage < 3){
            ticks = previous;
            step = step / 10;
        }
        stage = stage + 1;
    }while(gained > lead && stage <= 3);

    // 位置が一致すればそこで終了。そうでなければ最小の刻みは0.01時間。
    // 時間表示は小数2桁に丸めるが、分は経過した整数分だけを数える。
    time = ticks / 100.0;
    chase = fast * ticks / 100.0;
    hours = ticks / 100;
    minutes = (ticks % 100) * 60 / 100;
    printf("探索時刻 = %.2f時間（%d時間%d分）\n", time, hours, minutes);
    printf("追いつく側の走行距離 = %.2fkm\n", chase);
    return 0;
}

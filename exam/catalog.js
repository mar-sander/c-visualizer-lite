// exam/build-catalog.cjs で生成。編集元は exam/EX-*.c。
const examLessons = [
  {
    "id": "exam-01",
    "group": "例題",
    "label": "7.1≒　入力値の2乗　⋯P.087",
    "code": "// 【7.1≒　入力値の2乗　⋯P.087】\n#include <stdio.h>\n\nint main(void){\n    float reading;\n    float square;\n\n    // 例は2.5。負の値に変えたら、結果の符号はどうなるだろう。\n    printf(\"測定値を1つ入力してください。\\n\");\n    scanf(\"%f\", &reading);\n\n    // 元の測定値を残し、同じ値を掛けた結果だけを別の変数に入れる。\n    square = reading * reading;\n    printf(\"2乗 = %f\\n\", square);\n    return 0;\n}\n"
  },
  {
    "id": "exam-02",
    "group": "例題",
    "label": "7.2≒　2つの値の比較　⋯P.089",
    "code": "// 【7.2≒　2つの値の比較　⋯P.089】\n#include <stdio.h>\n\nint main(void){\n    float left;\n    float right;\n\n    // A、Bの順に1行ずつ入力する。例は12.5と18.3。\n    printf(\"Aの測定値を入力してください。\\n\");\n    scanf(\"%f\", &left);\n    printf(\"Bの測定値を入力してください。\\n\");\n    scanf(\"%f\", &right);\n\n    // 同じ値のときにも注目する。Aを選ぶのは、Aが厳密に大きいときだけ。\n    if(left > right){\n        printf(\"採用 A = %.1f\\n\", left);\n    }else{\n        printf(\"採用 B = %.1f\\n\", right);\n    }\n    return 0;\n}\n"
  },
  {
    "id": "exam-03",
    "group": "例題",
    "label": "7.3≒　連続する整数の総和　⋯P.090",
    "code": "// 【7.3≒　連続する整数の総和　⋯P.090】\n#include <stdio.h>\n\nint main(void){\n    int day;\n    int last = 8;\n    int total = 0;\n\n    // 毎日、その日の日数と同じ枚数のカードを加える。最初は空の箱から始める。\n    // 例は8日間。lastを4に変えたときの合計を予想してみよう。\n    for(day = 1; day <= last; day++){\n        total = total + day;\n    }\n    printf(\"カードの合計 = %d枚\\n\", total);\n    return 0;\n}\n"
  },
  {
    "id": "exam-04",
    "group": "例題",
    "label": "7.4≒　関数を用いた奇数・偶数の総和　⋯P.100",
    "code": "// 【7.4≒　関数を用いた奇数・偶数の総和　⋯P.100】\n#include <stdio.h>\n\nint ticketSum(int first, int last);\n\nint main(void){\n    int end = 12;\n    int odd;\n    int even;\n\n    // 1番と2番から交互の整理券をたどる。終点は共通で、出発点だけが違う。\n    odd = ticketSum(1, end);\n    even = ticketSum(2, end);\n    printf(\"奇数番号の和 = %d\\n\", odd);\n    printf(\"偶数番号の和 = %d\\n\", even);\n    return 0;\n}\n\nint ticketSum(int first, int last){\n    int ticket;\n    int subtotal = 0;\n\n    // 呼び出すたびに小計は0から始まる。終点を11にするとどちらの和が変わるだろう。\n    for(ticket = first; ticket <= last; ticket += 2){\n        subtotal = subtotal + ticket;\n    }\n    return subtotal;\n}\n"
  },
  {
    "id": "exam-05",
    "group": "練習問題",
    "label": "24-1≒　3つの整数の合計と平均　⋯P.087",
    "code": "// 【24-1≒　3つの整数の合計と平均　⋯P.087】\n#include <stdio.h>\n\nint main(void){\n    int morning, noon, evening;\n    int total;\n    float average;\n\n    // 3回の観測で数えた鳥の数を、朝・昼・夕の順に1行1値で入力する。\n    // 例は12、17、20。各回0～100羽として、余りが出る平均を試そう。\n    scanf(\"%d%d%d\", &morning, &noon, &evening);\n    total = morning + noon + evening;\n\n    // 割る前に合計を実数にする。割った後の変換では小数部分を取り戻せない。\n    average = (float)total / 3;\n    printf(\"合計 = %d羽\\n\", total);\n    printf(\"1回の平均 = %.2f羽\\n\", average);\n    return 0;\n}\n"
  },
  {
    "id": "exam-06",
    "group": "練習問題",
    "label": "24-2≒　等差数列の和　⋯P.088",
    "code": "// 【24-2≒　等差数列の和　⋯P.088】\n#include <stdio.h>\n\nint main(void){\n    int levels;\n    int blocks;\n\n    // 上から1個、2個と増える段飾り。段数は1～100の整数を1つ入力する。\n    // 逆向きの同じ段飾りと組にすると、どの段も「段数＋1」個になる。\n    scanf(\"%d\", &levels);\n    blocks = levels * (levels + 1) / 2;\n\n    // 2組分から1組分に戻した個数。まず1段、次に12段で確かめよう。\n    printf(\"必要なブロック = %d個\\n\", blocks);\n    return 0;\n}\n"
  },
  {
    "id": "exam-07",
    "group": "練習問題",
    "label": "25-1≒　二重forによる三角形　⋯P.091",
    "code": "// 【25-1≒　二重forによる三角形　⋯P.091】\n#include <stdio.h>\n\nint main(void){\n    int rows = 5;\n    int row, mark;\n\n    // 行が1つ進むたびに星を1個増やす。rowsを3にすると何行目まで残るだろう。\n    for(row = 1; row <= rows; row++){\n        // 毎行1個目から始め、今の行番号と同じ個数まで横に並べる。\n        for(mark = 1; mark <= row; mark++){\n            printf(\"*\");\n        }\n        // 横一列を描き終わったところでだけ次の行へ移る。\n        printf(\"\\n\");\n    }\n    return 0;\n}\n"
  },
  {
    "id": "exam-08",
    "group": "練習問題",
    "label": "25-2≒　三角関数の値の一覧　⋯P.092",
    "code": "// 【25-2≒　三角関数の値の一覧　⋯P.092】\n#include <stdio.h>\n#include <math.h>\n\nint main(void){\n    int degrees;\n    double radians, height, reach, slope;\n    double pi = 3.141592653589793;\n\n    // 長さ1の棒を水平から起こす。30度と60度で、高さと横幅はどう入れ替わるだろう。\n    printf(\"角度    sin    cos    tan\\n\");\n    for(degrees = 0; degrees <= 90; degrees += 30){\n        // 半回転は180度でπラジアン。三角関数にはラジアンに直した角度を渡す。\n        radians = degrees * pi / 180.0;\n        height = sin(radians);\n        reach = cos(radians);\n        printf(\"%2d   %5.3f  %5.3f  \", degrees, height, reach);\n\n        // 傾きは高さを横幅で割った値。棒が垂直になる角度では計算せず、記号を表示する。\n        if(degrees < 90){\n            slope = tan(radians);\n            printf(\"%5.3f\\n\", slope);\n        }else{\n            printf(\"  ---\\n\");\n        }\n    }\n    return 0;\n}\n"
  },
  {
    "id": "exam-09",
    "group": "練習問題",
    "label": "25-3≒　二重forによる長方形　⋯P.092",
    "code": "// 【25-3≒　二重forによる長方形　⋯P.092】\n#include <stdio.h>\n\nint main(void){\n    int width = 5;\n    int height = 3;\n    int row, column;\n\n    // 星を席に見立てて座席表を描く。幅だけを1にすると、行数はどうなるだろう。\n    for(row = 1; row <= height; row++){\n        // どの行も1列目から同じ幅まで描くので、各行の席数がそろう。\n        for(column = 1; column <= width; column++){\n            printf(\"*\");\n        }\n        // 最後の席を描いてから、次の列ではなく次の行の先頭に移る。\n        printf(\"\\n\");\n    }\n    return 0;\n}\n"
  },
  {
    "id": "exam-10",
    "group": "練習問題",
    "label": "25-4≒　かけ算の表　⋯P.093",
    "code": "// 【25-4≒　かけ算の表　⋯P.093】\n#include <stdio.h>\n\nint main(void){\n    int row, column, product;\n    int limit = 6;\n\n    // 行で段を選び、列を進めて同じ段の式を横に並べる。\n    // 入力は不要。limitを3に変えると、最後の式はいくつになるだろう。\n    for(row = 1; row <= limit; row++){\n        for(column = 1; column <= limit; column++){\n            product = row * column;\n            // 積の欄を2文字分にそろえると、1桁と2桁の答えを縦に見比べられる。\n            printf(\"%d×%d=%2d\", row, column, product);\n            if(column < limit){\n                printf(\"  \");\n            }\n        }\n        printf(\"\\n\");\n    }\n    return 0;\n}\n"
  },
  {
    "id": "exam-11",
    "group": "練習問題",
    "label": "26-1≒　タクシー料金の計算　⋯P.094",
    "code": "// 【26-1≒　タクシー料金の計算　⋯P.094】\n#include <stdio.h>\n\nint main(void){\n    float distance, remaining;\n    int fare = 500;\n\n    // 架空の料金表で短い乗車を試す。距離はkm単位で1行に1値。\n    // 例として0、2.75の順に入力し、どちらが計算に使われるか観察する。\n    do{\n        scanf(\"%f\", &distance);\n    }while(distance <= 0);\n\n    // 最初の1.5kmは基本料金に含まれる。そこまでなら追加区間はない。\n    remaining = distance - 1.5;\n    while(remaining > 0){\n        // 半区間だけ残っていても次の区間に入っているため、1区間分を加える。\n        fare = fare + 100;\n        remaining = remaining - 0.5;\n    }\n    printf(\"乗車料金 = %d円\\n\", fare);\n    return 0;\n}\n"
  },
  {
    "id": "exam-12",
    "group": "練習問題",
    "label": "26-2≒　素数の判定　⋯P.095",
    "code": "// 【26-2≒　素数の判定　⋯P.095】\n#include <stdio.h>\n\nint main(void){\n    int number;\n    int divisor = 2;\n\n    // 2～100の整数を1つ入力する。17と18では、探索はどこで止まるだろう。\n    scanf(\"%d\", &number);\n    // 余りがある間は次の候補へ。割り切れたときは、その候補を残して止まる。\n    while(number % divisor != 0){\n        divisor = divisor + 1;\n    }\n\n    // 2から順に調べたので、最初の約数が自分自身なら途中に約数はなかった。\n    if(divisor == number){\n        printf(\"%dは素数です。\\n\", number);\n    }else{\n        printf(\"%dは素数ではありません。最初の約数は%dです。\\n\", number, divisor);\n    }\n    return 0;\n}\n"
  },
  {
    "id": "exam-13",
    "group": "練習問題",
    "label": "27-1≒　配列内のデータ検索　⋯P.097",
    "code": "// 【27-1≒　配列内のデータ検索　⋯P.097】\n#include <stdio.h>\n\nint main(void){\n    int products[10] = {14, 18, 22, 29, 34, 41, 48, 53, 65, 72};\n    int wanted;\n    int slot = 0;\n\n    // 棚で探したい製品番号を整数で入力する。41と99では止まり方がどう違うだろう。\n    scanf(\"%d\", &wanted);\n    while(slot < 10){\n        if(products[slot] == wanted){\n            // 見つけた棚の添字を保つため、次の棚へ進む前に探索を終える。\n            break;\n        }\n        slot = slot + 1;\n    }\n\n    // 10は最後の棚を通り過ぎた印。棚の表示番号だけを1始まりにする。\n    if(slot < 10){\n        printf(\"棚の位置 = %d番目\\n\", slot + 1);\n    }else{\n        printf(\"該当する製品はありません。\\n\");\n    }\n    return 0;\n}\n"
  },
  {
    "id": "exam-14",
    "group": "練習問題",
    "label": "27-2≒　和暦から西暦への変換　⋯P.098",
    "code": "// 【27-2≒　和暦から西暦への変換　⋯P.098】\n#include <stdio.h>\n\nint main(void){\n    int firstYear[3] = {1926, 1989, 2019};\n    int era, year, index, elapsed, western;\n\n    // 昭和＝1、平成＝2、令和＝3。番号と年（元年は1）を1行ずつ入力する。\n    // 例は3と5。番号は1～3、年はその元号で実際に使われた正の年とする。\n    scanf(\"%d\", &era);\n    scanf(\"%d\", &year);\n\n    // 番号1は表の先頭（添字0）に対応する。\n    index = era - 1;\n    // 元年から何年たったかを足す。元年なら経過は0年になる。\n    elapsed = year - 1;\n    western = firstYear[index] + elapsed;\n    printf(\"西暦%d年\\n\", western);\n    return 0;\n}\n"
  },
  {
    "id": "exam-15",
    "group": "練習問題",
    "label": "28-1≒　関数を用いた正方形の面積　⋯P.101",
    "code": "// 【28-1≒　関数を用いた正方形の面積　⋯P.101】\n#include <stdio.h>\n\ndouble tileArea(double side);\n\nint main(void){\n    // 正方形のタイルの辺長（cm）。3.5を半分にしたら、面積は何倍だろう。\n    double edge = 3.5;\n    double area;\n\n    // 辺長を渡し、計算から戻ってきた面積を受け取って表示する。\n    area = tileArea(edge);\n    printf(\"タイルの面積 = %.4f平方cm\\n\", area);\n    return 0;\n}\n\ndouble tileArea(double side){\n    // 仮引数sideに渡された長さを縦にも横にも使う。\n    return side * side;\n}\n"
  },
  {
    "id": "exam-16",
    "group": "章末問題",
    "label": "問1≒　順位順の記録表示　⋯P.101",
    "code": "// 【問1≒　順位順の記録表示　⋯P.101】\n#include <stdio.h>\n\nint main(void){\n    float seconds[6] = {8.4, 7.5, 7.8, 7.5, 8.1, 8.7};\n    int rank[6] = {5, 1, 3, 1, 4, 6};\n    int place, lane;\n\n    // 入力は不要。記録と順位はどちらもコース順で、同じ添字が同じ走者を指す。\n    for(place = 1; place <= 6; place++){\n        // 順位を一つ選んで全コースを見る。最初の一人で止めると同着を見落とす。\n        for(lane = 0; lane < 6; lane++){\n            if(rank[lane] == place){\n                printf(\"%d位  コース%d  %.1f秒\\n\", place, lane + 1, seconds[lane]);\n            }\n        }\n    }\n    // 2位の行がない理由を、元の順位の並びと照らし合わせてみよう。\n    return 0;\n}\n"
  },
  {
    "id": "exam-17",
    "group": "章末問題",
    "label": "問2≒　組み合わせの数　⋯P.102",
    "code": "// 【問2≒　組み合わせの数　⋯P.102】\n#include <stdio.h>\n\nint main(void){\n    int members, seats, factor, choices;\n    int numerator = 1;\n    int denominator = 1;\n\n    // 参加者の人数と、そこから選ぶ人数を1行ずつ入力する。例は7人から3人。\n    // 0人を選んでもよい。階乗が32ビット整数に収まるよう、0≦選ぶ人数≦参加者数≦12とする。\n    scanf(\"%d\", &members);\n    scanf(\"%d\", &seats);\n    for(factor = 1; factor <= members; factor++){\n        numerator = numerator * factor;\n    }\n\n    // 選ぶ側と残る側、それぞれの並び順の重複を分母にまとめる。\n    // どちらかが0人のとき、そのループは0回で積を変えない。\n    for(factor = seats; factor > 0; factor--){\n        denominator = denominator * factor;\n    }\n    for(factor = members - seats; factor > 0; factor--){\n        denominator = denominator * factor;\n    }\n    choices = numerator / denominator;\n    printf(\"選び方 = %d通り\\n\", choices);\n    return 0;\n}\n"
  },
  {
    "id": "exam-18",
    "group": "章末問題",
    "label": "問3≒　配列の昇順並べ替え　⋯P.104",
    "code": "// 【問3≒　配列の昇順並べ替え　⋯P.104】\n#include <stdio.h>\n\nint main(void){\n    int labels[5] = {8, 3, 6, 2, 5};\n    int add, pos, saved;\n\n    // 番号札を左から1枚ずつ整列済みの列に加える。入力は不要。\n    for(add = 1; add < 5; add++){\n        // 新しい札を左隣と比べながら戻す。同じ番号なら順序を保って止まる。\n        for(pos = add; pos > 0; pos--){\n            if(labels[pos - 1] <= labels[pos]){\n                break;\n            }\n            // 左隣の番号を退避してから、2枚の位置を交換する。\n            saved = labels[pos - 1];\n            labels[pos - 1] = labels[pos];\n            labels[pos] = saved;\n        }\n    }\n\n    // 初期値を昇順に変えると、比較と交換の回数はどう変わるだろう。\n    for(pos = 0; pos < 5; pos++){\n        printf(\"%d番\\n\", labels[pos]);\n    }\n    return 0;\n}\n"
  },
  {
    "id": "exam-19",
    "group": "章末問題",
    "label": "問4≒　水道料金の段階別計算　⋯P.104",
    "code": "// 【問4≒　水道料金の段階別計算　⋯P.104】\n#include <stdio.h>\n\nint main(void){\n    int basic[3] = {900, 1500, 2400};\n    int span[4] = {10, 10, 20, 20};\n    float rate[5] = {60, 95.5, 130, 165, 200};\n    int size, remaining, tier = 0;\n    int yen;\n    float charge;\n\n    // 架空の料金表。サイズは1～3、使用量は0～100の整数を1行ずつ入力する。\n    // サイズ2、使用量13なら、最初の10と残りの3は別々の単価になる。\n    scanf(\"%d\", &size);\n    scanf(\"%d\", &remaining);\n    charge = basic[size - 1];\n\n    // 幅がある区間は4つ。添字を先に調べ、最後の単価に達したら幅を読まない。\n    while(tier < 4 && remaining > span[tier]){\n        charge = charge + span[tier] * rate[tier];\n        remaining = remaining - span[tier];\n        tier = tier + 1;\n    }\n\n    // 境界ちょうどなら今の単価が最後の1単位まで適用される。\n    charge = charge + remaining * rate[tier];\n    yen = (int)charge;\n    printf(\"水道料金 = %d円\\n\", yen);\n    return 0;\n}\n"
  },
  {
    "id": "exam-20",
    "group": "章末問題",
    "label": "問5≒　2台の車の追いつく時刻　⋯P.106",
    "code": "// 【問5≒　2台の車の追いつく時刻　⋯P.106】\n#include <stdio.h>\n\nint main(void){\n    int fast, slow;\n    int ticks = 0, step = 100, previous;\n    double lead, gained, time, chase;\n    int stage = 1, hours, minutes;\n\n    // 速い車・遅い車の時速（整数km/h）、先行距離（km）の順に1行ずつ入力する。\n    // 例は55、25、17。時速は1～100で速い車の方が大きく、先行距離は0より大きく20以下とする。\n    scanf(\"%d\", &fast);\n    scanf(\"%d\", &slow);\n    scanf(\"%lf\", &lead);\n    // 0.01時間を1目盛として、時刻を整数で進める。\n    do{\n        do{\n            previous = ticks;\n            ticks = ticks + step;\n            // 遅い車を基準に、速い車が詰めた距離と最初の車間を比べる。\n            gained = (fast - slow) * ticks / 100.0;\n        }while(gained < lead);\n\n        // 追い越したら、一つ前の時刻に戻す。次はその区間を10倍細かく調べる。\n        if(gained > lead && stage < 3){\n            ticks = previous;\n            step = step / 10;\n        }\n        stage = stage + 1;\n    }while(gained > lead && stage <= 3);\n\n    // 位置が一致すればそこで終了。そうでなければ最小の刻みは0.01時間。\n    // 時間表示は小数2桁に丸めるが、分は経過した整数分だけを数える。\n    time = ticks / 100.0;\n    chase = fast * ticks / 100.0;\n    hours = ticks / 100;\n    minutes = (ticks % 100) * 60 / 100;\n    printf(\"探索時刻 = %.2f時間（%d時間%d分）\\n\", time, hours, minutes);\n    printf(\"追いつく側の走行距離 = %.2fkm\\n\", chase);\n    return 0;\n}\n"
  },
  {
    "id": "exam-21",
    "group": "章末問題",
    "label": "問6≒　硬貨の最少枚数　⋯P.107",
    "code": "// 【問6≒　硬貨の最少枚数　⋯P.107】\n#include <stdio.h>\n\nint main(void){\n    int amount, tens, fives, ones, left;\n\n    // 0～49円の整数を1つ入力する。37円から1円増やすと、どの枚数が変わるだろう。\n    scanf(\"%d\", &amount);\n\n    // 商は使える10円玉の枚数。払い終えた分を除き、余りだけを5円玉に渡す。\n    tens = amount / 10;\n    left = amount % 10;\n    fives = left / 5;\n    // 5円未満の残額は、そのまま1円玉の枚数になる。\n    ones = left % 5;\n\n    printf(\"10円玉 %d枚、5円玉 %d枚、1円玉 %d枚\\n\", tens, fives, ones);\n    return 0;\n}\n"
  },
  {
    "id": "exam-22",
    "group": "章末問題",
    "label": "問7≒　配列内の得点の合計と平均　⋯P.107",
    "code": "// 【問7≒　配列内の得点の合計と平均　⋯P.107】\n#include <stdio.h>\n\nint main(void){\n    int score[5] = {12, 17, 23, 30, 33};\n    int index, total = 0;\n    float average;\n\n    // 5回の得点はすでに配列にある。入力せず、添字0から順に合計を更新する。\n    for(index = 0; index < 5; index++){\n        total = total + score[index];\n    }\n\n    // 最後の33点を34点に変えてみよう。合計を割る前にfloatにすると端数も残る。\n    average = (float)total / 5;\n    printf(\"5回の合計 = %d点\\n\", total);\n    printf(\"平均 = %.1f点\\n\", average);\n    return 0;\n}\n"
  },
  {
    "id": "exam-23",
    "group": "章末問題",
    "label": "問8≒　欠席者を除いた得点集計　⋯P.108",
    "code": "// 【問8≒　欠席者を除いた得点集計　⋯P.108】\n#include <stdio.h>\n\nint main(void){\n    int score[10] = {82, 0, -1, 96, 75, -2, 68, 91, 54, 74};\n    int seat, total = 0, present = 0;\n    float average;\n\n    // 入力は不要。0～100は得点、負の値は欠席の記録。0点を欠席に変えると平均はどう動くだろう。\n    for(seat = 0; seat < 10; seat++){\n        if(score[seat] >= 0){\n            total = total + score[seat];\n            present = present + 1;\n        }\n    }\n    printf(\"合計 = %d点、出席 = %d人\\n\", total, present);\n    // 全員欠席なら平均を定められない。出席者がいるときだけ、その人数で割る。\n    if(present > 0){\n        average = (float)total / present;\n        printf(\"平均 = %.2f点\\n\", average);\n    }else{\n        printf(\"全員欠席のため平均はありません。\\n\");\n    }\n    return 0;\n}\n"
  },
  {
    "id": "exam-24",
    "group": "章末問題",
    "label": "問9≒　配列データの横棒グラフ　⋯P.108",
    "code": "// 【問9≒　配列データの横棒グラフ　⋯P.108】\n#include <stdio.h>\n\nint main(void){\n    int bikes[9] = {2, 5, 0, 3, 1, 4, 2, 6, 3};\n    int rack, mark;\n\n    // 9か所の駐輪台を上から順に表示する。入力は不要。1台の自転車を#ひとつで表す。\n    for(rack = 0; rack < 9; rack++){\n        for(mark = 0; mark < bikes[rack]; mark++){\n            printf(\"#\");\n        }\n        // 空の駐輪台にも1行を割り当てる。3番目の0を2に変えると、どの行が変わるだろう。\n        printf(\"\\n\");\n    }\n    return 0;\n}\n"
  },
  {
    "id": "exam-25",
    "group": "章末問題",
    "label": "問10≒　入力したデータの合計と平均　⋯P.109",
    "code": "// 【問10≒　入力したデータの合計と平均　⋯P.109】\n#include <stdio.h>\n\nint main(void){\n    int visitors[5];\n    int day, total = 0;\n    float average;\n\n    // 5日分の来場者数を1日ずつ、各日0～1000人の整数で入力する。例は3、8、10、11、12。\n    for(day = 0; day < 5; day++){\n        scanf(\"%d\", &visitors[day]);\n        // 今受け取った日の記録を足す。次の入力を待つ間に、ここまでの合計を確かめよう。\n        total = total + visitors[day];\n    }\n\n    // 合計は最大5000人。5で割り切れない場合にも実数の平均を残す。\n    average = (float)total / 5;\n    printf(\"5日間の合計 = %d人\\n\", total);\n    printf(\"1日あたり = %.1f人\\n\", average);\n    return 0;\n}\n"
  },
  {
    "id": "exam-26",
    "group": "章末問題",
    "label": "問11≒　二次方程式の実数解　⋯P.109",
    "code": "// 【問11≒　二次方程式の実数解　⋯P.109】\n#include <stdio.h>\n#include <math.h>\n\nint main(void){\n    float a, b, c, disc, root, plus, minus;\n\n    // ax²+bx+c=0の係数を1行ずつ入力する。まず1、-5、6で2解を予想しよう。\n    // この実験では各係数は-10～10の整数か0.5刻みの数とし、aには0以外を使う。\n    scanf(\"%f\", &a);\n    scanf(\"%f\", &b);\n    scanf(\"%f\", &c);\n    disc = b * b - 4 * a * c;\n    if(disc > 0){\n        // 正の判別式では、同じ平方根を足す場合と引く場合で2つの解が得られる。\n        root = sqrt(disc);\n        plus = (-b + root) / (2 * a);\n        minus = (-b - root) / (2 * a);\n        printf(\"2つの解 = %.3f, %.3f\\n\", plus, minus);\n    }else if(disc == 0){\n        plus = -b / (2 * a);\n        printf(\"重解 = %.3f\\n\", plus);\n    }else{\n        printf(\"実数解はありません。\\n\");\n    }\n    return 0;\n}\n"
  },
  {
    "id": "exam-27",
    "group": "章末問題",
    "label": "問12≒　格子点による円周率の近似　⋯P.110",
    "code": "// 【問12≒　格子点による円周率の近似　⋯P.110】\n#include <stdio.h>\n\nint main(void){\n    double gap = 0.125;\n    double x, y, estimate;\n    int points = 0, inside = 0;\n\n    // 一辺1の正方形を小さなマスに分け、各マスの右上の点を調べる。入力は不要。\n    // gapを0.25に変えると、点の総数と円の内側に入る割合はどう変わるだろう。\n    // gapを0.0625に変えて近似値を比べよう。Liteでは細かくしすぎると反復の安全上限で停止する。\n    for(x = gap; x <= 1.0; x = x + gap){\n        for(y = gap; y <= 1.0; y = y + gap){\n            points = points + 1;\n            if(x * x + y * y <= 1.0){\n                inside = inside + 1;\n            }\n        }\n    }\n    // 半径1の四分円が占める面積の割合を点の割合で近似し、4倍する。\n    estimate = 4.0 * inside / points;\n    printf(\"全点 %d個、円内 %d個\\n\", points, inside);\n    printf(\"円周率の近似値 = %.4f\\n\", estimate);\n    return 0;\n}\n"
  },
  {
    "id": "exam-28",
    "group": "章末問題",
    "label": "問13≒　合成速度と方向の計算　⋯P.111",
    "code": "// 【問13≒　合成速度と方向の計算　⋯P.111】\n#include <stdio.h>\n#include <math.h>\n\nint main(void){\n    double horizontal, vertical, speed, radians, degrees;\n    double pi = 3.14159265;\n\n    // 水平・鉛直の速度（m/s）を1行ずつ入力する。水平は0.5～100、鉛直は-100～100とする。\n    // 例は3と4。鉛直だけを-4にしたら、速さと角度のどちらが変わるだろう。\n    scanf(\"%lf\", &horizontal);\n    scanf(\"%lf\", &vertical);\n    speed = sqrt(horizontal * horizontal + vertical * vertical);\n    // 水平が正なので鉛直との比が取れる。水平から上向きの角度を正とする。\n    radians = atan(vertical / horizontal);\n    degrees = radians * 180.0 / pi;\n    printf(\"合成速度 = %.3f m/s\\n\", speed);\n    printf(\"方向 = %.3f rad（%.3f度）\\n\", radians, degrees);\n    return 0;\n}\n"
  },
  {
    "id": "exam-29",
    "group": "章末問題",
    "label": "問14≒　入力値の5段階分類　⋯P.112",
    "code": "// 【問14≒　入力値の5段階分類　⋯P.112】\n#include <stdio.h>\n\nint main(void){\n    int bins[5] = {0, 0, 0, 0, 0};\n    int count, item, charge, group;\n\n    // 点検する電池の個数（1～10）を入力し、残量を1個ずつ整数の百分率で入力する。\n    scanf(\"%d\", &count);\n    for(item = 0; item < count; item++){\n        // 0未満または100超なら同じ電池の値を再入力する。試しに-1、101、0を続けてみよう。\n        do{\n            scanf(\"%d\", &charge);\n        }while(charge < 0 || charge > 100);\n\n        // 高い区分から順に決める。20と21を続けて入れると、どの箱が増えるだろう。\n        if(charge > 80){\n            group = 4;\n        }else if(charge > 60){\n            group = 3;\n        }else if(charge > 40){\n            group = 2;\n        }else if(charge > 20){\n            group = 1;\n        }else{\n            group = 0;\n        }\n        bins[group] = bins[group] + 1;\n    }\n    printf(\"0～20: %d個\\n21～40: %d個\\n41～60: %d個\\n61～80: %d個\\n81～100: %d個\\n\", bins[0], bins[1], bins[2], bins[3], bins[4]);\n    return 0;\n}\n"
  },
  {
    "id": "exam-30",
    "group": "章末問題",
    "label": "問15≒　最大公約数を用いた約分　⋯P.113",
    "code": "// 【問15≒　最大公約数を用いた約分　⋯P.113】\n#include <stdio.h>\n\nint commonFactor(int left, int right);\n\nint main(void){\n    int top, bottom, factor;\n\n    // 分子、分母の順に1～60の整数を1行ずつ入力する。42と56なら何で割れるだろう。\n    scanf(\"%d\", &top);\n    scanf(\"%d\", &bottom);\n    factor = commonFactor(top, bottom);\n    // 関数で引き算したのは仮引数。元の分子・分母を同じ戻り値で割って表示する。\n    printf(\"約分後（分子/分母） = %d/%d\\n\", top / factor, bottom / factor);\n    return 0;\n}\n\nint commonFactor(int left, int right){\n    // 大きい方を差に置き換えても共通の約数は変わらない。一致するまで差を取る。\n    while(left != right){\n        if(left > right){\n            left = left - right;\n        }else{\n            right = right - left;\n        }\n    }\n    printf(\"最大公約数 = %d\\n\", left);\n    return left;\n}\n"
  },
  {
    "id": "exam-31",
    "group": "章末問題",
    "label": "問16≒　ユークリッドの互除法　⋯P.114",
    "code": "// 【問16≒　ユークリッドの互除法　⋯P.114】\n#include <stdio.h>\n\nint main(void){\n    int dividend, divisor, saved, remainder;\n\n    // 2～1000の整数を2個、1行ずつ入力する。84、126を逆順にしても答えは同じだろうか。\n    scanf(\"%d\", &dividend);\n    scanf(\"%d\", &divisor);\n    if(dividend < 2 || dividend > 1000 || divisor < 2 || divisor > 1000){\n        printf(\"2～1000の整数を2個指定してください。\\n\");\n        return 0;\n    }\n    // 大きい値を割られる側に置き、最初の余りを求めてから反復に入る。\n    if(dividend < divisor){\n        saved = dividend;\n        dividend = divisor;\n        divisor = saved;\n    }\n    remainder = dividend % divisor;\n    while(remainder != 0){\n        // 除数を次の被除数に、余りを次の除数に渡す。順序を入れ替えると元の除数を失う。\n        dividend = divisor;\n        divisor = remainder;\n        remainder = dividend % divisor;\n    }\n    printf(\"最後の除数 = %d\\n\", divisor);\n    return 0;\n}\n"
  }
];

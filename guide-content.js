// ガイドの掲載用原稿。更新履歴は「リリースノート」の項目を更新します。
const liteGuideTopics = [
  {
    title: "はじめに",
    html: `<h4>C Code Visualizer Liteとは</h4>
<p>C言語のプログラムがどのように処理されるのかを、視覚的に理解するための学習支援ツールです。</p>
<p>プログラムの実行結果だけでなく、変数の値が変化する様子や、条件分岐・繰り返し処理の流れを確認することができます。</p>
<h4>学習に活用する</h4>
<p>プログラムを実行する前に、まずは結果を予想してみましょう。</p>
<p>予想と実行結果が異なったときは、どのような処理が行われたのかを一つずつ確認してみてください。</p>
<p>結果を知るだけでなく、その結果になる理由を理解することが大切です。</p>
<h4>ご利用にあたって</h4>
<p>C Code Visualizer Liteは、C言語の学習を支援するための可視化ツールです。</p>
<p>すべてのC言語の構文に対応しているわけではありません。正しいC言語のプログラムであっても、実行できない場合があります。</p>
<p>詳しくは「対応構文」「未対応構文・制限事項」をご確認ください。</p>`
  },
  {
    title: "基本的な使い方",
    html: `<h4>プログラムを実行する</h4>
<p><strong>STEP 1｜コードを入力する</strong></p>
<p>CODEにプログラムを入力します。SAMPLEに選択肢が表示されている場合は、学習用のコードを読み込むこともできます。</p>
<p><strong>STEP 2｜実行する</strong></p>
<p>RUNでプログラムを実行します。正常に完走すると、出力がRESULTに、実行後の変数の値がVARIABLESに表示されます。</p>
<p><strong>STEP 3｜処理の流れを確認する</strong></p>
<p>「流れを見る →」を押すと、プログラムがどのように処理されたのかを確認できます。</p>
<p>STEPでは一つずつ処理を追うことができ、対応する繰り返し処理はTRACE TABLEで確認できます。</p>
<p><strong>STEP 4｜コードを変更して試す</strong></p>
<p>変数の値や計算式、条件式などを変更し、結果を予想してから再びRUNを押してみましょう。</p>
<p>コードを編集すると、それまでの実行結果は閉じられます。</p>
<h4>実行してみよう</h4>
<pre tabindex="0" aria-label="コード例"><code>#include &lt;stdio.h&gt;

int main(void){
    int a = 7, b = 3;
    printf("%d %d\\n", a / b, a % b);
    return 0;
}</code></pre>
<p>実行結果は <code>2 1</code> です。</p>
<p>整数の割り算の商と余りが、それぞれ表示されます。</p>
<h4>scanfで値を入力する</h4>
<p>scanfを含むプログラムを実行すると、入力が必要になった時点で処理が一時停止します。</p>
<ol>
  <li>INPUT / scanfを開きます。</li>
  <li>入力する値を記述します。</li>
  <li>INPUTを押します。</li>
  <li>次の入力が必要な場合は、入力済みの行を残し、新しい行に次の値を記述します。</li>
</ol>
<pre tabindex="0" aria-label="コード例"><code>#include &lt;stdio.h&gt;

int main(void){
    int n;
    scanf("%d", &amp;n);
    printf("%d\\n", n * 2);
    return 0;
}</code></pre>
<p>7を入力した場合、プログラムの出力は14になります。</p>
<p>角括弧で囲まれた <code>［7］</code> は、scanfによって入力された値を表します。</p>`
  },
  {
    title: "各機能の使い方",
    html: `<h4>CODE</h4>
<p>C言語のプログラムを入力・編集するエリアです。</p>
<p>構文の色分けや行番号を手がかりに、コードを確認できます。記号は半角で入力し、基本的に1行に1つの文を記述してください。</p>
<h4>RUN</h4>
<p>CODEに記述したプログラムを実行します。</p>
<h4>INPUT</h4>
<p>scanfによって必要となる値を、プログラムへ渡します。RUNの後に入力待ちになったら、確定済みの行を残し、INPUTに次の値を1行ずつ追加して確定します。</p>
<h4>RESULT</h4>
<p>プログラムによって出力された結果を表示します。</p>
<p>scanfによる入力値は、角括弧で囲んで表示されます。入力を促す文字を先に表示した場合、その後に入力値が続きます。</p>
<h4>VARIABLES</h4>
<p>変数や配列に格納されている値を確認できます。</p>
<p>配列の箱に表示される「—」は、未初期化の状態を表します。部分初期化によって0が格納された要素とは区別されます。未初期化の要素は、値を書き込むまで計算に使えません。</p>
<h4>FLOW / STEP</h4>
<p>プログラムの処理を一つずつ確認できます。</p>
<p>前後の移動ボタンやスライダーを操作すると、その時点での変数の値や出力を確認できます。「次へ」で操作を進め、VARIABLESで値が入った配列要素を確認しましょう。</p>
<p>CODEでは、対応する処理の行が強調表示されます。</p>
<p>実行済みの行番号を押すと、その行に対応する最初のSTEPへ移動できます。</p>
<h4>TRACE TABLE</h4>
<p>繰り返し処理における変数の値や条件判定を、表形式で確認できます。</p>
<p>反復ごとの変化を比較することで、繰り返し処理の仕組みを理解しやすくなります。内側のforやwhileの本体が0回でも、最初の判定は行われます。最初の判定がNOになる例を探してみましょう。</p>
<p>for・whileでは、条件が不成立ならその回の本体に入りません。do-whileでは、本体を実行した直後の値で条件を判定します。</p>
<p>サブ関数内の対応するループは、関数の呼び出しごとに確認できます。判定行にSTEPボタンがあるときは、押すとその条件を判定した時点に移動できます。</p>
<h4>安全停止時の部分可視化</h4>
<p>安全上限で停止したときは「部分可視化を見る」を押してください。正常完走時は最終結果が表示され、部分可視化では停止までに確定した出力・変数と取得済みのSTEPを確認できます。</p>
<p>長いRESULTの出力は「取得した出力をすべて見る」、TRACE TABLEの代表行は「取得した行を詳しく見る」で詳細を確認できます。「表示省略」は取得済み情報の表示を短くした状態です。「未収録」と表示された部分は記録がありません。</p>
<h4>Function Assist</h4>
<p>対応するサブ関数を使用したプログラムの処理を確認するための機能です。</p>
<p>確認画面から処理を進めることで、引数・関数内の変数・戻り値などの流れを追うことができます。確認画面で実行を選び、仮引数と呼出元の値を見比べましょう。サブ関数直下のprintfで表示した後、戻り値を受け取ったmainで出力を続けられます。途中でreturnすると、それ以降の文には進みません。</p>
<p>通常の解析とは対応構文が異なる場合があります。</p>
<h4>SAMPLE</h4>
<p>SAMPLEに選択肢が表示されている場合は、学習用のサンプルプログラムをCODEに読み込むことができます。</p>
<p>現在入力しているコードを残したい場合は、あらかじめコピーして保存してください。</p>
<p>読み込んだプログラムは、RUNを押して実行できます。</p>
<h4>EXAMで対応する問題を練習する</h4>
<p>EXAMが使えるときは、同じ選択欄から例題・練習問題・章末問題と従来のSAMPLEを選べます。「≒」は問題集と同じ考え方を試せる類題の印です。「P.」に続く数字は対応する問題の開始ページです。教材名はCODEの先頭行でも確認できます。</p>
<p>教材を選ぶとCODEが切り替わり、EXAM教材では前の入力が消えます。まずコメントを読み、出力や変数の値を予想しましょう。RUNを押し、入力を求められたらINPUTで値を渡します。サブ関数を使う教材ではFunction Assistの確認画面から進み、引数と戻り値を追えます。</p>
<p>STEPを進めてVARIABLESを見たり、TRACE TABLEで反復が終わる条件を確かめたりしましょう。次に、入力や条件を一つ変えて予想と比べます。必要に応じてマスクモードで処理を思い出してから、対応ページに戻り、自分の力で問題を解いてみましょう。</p>
<h4>履歴</h4>
<p>以前実行したプログラムを確認・復元することができます。</p>
<p>上部の「履歴」を開き、目的の記録を選択してください。</p>
<p>「このコードに戻す」を押すと、選択したコードが復元されます。復元後はRUNを押して実行してください。</p>
<p><strong>履歴の管理</strong></p>
<ul>
  <li>通常の履歴は最大50件保存されます。</li>
  <li>ロックした履歴は別枠で保護されます。</li>
  <li>不要な履歴は「1件削除」で削除できます。</li>
  <li>ロックした履歴を削除するときは、先にロックを解除してください。</li>
</ul>
<p><strong>履歴の保存・読み込み</strong></p>
<p>JSON書き出しを利用すると、履歴をファイルとして保存できます。</p>
<p>JSON読み込みを利用すると、保存した履歴を一覧へ追加できます。</p>
<p>JSONにはコード・出力・変数・警告・日時・ロック状態などが含まれます。</p>
<p>読み込みの上限は8MB・5,000件です。</p>
<p>ファイルを他の人と共有する場合は、内容を確認してから共有してください。</p>
<h4>TIPS / 学習サポート</h4>
<p>右上のメニューから、学習を補助する教材を確認できます。</p>
<h4>診断・学習のヒント</h4>
<p>プログラムに問題がある場合などに、診断や学習のヒントが表示されます。</p>
<p>行番号や説明を手がかりに、コードの記述や対応構文を確認してください。</p>
<p>処理が途中で停止した場合は、停止時点までの出力と、正常に完了した実行結果を区別して確認してください。</p>`
  },
  {
    title: "画面・表示の調整",
    html: `<h4>文字サイズを変更する</h4>
<p>CODE上部のA− / A+を使用すると、エディターの文字サイズを変更できます。</p>
<p>12～26pxの範囲で、2pxずつ調整できます。</p>
<p>中央の数値ボタンを押すと、標準サイズに戻ります。</p>
<h4>エディターの配色を変更する</h4>
<p>Lightを押すと、CODEを明るい配色に切り替えることができます。</p>
<p>教室での画面投影や、周囲の明るさに応じてご利用ください。</p>
<h4>横幅を調整する</h4>
<p>CODEと結果表示エリアの境界を、左右にドラッグしてください。</p>
<p>コードを広く表示したい場合や、TRACE TABLEを見やすくしたい場合などに活用できます。</p>
<p>マウスなどで操作できる、画面幅901px以上の表示環境が対象です。</p>
<figure><svg viewBox="0 0 340 114" role="img" aria-label="CODEと結果表示の間の境界を左右にドラッグ" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
<rect x="8" y="34" width="150" height="72" rx="6" fill="#202020" stroke="#686868"/>
<rect x="182" y="34" width="150" height="72" rx="6" fill="#202020" stroke="#686868"/>
<text x="83" y="74" fill="#f2f2f2" stroke="none" font-size="13" font-family="sans-serif" text-anchor="middle">CODE</text>
<text x="257" y="74" fill="#f2f2f2" stroke="none" font-size="13" font-family="sans-serif" text-anchor="middle">結果表示</text>
<path d="M170 35v70 M145 19h50 m-44-6-6 6 6 6 m38-12 6 6-6 6"/>
</svg><figcaption>横幅の調整位置</figcaption></figure>
<h4>縦幅を調整する</h4>
<p>CODEのエディター枠の下端を、上下にドラッグしてください。</p>
<p>長いプログラムを表示したい場合などに活用できます。</p>
<p>調整可能な高さは200pxから画面の高さに応じた上限までです。最大1600pxとなります。縦幅の調整も、マウスなどで操作できる画面幅901px以上の環境が対象です。</p>
<figure><svg viewBox="0 0 340 144" role="img" aria-label="CODEとINPUTの間にあるエディター下端を上下にドラッグ" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
<rect x="8" y="8" width="286" height="76" rx="6" fill="#202020" stroke="#686868"/>
<rect x="8" y="99" width="286" height="36" rx="6" fill="#202020" stroke="#686868"/>
<text x="151" y="49" fill="#f2f2f2" stroke="none" font-size="13" font-family="sans-serif" text-anchor="middle">CODE</text>
<text x="151" y="122" fill="#f2f2f2" stroke="none" font-size="13" font-family="sans-serif" text-anchor="middle">INPUT / scanf</text>
<path d="M9 84h284 M315 60v48 m-6-42 6-6 6 6 m-12 36 6 6 6-6"/>
</svg><figcaption>CODEの高さの調整位置</figcaption></figure>
<h4>標準の表示サイズに戻す</h4>
<p>幅や高さを変更すると表示されるDefaultを押すことで、両方を標準サイズに戻すことができます。</p>
<p>境界にフォーカスした状態では、矢印キーで調整し、Homeキーでその方向の標準サイズへ戻すこともできます。</p>
<p>調整内容はブラウザーに保存されます。</p>
<h4>スマートフォン・タブレットでの使用</h4>
<p>画面幅900px以下では、CODEとFLOWが縦に並びます。</p>
<p>画面を上下にスクロールして各エリアを確認してください。</p>
<p>横に長い配列やTRACE TABLEは、表示枠の中を横にスクロールできます。</p>
<p>狭い画面やタッチ操作環境では、標準レイアウトが使用されます。</p>
<h4>時刻表示</h4>
<p>ヘッダーに表示されている現在時刻を押すと、強調表示を切り替えることができます。</p>`
  },
  {
    title: "対応構文",
    html: `<p>以下は、C Code Visualizer Liteで利用できる代表的な構文です。</p>
<p>使用する型・記述位置・構文の組み合わせによって、対応範囲が異なる場合があります。</p>
<details>
<summary>変数・型宣言<code class="guide-syntax-example">int · float · double · char</code></summary>
<div class="guide-syntax-body">
<p>対応する主な型：</p>
<ul>
  <li>int：整数型</li>
  <li>float：実数型</li>
  <li>double：倍精度実数型</li>
  <li>char：文字型</li>
</ul>
<p>変数の宣言・初期化・代入を行うことができます。</p>
<p>通常解析では、基本の宣言はmain関数直下に記述します。Function Assistのサブ関数内で宣言できる局所変数はint型、float型、double型です。宣言した変数は、値を入れてから参照してください。</p>
<p>記述例（抜粋）</p>
<pre tabindex="0" aria-label="コード例"><code>int a = 3, b = 4;
char c = 'A';</code></pre>
</div>
</details>
<details>
<summary>演算・代入<code class="guide-syntax-example">+ · % · += · (int) · sin</code></summary>
<div class="guide-syntax-body">
<ul>
  <li>加算：+</li>
  <li>減算：-</li>
  <li>乗算：*</li>
  <li>除算：/</li>
  <li>剰余：%（整数）</li>
  <li>代入：=</li>
  <li>括弧による計算順序の指定</li>
  <li>比較演算</li>
</ul>
<p>単独の増分・減分や、対応する複合代入文も使用できます。</p>
<pre tabindex="0" aria-label="コード例"><code>i++;
--i;
sum += 3;
sum -= i;</code></pre>
<p>変数を右辺に記述する場合は、宣言・初期化されている必要があります。</p>
<p><strong>明示的な型変換</strong>　対応する式で <code>(int)</code>・<code>(float)</code>・<code>(double)</code> を使えます。<code>(float)a / b</code> はaを先に単精度へ変換し、<code>(float)(a / b)</code> は括弧内を先に計算します。aとbがintなら、後者では先に整数除算を行います。添字式の結果はintにしてください。サブ関数の対応する実引数や戻り値にも使えます。</p>
<p><strong>数学関数</strong>　<code>#include &lt;math.h&gt;</code> を指定し、<code>sin</code>・<code>cos</code>・<code>tan</code> にラジアンの数値引数を1つ渡します。<code>sqrt(9)</code> は平方根の3、<code>atan(1)</code> は逆正接の約0.785398ラジアンを返します。どの関数も引数は絶対値1,000,000以下の有限値1個、戻り値はdouble型です。sqrtには0以上の値を渡してください。<code>sin((float)1)</code> のように引数をキャストできます。対応する<code>for</code>の初期化代入の右辺、継続条件、更新代入の右辺で数学組込を使えます。配列添字への数学組込呼び出しは対象外です。</p>
<p><strong>複合代入</strong>　通常解析では、main関数直下や対応する分岐・ループ内、forの更新節で、数値または初期化済みスカラー変数を右辺にできます。Function Assistではサブ関数直下のforの直接の本体と、whileの本体やそのif・elseで使えます。そのforの更新節では数値リテラルを使います。</p>
<p>記述例（抜粋）</p>
<pre tabindex="0" aria-label="コード例"><code>#include &lt;math.h&gt;
/* main関数の中の例 */
int whole = (int)3.5;
double x = sin(0.0);</code></pre>
</div>
</details>
<details>
<summary>入出力<code class="guide-syntax-example">printf · scanf</code></summary>
<div class="guide-syntax-body">
<p>printfおよびscanfに対応しています。</p>
<p><strong>主な書式指定子</strong></p>
<div class="guide-table-scroll" tabindex="0" role="region" aria-label="型と書式指定子"><table>
<thead><tr><th scope="col">型</th><th scope="col">printf</th><th scope="col">scanf</th></tr></thead>
<tbody>
<tr><td>int</td><td>%d</td><td>%d</td></tr>
<tr><td>float</td><td>%f</td><td>%f</td></tr>
<tr><td>double</td><td>%f / %lf</td><td>%lf</td></tr>
<tr><td>char</td><td>%c</td><td>%c</td></tr>
</tbody></table></div>
<p>printfでは、%4dで整数の最小表示幅を指定できます。%6.2fは小数点以下2桁に丸め、符号と小数点を含めて6文字に満たない場合は左に空白を補います。幅を超えた値もそのまま表示します。</p>
<p>scanfは、main直下、対応する分岐・ループ、Function Assistのサブ関数で使用できます。INPUTは1行に1値ずつ、全体で60,000文字まで入力できます。複数行を一度に渡すことも、待機中に入力済みの行を残して次の行を追加することもできます。選ばれなかった分岐では入力を使いません。</p>
<p>%cによる入力では、対応する半角文字を1文字入力してください。</p>
<p>数値は%d・%f・%lfを連続または半角空白区切りで最大16個指定できます（書式は128文字まで、先頭空白は対象外）。数値書式末尾の半角空白も文字数に含めます。Liteでは必要な値をINPUTで確定すると、末尾の空白による追加の待機はありません。標準Cでは非空白文字またはEOFまで待つことがあり、最初の非空白文字は後続の入力に残ります。例えば<code>scanf("%d %lf", &amp;n, &amp;x);</code>ではint型のnとdouble型のxに順番に入力します。%cは単独で使います。</p>
<p>通常解析では<code>scanf("%d", &amp;a[i]);</code>で一次元int配列の要素に入力できます。添字は入力前に有効な範囲で決めておきます。要素自体にはまだ値がなくても構いません。スカラーと混在する場合も、すべての入力先を最初の代入前に決めます。入力した値を次の添字に使う場合は、scanfを2文に分けてください。</p>
<p><strong>Function Assist</strong>　サブ関数内では宣言済みint型、float型、double型の変数に、それぞれ%d、%f、%lfで入力できます。printfはmain関数とサブ関数直下で使えます。</p>
<p>記述例（抜粋）</p>
<pre tabindex="0" aria-label="コード例"><code>scanf("%d", &amp;n);
printf("%4d\\n", n);</code></pre>
</div>
</details>
<details>
<summary>条件分岐<code class="guide-syntax-example">if · else · else if</code></summary>
<div class="guide-syntax-body">
<p>以下の条件分岐に対応しています。対応する本体が1文なら波括弧を省略できます。elseは、elseがまだ付いていない最も近いifに結び付きます。</p>
<ul>
  <li>if</li>
  <li>if ～ else</li>
  <li>else if</li>
</ul>
<p><strong>通常解析</strong>　条件式と各分岐内の文に対応範囲があります。STEPは元コードの行を指します。</p>
<p>通常解析で使える論理演算子は、否定の <code>!</code>、両方が真か調べる <code>&amp;&amp;</code>、少なくとも一方が真か調べる <code>||</code> です。0は偽、0以外は真で、結果は整数の0か1です。優先順位は高い順に、単項の!、乗除・剰余、加減、大小比較、等価比較、&amp;&amp;、||です。括弧でまとまりを指定できます。</p>
<p><code>i &lt; 3 &amp;&amp; a[i] &gt; 0</code> は、iが3以上なら右辺を読みません。<code>x &lt; 0 || x &gt; 100</code> は、xが負なら左辺だけで真になります。これを短絡評価といいます。右辺の構文は先に確認します。STEPとループのTRACE表で短絡を確認できます。</p>
<p><strong>Function Assist</strong>　対応するif、else if、elseで、条件に応じた入力・処理・戻り値を確認できます。</p>
<p>記述例（抜粋）</p>
<pre tabindex="0" aria-label="コード例"><code>if(n &gt; 0){
    n = n - 1;
} else {
    n = 0;
}</code></pre>
</div>
</details>
<details>
<summary>繰り返し処理<code class="guide-syntax-example">for · while · do-while · break</code></summary>
<div class="guide-syntax-body">
<p>for文、while文、do-while文に対応しています。本体が対応する1文なら波括弧を省略できます。do-whileは対応する分岐やループの中にも書けます。<code>do { … } while (条件);</code> は本体を先に実行し、末尾で条件を判定します。TRACE TABLEでは本体実行後の判定時点を反復ごとに表示します。対応するbreakでは末尾の条件を判定せずに終了します。</p>
<p>対応する形式の入れ子になったfor文は、最大3階層まで使用できます。</p>
<p>ループの記述形式や、内部に記述する構文によって制限があります。</p>
<p><strong>通常解析</strong>　forの制御変数は先にint型で宣言します。対応するループ本体やその分岐で単独の <code>break;</code> を使うと、最も内側の繰り返しを抜けます。</p>
<p><strong>Function Assist</strong>　サブ関数直下で対応するfor・while・do-whileを使えます。whileでは本体を実行する前に毎回判定し、初めから偽のときは本体を実行しません。do-whileの中では対応するif・for・while・do-whileとbreakを使えます。</p>
<p>記述例（抜粋）</p>
<pre tabindex="0" aria-label="コード例"><code>while(i &lt; 5){
    if(i == 2){
        break;
    }
    i++;
}</code></pre>
</div>
</details>
<details>
<summary>配列<code class="guide-syntax-example">int a[3] · a[i + 1]</code></summary>
<div class="guide-syntax-body">
<p>main関数直下に宣言する、1次元のint型・float型配列に対応しています。</p>
<p>配列の長さは1～100です。</p>
<p><code>float a[3] = {0.1f, -2};</code> では、最後の要素は0です。初期値には符号付きの10進整数や小数を使います。小数点のある数にはfやFも付けられます。float要素に値を入れるときは単精度に丸めます。配列へのscanfと後置更新はint要素に限ります。</p>
<p>対応する記述位置では、a[i + 1]のような整数の添字式も使用できます。</p>
<p><strong>通常解析</strong>　配列の長さは10進整数で指定し、初期値は同じ行に並べます。添字は範囲内で、読み取る要素は初期化済みである必要があります。main直下や対応するfor・whileの本体と直下の分岐で、対応する参照・代入を使用できます。初期化済みのint要素には<code>a[i]++;</code>や<code>a[i]--;</code>を単独の文で使えます。添字の中や、別の式の一部には書けません。if・else if・for・while・do-whileの条件式でも配列要素を参照できます。forの初期化部・更新部では使えません。例えば5要素の配列で、iを0から1ずつ増やすときは i &lt; 5 &amp;&amp; a[i] &gt; 0 の順に判定します。iが5になると左辺が偽なので右辺を読みません。順序を逆にすると範囲の確認前にa[5]を読もうとします。</p>
<p><strong>Function Assist</strong>　配列は対象外です。</p>
<p>記述例（抜粋）</p>
<pre tabindex="0" aria-label="コード例"><code>int a[3] = {1, 2};
int i = 0;
a[i + 1] = a[i] + 1;</code></pre>
</div>
</details>
<details>
<summary>サブ関数<code class="guide-syntax-example">実引数 · 戻り値 · do-while</code></summary>
<div class="guide-syntax-body">
<p>Function Assistを使用することで、対応する形式のサブ関数を実行できます。</p>
<p>仮引数・戻り値はint、float、doubleに対応します。</p>
<p>仮引数は値のコピーです。例えば <code>while(x &gt; y){ x -= y; }</code> でxを変更しても、呼出元の変数は元の値のままです。while内でreturnするとその場で関数を終了します。ループに入らなくても値を返せるよう、ループの後にもreturnを書きます。サブ関数直下のprintfはその時点の値を表示します。途中でreturnした後の出力は実行されません。</p>
<p>実引数には対応するスカラー名、10進リテラル、キャスト式を使えます。</p>
<p>通常解析とは異なる制限があるため、「未対応構文・制限事項」も併せてご確認ください。</p>
<p><strong>Function Assist</strong>　仮引数は0～4個で、引数なしは <code>(void)</code> を使います。main関数直下の宣言済みint型、float型、double型の変数で戻り値を受け取ります。複数の呼び出しを算術・キャスト式の中で使えます。main直下の単一スカラー変数の初期化と、mainのループ外のprintf引数・if／else if条件にも使えます。</p>
<p>記述例（抜粋）</p>
<pre tabindex="0" aria-label="コード例"><code>result = twice(n);</code></pre>
</div>
</details>`
  },
  {
    title: "未対応構文・制限事項",
    html: `<p>C言語として正しいプログラムであっても、C Code Visualizer Liteの対応範囲外となる場合があります。</p>
<h4>主な未対応構文</h4>
<ul>
  <li>switch文</li>
  <li>制御構造の中での局所変数宣言</li>
  <li>continue文</li>
  <li>ビット演算</li>
  <li>ポインタ演算</li>
  <li>多次元配列</li>
  <li>再帰処理</li>
  <li>任意の標準ライブラリ関数の呼び出し</li>
  <li>*=、/=、%=による複合代入</li>
</ul>
<p>scanfで使用する&amp;変数名については、対応する入力形式で使用できます。</p>
<h4>複合代入文の制限</h4>
<p>右辺が演算式となる、以下のような複合代入文は対応範囲外です。</p>
<pre tabindex="0" aria-label="コード例"><code>sum += i + 1;</code></pre>
<p>初期化済みのint型変数を用いて、安全な数値範囲内で計算する場合は、次のように記述することで同じ計算を学習できます。</p>
<pre tabindex="0" aria-label="コード例"><code>sum = sum + (i + 1);</code></pre>
<h4>配列の制限</h4>
<p>配列の宣言・参照・代入には、記述位置による制限があります。</p>
<p>配列添字の中の更新や論理式は対象外です。</p>
<h4>サブ関数の制限</h4>
<p>Function Assistでは、単一変数の初期化、printf引数、if／else if条件のうち、ユーザー定義関数を含む対応式で !、&amp;&amp;、|| を使えます。短絡で飛ばす側も構文を検査し、その側の呼び出しは実行しません。</p>
<p>式の一部として呼ぶ関数にはscanf・printfを置けません。実引数の更新、入れ子の呼び出し、ループの条件・本体でのユーザー定義関数呼び出し、複数変数をまとめて宣言する文での呼び出しも対象外です。</p>
<p>Cで評価順が規定されない箇所では、STEPやFLOWの呼び出し順は可視化の一例です。評価順に依存するコードは対応範囲外です。</p>
<p>サブ関数内のfor文にも、記述形式による制限があります。</p>
<p>ループ本体で変数を右辺とする+=や-=が使用できる場合でも、for文の更新部分では、対応する数値リテラルなどの記述形式に限られます。</p>
<h4>実行回数・記録量の制限</h4>
<p>過度な処理による動作停止を防ぐため、繰り返し回数や実行記録量に安全上限を設けています。</p>
<p>通常解析では、for文はソースコード上のfor文ごとに累計500回、while文とdo-while文は各実行で500回が上限です。</p>
<p>通常解析には圧縮前STEP 5,000件など、記録量にも上限があります。Function Assistではループごとに累計500回、動的処理5,000回、関数呼び出し100回、STEP 5,000件などの上限を設けています。</p>
<p>説明表示の省略と、処理そのものの停止は異なります。停止を示す診断が表示された場合は、実行が正常に完了した結果と区別してください。</p>
<h4>うまく動かないとき</h4>
<p><strong>入力待ちのまま進まない</strong></p>
<p>INPUT / scanfを開き、必要な値を入力してINPUTを押してください。</p>
<p>追加の値を入力するときは、入力済みの行を残してください。</p>
<p><strong>エラーが表示される</strong></p>
<p>診断の内容や行番号を確認してください。</p>
<p>セミコロン、波括弧、変数の宣言・初期化、使用している構文などを確認しましょう。</p>
<p>C言語として正しい記述であるかどうかは、授業で使用するコンパイラでも確認できます。</p>
<p><strong>予想と異なる結果になる</strong></p>
<p>STEPやTRACE TABLEを使用し、最初に値が予想と異なった処理を探してみましょう。</p>
<p>結果が異なる理由を考えることも、プログラミングを学ぶうえで大切な経験です。</p>`
  },
  {
    title: "マスクモード",
    html: `<h4>マスクモードとは</h4>
<p>CODEに記述されている文字や式の一部を、視覚的に隠すことができる機能です。</p>
<p>プログラムの一部を隠した状態で、どのような記述が入るのかを考える活動などに活用できます。</p>
<p>特に、授業での問いかけや理解度の確認に適しています。</p>
<h4>アンロック方法</h4>
<ol>
  <li>エディター上部のCODEを押します。</li>
  <li>SECRET CODEに <code>getmask</code> と入力します。</li>
  <li>UNLOCKを押します。</li>
</ol>
<p>アンロックすると、Lightの隣にMASKボタンが追加されます。</p>
<h4>マスクの作成・操作</h4>
<p>MASKをONにして、CODE内の隠したい範囲を選択してください。</p>
<p>選択範囲は、同じ行に収まる必要があります。</p>
<ul>
  <li>クリック／タップ：表示・非表示の切り替え</li>
  <li>ダブルクリック／ダブルタップ：マスクの削除</li>
  <li>MASKをOFF：新しいマスクの作成を停止</li>
</ul>
<p>MASKをOFFにした状態でも、作成済みのマスクの表示・非表示を切り替えられます。</p>
<h4>ご利用にあたって</h4>
<p>マスクモードは、コードの表示のみを変更する機能です。プログラム自体を書き換えることはありません。</p>
<p>RUNやSTEPでは、元のコードに基づいて処理が行われます。</p>
<p>コードを全置換するとマスクは解除されます。</p>
<p>ページを再読み込みした場合は、アンロック状態のみが引き継がれ、MASKがOFFの状態で開始します。</p>
<h4>授業での活用例</h4>
<p>計算式や条件式を隠し、どのような記述が入るのかを生徒に考えてもらいます。</p>
<p>予想した後にマスクを解除し、実際の処理や値の変化を確認します。</p>
<p>答えを示す前に、生徒自身が考える機会を作るための機能としてご活用ください。</p>`
  },
  {
    title: "リリースノート",
    html: `<div class="release-notes">
<p>利用者に関係する変更を新しい順に掲載しています。2026年12月8日以降は日本時間の公開日です。それ以前の日付は公開ブランチへの反映日を示し、複数の変更を期間ごとにまとめています。【2026.12.13 正式公開・L-EXAM】数値の一括入力と再開、実数の表示幅と精度、sqrt・atanに対応します。通常解析ではfloat配列、int配列要素への入力と単独の後置更新、配列を読むfor条件、論理積・論理和の短絡評価が使えます。Function Assistではサブ関数直下のwhileとprintfで、呼出しごとの値の変化と復帰を追えます。GUIDEに「開発者の想い」を追加しました。</p>
<article class="release-note">
  <div class="release-note-date"><time datetime="2026-12-12">2026.12.12</time> <span>正式公開日</span></div>
  <h4>do-while・繰り返し入力・キャストの統合（L-DO2）</h4>
  <ul>
    <li>対応する分岐・入れ子ループ・サブ関数内で<code>do-while</code>を使えます。STEPとTRACE TABLEで、本体実行後の判定と最内側の<code>break</code>を確認できます。</li>
    <li>対応する分岐・ループ・サブ関数では、<code>scanf</code>の指定子ごとに入力を1個使います。入力不足では待機し、確定済みの出力と実行記録を保持します。</li>
    <li><code>(int)</code>・<code>(float)</code>・<code>(double)</code>を対応する式、添字、サブ関数の実引数・戻り値で使えます。数学組込の引数にも使え、例えば<code>sin((float)1)</code>は<code>0.841471</code>と表示されます。</li>
    <li>SAMPLEに、繰り返し入力と、キャストする位置による割り算の違いを比較する例を追加しました。</li>
  </ul>
</article>
<article class="release-note">
  <div class="release-note-date"><time datetime="2026-12-11">2026.12.11</time> <span>正式公開日</span></div>
  <h4>do-whileと繰り返し入力、float型への明示変換</h4>
  <ul>
    <li>main関数直下の<code>do-while</code>に対応しました。本体を実行してから条件を判定する流れをSTEPとTRACE TABLEで確認できます。</li>
    <li><code>do-while</code>本体の直下にある<code>scanf</code>で、繰り返し入力できます。次の入力が必要な場合は処理を一時停止します。</li>
    <li>通常解析の対応する算術式で、<code>(float)</code>による単精度への明示変換ができます。数学組み込み関数の引数に関する既存の制限は引き続き適用されます。</li>
  </ul>
</article>
<article class="release-note">
  <div class="release-note-date"><time datetime="2026-12-10">2026.12.10</time> <span>正式公開日</span></div>
  <h4>ガイド機能の追加</h4>
  <ul>
    <li>履歴ボタンの左隣に、ガイドを開くための本アイコンを追加しました。</li>
    <li>基本的な使い方や各機能の操作方法を確認できるようになりました。</li>
    <li>対応構文・未対応構文・制限事項を確認できるようになりました。</li>
    <li>画面の表示調整やマスクモードの使い方を掲載しました。</li>
    <li>これまでの主な更新内容をリリースノートで確認できるようになりました。</li>
  </ul>
  <h4>変数を使った複合代入</h4>
  <ul>
    <li>変数を右辺とする <code>+=</code> と <code>-=</code> を、対応する条件分岐やループの中でも使えるようにしました。合計を求めるときに、<code>sum += i;</code> のように書けます。</li>
    <li>更新のSTEPで、右辺の値、計算結果、格納後の値を確認できます。</li>
  </ul>
</article>
<article class="release-note">
  <div class="release-note-date"><time datetime="2026-12-09">2026.12.09</time> <span>正式公開日</span></div>
  <h4>SAMPLE教材の拡充</h4>
  <ul>
    <li>SAMPLEを12種類に整理し、配列、反復、サブ関数などを試せるようにしました。例題には、値を変えて予想しながら学ぶためのコメントを加えました。</li>
  </ul>
</article>
<article class="release-note">
  <div class="release-note-date"><time datetime="2026-12-08">2026.12.08</time> <span>正式公開日</span></div>
  <h4>サブ関数内のforとTRACE TABLE</h4>
  <ul>
    <li>対応するサブ関数直下のforを実行できるようになりました。TRACE TABLEで、同じ関数を呼び出すたびに起きる反復を確認できます。</li>
  </ul>
</article>
<article class="release-note">
  <div class="release-note-date"><time datetime="2026-12-02">2026.12.02</time> <span>公開ブランチ反映日</span></div>
  <h4>whileのTRACE TABLEと分岐内の更新</h4>
  <ul>
    <li>whileの判定と値の変化をTRACE TABLEで見比べられるようにしました。</li>
    <li>対応する条件分岐の中で、単独の増分・減分と、数値リテラルを右辺とする加算・減算代入を使えるようにしました。</li>
    <li>printfのSTEP解説で改行を表示できるように整えました。</li>
  </ul>
</article>
<article class="release-note">
  <div class="release-note-date"><time datetime="2026-11-30">2026.11.30</time> <span>公開ブランチ反映日</span></div>
  <h4>forのTRACE TABLE</h4>
  <ul>
    <li>forの反復をTRACE TABLEにまとめました。条件の成立、反復中の値、終了時点を行ごとに追えます。</li>
  </ul>
</article>
<article class="release-note">
  <div class="release-note-date"><time datetime="2026-11-19">2026.11.19</time>〜<time datetime="2026-11-18">2026.11.18</time> <span>公開ブランチ反映日</span></div>
  <h4>配列の添字式・型変換・三角関数</h4>
  <ul>
    <li>1次元int配列で整数の添字式を扱えるようにしました。対応するwhileの配列操作と、最内側のループを抜けるbreakにも対応しました。</li>
    <li>int/doubleの関数の引数と戻り値、明示的な型変換、printfの整数の最小幅を扱えるようにしました。</li>
    <li>math.hを使った三角関数の計算に対応し、型変換や値の変化をFLOWで追えるように整えました。</li>
    <li>大きな実行記録が上限に達したとき、停止箇所と直前に確定した状態を確認できるようにしました。</li>
  </ul>
</article>
<article class="release-note">
  <div class="release-note-date"><time datetime="2026-11-16">2026.11.16</time>〜<time datetime="2026-11-11">2026.11.11</time> <span>公開ブランチ反映日</span></div>
  <h4>入力表示と履歴の安定性</h4>
  <ul>
    <li>学習サポートやダイアログを短い間隔で開閉したときの表示を安定させました。</li>
    <li>保存できる履歴と読み込める履歴の条件を揃え、タブレット幅で結果の重複表示を減らしました。</li>
    <li>scanfで受け取った値を括弧で区別し、入力追加時に必要な部分が分かりやすくなりました。</li>
    <li>ヘッダーに現在時刻を表示する機能を追加しました。</li>
  </ul>
</article>
<article class="release-note">
  <div class="release-note-date"><time datetime="2026-11-07">2026.11.07</time>〜<time datetime="2026-11-06">2026.11.06</time> <span>公開ブランチ反映日</span></div>
  <h4>型の扱いとサブ関数の入出力</h4>
  <ul>
    <li>型が異なる値の計算・比較、printfの出力、構文とリテラルの扱いを見直しました。</li>
    <li>サブ関数の呼び出し確認と、入力を追加しながら進める操作を改善しました。</li>
  </ul>
</article>
<article class="release-note">
  <div class="release-note-date"><time datetime="2026-11-04">2026.11.04</time>〜<time datetime="2026-11-02">2026.11.02</time> <span>公開ブランチ反映日</span></div>
  <h4>配列・STEP・画面調整の改善</h4>
  <ul>
    <li>複数の配列要素の読み取りや、対応するループ内での配列操作を拡充しました。STEPスライダーで確認したい位置へ移動できます。</li>
    <li>CODEと結果の横幅、CODEの高さを調整できるようになりました。配列の値を箱で確認でき、残したい履歴はロックできます。</li>
    <li>TIPS / 学習サポートに、ループ・配列の読み方を確認できる動画を追加しました。</li>
    <li><code>getmask</code> でマスクモードを使えるようになりました。CODEの一部を隠し、値や式を予想する学習に使えます。</li>
    <li>診断が原因となった行を指すように改善しました。</li>
  </ul>
</article>
<article class="release-note">
  <div class="release-note-date"><time datetime="2026-10-30">2026.10.30</time>〜<time datetime="2026-10-27">2026.10.27</time> <span>公開ブランチ反映日</span></div>
  <h4>for・whileと履歴のJSON保存</h4>
  <ul>
    <li>CODEの文字サイズ変更とLight表示、履歴のJSON書き出し・読み込みを追加・改善しました。通常履歴を50件に拡張しました。</li>
    <li>forとwhileを学習できるようになり、繰り返し条件の判定や更新の過程を追えるようになりました。</li>
    <li>ヘッダーに更新日を表示するようにしました。</li>
  </ul>
</article>
<article class="release-note">
  <div class="release-note-date"><time datetime="2026-10-21">2026.10.21</time>〜<time datetime="2026-10-15">2026.10.15</time> <span>公開ブランチ反映日</span></div>
  <h4>else ifと専用INPUT</h4>
  <ul>
    <li>else ifの条件を上から評価する流れを確認できるようになりました。</li>
    <li>専用のINPUTから値を渡し、入力待ちと途中の結果を追えるようになりました。</li>
    <li>scanfや条件分岐を試せるSAMPLEを追加しました。</li>
    <li>mainの波括弧を次の行に書く形式に対応し、return 0の学習ヒントを加えました。</li>
    <li>試験運用版として画面の表記を更新しました。</li>
  </ul>
</article>
<article class="release-note">
  <div class="release-note-date"><time datetime="2026-10-09">2026.10.09</time>〜<time datetime="2026-10-04">2026.10.04</time> <span>公開ブランチ反映日</span></div>
  <h4>型と条件分岐の拡張</h4>
  <ul>
    <li>intに加え、float・double・charの基本処理と対応する入出力書式を扱えるようになりました。</li>
    <li>if・if～elseと対応する入れ子の分岐を学べるようになりました。条件をどのように判定したかをSTEPで確認できます。</li>
  </ul>
</article>
<article class="release-note">
  <div class="release-note-date"><time datetime="2026-10-02">2026.10.02</time>〜<time datetime="2026-09-25">2026.09.25</time> <span>公開ブランチ反映日</span></div>
  <h4>初期公開と画面操作の改善</h4>
  <ul>
    <li>CODEとSTEPの表示、RESULTの見やすさ、変数の箱表示を改善しました。</li>
    <li>Androidの画面キーボード使用時のカーソル位置を改善し、実行履歴から前のコードを取り出せるようにしました。</li>
    <li>四則演算を学ぶLiteの初期版を公開しました。</li>
  </ul>
</article>
</div>`
  },
  {
    title: "開発者の想い",
    html: `<p>私自身、高校生の頃にC言語の学習でつまずき、心が折れた経験があります。</p>
<p>あの頃、分からないことを理解するための道標があれば、もう少し自分の可能性を信じられたのかもしれません。</p>
<p>このツールは、そんな経験から生まれました。</p>
<p>答えを与えるのではなく、気づきを与える。<br>「分からない」を「なるほど」に変え、その小さな経験を、未知の問題に挑む力につなげてほしい。</p>
<p>学ぶ者の可能性を折らない。<br>挑む者の勇気をくじかない。<br>つまずいたとき、再び自分の力で立ち上がることを支える。</p>
<p>C Code Visualizerが、あなたにとっての「思いやりの杖」でありますように。</p>`
  },
];

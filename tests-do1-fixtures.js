/* 逆数と運賃は教材条件を固定した受け入れfixtureです。 */
const LiteDo1Fixtures = Object.freeze({
  reciprocal: String.raw`#include <stdio.h>
int main(void){
    int n;
    float gyaku;

    do{
        printf("n を入力：");
        scanf("%d", &n);
    }while(n == 0);

    gyaku = 1.0 / (float)n;
    printf("%d の逆数は%f\n", n, gyaku);

    return 0;
}`,
  taxi: String.raw`#include <stdio.h>
int main(void){
    int ryoukin;
    float kyori;

    printf("距離[km]を入力：");
    scanf("%f", &kyori);

    ryoukin = 660;
    kyori = kyori - 1.5;

    while(kyori > 0){
        ryoukin = ryoukin + 80;
        kyori = kyori - 0.285;
    }

    printf("運賃は%d円です。\n", ryoukin);
    return 0;
}`
});
if(typeof module === 'object' && module.exports) module.exports = LiteDo1Fixtures;

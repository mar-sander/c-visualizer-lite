// 【7.4≒　関数を用いた奇数・偶数の総和　⋯P.100】
#include <stdio.h>

int ticketSum(int first, int last);

int main(void){
    int end = 12;
    int odd;
    int even;

    // 1番と2番から交互の整理券をたどる。終点は共通で、出発点だけが違う。
    odd = ticketSum(1, end);
    even = ticketSum(2, end);
    printf("奇数番号の和 = %d\n", odd);
    printf("偶数番号の和 = %d\n", even);
    return 0;
}

int ticketSum(int first, int last){
    int ticket;
    int subtotal = 0;

    // 呼び出すたびに小計は0から始まる。終点を11にするとどちらの和が変わるだろう。
    for(ticket = first; ticket <= last; ticket += 2){
        subtotal = subtotal + ticket;
    }
    return subtotal;
}

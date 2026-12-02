#include <stdio.h>

#define SIZE 5

int sum(int arr[], int n) {
    int total = 0;
    for (int i = 0; i < n; i++) {
        total += arr[i];
    }
    return total;
}

int main(void) {
    int data[SIZE] = {3, 1, 4, 1, 5};
    int s = sum(data, SIZE);
    if (s > 10) {
        printf("big %d\n", s);
    } else {
        printf("small %d\n", s);
    }
    return 0;
}

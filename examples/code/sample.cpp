#include <iostream>
#include <vector>
using namespace std;

class Counter {
public:
    Counter(int start) : value(start) {}
    void increment() { value++; }
    int get() const { return value; }
private:
    int value;
};

int fib(int n) {
    if (n < 2) return n;
    return fib(n - 1) + fib(n - 2);
}

int main() {
    Counter c(0);
    vector<int> xs;
    for (int i = 0; i < 8; i++) {
        xs.push_back(fib(i));
        c.increment();
    }
    cout << "count " << c.get() << endl;
    return 0;
}

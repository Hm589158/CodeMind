import java.util.ArrayList;
import java.util.List;

public class Sample {
    static final int LIMIT = 5;

    static int factorial(int n) {
        if (n <= 1) {
            return 1;
        }
        return n * factorial(n - 1);
    }

    public static void main(String[] args) {
        List<Integer> values = new ArrayList<>();
        for (int i = 1; i <= LIMIT; i++) {
            values.add(factorial(i));
        }
        int k = 0;
        while (k < values.size()) {
            System.out.println("f(" + (k + 1) + ") = " + values.get(k));
            k++;
        }
        try {
            int x = 10 / (k - LIMIT);
        } catch (ArithmeticException e) {
            System.out.println("Division error");
        }
    }
}

class Animal {
    protected String name;
    Animal(String name) { this.name = name; }
    String speak() { return "..."; }
}

class Dog extends Animal {
    Dog(String name) { super(name); }
    @Override
    String speak() { return "Woof"; }
}

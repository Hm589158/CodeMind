class Animal {
  String name;
  Animal(this.name);
  String sound() => '...';
}

class Cat extends Animal {
  Cat(String name) : super(name);
  @override
  String sound() => 'Meow';
}

int square(int x) {
  return x * x;
}

void main() {
  var cats = [Cat('Tom'), Cat('Kitty')];
  for (var c in cats) {
    print('${c.name}: ${c.sound()}');
  }
  if (square(3) == 9) {
    print('ok');
  }
}

interface Shape { area(): number; }

class Circle implements Shape {
  constructor(private r: number) {}
  area(): number { return Math.PI * this.r * this.r; }
}

class Square implements Shape {
  constructor(private s: number) {}
  area(): number { return this.s * this.s; }
}

function largest(shapes: Shape[]): number {
  let best = 0;
  for (let i = 0; i < shapes.length; i++) {
    const a = shapes[i].area();
    if (a > best) {
      best = a;
    }
  }
  return best;
}

const shapes: Shape[] = [new Circle(1), new Square(3)];
console.log("Largest:", largest(shapes).toFixed(2));

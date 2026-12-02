// Inventory manager
const TAX = 0.15;
let items = [];

class Item {
  constructor(name, price, qty) {
    this.name = name;
    this.price = price;
    this.qty = qty;
  }
  total() {
    return this.price * this.qty;
  }
}

class DiscountItem extends Item {
  total() {
    return super.total() * 0.9;
  }
}

function addItem(name, price, qty) {
  if (price <= 0) {
    throw new Error("Invalid price");
  } else if (qty === 0) {
    console.log("Skipping empty item", name);
    return null;
  }
  const item = new Item(name, price, qty);
  items.push(item);
  return item;
}

function grandTotal() {
  let sum = 0;
  for (const it of items) {
    sum += it.total();
  }
  return sum * (1 + TAX);
}

addItem("pen", 2, 10);
addItem("book", 15, 2);
try {
  addItem("bad", -1, 1);
} catch (err) {
  console.log("Error:", err.message);
}
let i = 0;
while (i < 2) {
  i++;
}
console.log("Total:", grandTotal().toFixed(2));

import { fromIndentedText } from './core/formats';
import type { CNode } from './core/types';

/** Ready-made program structures, written as outlines and parsed into real typed map nodes. */
export const MAP_TEMPLATES: { id: string; ar: string; en: string; level: 'beginner' | 'intermediate'; outline: string }[] = [
  { id: 'hello', ar: 'برنامج ترحيب بالإدخال', en: 'Greeting with input', level: 'beginner', outline: `Greeting
  input name: str "What is your name? "
  print "Hello", name` },
  { id: 'calc', ar: 'آلة حاسبة بسيطة', en: 'Simple calculator', level: 'beginner', outline: `Calculator
  def calculate(a: float, b: float, op: str) -> float
    if op == "+"
      return a + b
    else if op == "-"
      return a - b
    else if op == "*"
      return a * b
    else
      return a / b
  print calculate(6, 3, "+"), calculate(6, 3, "*")` },
  { id: 'fizzbuzz', ar: 'FizzBuzz', en: 'FizzBuzz', level: 'beginner', outline: `FizzBuzz
  for i from 1 to 15
    if i % 15 == 0
      print "FizzBuzz"
    else if i % 3 == 0
      print "Fizz"
    else if i % 5 == 0
      print "Buzz"
    else
      print i` },
  { id: 'grades', ar: 'حاسبة الدرجات', en: 'Grade calculator', level: 'beginner', outline: `Grades
  const PASS_MARK = 50
  def classify(score: int) -> str
    if score >= 90
      return "A"
    else if score >= PASS_MARK
      return "Pass"
    else
      return "Fail"
  scores = [95, 72, 40]
  for s in scores
    print s, classify(s)` },
  { id: 'bank', ar: 'حساب بنكي (أصناف وأخطاء)', en: 'Bank account (classes & errors)', level: 'intermediate', outline: `Bank
  class Account
    field owner: str
    field balance: float = 0.0
    def deposit(amount: float)
      if amount <= 0
        throw "Amount must be positive"
      self.balance += amount
    def withdraw(amount: float)
      if amount > self.balance
        throw "Insufficient funds"
      self.balance -= amount
  acc = Account("Mona")
  call acc.deposit(100)
  try
    call acc.withdraw(500)
    catch Exception e
      print "Error:", e
  print "Balance:", acc.balance` },
  { id: 'bubble', ar: 'الترتيب الفقاعي', en: 'Bubble sort', level: 'intermediate', outline: `Bubble sort
  def bubble_sort(items: list) -> list
    n = len(items)
    for i in range(n)
      for j in range(n - i - 1)
        if items[j] > items[j + 1]
          tmp = items[j]
          items[j] = items[j + 1]
          items[j + 1] = tmp
    return items
  print bubble_sort([5, 2, 9, 1, 7])` },
  { id: 'binsearch', ar: 'البحث الثنائي', en: 'Binary search', level: 'intermediate', outline: `Binary search
  def binary_search(items: list, target: int) -> int
    low = 0
    high = len(items) - 1
    while low <= high
      mid = (low + high) // 2
      if items[mid] == target
        return mid
      else if items[mid] < target
        low = mid + 1
      else
        high = mid - 1
    return -1
  print binary_search([1, 3, 5, 7, 9, 11], 7)` },
  { id: 'temp', ar: 'تحويل درجات الحرارة', en: 'Temperature converter', level: 'beginner', outline: `Temperatures
  def to_fahrenheit(c: float) -> float
    return c * 9 / 5 + 32
  for c in [0, 25, 100]
    print c, to_fahrenheit(c)` },
];

export function templateMap(id: string): CNode {
  const t = MAP_TEMPLATES.find((x) => x.id === id)!;
  const lines = t.outline.split('\n');
  return fromIndentedText(lines.slice(1).map((l) => l.slice(2)).join('\n'), lines[0]);
}

const raw = import.meta.glob('../examples/code/*', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
export const CODE_SAMPLES: { file: string; content: string }[] = Object.entries(raw).map(([k, v]) => ({ file: k.split('/').pop()!, content: v })).sort((a, b) => a.file.localeCompare(b.file));

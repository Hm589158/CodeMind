import { fromIndentedText } from '../../core/formats';
import { newId, type CNode } from '../../core/types';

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

/** Free idea maps (Mindomo-style brainstorming templates). Outlines use two-space indentation. */
export const IDEA_TEMPLATES: { id: string; ar: string; en: string; outlineAr: string; outlineEn: string }[] = [
  { id: 'brainstorm', ar: 'عصف ذهني لفكرة تطبيق', en: 'App idea brainstorm',
    outlineAr: `فكرة تطبيق جديد
  المشكلة
    ما الذي يزعج المستخدمين؟
    كيف يحلونها اليوم؟
  المستخدمون
    طلاب
    معلمون
  المزايا
    تسجيل دخول سريع
    إشعارات
    وضع دون اتصال
  المخاطر
    المنافسون
    التكلفة`,
    outlineEn: `New app idea
  Problem
    What annoys users today?
    How do they solve it now?
  Users
    Students
    Teachers
  Features
    Quick sign-in
    Notifications
    Offline mode
  Risks
    Competitors
    Cost` },
  { id: 'plan', ar: 'خطة مشروع', en: 'Project plan',
    outlineAr: `خطة المشروع
  الأهداف
    إطلاق النسخة الأولى
    100 مستخدم نشط
  المهام
    التصميم
    البرمجة
    الاختبار
  الجدول الزمني
    الأسبوع 1–2: التصميم
    الأسبوع 3–6: التطوير
    الأسبوع 7: الإطلاق
  الفريق
    مصمم
    مطوّران
  المخاطر
    تأخر التسليم`,
    outlineEn: `Project plan
  Goals
    Ship version 1
    100 active users
  Tasks
    Design
    Development
    Testing
  Timeline
    Weeks 1–2: design
    Weeks 3–6: build
    Week 7: launch
  Team
    Designer
    Two developers
  Risks
    Late delivery` },
  { id: 'study', ar: 'ملخص دراسة: أساسيات البرمجة', en: 'Study notes: programming basics',
    outlineAr: `أساسيات البرمجة
  المتغيرات والأنواع
    أعداد صحيحة وعشرية
    نصوص
    قيم منطقية
  التحكم في التدفق
    الشروط
    الحلقات
  الدوال
    المعاملات
    القيمة المرجعة
  هياكل البيانات
    القوائم
    القواميس
    المجموعات
  البرمجة الكائنية
    الأصناف
    الوراثة`,
    outlineEn: `Programming basics
  Variables & types
    Integers and decimals
    Strings
    Booleans
  Control flow
    Conditions
    Loops
  Functions
    Parameters
    Return values
  Data structures
    Lists
    Dictionaries
    Sets
  Object-oriented
    Classes
    Inheritance` },
  { id: 'swot', ar: 'تحليل SWOT', en: 'SWOT analysis',
    outlineAr: `تحليل SWOT
  نقاط القوة
    فريق خبير
    منتج سهل الاستخدام
  نقاط الضعف
    ميزانية محدودة
  الفرص
    سوق التعليم الرقمي
    شراكات مع الجامعات
  التهديدات
    منافسون كبار`,
    outlineEn: `SWOT analysis
  Strengths
    Experienced team
    Easy-to-use product
  Weaknesses
    Limited budget
  Opportunities
    Digital education market
    University partnerships
  Threats
    Big competitors` },
  { id: 'arch', ar: 'هندسة تطبيق ويب', en: 'Web app architecture',
    outlineAr: `تطبيق ويب
  الواجهة الأمامية
    HTML للهيكل
    CSS للتصميم
    JavaScript للتفاعل
  الخادم
    Java أو Kotlin
    C# و .NET
    Python
  البيانات
    قاعدة بيانات
    نسخ احتياطي
  النشر
    خادم سحابي
    مراقبة الأداء`,
    outlineEn: `Web application
  Front end
    HTML for structure
    CSS for styling
    JavaScript for behaviour
  Back end
    Java or Kotlin
    C# and .NET
    Python
  Data
    Database
    Backups
  Deployment
    Cloud server
    Monitoring` },
];

/** Builds an idea map: every topic stays a free note (no code parsing). */
export function ideaMap(id: string, lang: 'ar' | 'en'): CNode {
  const t = IDEA_TEMPLATES.find((x) => x.id === id)!;
  const lines = (lang === 'ar' ? t.outlineAr : t.outlineEn).split('\n');
  const root: CNode = { id: newId(), kind: 'program', name: lines[0].trim(), props: {}, children: [], origin: 'map' };
  const stack: { depth: number; node: CNode }[] = [{ depth: -1, node: root }];
  for (const l of lines.slice(1)) {
    if (!l.trim()) continue;
    const depth = Math.floor(l.match(/^\s*/)![0].length / 2) - 1;
    const node: CNode = { id: newId(), kind: 'note', name: l.trim(), props: {}, children: [], origin: 'map' };
    while (stack.length > 1 && stack[stack.length - 1].depth >= depth) stack.pop();
    stack[stack.length - 1].node.children.push(node);
    stack.push({ depth, node });
  }
  return root;
}

const raw = import.meta.glob('../../../examples/code/*', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
export const CODE_SAMPLES: { file: string; content: string }[] = Object.entries(raw).map(([k, v]) => ({ file: k.split('/').pop()!, content: v })).sort((a, b) => a.file.localeCompare(b.file));

const webRaw = import.meta.glob('../../../examples/web/*', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
/** The HTML example: a small site whose page, stylesheet and script are linked together. */
export const WEB_EXAMPLE: { path: string; content: string; lang: string }[] = ['index.html', 'style.css', 'app.js']
  .map((f) => ({ path: f, content: webRaw[`../../../examples/web/${f}`] || '', lang: f.endsWith('.html') ? 'html' : f.endsWith('.css') ? 'css' : 'javascript' }));

/** What an "empty" file starts with: HTML pages get the standard skeleton. */
export function starterContent(lang: string, title = 'My page'): string {
  if (lang === 'html') return `<!DOCTYPE html>\n<html lang="en">\n<head>\n  <meta charset="utf-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1">\n  <title>${title}</title>\n</head>\n<body>\n\n</body>\n</html>\n`;
  return '';
}

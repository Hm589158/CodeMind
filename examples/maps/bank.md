# Bank

- class Account
  - owner: str
  - balance: float = 0.0
  - deposit(amount: float)
    - if amount <= 0
      - throw "Amount must be positive"
    - self.balance += amount
  - withdraw(amount: float)
    - if amount > self.balance
      - throw "Insufficient funds"
    - self.balance -= amount
- acc = Account("Mona")
- acc.deposit(100)
- try
  - acc.withdraw(500)
  - catch Exception e
    - 🖨 print("Error:", e)
- 🖨 print("Balance:", acc.balance)

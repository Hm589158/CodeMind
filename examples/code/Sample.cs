using System;
using System.Collections.Generic;

namespace Demo {
    public class Account {
        public string Owner { get; set; }
        private decimal balance;

        public Account(string owner) { Owner = owner; }

        public void Deposit(decimal amount) {
            if (amount <= 0) throw new ArgumentException("bad amount");
            balance += amount;
        }

        public decimal Balance() => balance;
    }

    class Program {
        static void Main(string[] args) {
            var acc = new Account("Mona");
            foreach (var x in new List<decimal> { 10, 20 }) {
                acc.Deposit(x);
            }
            Console.WriteLine(acc.Balance());
        }
    }
}

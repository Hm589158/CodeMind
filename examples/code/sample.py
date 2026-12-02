"""Simple grade calculator."""
import math
from typing import List

PASS_MARK = 50

class Student:
    """A student with grades."""
    def __init__(self, name: str, grades: List[int]):
        self.name = name
        self.grades = grades

    def average(self) -> float:
        if not self.grades:
            return 0.0
        return sum(self.grades) / len(self.grades)

class Graduate(Student):
    def average(self) -> float:
        return super().average() + 5

def classify(score: float) -> str:
    # Decide the letter grade
    if score >= 90:
        return "A"
    elif score >= 75:
        return "B"
    elif score >= PASS_MARK:
        return "C"
    else:
        return "F"

def main():
    students = [Student("Sara", [90, 95, 88]), Graduate("Ali", [70, 60, 65])]
    total = 0
    for s in students:
        avg = s.average()
        total += avg
        print(s.name, round(avg, 1), classify(avg))
    count = 0
    while count < 3:
        count += 1
    try:
        print("root", math.sqrt(total))
    except ValueError as e:
        print("error", e)

main()

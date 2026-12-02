import Foundation

class Vehicle {
    var speed: Int = 0
    func describe() -> String { return "Speed \(speed)" }
}

class Car: Vehicle {
    override func describe() -> String { return "Car " + super.describe() }
}

func sumTo(_ n: Int) -> Int {
    var total = 0
    for i in 1...n {
        total += i
    }
    return total
}

let car = Car()
car.speed = 120
if sumTo(10) > 50 {
    print(car.describe())
}
